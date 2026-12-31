import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statfsSync, watch, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { CAPACITY_FILE, type CapacityFile } from "../../src/heavy-capacity.ts";
import type { Amount, ResourceUse } from "../../src/host-resources.ts";
import { powershellCommand } from "../../src/runtime/windows-process.ts";
import { enrollDevice } from "../fixtures/enroll-device.ts";
import { within } from "./harness.ts";
import { freePort, type GatewayProcess, startQuestionGateway, startQuestionRpc, stopQuestionGateway } from "./question-notifications.harness.ts";

const APP_USER_AGENT = "zigmini-android/test (Android 16; Contract)";

// Improvement 953: a real gateway in a home of its own, which measures this computer. Its engine is a fake without a process.
test("an enrolled app reads what the computer uses, with the heavy slots off and on and after a restart", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-resources-")));
	const port = freePort();
	const lanPort = freePort();
	const webBase = `http://127.0.0.1:${port}`;
	const appBase = `http://127.0.0.1:${lanPort}`;
	const slots = join(root, "heavy-slots");
	const rpc = startQuestionRpc();
	let gateway: GatewayProcess | null = null;
	try {
		gateway = await startQuestionGateway(root, port, lanPort, rpc.url);
		const { credential } = await enrollDevice(webBase, appBase, root, APP_USER_AGENT);
		const ask = (cookie: Record<string, string>) => fetch(`${appBase}/api/resources`, { headers: { "user-agent": APP_USER_AGENT, ...cookie }, signal: AbortSignal.timeout(20_000) });
		const use = async () => {
			const response = await ask({ cookie: `zgw_device=${credential}` });
			expect(response.status).toBe(200);
			return await response.json() as ResourceUse;
		};
		expect((await ask({})).status).toBe(401);

		const first = await use();
		if (process.platform === "linux") {
			expect(first).toEqual({ at: null, cpu: null, memory: null, disk: null, diskWrites: null, engine: null });
			return;
		}
		const { blocks, bsize } = statfsSync(root);
		expect([first.memory?.totalBytes, first.disk?.totalBytes, first.engine]).toEqual([totalmem(), blocks * bsize, null]);
		for (const { usedBytes, totalBytes } of [first.memory, first.disk] as Amount[]) {
			expect(usedBytes).toBeGreaterThan(0);
			expect(usedBytes).toBeLessThan(totalBytes);
		}
		expect(existsSync(join(slots, CAPACITY_FILE))).toBe(false);

		// Each file of the heavy slots is one read of the computer, so the first one with a CPU says that the second read is there.
		const turnedOn = await fetch(`${webBase}/api/settings/heavy-slots`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: true }), signal: AbortSignal.timeout(10_000) });
		expect(turnedOn.status).toBe(200);
		const published = Promise.withResolvers<CapacityFile>();
		const look = () => {
			if (!existsSync(join(slots, CAPACITY_FILE))) return;
			const file = JSON.parse(readFileSync(join(slots, CAPACITY_FILE), "utf8")) as CapacityFile;
			if (file.sample.cpuPercent !== null) published.resolve(file);
		};
		const watcher = watch(slots, look);
		look();
		const file = await within(published.promise, "a heavy slot total with a CPU use", 45_000).finally(() => watcher.close());
		const second = await use();
		console.log(`HOST_RESOURCES ${JSON.stringify(second)}`);
		expect(second.cpu?.cores).toBe(availableParallelism());
		expect(Math.abs((second.cpu?.share ?? -1) * 100 - (file.sample.cpuPercent ?? 0))).toBeLessThanOrEqual(0.6);
		expect(Math.abs(Date.parse(second.at ?? "") - Date.parse(file.at))).toBeLessThan(5_000);
		expect(second.diskWrites?.bytesPerSecond).toBeGreaterThanOrEqual(0);

		await stopQuestionGateway(gateway);
		gateway = await startQuestionGateway(root, port, lanPort, rpc.url);
		const again = await use();
		expect([again.cpu, again.memory?.totalBytes]).toEqual([null, totalmem()]);
	} finally {
		await stopQuestionGateway(gateway);
		rpc.stop();
		rmSync(root, { recursive: true, force: true });
	}
}, 120_000);

// The web port of a Windows gateway answers while the firewall is still being read. This gateway takes the Windows branches, and its
// PowerShell answers only when the test says so. There is no Windows kernel here, so the time of the read is the one value it can have.
test("the web port's first answer comes from a read of the computer, also while the Windows firewall is being read", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-resources-")));
	const port = freePort();
	const rpc = startQuestionRpc();
	const asked = Promise.withResolvers<void>();
	const told = Promise.withResolvers<void>();
	const firewall = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: async () => {
		asked.resolve();
		await told.promise;
		return new Response("0");
	} });
	const programs = join(root, "programs");
	mkdirSync(programs);
	writeFileSync(join(programs, powershellCommand("")[0]!), `#!/bin/sh\ncase "$*" in *HNetCfg.FwPolicy2*) exec curl -s ${firewall.url} ;; esac\nexit 1\n`, { mode: 0o755 });
	const starting = startQuestionGateway(root, port, freePort(), rpc.url, {
		preload: join(import.meta.dir, "../fixtures/win-platform-preload.ts"), path: `${programs}:${process.env.PATH}`,
	});
	try {
		await within(Promise.race([asked.promise, starting]), "a look at the firewall", 20_000);
		const response = await fetch(`http://127.0.0.1:${port}/api/resources`, { signal: AbortSignal.timeout(20_000) });
		const first = await response.json() as ResourceUse;
		console.log(`HOST_RESOURCES_FIRST ${JSON.stringify(first)}`);
		expect(response.status).toBe(200);
		expect(first.at).not.toBeNull();
	} finally {
		told.resolve();
		await starting.then(stopQuestionGateway, () => {});
		firewall.stop(true);
		rpc.stop();
		rmSync(root, { recursive: true, force: true });
	}
}, 60_000);
