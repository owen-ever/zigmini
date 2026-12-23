import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Envelope } from "../../src/protocol.ts";
import type { Guard } from "../fixtures/mutation.ts";
import { consume, finish, request, settle, world } from "../fixtures/agent-collaboration-store.ts";
import { seedDefinition } from "../fixtures/agent-collaboration-web-seed.ts";

// F3 (manual QA) findings of agent-collaboration-292. D1: an open page gets a card's later states and the result body
// without a reload. D3: an inbox card of an agent conversation is headed by the agent's name. D4: a tool card of a
// collaboration the owner started names the owner, not an empty peer. D5: a sent card names its recipient. D6: the
// waiting-for-owner note fits a question, a permission and a review hold. D7: the collaboration tools have display names.
// F1: the web seed writes numeric-looking agent ids as strings. The modules are parameters so
// test/mutation/agent-collaboration-f3.test.ts can run these guards against a mutated copy of src/ and web/.

interface DecisionsModule {
	toolGrantView(decision: unknown, options?: { agentName?: (id: string) => string }): { readonly title: string; readonly rows: readonly { readonly key: string; readonly label: string; readonly value: string }[] };
	toolName(toolKey: unknown): string;
}

export async function load(src: string, root: string = join(src, "..")) {
	return {
		storage: await import(join(src, "store.ts")) as typeof import("../../src/store.ts"),
		hub: await import(join(src, "hub.ts")) as typeof import("../../src/hub.ts"),
		approvals: await import(join(src, "approvals.ts")) as typeof import("../../src/approvals.ts"),
		definition: await import(join(src, "agent/definition.ts")) as typeof import("../../src/agent/definition.ts"),
		web: await import(join(root, "web/collaboration.js")) as typeof import("../../web/collaboration.js"),
		decisions: await import(join(root, "web/decisions.js")) as DecisionsModule,
		i18n: await import(join(root, "web/i18n.js")) as typeof import("../../web/i18n.js"),
		root,
	};
}
type Modules = Awaited<ReturnType<typeof load>>;

const AGENTS = [{ id: "bbbbbbbb", name: "검토자" }, { id: "aaaaaaaa", name: "요약가" }];
const MAIN = { agents: AGENTS, agentId: null, mainName: "지그" };

function inLanguage<T>(m: Modules, lang: string, run: () => T): T {
	const previous = m.i18n.getLanguage();
	m.i18n.setLanguage(lang);
	try { return run(); } finally { m.i18n.setLanguage(previous); }
}

const frame = (f: Envelope) => [f.type, (f.data as { state?: string; direction?: string }).state ?? (f.data as { direction?: string }).direction ?? null, typeof f.seq === "number" ? "stored" : "live"];

