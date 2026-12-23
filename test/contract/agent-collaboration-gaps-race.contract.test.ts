import { expect, test } from "bun:test";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import { Store } from "../../src/store.ts";
import { AgentFileStore } from "../../src/agent/files.ts";
import { mergeAgentDefinition } from "../../src/agent/definition.ts";
import { AgentCollaboration } from "../../src/agent/collaboration.ts";
import { startHarness, within, type Harness } from "./harness.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
type Observation = { actor: number; inputRef: string; ordinal: number; requestId: string | null; direction: string | null; held: string | null };

/** Real engine, Hub, Store and collaboration ingress for agents A and B with a fake model in the given mode. */
async function rig(mode: "q08" | "q11" | "steer", body: (r: {
	h: Harness; hub: Hub; store: Store; ingress: AgentCollaboration; convA: string; convB: string;
	commands: Command[]; events: readonly Record<string, unknown>[]; model: (path: string) => Promise<unknown>;
	until: (label: string, predicate: () => boolean, timeoutMs: number) => Promise<void>;
}) => Promise<void>): Promise<void> {
	let hub: Hub | undefined, files: AgentFileStore | undefined, ingress: AgentCollaboration | undefined, token = "";
	const errors: unknown[] = [], eventWork = new Set<Promise<void>>(), commands: Command[] = [], events: Record<string, unknown>[] = [];
	// A state wait re-checks after every engine event and every committed Store event, never on a timer.
	const watchers = new Set<() => void>();
	const poke = () => queueMicrotask(() => { for (const watcher of [...watchers]) watcher(); });
	const until = (label: string, predicate: () => boolean, timeoutMs: number) => within(new Promise<void>(resolve => {
		const check = () => { if (predicate()) { watchers.delete(check); resolve(); } };
		watchers.add(check);
		check();
	}), label, timeoutMs);
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
		const path = new URL(request.url).pathname, id = path.match(/^\/internal\/agent\/([a-f0-9]{8})$/)?.[1];
		if (path === "/internal/agent-collaboration" && ingress) return ingress.handle(request, true);
		return id && files && request.headers.get("authorization") === `Bearer ${token}` ?
			Response.json(mergeAgentDefinition(files.read(id), files.readDefaults())) : new Response(null, { status: 404 });
	} });
	const h = await startHarness({
		modelFixture: join(import.meta.dir, "../fixtures/agent-collaboration-gaps-race-model.ts"), workUrl: server.url.origin,
		compactionSettings: { enabled: false, speculativeEnabled: false, idleCompactionEnabled: false },
		onEvent(event) {
			events.push(event as unknown as Record<string, unknown>);
			poke();
			if (!hub) return;
			const work = hub.onEvent(event);
			eventWork.add(work);
			void work.catch(error => { errors.push(error); }).finally(() => eventWork.delete(work));
		},
		async cleanupRoot(root) {
			removeOwnedTemp(root);
		},
	}).catch(error => { server.stop(true); throw error; });
	const store = new Store(join(h.home, "gaps-race-db"));
	const append = store.appendEvent.bind(store);
	store.appendEvent = ((...args: Parameters<Store["appendEvent"]>) => { const event = append(...args); poke(); return event; }) as Store["appendEvent"];
	const model = async (path: string) => (await fetch(`${h.fakeModelUrl}${path}`)).json();
	try {
		files = new AgentFileStore({ ZIGMINI_HOME: h.home }); token = h.token;
		hub = new Hub(store, new DialogGate(60000), { name: "fake", transcribe: async () => "" }, {
			cwd: h.workDir, sessionDir: h.sessionDir, permissionPreset: "full-access", sttLanguage: "en", agents: files,
		}, () => {});
		ingress = new AgentCollaboration({ hub, store, files, owner: () => ({ ownerRef: "owner:gaps-race" }) }, token);
		const definition = (label: string, targets: readonly string[]) =>
			`---\nname: Gap ${label}\ndescription: gaps race fixture\nrules: {gateway: false, install: false}\ncollaboration:\n  targets: ${JSON.stringify(targets)}\n---\nGap`;
		const b = files.create(definition("B", []));
		const a = files.create(definition("A", [b]));
		files.save(b, definition("B", [a]));
		const convA = hub.createConversation("A", a).id, convB = hub.createConversation("B", b).id;
		const configured = await fetch(`${h.fakeModelUrl}/__configure`, { method: "POST", body: JSON.stringify({ actors: [a, b], mode }) });
		expect(configured.ok).toBe(true);
		const omo = h.omo;
		hub.attachOmo(new Proxy(omo, { get(target, prop) {
			if (prop === "command") return async (name: string, params?: unknown) => {
				const entry: Command = { name, params };
				commands.push(entry);
				try { entry.answer = await target.command(name, params as Record<string, unknown>); return entry.answer; }
				catch (error) { entry.failed = String(error); throw error; }
			};
			const value: unknown = Reflect.get(target, prop, target);
			return typeof value === "function" ? value.bind(target) : value;
		} }));
		await hub.onOmoStatus("ready");
		await body({ h, hub, store, ingress, convA, convB, commands, events, model, until });
		await Promise.all([...eventWork]);
		expect(errors).toEqual([]);
	} finally {
		const requests = store.listConversations().flatMap(c => store.listAgentRequests(c.id).requests.filter(r => r.requesterConv === c.id));
		console.log("GAPS_DIAG", mode, JSON.stringify({ observations: await model("/__observations").catch(error => String(error)),
			requests: requests.map(r => ({ id: r.id, from: r.requesterConv, to: r.targetConv, state: r.state, revision: r.revision,
				activations: store.agentActivations(r.id).map(x => ({ direction: x.direction, target: x.targetConv, state: x.state, quiesced: x.quiesced })) })),
			blocked: store.listConversations().flatMap(c => store.eventsAfter(c.id, 0, -1).filter(e => e.type === "agent.collaboration.blocked" || e.type === "error").map(e => ({ conv: c.id, type: e.type, data: e.data }))),
			commands: commands.map(c => c.name), errors: errors.map(String) }));
		for (const name of ["a-after-request", "b-after-result", "b-running"]) await fetch(`${h.fakeModelUrl}/__release?name=${name}`).catch(() => undefined);
		await hub?.onOmoStatus("disconnected");
		await Promise.allSettled([...eventWork]);
		hub = undefined;
		// Stop the engine first: a late native frame must never reach a closed Store and skip the owned cleanup.
		watchers.clear();
		try { await h.stop(); } finally { server.stop(true); store.close(); }
	}
}

