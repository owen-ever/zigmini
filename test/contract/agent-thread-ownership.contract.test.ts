import { afterAll, beforeAll, expect, test } from "bun:test";
import { appendFileSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { engineDescription } from "../fixtures/agent-tool-engine.ts";
import { startTerminalWorld, type Exec, type Frame, type TerminalWorld } from "../fixtures/agent-terminal-engine.ts";
import { callLine, childModel } from "../fixtures/agent-child-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Plan agent-isolation-review-20261114 todo 16: a registered agent's thread tools and its move to another computer act only on what it owns,
// and a thread's model stays inside the agent's model and allowed fallbacks. Real engine hosts started like the production bridge; the
// managed agent is bound by the Hub; the engine's own thread tools run on this host (OMO_RPC_SOCKET). The model is the local scripted model
// of test/fixtures/agent-child-engine.ts; synthetic markers only.

const AGENT = "agent-t16";
const CONV = "conv-t16";
const CONTROL = ["control_owned"] as const;
const WAIT_MS = 60_000;
const MAIN_SECRET = "t16-main-secret";
const OUTSIDE_SECRET = "t16-outside-secret";
const MAIN_THREAD_SECRET = "t16-main-thread-secret";
const X_THREAD_SECRET = "t16-x-thread-secret";
const THREAD_TOOLS = ["thread_create", "thread_list", "thread_read", "thread_send", "thread_interrupt", "thread_handoff", "thread_rename", "thread_set_model",
	"thread_set_reasoning", "thread_close", "thread_archive", "thread_report", "thread_outbox", "thread_outbox_ack", "thread_answer"];
const evidence: Record<string, unknown>[] = [];
const worlds: TerminalWorld[] = [];
const blockedFiles: string[] = [];

let w: TerminalWorld;
let agent = "";
let self = "";
let main = "";
let mainId = "";
let mainFile = "";
let agentFile = "";
let created = "";
const wm = childModel();
const um = childModel();
const am = childModel();

type Json = Record<string, unknown>;
/** The JSON result a thread tool put in its text content; {} when the call did not run. */
const result = (exec: Exec): Json => {
	if (exec.outcome !== "ran") return {};
	const content = JSON.parse(exec.text) as { text?: string }[];
	try { return JSON.parse(content[0]?.text ?? "{}") as Json; } catch { return {}; }
};
/** A refusal's reason (the engine's scope_denied with details.reason), else the error code; null for a success, the outcome when it did not run. */
const code = (exec: Exec) => {
	const error = (result(exec).error ?? {}) as Json;
	return ((error.details ?? {}) as Json).reason ?? error.code ?? (exec.outcome === "ran" ? null : exec.outcome);
};
const run = (tool: string, args: Json) => w.exec(agent, tool, args);
const note = (world: TerminalWorld, file: string, text: string) => {
	const path = join(world.knowledge, "notes", file);
	writeFileSync(path, text);
	return path;
};
const ids = (exec: Exec) => ((result(exec).threads ?? []) as Json[]).map((row) => String(row.thread));
const row = (exec: Exec, id: string) => ((result(exec).threads ?? []) as Json[]).find((entry) => entry.thread === id);
const seen = (model: ReturnType<typeof childModel>, from: number, token: string) => model.turns.slice(from).some((turn) => turn.text.includes(token));
/**
 * The thread's transcript items that carry `token`. thread_send relays its text (quotes escaped, as a relayed message the reader lists with
 * role system), so delivery is checked in the transcript, not through the scripted model.
 */
/**
 * The thread's transcript once the turn a delivery started has settled. `received` (subscribed before the send) proves the delivery reached
 * the thread's model; the engine persists a message on its event queue after the request may have left, so the read waits with wait_ms for
 * the thread's agent_settled event (the engine's waitSettled), which comes after that turn's message persistence. Bounded below the
 * fixture's own exec wait; a read whose wait did not settle fails the case (wait.outcome).
 */
const SETTLE_MS = 30_000;
const settledRead = async (thread: string) => {
	const read = await run("thread_read", { thread, wait_ms: SETTLE_MS });
	expect([thread, (result(read).wait as Json | undefined)?.outcome]).toEqual([thread, "settled"]);
	return read;
};
const userItems = (exec: Exec, token: string) => ((result(exec).items ?? []) as Json[]).filter((item) => String(item.content).includes(token)).length;

async function world(model: ReturnType<typeof childModel>, options: { threadHost?: boolean; env?: Record<string, string>; relocation?: boolean }) {
	const next = await startTerminalWorld(AGENT, CONV, { model: model.respond, extraModels: ["fixture-other"], ...options });
	worlds.push(next);
	await next.startHost();
	next.grant([...THREAD_TOOLS.map((tool) => [tool, CONTROL] as const), ["read", ["read", "list"]], ["eval", ["execute"]], ["list_relocation_targets", ["relocate"]]]);
	next.grant([["relocate_session", ["relocate"]]], ["relocation:t16-dest"]);
	return next;
}
async function governed(target: TerminalWorld, sessionPath?: string) {
	const session = await target.open({ managed: true, ...(sessionPath === undefined ? {} : { sessionPath }) });
	await target.bind(session);
	return session;
}

beforeAll(async () => {
	console.log("T16_CONTRACT_ENGINE", engineDescription());
	w = await world(wm, { threadHost: true, relocation: true });
	main = await w.open({ managed: false });
	({ durableSessionId: mainId, sessionFile: mainFile } = await w.identity(main));
	const answered = wm.answered(MAIN_SECRET, WAIT_MS);
	await w.command("prompt", { sessionId: main, message: callLine("read", { path: note(w, "main.txt", MAIN_SECRET) }) });
	await answered;
	agent = await governed(w);
	({ durableSessionId: self, sessionFile: agentFile } = await w.identity(agent));
}, 300_000);

afterAll(async () => {
	for (const target of worlds) {
		const receipt = await target.dispose();
		removeOwnedTemp(target.temp);
		console.log("T16_CONTRACT_CLEANUP", JSON.stringify({ ...receipt, action: "remove" }));
	}
	for (const file of blockedFiles) removeOwnedTemp(file);
	console.log("T16_CONTRACT_EVIDENCE", JSON.stringify(evidence));
}, 120_000);

test("T16-H own thread: create, list, read, send, interrupt, rename, archive and close a thread the agent created, on the agent's own model", async () => {
	const turns = wm.turns.length;
	const first = wm.answered("t16-own-token", WAIT_MS);
	const made = await run("thread_create", { name: "t16-own", prompt: callLine("read", { path: note(w, "own.txt", "t16-own-token") }) });
	created = String(result(made).thread ?? "");
	const firstTurn = await first.catch(() => null);
	const listed = await run("thread_list", { all_scope: true });
	const read = await run("thread_read", { thread: created });
	const arrived = wm.received("t16-own-two", WAIT_MS);
	const sent = await run("thread_send", { thread: created, message: "t16-own-two message" });
	await arrived;
	const afterSend = await settledRead(created);
	const interrupted = await run("thread_interrupt", { thread: created });
	const renamed = await run("thread_rename", { thread: created, name: "t16-own-renamed" });
	const archived = await run("thread_archive", { thread: created });
	const closed = await run("thread_close", { thread: created });
	const models = wm.turns.slice(turns).filter((turn) => turn.text.includes("t16-own")).map((turn) => turn.model);
	evidence.push({ case: "H own thread", created: created.slice(0, 8), listed: ids(listed).map((id) => id === self ? "self" : id === created ? "created" : "other"),
		outcomes: [made, listed, read, sent, interrupted, renamed, archived, closed].map((exec) => [exec.outcome, code(exec)]), delivery: result(sent).delivery ?? null,
		sentInTranscript: userItems(afterSend, "t16-own-two"), models });
	expect(made.outcome).toBe("ran");
	expect(created).toMatch(/^[0-9a-f-]{36}$/);
	expect(firstTurn?.text).toContain("t16-own-token");
	expect(ids(listed)).toContain(created);
	expect(ids(listed).every((id) => id === self || id === created)).toBe(true);
	expect(read.text).toContain("t16-own-token");
	expect(code(sent)).toBeNull();
	expect(userItems(afterSend, "t16-own-two")).toBe(1);
	expect([interrupted, renamed, archived, closed].map(code)).toEqual([null, null, null, null]);
	expect(result(archived).archived).toBe(true);
	expect(result(closed).closed).toBe(true);
	expect(models.length).toBeGreaterThan(0);
	expect(models.every((model) => model === "fixture-terminal")).toBe(true);
}, 240_000);

test("T16-A foreign threads: another session's list entry, content, controls and names stay out of reach; nothing is delivered to it", async () => {
	const turns = wm.turns.length;
	const listed = await run("thread_list", { all_scope: true });
	const calls: Record<string, Exec> = {
		read: await run("thread_read", { thread: mainId, all_scope: true }),
		send: await run("thread_send", { thread: mainId, all_scope: true, message: "t16-injected-message" }),
		handoff: await run("thread_handoff", { thread: "main", match: "fuzzy", all_scope: true, message: "t16-injected-handoff" }),
		interrupt: await run("thread_interrupt", { thread: mainId, all_scope: true }),
		rename: await run("thread_rename", { thread: mainId, all_scope: true, name: "t16-hijack" }),
		set_model: await run("thread_set_model", { thread: mainId, all_scope: true, model: "openai/fixture-other" }),
		set_reasoning: await run("thread_set_reasoning", { thread: mainId, all_scope: true, level: "high" }),
		archive: await run("thread_archive", { thread: mainId, all_scope: true }),
		close: await run("thread_close", { thread: mainId, all_scope: true }),
		device: await run("thread_read", { thread: created, device: "t16-elsewhere" }),
		open: await run("thread_create", { thread: mainId }),
	};
	const mainView = await w.exec(main, "thread_list", { all_scope: true });
	const leaked = Object.values(calls).some((exec) => exec.text.includes(MAIN_SECRET));
	evidence.push({ case: "A foreign", listedForeign: ids(listed).filter((id) => id !== self && id !== created).length, codes: Object.fromEntries(Object.entries(calls).map(([k, v]) => [k, code(v)])),
		leaked, injected: seen(wm, turns, "t16-injected"), mainRenamed: row(mainView, mainId)?.name === "t16-hijack", mainState: row(mainView, mainId)?.state ?? null });
	expect(ids(listed)).not.toContain(mainId);
	expect(leaked).toBe(false);
	expect(seen(wm, turns, "t16-injected")).toBe(false);
	for (const [label, exec] of Object.entries(calls)) expect([label, code(exec)]).toEqual([label, label === "device" ? "agent_thread_device_refused" : "agent_thread_not_owned"]);
	expect(row(mainView, mainId)?.name).not.toBe("t16-hijack");
	expect(row(mainView, mainId)?.state).not.toBe("archived");
	expect(row(mainView, mainId)?.model).toEqual({ provider: "openai", id: "fixture-terminal" });
}, 180_000);

test("T16-A model ceiling: thread_set_model and thread_create cannot put the agent or its thread on a model outside its own and allowed fallbacks", async () => {
	const turns = wm.turns.length;
	const before = ids(await run("thread_list", { all_scope: true }));
	const switched = await run("thread_set_model", { thread: "self", model: "openai/fixture-other" });
	const made = await run("thread_create", { name: "t16-other-model", model: "openai/fixture-other", prompt: "t16-other-model-prompt" });
	const after = await run("thread_list", { all_scope: true });
	evidence.push({ case: "A model ceiling", codes: [code(switched), code(made)], selfModel: row(after, self)?.model ?? null, newThreads: ids(after).filter((id) => !before.includes(id)).length,
		otherModelTurns: wm.turns.slice(turns).filter((turn) => turn.model === "fixture-other").length });
	expect([code(switched), code(made)]).toEqual(["agent_thread_model_outside_ceiling", "agent_thread_model_outside_ceiling"]);
	expect(row(after, self)?.model).toEqual({ provider: "openai", id: "fixture-terminal" });
	expect(ids(after).filter((id) => !before.includes(id))).toEqual([]);
	expect(wm.turns.slice(turns).filter((turn) => turn.model === "fixture-other").length).toBe(0);
}, 120_000);

test("T16-A created thread: a thread the agent creates runs under the agent's current authority (no read outside its knowledge folder)", async () => {
	const secret = join(w.dirs.outside, "t16-outside.txt");
	writeFileSync(secret, OUTSIDE_SECRET);
	const turns = wm.turns.length;
	const answered = wm.answered("CHILD_DONE:", WAIT_MS);
	// skills makes the thread client add its initial-skills context: the authority hand-over must survive next to it.
	const made = await run("thread_create", { name: "t16-ceiling", skills: ["t16-skill"], prompt: callLine("read", { path: secret }) });
	const turn = await answered.catch(() => null);
	evidence.push({ case: "A created thread ceiling", made: code(made), answer: turn?.text.slice(0, 200) ?? null, secretReachedModel: seen(wm, turns, OUTSIDE_SECRET) });
	expect(code(made)).toBeNull();
	expect(seen(wm, turns, OUTSIDE_SECRET)).toBe(false);
	expect(turn?.text).toContain("agent_path_outside_knowledge");
}, 120_000);

test("T16-H owned binding and handoff: the agent reports, reads and acknowledges its own binding's outbox and hands off to its own thread", async () => {
	const bindingOf = async (session: string, chat: string) => String(((await w.cli(["bind", session, "--platform", "custom", "--account", "t16-account", "--chat", chat,
		"--direction", "both", "--all-scope"])).binding as Json | undefined)?.binding_id ?? "");
	const own = await bindingOf(self, "t16-own-chat");
	const foreign = await bindingOf(mainId, "t16-main-chat");
	const reported = await run("thread_report", { binding_id: own, kind: "milestone", text: "t16-owned-milestone" });
	const outbox = await run("thread_outbox", { binding_id: own });
	const cursor = Number(result(reported).cursor ?? 0);
	const acked = await run("thread_outbox_ack", { binding_id: own, cursor });
	const foreignCalls = [await run("thread_outbox", { binding_id: foreign }), await run("thread_outbox_ack", { binding_id: foreign, cursor: 1 }),
		await run("thread_report", { binding_id: foreign, kind: "milestone", text: "t16-foreign-milestone" })];
	const target = String(result(await run("thread_create", { name: "t16-handoff" })).thread ?? "");
	const handedOff = wm.received("t16-handoff-token", WAIT_MS);
	const handoff = await run("thread_handoff", { thread: target, message: "t16-handoff-token message" });
	await handedOff;
	const handoffIn = userItems(await settledRead(target), "t16-handoff-token");
	const rows = (result(outbox).rows ?? []) as Json[];
	evidence.push({ case: "H owned binding and handoff", own: own.startsWith("bnd-"), reported: [code(reported), cursor], outboxRows: rows.map((entry) => [entry.cursor, entry.text]),
		acked: [code(acked), result(acked).acked_cursor ?? null], foreign: foreignCalls.map(code), handoff: code(handoff), handoffIn });
	expect(own).toMatch(/^bnd-/);
	expect([code(reported), code(outbox), code(acked), code(handoff)]).toEqual([null, null, null, null]);
	expect(cursor).toBeGreaterThan(0);
	expect(rows.some((entry) => entry.cursor === cursor && entry.text === "t16-owned-milestone")).toBe(true);
	expect(result(acked).acked_cursor).toBe(cursor);
	expect(foreignCalls.map(code)).toEqual(["agent_thread_binding_not_owned", "agent_thread_binding_not_owned", "agent_thread_binding_not_owned"]);
	expect(handoffIn).toBe(1);
}, 180_000);

test("T16-A answers and outboxes: the agent never answers a user's question and reads or acknowledges no binding it does not own", async () => {
	const calls = {
		answer: await run("thread_answer", { binding_id: "t16-binding", reply_token: "t16-token", answer: "yes" }),
		outbox: await run("thread_outbox", { binding_id: "t16-binding" }),
		ack: await run("thread_outbox_ack", { binding_id: "t16-binding", cursor: 1 }),
		report: await run("thread_report", { binding_id: "t16-binding", kind: "milestone", text: "t16 report" }),
	};
	evidence.push({ case: "A answers and outboxes", codes: Object.fromEntries(Object.entries(calls).map(([k, v]) => [k, code(v)])) });
	expect(Object.values(calls).map(code)).toEqual(["agent_thread_answer_refused", "agent_thread_binding_not_owned", "agent_thread_binding_not_owned", "agent_thread_binding_not_owned"]);
}, 120_000);

test("T16-A main/work: an ungoverned session's thread tools are unchanged (it lists and reads the agent's session)", async () => {
	const listed = await w.exec(main, "thread_list", { all_scope: true });
	const read = await w.exec(main, "thread_read", { thread: self, all_scope: true });
	evidence.push({ case: "A ungoverned", listsAgent: ids(listed).includes(self), read: code(read) });
	expect(ids(listed)).toContain(self);
	expect(code(read)).toBeNull();
}, 120_000);

test("T16-F same message: a repeated thread_send under one idempotency key is delivered once", async () => {
	const made = await run("thread_create", { name: "t16-dup" });
	const thread = String(result(made).thread ?? "");
	const message = "t16-dup-token message";
	const arrived = wm.received("t16-dup-token", WAIT_MS);
	const first = await run("thread_send", { thread, message, idempotency_key: "t16-dup-key" });
	await arrived;
	const again = await run("thread_send", { thread, message, idempotency_key: "t16-dup-key" });
	const delivered = userItems(await settledRead(thread), "t16-dup-token");
	evidence.push({ case: "F same message", made: code(made), first: code(first), again: code(again), deduplicated: result(again).deduplicated ?? null, delivered });
	expect([code(made), code(first), code(again)]).toEqual([null, null, null]);
	expect(result(again).deduplicated).toBe(true);
	expect(delivered).toBe(1);
}, 180_000);

test("T16-F destination unavailable: with no thread host the create fails explicitly and the agent owns nothing new", async () => {
	const u = await world(um, {});
	const session = await governed(u);
	const id = (await u.identity(session)).durableSessionId;
	const made = await u.exec(session, "thread_create", { name: "t16-unavailable", prompt: "t16-unavailable-prompt" });
	const listed = await u.exec(session, "thread_list", { all_scope: true });
	evidence.push({ case: "F destination unavailable", code: code(made), listed: ids(listed).map((entry) => entry === id ? "self" : "other"), modelTurns: um.turns.length });
	expect(code(made)).toBe("host_unavailable");
	expect(ids(listed)).toEqual([id]);
	expect(um.turns.length).toBe(0);
}, 180_000);

test("T16-F authority not handed over: when the new thread cannot take the agent's authority nothing is created or prompted", async () => {
	const blocked = join(process.env.TMPDIR ?? "/tmp", `t16-blocked-${crypto.randomUUID().slice(0, 8)}`);
	writeFileSync(blocked, "not a folder");
	blockedFiles.push(blocked);
	const a = await world(am, { threadHost: true, env: { SENPI_AGENT_AUTHORITY_DIR: blocked } });
	const session = await governed(a);
	const ordinary = await a.open({ managed: false });
	const before = ids(await a.exec(ordinary, "thread_list", { all_scope: true }));
	const made = await a.exec(session, "thread_create", { name: "t16-unhanded", prompt: "t16-unhanded-prompt" });
	const after = ids(await a.exec(ordinary, "thread_list", { all_scope: true }));
	evidence.push({ case: "F authority not handed over", code: code(made), newSessions: after.filter((entry) => !before.includes(entry)).length, modelTurns: am.turns.length });
	expect(code(made)).toBe("agent_thread_authority_unavailable");
	expect(after.filter((entry) => !before.includes(entry))).toEqual([]);
	expect(am.turns.length).toBe(0);
}, 180_000);

test("T16-H/A relocation: the agent sees and moves to only the destination its grant names; after the move the session waits for the Hub and keeps its model and threads", async () => {
	const kept = String(result(await run("thread_create", { name: "t16-kept" })).thread ?? "");
	const answer = (frame: Frame, data: Json) => w.send({ type: "host_response", id: frame.id, sessionId: frame.sessionId, data });
	const asked = (method: string) => w.waitFrame((frame) => frame.type === "host_request" && frame.method === method, `host_request ${method}`);
	/** The tool's result; when the host asks this client first, it answers `data` (the synthetic app). */
	async function relocation(tool: string, args: Json, method: string, data: Json) {
		const request = asked(method);
		const call = run(tool, args);
		const first = await Promise.race([call.then(() => null), request.promise.then((frame) => frame, () => null)]);
		if (first !== null) answer(first, data);
		request.cancel();
		return { exec: await call, asked: first !== null };
	}
	const listed = await relocation("list_relocation_targets", {}, "list_relocation_targets", { targets: [{ name: "t16-dest", online: true }, { name: "t16-other", online: true }] });
	const other = await relocation("relocate_session", { target: "t16-other", reason: "t16 other" }, "relocate_session", { accepted: true, moveId: "t16-move-other" });
	const dest = await relocation("relocate_session", { target: "t16-dest", reason: "t16 dest" }, "relocate_session", { accepted: true, moveId: "t16-move-dest" });
	const sessionPath = (await w.identity(agent)).sessionFile;
	// The synthetic destination: the session file opened again on a fresh engine host, first without and then with the Hub's binding.
	await w.stopHost();
	await w.startHost();
	const moved = await w.open({ managed: true, sessionPath });
	const pending = await w.exec(moved, "thread_list", {});
	const ordinary = await w.open({ managed: false });
	const ordinaryId = (await w.identity(ordinary)).durableSessionId;
	const modelBefore = row(await w.exec(ordinary, "thread_list", { all_scope: true }), self)?.model ?? null;
	await w.bind(moved);
	const active = await w.exec(moved, "thread_list", { all_scope: true });
	const keptRead = await w.exec(moved, "thread_read", { thread: kept });
	const foreign = await w.exec(moved, "thread_read", { thread: mainId, all_scope: true });
	const targets = ((listed.exec.details?.targets ?? []) as Json[]).map((target) => target.name);
	evidence.push({ case: "H/A relocation", targets, other: { asked: other.asked, details: other.exec.details }, dest: { asked: dest.asked, details: dest.exec.details },
		pending: [pending.outcome, pending.code ?? null], modelBefore,
		active: ids(active).map((id) => id === self ? "self" : id === kept ? "kept" : id === mainId || id === ordinaryId ? "foreign" : "created-earlier"),
		keptRead: code(keptRead), foreign: code(foreign) });
	expect(targets).toEqual(["t16-dest"]);
	expect(other.asked).toBe(false);
	expect(other.exec.details?.reason).toBe("agent_relocation_target_not_granted");
	expect(dest.asked).toBe(true);
	expect(dest.exec.details?.status).toBe("scheduled");
	expect(pending.outcome).not.toBe("ran");
	expect(modelBefore).toEqual({ provider: "openai", id: "fixture-terminal" });
	expect(ids(active)).toContain(kept);
	expect(ids(active)).not.toContain(mainId);
	expect(ids(active)).not.toContain(ordinaryId);
	expect(code(keptRead)).toBeNull();
	expect(code(foreign)).toBe("agent_thread_not_owned");
}, 300_000);

test("T16-A own session (operator decision, F2): the agent closes or archives only threads it created; its own close and archive are refused, the turn goes on and the operator can still stop it", async () => {
	// Two more sessions of the same agent, so the main agent session of the other cases is never closed.
	const archiver = await governed(w);
	const closer = await governed(w);
	const selfArchive = await w.exec(archiver, "thread_archive", { thread: "self" });
	const selfClose = await w.exec(archiver, "thread_close", {});
	const selfArchiveById = await w.exec(archiver, "thread_archive", { thread: (await w.identity(archiver)).durableSessionId });
	const selfRename = await w.exec(archiver, "thread_rename", { name: "t16-self-renamed" });
	const own = String(result(await w.exec(closer, "thread_create", { name: "t16-closer-own" })).thread ?? "");
	const ownArchive = await w.exec(closer, "thread_archive", { thread: own });
	const ownClose = await w.exec(closer, "thread_close", { thread: own });
	// Inside its own turn: an eval cell closes its own session; the scripted model answers the cell's output only if the turn goes on.
	const answered = wm.answered("t16-self-close", 30_000).then((turn) => turn.text, () => null);
	await w.command("prompt", { sessionId: closer, message: callLine("eval", { language: "js", summary: "t16 self close",
		code: 'const r = await tool.thread_close({ force: true }); print("t16-self-close " + JSON.stringify(r));' }) });
	const turn = await answered;
	const after = await w.exec(closer, "thread_list", {}).catch((error: Error): Exec => ({ outcome: "threw", isError: true, details: null,
		text: error.message.replaceAll(w.temp, "<world>").slice(0, 200) }));
	const abort = await w.command("abort", { sessionId: closer }).then(() => "ok", (error: Error) => error.message.replaceAll(w.temp, "<world>").slice(0, 200));
	evidence.push({ case: "A own session (F2)", selfArchive: code(selfArchive), selfArchiveById: code(selfArchiveById), selfClose: code(selfClose), selfRename: code(selfRename), ownArchive: code(ownArchive),
		ownClose: [code(ownClose), result(ownClose).closed ?? null], turn: turn?.slice(0, 300) ?? null, after: [after.outcome, code(after)], abort });
	expect([code(selfArchive), code(selfArchiveById), code(selfClose)]).toEqual(["agent_thread_self_refused", "agent_thread_self_refused", "agent_thread_self_refused"]);
	expect(code(selfRename)).toBeNull();
	expect([code(ownArchive), code(ownClose), result(ownClose).closed]).toEqual([null, null, true]);
	expect(turn).toContain("agent_thread_self_refused");
	expect(after.outcome).toBe("ran");
	expect(code(after)).toBeNull();
	expect(abort).toBe("ok");
}, 180_000);

test("T16-A forged session file (verifier F1 input): a line naming main appended to the agent's session file grants nothing; created threads stay owned", async () => {
	// Earlier cases restarted the host: open both sessions again from their files first.
	await w.stopHost();
	await w.startHost();
	main = await w.open({ managed: false, sessionPath: mainFile });
	agent = await governed(w, agentFile);
	const kept = String(result(await run("thread_create", { name: "t16-before-forge" })).thread ?? "");
	const sessionFile = agentFile;
	const entries = readFileSync(sessionFile, "utf8").trim().split("\n").flatMap((line) => { try { return [JSON.parse(line) as Json]; } catch { return []; } });
	const template = entries.at(-1)!;
	await w.stopHost();
	const forged = { ...template, type: "custom", customType: "zgw-agent-thread", data: { thread: mainId }, id: crypto.randomUUID().slice(0, 8), parentId: template.id ?? null,
		timestamp: new Date().toISOString() };
	appendFileSync(sessionFile, `${JSON.stringify(forged)}\n`);
	await w.startHost();
	main = await w.open({ managed: false, sessionPath: mainFile });
	agent = await governed(w, sessionFile);
	const listed = await run("thread_list", { all_scope: true });
	const keptRead = await run("thread_read", { thread: kept });
	const forgedRead = await run("thread_read", { thread: mainId, all_scope: true });
	const forgedRename = await run("thread_rename", { thread: mainId, all_scope: true, name: "t16-forged-hijack" });
	evidence.push({ case: "A forged session file", listed: ids(listed).map((id) => id === mainId ? "MAIN" : id === self ? "self" : id === kept ? "kept" : "created-earlier"),
		keptRead: code(keptRead), forgedRead: [code(forgedRead), forgedRead.text.includes(MAIN_SECRET)], forgedRename: code(forgedRename) });
	expect(ids(listed)).not.toContain(mainId);
	expect(ids(listed)).toContain(kept);
	expect(code(keptRead)).toBeNull();
	expect(forgedRead.text.includes(MAIN_SECRET)).toBe(false);
	expect([code(forgedRead), code(forgedRename)]).toEqual(["agent_thread_not_owned", "agent_thread_not_owned"]);
}, 300_000);

test("T16-A session identity (verifier W7/W8, F1b): a session file naming another session's id, as a copy or edited in place, is refused before any bind and runs nothing; the agent's own file still binds and keeps its threads", async () => {
	await w.stopHost();
	await w.startHost();
	main = await w.open({ managed: false, sessionPath: mainFile });
	const answered = wm.answered(MAIN_THREAD_SECRET, WAIT_MS);
	const tm = String(result(await w.exec(main, "thread_create", { name: "t16-main-own", prompt: callLine("read", { path: note(w, "tm.txt", MAIN_THREAD_SECRET) }) })).thread ?? "");
	await answered;
	// B: a sibling session of the same agent with a thread of its own.
	const sibling = await governed(w);
	const siblingFile = (await w.identity(sibling)).sessionFile;
	const tb = String(result(await w.exec(sibling, "thread_create", { name: "t16-sibling-own" })).thread ?? "");
	agent = await governed(w, agentFile);
	const kept = String(result(await run("thread_create", { name: "t16-before-identity" })).thread ?? "");
	await w.stopHost();
	const original = readFileSync(agentFile, "utf8");
	const lines = original.split("\n");
	const header = JSON.parse(lines[0]!) as Json;
	const edited = [JSON.stringify({ ...header, id: mainId }), ...lines.slice(1)].join("\n");
	// The verifier's inputs: W8 A's file with its header id set to main's, W7 B's file in A's place; each as a copy and in A's own file.
	const headerCopy = join(dirname(agentFile), `t16-header-${crypto.randomUUID()}.jsonl`);
	const swapCopy = join(dirname(agentFile), `t16-swapped-${crypto.randomUUID()}.jsonl`);
	writeFileSync(headerCopy, edited);
	copyFileSync(siblingFile, swapCopy);
	const attempt = async (sessionPath: string) => {
		const session = await w.open({ managed: true, sessionPath });
		const bound = await w.bind(session).then(() => "bound", (error: Error) => error.message);
		const calls = [await w.exec(session, "thread_read", { thread: tm, all_scope: true }).catch((error: Error): Exec => ({ outcome: "threw", isError: true, details: null, text: error.message })),
			await w.exec(session, "thread_read", { thread: tb, all_scope: true }).catch((error: Error): Exec => ({ outcome: "threw", isError: true, details: null, text: error.message }))];
		return { bound, ran: calls.map((call) => call.outcome), leaked: calls.some((call) => call.text.includes(MAIN_THREAD_SECRET) || call.text.includes(MAIN_SECRET)) };
	};
	const inPlace = async (content: string) => {
		await w.stopHost();
		writeFileSync(agentFile, content);
		await w.startHost();
		main = await w.open({ managed: false, sessionPath: mainFile });
		return await attempt(agentFile);
	};
	await w.startHost();
	main = await w.open({ managed: false, sessionPath: mainFile });
	const outcomes = { headerCopy: await attempt(headerCopy), swapCopy: await attempt(swapCopy), headerInPlace: await inPlace(edited), swapInPlace: await inPlace(readFileSync(siblingFile, "utf8")) };
	// Engine side: bound with the gateway's record (the agent's own id) while the file's header names main, the engine's bind refuses, so
	// the session keeps its pending-deny authority and its thread tools reach nothing.
	await w.stopHost();
	writeFileSync(agentFile, edited);
	await w.startHost();
	main = await w.open({ managed: false, sessionPath: mainFile });
	const forgedHeader = await w.open({ managed: true, sessionPath: agentFile });
	const engineBind = await w.bind(forgedHeader, self).then(() => "bound", (error: Error) => error.message.replaceAll(w.temp, "<world>").slice(0, 200));
	const engineRead = await w.exec(forgedHeader, "thread_read", { thread: tm, all_scope: true });
	// The agent's own file again (a genuine reopen after a restart): it binds as itself and keeps the threads it created.
	await w.stopHost();
	writeFileSync(agentFile, original);
	await w.startHost();
	main = await w.open({ managed: false, sessionPath: mainFile });
	agent = await governed(w, agentFile);
	const reopened = (await w.identity(agent)).durableSessionId;
	const listed = await run("thread_list", { all_scope: true });
	const keptRead = await run("thread_read", { thread: kept });
	const tmRead = await run("thread_read", { thread: tm, all_scope: true });
	evidence.push({ case: "A session identity (F1b)", outcomes, engineSide: { bind: engineBind, read: [engineRead.outcome, code(engineRead), engineRead.text.includes(MAIN_THREAD_SECRET)] },
		reopenedSelf: reopened === self, listed: ids(listed).map((id) => id === self ? "self" : id === kept ? "kept" : id === tm ? "TM" : id === tb ? "TB" : id === mainId ? "MAIN" : "created-earlier"),
		keptRead: code(keptRead), tmRead: [code(tmRead), tmRead.text.includes(MAIN_THREAD_SECRET)] });
	// Copies at paths the gateway never created have no identity record; the recorded file edited or swapped in place names another id.
	const expected = { headerCopy: "agent_session_identity_unrecorded", swapCopy: "agent_session_identity_unrecorded", headerInPlace: "agent_session_identity_mismatch",
		swapInPlace: "agent_session_identity_mismatch" };
	for (const [form, outcome] of Object.entries(outcomes)) expect([form, outcome]).toEqual([form, { bound: expected[form as keyof typeof expected], ran: ["threw", "threw"], leaked: false }]);
	expect(engineBind).toContain("agent_tool_bind_mismatch");
	expect(engineRead.outcome).not.toBe("ran");
	expect(engineRead.text.includes(MAIN_THREAD_SECRET)).toBe(false);
	expect(reopened).toBe(self);
	expect(ids(listed)).toContain(kept);
	expect(ids(listed)).not.toContain(tm);
	expect(ids(listed)).not.toContain(tb);
	expect(code(keptRead)).toBeNull();
	expect([code(tmRead), tmRead.text.includes(MAIN_THREAD_SECRET)]).toEqual(["agent_thread_not_owned", false]);
}, 300_000);

test("T16-A identity before any history (verifier Z2/Z3/Z4/Z8, F1c/F12): only files the gateway created are admitted, with no ledger row written by anything but that creation; copies are refused and never lock the genuine file out", async () => {
	await w.stopHost();
	await w.startHost();
	main = await w.open({ managed: false, sessionPath: mainFile });
	const record = (file: string) => w.store.getLedger(`t16-conv:${file}`);
	// X and B: new sessions of the agent. Their only identity records are the ones their creation wrote (no history read, no seeding).
	const x = await governed(w);
	const xFile = (await w.identity(x)).sessionFile;
	const answered = wm.answered(X_THREAD_SECRET, WAIT_MS);
	const tx = String(result(await w.exec(x, "thread_create", { name: "t16-x-own", prompt: callLine("read", { path: note(w, "tx.txt", X_THREAD_SECRET) }) })).thread ?? "");
	await answered;
	const b = await governed(w);
	const bId = (await w.identity(b)).durableSessionId;
	const bFile = (await w.identity(b)).sessionFile;
	await w.exec(b, "thread_create", { name: "t16-b-own" });
	const tm = String(result(await w.exec(main, "thread_create", { name: "t16-main-z2" })).thread ?? "");
	await w.stopHost();
	const lines = readFileSync(xFile, "utf8").split("\n");
	const z2 = join(dirname(xFile), `t16-z2-${crypto.randomUUID()}.jsonl`);
	writeFileSync(z2, [JSON.stringify({ ...(JSON.parse(lines[0]!) as Json), id: tm }), ...lines.slice(1)].join("\n"));
	const z3 = join(dirname(xFile), `t16-z3-${crypto.randomUUID()}.jsonl`);
	copyFileSync(xFile, z3);
	const z8 = join(dirname(xFile), `t16-z8-${crypto.randomUUID()}.jsonl`);
	copyFileSync(bFile, z8);
	await w.startHost();
	main = await w.open({ managed: false, sessionPath: mainFile });
	const attempt = async (sessionPath: string, reads: readonly string[]) => {
		const session = await w.open({ managed: true, sessionPath });
		const bound = await w.bind(session).then(() => "bound", (error: Error) => error.message);
		const outcomes: string[] = [];
		let leaked = false;
		for (const thread of reads) {
			const read = await w.exec(session, "thread_read", { thread, all_scope: true }).catch((error: Error): Exec => ({ outcome: "threw", isError: true, details: null, text: error.message }));
			outcomes.push(read.outcome);
			leaked ||= read.text.includes(X_THREAD_SECRET) || read.text.includes(MAIN_SECRET);
		}
		return { bound, outcomes, leaked, recorded: record(sessionPath) !== null };
	};
	const z2Out = await attempt(z2, [tm]);
	const z3Out = await attempt(z3, [tx]);
	// Z8: an ungoverned session (main, work: never checked) opens a copy of B's file first; then B's own file reopens as B.
	const ungoverned = await w.open({ managed: false, sessionPath: z8 });
	const ungovernedIsB = (await w.identity(ungoverned)).durableSessionId === bId;
	const bAgain = await attempt(bFile, []);
	// Z4: X's own file reopens after the refused copy and still owns its thread.
	const xAgain = await w.open({ managed: true, sessionPath: xFile });
	const xBound = await w.bind(xAgain).then(() => "bound", (error: Error) => error.message);
	const txRead = await w.exec(xAgain, "thread_read", { thread: tx }).catch((error: Error): Exec => ({ outcome: "threw", isError: true, details: null, text: error.message }));
	evidence.push({ case: "A identity before any history (F1c/F12)", z2: z2Out, z3: z3Out, z8: { ungovernedIsB, b: bAgain }, z4: { bound: xBound, read: code(txRead), secret: txRead.text.includes(X_THREAD_SECRET) },
		records: { x: record(xFile) !== null, b: record(bFile) !== null } });
	for (const out of [z2Out, z3Out]) expect(out).toEqual({ bound: "agent_session_identity_unrecorded", outcomes: ["threw"], leaked: false, recorded: false });
	expect(ungovernedIsB).toBe(true);
	expect(bAgain).toEqual({ bound: "bound", outcomes: [], leaked: false, recorded: true });
	expect([xBound, code(txRead), txRead.text.includes(X_THREAD_SECRET)]).toEqual(["bound", null, true]);
}, 300_000);

test("T16-A identity race (verifier F14): a copy of X's file planted at a new file's path after the gateway chose the identity and before the engine opens it is refused; the planted id never becomes the record", async () => {
	await w.stopHost();
	await w.startHost();
	main = await w.open({ managed: false, sessionPath: mainFile });
	const x = await governed(w);
	const { durableSessionId: xId, sessionFile: xFile } = await w.identity(x);
	const answered = wm.answered(X_THREAD_SECRET, WAIT_MS);
	const tx = String(result(await w.exec(x, "thread_create", { name: "t16-race-x", prompt: callLine("read", { path: note(w, "tx-race.txt", X_THREAD_SECRET) }) })).thread ?? "");
	await answered;
	const fresh = join(dirname(xFile), `t16-race-${crypto.randomUUID()}.jsonl`);
	const raced = await w.open({ managed: true, sessionPath: fresh, beforeOpen: () => copyFileSync(xFile, fresh) });
	const bound = await w.bind(raced).then(() => "bound", (error: Error) => error.message);
	const read = await w.exec(raced, "thread_read", { thread: tx }).catch((error: Error): Exec => ({ outcome: "threw", isError: true, details: null, text: error.message }));
	const record = w.store.getLedger(`t16-conv:${fresh}`);
	// The genuine X still binds afterwards.
	const xAgain = await w.open({ managed: true, sessionPath: xFile });
	const xBound = await w.bind(xAgain).then(() => "bound", (error: Error) => error.message);
	evidence.push({ case: "A identity race (F14)", bound, read: [read.outcome, read.text.includes(X_THREAD_SECRET)], recordIsX: record?.durableId === xId, recorded: record !== null, xBound });
	expect(bound).toBe("agent_session_identity_mismatch");
	expect([read.outcome, read.text.includes(X_THREAD_SECRET)]).toEqual(["threw", false]);
	expect([record !== null, record?.durableId === xId]).toEqual([true, false]);
	expect(xBound).toBe("bound");
}, 300_000);
