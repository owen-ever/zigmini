import { expect, test } from "bun:test";
import { gapsRig, record } from "../fixtures/agent-collaboration-gaps-rig.ts";

// F2 review blockers over the real engine, bridge, Hub and Store: a failed collaboration dispatch never becomes an
// unhandled rejection, and a user stop of a collaboration run ends it once without blocking later work.

const evidence = (name: string, value: unknown, home: string) => console.log(`F2FIX_EVIDENCE ${name} ${JSON.stringify(value).replaceAll(home, "<fixture>")}`);
const TERMINAL = ["completed", "failed", "interrupted", "cancelled", "version_conflict"];

/** Records unhandled rejections and console.error lines from before the scenario starts until `release()`. */
function watchProcess() {
	const rejections: string[] = [], errors: string[] = [];
	const onRejection = (reason: unknown) => { rejections.push(String(reason)); };
	const original = console.error;
	process.on("unhandledRejection", onRejection);
	console.error = (...args: unknown[]) => { errors.push(args.map(String).join(" ")); original(...args); };
	return { rejections, errors, release() { console.error = original; process.off("unhandledRejection", onRejection); } };
}

type Rig = Awaited<ReturnType<typeof gapsRig>>;
const terminalWrites = (rig: Rig, conv: string, requestId: string) => rig.store.eventsAfter(conv, 0, -1).filter(event =>
	event.type === "agent.collaboration.status" && record(event.data) && event.data.requestId === requestId && TERMINAL.includes(String(event.data.state)))
	.map(event => (event.data as { state: string }).state);
const finalReplies = (rig: Rig, conv: string, requestId: string) => rig.store.eventsAfter(conv, 0, -1)
	.filter(event => event.type === "agent.collaboration.final_reply" && record(event.data) && event.data.requestId === requestId).map(event => event.data);
const replySettled = (rig: Rig, requestId: string) => rig.store.agentActivations(requestId).some(x => x.direction === "reply" && x.state === "consumed" && x.quiesced);

test("F2-1 real engine: a failed get_state RPC in A's dispatch is logged and reported, A's input stays queued, and A's next turn runs it", async () => {
	const watch = watchProcess();
	let convA = "", sessionA: unknown, failed = false;
	const rig = await gapsRig("f2rpc", async (command, forward) => {
		if (command.type === "open_session" && record(command.params.context) && command.params.context.zgw_conv === convA) {
			const opened = await forward();
			if (record(opened)) sessionA = opened.sessionId;
			return opened;
		}
		if (command.type === "get_state" && !failed && sessionA !== undefined && command.params.sessionId === sessionA) {
			failed = true;
			throw new Error("rpc_get_state_failed");
		}
		return forward();
	});
	try {
		// Given: main may ask A, and the first get_state on A's session fails.
		const a = rig.define("A", []);
		convA = rig.hub().createConversation("A", a).id;
		await rig.script({
			"main:Q41_RPC_START": [{ name: "zgw_agent_request", arguments: { agentId: a, kind: "task", text: "Answer once." } }],
			"A:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "RPC RETRY OK" } }],
			"A:Q41_RPC_OWNER": [{ text: "OWNER TURN OK" }],
		});
		await rig.connect();
		// When: main asks A and the dropped (`void`) dispatch of A's input hits the failing RPC.
		await rig.owner("main", "Q41_RPC_START");
		const blocked = () => rig.store.eventsAfter(convA, 0, -1).filter(e => e.type === "agent.collaboration.blocked").map(e => e.data);
		await rig.waitUntil("A's dispatch reported its failure", () => blocked().length > 0, 60000);
		const [request] = rig.store.listAgentRequests("main").requests;
		if (!request) throw new TypeError("f2rpc_request_missing");
		// Then: nothing escaped as an unhandled rejection; the failure is logged once and A's input is still queued, unsent.
		expect(watch.rejections).toEqual([]);
		expect(blocked()).toEqual([{ code: "dispatch_failed" }]);
		expect(watch.errors.filter(line => line.startsWith("collaboration dispatch failed"))).toEqual([`collaboration dispatch failed (${convA}): rpc_get_state_failed`]);
		expect(rig.store.agentActivations(request.id).map(x => `${x.direction}:${x.state}`)).toEqual(["request:queued"]);
		expect(rig.prompts.filter(p => p.sessionId === sessionA && p.collaboration)).toEqual([]);
		// And: the next dispatch (after A's own owner turn settles) delivers it once and the result reaches main.
		await rig.owner(convA, "Q41_RPC_OWNER");
		await rig.waitUntil("A ran the request and main consumed the reply", () => rig.store.getAgentRequest(request.id)?.state === "completed" &&
			replySettled(rig, request.id), 120000);
		await rig.settle();
		expect(rig.errors).toEqual([]);
		expect(watch.rejections).toEqual([]);
		expect(rig.store.agentResult(rig.store.getAgentRequest(request.id)!.resultId!)?.text).toBe("RPC RETRY OK");
		expect(rig.prompts.filter(p => p.sessionId === sessionA && p.collaboration)).toHaveLength(1);
		expect(terminalWrites(rig, "main", request.id)).toEqual(["completed"]);
		evidence("F2-1-rpc", { requestId: request.id, blocked: blocked(), logged: watch.errors.filter(l => l.startsWith("collaboration dispatch")) }, rig.h.home);
	} finally { watch.release(); await rig.stop(); }
}, 300000);

