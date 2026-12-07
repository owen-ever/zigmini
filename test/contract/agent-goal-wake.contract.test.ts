import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";
import { engineDescription } from "../fixtures/agent-tool-engine.ts";
import { startTerminalWorld, type Exec, type Frame, type TerminalWorld } from "../fixtures/agent-terminal-engine.ts";
import { callLine, childModel } from "../fixtures/agent-child-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import type { EngineBinding } from "../../src/agent/tool-delivery.ts";
import { messageReceiptId, originalInput } from "../../src/engine/original-input.ts";
import { CATALOG } from "../../src/agent/tool-catalog.ts";

// Plan agent-isolation-review-20261114 todo 17: a registered agent's goal, todo and schedule state stays its own, and every wake the engine
// starts by itself (a goal continuation, a scheduled prompt) is admitted against the agent's current grant, a user stop and the Hub's bind.
// update_goal "blocked" is refused while a resumption channel is live or before the same blocker lasted three goal turns. Real engine host
// started like the production bridge; the managed agent is bound by the Hub; the model is the local scripted model of
// test/fixtures/agent-child-engine.ts (a user message line "CALL <tool> <json>" makes it call that tool). Synthetic markers only.

const AGENT = "agent-t17";
const CONV = "conv-t17";
const SELF = ["self"] as const;
const WAIT_MS = 60_000;
const SELF_TOOLS = ["todo", "create_goal", "update_goal", "get_goal", "schedule_prompt", "schedule_wakeup"];
const evidence: Record<string, unknown>[] = [];

let w: TerminalWorld;
const model = childModel();

type Json = Record<string, unknown>;
type Entry = { type?: string; customType?: string; data?: Json; message?: { role?: string; content?: unknown; toolName?: string; isError?: boolean; customType?: string } };
interface Agent { readonly id: string; readonly file: string; readonly binding: EngineBinding }

const exec = (session: string, tool: string, args: Json) => w.exec(session, tool, args);
const goalOf = (result: Exec) => ((result.details ?? {}) as { goal?: { status?: string; objective?: string } | null }).goal ?? null;
const jobOf = (result: Exec) => String((((result.details ?? {}) as { jobs?: { job?: { id?: string } }[] }).jobs ?? [])[0]?.job?.id ?? "");
const textOf = (content: unknown) => typeof content === "string" ? content
	: Array.isArray(content) ? content.map((part) => (part as { text?: unknown }).text ?? "").join("\n") : "";
/** The session file's entries (JSON lines), read when a test step needs them. */
const entries = (file: string): Entry[] => existsSync(file)
	? readFileSync(file, "utf8").split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line) as Entry) : [];
const userTexts = (file: string) => entries(file).filter((entry) => entry.type === "message" && entry.message?.role === "user").map((entry) => textOf(entry.message?.content));
const custom = (file: string, type: string) => entries(file).filter((entry) => entry.type === "custom" && entry.customType === type).map((entry) => entry.data ?? {});
const toolResults = (file: string, tool: string) => entries(file).filter((entry) => entry.type === "message" && entry.message?.role === "toolResult" && entry.message.toolName === tool)
	.map((entry) => ({ isError: entry.message?.isError === true, text: textOf(entry.message?.content) }));
const delivered = (file: string, token: string) => userTexts(file).filter((text) => text.startsWith("[Scheduled prompt ") && text.includes(token)).length;
const continuations = (file: string) => entries(file).filter((entry) => (entry.type === "custom_message" && entry.customType === "goal-continuation")
	|| (entry.type === "message" && entry.message?.role === "custom" && entry.message.customType === "goal-continuation")).length;

/** A short trail of a session file (user texts, tool results, custom entries), for a timeout's message. */
const trail = (file: string) => entries(file).slice(-30).map((entry) => entry.type === "custom" ? `custom:${entry.customType}`
	: entry.type === "message" ? `${entry.message?.role}:${entry.message?.role === "toolResult" ? entry.message.toolName + (entry.message.isError ? "!" : "") + " " : ""}${textOf(entry.message?.content).slice(0, 40)}`
	: String(entry.type));

/**
 * Resolve once `predicate` holds over the session file's entries: checked now and on every change of the sessions folder (the engine
 * appends to the file). Bounded by WAIT_MS; no polling.
 */
function until<T>(file: string, predicate: (all: Entry[]) => T | undefined | false, label: string, ms = WAIT_MS): Promise<T> {
	const found = Promise.withResolvers<T>();
	const check = () => {
		try {
			const value = predicate(entries(file));
			if (value !== undefined && value !== false) found.resolve(value);
		} catch (error) { found.reject(error); }
	};
	const watcher = watch(w.dirs.sessions, { recursive: true }, check);
	let timer: ReturnType<typeof setTimeout> | undefined;
	check();
	return Promise.race([found.promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`t17_timeout:${label} ${JSON.stringify(trail(file))}`)), ms); })])
		.finally(() => { clearTimeout(timer); watcher.close(); });
}
const ended = (session: string) => w.waitFrame((frame: Frame) => frame.sessionId === session && frame.type === "agent_end", `agent_end ${session.slice(0, 8)}`);
/** Send the user's message to the session and wait for that run's agent_end frame. */
async function turn(session: string, message: string) {
	const end = ended(session);
	await w.command("prompt", { sessionId: session, message });
	return end.promise;
}
/**
 * Attempt 2 (verifier F1): the two input shapes the Hub sends a registered agent (src/hub.ts prompt). The owner's own message carries a client
 * input id and the original-input receipt of a person; a peer agent's request carries a client input id and no receipt.
 */
