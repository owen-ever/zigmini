import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OmoStatus } from "../../src/omo/client.ts";
import type { Decision, WorkItem } from "../../src/store.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 113 (an OMO status change ran the decision reconcile works x decisions times). They take
// the modules as a parameter so the mutation run can execute them against a mutated copy of src/. The equivalence cases
// compare the batched disconnect with the pre-bug-113 sequence (observe one work, refresh, next work) and with explicit
// decision states.

export interface Modules {
	readonly work: typeof import("../../src/work.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly decisions: typeof import("../../src/decisions.ts");
}

// The blocks bug 113 changed: the disconnect loop, the store-wide reconcile head, the native permission query and the
// per-work split. The main-conversation resume loop and the older defensive checks are outside this change.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/work.ts", anchor: "const affected: string[] = [];", lines: 19 },
	{ file: "src/store.ts", anchor: "reconcileDecisionReceipts(): void {", lines: 8 },
	{ file: "src/store.ts", anchor: "// Bug 113: read only the answered native permissions", lines: 6 },
	{ file: "src/store.ts", anchor: "private reconcileWorkDecisionReceipts(workId: string): void {" },
];

export const MAIN = "/sessions/main.jsonl";
type Store = InstanceType<Modules["store"]["Store"]>;

/** Store, decision service and work router wired as main.ts wires them, with a fake OMO that only lists sessions. */
export function world(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-decision-reconcile-"));
	const store: Store = new m.store.Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", MAIN);
	const errors: unknown[] = [];
	const service = new m.decisions.DecisionService(store, {
		liveBinding: (decision) => decision.bindingState === "live" && decision.sourceSessionPath !== null
			? { sourceSessionPath: decision.sourceSessionPath, sourceRequestId: decision.sourceRequestId } : undefined,
		sendLive: () => true,
		dispatchWork: async () => {},
		dispatchMain: async () => {},
		reconcile: async () => {},
	}, () => {}, { onError: (error) => errors.push(error) });
	let refreshes = 0;
	const updates: WorkItem[] = [];
	const omo = {
		currentStatus: "ready" as OmoStatus,
		send() {},
		async command<T = unknown>(): Promise<T> { return { sessions: [] } as T; },
	};
	const router = new m.work.WorkRouter(store, omo, {
		sessionDir: dir, permissionPreset: "read-only", onPublished() {}, onError: (error) => errors.push(error),
		onDecisionsChanged: () => { refreshes++; service.refresh(); },
		onUpdate: (work) => updates.push(work),
	});
	const labels = new Map<string, string>();
	let serial = 0;
	const work = (label: string, state: "running" | "accepted" | "pending" = "running"): WorkItem => {
		const created = store.createWork({ ownerConv: "main", title: label, goal: label, cwd: dir,
			sessionPath: `/sessions/work-${label}-${++serial}.jsonl`, requestKey: `start-${label}-${serial}`,
			sourceSessionPath: MAIN, payload: { instructions: label } });
		if (state !== "pending") store.setWorkCommandDelivery(created.command.id, "accepted");
		if (state === "running") store.observeWork(created.work.id, "running", "agent_start");
		labels.set(created.work.id, label);
		return store.getWork(created.work.id)!;
	};
	const scope = (owner: WorkItem | null) => owner ? `work:${owner.id}` : "conv:main";
	const decision = (label: string, owner: WorkItem | null, patch: Record<string, unknown> = {}): Decision => {
		const created = store.createDecision({ ownerConv: "main", scope: scope(owner), workId: owner?.id ?? null,
			sourceSessionPath: owner?.sessionPath ?? MAIN, sourceRequestId: `req-${label}`,
			sourceCommandSeq: owner?.latestCommandSeq ?? null, method: "select",
			payload: { title: label, options: ["A", "B"] }, bindingState: "live", ...patch });
		labels.set(created.id, label);
		return created;
	};
	/** A native permission asked in the owner's session and answered by the user; `replied` is the native reply evidence. */
	const permission = (label: string, owner: WorkItem | null, choice: string, replied: { choice: string; reply: string } | null, review = false) => {
		const key = { sessionID: `native-${label}`, requestID: `perm-${label}`, correlationId: `corr-${label}` };
		const evidenceOwner = { conv: "main", scope: scope(owner), sessionPath: owner?.sessionPath ?? MAIN };
		store.recordNativePermissionEvidence(evidenceOwner, "asked", { ...key, id: key.requestID });
		const asked = decision(label, owner, { permission: true,
			payload: { options: ["Allow once", "Allow always", "Deny"], nativePermission: key } });
		store.claimDecision(asked.id, { expectedRevision: asked.revision, submissionId: crypto.randomUUID(), mode: "answer",
			response: { value: choice } }, { sourceSessionPath: asked.sourceSessionPath!, sourceRequestId: asked.sourceRequestId });
		if (review) {
			const submitted = store.getDecision(asked.id)!;
			store.transitionDecision(submitted.id, submitted.revision, { status: "needs_review", reason: "receipt_unknown" });
		}
		const reply = () => { if (replied) store.recordNativePermissionEvidence(evidenceOwner, "replied", { ...key, source: "user", ...replied }); };
		return { asked, reply };
	};
	/** An expired work question answered with resume; accept() makes the answer command's receipt due. */
	const resumed = (label: string, owner: WorkItem) => {
		const asked = decision(label, owner, { bindingState: "expired" });
		const claim = store.claimDecision(asked.id, { expectedRevision: asked.revision, submissionId: crypto.randomUUID(),
			mode: "resume", response: { value: "A" } });
		const commandId = claim.decision.commandId!;
		return { asked, accept: () => store.setWorkCommandDelivery(commandId, "accepted") };
	};
	const label = (id: string) => labels.get(id) ?? id;
	/** Everything a client sees of the decisions and works, keyed by test label instead of random ids. */
	const snapshot = () => ({
		decisions: Object.fromEntries(store["allDecisions"]().map((d) => [label(d.id),
			{ status: d.status, reason: d.reason, binding: d.bindingState, route: d.answerRoute }])),
		works: Object.fromEntries(store.listWorks("main").map((w) => [label(w.id), `${w.status}/${w.statusReason}`])),
		resolved: store.eventsAfter("main", 0, -1).filter((e) => e.type === "action.resolved").map((e) => {
			const data = e.data as { decisionId: string; receiptConfirmed: boolean; by: string };
			return `${label(data.decisionId)}:${data.receiptConfirmed}:${data.by}`;
		}).sort(),
	});
	const cleanup = () => { router.stop(); service.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { dir, store, service, router, omo, errors, updates, label, work, decision, permission, resumed, snapshot, cleanup,
		get refreshes() { return refreshes; } };
}
type World = ReturnType<typeof world>;

async function withWorld(m: Modules, run: (t: World) => void | Promise<void>): Promise<void> {
	const t = world(m);
	try { await run(t); } finally { t.cleanup(); }
}

/**
 * Running works A-C, a work D with a new pending command, a finished work E, and main-conversation decisions. The
 * service sees every decision first; then the receipts and the newer command arrive without a refresh, so the next
 * refresh has every kind of change due.
 */
function scenario(t: World) {
	const a = t.work("A"), b = t.work("B"), c = t.work("C"), d = t.work("D");
	const e = t.work("E");
	t.store.recordWorkUpdate(e.id, { sourceKey: "e-done", kind: "completed", commandSeq: e.latestCommandSeq, summary: "done", details: null });
	const due = [
		t.permission("a-perm-match", a, "Allow once", { choice: "Allow once", reply: "once" }).reply,
		t.permission("a-perm-review", a, "Allow always", { choice: "Allow always", reply: "always" }, true).reply,
		t.permission("b-perm-mismatch", b, "Deny", { choice: "Allow once", reply: "once" }).reply,
		t.permission("b-perm-unreplied", b, "Allow always", null).reply,
		t.resumed("c-resume", c).accept,
		t.permission("main-perm-match", null, "Deny", { choice: "Deny", reply: "reject" }).reply,
	];
	t.decision("d-context", d);
	t.decision("main-pending", null);
	t.service.refresh();
	for (const arrive of due) arrive();
	t.store.addWorkCommand(d.id, { kind: "instruct", requestKey: "d-newer", sourceSessionPath: MAIN, payload: { instructions: "newer" } });
	t.decision("d-plain", d, { sourceCommandSeq: t.store.getWork(d.id)!.latestCommandSeq });
	return { a, b, c, d, e };
}

const EXPECTED_DECISIONS = {
	"a-perm-match": { status: "delivered", reason: "native_permission_receipt", binding: "closed", route: "live_response" },
	"a-perm-review": { status: "delivered", reason: "native_permission_receipt", binding: "closed", route: "live_response" },
	"b-perm-mismatch": { status: "submitted", reason: null, binding: "live", route: "live_response" },
	"b-perm-unreplied": { status: "submitted", reason: null, binding: "live", route: "live_response" },
	"c-resume": { status: "delivered", reason: "command_receipt", binding: "expired", route: "follow_up_command" },
	"d-context": { status: "needs_review", reason: "context_changed", binding: "live", route: null },
	"d-plain": { status: "pending", reason: null, binding: "live", route: null },
	"main-pending": { status: "pending", reason: null, binding: "live", route: null },
	"main-perm-match": { status: "delivered", reason: "native_permission_receipt", binding: "closed", route: "live_response" },
};
const EXPECTED_WORKS = {
	A: "unknown/omo_disconnected", B: "unknown/omo_disconnected", C: "unknown/omo_disconnected", D: "submitted/null",
	E: "completed/done",
};

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a disconnect gives every decision and work the same state as the old observe-then-refresh-per-work sequence", run: async (m) => {
		const batched = world(m);
		const legacy = world(m);
		try {
			scenario(batched);
			const works = scenario(legacy);
			await batched.router.onStatus("disconnected");
			// The sequence before bug 113: each affected work (active, or its latest command accepted) was observed, then
			// decisions were refreshed, one work at a time. D's latest command is still pending, so D was not affected.
			for (const work of [works.a, works.b, works.c, works.e]) {
				legacy.store.observeWork(work.id, "unknown", "omo_disconnected");
				legacy.service.refresh();
			}
			const snapshot = batched.snapshot();
			deepStrictEqual(snapshot, legacy.snapshot());
			deepStrictEqual(snapshot.decisions, EXPECTED_DECISIONS);
			deepStrictEqual(snapshot.works, EXPECTED_WORKS);
			deepStrictEqual(snapshot.resolved, ["a-perm-match:true:user", "a-perm-review:true:user", "c-resume:true:user", "main-perm-match:true:user"]);
			deepStrictEqual(batched.errors, []);
			deepStrictEqual(legacy.errors, []);
		} finally {
			batched.cleanup();
			legacy.cleanup();
		}
	} },
	{ name: "one disconnect refreshes decisions once and announces each affected work once with its unknown status", run: (m) => withWorld(m, async (t) => {
		scenario(t);
		await t.router.onStatus("disconnected");
		strictEqual(t.refreshes, 1);
		deepStrictEqual(t.updates.map((w) => `${t.label(w.id)}:${w.status}/${w.statusReason}`).sort(),
			["A:unknown/omo_disconnected", "B:unknown/omo_disconnected", "C:unknown/omo_disconnected"],
			"the finished work E keeps its state, so nothing is announced for it (bug 702: every work that ever ended was)");
		// A second status change refreshes once more, for the works left unknown.
		await t.router.onStatus("connecting");
		strictEqual(t.refreshes, 2);
		strictEqual(t.updates.length, 6);
	}) },
	{ name: "a disconnect announces a work that ended while its session is still attached, and no other that ended", run: (m) => withWorld(m, async (t) => {
		for (const label of ["attached", "parked"]) {
			const work = t.work(label);
			t.store.recordWorkUpdate(work.id, { sourceKey: `${label}-done`, kind: "completed", commandSeq: work.latestCommandSeq, summary: "done", details: null });
			if (label === "attached") t.router["bindings"].set(work.id, { sessionId: "native-attached", generation: 0, questions: new Set(), retryPhase: "idle", retryRevision: 0, turns: 0,
				owner: { conv: "main", scope: `work:${work.id}`, sessionPath: work.sessionPath, sessionId: "native-attached", workId: work.id } as never });
		}
		await t.router.onStatus("disconnected");
		deepStrictEqual(t.updates.map((w) => `${t.label(w.id)}:${w.status}`), ["attached:completed"]);
	}) },
	{ name: "a disconnect with no active work refreshes nothing and announces nothing", run: (m) => withWorld(m, async (t) => {
		t.work("queued", "pending");
		t.decision("main-pending", null);
		await t.router.onStatus("disconnected");
		strictEqual(t.refreshes, 0);
		deepStrictEqual(t.updates, []);
	}) },
	{ name: "a disconnect announces a work by its state alone and a not-started work by an unknown latest command alone", run: (m) => withWorld(m, async (t) => {
		const lost = t.work("lost");
		t.store.addWorkCommand(lost.id, { kind: "instruct", requestKey: "lost-next", sourceSessionPath: MAIN, payload: { instructions: "next" } });
		t.store.observeWork(lost.id, "unknown", "ack_timeout");
		const busy = t.work("busy");
		t.store.addWorkCommand(busy.id, { kind: "instruct", requestKey: "busy-next", sourceSessionPath: MAIN, payload: { instructions: "next" } });
		t.store.observeWork(busy.id, "running", "agent_start");
		const unsent = t.work("unsent", "pending");
		const start = t.store["listWorkCommands"](unsent.id).at(-1)!;
		t.store.setWorkCommandDelivery(start.id, "sending");
		t.store.setWorkCommandDelivery(start.id, "unknown");
		t.work("queued", "pending");
		await t.router.onStatus("disconnected");
		strictEqual(t.refreshes, 1);
		deepStrictEqual(t.updates.map((w) => `${t.label(w.id)}:${w.status}`).sort(), ["busy:unknown", "lost:unknown", "unsent:unknown"]);
	}) },
	{ name: "a disconnect marks a sending command unknown and announces its finished work", run: (m) => withWorld(m, async (t) => {
		const work = t.work("W");
		t.store.recordWorkUpdate(work.id, { sourceKey: "w-done", kind: "completed", commandSeq: work.latestCommandSeq, summary: "done", details: null });
		const command = t.store.addWorkCommand(work.id, { kind: "instruct", requestKey: "w-next", sourceSessionPath: MAIN, payload: { instructions: "next" } });
		t.store.setWorkCommandDelivery(command.id, "sending");
		await t.router.onStatus("disconnected");
		strictEqual(t.store.getWorkCommand(command.id)?.delivery, "unknown");
		strictEqual(t.refreshes, 1);
		deepStrictEqual(t.updates.map((w) => t.label(w.id)), ["W"]);
	}) },
	{ name: "bug 671: a disconnect keeps a work that waits for the answer to its open question waiting, and cuts off a running one with an open question", run: (m) => withWorld(m, async (t) => {
		const asking = t.work("asking");
		t.decision("asking-q", asking);
		t.store.recordWorkUpdate(asking.id, { sourceKey: "asking-question", kind: "question", commandSeq: asking.latestCommandSeq, summary: "question", details: null });
		// A work that asked and runs on (an optional question) waits for nothing, so the disconnect cuts it off as before.
		const running = t.work("running");
		t.decision("running-q", running);
		const state = (work: WorkItem) => { const stored = t.store.getWork(work.id)!; return `${stored.status}/${stored.statusReason}`; };
		const waiting = state(asking);
		deepStrictEqual([waiting.split("/")[0], state(running)], ["waiting_input", "running/agent_start"]);
		await t.router.onStatus("disconnected");
		deepStrictEqual([state(asking), state(running)], [waiting, "unknown/omo_disconnected"]);
		strictEqual(t.refreshes, 1);
		deepStrictEqual(t.updates.map((w) => t.label(w.id)).sort(), ["asking", "running"]);
	}) },
	{ name: "a work report reconciles native permission receipts of that work only", run: (m) => withWorld(m, (t) => {
		const a = t.work("A"), b = t.work("B");
		const matchedPermission = t.permission("a-match", a, "Allow once", { choice: "Allow once", reply: "once" });
		const convPermission = t.permission("main-match", null, "Deny", { choice: "Deny", reply: "reject" });
		matchedPermission.reply();
		convPermission.reply();
		const matched = matchedPermission.asked, conv = convPermission.asked;
		t.store.recordWorkUpdate(b.id, { sourceKey: "b-progress", kind: "progress", commandSeq: b.latestCommandSeq, summary: "b", details: null });
		strictEqual(t.store.getDecision(matched.id)?.status, "submitted");
		strictEqual(t.store.getDecision(conv.id)?.status, "submitted");
		t.store.recordWorkUpdate(a.id, { sourceKey: "a-progress", kind: "progress", commandSeq: a.latestCommandSeq, summary: "a", details: null });
		deepStrictEqual([t.store.getDecision(matched.id)?.status, t.store.getDecision(matched.id)?.reason], ["delivered", "native_permission_receipt"]);
		strictEqual(t.store.getDecision(conv.id)?.status, "submitted");
		t.store.reconcileDecisionReceipts();
		deepStrictEqual([t.store.getDecision(conv.id)?.status, t.store.getDecision(conv.id)?.bindingState], ["delivered", "closed"]);
	}) },
	// Work 63902443 (bug 607 sweep): the same report also delivers a resumed answer whose follow-up command was accepted.
	{ name: "a work report reconciles accepted answer-command receipts of that work only", run: (m) => withWorld(m, (t) => {
		const a = t.work("A"), b = t.work("B");
		const resumedA = t.resumed("a-resume", a), resumedB = t.resumed("b-resume", b);
		resumedA.accept();
		resumedB.accept();
		const report = (work: WorkItem, key: string) => t.store.recordWorkUpdate(work.id,
			{ sourceKey: key, kind: "progress", commandSeq: t.store.getWork(work.id)!.latestCommandSeq, summary: key, details: null });
		report(a, "a-progress");
		deepStrictEqual([t.store.getDecision(resumedA.asked.id)?.status, t.store.getDecision(resumedA.asked.id)?.reason], ["delivered", "command_receipt"]);
		strictEqual(t.store.getDecision(resumedB.asked.id)?.status, "submitted");
	}) },
	{ name: "the store-wide reconcile delivers every due receipt once and leaves the rest untouched", run: (m) => withWorld(m, (t) => {
		const { c } = scenario(t);
		const before = Object.fromEntries(t.store["allDecisions"]().map((d) => [t.label(d.id), d.revision]));
		t.store.reconcileDecisionReceipts();
		const after = Object.fromEntries(t.store["allDecisions"]().map((d) => [t.label(d.id), { status: d.status, revision: d.revision }]));
		deepStrictEqual(after["a-perm-match"], { status: "delivered", revision: before["a-perm-match"]! + 2 });
		deepStrictEqual(after["main-perm-match"], { status: "delivered", revision: before["main-perm-match"]! + 2 });
		deepStrictEqual(after["c-resume"], { status: "delivered", revision: before["c-resume"]! + 1 });
		for (const label of ["b-perm-mismatch", "b-perm-unreplied", "d-context", "d-plain", "main-pending"]) {
			deepStrictEqual(after[label], { status: label.startsWith("b-") ? "submitted" : "pending", revision: before[label] });
		}
		t.store.reconcileDecisionReceipts();
		deepStrictEqual(Object.fromEntries(t.store["allDecisions"]().map((d) => [t.label(d.id), { status: d.status, revision: d.revision }])), after);
		strictEqual(t.store.getWork(c.id)?.status, "submitted");
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	work: await import(join(src, "work.ts")), store: await import(join(src, "store.ts")), decisions: await import(join(src, "decisions.ts")),
});
