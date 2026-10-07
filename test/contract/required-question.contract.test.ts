import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { type Harness, startHarness } from "./harness.ts";

// Improvement 31: a waiting ask_user_question is a required confirmation. It must not time out, so the
// turn stays paused until the user answers or cancels. A non-waiting question keeps the idle timeout.
// The OMO minimum timeout is one minute. The optional question's own timed_out event is the signal that
// the required question, asked earlier with the same timeout, has outlived it; no fixed sleep is used.
setDefaultTimeout(150_000);

let h: Harness;
let omo: OmoClient;
const events: OmoEvent[] = [];
const waiters: { pred: (e: OmoEvent) => boolean; resolve: (e: OmoEvent) => void }[] = [];

beforeAll(async () => {
	h = await startHarness({ askUserTimeoutMinutes: 1 });
	const ready = Promise.withResolvers<void>();
	omo = new OmoClient(h.url, h.token, {
		onEvent: (e) => {
			events.push(e);
			for (const w of [...waiters]) if (w.pred(e)) waiters.splice(waiters.indexOf(w), 1)[0]?.resolve(e);
			// The read-only preset may ask for tool permission first; allow it so the question is reached.
			if (e.type === "extension_ui_request" && e.method === "select" && typeof e.id === "string") {
				omo.send({ type: "extension_ui_response", id: e.id, sessionId: e.sessionId, value: "Allow once" });
			}
		},
		onStatus: (s) => {
			if (s === "ready") ready.resolve();
		},
	});
	omo.start();
	await ready.promise;
}, 120_000);
afterAll(async () => {
	omo?.stop();
	await h?.stop();
}, 180_000);

function wait(label: string, pred: (e: OmoEvent) => boolean, ms = 30_000): Promise<OmoEvent> {
	const hit = events.find(pred);
	if (hit) return Promise.resolve(hit);
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`timeout waiting for ${label}; saw: ${events.map((e) => e.type).join(",")}`)), ms);
		waiters.push({ pred, resolve: (e) => (clearTimeout(timer), resolve(e)) });
	});
}

let counter = 0;
async function ask(message: string): Promise<{ sessionId: string; sessionPath: string; cwd: string; question: OmoEvent }> {
	const name = `rq${++counter}`;
	const cwd = join(h.workDir, name);
	mkdirSync(cwd, { recursive: true });
	const sessionPath = join(h.sessionDir, `zgw-${name}.jsonl`);
	const open = await omo.command<{ sessionId: string }>("open_session", {
		sessionPath, cwd, permissionPreset: "read-only", retain_on_disconnect: true, kind: "interactive", context: { zgw_conv: name },
	});
	await omo.command("prompt", { sessionId: open.sessionId, message });
	const question = await wait(`question ${name}`, (e) => e.type === "extension_ui_request" && e.method === "question" && e.sessionId === open.sessionId);
	return { sessionId: open.sessionId, sessionPath, cwd, question };
}

const resolvedFor = (sessionId: string) => (e: OmoEvent) => e.type === "question_resolved" && e.sessionId === sessionId;
const questionId = (q: OmoEvent) => (q.questions as { id: string }[])[0]?.id ?? "";

test("a required question outlives the idle timeout and a late answer resumes the turn; an optional one still times out", async () => {
	const required = await ask("please ask me something");
	expect(required.question.waitForAnswer).toBe(true);
	expect(required.question.deadlineAtMs ?? null).toBeNull();
	const optional = await ask("please ask me later");
	expect(optional.question.waitForAnswer).toBe(false);
	expect(typeof optional.question.deadlineAtMs).toBe("number");

	const timedOut = await wait("optional timed_out", resolvedFor(optional.sessionId), 120_000);
	expect(timedOut).toMatchObject({ id: optional.question.id, outcome: "timed_out" });

	expect(events.filter(resolvedFor(required.sessionId))).toEqual([]);
	expect(events.filter((e) => e.type === "tool_execution_end" && e.sessionId === required.sessionId)).toEqual([]);
	const reopened = await omo.command<{ state: { pendingQuestions?: { id: string }[] } }>("open_session", { sessionPath: required.sessionPath, cwd: required.cwd });
	expect(reopened.state.pendingQuestions?.map((p) => p.id)).toEqual([required.question.id as string]);

	omo.send({ type: "extension_ui_response", id: required.question.id, sessionId: required.sessionId,
		answers: { [questionId(required.question)]: { selected: ["SQLite"] } } });
	expect(await wait("required answered", resolvedFor(required.sessionId))).toMatchObject({ id: required.question.id, outcome: "answered" });
	const end = await wait("required tool end", (e) => e.type === "tool_execution_end" && e.sessionId === required.sessionId);
	expect(end.isError).toBe(false);
	await wait("required idle", (e) => e.type === "agent_idle" && e.sessionId === required.sessionId);
});

test("cancelling a required question (inbox delete) still ends it as cancelled", async () => {
	const required = await ask("please ask me something else");
	omo.send({ type: "extension_ui_response", id: required.question.id, sessionId: required.sessionId, cancelled: true });
	expect(await wait("required cancelled", resolvedFor(required.sessionId))).toMatchObject({ id: required.question.id, outcome: "cancelled" });
	await wait("cancelled idle", (e) => e.type === "agent_idle" && e.sessionId === required.sessionId);
});