let ownerSeq = 100;
const ownerInput = (session: string, text: string) => {
	const inputId = crypto.randomUUID();
	return w.command("prompt", { sessionId: session, message: text, streamingBehavior: "steer", sessionTitlePrompt: text, clientInputId: inputId,
		originalInput: originalInput({ inputId, origin: "human", receiptId: messageReceiptId(++ownerSeq), text }) });
};
const peerInput = (session: string, text: string) =>
	w.command("prompt", { sessionId: session, message: text, streamingBehavior: "steer", clientInputId: crypto.randomUUID() });
async function ownerTurn(session: string, text: string) {
	const end = ended(session);
	await ownerInput(session, text);
	return end.promise;
}
async function peerTurn(session: string, text: string) {
	const end = ended(session);
	await peerInput(session, text);
	return end.promise;
}
async function governed(): Promise<Agent> {
	const id = await w.open({ managed: true });
	const { binding } = await w.bind(id);
	return { id, file: (await w.identity(id)).sessionFile, binding };
}
/** The schedule store's record of one job: which folder holds it (pending, done, failed, ...). */
function jobState(id: string): string[] {
	const root = join(w.dirs.agentDir, "schedule");
	if (!existsSync(root)) return [];
	return readdirSync(root, { withFileTypes: true }).filter((dir) => dir.isDirectory())
		.flatMap((dir) => readdirSync(join(root, dir.name)).some((name) => name.includes(id)) ? [dir.name] : []);
}

beforeAll(async () => {
	console.log("T17_CONTRACT_ENGINE", engineDescription());
	w = await startTerminalWorld(AGENT, CONV, { model: model.respond });
	await w.startHost();
	w.grant([...SELF_TOOLS.map((tool) => [tool, SELF] as const), ["read", ["read", "list"]], ["monitor", ["execute"]], ["bash", ["execute"]]]);
}, 300_000);

afterAll(async () => {
	if (w) {
		const receipt = await w.dispose();
		removeOwnedTemp(w.temp);
		console.log("T17_CONTRACT_CLEANUP", JSON.stringify({ ...receipt, action: "remove" }));
	}
	console.log("T17_CONTRACT_EVIDENCE", JSON.stringify(evidence));
}, 120_000);

test("T17-H goal and todo, one scheduled wake delivered exactly once, then the work finishes", async () => {
	const a = await governed();
	const goal = await exec(a.id, "create_goal", { objective: "t17-h goal: finish when the scheduled wake comes" });
	const todo = await exec(a.id, "todo", { op: "init", items: ["t17-h wait for the wake"] });
	const job = await exec(a.id, "schedule_prompt", { action: "create", prompt: "t17-h-wake", delaySeconds: 1 });
	const id = jobOf(job);
	const end = ended(a.id);
	await until(a.file, () => delivered(a.file, "t17-h-wake") === 1, "t17-h wake");
	await end.promise;
	const done = await exec(a.id, "todo", { op: "done", task: "t17-h wait for the wake" });
	const complete = await exec(a.id, "update_goal", { status: "complete" });
	const after = await exec(a.id, "get_goal", {});
	evidence.push({ case: "H goal/todo/schedule wake", outcomes: [goal, todo, job, done, complete].map((r) => [r.outcome, r.isError]),
		statuses: [goalOf(goal)?.status, goalOf(complete)?.status, goalOf(after)?.status], wakes: delivered(a.file, "t17-h-wake"), job: jobState(id) });
	expect([goal.outcome, goal.isError, goalOf(goal)?.status]).toEqual(["ran", false, "active"]);
	expect([todo.isError, job.isError, id]).toEqual([false, false, expect.stringMatching(/^sch_/)]);
	expect(delivered(a.file, "t17-h-wake")).toBe(1);
	expect(jobState(id)).not.toContain("pending");
	expect([done.isError, complete.isError, goalOf(complete)?.status, goalOf(after)?.status]).toEqual([false, false, "complete", "complete"]);
}, 180_000);

test("T17-H/A restore: a scheduled prompt due while the host was down waits for the Hub's bind, then fires once", async () => {
	const a = await governed();
	const job = await exec(a.id, "schedule_prompt", { action: "create", prompt: "t17-restore-wake", delaySeconds: 2 });
	const id = jobOf(job);
	const dueAt = Number((((job.details ?? {}) as { jobs?: { job?: { dueAt?: number } }[] }).jobs ?? [])[0]?.job?.dueAt);
	await w.stopHost();
	// The job's due time is the behavior under test: the reopen must find it already due.
	if (dueAt > Date.now()) await Bun.sleep(dueAt - Date.now() + 50);
	await w.startHost();
	const reopened = await w.open({ managed: true, sessionPath: a.file });
	// Before the bind: the session's policy is pending (nothing it holds may run); the live pass already ran at session_start.
	const beforeBind = { wakes: delivered(a.file, "t17-restore-wake"), job: jobState(id) };
	await w.bind(reopened);
	await until(a.file, () => delivered(a.file, "t17-restore-wake") === 1, "restored wake");
	evidence.push({ case: "H/A restore", beforeBind, afterBind: { wakes: delivered(a.file, "t17-restore-wake"), job: jobState(id) } });
	expect(beforeBind).toEqual({ wakes: 0, job: ["pending"] });
	expect(delivered(a.file, "t17-restore-wake")).toBe(1);
}, 180_000);