type Command = { name: string; params: unknown; answer?: unknown; failed?: string };
/** The engine session a conversation's agent runs in, from the gateway's own open_session answer. */
const sessionOf = (commands: readonly Command[], conv: string) => commands.map(c => c.name === "open_session" && record(c.params) && record(c.params.context) &&
	c.params.context.zgw_conv === conv && record(c.answer) ? c.answer.sessionId : undefined).find(id => id !== undefined);
/**
 * Every command that stopped a run and reached the engine: the old `abort`, or the engine's `interrupt` (todo 18 sends the run Stop
 * `interrupt {background}`; an engine that refuses it gets the old abort). A refused command stopped nothing.
 */
const stops = (commands: readonly Command[]) => commands.filter(c => (c.name === "abort" || c.name === "interrupt") && c.failed === undefined)
	.map(c => ({ name: c.name, session: record(c.params) ? c.params.sessionId : undefined }));
/** The engine ended a turn of this session as aborted (agent_end aborted: true). */
const abortedTurns = (events: readonly Record<string, unknown>[], session: unknown) => events.filter(e => e.type === "agent_end" && e.sessionId === session && e.aborted === true).length;

const observations = async (model: (path: string) => Promise<unknown>): Promise<Observation[]> => {
	const value = await model("/__observations");
	return record(value) && Array.isArray(value.requests) ? value.requests as Observation[] : [];
};
/**
 * The requester consumed exactly one result-less final reply for the request: the stored payload carries the final state
 * and reason, no result id and no files, no reply text was written, and the requester's model saw it once.
 */
async function expectFinalReplyConsumed(store: Store, model: (path: string) => Promise<unknown>, conv: string, requestId: string, state: string, reason: string) {
	expect(store.agentActivations(requestId).filter(x => x.direction === "reply").map(x => [x.targetConv, x.state, x.quiesced])).toEqual([[conv, "consumed", true]]);
	const finals = store.eventsAfter(conv, 0, -1).filter(e => e.type === "agent.collaboration.final_reply" && record(e.data) && e.data.requestId === requestId);
	expect(finals.map(e => e.data)).toEqual([{ requestId, rootId: store.getAgentRequest(requestId)?.rootId, direction: "reply", trust: "delegated",
		state, reason, resultId: null, manifest: [] }]);
	expect(store.eventsAfter(conv, 0, -1).filter(e => e.type === "message.collaboration" && record(e.data) && e.data.direction === "reply" && e.data.requestId === requestId)).toEqual([]);
	expect((await observations(model)).filter(o => o.direction === "reply").map(o => [o.actor, o.requestId, o.ordinal])).toEqual([[0, requestId, 0]]);
}
const consumedReply = (store: Store, conv: string, requestId: string) => store.eventsAfter(conv, 0, -1).some(e => e.type === "main.input.consumed" &&
	record(e.data) && record(e.data.source) && record(e.data.source.input_ref) && e.data.source.input_ref.direction === "reply" && e.data.source.input_ref.request_id === requestId);

