import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { OmoEvent } from "../../src/omo/client.ts";
import type { DecisionInfo, Envelope } from "../../src/protocol.ts";
import type { WorkItem, WorkUpdate } from "../../src/store.ts";
import type { WorkStatusData } from "../../src/work-status.ts";
import { endRecordName, readSessionHeader } from "../../src/heavy-slots.ts";
import { cleanupInbox, connectInboxSocket, startInboxServer, type InboxServer, type InboxSocket } from "../fixtures/inbox-server.ts";
import { installedVersions, omoUnderTest } from "../contract/harness.ts";

// Bugs 669, 670 and 673 (work 29415ff1) on the real gateway process, the real bridge and the real engine, with the scripted model
// test/fixtures/work-watch-retest-b-model.ts. Each scenario asserts the behavior the bug notes expect (docs/patch-notes-next.md), so
// it fails on code that still has the bug; the controls pass on both. Records are read through the gateway's own API, never its DB.

const ROOT = new URL("../..", import.meta.url).pathname;
const MODEL = join(ROOT, "test/fixtures/work-watch-retest-b-model.ts");
const SHORT_STALL_GATEWAY = join(ROOT, "test/fixtures/watch-short-gateway.ts");
const ENGINE = basename(dirname(dirname(dirname(omoUnderTest()))));
console.log(`[engine] build ${ENGINE}, ${JSON.stringify(installedVersions())}`);

const WATCH_669 = { ZGW_WATCH_UNRESPONSIVE_MS: "4000", ZGW_WATCH_BROKEN_AFTER_MS: "3000", ZGW_WATCH_REPORT_REQUEST_MS: "8000", ZGW_WATCH_REPORT_RESPONSE_MS: "5000" };

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function workRequest<T>(server: InboxServer, operation: string, payload: Record<string, unknown>): Promise<T> {
	const response = await fetch(`${server.webUrl}/internal/work`, {
		method: "POST", headers: { authorization: `Bearer ${server.harness.token}`, "content-type": "application/json" },
		body: JSON.stringify({ operation, payload, sourceSessionPath: server.mainPath, requestKey: JSON.stringify([server.mainPath, crypto.randomUUID()]) }),
		signal: AbortSignal.timeout(30_000),
	});
	if (response.status !== 200) throw new Error(`work_${operation}:${response.status}:${await response.text()}`);
	return response.json();
}

async function control(server: InboxServer, operation: "hold" | "entered" | "release", gate: string): Promise<void> {
	const response = await fetch(`${server.harness.fakeModelUrl}/__control/${operation}/${gate}`, {
		method: operation === "entered" ? "GET" : "POST", signal: AbortSignal.timeout(120_000),
	});
	if (!response.ok) throw new Error(`model_control_${operation}_${gate}:${response.status}`);
}

async function until<T>(label: string, read: () => Promise<T | undefined> | T | undefined, timeoutMs: number): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		const value = await read();
		if (value !== undefined) return value;
		if (Date.now() >= deadline) throw new Error(`timed out after ${timeoutMs} ms waiting for ${label}`);
		await Bun.sleep(250);
	}
}

/** The watcher's alerts of a work that main has not published (the scripted main never publishes), in record order. */
async function alerts(server: InboxServer, workId: string): Promise<WorkUpdate[]> {
	const list = await workRequest<{ unreported: WorkUpdate[] }>(server, "list", { filter: "unreported" });
	return list.unreported.filter((update) => update.workId === workId && record(update.details) && update.details.source === "watcher");
}

type BrokenPayload = { kind: "work_broken"; workId: string; commandSeq: number; reason: string; choices: Record<"cancel" | "instruct" | "wait", string> };

async function brokenCards(server: InboxServer, workId: string): Promise<(DecisionInfo & { payload: BrokenPayload })[]> {
	const response = await fetch(`${server.webUrl}/api/decisions`, { signal: AbortSignal.timeout(30_000) });
	const page = (await response.json()) as { decisions: DecisionInfo[] };
	return page.decisions.filter((decision): decision is DecisionInfo & { payload: BrokenPayload } =>
		record(decision.payload) && decision.payload.kind === "work_broken" && decision.payload.workId === workId)
		.sort((a, b) => a.payload.commandSeq - b.payload.commandSeq);
}