test("F2-2 real engine: a user stop of A's collaboration run cancels its request once, main gets one final reply, and A takes later input with its delete gate open", async () => {
	const watch = watchProcess();
	// Every stop command the engine took (the old abort, or todo 18's session Stop `interrupt {background}`), with its answer.
	const stops: { type: string; session: unknown; answer: unknown }[] = [];
	const rig = await gapsRig("f2stop", async (command, forward) => {
		if (command.type !== "abort" && command.type !== "interrupt") return forward();
		const answer = await forward();
		stops.push({ type: command.type, session: command.params.sessionId, answer });
		return answer;
	});
	try {
		// Given: main asked A and A's run is in flight (parked in the model).
		const a = rig.define("A", []);
		const convA = rig.hub().createConversation("A", a).id;
		await rig.script({
			"main:Q42_STOP_START": [{ name: "zgw_agent_request", arguments: { agentId: a, kind: "task", text: "Long task." } }],
			"A:request": [{ park: "a" }],
			"A:Q42_A_NEXT": [{ text: "A OWNER OK" }],
			"main:Q45_STOP_AGAIN": [{ name: "zgw_agent_request", arguments: { agentId: a, kind: "task", text: "Second task." } }],
		});
		await rig.connect();
		await rig.owner("main", "Q42_STOP_START");
		await rig.parked("a");
		// The stop button exists only while the Hub shows the run as busy.
		await rig.waitUntil("A's run shown as running", () => rig.hub().activity(convA).main, 60000);
		const [request] = rig.store.listAgentRequests("main").requests;
		if (!request) throw new TypeError("f2stop_request_missing");
		expect(request.state).toBe("running");
		// When: the owner presses stop on A.
		const eventsBefore = rig.h.events.length;
		await rig.hub().interrupt(convA);
		await rig.waitUntil("A's stopped run settled and main consumed the final reply", () => rig.store.getAgentRequest(request.id)?.state === "cancelled" &&
			rig.store.mainTurn(convA) === null && replySettled(rig, request.id) && rig.store.mainTurn("main") === null, 60000);
		// Then: one terminal state, recorded as the owner's stop; A's run aborted once and never re-ran.
		expect(rig.store.getAgentRequest(request.id)).toMatchObject({ state: "cancelled", cancelReason: "owner_stopped", resultId: null });
		expect(terminalWrites(rig, "main", request.id)).toEqual(["cancelled"]);
		expect(rig.store.agentActivations(request.id).find(x => x.direction === "request")).toMatchObject({ state: "consumed", quiesced: true });
		// A's run was stopped once, by a stop the engine took: the engine ended A's turn aborted, and a session Stop's receipt names
		// no execution it failed to end. No other session was stopped.
		const sessionA = await rig.sessionId(convA);
		expect(stops.map(s => s.session)).toEqual([sessionA]);
		expect(rig.h.events.slice(eventsBefore).filter(e => e.type === "agent_end" && e.sessionId === sessionA && (e as { aborted?: unknown }).aborted === true)).toHaveLength(1);
		const [stop] = stops;
		if (stop?.type === "interrupt") expect(stop.answer).toMatchObject({ interrupted: true, background: { failed: [] } });
		expect((await rig.observations()).filter(o => o.actor === "A" && o.phase === "request").map(o => o.ordinal)).toEqual([0]);
		// And: main got exactly one result-less final reply.
		expect(finalReplies(rig, "main", request.id)).toEqual([{ requestId: request.id, rootId: request.rootId, direction: "reply", trust: "delegated",
			state: "cancelled", reason: "owner_stopped", resultId: null, manifest: [] }]);
		expect(rig.store.agentActivations(request.id).filter(x => x.direction === "reply")).toHaveLength(1);
		// And: A is free: an owner turn runs, a later collaboration input is claimed and runs, and A deletes.
		expect(rig.store.agentCollaborationBusy(convA)).toBe(false);
		await rig.unpark("a");
		await rig.owner(convA, "Q42_A_NEXT");
		await rig.waitUntil("A's owner turn finished", () => rig.store.mainTurn(convA) === null &&
			(rig.store.eventsAfter(convA, 0, -1).filter(e => e.type === "message.user").length === 1), 60000);
		await rig.owner("main", "Q45_STOP_AGAIN");
		const second = () => rig.store.listAgentRequests("main").requests.find(r => r.id !== request.id);
		await rig.waitUntil("A ran the later request and main consumed its reply", () => {
			const next = second();
			return next !== undefined && TERMINAL.includes(next.state) && replySettled(rig, next.id) && rig.store.mainTurn("main") === null && rig.store.mainTurn(convA) === null;
		}, 120000);
		const next = second()!;
		expect(rig.store.agentActivations(next.id).find(x => x.direction === "request")).toMatchObject({ state: "consumed", quiesced: true });
		expect(rig.store.eventsAfter(convA, 0, -1).filter(e => e.type === "agent.collaboration.blocked")).toEqual([]);
		await rig.settle();
		// The delete route's collaboration gate (agent_collaboration_busy) is open again.
		expect(rig.store.agentCollaborationBusy(convA)).toBe(false);
		expect(rig.errors).toEqual([]);
		expect(watch.rejections).toEqual([]);
		evidence("F2-2-stop", { requestId: request.id, final: finalReplies(rig, "main", request.id), statuses: terminalWrites(rig, "main", request.id),
			stops: stops.map(s => s.type), later: { requestId: next.id, state: next.state } }, rig.h.home);
	} finally { watch.release(); await rig.stop(); }
}, 300000);

