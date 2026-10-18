import { strictEqual, ok } from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { Store } from "../../../src/store.ts";
import { WorkRouter } from "../../../src/work.ts";
import { startHarness, within, type Harness } from "../../../test/contract/harness.ts";

const root = new URL("../../../", import.meta.url).pathname;
const omoBin = "/Users/janos/.bun/install/global/node_modules/.bin/omo";
const finishedCount = Number(process.env.BUG92_FINISHED_COUNT ?? 200);
const ownedRoots: string[] = [];
const hostPids: number[] = [];
const results: unknown[] = [];
const deadline = Date.now() + 20 * 60_000;
let active: Harness | undefined;
let interrupted = false;
let safetyPsMs = 0;

async function command(args: string[]): Promise<string> {
	const proc = Bun.spawn(args, { cwd: root, stdout: "pipe", stderr: "pipe" });
	const [code, stdout, stderr] = await Promise.all([
		proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text(),
	]);
	if (code !== 0) throw new Error(`command_failed ${JSON.stringify(args)} ${code}: ${stderr}`);
	return stdout;
}

async function rss(pid: number): Promise<number> {
	const value = Number((await command(["ps", "-p", String(pid), "-o", "rss="])).trim());
	ok(Number.isFinite(value) && value > 0, "live host has a measured RSS");
	return value;
}

function checkBudget(): void {
	if (interrupted || Date.now() >= deadline) throw new Error("measurement_timebox_or_signal");
}

function seedSession(path: string, cwd: string, serial: number): number {
	const timestamp = "2026-10-18T00:00:00.000Z";
	const lines = [JSON.stringify({ type: "session", version: 3, id: crypto.randomUUID(), timestamp, cwd })];
	let parentId: string | null = null;
	for (let index = 0; index < 300; index++) {
		const id = index.toString(16).padStart(8, "0");
		const text = (`Session ${serial}, entry ${index}. ` +
			(index % 2 === 0
				? "Inspect the gateway command receipt, reconcile stored evidence, and report the validation result. "
				: "The command receipt was compared with durable session history. The implementation retains command identity and applies each report once. ") +
			"Files inspected: src/work.ts, src/store.ts. Runtime: isolated Bun RPC. Evidence includes command sequence, entry cursor, and lifecycle state. ")
			.padEnd(900, " The isolated fixture contains no credentials or external side effects.");
		const message = index % 2 === 0
			? { role: "user", content: [{ type: "text", text }], timestamp: Date.parse(timestamp) + index }
			: { role: "assistant", content: [{ type: "text", text }], api: "openai-completions",
				provider: "fake", model: "fake-1", stopReason: "stop", timestamp: Date.parse(timestamp) + index,
				usage: { input: 200, output: 200, cacheRead: 0, cacheWrite: 0, totalTokens: 400,
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
		lines.push(JSON.stringify({ type: "message", id, parentId, timestamp, message }));
		parentId = id;
	}
	const contents = lines.join("\n") + "\n";
	writeFileSync(path, contents);
	return Buffer.byteLength(contents);
}

async function measure(side: "before" | "after", Router: typeof WorkRouter): Promise<void> {
	checkBudget();
	const h = await startHarness({ omoBin });
	active = h;
	const fixtureRoot = dirname(h.home);
	ownedRoots.push(fixtureRoot);
	const db = new Store(join(h.home, "measurement-db"));
	let router: WorkRouter | undefined;
	let runningSession: string | undefined;
	const gate = `bug92_${side}_${crypto.randomUUID().replaceAll("-", "")}`;
	let gateHeld = false;
	let hostPid: number | undefined;
	try {
		db.createConversation("main", "main");
		let bytes = 0;
		let runningWork = "";
		let runningPath = "";
		for (let index = 0; index < finishedCount + 1; index++) {
			const sessionPath = join(h.sessionDir, `measure-${index}.jsonl`);
			bytes += seedSession(sessionPath, h.workDir, index);
			const { work, command: initial } = db.createWork({
				ownerConv: "main", title: "measurement", goal: "reconnect measurement", cwd: h.workDir, sessionPath,
				requestKey: `measure-${index}`, sourceSessionPath: join(h.sessionDir, "main.jsonl"),
				payload: { instructions: "isolated measurement" },
			});
			db.setWorkCommandDelivery(initial.id, "accepted");
			if (index < finishedCount) db.recordWorkUpdate(work.id, {
				sourceKey: `finished-${index}`, commandSeq: initial.seq, kind: "completed", summary: "finished", details: null,
			});
			else {
				runningWork = work.id;
				runningPath = sessionPath;
				db.observeWork(work.id, "running", "fixture_running");
			}
		}
		const opened = await h.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: runningPath, cwd: h.workDir, kind: "worker", retain_on_disconnect: true,
			permissionPreset: "read-only", auto_title: false,
			context: { zgw_role: "work", zgw_work: runningWork, zgw_conv: "main" },
		});
		runningSession = opened.sessionId;
		const held = await fetch(`${h.fakeModelUrl}/__control/hold/${gate}`, { method: "POST" });
		ok(held.ok);
		gateHeld = true;
		// Subscribe to the exact model gate before triggering the running turn.
		const entered = fetch(`${h.fakeModelUrl}/__control/entered/${gate}`, { signal: AbortSignal.timeout(60_000) });
		await h.omo.command("prompt", { sessionId: runningSession, message: `ZGW_TEST_WRITE_HOLD ${gate}` });
		ok((await entered).ok);
		strictEqual((await h.omo.command<{ isStreaming: boolean }>("get_state", { sessionId: runningSession })).isStreaming, true);

		const rows = (await command(["ps", "-axo", "pid=,ppid=,rss=,command="])).split("\n");
		const hosts = rows.filter((row) => row.includes(fixtureRoot) && row.includes("--mode rpc") && row.includes("senpi"));
		strictEqual(hosts.length, 1, `one isolated native host: ${hosts.join("\n")}`);
		const host = hosts[0];
		ok(host);
		const nativePid = Number(host.trim().split(/\s+/)[0]);
		hostPid = nativePid;
		hostPids.push(nativePid);
		console.log(`HOST ${side} ${host.trim()}`);
		let opens = 0;
		let entries = 0;
		const errors: unknown[] = [];
		const rpc = {
			get currentStatus() { return h.omo.currentStatus; },
			send: (frame: Parameters<typeof h.omo.send>[0]) => h.omo.send(frame),
			async command<T = unknown>(type: string, params: Record<string, unknown> = {}): Promise<T> {
				checkBudget();
				const result = await h.omo.command<T>(type, params);
				if (type === "get_entries" && typeof result === "object" && result !== null && "entries" in result && Array.isArray(result.entries)) {
					entries += result.entries.length;
				}
				if (type === "open_session" && ++opens % 25 === 0) {
					const started = performance.now();
					const rssKiB = await rss(nativePid);
					safetyPsMs += performance.now() - started;
					console.log(`PROGRESS ${side} opens=${opens} rssKiB=${rssKiB}`);
					if (rssKiB > 2_500_000) {
						interrupted = true;
						h.omo.stop();
						throw new Error("owned_host_rss_limit");
					}
				}
				return result;
			},
		};
		router = new Router(db, rpc, { sessionDir: h.sessionDir, permissionPreset: "read-only",
			onPublished() {}, onError: (error) => errors.push(error) });
		const rssBeforeKiB = await rss(hostPid);
		const safetyStart = safetyPsMs;
		const started = performance.now();
		await router.onStatus("ready");
		const recoveryMs = performance.now() - started;
		const rssAfterKiB = await rss(hostPid);
		strictEqual(errors.length, 0, errors.map(String).join("\n"));
		strictEqual(opens, side === "before" ? finishedCount + 1 : 1);
		strictEqual(db.getWork(runningWork)?.status, "running");
		strictEqual(entries >= (side === "before" ? 300 * (finishedCount + 1) : 300), true, "native history was actually read");
		const result = { side, finished: finishedCount, running: 1, hostPid, openSessionCount: opens,
			recoveryMs, rssBeforeKiB, rssAfterKiB, rssDeltaKiB: rssAfterKiB - rssBeforeKiB,
			entriesRead: entries, sessionEntries: 300, totalSeedBytes: bytes,
			safetyPsMs: safetyPsMs - safetyStart };
		results.push(result);
		console.log(`RESULT ${JSON.stringify(result)}`);
	} finally {
		router?.stop();
		if (h.omo.currentStatus === "ready") {
			if (runningSession) await h.omo.command("abort", { sessionId: runningSession }).catch((e) => console.log(`ABORT_CLEANUP ${String(e)}`));
			if (gateHeld) await fetch(`${h.fakeModelUrl}/__control/release/${gate}`, { method: "POST", signal: AbortSignal.timeout(10_000) }).catch((e) => console.log(`GATE_CLEANUP ${String(e)}`));
			// Close sequentially: harness.stop's parallel attachment of 201 sessions would exceed its native queue.
			const listed = await h.omo.command<{ sessions: { sessionId: string }[] }>("list_sessions", { include_workers: true });
			for (const session of listed.sessions) await h.omo.command("close_session", { sessionId: session.sessionId });
		}
		db.close();
		await h.stop();
		active = undefined;
		strictEqual(existsSync(fixtureRoot), false, "fixture directory removed");
		const remaining = await command(["ps", "-axo", "pid=,command="]);
		strictEqual(remaining.includes(fixtureRoot), false, "no owned command references fixture root");
		console.log(`CLEANUP ${side} root=${fixtureRoot} removed=true hostPid=${hostPid} stopped=true`);
	}
}