/** main asked A over the real Store; the real Hub runs over it with only its dispatch stubbed (no engine) and keeps every frame it broadcasts. */
function liveWorld(m: Modules) {
	const w = world(m.storage);
	const frames: Envelope[] = [];
	const hub = new m.hub.Hub(w.store, new m.approvals.DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" }, f => { frames.push(f); });
	Object.assign(hub, { dispatchCollaboration: async () => {} });
	const { requestId } = w.store.acceptAgentRequest(request("f3:live", "A"), w.main, w.gate);
	return { w, hub, frames, requestId,
		of: (conv: string) => frames.filter(f => f.conv === conv),
		/** The Store queues its flush as a microtask inside the write; awaiting one resolved promise runs it first (FIFO). */
		flushed: () => Promise.resolve(),
		close() { w.close(); } };
}

const toolDecision = (payload: Record<string, unknown>) => ({ id: "d1", revision: 1, ownerConv: "cA", status: "pending", permission: true, method: "confirm",
	payload: { kind: "tool-grant", purpose: "agent_tool_grant", agentId: "abcdef01", toolKey: { originalName: "zgw_agent_result", registeredName: "zgw_agent_result" },
		operation: "invoke_exact", scope: { kind: "exact_args" }, proposalDigest: "d".repeat(64), ...payload } });
const agentName = (id: string) => ({ abcdef01: "조사 에이전트", peer0001: "요약 에이전트" })[id] ?? id;
const COLLABORATION_TOOLS = ["zgw_agent_request", "zgw_agent_result", "zgw_agent_requests", "zgw_agent_cancel", "zgw_agent_files"];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "D1 a request's run and result reach both open pages at once: the requester gets each status and the reply as stored frames, the target its reply and the status live, each once and in store order", run: async m => {
		const t = liveWorld(m);
		try {
			// Given: the admission itself publishes through the Hub's admission path, which this world does not call.
			deepStrictEqual(t.frames, []);
			// When: A's execution is claimed (running) and then settles with a committed result (completed).
			const binding = consume(t.w, t.requestId);
			await t.flushed();
			deepStrictEqual(t.of("main").map(frame), [["agent.collaboration.status", "running", "stored"]]);
			deepStrictEqual(t.of("A").map(frame), [["agent.collaboration.status", "running", "live"]]);
			finish(t.w, binding);
			await t.flushed();
			// Then: main saw the completed status and the reply with its text; A saw the live status and its own outgoing reply.
			deepStrictEqual(t.of("main").map(frame), [["agent.collaboration.status", "running", "stored"], ["agent.collaboration.status", "completed", "stored"], ["message.collaboration", "reply", "stored"]]);
			deepStrictEqual(t.of("A").map(frame), [["agent.collaboration.status", "running", "live"], ["agent.collaboration.status", "completed", "live"], ["message.collaboration", "reply", "stored"]]);
			const reply = t.of("main").at(-1)!.data as { requestId: string; text: string; resultId: string };
			deepStrictEqual([reply.requestId, reply.text, reply.resultId], [t.requestId, "DONE", t.w.store.getAgentRequest(t.requestId)!.resultId]);
			deepStrictEqual(t.of("A").map(f => (f.data as { requestId: string }).requestId), [t.requestId, t.requestId, t.requestId]);
			// And: the stored frames are the stored events (same seq, same data), in seq order - what a reload replays.
			for (const conv of ["main", "A"]) {
				const published = t.of(conv).filter(f => typeof f.seq === "number");
				const stored = t.w.store.eventsAfter(conv, 0, -1).filter(e => (e.type === "agent.collaboration.status" || e.type === "message.collaboration") && (e.data as { direction?: string }).direction !== "request");
				deepStrictEqual(published.map(f => [f.seq, f.type, f.data]), stored.map(e => [e.seq, e.type, e.data]), conv);
				ok(published.every((f, i) => i === 0 || f.seq! > published[i - 1]!.seq!), conv);
			}
			// And: the live frames are not stored, and a later flush or an explicit publication adds nothing.
			strictEqual(t.w.store.eventsAfter("A", 0, -1).filter(e => e.type === "agent.collaboration.status").length, 0);
			const count = t.frames.length;
			t.hub.publishCollaborationEvents();
			await t.flushed();
			strictEqual(t.frames.length, count);
		} finally { t.close(); }
	} },
	{ name: "D1 an owner cancel is published once by the reply wake, before the engine is ready and before the microtask, with nothing left for the flush", run: async m => {
		const t = liveWorld(m);
		try {
			const before = t.w.store.getAgentRequest(t.requestId)!;
			t.w.store.cancelAgentRequestAsOwner({ requestId: t.requestId, expectedRevision: before.revision, reason: "owner_cancelled" });
			// The HTTP cancel route wakes the replies at once; the page must not wait for the engine or the next tick.
			t.hub.wakeCollaborationReplies();
			deepStrictEqual(t.of("main").map(frame), [["agent.collaboration.status", "cancelled", "stored"]]);
			deepStrictEqual(t.of("A").map(frame), [["agent.collaboration.status", "cancelled", "live"]]);
			strictEqual((t.of("main")[0]!.data as { revision: number }).revision, before.revision + 1);
			await t.flushed();
			strictEqual(t.frames.length, 2);
			deepStrictEqual(t.w.store.takeCollaborationEvents(), []);
		} finally { t.close(); }
	} },
	{ name: "D1 a child admission publishes the parent's waiting_peer status in the same call as the child's messages, before any tick", run: async m => {
		const t = liveWorld(m);
		try {
			const bindingA = consume(t.w, t.requestId);
			const cursors = new Map(t.w.store.listConversations().map(c => [c.id, t.w.store.recentEvents(c.id, 1).at(-1)?.seq ?? 0]));
			const child = t.w.store.acceptAgentRequest(request("f3:child", "B"), bindingA, t.w.gate);
			t.hub.collaborationQueued(child.requestId, cursors);
			// Synchronously: the child's two messages with their notices, then the queued statuses (A running, then main -> A waiting_peer).
			deepStrictEqual(t.frames.map(f => [f.conv, ...frame(f)]), [
				["A", "message.collaboration", "request", "stored"], ["A", "notice", "request", "stored"],
				["B", "message.collaboration", "request", "stored"], ["B", "notice", "request", "stored"],
				["main", "agent.collaboration.status", "running", "stored"], ["A", "agent.collaboration.status", "running", "live"],
				["main", "agent.collaboration.status", "waiting_peer", "stored"], ["A", "agent.collaboration.status", "waiting_peer", "live"],
			]);
			deepStrictEqual(t.frames.slice(4).map(f => (f.data as { requestId: string }).requestId), [t.requestId, t.requestId, t.requestId, t.requestId]);
			deepStrictEqual(t.frames.slice(0, 4).map(f => (f.data as { requestId: string }).requestId), [child.requestId, child.requestId, child.requestId, child.requestId]);
			await t.flushed();
			strictEqual(t.frames.length, 8);
		} finally { t.close(); }
	} },
	{ name: "D1 a settle without a result ends the request as interrupted on both open pages in the same call, before its fallback notice", run: async m => {
		const t = liveWorld(m);
		try {
			const binding = consume(t.w, t.requestId);
			settle(t.w, binding);
			t.hub.attachCollaboration({ gate: () => t.w.gate } as never);
			(t.hub as unknown as { omoStatus: string }).omoStatus = "ready";
			(t.hub as unknown as { finalizeCollaboration(activationId: string): void }).finalizeCollaboration(binding.activationId!);
			deepStrictEqual(t.of("main").map(frame), [["agent.collaboration.status", "running", "stored"], ["agent.collaboration.status", "interrupted", "stored"], ["notice", "reply", "stored"]]);
			deepStrictEqual(t.of("A").map(frame), [["agent.collaboration.status", "running", "live"], ["agent.collaboration.status", "interrupted", "live"]]);
			deepStrictEqual((t.of("main")[2]!.data as { kind: string; requestId: string }).kind, "collaboration");
			strictEqual(t.w.store.getAgentRequest(t.requestId)!.state, "interrupted");
			await t.flushed();
			strictEqual(t.frames.length, 5);
		} finally { t.close(); }
	} },
	{ name: "D1 a rolled-back result publishes nothing and a closed Store hands out nothing", run: async m => {
		const t = liveWorld(m);
		try {
			const binding = consume(t.w, t.requestId);
			await t.flushed();
			const count = t.frames.length;
			// When: the result's transaction fails after the status and the replies were written.
			const original = (t.w.store as unknown as { saveAgentOperation: unknown }).saveAgentOperation;
			Object.assign(t.w.store, { saveAgentOperation: () => { throw new Error("f3_rollback"); } });
			throws(() => finish(t.w, binding), /f3_rollback/);
			Object.assign(t.w.store, { saveAgentOperation: original });
			await t.flushed();
			// Then: no frame left, the request still runs, and nothing waits in the outbox.
			strictEqual(t.frames.length, count);
			strictEqual(t.w.store.getAgentRequest(t.requestId)!.state, "running");
			deepStrictEqual(t.w.store.takeCollaborationEvents(), []);
			// And: a write queued right before close() is dropped with the hook, so a late wake or flush touches no closed database.
			t.w.store.cancelAgentRequestAsOwner({ requestId: t.requestId, expectedRevision: t.w.store.getAgentRequest(t.requestId)!.revision, reason: "owner_cancelled" });
			t.w.store.close();
			deepStrictEqual(t.w.store.takeCollaborationEvents(), []);
			strictEqual(t.w.store.onCollaborationEvents, null);
			t.hub.wakeCollaborationReplies();
			await t.flushed();
			strictEqual(t.frames.length, count);
		} finally { t.close(); }
	} },
	{ name: "D1 the web folds a live status without seq and a reply into the drawn card as updates, never as a second card", run: m => inLanguage(m, "ko", () => {
		const w = m.web;
		const incoming = w.applyCollaborationEvent(w.emptyCards(), { type: "message.collaboration", seq: 5, ts: "2026-11-12T01:00:00.000Z", conv: "cA",
			data: { requestId: "req-1", rootId: "req-1", direction: "request", text: "검토해 주세요", files: [], trust: "delegated", actor: { kind: "main", id: null }, outgoing: false } }).cards;
		const listed = w.mergeRequestListing(incoming, { requests: [{ requestId: "req-1", kind: "task", state: "running", revision: 2 }] }).cards;
		// The target's live status (no seq) moves the card; an older or equal revision does not.
		const stopped = w.applyCollaborationEvent(listed, { type: "agent.collaboration.status", conv: "cA", data: { requestId: "req-1", state: "cancelled", revision: 4 } });
		deepStrictEqual([stopped.change, stopped.requestId, stopped.cards.size, stopped.cards.get("req-1")?.state, stopped.cards.get("req-1")?.seq], ["updated", "req-1", 1, "cancelled", 5]);
		strictEqual(w.applyCollaborationEvent(stopped.cards, { type: "agent.collaboration.status", conv: "cA", data: { requestId: "req-1", state: "running", revision: 3 } }).change, null);
		// The requester's reply fills the result of the existing card and its replay changes nothing.
		const sent = w.mergeRequestListing(w.applyCollaborationEvent(w.emptyCards(), { type: "message.collaboration", seq: 8, ts: "2026-11-12T01:00:00.000Z", conv: "main",
			data: { requestId: "req-2", rootId: "req-2", direction: "request", text: "요약해 주세요", files: [], trust: "delegated", actor: { kind: "main", id: null }, outgoing: true } }).cards,
			{ requests: [{ requestId: "req-2", kind: "task", state: "running", revision: 2, targetAgent: "aaaaaaaa" }] }).cards;
		const reply = { type: "message.collaboration", seq: 11, ts: "2026-11-12T01:01:00.000Z", conv: "main", data: { requestId: "req-2", rootId: "req-2", resultId: "res-1", direction: "reply", trust: "delegated", text: "DONE", manifest: [] } };
		const done = w.applyCollaborationEvent(w.applyCollaborationEvent(sent, { type: "agent.collaboration.status", seq: 10, conv: "main", data: { requestId: "req-2", state: "completed", revision: 3 } }).cards, reply);
		deepStrictEqual([done.change, done.cards.size, done.cards.get("req-2")?.state, done.cards.get("req-2")?.result?.text, done.cards.get("req-2")?.seq], ["updated", 1, "completed", "DONE", 8]);
		strictEqual(w.applyCollaborationEvent(done.cards, reply).change, null);
		const view = w.cardView(done.cards.get("req-2")!, MAIN);
		deepStrictEqual([view.stateLabel, view.result?.text, view.to, view.cancellable], ["완료", "DONE", "요약가", false]);
	}) },
	{ name: "D3 the inbox card header of an agent conversation is the conversation's title, as the review card's is", run: m => {
		const source = readFileSync(join(m.root, "web/app.js"), "utf8");
		const start = source.indexOf("\nfunction renderInboxItem(");
		ok(start > 0, "renderInboxItem missing");
		const body = source.slice(start, source.indexOf("\nfunction ", start + 1));
		ok(body.includes('decision.ownerConv === "main" ? t("inbox.mainConversation") : conversationTitle(decision.ownerConv)'), "header without conversationTitle");
		ok(!/t\("inbox\.mainConversation"\) : decision\.ownerConv\b/.test(body), "raw conversation id in the header");
		ok(/^function conversationTitle\(convId\) \{\n\treturn state\.conversations\.find\(\(row\) => row\.id === convId\)\?\.title \?\? convId;/m.test(source), "conversationTitle changed");
	} },
	{ name: "D4 a tool card of a collaboration the owner started names the owner's request; a peer's card still names the peer, by name or id", run: m => {
		inLanguage(m, "ko", () => {
			const source = (payload: Record<string, unknown>) => m.decisions.toolGrantView(toolDecision(payload), { agentName }).rows.find(row => row.key === "source")?.value;
			strictEqual(source({ originKind: "agent_collaboration" }), "내가 보낸 협업 요청의 의뢰");
			strictEqual(source({ originKind: "agent_collaboration", originAgentId: "" }), "내가 보낸 협업 요청의 의뢰");
			strictEqual(source({ originKind: "agent_collaboration", originAgentId: "peer0001" }), "협업 에이전트 요약 에이전트의 의뢰");
			strictEqual(source({ originKind: "agent_collaboration", originAgentId: "unknown1" }), "협업 에이전트 unknown1의 의뢰");
			strictEqual(m.decisions.toolGrantView(toolDecision({ originKind: "agent_collaboration", originAgentId: "peer0001" }), { agentName: () => "" }).rows.find(row => row.key === "source")?.value, "협업 에이전트 peer0001의 의뢰");
			strictEqual(source({ originKind: "user" }), "직접 요청");
			strictEqual(source({ originKind: "user", originAgentId: "peer0001" }), "직접 요청");
		});
		inLanguage(m, "en", () => {
			strictEqual(m.decisions.toolGrantView(toolDecision({ originKind: "agent_collaboration" }), { agentName }).rows.find(row => row.key === "source")?.value, "Request from a collaboration you started");
			strictEqual(m.decisions.toolGrantView(toolDecision({ originKind: "agent_collaboration", originAgentId: "peer0001" }), { agentName }).rows.find(row => row.key === "source")?.value, "Request from collaborating agent 요약 에이전트");
		});
	} },
	{ name: "D5 a sent card names its recipient from the owner listing, a deleted recipient as deleted, and an unlisted one as another agent; the receiver side is unchanged", run: m => inLanguage(m, "ko", () => {
		const w = m.web;
		const sent = w.applyCollaborationEvent(w.emptyCards(), { type: "message.collaboration", seq: 3, ts: "2026-11-12T01:00:00.000Z", conv: "main",
			data: { requestId: "req-1", rootId: "req-1", direction: "request", text: "검토해 주세요", files: [], trust: "delegated", actor: { kind: "main", id: null }, outgoing: true } }).cards;
		strictEqual(sent.get("req-1")!.targetAgent, null);
		deepStrictEqual([w.cardView(sent.get("req-1")!, MAIN).from, w.cardView(sent.get("req-1")!, MAIN).to], ["지그", "다른 에이전트"]);
		const listed = w.mergeRequestListing(sent, { requests: [{ requestId: "req-1", kind: "task", state: "running", revision: 2, targetAgent: "bbbbbbbb" }] });
		deepStrictEqual(listed.changed, ["req-1"]);
		strictEqual(listed.cards.get("req-1")!.targetAgent, "bbbbbbbb");
		deepStrictEqual([w.cardView(listed.cards.get("req-1")!, MAIN).from, w.cardView(listed.cards.get("req-1")!, MAIN).to], ["지그", "검토자"]);
		// The listing names the recipient once; a later listing without it keeps the name, and a non-string never replaces it.
		deepStrictEqual(w.mergeRequestListing(listed.cards, { requests: [{ requestId: "req-1", kind: "task", state: "running", revision: 2 }] }).changed, []);
		strictEqual(w.mergeRequestListing(listed.cards, { requests: [{ requestId: "req-1", kind: "task", state: "running", revision: 2, targetAgent: 7 }] }).cards.get("req-1")!.targetAgent, "bbbbbbbb");
		strictEqual(w.mergeRequestListing(sent, { requests: [{ requestId: "req-1", kind: "task", state: "running", revision: 2, targetAgent: "" }] }).cards.get("req-1")!.targetAgent, null);
		strictEqual(w.cardView(w.mergeRequestListing(sent, { requests: [{ requestId: "req-1", state: "running", revision: 2, targetAgent: "deadbeef" }] }).cards.get("req-1")!, MAIN).to, "삭제된 에이전트");
		// An agent's own sent card names the recipient too; a received card still reads main -> this agent.
		const inA = { agents: AGENTS, agentId: "aaaaaaaa", mainName: "지그" };
		deepStrictEqual([w.cardView(listed.cards.get("req-1")!, inA).from, w.cardView(listed.cards.get("req-1")!, inA).to], ["요약가", "검토자"]);
		const received = w.mergeRequestListing(w.applyCollaborationEvent(w.emptyCards(), { type: "message.collaboration", seq: 4, ts: "2026-11-12T01:00:00.000Z", conv: "cA",
			data: { requestId: "req-2", rootId: "req-2", direction: "request", text: "요약해 주세요", files: [], trust: "delegated", actor: { kind: "main", id: null }, outgoing: false } }).cards,
			{ requests: [{ requestId: "req-2", kind: "task", state: "running", revision: 2, targetAgent: "aaaaaaaa" }] }).cards.get("req-2")!;
		deepStrictEqual([w.cardView(received, inA).from, w.cardView(received, inA).to], ["지그", "요약가"]);
	}) },
	{ name: "D6 the waiting-for-owner note fits a question, a permission and a review hold in both languages and no longer claims a question", run: m => {
		const card = { ...m.web.applyCollaborationEvent(m.web.emptyCards(), { type: "message.collaboration", seq: 3, ts: "2026-11-12T01:00:00.000Z", conv: "main",
			data: { requestId: "req-1", rootId: "req-1", direction: "request", text: "확인해 주세요", files: [], trust: "delegated", actor: { kind: "main", id: null }, outgoing: true } }).cards.get("req-1")!, kind: "task" as const, state: "waiting_owner", revision: 3 };
		inLanguage(m, "ko", () => {
			const view = m.web.cardView(card, MAIN);
			deepStrictEqual([view.stateLabel, view.tone, view.notes], ["내 답 대기", "warn", [{ text: "에이전트가 확인함에서 내 답을 기다립니다. 질문이나 허가 요청에 답하면 요청이 이어집니다.", error: false }]]);
			ok(!view.notes.some(note => note.text.includes("질문을 남겼습니다")));
		});
		inLanguage(m, "en", () => {
			const view = m.web.cardView(card, MAIN);
			deepStrictEqual(view.notes, [{ text: "The agent is waiting for you in the inbox. Answer its question or permission request there; the request continues afterwards.", error: false }]);
			ok(!view.notes.some(note => /asked you a question/.test(note.text)));
		});
	} },
	{ name: "D7 every collaboration tool has a display name in both languages, so a tool card never shows the raw identifier", run: m => {
		for (const [lang, expected] of [["ko", ["협업 요청", "협업 결과 회신", "협업 요청 목록", "협업 요청 취소", "협업 파일"]], ["en", ["Collaboration request", "Collaboration result", "Collaboration request list", "Collaboration request cancellation", "Collaboration files"]]] as const) {
			inLanguage(m, lang, () => {
				deepStrictEqual(COLLABORATION_TOOLS.map(name => m.decisions.toolName({ originalName: name })), [...expected], lang);
				const row = m.decisions.toolGrantView(toolDecision({}), { agentName }).rows.find(r => r.key === "tool")?.value ?? "";
				// A permission is per tool: the card names the tool only, never "Tool - operation".
				strictEqual(row, expected[1], lang);
				ok(!row.includes("zgw_agent_result"), `${lang}: ${row}`);
			});
		}
	} },
	{ name: "F1 the web seed writes agent ids that look like numbers as strings the product's definition parser accepts", run: m => {
		const ids = ["12345678", "12e45678", "00000001", "deadbeef"];
		const parsed = m.definition.parseAgentDefinition(seedDefinition("요약가", "올린 문서를 요약합니다", "너는 요약가다.", ids));
		deepStrictEqual((parsed.fields as { collaboration?: { targets?: unknown } }).collaboration?.targets, ids);
		strictEqual(parsed.body.trim(), "너는 요약가다.");
		const saved = m.definition.parseAgentDefinition(seedDefinition("요약가", "올린 문서를 요약합니다", "너는 요약가다.", ["12345678", "deadbeef"], 1));
		deepStrictEqual([(saved.fields as { schema?: unknown }).schema, (saved.fields as { collaboration?: { targets?: unknown } }).collaboration?.targets, (saved.fields as { name?: unknown }).name], [1, ["12345678", "deadbeef"], "요약가"]);
		strictEqual((m.definition.parseAgentDefinition(seedDefinition("기록자", "회의의 결정 사항을 기록합니다", "너는 기록자다.")).fields as { collaboration?: unknown }).collaboration, undefined);
	} },
];

