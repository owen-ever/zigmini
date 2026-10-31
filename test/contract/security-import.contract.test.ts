import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import { startHarness, waitForLine, within } from "./harness.ts";

const ROOT = join(import.meta.dir, "../..");
const baselinePath = "/api/settings/security-check/baseline";

function isolatedPort(exclude?: number): number {
	for (let port = 18640; port <= 18660; port++) {
		if (port === exclude) continue;
		try {
			const probe = Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response() });
			probe.stop(true);
			return port;
		} catch (error) {
			if (!(error instanceof Error) || !("code" in error) || error.code !== "EADDRINUSE") throw error;
		}
	}
	throw new Error("security_import_ports_unavailable");
}

test("CLI imports into an isolated gateway, previews without writes and fails when the gateway stops", async () => {
	// Given: a real isolated gateway and a synthetic list outside its data directory.
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-security-import-")));
	const list = join(root, "list");
	const first = ["zor", "blax"].join("");
	const second = ["quux", "mizzle"].join("");
	writeFileSync(list, `${first.toUpperCase()}\n${second}\n${first}\nlocalhost\n`);
	const webPort = isolatedPort();
	const appPort = isolatedPort(webPort);
	let gateway: Subprocess<"ignore", "pipe", "pipe"> | undefined;
	let drained: Promise<void> | undefined;
	let harness: Awaited<ReturnType<typeof startHarness>> | undefined;
	try {
		harness = await startHarness();
		const env = {
			...process.env, HOME: root, ZIGMINI_HOME: harness.home, ZGW_HOME: harness.home,
			ZGW_HOST: "127.0.0.1", ZGW_PORT: String(webPort), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(appPort),
			ZGW_DATA_DIR: join(root, "data"), ZGW_OMO_URL: harness.url,
			ZGW_OMO_TOKEN_FILE: join(harness.home, "secrets", "omo-ws-token"),
			ZGW_OMO_CWD: harness.workDir, ZGW_OMO_SESSION_DIR: harness.sessionDir, ZGW_OMO_PERMISSION_PRESET: "read-only",
			ZGW_TRANSCRIPT_DIR: join(root, "transcripts"), ZGW_MEDIA_DIR: join(root, "media"), ZGW_MEDIA_HOST_DIR: "",
			ZGW_STT_TOKEN_FILE: "", ZGW_TTS_TOKEN_FILE: "", ZGW_NOTION_TOKEN_FILE: join(root, "no-notion-token"),
			ZGW_SCHEDULE_FILE: join(root, "schedule.json"),
		};
		gateway = Bun.spawn(["bun", join(ROOT, "src/main.ts")], {
			cwd: ROOT, env, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		});
		const monitor = waitForLine(gateway, /zigmini-gateway listening/, "import gateway", 30_000, () => {});
		drained = monitor.drained;
		await monitor.ready;
		const cli = async (args: readonly string[]) => {
			const child = Bun.spawn(["bun", join(ROOT, "src/cli/main.ts"), "security", ...args], {
				cwd: ROOT, env, stdin: "ignore", stdout: "pipe", stderr: "pipe",
			});
			const [out, err, code] = await within(Promise.all([
				new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
			]), "import CLI exit", 20_000).finally(() => {
				if (child.exitCode === null) child.kill("SIGKILL");
			});
			for (const value of [first, second, root]) expect(out + err).not.toContain(value);
			return { out, err, code };
		};
		const readBaseline = async (): Promise<{ revision: number; terms: { value: string }[] }> => {
			const response = await fetch(`http://127.0.0.1:${webPort}${baselinePath}`, { signal: AbortSignal.timeout(10_000) });
			expect(response.status).toBe(200);
			return response.json();
		};
		const marker = join(harness.home, "secrets", "baseline-imported");
		const initial = await readBaseline();

		// When: previewing the same command that will perform the import.
		const preview = await cli(["import-baseline", "--from", list, "--dry-run"]);
		// Then: only counts are returned, with no term, revision or receipt change.
		expect(preview.code).toBe(0);
		expect(preview.err).toBe("");
		expect(JSON.parse(preview.out)).toEqual({ read: 4, added: 2, duplicates: 1, rejected: 1 });
		expect(await readBaseline()).toEqual(initial);
		expect(existsSync(marker)).toBe(false);

		// When: importing twice through the registered CLI.
		const imported = await cli(["import-baseline", "--from", list]);
		// Then: terms and the private receipt are persisted once.
		expect(imported.code).toBe(0);
		expect(JSON.parse(imported.out)).toEqual({ read: 4, added: 2, duplicates: 1, rejected: 1 });
		const after = await readBaseline();
		expect(after.revision).toBe(initial.revision + 2);
		expect(after.terms.map((term) => term.value).sort()).toEqual([first, second].sort());
		const receipt = JSON.parse(readFileSync(marker, "utf8"));
		expect(receipt).toMatchObject({ count: 2, source: "~/list" });
		expect(Number.isFinite(Date.parse(receipt.importedAt))).toBe(true);
		expect(statSync(marker).mode & 0o777).toBe(0o600);
		expect(statSync(join(harness.home, "secrets")).mode & 0o777).toBe(0o700);
		expect(readFileSync(list, "utf8")).toContain(first.toUpperCase());
		const repeated = await cli(["import-baseline", "--from", list]);
		expect(repeated.code).toBe(0);
		expect(JSON.parse(repeated.out)).toEqual({ read: 4, added: 0, duplicates: 3, rejected: 1 });
		expect(await readBaseline()).toEqual(after);
		const invalid = await cli(["import-baseline", "--direct-db"]);
		expect(invalid.code).toBe(2);

		// When: the gateway exits before the next import.
		gateway.kill("SIGTERM");
		await within(gateway.exited, "import gateway exit", 30_000);
		const receiptBefore = readFileSync(marker, "utf8");
		const offline = await cli(["import-baseline", "--from", list]);
		// Then: the CLI fails closed and leaves the receipt untouched.
		expect(offline.code).toBe(2);
		expect(offline.err.length).toBeGreaterThan(0);
		expect(readFileSync(marker, "utf8")).toBe(receiptBefore);
		expect(harness.fakeModelRequests()).toEqual([]);
	} finally {
		const errors: unknown[] = [];
		if (gateway) {
			try {
				if (gateway.exitCode === null) gateway.kill("SIGTERM");
				await within(gateway.exited, "import gateway cleanup", 30_000);
			} catch (error) {
				errors.push(error);
				gateway.kill("SIGKILL");
				await within(gateway.exited, "import forced cleanup", 10_000);
			}
			try { if (drained) await within(drained, "import gateway pipes", 10_000); }
			catch (error) { errors.push(error); }
		}
		try { await harness?.stop(); } catch (error) { errors.push(error); }
		const cleanup = Bun.spawn(["python3", join(ROOT, "test/fixtures/owned-processes.py"), root, "--stop"], {
			cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "pipe",
		});
		await new Response(cleanup.stdout).text();
		const cleanupError = await new Response(cleanup.stderr).text();
		if (await cleanup.exited !== 0) errors.push(new Error(`import_owned_cleanup_failed:${cleanupError}`));
		if (errors.length === 0) rmSync(root, { recursive: true, force: true });
		if (errors.length) throw new AggregateError(errors, "import contract cleanup failed");
		expect(existsSync(root)).toBe(false);
	}
}, 180_000);
