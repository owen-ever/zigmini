import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DecisionInfo, DecisionUpdatedData } from "../../src/protocol.ts";
import { cleanupInbox, startInboxServer, type InboxDevice, type InboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";

// Bug 809: a work's required question waited longer than turn_max_runtime_ms. The engine counted the wait for the owner as
// working time and stopped the turn, so the card took no answer any more. The real gateway, bridge and engine run on the fake
// model. No test sleeps: a second session whose turn starts after the question tells, by its own stop, that the limit has passed.

// A turn asks its question within a second or two; a turn stopped before that fails by name in askingWork.
const LIMIT_MS = 20_000;
const WAIT_MS = LIMIT_MS + 60_000;

type Entry = {
	type: string; customType?: string; data?: { kind?: string };
	message?: { role?: string; toolCallId?: string; content?: unknown };
};
type AskingWork = { readonly decision: DecisionInfo; readonly toolCallId: string; readonly sessionId: string; readonly path: string };

let server: InboxServer;
let device: InboxDevice;
let web: InboxSocket;
const heldGates: string[] = [];

beforeAll(async () => {
	server = await startInboxServer({ env: { ZGW_OMO_PERMISSION_PRESET: "full-access" } });
	// A session reads the engine settings when it opens: main is open already, so only the sessions of these tests get the limit.
	const settings = join(server.harness.agentDir, "settings.json");
	writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), turn_max_runtime_ms: LIMIT_MS }));
	device = await server.pair();
	web = await device.connect();
}, 180_000);

afterAll(async () => {
	if (server) await cleanupInbox(server, web ? [web] : [], async () => {
		await Promise.all(heldGates.map((gate) => control("release", gate)));
	});
}, 180_000);

async function control(operation: "hold" | "entered" | "release", gate: string): Promise<void> {
	const response = await fetch(`${server.harness.fakeModelUrl}/__control/${operation}/${gate}`, {
		method: operation === "entered" ? "GET" : "POST", signal: AbortSignal.timeout(30_000),
	});
	expect(response.status).toBe(200);
	if (operation === "hold") heldGates.push(gate);
}

function waitDecision(predicate: (decision: DecisionInfo) => boolean, after: number): Promise<DecisionInfo> {
	const of = (event: { type: string; data: unknown }) => event.type === "decision.updated" ? (event.data as DecisionUpdatedData).decision : undefined;
	return web.wait((event) => {
		const decision = of(event);
		return decision !== undefined && predicate(decision);
	}, after, WAIT_MS).then((event) => of(event)!);
}

async function detail(id: string): Promise<DecisionInfo> {
	const response = await device.request(`/api/decisions/${id}`);
	expect(response.status).toBe(200);
	return await response.json() as DecisionInfo;
}

const entriesOf = (path: string): Entry[] => readFileSync(path, "utf8").trim().split("\n").map((line) => JSON.parse(line) as Entry);
const deadlineStop = (entry: Entry) => entry.type === "custom" && entry.customType === "deadline-stop";
const resultOf = (toolCallId: string) => (entry: Entry) => entry.message?.role === "toolResult" && entry.message.toolCallId === toolCallId;

/** Main starts a work whose turn asks a required question; resolves when the owner can answer its card. */
async function askingWork(gate: string): Promise<AskingWork> {
	const mark = web.events.length;
	const rpcMark = server.rpcEvents.length;
	const asked = waitDecision((decision) => decision.workId !== null && decision.method === "question" && decision.bindingState === "live", mark);
	const stopped = server.waitRpc("work turn stopped before its question", (event) => event.type === "turn_deadline_stop", rpcMark, WAIT_MS)
		.then(() => { throw new Error(`turn_max_runtime_ms ${LIMIT_MS} passed before the work asked its question`); });
	stopped.catch(() => {}); // Only the race below reads it.
	web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: `ZGW_TEST_TOOL ${JSON.stringify({
		id: `call_start_${gate}`, name: "zgw_work_start",
		args: { title: gate, goal: "ask the owner", cwd: server.harness.workDir, instructions: `fixture:ask-wait:${gate}` },
	})}` } }));
	const decision = await Promise.race([asked, stopped]);
	const path = decision.sourceSessionPath;
	const sessionId = path === null ? null : server.rpcSessionId(path);
	const { toolCallId } = decision.payload as { toolCallId?: string };
	if (path === null || sessionId === null || !toolCallId) throw new Error("work question has no engine session or tool call");
	expect(decision).toMatchObject({ status: "pending", required: true, deadlineAt: null, allowedActions: ["answer"] });
	expect(entriesOf(path).filter(resultOf(toolCallId))).toEqual([]);
	return { decision, toolCallId, sessionId, path };
}

