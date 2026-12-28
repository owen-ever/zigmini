import { deepStrictEqual, notStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Decisions from "../../src/decisions.ts";
import type * as StoreModule from "../../src/store.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 508: a merge notice (work 3680071a) or a watcher status request is a gateway notice, not a
// main or user command, so it leaves a work's open card answerable. An ordinary instruction still makes the card stale.
// They take the modules as a parameter so the mutation run can execute them against a mutated copy of src/.

export interface Modules {
	readonly Store: typeof StoreModule.Store;
	readonly DecisionService: typeof Decisions.DecisionService;
}

const MAIN_PATH = "/sessions/main.jsonl";
const WORK_PATH = "/sessions/work.jsonl";

function setup(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-merge-notice-decision-"));
	const store = new m.Store(dir);
	store.createConversation("main", "main");
	store.setThread("main", MAIN_PATH);
	const { work, command: start } = store.createWork({
		ownerConv: "main", title: "guarded work", goal: "commit", cwd: dir, sessionPath: WORK_PATH,
		requestKey: JSON.stringify([MAIN_PATH, crypto.randomUUID()]), sourceSessionPath: MAIN_PATH, payload: { instructions: "commit it" },
	});
	store.setWorkCommandDelivery(start.id, "accepted");
	const service = new m.DecisionService(store, {
		liveBinding: (decision) => decision.bindingState === "live" && decision.sourceSessionPath !== null
			? { sourceSessionPath: decision.sourceSessionPath, sourceRequestId: decision.sourceRequestId } : undefined,
		sendLive: () => true,
		dispatchWork: async () => {},
		dispatchMain: async () => {},
		reconcile: async () => {},
	}, () => {});
	const owner = { conv: "main", scope: `work:${work.id}`, sessionPath: WORK_PATH };
	/** A required git guard card (a ctx.ui.select with the guard's 10-minute deadline). */
	const guardCard = () => {
		const requestId = crypto.randomUUID();
		const decision = service.observe(owner, {
			actionId: `${owner.scope}::${requestId}`, sourceRequestId: requestId, method: "select", permission: false, required: true,
			payload: { title: "GIT_GUARD_BLOCKED commit", detail: "", options: ["Proceed", "Stop"] }, deadlineAt: Date.now() + 600_000,
		});
		if (!decision) throw new Error("decision_missing");
		return decision;
	};
	/** The guard's tool call ended unanswered: the card waits for a late answer. */
	const expire = (id: string) => {
		store.setDecisionBinding(id, store.getDecision(id)!.revision, { state: "expired", reason: "timeout" });
	};
	const command = (payload: Record<string, unknown>) => {
		const added = store.addWorkCommand(work.id, { kind: "instruct", requestKey: JSON.stringify([MAIN_PATH, crypto.randomUUID()]), sourceSessionPath: MAIN_PATH, payload });
		store.setWorkCommandDelivery(added.id, "accepted");
		service.refresh();
		return added;
	};
	const notice = (kind: "upcoming" | "merged") => command({
		instructions: "Gateway merge notice (informational, no report needed).", notice: "merge",
		merge_notice: { kind, from_work_id: "other-work", branch: "feat/other", files: ["src/work.ts"], docs_only: false },
	});
	const statusRequest = () => command({ instructions: "Report your status.", watcher: "status_request" });
	const instruct = (text: string) => command({ instructions: text });
	const state = (id: string) => {
		const info = service.get(id);
		return { status: info.status, reason: info.reason, allowedActions: info.allowedActions };
	};
	const close = () => { service.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	return { store, service, work, start, guardCard, expire, notice, statusRequest, instruct, state, close };
}

function withSetup(m: Modules, body: (t: ReturnType<typeof setup>) => void): void {
	const t = setup(m);
	try { body(t); } finally { t.close(); }
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		name: "merge notices leave an unanswered git guard card answerable, and its late answer goes to the work",
		run: (m) => withSetup(m, (t) => {
			const card = t.guardCard();
			t.expire(card.id);
			t.notice("upcoming");
			t.notice("merged");
			deepStrictEqual(t.state(card.id), { status: "pending", reason: "timeout", allowedActions: ["resume", "recheck"] });
			strictEqual(t.store.decisionContextReason(t.store.getDecision(card.id)!), null);
			const open = t.service.get(card.id);
			const answered = t.service.answer(card.id, { expectedRevision: open.revision, submissionId: crypto.randomUUID(), mode: "resume", response: { value: "Proceed" } });
			deepStrictEqual([answered.status, answered.answerRoute], ["submitted", "follow_up_command"]);
			const payload = t.store["listWorkCommands"](t.work.id).at(-1)!.payload as Record<string, unknown>;
			deepStrictEqual([payload.decision_id, payload.decision_operation], [card.id, "answer"]);
		}),
	},
	{
		name: "a merge notice leaves a live card answerable, while a later ordinary instruction still makes it stale",
		run: (m) => withSetup(m, (t) => {
			t.instruct("An instruction before the card");
			const card = t.guardCard();
			deepStrictEqual(t.state(card.id), { status: "pending", reason: null, allowedActions: ["answer"] }, "an instruction before the card is not newer");
			t.notice("merged");
			deepStrictEqual(t.state(card.id), { status: "pending", reason: null, allowedActions: ["answer"] });
			t.instruct("Change the plan");
			deepStrictEqual(t.state(card.id), { status: "needs_review", reason: "context_changed", allowedActions: ["recheck"] });
		}),
	},
	{
		name: "the answer command of one card, sent after merge notices, does not make another open card stale",
		run: (m) => withSetup(m, (t) => {
			const first = t.guardCard();
			const second = t.guardCard();
			t.expire(first.id);
			t.expire(second.id);
			t.notice("merged");
			const open = t.service.get(first.id);
			t.service.answer(first.id, { expectedRevision: open.revision, submissionId: crypto.randomUUID(), mode: "resume", response: { value: "Stop" } });
			t.service.refresh();
			deepStrictEqual(t.state(second.id), { status: "pending", reason: "timeout", allowedActions: ["resume", "recheck"] });
		}),
	},
	{
		name: "a watcher status request does not make an open card stale",
		run: (m) => withSetup(m, (t) => {
			const card = t.guardCard();
			t.expire(card.id);
			t.statusRequest();
			deepStrictEqual(t.state(card.id), { status: "pending", reason: "timeout", allowedActions: ["resume", "recheck"] });
		}),
	},
	{
		name: "after merge notices an expired unanswered card still lets the work complete and closes with it",
		run: (m) => withSetup(m, (t) => {
			const card = t.guardCard();
			t.expire(card.id);
			t.notice("upcoming");
			t.notice("merged");
			const complete = (commandSeq: number) => t.store.recordWorkUpdate(t.work.id, {
				sourceKey: crypto.randomUUID(), kind: "completed", commandSeq, summary: "done", details: {},
			});
			complete(t.start.seq);
			strictEqual(t.store.getWork(t.work.id)!.status, "completed");
			deepStrictEqual([t.store.getDecision(card.id)!.status, t.store.getDecision(card.id)!.reason], ["closed", "work_completed"]);
		}),
	},
	{
		name: "an ordinary instruction still makes an expired card stale, and the stale card lets the work complete and closes with it (bug 846)",
		run: (m) => withSetup(m, (t) => {
			const card = t.guardCard();
			t.expire(card.id);
			const instruction = t.instruct("Change the plan");
			t.store.recordWorkUpdate(t.work.id, { sourceKey: crypto.randomUUID(), kind: "completed", commandSeq: t.start.seq, summary: "done", details: {} });
			notStrictEqual(t.store.getWork(t.work.id)!.status, "completed", "a report on the command before the instruction is stale");
			deepStrictEqual(t.state(card.id), { status: "needs_review", reason: "context_changed", allowedActions: ["recheck"] });
			t.store.recordWorkUpdate(t.work.id, { sourceKey: crypto.randomUUID(), kind: "completed", commandSeq: instruction.seq, summary: "done", details: {} });
			deepStrictEqual([t.store.getWork(t.work.id)!.status, t.store.getDecision(card.id)!.status], ["completed", "closed"]);
		}),
	},
];

export const MUTATION_REGIONS = [
	{ file: "src/store.ts", anchor: "export function workNotice(" },
	{ file: "src/store.ts", anchor: "const newer = this.workCommandsAfter(work.id, decision.sourceCommandSeq).some((command) =>", lines: 4 },
	{ file: "src/store.ts", anchor: "const current = command !== null && this.workCommandsAfter(", lines: 1 },
] as const;

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => {
	const store = await import(join(src, "store.ts")) as typeof import("../../src/store.ts");
	const decisions = await import(join(src, "decisions.ts")) as typeof import("../../src/decisions.ts");
	return { Store: store.Store, DecisionService: decisions.DecisionService };
};