async function board(server: InboxServer, workId: string) {
	const data = (await (await fetch(`${server.webUrl}/api/work-status`, { signal: AbortSignal.timeout(30_000) })).json()) as WorkStatusData;
	return data.slots.find((slot) => slot?.id === workId) ?? undefined;
}

/**
 * The read-only test preset asks before tools; answer each live permission request once, as the e2e suite does. Every decision
 * update is kept in `seen`: the decisions list shows unresolved decisions only, so a delivered or closed card is seen here.
 */
async function approver(server: InboxServer, approvals: Promise<unknown>[], seen: Map<string, DecisionInfo>): Promise<InboxSocket> {
	const socket = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
	socket.socket.addEventListener("message", (message) => {
		const event = JSON.parse(String(message.data)) as Envelope;
		const value = event.type === "decision.updated" && record(event.data) ? event.data.decision as DecisionInfo : undefined;
		if (value && (seen.get(value.id)?.revision ?? -1) <= value.revision) seen.set(value.id, value);
		if (!value?.permission || value.status !== "pending" || value.bindingState !== "live") return;
		approvals.push(fetch(`${server.webUrl}/api/decisions/${value.id}/answer`, {
			method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ expectedRevision: value.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { value: "Allow once" } }),
			signal: AbortSignal.timeout(30_000),
		}).catch((error: unknown) => error));
	});
	return socket;
}

async function answerWait(server: InboxServer, card: DecisionInfo & { payload: BrokenPayload }): Promise<void> {
	const answered = await fetch(`${server.webUrl}/api/decisions/${card.id}/answer`, {
		method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ expectedRevision: card.revision, submissionId: crypto.randomUUID(), mode: "resume",
			response: { answers: { action: { selected: [card.payload.choices.wait] } } } }),
		signal: AbortSignal.timeout(30_000),
	});
	expect(answered.status).toBe(200);
}

/** Engine frames name sessions by wire ids (rpc-N), not by their file ids; a work's frames are those of a session other than main. */
function workFrame(server: InboxServer, frame: OmoEvent): boolean {
	return typeof frame.sessionId === "string" && frame.sessionId !== server.mainSessionId;
}

function statusRequestsSent(server: InboxServer): number {
	return server.rpcCommands.filter((frame) => workFrame(server, frame) && JSON.stringify(frame).includes("status_request")).length;
}

async function startWork(server: InboxServer, title: string, instructions: string): Promise<WorkItem> {
	const { work } = await workRequest<{ work: WorkItem }>(server, "start", { title, goal: "work watcher retest b", cwd: server.harness.workDir, instructions });
	return work;
}

async function sessionIdOf(work: WorkItem): Promise<string> {
	return until(`session header of ${basename(work.sessionPath)}`, () => readSessionHeader(work.sessionPath).id ?? undefined, 30_000);
}

/**
 * Bug 669: a work broken while its model call is held gets its first alert and card; the operator answers "keep waiting"; the work
 * then really runs (the model replies), stops without a report and does not answer the watcher's status request. That is a new
 * breakage (design section 6): a second alert keyed on the status request and a new card.
 * On the real engine the status request itself starts a turn of the work, and its steps are life after the answer
 * (src/work-watch.ts alive). So the reconnect of A1 comes after that turn and before the verdict: then the new connection has seen
 * no step since the answer.
 */
