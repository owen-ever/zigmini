import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, watch } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ENGINE_MEMORY_FILE, readEngines } from "../../src/engine-memory.ts";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import type { ResourceUse } from "../../src/host-resources.ts";
import { bridgeLiveness, bridgeStatus, GenerationRouter } from "../../src/omo/generations.ts";
import { type SlotRecord, writeRegistry } from "../../src/runtime/slots.ts";
import { processReader } from "../../src/runtime/tree-use.ts";
import { freezeTree } from "../fixtures/freeze-tree.ts";
import { testTrashEnv } from "../fixtures/owned-temp.ts";
import { waitingLauncher } from "../fixtures/waiting-launcher.ts";
import { freePort, isolatedBridgeEnvironment, omoUnderTest, startHarness, waitForLine, within } from "./harness.ts";

// Bug 949: the gateway writes down what each engine process uses. Real bridges and engines on the fake model, in a home of their own.

const ROOT = join(import.meta.dir, "../..");
const MB = 1024 ** 2;

/** Linux has no reader (src/runtime/tree-use.ts), so there the footprint is unknown. */
function expectFootprint(value: unknown, least: number): void {
	if (processReader() === null) expect(value).toBeNull();
	else expect(value).toBeGreaterThan(least);
}

function slot(name: "a" | "b", state: SlotRecord["state"], port: number): SlotRecord {
	return { slot: name, state, port, version: "contract", snapshot: null, engine: null, since: new Date().toISOString() };
}

test("bug 949: two engines are read side by side, their sessions stay as they are, and a frozen engine holds nothing up", async () => {
	const h = await startHarness();
	const stops: (() => void)[] = [];
	try {
		const bPort = freePort();
		writeRegistry(join(h.home, "run", "runtime-slots.json"), { schema: 1, slots: [slot("a", "active", Number(new URL(h.url).port)), slot("b", "starting", bPort)] });
		const b = await h.spawnBridge({ ZGW_RUNTIME_SLOT: "b", ZGW_OMO_PORT: String(bPort) }, "bridge-b");
		const events: OmoEvent[] = [];
		const ready = Promise.withResolvers<void>();
		const router = new GenerationRouter([{ slot: "a", url: h.url }, { slot: "b", url: b.url }], "a", {
			connect: (endpoint, handlers) => new OmoClient(endpoint.url, h.token, handlers, crypto.randomUUID()),
			liveness: (endpoint) => bridgeLiveness(endpoint.url, h.token), log: () => {},
		}, { onEvent: (event) => events.push(event), onStatus: (status) => { if (status === "ready") ready.resolve(); } });
		stops.push(() => router.stop());
		router.start();
		await within(ready.promise, "router ready", 60_000);
		const { sessionId } = await router.command<{ sessionId: string }>("open_session", {
			sessionPath: join(h.sessionDir, "main.jsonl"), cwd: h.workDir, kind: "interactive", retain_on_disconnect: true, auto_title: false, context: { zgw_role: "main", zgw_conv: "main" },
		});
		const rows = async () => (await router.command<{ sessions: Record<string, unknown>[] }>("list_sessions", { include_workers: true })).sessions
			.map((row) => [row.sessionId, row.status, row.activity, row.attachments]);
		const reads = { engines: () => router.engines(), bridge: (url: string) => bridgeStatus(url, h.token), reader: processReader };
		const before = await rows();
		const seen = events.length;

		const [first, second] = await readEngines(reads);
		console.log(`ENGINE_MEMORY ${JSON.stringify([first, second])}`);
		expect([first?.sessions, second?.sessions, second?.heapBytes]).toEqual([1, 0, null]);
		expect(first?.heapBytes).toBeGreaterThan(20 * MB);
		for (const use of [first, second]) {
			expectFootprint(use?.footprintBytes, 50 * MB);
			expect(use?.engine).toMatch(/^[\w.-]+$/);
			expect(Date.now() - (use?.startedAt ?? 0)).toBeLessThan(300_000);
		}
		expect(first?.pid).not.toBe(second?.pid);
		expect(await rows()).toEqual(before);
		expect(events.slice(seen).filter((event) => event.sessionId === sessionId)).toEqual([]);

		const frozen = freezeTree(first?.pid ?? 0);
		stops.push(() => { for (const pid of frozen) process.kill(pid, "SIGCONT"); });
		const [busy, other] = await readEngines(reads, 500);
		expect([busy?.pid, busy?.heapBytes, busy?.sessions, other?.sessions]).toEqual([first?.pid, null, null, 0]);
		expectFootprint(busy?.footprintBytes, 50 * MB);
	} finally {
		for (const stop of stops.reverse()) stop();
		await h.stop();
	}
}, 300_000);

