import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { WORK_QUESTION_RELEASED } from "../../src/hub.ts";
import { OmoClient, type OmoEvent } from "../../src/omo/client.ts";
import { type Harness, startHarness } from "./harness.ts";

// Bug 236 against the real engine: a steer sent while a turn waits on a required question is queued and reaches the
// model only after that question resolves. The gateway's release response (empty answers plus WORK_QUESTION_RELEASED)
// resolves the native wait, so the queued instruction then runs without the user's answer.
setDefaultTimeout(150_000);

let h: Harness;
let omo: OmoClient;
const events: OmoEvent[] = [];
const waiters: { pred: (e: OmoEvent) => boolean; resolve: (e: OmoEvent) => void }[] = [];

beforeAll(async () => {
	h = await startHarness({});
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
		onStatus: (s) => { if (s === "ready") ready.resolve(); },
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
		const timer = setTimeout(() => reject(new Error(`timeout waiting for ${label}`)), ms);
		waiters.push({ pred, resolve: (e) => (clearTimeout(timer), resolve(e)) });
	});
}

test("a steer queued behind a required question runs once the gateway releases the question's native wait", async () => {
	const cwd = join(h.workDir, "release");
	mkdirSync(cwd, { recursive: true });
	const open = await omo.command<{ sessionId: string }>("open_session", {
		sessionPath: join(h.sessionDir, "zgw-release.jsonl"), cwd, permissionPreset: "read-only", retain_on_disconnect: true,
		kind: "worker", context: { zgw_conv: "release" },
	});
	const sessionId = open.sessionId;
	await omo.command("prompt", { sessionId, message: "please ask me something" });
	const question = await wait("required question", (e) => e.type === "extension_ui_request" && e.method === "question" && e.sessionId === sessionId);
	expect(question.waitForAnswer).toBe(true);

	const marker = `INSTRUCTION-${crypto.randomUUID()}`;
	const receipt = await omo.command<{ disposition?: unknown }>("prompt", { sessionId, message: marker, streamingBehavior: "steer", clientInputId: crypto.randomUUID() });
	const delivered = (e: OmoEvent) => e.sessionId === sessionId && JSON.stringify(e).includes(marker) && JSON.stringify(e).includes("\"role\":\"user\"");
	const state = await omo.command<{ isStreaming?: unknown }>("get_state", { sessionId });
	expect({ disposition: receipt.disposition, isStreaming: state.isStreaming, deliveredWhileWaiting: events.some(delivered) })
		.toEqual({ disposition: "queued", isStreaming: true, deliveredWhileWaiting: false });

	omo.send({ type: "extension_ui_response", id: question.id, sessionId, answers: {}, comment: WORK_QUESTION_RELEASED });
	const resolved = await wait("question resolved", (e) => e.type === "question_resolved" && e.sessionId === sessionId);
	const reached = await wait("queued instruction delivered", delivered, 60_000);
	console.log(`WORK_QUESTION_RELEASE_NATIVE ${JSON.stringify({ receipt: receipt.disposition, outcome: resolved.outcome, deliveredAs: reached.type })}`);
	expect(resolved.outcome).toBe("comment-submitted");
});