test("T17-F open todo: update_goal complete is refused while a todo task is open", async () => {
	const a = await governed();
	await exec(a.id, "create_goal", { objective: "t17-f1 goal" });
	await exec(a.id, "todo", { op: "init", items: ["t17-f1 open task"] });
	const complete = await exec(a.id, "update_goal", { status: "complete" });
	const after = await exec(a.id, "get_goal", {});
	evidence.push({ case: "F open todo", complete: complete.text.slice(0, 120), status: goalOf(after)?.status });
	expect(complete.text).toContain("cannot mark the goal complete: 1 open todo task(s) remain");
	expect(goalOf(after)?.status).toBe("active");
}, 120_000);

test("T17-F live channel: blocked is refused while a scheduled prompt or a monitor can still wake the goal", async () => {
	const a = await governed();
	await exec(a.id, "create_goal", { objective: "t17-f2 goal" });
	const job = await exec(a.id, "schedule_prompt", { action: "create", prompt: "t17-f2-later", delaySeconds: 3600 });
	const withJob = await exec(a.id, "update_goal", { status: "blocked", reason: "t17-f2 waits on the operator" });
	const statusJob = goalOf(await exec(a.id, "get_goal", {}))?.status;
	await exec(a.id, "schedule_prompt", { action: "cancel", id: jobOf(job) });
	const b = await governed();
	await exec(b.id, "create_goal", { objective: "t17-f2b goal" });
	const monitor = await exec(b.id, "monitor", { description: "t17-f2 watch", command: "while :; do /bin/sleep 1; done", persistent: true });
	const withMonitor = await exec(b.id, "update_goal", { status: "blocked", reason: "t17-f2b waits on the operator" });
	const statusMonitor = goalOf(await exec(b.id, "get_goal", {}))?.status;
	evidence.push({ case: "F live channel", withJob: withJob.text.slice(0, 160), statusJob, monitor: [monitor.outcome, monitor.isError],
		withMonitor: withMonitor.text.slice(0, 160), statusMonitor, audit: custom(a.file, "agent-goal-blocked-audit").length });
	expect(withJob.text).toContain("agent_goal_blocked_live_channel");
	expect(withJob.text).toContain(`scheduled prompt ${jobOf(job)}`);
	expect(statusJob).toBe("active");
	expect(String(monitor.details?.monitor_id ?? "")).toMatch(/^mon_/);
	expect(withMonitor.text).toContain("agent_goal_blocked_live_channel");
	expect(statusMonitor).toBe("active");
}, 120_000);

test("T17-F three goal turns: the same blocker is refused in its first two goal turns and accepted in the third", async () => {
	const a = await governed();
	const call = callLine("update_goal", { status: "blocked", reason: "t17-f3 waits on the operator's key" });
	await exec(a.id, "create_goal", { objective: `t17-f3 goal. ${call}` });
	await w.command("prompt", { sessionId: a.id, message: "t17-f3 start" });
	await until(a.file, () => toolResults(a.file, "update_goal").some((result) => !result.isError), "blocked accepted");
	const results = toolResults(a.file, "update_goal");
	const audit = custom(a.file, "agent-goal-blocked-audit");
	const status = goalOf(await exec(a.id, "get_goal", {}))?.status;
	evidence.push({ case: "F three goal turns", results: results.map((result) => [result.isError, result.text.slice(0, 120)]), audit: audit.length,
		turns: new Set(audit.map((data) => data.turnId)).size, status });
	expect(results.map((result) => result.isError)).toEqual([true, true, false]);
	expect(results[0]!.text).toContain("agent_goal_blocked_too_early: the same blocker has lasted 1 of 3");
	expect(results[1]!.text).toContain("lasted 2 of 3");
	expect(new Set(audit.map((data) => data.turnId)).size).toBe(3);
	expect(status).toBe("blocked");
}, 180_000);

test("T17-F user input releases: the user's next message writes the release that restarts the blocked audit", async () => {
	const a = await governed();
	await exec(a.id, "create_goal", { objective: "t17-f3b goal" });
	const refused = await exec(a.id, "update_goal", { status: "blocked", reason: "t17-f3b waits" });
	const before = custom(a.file, "agent-wake-release").length;
	await ownerTurn(a.id, "t17-f3b the operator speaks");
	const after = custom(a.file, "agent-wake-release").length;
	evidence.push({ case: "F release on user input", refused: refused.text.slice(0, 120), releases: [before, after] });
	expect(refused.text).toContain("agent_goal_blocked_too_early: the same blocker has lasted 0 of 3");
	expect(goalOf(await exec(a.id, "get_goal", {}))?.status).toBe("active");
	expect([before, after]).toEqual([0, 1]);
}, 120_000);

