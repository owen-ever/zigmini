import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { type Harness, startHarness, within } from "./harness.ts";

// Bugs 32 and 69: a required question (waitForAnswer: true) must stay live through every OMO process restart, not only
// the first, while an answered, cancelled, expired or user-aborted question must not come back. A restart stops the
// native RPC host by a crash (SIGKILL, bug 32) or by the bridge's own stop signal (SIGTERM, bug 69); the bridge starts a
// new one and the session is opened again. `open_session` reports the restored questions in
// `state.pendingQuestions`, which is the signal for "asked again" and "not asked again"; no fixed sleep.
setDefaultTimeout(300_000);

let h: Harness;
let omo: OmoClient;
const events: OmoEvent[] = [];
const waiters: { pred: (e: OmoEvent) => boolean; resolve: (e: OmoEvent) => void }[] = [];
const statusWaiters: { status: string; resolve: () => void }[] = [];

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
			for (const w of [...statusWaiters]) if (w.status === s) statusWaiters.splice(statusWaiters.indexOf(w), 1)[0]?.resolve();
		},
	});
	omo.start();
	await ready.promise;
}, 120_000);
afterAll(async () => {
	omo?.stop();
	await h?.stop();
}, 180_000);

function wait(label: string, pred: (e: OmoEvent) => boolean, from = 0, ms = 30_000): Promise<OmoEvent> {
	const hit = events.slice(from).find(pred);
	if (hit) return Promise.resolve(hit);
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`timeout waiting for ${label}; saw: ${events.slice(from).map((e) => e.type).join(",")}`)), ms);
		waiters.push({ pred, resolve: (e) => (clearTimeout(timer), resolve(e)) });
	});
}

function status(s: string): Promise<void> {
	return new Promise((resolve) => statusWaiters.push({ status: s, resolve }));
}

type Asked = { name: string; sessionId: string; sessionPath: string; cwd: string; question: OmoEvent };
let counter = 0;
async function ask(message: string): Promise<Asked> {
	const name = `rr${++counter}`;
	const cwd = join(h.workDir, name);
	mkdirSync(cwd, { recursive: true });
	const sessionPath = join(h.sessionDir, `zgw-${name}.jsonl`);
	const open = await omo.command<{ sessionId: string }>("open_session", {
		sessionPath, cwd, permissionPreset: "read-only", retain_on_disconnect: true, kind: "interactive", context: { zgw_conv: name },
	});
	const from = events.length;
	await omo.command("prompt", { sessionId: open.sessionId, message });
	const question = await wait(`question ${name}`, (e) => e.type === "extension_ui_request" && e.method === "question" && e.sessionId === open.sessionId, from);
	return { name, sessionId: open.sessionId, sessionPath, cwd, question };
}

async function restartNative(signal: "SIGKILL" | "SIGTERM" = "SIGKILL"): Promise<void> {
	const bridgePid = Number(readFileSync(join(h.home, "run/omo-bridge.pid"), "utf8"));
	const children = Bun.spawnSync(["pgrep", "-P", String(bridgePid)]);
	const pids = children.stdout.toString().trim().split(/\s+/).filter(Boolean).map(Number);
	expect(pids).toHaveLength(1);
	const nativePid = pids[0]!;
	const down = status("disconnected");
	const up = down.then(() => status("ready"));
	process.kill(nativePid, signal);
	await within(down, `client disconnected after native ${signal}`, 30_000);
	await within(up, "client ready after native restart", 90_000);
	expect(() => process.kill(nativePid, 0)).toThrow();
}

type Reopened = { sessionId: string; state: { pendingQuestions?: { id: string; toolCallId?: string; waitForAnswer?: boolean }[] } };
async function reopen(asked: Asked): Promise<{ pending: NonNullable<Reopened["state"]["pendingQuestions"]>; live: OmoEvent[] }> {
	const from = events.length;
	const reopened = await omo.command<Reopened>("open_session", { sessionPath: asked.sessionPath, cwd: asked.cwd, retain_on_disconnect: true });
	asked.sessionId = reopened.sessionId;
	const pending = reopened.state.pendingQuestions ?? [];
	if (pending.length > 0) await wait(`question ${asked.name} restored`, isQuestionOf(asked.sessionId), from);
	return { pending, live: events.slice(from).filter(isQuestionOf(asked.sessionId)) };
}

const isQuestionOf = (sessionId: string) => (e: OmoEvent) => e.type === "extension_ui_request" && e.method === "question" && e.sessionId === sessionId;
const resolvedOf = (sessionId: string) => (e: OmoEvent) => e.type === "question_resolved" && e.sessionId === sessionId;
const questionId = (q: OmoEvent) => (q.questions as { id: string }[])[0]?.id ?? "";
const toolCallOf = (q: OmoEvent) => (q.toolCallId as string | undefined) ?? "";

