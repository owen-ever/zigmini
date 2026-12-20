import { afterAll, beforeAll, expect, test } from "bun:test";
import { readdirSync, readFileSync, watch, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { EventEmitter } from "node:events";
import { startTerminalWorld, type Exec, type TerminalWorld } from "../fixtures/agent-terminal-engine.ts";
import { callLine, childModel } from "../fixtures/agent-child-engine.ts";
import { engineDescription } from "../fixtures/agent-tool-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Bug 627: a category child (process mode, engine host-session) finishes its turn while its parent session is closed. Its answer is in
// its own transcript, followed by the custom session-lifecycle line senpi writes after a turn. When the parent comes back (the same
// session reopened, or another session's all_scope task_send), the engine reads the transcript tail backwards for the last answer
// (omo-task.js RJ). Engine revision 19 stopped at the lifecycle line, so the task ended "error" with "child turn produced no assistant
// output" and the answer was lost; revision 20 skips senpi's lifecycle lines (session-lifecycle, work-custody, child-lifecycle), as
// upstream omo-ai 5.1.91 does. Real engine host started like the production bridge; local scripted model only.

const MODEL = "openai/fixture-terminal";
const WORKER = "d627-worker";
const WAIT_MS = 60_000;
const m = childModel();
const requests = new EventEmitter();
const evidence: Record<string, unknown>[] = [];
let w: TerminalWorld;

const scrub = (value: unknown) => JSON.parse(JSON.stringify(value ?? null).replaceAll(w.temp, "<world>")) as unknown;
const note = (file: string, text: string) => {
	const path = join(w.dirs.work, file);
	writeFileSync(path, text);
	return path;
};
const taskId = (result: Exec) => String(result.details?.task_id ?? "");
function filesUnder(root: string, keep: (path: string) => boolean): string[] {
	if (!existsSync(root)) return [];
	return readdirSync(root, { recursive: true, encoding: "utf8" }).map((part) => join(root, part)).filter(keep);
}
const recordOf = (id: string) => {
	const file = filesUnder(w.dirs.agentDir, (path) => path.endsWith(`/tasks/${id}.json`))[0];
	return file ? JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown> : null;
};
const transcriptOf = (id: string) => filesUnder(w.dirs.agentDir, (path) => path.includes(`/children/${id}/sessions/`) && path.endsWith(".jsonl"))[0];
type Entry = { type?: unknown; customType?: unknown; message?: { role?: unknown; stopReason?: unknown; content?: unknown }; data?: { state?: unknown } };
const entries = (file: string): Entry[] => readFileSync(file, "utf8").split("\n").filter((line) => line.trim().length > 0).map((line) => JSON.parse(line) as Entry);
/**
 * The child's turn settled while its parent was away: its transcript holds the answer (assistant, stop, "CHILD_DONE:<token>"), then the
 * completed admission, and it ends with the session-lifecycle line the reader must skip (the line revision 19 stopped at).
 */
function settled(file: string, token: string): boolean {
	const all = entries(file);
	const answer = all.findIndex((entry) => entry.type === "message" && entry.message?.role === "assistant" && entry.message.stopReason === "stop"
		&& JSON.stringify(entry.message.content).includes(`CHILD_DONE:${token}`));
	const admitted = all.findIndex((entry, index) => index > answer && entry.type === "custom" && entry.customType === "rpc_client_message_admission"
		&& (entry.data as { state?: unknown } | undefined)?.state === "completed");
	const last = all.at(-1);
	return answer >= 0 && admitted > answer && last?.type === "custom" && last.customType === "session-lifecycle";
}
/** Subscribe (before the trigger) to the child transcript reaching `settled`; checked on every change of its folder, bounded by `ms`. */
function whenSettled(file: string, token: string, ms: number): Promise<void> {
	const done = Promise.withResolvers<void>();
	const check = () => { try { if (settled(file, token)) done.resolve(); } catch { /* a line still being written; the next change rechecks */ } };
	const watcher = watch(dirname(file), check);
	const timer = setTimeout(() => done.reject(new Error(`child_transcript_not_settled:${token}`)), ms);
	check();
	return done.promise.finally(() => { clearTimeout(timer); watcher.close(); });
}
/** Subscribe (before the trigger) to the first model request whose new input carries `token`; resolves with that text. */
function request(token: string, ms: number): Promise<string> {
	const seen = Promise.withResolvers<string>();
	const listener = (text: string) => { if (text.includes(token)) seen.resolve(text); };
	requests.on("request", listener);
	const timer = setTimeout(() => seen.reject(new Error(`model_request_timeout:${token}`)), ms);
	return seen.promise.finally(() => { clearTimeout(timer); requests.off("request", listener); });
}
const noticeOf = (text: string, id: string) => {
	const at = text.indexOf(`task completion name:${id}`);
	return at < 0 ? "" : text.slice(at, at + 600);
};

function bounded<T>(promise: Promise<T>, label: string): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(label)), WAIT_MS); });
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** A background category child of `parent` that answers "CHILD_DONE:<token>" only after `parent` is closed; returns once that settled. */
async function finishWhileClosed(parent: string, token: string) {
	const gate = `HOLD-${token}`;
	const held = m.hold(gate);
	const started = await w.exec(parent, "task", { category: WORKER, prompt: `${gate} ${callLine("read", { path: note(`${token}.txt`, token) })}`, run_in_background: true });
	const id = taskId(started);
	expect(id).toMatch(/^st_/);
	await bounded(held.arrived, `child_turn_not_started:${token}`);
	await w.command("close_session", { sessionId: parent });
	const file = transcriptOf(id);
	expect(file).toBeString();
	const answered = m.answered(`CHILD_DONE:${token}`, WAIT_MS);
	const quiet = whenSettled(file!, token, WAIT_MS);
	held.release();
	await answered;
	await quiet;
	const before = recordOf(id);
	return { id, before: { status: before?.status, residency_state: before?.residency_state } };
}