/** Answers Yes through the route the web card uses; resolves with the delivered decision. */
async function answerYes(id: string): Promise<DecisionInfo> {
	const current = await detail(id);
	const delivered = waitDecision((decision) => decision.id === id && decision.status === "delivered", web.events.length);
	const { questions } = current.payload as { questions: { id: string }[] };
	const response = await device.request(`/api/decisions/${id}/answer`, {
		method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ expectedRevision: current.revision, submissionId: crypto.randomUUID(), mode: "answer",
			response: { answers: { [questions[0]!.id]: { selected: ["Yes"] } } } }),
	});
	expect(response.status).toBe(200);
	return await delivered;
}

/** Resolves once a turn that starts now was stopped by the limit, so every turn that started earlier is past it, too. */
async function limitPassed(): Promise<void> {
	const { omo, sessionDir, workDir, waitForEvent } = server.harness;
	const { sessionId } = await omo.command<{ sessionId: string }>("open_session", {
		sessionPath: join(sessionDir, "limit-clock.jsonl"), cwd: workDir, permissionPreset: "full-access", kind: "interactive", auto_title: false,
	});
	await control("hold", "limit-clock");
	await omo.command("prompt", { sessionId, message: "ZGW_TEST_WRITE_HOLD limit-clock" });
	await control("entered", "limit-clock");
	const stop = await waitForEvent("clock turn stopped by the limit", (event) => event.type === "turn_deadline_stop" && event.sessionId === sessionId, WAIT_MS);
	expect(stop.deadline).toMatchObject({ kind: "max_runtime", limitMs: LIMIT_MS });
}

test("a required work question that waited past turn_max_runtime_ms still takes its answer, and the same turn goes on with it", async () => {
	const { decision, toolCallId, sessionId, path } = await askingWork("past-limit");
	await limitPassed();

	const waiting = await detail(decision.id);
	console.log(`QUESTION_PAST_LIMIT ${JSON.stringify({ status: waiting.status, bindingState: waiting.bindingState, reason: waiting.reason,
		allowedActions: waiting.allowedActions, deadlineStops: entriesOf(path).filter(deadlineStop).map((entry) => entry.data),
		questionResult: entriesOf(path).find(resultOf(toolCallId))?.message?.content ?? null })}`);
	expect(waiting).toMatchObject({ status: "pending", bindingState: "live", allowedActions: ["answer"] });
	expect(entriesOf(path).filter(deadlineStop)).toEqual([]);

	const rpcMark = server.rpcEvents.length;
	const idle = server.waitRpc("work turn ended", (event) => event.type === "agent_idle" && event.sessionId === sessionId, rpcMark, WAIT_MS);
	const [delivered] = await Promise.all([answerYes(decision.id), idle]);
	expect(delivered).toMatchObject({ reason: "question_receipt", answerRoute: "live_response" });

	// No new run started: the turn that asked is the turn that got the answer.
	expect(server.rpcEvents.slice(rpcMark).filter((event) => event.sessionId === sessionId && event.type === "agent_start")).toEqual([]);
	const entries = entriesOf(path);
	const results = entries.filter(resultOf(toolCallId));
	expect(results).toHaveLength(1);
	expect(JSON.stringify(results[0])).toContain("Yes");
	const after = entries.slice(entries.indexOf(results[0]!) + 1);
	expect(after.filter((entry) => entry.message?.role === "user")).toEqual([]);
	expect(entries.filter(deadlineStop)).toEqual([]);
	// The fake model ends the turn with the tool result it was given.
	const last = after.filter((entry) => entry.message?.role === "assistant").at(-1);
	expect(JSON.stringify(last)).toMatch(/ZGW_WORK_ANSWERED .*Yes/);
}, 240_000);

test("the limit still stops a turn that works on after its question was answered", async () => {
	await control("hold", "works-on");
	const { decision, toolCallId, sessionId, path } = await askingWork("works-on");
	const rpcMark = server.rpcEvents.length;
	const stopped = server.waitRpc("answered turn stopped by the limit", (event) => event.type === "turn_deadline_stop" && event.sessionId === sessionId, rpcMark, WAIT_MS);
	const idle = server.waitRpc("stopped turn ended", (event) => event.type === "agent_idle" && event.sessionId === sessionId, rpcMark, WAIT_MS);
	expect(await answerYes(decision.id)).toMatchObject({ reason: "question_receipt" });
	await control("entered", "works-on");
	expect((await stopped).deadline).toMatchObject({ kind: "max_runtime", limitMs: LIMIT_MS });
	await idle;

	const entries = entriesOf(path);
	const answered = entries.findIndex(resultOf(toolCallId));
	expect(JSON.stringify(entries[answered])).toContain("Yes");
	expect(entries.findIndex(deadlineStop)).toBeGreaterThan(answered);
}, 240_000);