for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => {
	interrupted = true;
	active?.omo.stop();
});

try {
	const beforeSha = (await command(["git", "rev-parse", "62774b5^"])).trim();
	const afterSha = (await command(["git", "rev-parse", "HEAD"])).trim();
	const baselineSource = (await command(["git", "show", `${beforeSha}:src/work.ts`]))
		.replace(/from "(\.\/[^"]+)"/g, (_, relative: string) => `from "${pathToFileURL(join(root, "src", relative)).href}"`);
	const transpiled = new Bun.Transpiler({ loader: "ts" }).transformSync(baselineSource);
	const baseline: typeof import("../../../src/work.ts") = await import(`data:text/javascript;base64,${Buffer.from(transpiled).toString("base64")}`);
	console.log(`METHOD ${JSON.stringify({ beforeSha, afterSha, omoBin, input: `${finishedCount} finished + 1 genuinely streaming native work; 300 alternating user/assistant JSONL entries per session, about 900 characters per message`,
		timing: "onStatus(ready) entry through resolved work recovery; fixture setup and transport handshake excluded",
		isolation: "fresh independent host and temp HOME per side; one host at a time", rss: "ps -p nativeHostPid -o rss=, KiB; no forced GC" })}`);
	await within((async () => {
		// BUG92_SIDES=after measures only the fixed router (the pre-fix side passes the owned-host RSS bound near 100 works).
		if (process.env.BUG92_SIDES !== "after") await measure("before", baseline.WorkRouter);
		await measure("after", WorkRouter);
	})(), "paired measurement", 20 * 60_000);
	console.log(`SUMMARY ${JSON.stringify({ results, ownedRoots, hostPids })}`);
} catch (error) {
	interrupted = true;
	console.error(error);
	process.exitCode = 1;
} finally {
	if (active) {
		active.omo.stop();
		await active.stop();
	}
}