test.skipIf(processReader() === null)("bug 984: behind a launcher that waits for it, as on Windows, the engine itself is read, and so is the one after it", async () => {
	const kernel = processReader()!;
	const dir = mkdtempSync(join(tmpdir(), "zgw-waiting-launcher-"));
	const stops: (() => void | Promise<void>)[] = [() => rmSync(dir, { recursive: true, force: true })];
	try {
		const h = await startHarness({ omoBin: waitingLauncher(dir, omoUnderTest()) });
		stops.push(() => h.stop());
		let ready = Promise.withResolvers<void>();
		const client = new OmoClient(h.url, h.token, { onEvent: () => {}, onStatus: (status) => { if (status === "ready") ready.resolve(); } }, crypto.randomUUID());
		stops.push(() => client.stop());
		client.start();
		const reads = {
			engines: () => [{ url: h.url, info: client.protocolInfo, ask: <T>(type: string, params: Record<string, unknown>) => client.command<T>(type, params) }],
			bridge: (url: string) => bridgeStatus(url, h.token), reader: processReader,
		};
		const readBoth = async () => {
			await within(ready.promise, "engine ready", 90_000);
			const launcher = (await bridgeStatus(h.url, h.token))?.omoPid ?? 0;
			const [use] = await readEngines(reads);
			const started = kernel.children(launcher);
			console.log(`ENGINE_BEHIND_LAUNCHER ${JSON.stringify({ launcher, launcherBytes: kernel.use(launcher)?.bytes, started: started.map((pid) => [pid, kernel.use(pid)?.bytes]), use })}`);
			expect(started).toHaveLength(1);
			expect(use?.pid).toBe(started[0]!);
			expectFootprint(use?.footprintBytes, 50 * MB);
			return started[0]!;
		};

		const first = await readBoth();
		ready = Promise.withResolvers<void>();
		process.kill(first, "SIGKILL");
		expect(await readBoth()).not.toBe(first);
	} finally {
		for (const stop of stops.reverse()) await stop();
	}
}, 300_000);

test("bug 949: the gateway writes a line when an engine is ready and goes on with the engine after it", async () => {
	const h = await startHarness();
	const root = dirname(h.home);
	const home = join(root, "gateway-home");
	const logs = join(home, "logs");
	for (const dir of ["data", "transcripts", "media", "run", "logs"]) mkdirSync(join(home, dir), { recursive: true });
	const lines = () => existsSync(join(logs, ENGINE_MEMORY_FILE))
		? readFileSync(join(logs, ENGINE_MEMORY_FILE), "utf8").trimEnd().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>) : [];
	const lineOf = async (label: string, wanted: (pid: unknown) => boolean) => {
		const hit = Promise.withResolvers<Record<string, unknown>>();
		const look = () => { const line = lines().find(({ pid }) => typeof pid === "number" && wanted(pid)); if (line) hit.resolve(line); };
		const watcher = watch(logs, look);
		look();
		return within(hit.promise, label, 90_000).finally(() => watcher.close());
	};
	const port = freePort();
	const enginePid = async () => (await bridgeStatus(h.url, h.token))?.omoPid ?? 0;
	let output = "";
	const gateway = Bun.spawn(["bun", "src/main.ts"], {
		cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe", env: {
			...Object.fromEntries(Object.entries(isolatedBridgeEnvironment(process.env)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key))),
			HOME: join(root, "home"), ZIGMINI_HOME: home, ZGW_HOME: home, ZGW_HOST: "127.0.0.1", ZGW_PORT: String(port), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(freePort()),
			ZGW_WEB_DIR: join(ROOT, "web"), ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: join(h.home, "secrets", "omo-ws-token"),
			ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_AGENT_DIR: h.agentDir, ZGW_SESSION_SWEEP_MS: "600000", ZGW_REMINDER_TICK_MS: "600000",
			ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9", ...testTrashEnv(join(root, "test-trash")),
		},
	});
	const watched = waitForLine(gateway, /zigmini-gateway listening on/, "gateway", 120_000, (text) => { output = (output + text).slice(-6_000); });
	try {
		await watched.ready;
		const pid = await enginePid();
		const first = await lineOf("line of the first engine", (one) => one === pid);
		expect(Object.keys(first)).toEqual(["at", "engine", "pid", "upSeconds", "heapMb", "footprintMb", "sessions", "works"]);
		expectFootprint(first.footprintMb, 50);
		expect(first.works).toBe(0);
		// Improvement 953: the app reads the same engine from the gateway.
		const use = await (await fetch(`http://127.0.0.1:${port}/api/resources`, { signal: AbortSignal.timeout(20_000) })).json() as ResourceUse;
		expectFootprint(use.engine && use.engine.usedBytes, 50 * MB);

		process.kill(pid, "SIGKILL");
		const second = await lineOf("line of the engine after it", (one) => one !== pid);
		console.log(`ENGINE_MEMORY_LINES ${JSON.stringify(lines())}`);
		expect(second.pid).toBe(await enginePid());
		expectFootprint(second.footprintMb, 50);
		expect(lines()[0]).toEqual(first);
	} catch (error) {
		throw new Error(`${error instanceof Error ? error.stack : String(error)}\n--- gateway ---\n${output}\n--- engine ---\n${h.processLog().slice(-3_000)}`);
	} finally {
		gateway.kill("SIGTERM");
		await within(gateway.exited, "gateway exit", 30_000);
		await within(watched.drained, "gateway output drained", 30_000);
		await h.stop();
	}
}, 300_000);
