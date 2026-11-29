import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { sessionWaiting } from "../../src/work.ts";
import { type Harness, startHarness } from "./harness.ts";

// Bug 475 on the native engine: a run that called ask_user_question and then started a terminal monitor ends in waiting_human,
// and get_state names the live monitor in lifecycle.waitingOn.background. The gateway reads that as a session that waits (the run
// goes on) only while no question is open; an open question stays a person's wait.
setDefaultTimeout(120_000);

const MODEL = join(import.meta.dir, "../fixtures/waiting-human-background-model.ts");
let h: Harness;
let omo: OmoClient;
const events: OmoEvent[] = [];
const waiters: { pred: (e: OmoEvent) => boolean; resolve: (e: OmoEvent) => void }[] = [];
const jobs: string[] = [];

beforeAll(async () => {
	h = await startHarness({ modelFixture: MODEL });
	const ready = Promise.withResolvers<void>();
	omo = new OmoClient(h.url, h.token, {
		onEvent: (e) => {
			events.push(e);
			for (const w of [...waiters]) if (w.pred(e)) waiters.splice(waiters.indexOf(w), 1)[0]?.resolve(e);
		},
		onStatus: (s) => { if (s === "ready") ready.resolve(); },
	});
	omo.start();
	await ready.promise;
}, 120_000);
afterAll(async () => {
	for (const file of jobs) {
		if (!existsSync(file)) continue;
		try { process.kill(Number(readFileSync(file, "utf8").trim()), "SIGKILL"); } catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
		}
	}
	omo?.stop();
	await h?.stop();
}, 180_000);

function wait(label: string, pred: (e: OmoEvent) => boolean, ms = 60_000): Promise<OmoEvent> {
	const hit = events.find(pred);
	if (hit) return Promise.resolve(hit);
	return new Promise((resolve, reject) => {
		const lifecycles = () => events.filter((e) => e.type === "session_lifecycle").map((e) => `${String(e.sessionId)}:${JSON.stringify(lifecycleOf(e)?.state)}:${JSON.stringify(lifecycleOf(e)?.waitingOn)}`);
		const tools = () => events.filter((e) => e.type === "tool_execution_end").map((e) => `${String(e.toolName)}:${JSON.stringify(e.result).slice(0, 400)}`);
		const replies = () => events.filter((e) => e.type === "message_end" && (e.message as { role?: string } | undefined)?.role === "assistant")
			.map((e) => JSON.stringify((e.message as { content?: unknown }).content).slice(0, 300));
		const timer = setTimeout(() => reject(new Error(`timeout waiting for ${label}; lifecycles: ${lifecycles().join(" | ")}; tools: ${tools().join(" | ")}; replies: ${replies().join(" | ")}`)), ms);
		waiters.push({ pred, resolve: (e) => (clearTimeout(timer), resolve(e)) });
	});
}

type Lifecycle = { state?: string; waitingOn?: { background?: { source: string; activeCount: number }[]; human?: unknown[] } };
const lifecycleOf = (e: OmoEvent) => (e as { lifecycle?: Lifecycle }).lifecycle;
/** The job's monitor is live in the engine's background waits (the incident's source). */
const monitorLive = (lifecycle: Lifecycle | undefined) =>
	(lifecycle?.waitingOn?.background ?? []).some((source) => source.source === "terminal-monitors" && source.activeCount > 0);

/** Runs the scripted turn in a new session and returns its get_state once the run ended in waiting_human over the live job. */
async function settled(mode: "answered" | "open") {
	const cwd = join(h.workDir, mode);
	mkdirSync(cwd, { recursive: true });
	const pidFile = join(cwd, "job.pid");
	jobs.push(pidFile);
	const { sessionId } = await omo.command<{ sessionId: string }>("open_session", {
		sessionPath: join(h.sessionDir, `zgw-bug475-${mode}.jsonl`), cwd, permissionPreset: "full-access", retain_on_disconnect: true, kind: "interactive",
		context: { zgw_conv: `bug475-${mode}` },
	});
	await omo.command("prompt", { sessionId, message: `BUG475 ${mode} ${pidFile}` });
	const question = await wait(`${mode} question`, (e) => e.type === "extension_ui_request" && e.method === "question" && e.sessionId === sessionId);
	if (mode === "answered") {
		const id = (question.questions as { id: string }[])[0]?.id ?? "";
		omo.send({ type: "extension_ui_response", id: question.id, sessionId, answers: { [id]: { selected: ["A"] } } });
		expect(await wait("answered", (e) => e.type === "question_resolved" && e.sessionId === sessionId)).toMatchObject({ outcome: "answered" });
	}
	await wait(`${mode} waiting_human over the job`, (e) => e.type === "session_lifecycle" && e.sessionId === sessionId &&
		lifecycleOf(e)?.state === "waiting_human" && monitorLive(lifecycleOf(e)));
	return await omo.command<Parameters<typeof sessionWaiting>[0] & { lifecycle: Lifecycle }>("get_state", { sessionId });
}

test("an answered question then a background job: get_state names the job under waiting_human and the session waits", async () => {
	const state = await settled("answered");
	expect(state.isStreaming).toBe(false);
	expect(state.lifecycle.state).toBe("waiting_human");
	expect(monitorLive(state.lifecycle)).toBe(true);
	expect(state.pendingQuestions ?? []).toEqual([]);
	expect(sessionWaiting(state)).toBe(true);
});

test("an open question with a background job stays a person's wait", async () => {
	const state = await settled("open");
	expect(state.lifecycle.state).toBe("waiting_human");
	expect(monitorLive(state.lifecycle)).toBe(true);
	expect(state.pendingQuestions?.length).toBe(1);
	expect(sessionWaiting(state)).toBe(false);
});