test("Q-08 real engine: B's reply before A settles and an independent B->A root each wake their own request without a slot deadlock", async () => {
	await rig("q08", async ({ h, hub, store, convA, convB, model, until }) => {
		// Given: A's owner turn asked B and is held after the request, so A has not settled.
		const childDone = until("B's reply queued for A", () => store.listAgentRequests(convA).requests.some(r => r.requesterConv === convA && r.state === "completed" &&
			store.agentActivations(r.id).some(x => x.direction === "reply" && x.state === "queued")), 120000);
		await hub.sendText(convA, "GAP_Q08_A_START", { channel: "web", adapter: "gaps-race" }, "owner");
		await within(model("/__reached?name=a-after-request"), "A held before settle", 60000);
		await childDone;
		const child = store.listAgentRequests(convA).requests.find(r => r.requesterConv === convA)!;
		// When: B's owner turn asks A an independent root question while A still runs.
		const rootQueued = until("independent root queued for A", () => store.listAgentRequests(convB).requests.some(r => r.requesterConv === convB &&
			r.parentId === null && store.agentActivations(r.id).some(x => x.direction === "request" && x.state === "queued")), 120000);
		await hub.sendText(convB, "GAP_Q08_B_ROOT", { channel: "web", adapter: "gaps-race" }, "owner");
		await rootQueued;
		const root = store.listAgentRequests(convB).requests.find(r => r.requesterConv === convB)!;
		expect(store.agentActivations(child.id).find(x => x.direction === "reply")?.state).toBe("queued");
		expect((await observations(model)).filter(o => o.actor === 0 && o.direction !== null)).toEqual([]);
		const drained = until("both replies consumed", () => consumedReply(store, convA, child.id) && consumedReply(store, convB, root.id) &&
			store.agentActivations(root.id).every(x => x.quiesced), 120000);
		await fetch(`${h.fakeModelUrl}/__release?name=a-after-request`);
		await drained;
		// Then: each reply woke exactly its own requester once, in A's FIFO order, and nothing is left queued.
		for (const id of [child.id, root.id]) {
			expect(store.getAgentRequest(id)?.state).toBe("completed");
			expect(store.agentActivations(id).filter(x => x.direction === "reply")).toHaveLength(1);
		}
		expect(store.agentResult(store.getAgentRequest(root.id)!.resultId!)?.text).toBe("A answer");
		const seen = (await observations(model)).filter(o => o.direction !== null && o.ordinal === 0);
		expect(seen.filter(o => o.actor === 0).map(o => [o.direction, o.requestId])).toEqual([["reply", child.id], ["request", root.id]]);
		expect(seen.filter(o => o.actor === 1).map(o => [o.direction, o.requestId])).toEqual([["request", child.id], ["reply", root.id]]);
		for (const conv of [convA, convB]) expect(store.nextAgentInput(conv)).toBeNull();
		console.log("Q08_RACE_TRACE", JSON.stringify({ child: child.id, root: root.id, observations: await observations(model) }));
	});
}, 300000);