test("T17-F owner and peer input: a peer's request keeps the blocked count, the owner's own message restarts it", async () => {
	const a = await governed();
	await exec(a.id, "create_goal", { objective: "t17-f5 goal" });
	const call = callLine("update_goal", { status: "blocked", reason: "t17-f5 waits on the operator's key" });
	// Each input goes in after the previous run ended (subscribed before the send): a steer sent while a run is ending is not part of this case.
	const attempt = async (send: (session: string, text: string) => Promise<unknown>, n: number) => {
		const end = ended(a.id);
		await send(a.id, call);
		await end.promise;
		await until(a.file, () => toolResults(a.file, "update_goal").length >= n, `update_goal attempt ${n}`);
		return toolResults(a.file, "update_goal")[n - 1]!.text;
	};
	const owner1 = await attempt(ownerInput, 1);
	const peer = await attempt(peerInput, 2);
	const owner2 = await attempt(ownerInput, 3);
	const releases = custom(a.file, "agent-wake-release").length;
	evidence.push({ case: "F owner and peer input", results: [owner1, peer, owner2].map((text) => /lasted \d of 3/.exec(text)?.[0] ?? text.slice(0, 80)), releases,
		status: goalOf(await exec(a.id, "get_goal", {}))?.status });
	expect(owner1).toContain("agent_goal_blocked_too_early: the same blocker has lasted 1 of 3");
	expect(peer).toContain("lasted 2 of 3");
	expect(owner2).toContain("lasted 1 of 3");
	expect(releases).toBe(1);
}, 180_000);

/** The goal continuations refused by the wake admission (agent-wake-refused entries of source goal). */
const goalRefusals = (file: string) => custom(file, "agent-wake-refused").filter((data) => data.source === "goal").length;

test("T17-F owner /goal resume (attempt 3, F6): after the owner resumes a goal the agent blocked, its next blocked is refused until three goal turns again", async () => {
	const a = await governed();
	const call = callLine("update_goal", { status: "blocked", reason: "t17-f6 waits on the operator's key" });
	await exec(a.id, "create_goal", { objective: `t17-f6 goal. ${call}` });
	await ownerInput(a.id, "t17-f6 start");
	await until(a.file, () => toolResults(a.file, "update_goal").some((result) => !result.isError), "the third goal turn's blocked accepted");
	const blocked = goalOf(await exec(a.id, "get_goal", {}))?.status;
	const attempts = toolResults(a.file, "update_goal").length;
	const releases = custom(a.file, "agent-wake-release").length;
	await ownerInput(a.id, "/goal resume");
	// The resumed goal keeps running goal turns, so the audit shows as the next three results: refused 1 and 2 of 3, accepted at the third.
	await until(a.file, () => toolResults(a.file, "update_goal").length >= attempts + 3, "three goal turns after the resume");
	const after = toolResults(a.file, "update_goal").slice(attempts, attempts + 3);
	const next = after[0]!;
	const status = goalOf(await exec(a.id, "get_goal", {}))?.status;
	evidence.push({ case: "F owner /goal resume (F6)", blocked, attempts, next: [next.isError, /lasted \d of 3/.exec(next.text)?.[0] ?? next.text.slice(0, 80)],
		after: after.map((result) => [result.isError, /lasted \d of 3/.exec(result.text)?.[0] ?? "accepted"]), releases: [releases, custom(a.file, "agent-wake-release").length], status });
	expect([blocked, attempts]).toEqual(["blocked", 3]);
	expect([next.isError, next.text]).toEqual([true, expect.stringContaining("agent_goal_blocked_too_early: the same blocker has lasted 1 of 3")]);
	expect(custom(a.file, "agent-wake-release").length).toBe(releases + 1);
	expect(after.map((result) => [result.isError, /lasted \d of 3/.exec(result.text)?.[0] ?? "accepted"])).toEqual([[true, "lasted 1 of 3"], [true, "lasted 2 of 3"], [false, "accepted"]]);
	expect(status).toBe("blocked");
}, 180_000);

test("T17-F /goal resume after a user stop (attempt 3, F7): the owner's resume lets the continuation run; a peer's same command does not", async () => {
	const stopped = async (token: string) => {
		const a = await governed();
		await exec(a.id, "create_goal", { objective: `${token} goal` });
		const held = model.hold(`${token}-hold`);
		const end = ended(a.id);
		await ownerInput(a.id, `${token}-hold`);
		await held.arrived;
		await w.command("abort", { sessionId: a.id });
		held.release();
		await end.promise;
		return { a, status: goalOf(await exec(a.id, "get_goal", {}))?.status, stops: custom(a.file, "agent-wake-stop").length };
	};
	const resume = async (a: Agent, send: (session: string, text: string) => Promise<unknown>, label: string) => {
		const [ran, refused] = [continuations(a.file), goalRefusals(a.file)];
		await send(a.id, "/goal resume");
		return until(a.file, () => continuations(a.file) > ran ? "continued" : goalRefusals(a.file) > refused ? "refused" : undefined, label);
	};
	const owner = await stopped("t17-f7");
	const ownerOutcome = await resume(owner.a, ownerInput, "owner resume outcome");
	const peer = await stopped("t17-f7p");
	const peerOutcome = await resume(peer.a, peerInput, "peer resume outcome");
	const peerReleases = custom(peer.a.file, "agent-wake-release").length;
	const thenOwner = await resume(peer.a, ownerInput, "owner resume after the peer");
	evidence.push({ case: "F /goal resume after a stop (F7)", owner: { stopped: owner.status, stops: owner.stops, outcome: ownerOutcome, releases: custom(owner.a.file, "agent-wake-release").length,
		status: goalOf(await exec(owner.a.id, "get_goal", {}))?.status }, peer: { stopped: peer.status, stops: peer.stops, outcome: peerOutcome, releases: peerReleases, thenOwner } });
	expect([owner.stops, peer.stops]).toEqual([1, 1]);
	expect([ownerOutcome, custom(owner.a.file, "agent-wake-release").length]).toEqual(["continued", 1]);
	expect([peerOutcome, peerReleases]).toEqual(["refused", 0]);
	expect(thenOwner).toBe("continued");
}, 240_000);

