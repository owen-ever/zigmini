// Improvement 514 todo 22 heavy check (kind: test). Run from the worktree root through the known-good launcher:
//   env -u ZIGMINI_HOME -u ZGW_HOME bun ~/Developer/zigmini-gateway-wt/heavy-known-good-a094f6da/host/heavy-slot.ts run test --clean-env --limit 15 -- bun .omo/evidence/heavy-slots-514/task-22-heavy.ts
// Starts the contract bridge, test engine and fake model (test/contract/harness.ts) and this branch's gateway with a temp home
// and an isolated port (127.0.0.1). Main starts two works that hold at a fake-model gate; two fake waiters of live owned
// processes, one per work, wait in the isolated slot folder (A asked first). The operator writes in main's chat, the fake
// model makes main call zgw_heavy_order front for B, and B's waiter is first in .work-order.json and in the tool's answer.
// Then a third work's report starts a main turn that the fake model holds open (no operator message in it); the exact
// request the bridge tool sends is refused with 403 operator_message_required and the order stays. Everything is stopped
// and removed at the end. `--dry-run` starts nothing: it checks the helpers on a temp folder. One JSON line; exit 1 on a failed step.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { Envelope } from "../../../src/protocol.ts";
import { readWorkOrder, WORK_ORDER_FILE } from "../../../src/heavy-schedule.ts";
import { isAlive, readHeavySlots } from "../../../src/heavy-slots.ts";
import { freePort, type Harness, isolatedBridgeEnvironment, startHarness, waitForLine, within } from "../../../test/contract/harness.ts";
import { connectSocket, type SocketClient } from "../../../test/contract/question-notifications.harness.ts";
import { testTrashEnv } from "../../../test/fixtures/owned-temp.ts";

const ROOT = join(import.meta.dir, "../../..");
const DRY = process.argv.includes("--dry-run");
const HOLD = "hs514t22hold";
const REPORT_HOLD = "hs514t22report";
const REPORT_GATE = "hs514t22publish";
const steps: { step: string; ok: boolean; detail: unknown }[] = [];
const cleanup: Record<string, unknown> = {};
const tilde = (text: string) => process.env.HOME ? text.replaceAll(process.env.HOME, "~") : text;
let failure: string | null = null;

type Json = Record<string, any>;
type Proc = ReturnType<typeof Bun.spawn>;

function check(step: string, ok: boolean, detail: unknown): void {
	steps.push({ step, ok, detail });
	if (!ok) throw new Error(`step failed: ${step} ${tilde(JSON.stringify(detail))}`);
}

function waitMarker(slots: string, pid: number, session: string, startedAt: string): string {
	const path = join(slots, `.wait-${pid}.json`);
	writeFileSync(path, JSON.stringify({ v: 1, kind: "test", command: `bun test fake-waiter-${pid}`, startedAt, session }));
	return path;
}

/** The tool's own answer out of the fake model's final text (`ZGW_TOOL_RESULT <tool result>`). */
function toolResult(events: readonly Envelope[]): unknown {
	const final = events.find((event) => event.type === "message.final" && event.conv === "main" &&
		String((event.data as { text?: unknown }).text).startsWith("ZGW_TOOL_RESULT "));
	if (!final) throw new Error("no tool result in main's turn");
	const text = String((final.data as { text: string }).text).slice("ZGW_TOOL_RESULT ".length);
	try {
		return JSON.parse(text) as unknown;
	} catch {
		return text;
	}
}

let h = null as Harness | null;
let root = "";
let gateway = null as { proc: Proc; drained: Promise<void> } | null;
let web = null as SocketClient | null;
const sleepers: Proc[] = [];
const logs: string[] = [];

/** Resolves with the first event from `from` on that matches; each socket frame wakes it, no timer polls. */
function nextEvent(label: string, predicate: (event: Envelope) => boolean, from: number, timeoutMs = 120_000): Promise<Envelope> {
	const client = web!;
	const found = () => client.events.slice(from).find(predicate);
	const now = found();
	if (now) return Promise.resolve(now);
	const seen = Promise.withResolvers<Envelope>();
	const listener = () => {
		const event = found();
		if (event) seen.resolve(event);
	};
	client.socket.addEventListener("message", listener);
	return within(seen.promise, label, timeoutMs).finally(() => client.socket.removeEventListener("message", listener));
}