async function keepWaitingThenStops(variant: "A0" | "A1"): Promise<void> {
	const server = await startInboxServer({ modelFixture: MODEL, env: { ...WATCH_669, ...(variant === "A1" ? { ZGW_WATCH_REPORT_RESPONSE_MS: "15000" } : {}) } });
	const approvals: Promise<unknown>[] = [];
	const seen = new Map<string, DecisionInfo>();
	const sockets: InboxSocket[] = [];
	const begun = Date.now();
	const log = (line: string) => console.log(`[669 ${variant}] +${Date.now() - begun} ms ${line}`);
	const silentTurn = async (label: string, after: number) => {
		const reply = await server.waitRpc(label, (event) => workFrame(server, event) && event.type === "message_end" &&
			JSON.stringify(event.message ?? "").includes("RETEST_WORK_SILENT"), after, 60_000);
		const index = server.rpcEvents.indexOf(reply);
		await server.waitRpc(`${label}: the run ends`, (event) => event.sessionId === reply.sessionId && event.type === "agent_settled", index, 60_000);
		return index + 1;
	};
	try {
		sockets.push(await approver(server, approvals, seen));
		const gate = `w669${variant}`;
		await control(server, "hold", gate);
		const work = await startWork(server, `retest 669 ${variant}`, `retest:hold-silent:${gate}`);
		await control(server, "entered", gate);
		log("the work's first model call is held");

		const first = await until("the first broken card", async () => (await brokenCards(server, work.id)).find((card) => card.payload.commandSeq === 1), 60_000);
		expect(first.payload.reason).toBe("no_activity");
		await until("the first broken alert", async () => (await alerts(server, work.id)).find((alert) => alert.sourceKey === `watch:broken:${work.id}:1`), 30_000);
		log(`first breakage: card ${first.id} and alert watch:broken:<work>:1`);
		await answerWait(server, first);
		await until("main's receipt of the answer", () => seen.get(first.id)?.status === "delivered" ? true : undefined, 60_000);
		log("the operator answered keep waiting and main received the answer");

		await control(server, "release", gate);
		const after = await silentTurn("the work's reply after the answer", 0);
		log("the work ran again (model replied) and stopped without a report");
		await until("the watcher's status request reaches the work", () => statusRequestsSent(server) > 0 ? true : undefined, 60_000);
		await silentTurn("the work's turn on the status request", after);
		log("status request sent; the work ran a turn on it and stopped without a report");
		if (variant === "A1") {
			const before = await board(server, work.id);
			expect(before?.state, "A1 precondition: not judged broken before the restart").not.toBe("broken");
			await server.restart();
			sockets.push(await approver(server, approvals, seen));
			log("the gateway restarted after the work's last turn, before the verdict");
		}

		await until("the broken verdict on the unanswered status request", async () => (await board(server, work.id))?.state === "broken" ? true : undefined, 60_000);
		log("the board shows the work broken again");
		const second = await until("a second broken alert", async () => {
			const keys = (await alerts(server, work.id)).map((alert) => alert.sourceKey);
			return keys.includes(`watch:broken:${work.id}:2`) ? keys : undefined;
		}, 5_000).catch(async () => (await alerts(server, work.id)).map((alert) => alert.sourceKey));
		const cards = (await brokenCards(server, work.id)).map((card) => `${card.payload.commandSeq}:${card.status}/${card.payload.reason}`);
		log(`alerts ${JSON.stringify(second)} open cards ${JSON.stringify(cards)}`);
		expect(second, "a second broken alert keyed on the status request (seq 2)").toContain(`watch:broken:${work.id}:2`);
		expect(cards, "a new work_broken card for the status request").toContain("2:pending/status_request_unanswered");
		await Promise.all(approvals);
	} finally {
		await cleanupInbox(server, sockets);
	}
}

test("669 A0 control: keep waiting, the work runs and stops, its status request goes unanswered: second alert and card", async () => {
	await keepWaitingThenStops("A0");
}, 240_000);

test("669 A1: as A0, but the gateway restarts after the work's turn on the status request: second alert and card", async () => {
	await keepWaitingThenStops("A1");
}, 240_000);