test("Q-11 real engine: an owner cancel racing B's recorded result wins once, aborts B's run and sends A only the result-less final reply", async () => {
	await rig("q11", async ({ h, hub, store, ingress, convA, convB, commands, events, model, until }) => {
		// Given: B submitted its explicit result and its run continues (held), so the result is not committed yet.
		await hub.sendText(convA, "GAP_Q11_START", { channel: "web", adapter: "gaps-race" }, "owner");
		await within(model("/__reached?name=b-after-result"), "B held after its result", 120000);
		const request = store.listAgentRequests(convA).requests.find(r => r.requesterConv === convA)!;
		const activation = store.agentActivations(request.id).find(x => x.direction === "request")!;
		expect(request.state).toBe("result_preparing");
		expect(store.agentResultIntent(activation.id)?.text).toBe("late racing result");
		// When: the owner cancels from the revision the screen saw.
		const cancelled = until("request cancelled and B's turn closed", () => store.getAgentRequest(request.id)?.state === "cancelled" && store.mainTurn(convB) === null, 120000);
		const response = await ingress.handleOwner(new Request(`http://127.0.0.1/api/agent-collaboration/requests/${request.id}/cancel`,
			{ method: "POST", body: JSON.stringify({ expectedRevision: request.revision }) }), true);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ requestId: request.id, state: "cancel_requested", revision: request.revision + 1, children: [] });
		await cancelled;
		await until("A consumed the cancel's final reply", () => consumedReply(store, convA, request.id) && store.mainTurn(convA) === null &&
			store.agentActivations(request.id).some(x => x.direction === "reply" && x.quiesced), 120000);
		// Then: one terminal winner (cancelled), B's run was aborted once, the late result stays an audited intent only,
		// and A hears of the cancel once without the racing result.
		expect(store.getAgentRequest(request.id)).toMatchObject({ state: "cancelled", resultId: null });
		await expectFinalReplyConsumed(store, model, convA, request.id, "cancelled", "owner_cancelled");
		expect((await observations(model)).filter(o => o.actor === 1 && o.direction === "request").map(o => o.ordinal)).toEqual([0, 1]);
		expect(store.agentActivations(request.id)[0]).toMatchObject({ state: "consumed", quiesced: true });
		expect(store.eventsAfter(convA, 0, -1).filter(e => e.type === "agent.collaboration.status" && record(e.data) && e.data.requestId === request.id)
			.map(e => (e.data as { state: string }).state).filter(s => ["completed", "failed", "cancelled", "interrupted"].includes(s))).toEqual(["cancelled"]);
		// B's run was stopped once, by a stop the engine took, and the engine ended B's turn aborted; nothing else was stopped.
		const sessionB = sessionOf(commands, convB);
		expect(sessionB).toBeString();
		expect(stops(commands)).toEqual([{ name: expect.stringMatching(/^(abort|interrupt)$/), session: sessionB }]);
		expect(abortedTurns(events, sessionB)).toBe(1);
		expect(store.nextAgentInput(convA)).toBeNull();
		expect(store.nextAgentInput(convB)).toBeNull();
		console.log("Q11_CANCEL_RACE_TRACE", JSON.stringify({ request: request.id, statuses: store.eventsAfter(convA, 0, -1)
			.filter(e => e.type === "agent.collaboration.status").map(e => e.data), stops: stops(commands).map(s => s.name), abortedTurnsB: abortedTurns(events, sessionB),
			observations: await observations(model) }));
	});
}, 300000);

test("Q-11 real engine: a late cancel after an owner steer is refused and the steered user run completes without an abort", async () => {
	await rig("steer", async ({ h, hub, store, ingress, convA, convB, commands, events, model, until }) => {
		// Given: B runs A's request (held), then the owner steers B.
		await hub.sendText(convA, "GAP_STEER_START", { channel: "web", adapter: "gaps-race" }, "owner");
		await within(model("/__reached?name=b-running"), "B running A's request", 120000);
		const request = store.listAgentRequests(convA).requests.find(r => r.requesterConv === convA)!;
		const interrupted = until("owner steer interrupts the collaboration", () => store.getAgentRequest(request.id)?.state === "interrupted", 120000);
		await hub.sendText(convB, "GAP_STEER_NOW", { channel: "web", adapter: "gaps-race" }, "owner");
		await interrupted;
		const seen = store.getAgentRequest(request.id)!;
		// When: A's owner cancel arrives late.
		const response = await ingress.handleOwner(new Request(`http://127.0.0.1/api/agent-collaboration/requests/${request.id}/cancel`,
			{ method: "POST", body: JSON.stringify({ expectedRevision: seen.revision }) }), true);
		expect(response.status).toBe(409);
		expect(await response.json()).toEqual({ error: "request_revision_conflict" });
		const steered = until("steered user run finished", () => {
			const input = store.eventsAfter(convB, 0, -1).find(e => e.type === "main.input" && record(e.data) && e.data.origin === "user");
			return input !== undefined && store.mainInputConsumed(input) && store.mainTurn(convB) === null;
		}, 120000);
		await fetch(`${h.fakeModelUrl}/__release?name=b-running`);
		await steered;
		await until("A consumed the steer's final reply", () => consumedReply(store, convA, request.id) && store.mainTurn(convA) === null &&
			store.agentActivations(request.id).some(x => x.direction === "reply" && x.quiesced), 120000);
		// Then: the user run reached the model and finished; nothing was aborted; the request stays interrupted.
		expect((await observations(model)).filter(o => o.inputRef === "GAP_STEER_NOW")).toHaveLength(1);
		expect(stops(commands)).toEqual([]);
		expect(abortedTurns(events, sessionOf(commands, convB))).toBe(0);
		expect(store.getAgentRequest(request.id)).toMatchObject({ state: "interrupted", revision: seen.revision, resultId: null });
		// And: A hears of the interruption once, and B's request never re-ran.
		await expectFinalReplyConsumed(store, model, convA, request.id, "interrupted", "owner_input");
		expect((await observations(model)).filter(o => o.actor === 1 && o.direction === "request").map(o => o.ordinal)).toEqual([0]);
		for (const conv of [convA, convB]) expect(store.nextAgentInput(conv)).toBeNull();
		console.log("Q11_STEER_TRACE", JSON.stringify({ request: request.id, stops: stops(commands).map(s => s.name), observations: await observations(model) }));
	});
}, 300000);