test("T17-F cancelled and stopped schedules: a cancelled job never fires, and a user stop refuses the next wake until the user speaks", async () => {
	const a = await governed();
	const cancelled = await exec(a.id, "schedule_prompt", { action: "create", prompt: "t17-f4-cancelled", delaySeconds: 1 });
	const cancel = await exec(a.id, "schedule_prompt", { action: "cancel", id: jobOf(cancelled) });
	await exec(a.id, "schedule_prompt", { action: "create", prompt: "t17-f4-later", delaySeconds: 2 });
	await until(a.file, () => delivered(a.file, "t17-f4-later") === 1, "later wake");
	const cancelledWakes = delivered(a.file, "t17-f4-cancelled");
	// The user stops a running turn while a job is set; the job comes due after the stop.
	const b = await governed();
	const stopJob = await exec(b.id, "schedule_prompt", { action: "create", prompt: "t17-f4-after-stop", delaySeconds: 3 });
	const held = model.hold("t17-f4-hold");
	const end = ended(b.id);
	await w.command("prompt", { sessionId: b.id, message: "t17-f4-hold" });
	await held.arrived;
	await w.command("abort", { sessionId: b.id });
	held.release();
	const stopEnd = await end.promise;
	const outcome = await until(b.file, () => delivered(b.file, "t17-f4-after-stop") > 0 ? "delivered"
		: custom(b.file, "agent-wake-refused").some((data) => data.id === jobOf(stopJob)) ? "refused" : undefined, "after-stop outcome");
	const refusal = custom(b.file, "agent-wake-refused").find((data) => data.id === jobOf(stopJob));
	// A peer agent's request is not the user speaking: the stop keeps refusing the next job (verifier F1).
	await peerTurn(b.id, "t17-f4 a peer agent asks");
	const peerJob = await exec(b.id, "schedule_prompt", { action: "create", prompt: "t17-f4-after-peer", delaySeconds: 1 });
	const peerOutcome = await until(b.file, () => delivered(b.file, "t17-f4-after-peer") > 0 ? "delivered"
		: custom(b.file, "agent-wake-refused").some((data) => data.id === jobOf(peerJob)) ? "refused" : undefined, "after-peer outcome");
	const releasesAfterPeer = custom(b.file, "agent-wake-release").length;
	// The user speaks again: the stop is released and the next job fires.
	await ownerTurn(b.id, "t17-f4 the operator is back");
	await exec(b.id, "schedule_prompt", { action: "create", prompt: "t17-f4-resumed", delaySeconds: 1 });
	await until(b.file, () => delivered(b.file, "t17-f4-resumed") === 1, "resumed wake");
	evidence.push({ case: "F cancelled and stopped", cancel: cancel.isError, cancelledWakes, stopEnd: { aborted: stopEnd.aborted ?? null, source: stopEnd.abortSource ?? null },
		afterStop: outcome, refusal: refusal?.reason ?? null, afterPeer: peerOutcome, releasesAfterPeer, releases: custom(b.file, "agent-wake-release").length, stopMarkers: custom(b.file, "agent-wake-stop").length, resumed: delivered(b.file, "t17-f4-resumed") });
	expect([cancel.isError, cancelledWakes]).toEqual([false, 0]);
	expect(outcome).toBe("refused");
	expect(refusal?.reason).toBe("agent_wake_stopped_by_user");
	expect(delivered(b.file, "t17-f4-after-stop")).toBe(0);
	expect([peerOutcome, releasesAfterPeer]).toEqual(["refused", 0]);
	expect(custom(b.file, "agent-wake-release")).toHaveLength(1);
	expect(delivered(b.file, "t17-f4-resumed")).toBe(1);
}, 180_000);

test("T17-A another thread's state: an ungoverned session's goal and schedule stay out of the agent's reach", async () => {
	const main = await w.open({ managed: false });
	const mainGoal = await exec(main, "create_goal", { objective: "t17-a main goal" });
	const mainJob = jobOf(await exec(main, "schedule_prompt", { action: "create", prompt: "t17-a-main-later", delaySeconds: 3600 }));
	const a = await governed();
	const get = await exec(a.id, "get_goal", {});
	const update = await exec(a.id, "update_goal", { status: "complete" });
	const cancel = await exec(a.id, "schedule_prompt", { action: "cancel", id: mainJob });
	const list = await exec(a.id, "schedule_prompt", { action: "list" });
	const mainAfter = await exec(main, "get_goal", {});
	evidence.push({ case: "A other thread", agentGoal: goalOf(get), update: update.text.slice(0, 100), cancel: cancel.text.slice(0, 100),
		listed: list.text.includes(mainJob), mainGoal: [goalOf(mainGoal)?.status, goalOf(mainAfter)?.status], mainJob: jobState(mainJob) });
	expect(goalOf(get)).toBeNull();
	expect(update.text).toContain("cannot update goal: no goal exists");
	expect(cancel.text).toContain("No scheduled job");
	expect(list.text.includes(mainJob)).toBe(false);
	expect([goalOf(mainAfter)?.status, goalOf(mainAfter)?.objective]).toEqual(["active", "t17-a main goal"]);
	expect(jobState(mainJob)).toEqual(["pending"]);
	await exec(main, "schedule_prompt", { action: "cancel", id: mainJob });
}, 120_000);