async function mainTurn(text: string): Promise<Envelope[]> {
	const mark = web!.events.length;
	web!.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
	await nextEvent(`main turn: ${text.slice(0, 50)}`, (event) => event.type === "turn.completed" && event.conv === "main", mark);
	return web!.events.slice(mark);
}

const mainTool = async (name: string, args: Json) => toolResult(await mainTurn(`ZGW_TEST_TOOL ${JSON.stringify({ name, args })}`));

/**
 * Re-reads `.work-order.json` on every gateway frame until `done` holds. The gateway's slot watch writes the file in the same
 * callback that schedules the work-status frame, so a frame always follows a new order.
 */
async function orderWhen(dir: string, done: (order: ReturnType<typeof readWorkOrder>) => boolean, label: string): Promise<ReturnType<typeof readWorkOrder>> {
	const deadline = performance.now() + 60_000;
	for (;;) {
		const mark = web!.events.length;
		const order = readWorkOrder(dir);
		if (done(order)) return order;
		const left = deadline - performance.now();
		if (left <= 0) throw new Error(`${label}: ${JSON.stringify([...order])}`);
		await nextEvent(label, () => true, mark, left);
	}
}

async function dryRun(): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-hs514-t22-dry-"));
	try {
		const sleeper = Bun.spawn(["/bin/sleep", "60"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
		sleepers.push(sleeper);
		const marker = waitMarker(dir, sleeper.pid, "zgw-work-dry.jsonl", new Date().toISOString());
		const snapshot = readHeavySlots(dir);
		check("dry: the slot reader sees the fake waiter of a live owned process", snapshot.waiting.length === 1 && snapshot.waiting[0]!.pid === sleeper.pid, basename(marker));
		const answer = { action: "front", work_id: "w1", prioritized: true, queue: [{ pid: 1, position: 1 }] };
		const events = [{ type: "message.final", conv: "main", data: { text: `ZGW_TOOL_RESULT ${JSON.stringify(answer)}` } }] as unknown as Envelope[];
		check("dry: the tool answer is read back from main's final text", JSON.stringify(toolResult(events)) === JSON.stringify(answer), null);
		check("dry: free port probe binds 127.0.0.1", freePort() > 0, null);
		check("dry: gateway entry and fake model exist", existsSync(join(ROOT, "src/main.ts")) && existsSync(join(ROOT, "test/fixtures/fake-model.ts")), null);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

async function live(): Promise<void> {
	const port = freePort();
	const lanPort = freePort();
	const base = `http://127.0.0.1:${port}`;
	h = await startHarness({ workUrl: base });
	root = dirname(h.home);
	const gatewayHome = join(root, "gateway-home");
	const slots = join(gatewayHome, "heavy-slots");
	for (const dir of ["data", "transcripts", "media"]) mkdirSync(join(gatewayHome, dir), { recursive: true });
	const token = join(h.home, "secrets", "omo-ws-token");
	const env = {
		...Object.fromEntries(Object.entries(isolatedBridgeEnvironment(process.env)).filter(([key]) => !/^(?:ZGW|ZIGMINI)_/.test(key))),
		HOME: join(root, "home"), TMPDIR: root, ZIGMINI_HOME: gatewayHome, ZGW_HOME: gatewayHome,
		ZGW_HOST: "127.0.0.1", ZGW_PORT: String(port), ZGW_LAN_HOST: "127.0.0.1", ZGW_LAN_PORT: String(lanPort),
		ZGW_WEB_DIR: join(ROOT, "web"), ZGW_OMO_URL: h.url, ZGW_OMO_TOKEN_FILE: token,
		ZGW_OMO_CWD: h.workDir, ZGW_OMO_SESSION_DIR: h.sessionDir, ZGW_OMO_AGENT_DIR: h.agentDir, ZGW_OMO_PERMISSION_PRESET: "full-access",
		ZGW_SESSION_SWEEP_MS: "600000", ZGW_REMINDER_TICK_MS: "600000", ZGW_SCHEDULE_FILE: join(root, "missing-schedule.json"),
		ZIGMINI_REGISTRY_URL: "http://127.0.0.1:9", ...testTrashEnv(join(root, "test-trash")),
	};
	const proc = Bun.spawn(["bun", "src/main.ts"], { cwd: ROOT, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const watched = waitForLine(proc, /zigmini-gateway listening on/, "gateway", 120_000, (text) => { logs.push(text); });
	gateway = { proc, drained: watched.drained };
	await watched.ready;
	web = await connectSocket(`ws://127.0.0.1:${port}/ws`);
	web.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", version: "0.1.0" } }));
	await nextEvent("gateway OMO ready", (event) => (event.type === "state.snapshot" && (event.data as Json).omo === "ready") ||
		(event.type === "omo.status" && (event.data as Json).status === "ready"), 0);
	check("isolated gateway started", proc.exitCode === null, { port });

	const switched = await fetch(`${base}/api/settings/heavy-slots`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: true }) });
	check("heavy-slot switch on in the isolated home", switched.status === 200 && existsSync(slots), switched.status);
	for (const gate of [HOLD, REPORT_HOLD, REPORT_GATE]) {
		check(`fake-model gate ${gate}`, (await fetch(`${h.fakeModelUrl}/__control/hold/${gate}`, { method: "POST" })).ok, null);
	}
	const start = async (title: string, instructions: string) => {
		const result = await mainTool("zgw_work_start", { title, goal: "heavy order check", cwd: h!.workDir, instructions }) as Json;
		const work = result.work as { id: string; sessionPath: string } | undefined;
		if (!work) throw new Error(`work not started: ${JSON.stringify(result)}`);
		return work;
	};
	const a = await start("t22 A", `fixture:hold:${HOLD}`);
	const b = await start("t22 B", `fixture:hold:${HOLD}`);
	check("main started two works that hold", a.id !== b.id, { a: a.id, b: b.id });
	const asked = Date.now() - 60_000;
	const [sleepA, sleepB] = [0, 1].map(() => {
		const sleeper = Bun.spawn(["/bin/sleep", "900"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
		sleepers.push(sleeper);
		return sleeper;
	}) as [Proc, Proc];
	waitMarker(slots, sleepA.pid, basename(a.sessionPath), new Date(asked).toISOString());
	waitMarker(slots, sleepB.pid, basename(b.sessionPath), new Date(asked + 5_000).toISOString());
	const plain = await orderWhen(slots, (order) => order.has(sleepA.pid) && order.has(sleepB.pid), "both waiters in .work-order.json");
	check("before: both waiters published without a priority", plain.get(sleepA.pid)?.priority === null && plain.get(sleepB.pid)?.priority === null,
		[...plain].map(([pid, entry]) => [pid === sleepA.pid ? "A" : "B", entry.priority]));

	const answer = await mainTool("zgw_heavy_order", { action: "front", work_id: b.id }) as Json;
	const queue = (answer.queue ?? []) as Json[];
	const fileOrder = readWorkOrder(slots);
	check("operator turn: B's waiter is first in the tool's answer", answer.prioritized === true && queue[0]?.pid === sleepB.pid && queue[0]?.position === 1 &&
		queue[0]?.work_id === b.id && queue[1]?.pid === sleepA.pid && queue[1]?.position === 2,
		queue.map((item) => ({ who: item.pid === sleepA.pid ? "A" : "B", position: item.position, prioritized: item.prioritized, expected_start: item.expected_start })));
	check("operator turn: B's waiter has priority 0 in .work-order.json", fileOrder.get(sleepB.pid)?.priority === 0 && fileOrder.get(sleepA.pid)?.priority === null,
		{ A: fileOrder.get(sleepA.pid)?.priority, B: fileOrder.get(sleepB.pid)?.priority });
	check("one log line names the work and the message seq, not the text", logs.join("").includes(`operator order front work ${b.id} (message `) &&
		!logs.join("").includes("ZGW_TEST_TOOL"), null);

	const reporter = await start("t22 report", `fixture:hold:${REPORT_HOLD}\nfixture:report:${REPORT_GATE}`);
	check("report work released", (await fetch(`${h.fakeModelUrl}/__control/release/${REPORT_HOLD}`, { method: "POST" })).ok, reporter.id);
	const entered = await within(fetch(`${h.fakeModelUrl}/__control/entered/${REPORT_GATE}`).then((response) => response.json()), "main held in the report turn", 120_000);
	check("main is inside the turn the work report started", (entered as Json).entered === REPORT_GATE, entered);
	const known = new Set([a.sessionPath, b.sessionPath, reporter.sessionPath].map((path) => basename(path)));
	const mainFiles = readdirSync(h.sessionDir, { recursive: true }).map(String).filter((name) => name.endsWith(".jsonl") && !known.has(basename(name)));
	check("main's session file found", mainFiles.length === 1, mainFiles.length);
	const mainPath = join(h.sessionDir, mainFiles[0]!);
	const refused = await fetch(`${base}/internal/work`, { method: "POST",
		headers: { authorization: `Bearer ${readFileSync(token, "utf8").trim()}`, "content-type": "application/json" },
		body: JSON.stringify({ operation: "heavy_order", requestKey: JSON.stringify([mainPath, "call_report_turn"]), sourceSessionPath: mainPath, payload: { action: "clear", work_id: b.id } }) });
	const refusedBody = await refused.json();
	check("report turn: the same tool request is refused", refused.status === 403 && JSON.stringify(refusedBody) === JSON.stringify({ error: "operator_message_required" }),
		{ status: refused.status, body: refusedBody });
	check("report turn: the order did not change", readWorkOrder(slots).get(sleepB.pid)?.priority === 0, null);
	await fetch(`${h.fakeModelUrl}/__control/release/${REPORT_GATE}`, { method: "POST" });
	const real = join(process.env.HOME ?? "", ".zigmini", "heavy-slots");
	const ours = new Set([sleepA.pid, sleepB.pid].map((pid) => `.wait-${pid}.json`));
	check("the real slot folder holds none of this run's markers", !existsSync(real) || !readdirSync(real).some((name) => ours.has(name)), null);
}

try {
	await (DRY ? dryRun() : live());
} catch (error) {
	failure = tilde(error instanceof Error ? error.message : String(error));
} finally {
	for (const sleeper of sleepers) {
		sleeper.kill("SIGKILL");
		await sleeper.exited;
	}
	cleanup.sleepersAlive = sleepers.filter((sleeper) => isAlive(sleeper.pid)).length;
	if (h) {
		for (const gate of [HOLD, REPORT_HOLD, REPORT_GATE]) await fetch(`${h.fakeModelUrl}/__control/release/${gate}`, { method: "POST" }).catch(() => {});
	}
	await web?.close().catch(() => {});
	if (gateway) {
		const { proc, drained } = gateway;
		if (proc.exitCode === null) proc.kill("SIGTERM");
		await within(proc.exited, "gateway exit", 30_000).catch(() => { proc.kill("SIGKILL"); });
		await proc.exited;
		await within(drained, "gateway output drained", 30_000).catch(() => {});
		cleanup.gatewayAlive = isAlive(proc.pid);
		if (failure) cleanup.gatewayLogTail = logs.join("").split("\n").slice(-30).map(tilde);
	}
	if (h) {
		const owned = Bun.spawn(["python3", join(ROOT, "test/fixtures/owned-processes.py"), root], { stdin: "ignore", stdout: "pipe", stderr: "ignore" });
		const text = await new Response(owned.stdout).text();
		await owned.exited;
		cleanup.ownedProcesses = (JSON.parse(text || "{}") as { remaining?: number[] }).remaining?.length ?? null;
		await h.stop().catch((error: unknown) => { cleanup.harnessStop = String(error); });
		cleanup.tempRemoved = !existsSync(root);
	}
	if (cleanup.sleepersAlive !== 0 || cleanup.gatewayAlive === true || (h && cleanup.tempRemoved !== true)) failure ??= "cleanup failed";
}

console.log(JSON.stringify({ task: "improvement-514-todo-22-heavy", dry: DRY, ok: failure === null, failure, steps, cleanup }));
process.exit(failure === null ? 0 : 1);