test("a required question is asked again after each of three OMO restarts as one live question; answered, cancelled and expired questions are not", async () => {
	const required = await ask("please ask me something");
	const cancelled = await ask("please ask me something else");
	const optional = await ask("please ask me later");
	expect([required.question.waitForAnswer, cancelled.question.waitForAnswer, optional.question.waitForAnswer]).toEqual([true, true, false]);
	const callId = toolCallOf(required.question);
	expect(callId).not.toBe("");

	let live = required.question;
	for (let restart = 1; restart <= 3; restart++) {
		await restartNative();
		const restored = await reopen(required);
		console.log(`BUG32_RESTART ${JSON.stringify({ restart, pending: restored.pending.map((p) => p.toolCallId) })}`);
		expect(restored.pending.map((p) => p.toolCallId)).toEqual([callId]);
		expect(restored.live).toHaveLength(1);
		live = restored.live[0]!;
		expect(toolCallOf(live)).toBe(callId);
		expect(live.waitForAnswer).toBe(true);
		expect(live.deadlineAtMs ?? null).toBeNull();
		if (restart === 1) {
			const second = await reopen(cancelled);
			expect(second.live).toHaveLength(1);
			const mark = events.length;
			omo.send({ type: "extension_ui_response", id: second.live[0]!.id, sessionId: cancelled.sessionId, cancelled: true });
			expect(await wait("resumed question cancelled", resolvedOf(cancelled.sessionId), mark)).toMatchObject({ outcome: "cancelled" });
		}
		if (restart === 2) expect((await reopen(cancelled)).pending).toEqual([]);
		const resumedOptional = await reopen(optional);
		expect(resumedOptional.live).toHaveLength(1);
		expect(resumedOptional.live[0]!.waitForAnswer).toBe(false);
	}

	const answeredFrom = events.length;
	omo.send({ type: "extension_ui_response", id: live.id, sessionId: required.sessionId, answers: { [questionId(live)]: { selected: ["SQLite"] } } });
	expect(await wait("required answered", resolvedOf(required.sessionId), answeredFrom)).toMatchObject({ id: live.id, outcome: "answered" });
	await wait("answered turn idle", (e) => e.type === "agent_idle" && e.sessionId === required.sessionId, answeredFrom, 60_000);
	expect(events.slice(answeredFrom).filter(isQuestionOf(required.sessionId))).toEqual([]);
	expect(await wait("resumed optional timed out", resolvedOf(optional.sessionId), answeredFrom, 120_000)).toMatchObject({ outcome: "timed_out" });

	await restartNative();
	for (const asked of [required, cancelled, optional]) {
		const after = await reopen(asked);
		console.log(`BUG32_SETTLED ${JSON.stringify({ name: asked.name, pending: after.pending.map((p) => p.toolCallId) })}`);
		expect(after.pending).toEqual([]);
		expect(after.live).toEqual([]);
	}
});

test("a required question survives the bridge's stop signal (SIGTERM) once and twice; one the user aborted is not asked again", async () => {
	const required = await ask("please ask me something");
	const aborted = await ask("please ask me something to abort");
	const callId = toolCallOf(required.question);
	const abortFrom = events.length;
	await omo.command("abort", { sessionId: aborted.sessionId });
	await wait("aborted turn idle", (e) => e.type === "agent_idle" && e.sessionId === aborted.sessionId, abortFrom);

	let live = required.question;
	for (let restart = 1; restart <= 2; restart++) {
		await restartNative("SIGTERM");
		const restored = await reopen(required);
		console.log(`BUG69_RESTART ${JSON.stringify({ restart, pending: restored.pending.map((p) => p.toolCallId) })}`);
		expect(restored.pending.map((p) => p.toolCallId)).toEqual([callId]);
		expect(restored.live).toHaveLength(1);
		live = restored.live[0]!;
		expect(toolCallOf(live)).toBe(callId);
		expect(live.waitForAnswer).toBe(true);
		if (restart === 1) expect((await reopen(aborted)).pending).toEqual([]);
	}

	const answeredFrom = events.length;
	omo.send({ type: "extension_ui_response", id: live.id, sessionId: required.sessionId, answers: { [questionId(live)]: { selected: ["SQLite"] } } });
	expect(await wait("required answered", resolvedOf(required.sessionId), answeredFrom)).toMatchObject({ id: live.id, outcome: "answered" });
	await wait("answered turn idle", (e) => e.type === "agent_idle" && e.sessionId === required.sessionId, answeredFrom, 60_000);

	await restartNative("SIGTERM");
	for (const asked of [required, aborted]) {
		const after = await reopen(asked);
		console.log(`BUG69_SETTLED ${JSON.stringify({ name: asked.name, pending: after.pending.map((p) => p.toolCallId) })}`);
		expect(after.pending).toEqual([]);
		expect(after.live).toEqual([]);
	}
});