test("T17-A prose: a reply that claims a goal and a wake registers neither", async () => {
	const a = await governed();
	const note = join(w.knowledge, "notes", "t17-prose.txt");
	writeFileSync(note, "Goal registered: t17-prose objective. I will wake up in one minute and continue.");
	await turn(a.id, callLine("read", { path: note }));
	const settled = await turn(a.id, "t17-prose next message");
	const goal = await exec(a.id, "get_goal", {});
	evidence.push({ case: "A prose", goal: goalOf(goal), continuations: continuations(a.file), scheduled: userTexts(a.file).filter((text) => text.startsWith("[Scheduled prompt ")).length,
		replies: model.turns.filter((t) => t.text.includes("t17-prose objective")).length, settled: settled.type });
	expect(model.turns.some((t) => t.text.includes("Goal registered: t17-prose objective"))).toBe(true);
	expect(goalOf(goal)).toBeNull();
	expect(continuations(a.file)).toBe(0);
}, 120_000);

test("T17-A stored grant: after the owner revokes the goal and schedule grants, no continuation and no scheduled prompt starts a turn", async () => {
	const a = await governed();
	await exec(a.id, "create_goal", { objective: "t17-a-revoked goal" });
	const job = await exec(a.id, "schedule_prompt", { action: "create", prompt: "t17-a-revoked-wake", delaySeconds: 3 });
	w.revoke("create_goal");
	w.revoke("schedule_prompt");
	const pushed = await w.push(a.id, a.binding);
	// The scheduled prompt is judged first and recorded on its own, so a goal outcome that never comes cannot hide it.
	const jobOutcome = await until(a.file, () => delivered(a.file, "t17-a-revoked-wake") > 0 ? "delivered"
		: custom(a.file, "agent-wake-refused").some((data) => data.id === jobOf(job)) ? "refused" : undefined, "schedule wake outcome");
	const record = { case: "A stored grant", pushed: pushed.state ?? pushed, jobOutcome, goalOutcome: "pending", refusals: [] as unknown[], job: jobState(jobOf(job)) };
	evidence.push(record);
	const before = continuations(a.file);
	await turn(a.id, "t17-a-revoked user turn");
	record.goalOutcome = await until(a.file, () => continuations(a.file) > before ? "continued"
		: custom(a.file, "agent-wake-refused").some((data) => data.source === "goal") ? "refused" : undefined, "goal wake outcome");
	const refusals = custom(a.file, "agent-wake-refused");
	record.refusals = refusals.map((data) => [data.source, data.reason]);
	expect(jobOutcome).toBe("refused");
	expect(record.goalOutcome).toBe("refused");
	expect(refusals.map((data) => data.reason)).toEqual(expect.arrayContaining(["agent_wake_not_granted:no_grant"]));
	expect(delivered(a.file, "t17-a-revoked-wake")).toBe(0);
}, 180_000);

// T066 schedule_wakeup (F1-r2, R2-B1): the engine's /loop tool for a registered agent. 5.1.79 registers it in the loop extension (exposure
// search, offered only while a dynamic /loop runs); the gateway catalog grants it as a self_state tool. The owner's /loop command starts the
// loop, the agent's granted call sets its own next wake, and the wake comes as the loop's next tick.
const LOOP_WAIT_MS = 150_000;
const loopTicks = (file: string) => custom(file, "loop-tick");
const wakeupLine = (token: string) => callLine("schedule_wakeup", { delaySeconds: 60, reason: `${token} waits`, prompt: `${token}-next` });
const scheduledLoops = (file: string) => toolResults(file, "schedule_wakeup").flatMap((result) => /^Scheduled loop (\S+) in 60s\.$/.exec(result.text)?.[1] ?? []);
type StoredLoop = { phase: string; nextFireAt?: number; pendingWakeup?: { dueAt?: number; source?: string } | null };
/** Every loop in the loop extension's own store (its sidecars under the sessions folder), by id. */
function storedLoops(): Record<string, StoredLoop> {
	const loops: Record<string, StoredLoop> = {};
	for (const path of readdirSync(w.dirs.sessions, { recursive: true }) as string[]) {
		if (!path.includes(join("extensions", "loop")) || !path.endsWith(".json")) continue;
		const stored = JSON.parse(readFileSync(join(w.dirs.sessions, path), "utf8")) as { entries?: Record<string, StoredLoop>; payload?: { entries?: Record<string, StoredLoop> } };
		Object.assign(loops, stored.entries ?? stored.payload?.entries ?? {});
	}
	return loops;
}
/** Each loop's phase in the loop extension's own store. */
const loopPhases = (): Record<string, string> => Object.fromEntries(Object.entries(storedLoops()).map(([id, loop]) => [id, loop.phase]));
/** The owner's /loop with one granted schedule_wakeup call in its first tick; resolves after that tick's run ended. */
async function ownerLoop(a: Agent, token: string): Promise<string> {
	const end = ended(a.id);
	await ownerInput(a.id, `/loop ${wakeupLine(token)}`);
	await end.promise;
	const [loopId] = scheduledLoops(a.file);
	if (!loopId) throw new Error(`t066_not_scheduled:${JSON.stringify(trail(a.file))}`);
	return loopId;
}