/** Hand-written source regressions the guards must kill; the mutation suite runs every one with a fresh seed order. `offset` lines below the anchor line hold the mutated line. */
export const F3_MUTANTS: readonly { readonly id: string; readonly file: string; readonly anchor: string; readonly offset?: number; readonly remove: string; readonly replace: string }[] = [
	{ id: "status-not-queued", file: "src/store.ts", anchor: "this.queueCollaborationEvent(this.appendEvent(request.requesterConv, \"agent.collaboration.status\"",
		remove: "this.queueCollaborationEvent(this.appendEvent(request.requesterConv, \"agent.collaboration.status\", { requestId: request.id, state: request.state, revision: request.revision }));",
		replace: "this.appendEvent(request.requesterConv, \"agent.collaboration.status\", { requestId: request.id, state: request.state, revision: request.revision });" },
	{ id: "requester-reply-not-queued", file: "src/store.ts", anchor: "this.queueCollaborationEvent(message);", remove: "this.queueCollaborationEvent(message);", replace: "void message;" },
	{ id: "target-reply-not-queued", file: "src/store.ts", anchor: "this.queueCollaborationEvent(this.appendEvent(request.targetConv, \"message.collaboration\"",
		remove: "this.queueCollaborationEvent(this.appendEvent(", replace: "void (this.appendEvent(" },
	{ id: "flush-never-scheduled", file: "src/store.ts", anchor: "if (this.collaborationFlushPending) return;", remove: "if (this.collaborationFlushPending) return;", replace: "if (true) return;" },
	{ id: "outbox-taken-twice", file: "src/store.ts", anchor: "const seqs = [...this.collaborationOutbox].sort((a, b) => a - b);", offset: 1, remove: "this.collaborationOutbox.clear();", replace: "void seqs;" },
	{ id: "close-keeps-outbox", file: "src/store.ts", anchor: "// A late reply wake or flush after close must not read this database: nothing is left to publish and nobody is called.", offset: 1,
		remove: "this.collaborationOutbox.clear();", replace: "void 0;" },
	{ id: "hook-not-registered", file: "src/hub.ts", anchor: "store.onCollaborationEvents = () => store.finalRepliesQueued() ? this.wakeCollaborationReplies() : this.publishCollaborationEvents();",
		remove: "store.onCollaborationEvents = () => store.finalRepliesQueued() ? this.wakeCollaborationReplies() : this.publishCollaborationEvents();", replace: "void this.publishCollaborationEvents;" },
	{ id: "target-status-not-sent", file: "src/hub.ts", anchor: "if (request && request.targetConv !== event.conv) this.emit(request.targetConv, \"agent.collaboration.status\", data, false);",
		remove: "request.targetConv !== event.conv", replace: "request.targetConv === event.conv" },
	{ id: "target-status-stored", file: "src/hub.ts", anchor: "if (request && request.targetConv !== event.conv) this.emit(request.targetConv, \"agent.collaboration.status\", data, false);",
		remove: "data, false);", replace: "data);" },
	{ id: "wake-does-not-publish", file: "src/hub.ts", anchor: "// The pages get a cancel or a result-less end at once, whatever the engine's state (a closed Store queues nothing).", offset: 1,
		remove: "this.publishCollaborationEvents();", replace: "void 0;" },
	{ id: "admission-does-not-publish", file: "src/hub.ts", anchor: "// The same admission may have moved the parent request (waiting_peer); its status goes out with the rest.", offset: 1,
		remove: "this.publishCollaborationEvents();", replace: "void 0;" },
	{ id: "recipient-always-other", file: "web/collaboration.js", anchor: "const to = outgoing ? targetName ?? t(\"collab.party.other\") : self;",
		remove: "targetName ?? t(\"collab.party.other\")", replace: "t(\"collab.party.other\")" },
	{ id: "recipient-not-listed", file: "web/collaboration.js", anchor: "targetAgent: isText(row.targetAgent) && row.targetAgent ? row.targetAgent : prior.targetAgent,",
		remove: "isText(row.targetAgent) && row.targetAgent ? row.targetAgent : prior.targetAgent", replace: "prior.targetAgent" },
	{ id: "owner-origin-as-peer", file: "web/decisions.js", anchor: ": originAgentId === \"\" ? t(\"decisions.tool.source.owner\")",
		remove: "originAgentId === \"\"", replace: "false" },
	{ id: "inbox-header-raw-conv", file: "web/app.js", anchor: "make(\"span\", \"inbox-work\", decision.work ? decision.work.title : decision.ownerConv === \"main\" ? t(\"inbox.mainConversation\") : conversationTitle(decision.ownerConv)),",
		remove: "conversationTitle(decision.ownerConv)", replace: "decision.ownerConv" },
];