test("F2-2 real engine: a user stop of main reading a root reply settles that reply once and main takes the next reply", async () => {
	const watch = watchProcess();
	const aborts: unknown[] = [];
	const rig = await gapsRig("f2root", async (command, forward) => {
		if (command.type === "abort") aborts.push(command.params.sessionId);
		return forward();
	});
	try {
		// Given: A answered main's request and main's run reading that reply is in flight.
		const a = rig.define("A", []);
		rig.hub().createConversation("A", a);
		await rig.script({
			"main:Q43_ROOT_START": [{ name: "zgw_agent_request", arguments: { agentId: a, kind: "task", text: "Answer." } }],
			"A:request": [{ name: "zgw_agent_result", arguments: { requestId: "$requestId", status: "completed", text: "ROOT DONE" } }],
			"main:reply": [{ park: "m" }],
			"main:Q44_ROOT_AGAIN": [{ name: "zgw_agent_request", arguments: { agentId: a, kind: "task", text: "Answer again." } }],
		});
		await rig.connect();
		await rig.owner("main", "Q43_ROOT_START");
		await rig.parked("m");
		await rig.waitUntil("main's reply run shown as running", () => rig.hub().activity("main").main, 60000);
		const [request] = rig.store.listAgentRequests("main").requests;
		if (!request) throw new TypeError("f2root_request_missing");
		// When: the owner presses stop on main.
		await rig.hub().interrupt("main");
		await rig.waitUntil("main's stopped reply run settled", () => replySettled(rig, request.id) && rig.store.mainTurn("main") === null, 60000);
		// Then: the completed request is untouched, its one reply settled, and nothing was cancelled or re-sent.
		expect(rig.store.getAgentRequest(request.id)?.state).toBe("completed");
		expect(terminalWrites(rig, "main", request.id)).toEqual(["completed"]);
		expect(finalReplies(rig, "main", request.id)).toEqual([]);
		expect(aborts).toEqual([await rig.sessionId("main")]);
		expect((await rig.observations()).filter(o => o.actor === "main" && o.phase === "reply").map(o => o.ordinal)).toEqual([0]);
		// And: main's next reply is claimed and settles (main is not left conversation_busy).
		await rig.unpark("m");
		await rig.owner("main", "Q44_ROOT_AGAIN");
		const second = () => rig.store.listAgentRequests("main").requests.find(r => r.id !== request.id);
		await rig.waitUntil("main consumed the later reply", () => {
			const next = second();
			return next?.state === "completed" && replySettled(rig, next.id) && rig.store.mainTurn("main") === null;
		}, 120000);
		await rig.settle();
		expect(rig.store.eventsAfter("main", 0, -1).filter(e => e.type === "agent.collaboration.blocked")).toEqual([]);
		expect(rig.errors).toEqual([]);
		expect(watch.rejections).toEqual([]);
		evidence("F2-2-root", { requestId: request.id, later: second()?.id, aborts: aborts.length }, rig.h.home);
	} finally { watch.release(); await rig.stop(); }
}, 300000);