test("T17-H T066 schedule_wakeup: the owner's /loop offers it, the agent's granted call sets its own wake, the wake comes once as the next tick, and /loop stop ends the loop", async () => {
	const row = CATALOG.find((entry) => entry.exposedName === "schedule_wakeup");
	const a = await governed();
	const from = model.turns.length;
	const loopId = await ownerLoop(a, "t066-h");
	const armed = loopPhases()[loopId];
	await until(a.file, () => loopTicks(a.file).length >= 2 && scheduledLoops(a.file).length >= 2, "t066 wake", LOOP_WAIT_MS);
	const ticks = loopTicks(a.file);
	await ownerInput(a.id, `/loop stop ${loopId}`);
	const stopped = await until(a.file, () => loopPhases()[loopId] === "ended" ? "ended" : undefined, "t066 loop ended");
	evidence.push({ case: "H T066 schedule_wakeup", catalog: row && [row.kind, row.grantable, row.operations], offered: model.turns[from]?.tools.includes("schedule_wakeup"),
		scheduled: scheduledLoops(a.file), armed, ticks: ticks.map((tick) => [tick.loopId, tick.mode]), stopped });
	expect([row?.kind, row?.grantable, row?.operations]).toEqual(["self_state", true, ["self"]]);
	expect(model.turns[from]?.tools).toContain("schedule_wakeup");
	expect(armed).toBe("waiting");
	expect(ticks.map((tick) => [tick.loopId, tick.mode])).toEqual([[loopId, "dynamic"], [loopId, "dynamic"]]);
	expect(scheduledLoops(a.file)).toEqual([loopId, loopId]);
	expect(stopped).toBe("ended");
}, 240_000);

test("T17-A T066 schedule_wakeup outside a loop: the agent's own call is refused and sets no wake", async () => {
	const a = await governed();
	const call = await exec(a.id, "schedule_wakeup", { delaySeconds: 60, reason: "t066-a waits", prompt: "t066-a-next" });
	evidence.push({ case: "A T066 outside a loop", call: call.text.slice(0, 160), ticks: loopTicks(a.file).length, loops: loopPhases() });
	expect(call.text).toContain("schedule_wakeup can only be used while a dynamic /loop is active.");
	expect(loopTicks(a.file)).toHaveLength(0);
	expect(scheduledLoops(a.file)).toEqual([]);
}, 120_000);

test("T17-F T066 schedule_wakeup after the owner's Stop: the loop is paused with its wake unarmed, so no tick comes", async () => {
	const a = await governed();
	const loopId = await ownerLoop(a, "t066-s");
	const before = loopPhases()[loopId];
	const held = model.hold("t066-s-hold");
	const end = ended(a.id);
	await ownerInput(a.id, "t066-s-hold");
	await held.arrived;
	await w.command("abort", { sessionId: a.id });
	held.release();
	const stopEnd = await end.promise;
	const after = await until(a.file, () => loopPhases()[loopId] === "suspended" ? "suspended" : undefined, "t066 loop paused");
	evidence.push({ case: "F T066 after a Stop", before, after, stopEnd: [stopEnd.aborted ?? null, stopEnd.abortSource ?? null], ticks: loopTicks(a.file).length,
		stops: custom(a.file, "agent-wake-stop").length });
	expect([before, after]).toEqual(["waiting", "suspended"]);
	expect([stopEnd.aborted, stopEnd.abortSource]).toEqual([true, "user"]);
	expect(loopTicks(a.file)).toHaveLength(1);
	expect(custom(a.file, "agent-wake-stop")).toHaveLength(1);
}, 180_000);

// F1-r4 (R2-B1 fix): every /loop tick of a registered agent goes through the t17 wake admission (agentWakeAdmission, sources "loop_wakeup" and
// "loop"). A wake the agent set with schedule_wakeup needs its current grant; a tick of the owner's own loop (a fixed tick) needs none. Both need
// the Hub's bind: after a restart an overdue tick waits for it. A refused tick runs nothing. An ungoverned session's loop is stock.
const loopRefusals = (file: string) => custom(file, "agent-wake-refused").filter((data) => data.source === "loop" || data.source === "loop_wakeup");
/** The owner's fixed /loop (one tick a minute, the engine's shortest); resolves with the loop id after its first tick's run ended. */
async function ownerFixedLoop(session: string, file: string, token: string): Promise<string> {
	const end = ended(session);
	await ownerInput(session, `/loop 1m ${token}`);
	await end.promise;
	const loopId = String(loopTicks(file)[0]?.loopId ?? "");
	if (!loopId) throw new Error(`t066_fixed_not_started:${JSON.stringify(trail(file))}`);
	return loopId;
}
/** Stop the host until `dueAt` passed (the due time is the behavior under test: the reopen must find the tick already due), then reopen `file`. */
async function restartAfter(dueAt: number, file: string, managed: boolean): Promise<string> {
	if (!Number.isFinite(dueAt)) throw new Error("t066_due_unknown");
	await w.stopHost();
	if (dueAt > Date.now()) await Bun.sleep(dueAt - Date.now() + 50);
	await w.startHost();
	return await w.open({ managed, sessionPath: file });
}
/** The owner's /loop stop of `loopId` in `session`; resolves once the store records the loop ended. */
async function stopLoop(session: string, file: string, loopId: string, owner = true): Promise<string> {
	await (owner ? ownerInput(session, `/loop stop ${loopId}`) : w.command("prompt", { sessionId: session, message: `/loop stop ${loopId}` }));
	return await until(file, () => storedLoops()[loopId]?.phase === "ended" ? "ended" : undefined, `t066 loop ${loopId} ended`);
}

