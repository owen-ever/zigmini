import { expect, setSystemTime } from "bun:test";
import { join } from "node:path";
import type * as StoreModule from "../../src/store.ts";
import type * as HubModule from "../../src/hub.ts";
import type * as ApprovalsModule from "../../src/approvals.ts";
import type * as FilesModule from "../../src/agent/files.ts";
import type * as CollaborationModule from "../../src/agent/collaboration.ts";
import type * as WebModule from "../../web/collaboration.js";
import type { CollaborationBinding } from "../../src/agent/collaboration-types.ts";
import { world, request, consume, settle, finish } from "../fixtures/agent-collaboration-store.ts";

// Race and long-wait gaps of agent-collaboration-292 (Q-08, Q-11, Q-19) over the real SQLite Store, the owner HTTP
// route and the web view helpers. The modules are parameters so test/mutation/agent-collaboration-gaps-race.test.ts can
// run the watcher cases against a mutated copy of src/ and web/.

export interface Modules {
	readonly storage: typeof StoreModule;
	readonly hub: typeof HubModule;
	readonly approvals: typeof ApprovalsModule;
	readonly files: typeof FilesModule;
	readonly collaboration: typeof CollaborationModule;
	readonly web: typeof WebModule;
}
type World = ReturnType<typeof world>;

const TERMINAL = ["completed", "failed", "interrupted", "cancelled", "version_conflict"];