/** Whether the session file holds an assistant reply with this text, and the activity lines written after the provider error. */
function sessionAfterError(path: string, text: string): { replied: boolean; lines: string[] } {
	const entries = readFileSync(path, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
	const failed = entries.findIndex((entry) => record(entry.message) && entry.message.role === "assistant" && entry.message.stopReason === "error");
	const after = failed === -1 ? [] : entries.slice(failed + 1);
	return {
		replied: after.some((entry) => record(entry.message) && entry.message.role === "assistant" && JSON.stringify(entry.message.content).includes(text)),
		lines: after.map((entry) => entry.type === "custom" ? `custom:${String(entry.customType)}` : entry.type === "message" && record(entry.message) ? `message:${String(entry.message.role)}` : String(entry.type)),
	};
}

test("670: a work recovers with a good reply while the gateway is down: after the restart its broken card closes as recovered", async () => {
	const server = await startInboxServer({ modelFixture: MODEL, env: { ZGW_WATCH_REPORT_REQUEST_MS: "60000", ZGW_WATCH_REPORT_RESPONSE_MS: "60000" } });
	const approvals: Promise<unknown>[] = [];
	const seen = new Map<string, DecisionInfo>();
	const sockets: InboxSocket[] = [];
	const begun = Date.now();
	const log = (line: string) => console.log(`[670] +${Date.now() - begun} ms ${line}`);
	try {
		sockets.push(await approver(server, approvals, seen));
		const flag = `retest-flag-${crypto.randomUUID()}`;
		const work = await startWork(server, "retest 670", `retest:wait-error:${flag}`);
		const card = await until("the broken card on the model error", async () => (await brokenCards(server, work.id)).find((each) => each.payload.commandSeq === 1), 120_000);
		expect(card.payload.reason).toBe("model_error");
		await until("the broken alert", async () => (await alerts(server, work.id)).find((alert) => alert.sourceKey === `watch:broken:${work.id}:1`), 30_000);
		log(`the work reported waiting, then stopped on a provider error: card ${card.id} and its alert`);

		let after: ReturnType<typeof sessionAfterError> | undefined;
		await server.restart(async () => {
			// While the gateway is down the background command ends; the engine wakes the work and the model replies normally.
			writeFileSync(join(server.harness.workDir, flag), "");
			after = await until("the good reply in the work session while the gateway is down", () => {
				const read = sessionAfterError(work.sessionPath, "RETEST_RECOVERED");
				return read.replied ? read : undefined;
			}, 120_000);
		});
		sockets.push(await approver(server, approvals, seen));
		log(`the work replied while the gateway was down; session lines after the error: ${JSON.stringify(after?.lines)}`);

		const slot = await until("the watcher's verdict after the restart", async () => {
			const read = await board(server, work.id);
			return read?.state === "waiting" ? read : undefined;
		}, 60_000);
		log(`verdict after the restart: ${slot.state} (${slot.note ?? ""})`);
		const byId = async () => (await (await fetch(`${server.webUrl}/api/decisions/${card.id}`, { signal: AbortSignal.timeout(30_000) })).json()) as DecisionInfo;
		const closed = await until("the broken card closes", async () => {
			const read = await byId();
			return read.status === "closed" ? read : undefined;
		}, 5_000).catch(byId);
		log(`card after the restart: ${closed?.status}/${closed?.reason}`);
		expect([closed?.status, closed?.reason], "the open work_broken card closes as recovered").toEqual(["closed", "work_broken_recovered"]);
		await Promise.allSettled(approvals);
	} finally {
		await cleanupInbox(server, sockets);
	}
}, 300_000);

const N_WATCH = { ZGW_WATCH_UNRESPONSIVE_MS: "5000", ZGW_WATCH_TOOL_QUIET_MS: "5000", ZGW_WATCH_BROKEN_AFTER_MS: "5000", ZGW_TEST_WATCH_SLOT_GRACE_MS: "1000" };
const N_RUN_MS = 4_000;
const N_RUN_LIMIT_MS = 30_000;
const N_SCHEDULE_MS = 60_000;
const N_TOLERANCE_MS = 6_000;

/** One heavy slot run of a child task of `root`, written as host/heavy-slot.ts writes it: the claim while it runs, the end record after. */
async function childRun(dir: string, root: string, signal: { stop: boolean }): Promise<void> {
	const started = new Date();
	const info = { v: 1, kind: "test", command: "bun test child-retest", startedAt: started.toISOString(), session: "child-retest.jsonl", root };
	const slot = join(dir, "test-1");
	mkdirSync(slot, { recursive: true });
	writeFileSync(join(slot, "pid"), `${process.pid}\n`);
	writeFileSync(join(slot, "info.json"), JSON.stringify(info));
	writeFileSync(join(slot, "run.json"), JSON.stringify({ v: 1, limitMs: N_RUN_LIMIT_MS, deadline: new Date(started.valueOf() + N_RUN_LIMIT_MS).toISOString() }));
	// The child's command runs for N_RUN_MS: the length of a run is the input of this case, not a wait for a state.
	for (const end = started.valueOf() + N_RUN_MS; !signal.stop && Date.now() < end;) await Bun.sleep(100);
	rmSync(slot, { recursive: true, force: true });
	writeFileSync(join(dir, endRecordName(info.startedAt, process.pid)),
		JSON.stringify({ ...info, endedAt: new Date().toISOString(), exitCode: 0, signal: null, timedOut: false, limitMs: N_RUN_LIMIT_MS }));
}

test("673 N: a parent turn with no events while its child runs heavy commands, one after another: broken from its own quiet", async () => {
	const server = await startInboxServer({ modelFixture: MODEL, gatewayEntry: () => SHORT_STALL_GATEWAY, env: N_WATCH });
	const sockets: InboxSocket[] = [];
	const signal = { stop: false };
	let schedule: Promise<void> = Promise.resolve();
	const begun = Date.now();
	const log = (line: string) => console.log(`[673 N] +${Date.now() - begun} ms ${line}`);
	try {
		await control(server, "hold", "parent");
		const work = await startWork(server, "retest 673 N", "retest:hold-silent:parent");
		await control(server, "entered", "parent");
		const parent = await sessionIdOf(work);
		const dir = join(server.harness.home, "heavy-slots");
		mkdirSync(dir, { recursive: true });
		const parentEvents = () => server.rpcEvents.filter((event) => workFrame(server, event)).length;
		let seen = parentEvents();
		let lastParentEvent = Date.now();
		log("the parent's model call is held: its turn runs with no events");

		const scheduleEnd = Date.now() + N_SCHEDULE_MS;
		let runs = 0;
		schedule = (async () => {
			while (!signal.stop && Date.now() < scheduleEnd) {
				await childRun(dir, parent, signal);
				runs++;
			}
		})();
		let heavyShown = false;
		let unresponsiveAt: number | null = null;
		let brokenAt: number | null = null;
		const horizon = scheduleEnd + 5_000 + 5_000 + 10_000;
		while (brokenAt === null && Date.now() < horizon) {
			const count = parentEvents();
			if (count !== seen) { seen = count; lastParentEvent = Date.now(); }
			const slot = await board(server, work.id);
			if ((slot?.heavy?.holding.length ?? 0) > 0) heavyShown = true;
			if (slot?.state === "unresponsive" && unresponsiveAt === null) unresponsiveAt = Date.now();
			if ((await alerts(server, work.id)).some((alert) => alert.sourceKey === `watch:broken:${work.id}:1`)) brokenAt = Date.now();
			else await Bun.sleep(250);
		}
		signal.stop = true;
		await schedule;
		const since = (at: number | null) => at === null ? "never" : `${at - lastParentEvent} ms`;
		log(`child runs ${runs} until +${scheduleEnd - begun} ms; heavy shown on the card: ${heavyShown}; after the parent's last event: unresponsive ${since(unresponsiveAt)}, broken alert ${since(brokenAt)}`);
		expect(heavyShown, "precondition: the gateway reads the child's slot runs as the parent's").toBe(true);
		const bound = Number(N_WATCH.ZGW_WATCH_UNRESPONSIVE_MS) + Number(N_WATCH.ZGW_WATCH_BROKEN_AFTER_MS) + N_TOLERANCE_MS;
		expect(brokenAt === null ? Infinity : brokenAt - lastParentEvent, `broken alert within unresponsiveMs + brokenAfterMs (+${N_TOLERANCE_MS} ms) of the parent's last event`).toBeLessThanOrEqual(bound);
	} finally {
		signal.stop = true;
		await schedule;
		await control(server, "release", "parent").catch(() => undefined);
		await cleanupInbox(server, sockets);
	}
}, 240_000);