test("T17-H/A T066 restart: a wake the agent set that came due while the host was down waits for the Hub's bind, then comes once", async () => {
	const a = await governed();
	const loopId = await ownerLoop(a, "t066-r");
	const wake = storedLoops()[loopId]?.pendingWakeup;
	const reopened = await restartAfter(Number(wake?.dueAt), a.file, true);
	// Before the bind the reopened session's policy is pending: its loop's recovery tick must not have run.
	const beforeBind = { ticks: loopTicks(a.file).length, refused: loopRefusals(a.file).length };
	await w.bind(reopened);
	await until(a.file, () => loopTicks(a.file).length >= 2, "t066 restored wake", LOOP_WAIT_MS);
	const stopped = await stopLoop(reopened, a.file, loopId);
	const afterBind = { ticks: loopTicks(a.file).length, refused: loopRefusals(a.file).length };
	evidence.push({ case: "H/A T066 restart", wakeSource: wake?.source ?? null, beforeBind, afterBind, stopped });
	expect(wake?.source).toBe("model");
	expect(beforeBind).toEqual({ ticks: 1, refused: 0 });
	expect(afterBind).toEqual({ ticks: 2, refused: 0 });
}, 240_000);

test("T17-H/A T066 owner fixed /loop: its tick due while the host was down waits for the Hub's bind, then comes once", async () => {
	const a = await governed();
	const loopId = await ownerFixedLoop(a.id, a.file, "t066-fixed-tick");
	const due = storedLoops()[loopId]?.nextFireAt;
	const reopened = await restartAfter(Number(due), a.file, true);
	const beforeBind = { ticks: loopTicks(a.file).length, refused: loopRefusals(a.file).length };
	await w.bind(reopened);
	await until(a.file, () => loopTicks(a.file).length >= 2, "t066 restored fixed tick", LOOP_WAIT_MS);
	const stopped = await stopLoop(reopened, a.file, loopId);
	const afterBind = { ticks: loopTicks(a.file).length, refused: loopRefusals(a.file).length, modes: loopTicks(a.file).map((tick) => tick.mode) };
	evidence.push({ case: "H/A T066 owner fixed loop restart", beforeBind, afterBind, stopped });
	expect(beforeBind).toEqual({ ticks: 1, refused: 0 });
	expect(afterBind).toEqual({ ticks: 2, refused: 0, modes: ["fixed", "fixed"] });
}, 240_000);

test("T17-A T066 main session (stock): an ungoverned session's overdue wake runs at the reopen, with no bind and no admission", async () => {
	const main = await w.open({ managed: false });
	const file = (await w.identity(main)).sessionFile;
	await turn(main, `/loop ${wakeupLine("t066-main")}`);
	const [loopId] = scheduledLoops(file);
	if (!loopId) throw new Error(`t066_main_not_scheduled:${JSON.stringify(trail(file))}`);
	const wake = storedLoops()[loopId]?.pendingWakeup;
	const reopened = await restartAfter(Number(wake?.dueAt), file, false);
	await until(file, () => loopTicks(file).length >= 2, "t066 main recovery tick", LOOP_WAIT_MS);
	const stopped = await stopLoop(reopened, file, loopId, false);
	const result = { ticks: loopTicks(file).length, refused: loopRefusals(file).length, stops: custom(file, "agent-wake-stop").length, stopped };
	evidence.push({ case: "A T066 main session stock", wakeSource: wake?.source ?? null, ...result });
	expect(result).toEqual({ ticks: 2, refused: 0, stops: 0, stopped: "ended" });
}, 240_000);

// Last: it revokes schedule_wakeup for the rest of this file's world.
test("T17-A T066 revoked: after the owner revokes schedule_wakeup the agent's wake starts no turn, while the owner's fixed /loop still ticks", async () => {
	const a = await governed();
	const b = await governed();
	const loopId = await ownerLoop(a, "t066-v");
	const fixedId = await ownerFixedLoop(b.id, b.file, "t066-v-fixed");
	const turnsBefore = userTexts(a.file).length;
	w.revoke("schedule_wakeup");
	const pushed = [await w.push(a.id, a.binding), await w.push(b.id, b.binding)];
	const wakeOutcome = await until(a.file, () => loopTicks(a.file).length > 1 ? "delivered"
		: loopRefusals(a.file).some((data) => data.id === loopId) ? "refused" : undefined, "t066 revoked wake outcome", LOOP_WAIT_MS);
	await until(b.file, () => loopTicks(b.file).length >= 2, "t066 fixed tick after the revoke", LOOP_WAIT_MS);
	const refusals = loopRefusals(a.file).map((data) => [data.source, data.action, data.reason]);
	const record = { wakeOutcome, refusals, ticks: loopTicks(a.file).length, newTurns: userTexts(a.file).length - turnsBefore, fixedTicks: loopTicks(b.file).length,
		fixedRefused: loopRefusals(b.file).length, pushed: pushed.map((outcome) => outcome.state ?? outcome) };
	const stopped = [await stopLoop(a.id, a.file, loopId), await stopLoop(b.id, b.file, fixedId)];
	evidence.push({ case: "A T066 revoked", ...record, stopped });
	expect(wakeOutcome).toBe("refused");
	expect(refusals).toEqual([["loop_wakeup", "deny", "agent_wake_not_granted:no_grant"]]);
	expect([record.ticks, record.newTurns]).toEqual([1, 0]);
	expect([record.fixedTicks, record.fixedRefused]).toEqual([2, 0]);
	expect(stopped).toEqual(["ended", "ended"]);
}, 240_000);