async function trash(path: string): Promise<void> {
	const child = Bun.spawn(["/usr/bin/trash", path], { stdout: "ignore", stderr: "pipe" });
	const [exit, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
	expect(exit, stderr).toBe(0);
}

async function using(m: Modules, body: (w: World) => void | Promise<void>): Promise<void> {
	const w = world(m.storage);
	try { await body(w); } finally { w.close(); await trash(w.dir); }
}

/** The Hub, its owner HTTP boundary and an injected owner principal, on the same Store as the world. */
function ownerApi(m: Modules, w: World) {
	const files = new m.files.AgentFileStore({ ZIGMINI_HOME: w.dir });
	const hub = new m.hub.Hub(w.store, new m.approvals.DialogGate(60000), { name: "fake", transcribe: async () => "" },
		{ cwd: w.dir, sessionDir: join(w.dir, "sessions"), permissionPreset: "full-access", sttLanguage: "en", agents: files }, () => {});
	const api = new m.collaboration.AgentCollaboration({ hub, store: w.store, files, owner: () => ({ ownerRef: "owner:fixture" }) }, "token");
	return {
		async list(conv: string): Promise<unknown> {
			const response = await api.handleOwner(new Request(`http://127.0.0.1/api/agent-collaboration/requests?conv=${conv}`), true);
			expect(response.status).toBe(200);
			return response.json();
		},
		async cancel(requestId: string, expectedRevision: number): Promise<{ status: number; body: unknown }> {
			const response = await api.handleOwner(new Request(`http://127.0.0.1/api/agent-collaboration/requests/${requestId}/cancel`,
				{ method: "POST", body: JSON.stringify({ expectedRevision }) }), true);
			return { status: response.status, body: await response.json() };
		},
	};
}

/** The Hub's exact admission order for one queued input: bind the activation, claim it, then record native consumption. */
function claimConsume(w: World, activationId: string): CollaborationBinding {
	const activation = w.store.getAgentActivation(activationId), saved = activation ? w.store.agentBinding(activation.targetConv) : null;
	const owner = activation ? w.store.getAgentRequest(activation.requestId) : null;
	if (!activation || !saved || !owner) throw new TypeError("fixture_activation_missing");
	const binding = { ...saved, activationId: activation.id, inputId: activation.inputId };
	w.store.recordAgentBinding(binding);
	const claimed = w.store.claimAgentActivation({ activationId: activation.id, expectedRevision: activation.revision, requestRevision: owner.revision }, binding, w.gate);
	w.store.recordAgentActivationEvidence({ activationId: activation.id, expectedRevision: claimed.revision, state: "consumed", consumedEntry: `entry:${activation.id}` }, binding);
	return binding;
}

/** A claim attempt while the conversation still runs another execution: refused, and the input stays queued, not lost. */
function expectSlotHeld(w: World, activationId: string, running: CollaborationBinding): void {
	const activation = w.store.getAgentActivation(activationId), owner = activation ? w.store.getAgentRequest(activation.requestId) : null;
	if (!activation || !owner) throw new TypeError("fixture_activation_missing");
	const probe = { ...running, activationId: activation.id, inputId: activation.inputId };
	w.store.recordAgentBinding(probe);
	expect(() => w.store.claimAgentActivation({ activationId: activation.id, expectedRevision: activation.revision, requestRevision: owner.revision }, probe, w.gate))
		.toThrow("conversation_busy");
	w.store.recordAgentBinding(running);
	expect(w.store.getAgentActivation(activationId)?.state).toBe("queued");
}

function commit(w: World, binding: CollaborationBinding, requestId: string, text: string, outcome: "completed" | "failed" = "completed") {
	const current = w.store.getAgentRequest(requestId);
	if (!current) throw new TypeError("fixture_request_missing");
	return w.store.commitAgentResult({ requestId, expectedRevision: current.revision, toolCallId: `result:${requestId}`, outcome, text, artifacts: [] }, binding, w.gate);
}

const replies = (w: World, requestId: string) => w.store.agentActivations(requestId).filter(a => a.direction === "reply");
const replyTexts = (w: World, conv: string) => w.store.eventsAfter(conv, 0).flatMap(event => {
	const data = event.data as { direction?: string; outgoing?: boolean; requestId?: string; text?: string };
	return event.type === "message.collaboration" && data.direction === "reply" && data.outgoing !== true ? [{ requestId: data.requestId, text: data.text }] : [];
});
/**
 * A request that became final without a result reaches its requester exactly once: one queued reply carrying the final
 * state and reason, no result id, no output files and no reply text.
 */
function finalReply(w: World, requestId: string, conv: string, state: string, reason: string) {
	const rows = replies(w, requestId);
	expect(rows).toHaveLength(1);
	const reply = rows[0]!;
	expect(reply).toMatchObject({ targetConv: conv, state: "queued" });
	const intent = w.store.getEvent(reply.inputSeq)?.data as { messageSeq?: number } | undefined;
	if (typeof intent?.messageSeq !== "number") throw new TypeError("fixture_intent_missing");
	const message = w.store.getEvent(intent.messageSeq)!;
	expect(message.type).toBe("agent.collaboration.final_reply");
	expect(message.data).toEqual({ requestId, rootId: w.store.getAgentRequest(requestId)?.rootId, direction: "reply", trust: "delegated", state, reason, resultId: null, manifest: [] });
	expect(replyTexts(w, conv).filter(x => x.requestId === requestId)).toEqual([]);
	return reply;
}
const terminalWrites = (w: World, requestId: string) => w.store.eventsAfter("main", 0).filter(event => {
	const data = event.data as { requestId?: string; state?: string };
	return event.type === "agent.collaboration.status" && data.requestId === requestId && TERMINAL.includes(data.state ?? "");
}).map(event => (event.data as { state: string }).state);

/** Q-08: A asks B (child C of main's R1); B's reply and an independent B->A root R2 both reach A around A's settle. */
function q08(replyFirst: boolean) {
	return async (m: Modules) => using(m, (w) => {
		// Given: main asked A (R1); A, while running R1, asked B for child C.
		const r1 = w.store.acceptAgentRequest(request("q08:r1", "A"), w.main, w.gate).requestId;
		const a = consume(w, r1);
		const c = w.store.acceptAgentRequest(request("q08:c", "B"), a, w.gate).requestId;
		expect(w.store.getAgentRequest(r1)?.state).toBe("waiting_peer");
		let r2 = "";
		const independent = () => {
			// An independent root question from B's own owner turn (no activation), not a child of anything.
			const saved = w.store.agentBinding("B");
			if (!saved) throw new TypeError("fixture_binding_missing");
			const owner = { ...saved, activationId: null, inputId: "owner:B:independent" };
			w.store.recordAgentBinding(owner);
			r2 = w.store.acceptAgentRequest({ ...request("q08:r2", "A"), text: "Independent question" }, owner, w.gate).requestId;
			expect(w.store.getAgentRequest(r2)).toMatchObject({ parentId: null, rootId: r2, requesterConv: "B", targetConv: "A" });
		};
		if (!replyFirst) independent();
		// When: B answers C before A's R1 execution settles.
		const b = consume(w, c);
		finish(w, b);
		if (replyFirst) independent();
		const [childReply] = replies(w, c);
		const [rootInput] = w.store.agentActivations(r2).filter(x => x.direction === "request");
		if (!childReply || !rootInput) throw new TypeError("fixture_inputs_missing");
		expect(childReply).toMatchObject({ targetConv: "A", state: "queued" });
		// Then: neither input can take A's slot while R1 still runs, and both stay durably queued.
		expectSlotHeld(w, childReply.id, a);
		expectSlotHeld(w, rootInput.id, a);
		settle(w, a);
		expect(w.store.finalizeAgentActivation(a.activationId!, () => w.gate)).toEqual({ result: null, missing: false });
		expect(w.store.getAgentRequest(r1)?.state).toBe("waiting_peer");
		// After the settle, A's FIFO yields both inputs in arrival order; each executes its own request.
		const order = replyFirst ? [childReply.id, rootInput.id] : [rootInput.id, childReply.id];
		expect(w.store.nextAgentInput("A")?.activation.id).toBe(order[0]);
		for (const [index, id] of order.entries()) {
			const binding = claimConsume(w, id);
			if (index === 0) expectSlotHeld(w, order[1]!, binding);
			settle(w, binding);
			if (id === childReply.id) {
				expect(w.store.getAgentRequest(r1)?.state).toBe("running");
				commit(w, binding, r1, "R1 answer for main");
			} else commit(w, binding, r2, "R2 answer for B");
			expect(w.store.nextAgentInput("A")?.activation.id ?? null).toBe(order[index + 1] ?? null);
		}
		const [mainReply] = replies(w, r1), [bReply] = replies(w, r2);
		expect(mainReply?.targetConv).toBe("main");
		expect(bReply?.targetConv).toBe("B");
		for (const id of [mainReply!.id, bReply!.id]) settle(w, claimConsume(w, id));
		// Each reply reached exactly its own requester and request, once; nothing is left queued or holding a slot.
		for (const id of [r1, c, r2]) {
			expect(w.store.getAgentRequest(id)?.state).toBe("completed");
			expect(replies(w, id)).toHaveLength(1);
			expect(replies(w, id)[0]).toMatchObject({ state: "consumed", quiesced: true });
		}
		expect(replyTexts(w, "main")).toEqual([{ requestId: r1, text: "R1 answer for main" }]);
		expect(replyTexts(w, "A")).toEqual([{ requestId: c, text: "DONE" }]);
		expect(replyTexts(w, "B")).toEqual([{ requestId: r2, text: "R2 answer for B" }]);
		for (const conv of ["main", "A", "B"]) {
			expect(w.store.nextAgentInput(conv)).toBeNull();
			expect(w.store.agentCollaborationBusy(conv)).toBe(false);
		}
	});
}

/** Q-11 queued: the cancel and the claim both start from the same revisions; exactly one CAS commits. */
function q11Queued(cancelFirst: boolean) {
	return async (m: Modules) => using(m, (w) => {
		const r = w.store.acceptAgentRequest(request("q11:queued", "A"), w.main, w.gate).requestId;
		const seen = w.store.getAgentRequest(r)!, input = w.store.agentActivations(r)[0]!;
		const saved = w.store.agentBinding("A")!, binding = { ...saved, activationId: input.id, inputId: input.inputId };
		const cancel = () => w.store.cancelAgentRequest({ requestId: r, expectedRevision: seen.revision, reason: "owner" }, w.main);
		const claim = () => {
			w.store.recordAgentBinding(binding);
			return w.store.claimAgentActivation({ activationId: input.id, expectedRevision: input.revision, requestRevision: seen.revision }, binding, w.gate);
		};
		if (cancelFirst) {
			expect(cancel().state).toBe("cancelled");
			expect(claim).toThrow("activation_revision_conflict");
			expect(w.store.getAgentRequest(r)?.state).toBe("cancelled");
			expect(w.store.getAgentActivation(input.id)?.state).toBe("rejected");
			expect(terminalWrites(w, r)).toEqual(["cancelled"]);
		} else {
			expect(claim().state).toBe("attempted");
			expect(cancel).toThrow("request_revision_conflict");
			expect(w.store.getAgentRequest(r)?.state).toBe("running");
			expect(terminalWrites(w, r)).toEqual([]);
		}
		expect(w.store.nextAgentInput("A")).toBeNull();
	});
}

/** Q-11 active: the cancel and the result commit race on one result_preparing revision; one terminal winner. */
function q11Active(cancelFirst: boolean) {
	return async (m: Modules) => using(m, (w) => {
		const r = w.store.acceptAgentRequest(request("q11:active", "A"), w.main, w.gate).requestId;
		const a = consume(w, r);
		const running = w.store.getAgentRequest(r)!;
		w.store.prepareAgentResult({ requestId: r, expectedRevision: running.revision, files: [] }, a);
		const seen = w.store.getAgentRequest(r)!;
		w.store.recordAgentResultIntent({ requestId: r, expectedRevision: seen.revision, toolCallId: "result:race", outcome: "completed", text: "racing result", artifacts: [] }, a);
		const cancel = () => w.store.cancelAgentRequest({ requestId: r, expectedRevision: seen.revision, reason: "owner" }, w.main);
		if (cancelFirst) {
			expect(cancel().state).toBe("cancel_requested");
			settle(w, a);
			expect(w.store.finalizeAgentActivation(a.activationId!, () => w.gate)).toEqual({ result: null, missing: false });
			expect(() => w.store.commitAgentResult({ requestId: r, expectedRevision: w.store.getAgentRequest(r)!.revision, toolCallId: "result:race",
				outcome: "completed", text: "racing result", artifacts: [] }, a, w.gate)).toThrow("result_conflict");
			expect(w.store.getAgentRequest(r)).toMatchObject({ state: "cancelled", resultId: null });
			// The cancel's one result-less final reply, never the racing result.
			finalReply(w, r, "main", "cancelled", "owner");
			expect(terminalWrites(w, r)).toEqual(["cancelled"]);
		} else {
			settle(w, a);
			expect(w.store.finalizeAgentActivation(a.activationId!, () => w.gate).result?.text).toBe("racing result");
			expect(cancel).toThrow("request_revision_conflict");
			const done = w.store.getAgentRequest(r)!;
			expect(() => w.store.cancelAgentRequest({ requestId: r, expectedRevision: done.revision, reason: "owner" }, w.main)).toThrow("request_revision_conflict");
			expect(done.state).toBe("completed");
			expect(replies(w, r)).toHaveLength(1);
			expect(terminalWrites(w, r)).toEqual(["completed"]);
		}
		expect(w.store.cancelRequestedExecutions()).toEqual([]);
	});
}

export const GUARDS: readonly { readonly name: string; readonly run: (m: Modules) => Promise<void> }[] = [
	{ name: "Q-08 race reply-first: B's reply before A settles and an independent B->A root each reach their own request", run: q08(true) },
	{ name: "Q-08 race root-first: an independent B->A root before B's reply and A's settle runs without a slot deadlock", run: q08(false) },
	{ name: "Q-11 queued cancel wins over a claim from the same revisions", run: q11Queued(true) },
	{ name: "Q-11 queued claim wins over a cancel from the same revisions", run: q11Queued(false) },
	{ name: "Q-11 active cancel wins over the result commit of the same revision", run: q11Active(true) },
	{ name: "Q-11 active result commit wins over the cancel of the same revision", run: q11Active(false) },
	{
		name: "Q-11 late cancel after an owner steer cannot abort the following user run",
		run: async (m) => using(m, (w) => {
			// Given: A executes main's request R.
			const r = w.store.acceptAgentRequest(request("q11:steer", "A"), w.main, w.gate).requestId;
			const a = consume(w, r);
			// When: the owner steers A (a newer owner input binds A), then main's cancel arrives late.
			const steer = { ...a, activationId: null, inputId: "owner:A:steer", ownerInputRevision: a.ownerInputRevision + 1 };
			w.store.recordAgentBinding(steer);
			expect(w.store.getAgentRequest(r)?.state).toBe("interrupted");
			const seen = w.store.getAgentRequest(r)!;
			expect(() => w.store.cancelAgentRequest({ requestId: r, expectedRevision: seen.revision, reason: "late" }, w.main)).toThrow("request_revision_conflict");
			// Then: no execution is listed for the cooperative abort, and the owner's binding stays the current one.
			expect(w.store.cancelRequestedExecutions()).toEqual([]);
			expect(w.store.agentBinding("A")).toEqual(steer);
			settle(w, a);
			expect(w.store.finalizeAgentActivation(a.activationId!, () => w.gate)).toEqual({ result: null, missing: false });
			expect(w.store.getAgentRequest(r)).toMatchObject({ state: "interrupted", revision: seen.revision, resultId: null });
			// The steer's one result-less final reply to main; the refused late cancel added none.
			finalReply(w, r, "main", "interrupted", "owner_input");
			expect(w.store.agentBinding("A")).toEqual(steer);
		}),
	},
	{
		name: "Q-11 cancel receipt reports the state of every child request in the tree",
		run: async (m) => using(m, (w) => {
			// Given: main's R runs in A, and A's child C runs in B.
			const r = w.store.acceptAgentRequest(request("q11:tree", "A"), w.main, w.gate).requestId;
			const a = consume(w, r);
			const c = w.store.acceptAgentRequest(request("q11:tree:c", "B"), a, w.gate).requestId;
			const b = consume(w, c);
			// When: main cancels R.
			const receipt = w.store.cancelAgentRequest({ requestId: r, expectedRevision: w.store.getAgentRequest(r)!.revision, reason: "owner" }, w.main);
			// Then: the receipt names R's own state and C's state; both wait for quiescence.
			const child = w.store.getAgentRequest(c)!;
			expect(receipt).toEqual({ requestId: r, state: "cancel_requested", revision: w.store.getAgentRequest(r)!.revision,
				children: [{ requestId: c, state: "cancel_requested", revision: child.revision }] });
			settle(w, b);
			w.store.finalizeAgentActivation(b.activationId!, () => w.gate);
			expect(w.store.getAgentRequest(c)?.state).toBe("cancelled");
			expect(w.store.getAgentRequest(r)?.state).toBe("cancel_requested");
			settle(w, a);
			w.store.finalizeAgentActivation(a.activationId!, () => w.gate);
			expect(w.store.getAgentRequest(r)?.state).toBe("cancelled");
		}),
	},
	{
		name: "Q-11 cancel never rewrites an interrupted child and does not wait for it",
		run: async (m) => using(m, (w) => {
			// Given: main's R runs in A; A's child C was interrupted by an owner steer in B.
			const r = w.store.acceptAgentRequest(request("q11:final", "A"), w.main, w.gate).requestId;
			const a = consume(w, r);
			const c = w.store.acceptAgentRequest(request("q11:final:c", "B"), a, w.gate).requestId;
			const b = consume(w, c);
			w.store.recordAgentBinding({ ...b, activationId: null, inputId: "owner:B:steer", ownerInputRevision: b.ownerInputRevision + 1 });
			const interrupted = w.store.getAgentRequest(c)!;
			expect(interrupted.state).toBe("interrupted");
			// When: main cancels R.
			const receipt = w.store.cancelAgentRequest({ requestId: r, expectedRevision: w.store.getAgentRequest(r)!.revision, reason: "owner" }, w.main);
			// Then: C keeps its final state and revision; R waits only for its own execution.
			expect(receipt.children).toEqual([{ requestId: c, state: "interrupted", revision: interrupted.revision }]);
			expect(receipt.state).toBe("cancel_requested");
			settle(w, a);
			w.store.finalizeAgentActivation(a.activationId!, () => w.gate);
			expect(w.store.getAgentRequest(r)?.state).toBe("cancelled");
			expect(w.store.getAgentRequest(c)).toMatchObject({ state: "interrupted", revision: interrupted.revision });
		}),
	},
	{
		name: "Q-19 an interrupted request stays interrupted when its uncertain delivery is marked after a reconnect",
		run: async (m) => using(m, (w) => {
			// Given: A's input for R crossed the boundary (attempted), then the owner steered A.
			const r = w.store.acceptAgentRequest(request("q19:steered", "A"), w.main, w.gate).requestId;
			const queued = w.store.agentActivations(r)[0]!, saved = w.store.agentBinding("A")!;
			const binding = { ...saved, activationId: queued.id, inputId: queued.inputId };
			w.store.recordAgentBinding(binding);
			w.store.claimAgentActivation({ activationId: queued.id, expectedRevision: queued.revision, requestRevision: w.store.getAgentRequest(r)!.revision }, binding, w.gate);
			w.store.recordAgentBinding({ ...binding, activationId: null, inputId: "owner:A:steer", ownerInputRevision: binding.ownerInputRevision + 1 });
			const interrupted = w.store.getAgentRequest(r)!;
			expect(interrupted.state).toBe("interrupted");
			// When: the reconnect marks the crossed input as uncertain.
			expect(w.store.markUncertainAgentDeliveries()).toBe(1);
			// Then: the activation is unknown, but the final request state and revision do not change.
			expect(w.store.getAgentActivation(queued.id)?.state).toBe("unknown");
			expect(w.store.getAgentRequest(r)).toMatchObject({ state: "interrupted", revision: interrupted.revision });
		}),
	},
	{
		name: "Q-11 owner cancel over HTTP reports a queued child as cancelled and the active parent as cancel_requested",
		run: async (m) => using(m, async (w) => {
			const api = ownerApi(m, w);
			const r = w.store.acceptAgentRequest(request("q11:http", "A"), w.main, w.gate).requestId;
			const a = consume(w, r);
			const c = w.store.acceptAgentRequest(request("q11:http:c", "B"), a, w.gate).requestId;
			const answer = await api.cancel(r, w.store.getAgentRequest(r)!.revision);
			expect(answer.status).toBe(200);
			expect(answer.body).toEqual({ requestId: r, state: "cancel_requested", revision: w.store.getAgentRequest(r)!.revision,
				children: [{ requestId: c, state: "cancelled", revision: w.store.getAgentRequest(c)!.revision }] });
			expect(w.store.agentActivations(c)[0]?.state).toBe("rejected");
			const outcome = m.web.cancelOutcome(answer.status, answer.body);
			expect(outcome).toMatchObject({ ok: true, state: "cancel_requested" });
			expect(outcome.state).not.toBe("cancelled");
		}),
	},
	{
		name: "Q-19 missing, failed, unknown and cancel_requested requests stay truthful in the owner list and web view after a long clock advance",
		run: async (m) => using(m, async (w) => {
			const api = ownerApi(m, w);
			try {
				// Given: four of main's requests ending without a completed result.
				const missing = w.store.acceptAgentRequest(request("q19:missing", "A"), w.main, w.gate).requestId;
				const a = consume(w, missing);
				settle(w, a);
				expect(w.store.finalizeAgentActivation(a.activationId!, () => w.gate)).toEqual({ result: null, missing: true });
				const failed = w.store.acceptAgentRequest(request("q19:failed", "B"), w.main, w.gate).requestId;
				const b = consume(w, failed);
				settle(w, b);
				commit(w, b, failed, "Could not do it", "failed");
				settle(w, claimConsume(w, replies(w, failed)[0]!.id));
				w.store.recordAgentBinding(w.main);
				const unknown = w.store.acceptAgentRequest(request("q19:unknown", "C"), w.main, w.gate).requestId;
				const queued = w.store.agentActivations(unknown)[0]!, savedC = w.store.agentBinding("C")!;
				const bindingC = { ...savedC, activationId: queued.id, inputId: queued.inputId };
				w.store.recordAgentBinding(bindingC);
				w.store.claimAgentActivation({ activationId: queued.id, expectedRevision: queued.revision, requestRevision: w.store.getAgentRequest(unknown)!.revision }, bindingC, w.gate);
				expect(w.store.markUncertainAgentDeliveries()).toBe(1);
				const cancelling = w.store.acceptAgentRequest(request("q19:cancel", "D"), w.main, w.gate).requestId;
				const d = consume(w, cancelling);
				expect(w.store.cancelAgentRequest({ requestId: cancelling, expectedRevision: w.store.getAgentRequest(cancelling)!.revision, reason: "owner" }, w.main).state).toBe("cancel_requested");
				const expected = new Map([[missing, "interrupted"], [failed, "failed"], [unknown, "unresolved_delivery"], [cancelling, "cancel_requested"]]);
				const ids = [missing, failed, unknown, cancelling];
				const snapshot = () => ({
					rows: w.store.listAgentRequests("main").requests.map(row => ({ id: row.id, state: row.state, revision: row.revision, resultId: row.resultId })),
					activations: ids.flatMap(id => w.store.agentActivations(id)).map(x => ({ id: x.id, state: x.state, revision: x.revision, quiesced: x.quiesced })),
					requests: w.db.query<{ n: number }, []>("SELECT count(*) n FROM agent_requests").get()?.n,
					inputs: ["A", "B", "C", "D", "main"].map(conv => w.store.eventsAfter(conv, 0).filter(e => e.type === "agent.collaboration.input").length),
				});
				// The missing result reaches main once as a result-less final reply; the unresolved and cancelling requests owe none yet.
				const missingReply = finalReply(w, missing, "main", "interrupted", "result_missing");
				for (const id of [unknown, cancelling]) expect(replies(w, id)).toHaveLength(0);
				const before = snapshot(), listed = await api.list("main");
				// Then: the owner list and every web card say what happened, never completed or cancelled.
				const check = (listing: unknown) => {
					const { cards } = m.web.mergeRequestListing(m.web.emptyCards(), listing);
					for (const id of ids) {
						const card = cards.get(id);
						if (!card) throw new TypeError("card_missing");
						const view = m.web.cardView(card, { agents: [], agentId: null, mainName: "main" });
						expect(view.state).toBe(expected.get(id)!);
						expect(view.tone).not.toBe("ok");
						expect([m.web.stateLabel("completed"), m.web.stateLabel("cancelled")]).not.toContain(view.stateLabel);
						expect(view.cancellable).toBe(!m.web.isTerminal(expected.get(id)));
						expect(view.uncertain).toBe(["unresolved_delivery", "cancel_requested"].includes(expected.get(id)!));
					}
				};
				check(listed);
				// When: the injected clock jumps 30 days and every recovery entry point runs again.
				setSystemTime(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000));
				expect(w.store.markUncertainAgentDeliveries()).toBe(0);
				for (const binding of [a, b, d]) expect(w.store.finalizeAgentActivation(binding.activationId!, () => w.gate)).toEqual({ result: null, missing: false });
				expect(w.store.cancelRequestedExecutions()).toEqual([{ conv: "D", activationId: d.activationId! }]);
				for (const conv of ["A", "B", "C", "D"]) expect(w.store.nextAgentInput(conv)).toBeNull();
				// main's only pending input is that same final reply, not a retry or a second reply.
				expect(w.store.nextAgentInput("main")?.activation.id).toBe(missingReply.id);
				// Then: no state, revision, activation or input changed, so nothing was retried or replayed.
				expect(snapshot()).toEqual(before);
				expect(await api.list("main")).toEqual(listed);
				check(await api.list("main"));
				for (const id of ids) expect(String(w.store.getAgentRequest(id)?.state)).toBe(expected.get(id)!);
			} finally { setSystemTime(); }
		}),
	},
];