beforeAll(async () => {
	console.log("D627_CONTRACT_ENGINE", engineDescription());
	w = await startTerminalWorld("agent-d627", "conv-d627", {
		model: async (body) => {
			const input = Array.isArray(body.input) ? body.input as Record<string, unknown>[] : [];
			requests.emit("request", JSON.stringify(input.slice(-3)));
			return await m.respond(body);
		},
	});
	mkdirSync(join(w.dirs.home, ".omo"), { recursive: true });
	writeFileSync(join(w.dirs.home, ".omo", "omo.json"), JSON.stringify({ categories: { [WORKER]: { model: MODEL } }, task: { default_execution_mode: "process" } }));
	await w.startHost();
}, 300_000);

afterAll(async () => {
	if (!w) return;
	console.log("D627_CONTRACT_EVIDENCE", JSON.stringify(scrub(evidence)));
	const receipt = await w.dispose();
	removeOwnedTemp(w.temp);
	console.log("D627_CONTRACT_CLEANUP", JSON.stringify({ ...receipt, action: "remove" }));
}, 120_000);

test("627 reopen: the same parent session reopened gets the child's real answer, completed, in its notice and task_output", async () => {
	const parent = await w.open({ managed: false });
	const { sessionFile } = await w.identity(parent);
	const token = "d627-reopen";
	const { id, before } = await finishWhileClosed(parent, token);
	expect(before).toEqual({ status: "running", residency_state: "rpc_detached" });
	const delivered = request(`task completion name:${id}`, WAIT_MS);
	const reopened = await w.open({ managed: false, sessionPath: sessionFile });
	const notice = noticeOf(await delivered, id);
	const output = await w.exec(reopened, "task_output", { task_id: id });
	const after = recordOf(id);
	evidence.push({ case: "reopen", id, before, after: { status: after?.status, residency_state: after?.residency_state }, notice, output: output.text.slice(0, 400) });
	expect(after?.status).toBe("completed");
	expect(notice).toContain("status:completed");
	expect(notice).toContain(`CHILD_DONE:${token}`);
	expect(notice).not.toContain("no assistant output");
	expect(output.text).toContain(`CHILD_DONE:${token}`);
}, 240_000);

test("627 all_scope task_send: another session's send finds the child's real answer instead of an error; the parent reads it back", async () => {
	const parent = await w.open({ managed: false });
	const { sessionFile } = await w.identity(parent);
	const token = "d627-send";
	const { id, before } = await finishWhileClosed(parent, token);
	expect(before).toEqual({ status: "running", residency_state: "rpc_detached" });
	const other = await w.open({ managed: false });
	const next = "d627-send-next";
	const followed = m.answered(`CHILD_DONE:${next}`, WAIT_MS).then((turn) => turn.text, (error: Error) => `NO_ANSWER:${error.message}`);
	const sent = await w.exec(other, "task_send", { to: id, message: callLine("read", { path: note(`${next}.txt`, next) }), all_scope: true });
	const refused = sent.text.includes("could not be revived");
	const reply = refused ? "not delivered" : await followed;
	const after = recordOf(id);
	const elsewhere = await w.exec(other, "task_output", { task_id: id });
	const reopened = await w.open({ managed: false, sessionPath: sessionFile });
	const output = await w.exec(reopened, "task_output", { task_id: id });
	evidence.push({ case: "all_scope task_send", id, before, sent: sent.text.slice(0, 400), reply: reply.slice(0, 200),
		after: { status: after?.status, residency_state: after?.residency_state }, otherSessionOutput: elsewhere.text.slice(0, 300),
		parentOutput: output.text.slice(0, 400) });
	expect(after?.status).toBe("completed");
	expect(output.text).toContain(`CHILD_DONE:${token}`);
	expect(output.text).not.toContain("no assistant output");
}, 240_000);
