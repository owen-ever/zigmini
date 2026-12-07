import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import type { CollaborationBinding } from "../../src/agent/collaboration-types.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { admissionWorld } from "../fixtures/agent-collaboration-admission-world.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Final-wave F1 (work 8a5b5044): crosswalk rows of todos 22 and 23 that no existing guard named. G02 (an agent sends questions
// only), G03 (A->B is not B->A), RR-05 (file work in flight keeps the next peer input out), G08/B-F09 (a sender's grant never
// reaches the recipient). The modules are parameters so test/mutation/agent-isolation-f1-rows.test.ts can run these guards
// against a mutated copy of src/.

export async function load(src: string) {
	return {
		storage: await import(join(src, "store.ts")) as typeof import("../../src/store.ts"),
		files: await import(join(src, "agent/files.ts")) as typeof import("../../src/agent/files.ts"),
		admission: await import(join(src, "agent/collaboration-admission.ts")) as typeof import("../../src/agent/collaboration-admission.ts"),
		delivery: await import(join(src, "agent/tool-delivery.ts")) as typeof import("../../src/agent/tool-delivery.ts"),
		catalog: await import(join(src, "agent/tool-catalog.ts")) as typeof import("../../src/agent/tool-catalog.ts"),
	};
}
type Modules = Awaited<ReturnType<typeof load>>;

const OWNER = { ownerRef: "owner", client: "web", credentialRevision: "fixture", sessionRef: "web:fixture" } as const;
const definition = (name: string, targets: readonly string[]) =>
	`---\nname: ${name}\ndescription: F1 row fixture\nrules: {gateway: false, install: false}\ncollaboration:\n  targets: ${JSON.stringify(targets)}\n---\n${name}\n`;
const codeOf = (run: () => unknown): string | undefined => {
	try { run(); return undefined; } catch (error) { return (error as { code?: string }).code; }
};

/**
 * Agents A and B with real definitions, and main, behind the product's admission gate (CollaborationAdmission over the real
 * AgentFileStore). A may ask B; B names nobody.
 */
function collaborationWorld(m: Modules) {
	const root = mkdtempSync(join(tmpdir(), "zgw-f1-rows-"));
	const store = new m.storage.Store(join(root, "data"));
	const files = new m.files.AgentFileStore({ ZIGMINI_HOME: root });
	const b = files.create(definition("Agent B", []));
	const a = files.create(definition("Agent A", [b]));
	const admission = new m.admission.CollaborationAdmission(store, files);
	const actor = (conv: string, agentId: string | null): CollaborationBinding => {
		store.createConversation(conv, conv, agentId ?? undefined);
		store.setThread(conv, `session:${conv}`);
		const binding: CollaborationBinding = { convId: conv, agentId, lifecycleEpoch: agentId ? store.ensureAgentLifecycle(agentId) : 1,
			inputId: `owner:${conv}`, activationId: null, ownerInputRevision: 1, sessionPath: `session:${conv}`, durableSessionId: `durable:${conv}`,
			gatewayGeneration: "generation:1", definitionSha: "definition:1" };
		store.recordAgentBinding(binding);
		return binding;
	};
	const main = actor("main", null), convA = actor("conv-a", a), convB = actor("conv-b", b);
	const db = (store as unknown as { db: Database }).db;
	const count = () => db.query<{ n: number }, []>("SELECT count(*) n FROM agent_requests").get()?.n;
	const ask = (from: CollaborationBinding, target: string, key: string, kind: "task" | "question" = "question") =>
		store.acceptAgentRequest({ toolCallId: key, targetAgentId: target, kind, text: key, files: [] }, from, admission.gate());
	/** The target claims and consumes the request's queued activation through the gate the Hub uses for a dispatch. */
	const consume = (requestId: string): CollaborationBinding => {
		const request = store.getAgentRequest(requestId), queued = store.agentActivations(requestId).find(x => x.direction === "request");
		const saved = queued ? store.agentBinding(queued.targetConv) : null;
		if (!request || !queued || !saved) throw new TypeError("fixture_activation_missing");
		const binding = { ...saved, activationId: queued.id, inputId: queued.inputId };
		store.recordAgentBinding(binding);
		const claimed = store.claimAgentActivation({ activationId: queued.id, expectedRevision: queued.revision, requestRevision: request.revision }, binding,
			admission.gate(request));
		store.recordAgentActivationEvidence({ activationId: claimed.id, expectedRevision: claimed.revision, state: "consumed", consumedEntry: `entry:${claimed.id}` }, binding);
		return binding;
	};
	return { root, store, files, admission, a, b, main, convA, convB, count, ask, consume,
		close() { store.close(); removeOwnedTemp(root); } };
}

function using<T extends { close(): void }>(make: () => T, body: (w: T) => void): void {
	const w = make();
	try { body(w); } finally { w.close(); }
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "F1-G02 an agent's own new request must be a question: its task is refused (agent_question_only) with no row; main's task and the agent's question are admitted", run: (m) => using(() => collaborationWorld(m), (w) => {
		strictEqual(w.ask(w.main, w.a, "main-task", "task").state, "queued");
		const before = w.count();
		strictEqual(codeOf(() => w.ask(w.convA, w.b, "agent-task", "task")), "agent_question_only");
		strictEqual(w.count(), before);
		strictEqual(w.ask(w.convA, w.b, "agent-question").state, "queued");
		strictEqual(w.count(), (before ?? 0) + 1);
	}) },
	{ name: "F1-G03 A may ask B, but B's own new request to A is refused (target_forbidden) with no row; B's reply to A's request completes it", run: (m) => using(() => collaborationWorld(m), (w) => {
		const asked = w.ask(w.convA, w.b, "a-to-b");
		const before = w.count();
		strictEqual(codeOf(() => w.ask(w.convB, w.a, "b-to-a")), "target_forbidden");
		strictEqual(w.count(), before);
		const binding = w.consume(asked.requestId);
		const activation = w.store.getAgentActivation(binding.activationId ?? "");
		if (!activation) throw new TypeError("fixture_activation_missing");
		w.store.settleAgentActivation({ activationId: activation.id, expectedRevision: activation.revision, settlementId: `settled:${activation.id}`,
			ownedInFlight: 0, reconciled: true }, binding);
		const request = w.store.getAgentRequest(asked.requestId);
		if (!request) throw new TypeError("fixture_request_missing");
		w.store.commitAgentResult({ requestId: request.id, expectedRevision: request.revision, toolCallId: "b-reply", outcome: "completed", text: "B DONE", artifacts: [] },
			binding, w.admission.gate(request));
		strictEqual(w.store.getAgentRequest(asked.requestId)?.state, "completed");
		deepStrictEqual(w.store.agentActivations(asked.requestId).filter(x => x.direction === "reply").map(x => x.targetConv), ["conv-a"]);
		strictEqual(w.count(), before);
	}) },
	{ name: "F1-G03 a queued A->B request is not dispatched once A's definition no longer names B (target_forbidden at the claim)", run: (m) => using(() => collaborationWorld(m), (w) => {
		const asked = w.ask(w.convA, w.b, "a-to-b-revoked");
		w.files.save(w.a, definition("Agent A", []));
		strictEqual(codeOf(() => w.consume(asked.requestId)), "target_forbidden");
		deepStrictEqual(w.store.agentActivations(asked.requestId).map(x => x.state), ["queued"]);
		strictEqual(w.store.getAgentRequest(asked.requestId)?.state, "queued");
	}) },
	{ name: "F1-RR-05 while the session still has file work in flight the execution cannot settle, so the next peer input is not admitted until that work ended", run: (m) => using(() => admissionWorld(m.storage), (w) => {
		const first = w.enqueue("first"), second = w.enqueue("second");
		const input = w.admit(first);
		w.store.consumeMainInput(input, w.entry(first.binding));
		const settle = (over: { ownedInFlight?: number; settlementId?: string; reconciled?: boolean }) => {
			const active = w.store.getAgentActivation(first.activation.id);
			if (!active) throw new TypeError("fixture_activation_missing");
			return codeOf(() => w.store.settleAgentActivation({ activationId: active.id, expectedRevision: active.revision, settlementId: "settled:first",
				ownedInFlight: 0, reconciled: true, ...over }, first.binding));
		};
		strictEqual(settle({ ownedInFlight: 1 }), "settlement_conflict");
		strictEqual(settle({ settlementId: "" }), "settlement_conflict");
		strictEqual(settle({ reconciled: false }), "settlement_conflict");
		strictEqual(w.store.getAgentActivation(first.activation.id)?.quiesced, false);
		w.store.appendEvent("target", "turn.completed", { source: m.storage.mainInputSource(JSON.parse(JSON.stringify(input.data))) });
		const admitSecond = () => w.store.admitAgentInput({ ...second.input, previousBinding: w.store.agentBinding("target") }, second.binding, w.gate);
		strictEqual(codeOf(admitSecond), "conversation_busy");
		deepStrictEqual(w.store.agentActivations(second.request.id).map(x => x.state), ["queued"]);
		strictEqual(settle({}), undefined);
		strictEqual(w.store.getAgentActivation(first.activation.id)?.quiesced, true);
		ok(admitSecond().seq > input.seq);
		deepStrictEqual(w.store.agentActivations(second.request.id).map(x => x.state), ["attempted"]);
	}) },
	{ name: "F1-G08/B-F09 a sender's grant is not the recipient's: while B runs A's request, B's engine policy names only B's own tools", run: (m) => using(() => collaborationWorld(m), (w) => {
		const permissions = w.store.toolPermissions;
		permissions.startManaged(w.a);
		permissions.startManaged(w.b);
		const aside = m.catalog.agentToolKey("zgw_aside");
		if (!aside) throw new TypeError("fixture_tool_missing");
		const policy = (agentId: string) => {
			const { view, grants, mode } = permissions.policyGrants(agentId);
			return { names: m.delivery.withSessionBaseline(m.delivery.enginePolicy(view, grants, mode)).grants.map(g => g.toolName), granted: m.delivery.grantedToolNames(view, grants), revision: view.policyRevision };
		};
		const recipientBefore = policy(w.b);
		permissions.ownerGrant(w.a, { operationId: crypto.randomUUID(), toolName: "zgw_aside", operations: [...aside.operations] }, OWNER);
		const asked = w.ask(w.convA, w.b, "sender-has-aside");
		w.consume(asked.requestId);
		strictEqual(w.store.getAgentRequest(asked.requestId)?.state, "running");
		deepStrictEqual(policy(w.a).granted, ["zgw_aside"]);
		ok(policy(w.a).names.includes("zgw_aside"));
		const recipient = policy(w.b);
		deepStrictEqual(recipient.granted, []);
		ok(!recipient.names.includes("zgw_aside"));
		deepStrictEqual(recipient, recipientBefore);
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/store.ts", anchor: 'input.kind !== "question") throw new CollaborationStoreError("agent_question_only"', lines: 1 },
	{ file: "src/agent/collaboration-admission.ts", anchor: '!Array.isArray(collaboration.targets) || !collaboration.targets.includes(recipient)) throw', lines: 1 },
	{ file: "src/store.ts", anchor: '!input.settlementId || !input.reconciled || input.ownedInFlight !== 0) throw new CollaborationStoreError("settlement_conflict")', lines: 1 },
];
