import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Context from "../../src/decision-context.ts";
import type * as Decisions from "../../src/decisions.ts";
import type * as StoreModule from "../../src/store.ts";
import type { Decision, MainInputSource } from "../../src/store.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Mutation guard tests for improvement 37 (chat questions answered in the inbox). They take the modules as a parameter
// so the mutation run executes them against a mutated copy of src/; node:assert keeps a killed mutant out of expect.

export interface Modules {
	readonly Store: typeof StoreModule.Store;
	readonly DecisionService: typeof Decisions.DecisionService;
	readonly citedSeqs: typeof Context.citedSeqs;
}

export const mainOwner = { conv: "main", scope: "conv:main", sessionPath: "/sessions/main.jsonl" };

/** The owner of a registered agent's conversation. */
export const otherOwner = { conv: "other", scope: "conv:other", sessionPath: "/sessions/other.jsonl" };

const workReport: MainInputSource = { origin: "work_update", input_ref: { update_ids: [], notification_id: "n" } };

export function setup(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-inbox-chat-question-"));
	const store = new m.Store(dir);
	store.createConversation("main", "main");
	store.createConversation("other", "other");
	store.setThread("main", mainOwner.sessionPath);
	store.setThread("other", otherOwner.sessionPath);
	const native = { pending: true };
	const sent: Decision[] = [];
	const service = new m.DecisionService(store, {
		liveBinding: (decision) => native.pending && decision.sourceSessionPath !== null
			? { sourceSessionPath: decision.sourceSessionPath, sourceRequestId: decision.sourceRequestId } : undefined,
		sendLive: (decision) => { sent.push(decision); return native.pending; },
		dispatchWork: async () => {},
		dispatchMain: async () => {},
		reconcile: async () => {},
	}, () => {});
	const close = () => { service.stop(); store.close(); rmSync(dir, { recursive: true, force: true }); };
	const say = (conv: string, type: "message.user" | "message.final", text: string) => store.appendEvent(conv, type, { text }).seq;
	// A turn as the Store records its start: the one before it ended, then the input went out and the engine consumed it.
	const begin = (source: MainInputSource, conv = "main") => {
		store.appendEvent(conv, "turn.completed", {});
		store.consumeMainInput(store.appendEvent(conv, "main.input", { ...source, session_path: `/sessions/${conv}.jsonl`, handoff: null }));
		store.appendEvent(conv, "turn.started", source);
	};
	const beginUser = (seq: number, conv = "main") => begin({ origin: "user", input_ref: { message_seq: seq } }, conv);
	/** The answer to a card, which reaches its conversation as a user message. */
	const answerCard = () => store.appendEvent("main", "message.user",
		{ text: 'ZGW_DECISION_COMMAND {"decision_operation":"answer"}', decision_operation: "answer" }).seq;
	const guardCard = (requestId: string) => {
		service.holdGuardCard(mainOwner, { actionId: `conv:main::${requestId}`, sourceRequestId: requestId,
			payload: { title: "git", detail: "", options: ["a", "b"], gitGuard: true,
				guard: { key: requestId, engine: "e", card: requestId, replaces: [], allow: null } as never } }, () => {});
		const decision = store.getDecisionBySource({ scope: mainOwner.scope, sourceSessionPath: mainOwner.sessionPath, sourceRequestId: requestId });
		if (!decision) throw new Error("decision_missing");
		return decision;
	};
	const ask = (question: string, owner: Decisions.DecisionOwner = mainOwner, requestId: string = crypto.randomUUID()) => {
		const decision = service.observe(owner, {
			actionId: `${owner.scope}::${requestId}`, sourceRequestId: requestId, method: "question", permission: false,
			payload: { title: "허가", detail: "", options: [], questions: [{ id: "q", header: "허가", question, options: [{ label: "예" }, { label: "아니오" }] }] },
			deadlineAt: null,
		});
		if (!decision) throw new Error("decision_missing");
		return { decision, requestId };
	};
	return { store, service, native, sent, close, say, ask, begin, beginUser, answerCard, guardCard };
}

export function contextOf(decision: Decision): unknown {
	return (decision.payload as Record<string, unknown>).sourceReferences;
}

/** Guard 1: a cited message of the same conversation is quoted with its role and text; foreign or absent seqs are not. */
export async function guardCitedContext(m: Modules): Promise<void> {
	const h = setup(m);
	try {
		const asked = h.say("main", "message.final", "pfctl 조회 5개를 실행해도 될까요?");
		const foreign = h.say("other", "message.final", "다른 대화");
		const { decision } = h.ask(`[참조 #${asked}] [참조 #${foreign}] [참조 #999999] 위 5개 명령만 실행할까요?`);
		deepStrictEqual(contextOf(decision), [{ seq: asked, role: "assistant", text: "pfctl 조회 5개를 실행해도 될까요?" }]);
	} finally {
		h.close();
	}
}

/** Guard 2: without a citation, a main question in a user's turn quotes only the message that started the turn. */
export async function guardMainFallback(m: Modules): Promise<void> {
	const h = setup(m);
	try {
		h.say("main", "message.final", "실행 허가가 필요합니다");
		const user = h.say("main", "message.user", "확인함으로 물어봐");
		h.beginUser(user);
		const { decision } = h.ask("실행할까요?");
		deepStrictEqual(contextOf(decision), [{ seq: user, role: "user", text: "확인함으로 물어봐" }]);
		const work = h.ask("작업 질문", { conv: "main", scope: "work:w1", sessionPath: "/sessions/w1.jsonl" });
		strictEqual(contextOf(work.decision), undefined, "a work question without a citation has no guessed context");
		strictEqual((decision.payload as Record<string, unknown>).sourceEventSeq, user, "a main question keeps its source user message");
		strictEqual("sourceEventSeq" in (work.decision.payload as Record<string, unknown>), false, "a work question has no main source message");
	} finally {
		h.close();
	}
}

/** Guard 3: re-observing the same open question keeps its first context and does not send it to review. */
export async function guardStableContext(m: Modules): Promise<void> {
	const h = setup(m);
	try {
		const first = h.say("main", "message.user", "첫 질문");
		h.beginUser(first);
		const { decision, requestId } = h.ask("진행할까요?");
		h.beginUser(h.say("main", "message.user", "나중 메시지"));
		const again = h.ask("진행할까요?", mainOwner, requestId);
		strictEqual(again.decision.id, decision.id);
		strictEqual(again.decision.status, "pending");
		strictEqual(again.decision.revision, decision.revision);
		deepStrictEqual(contextOf(again.decision), [{ seq: first, role: "user", text: "첫 질문" }]);
	} finally {
		h.close();
	}
}

/** Bug 987: an earlier exchange in main's chat, which no later turn's question belongs to. */
function earlier(h: ReturnType<typeof setup>): number {
	const user = h.say("main", "message.user", "아 그거 버그였군");
	h.beginUser(user);
	h.say("main", "message.final", "네, 버그였습니다");
	return user;
}

/** Runs one question of a turn that does not come from the user's words: it quotes nothing. */
function noQuote(m: Modules, turn: (h: ReturnType<typeof setup>) => void, question = "실행할까요?"): void {
	const h = setup(m);
	try {
		earlier(h);
		turn(h);
		strictEqual(contextOf(h.ask(question).decision), undefined);
	} finally {
		h.close();
	}
}

export async function guardWorkReportTurn(m: Modules): Promise<void> {
	noQuote(m, (h) => h.begin(workReport));
}

export async function guardPostedReportTurn(m: Modules): Promise<void> {
	noQuote(m, (h) => { h.begin(workReport); h.store.appendEvent("main", "message.final", { text: "작업 보고", work_update_ids: ["u1"] }); });
}

export async function guardReportAfterCardAnswer(m: Modules): Promise<void> {
	noQuote(m, (h) => { h.beginUser(h.answerCard()); h.say("main", "message.final", "반영했습니다"); h.begin(workReport); });
}

export async function guardCardAnswerTurn(m: Modules): Promise<void> {
	noQuote(m, (h) => h.beginUser(h.answerCard()));
}

export async function guardAbsentCitation(m: Modules): Promise<void> {
	noQuote(m, (h) => h.begin(workReport), "[참조 #999999] 실행할까요?");
}

export async function guardZeroCitation(m: Modules): Promise<void> {
	noQuote(m, (h) => h.begin(workReport), "[참조 #0] 실행할까요?");
}

export async function guardCollaborationTurn(m: Modules): Promise<void> {
	noQuote(m, (h) => {
		h.store.appendEvent("main", "turn.completed", {});
		const input = h.store.appendEvent("main", "main.input", { origin: "agent_collaboration",
			input_ref: { request_id: "r", activation_id: "a", direction: "reply", message_seq: 1 } });
		// Its consumption needs a whole activation; the Store's record of it is this event.
		h.store.appendEvent("main", "main.input.consumed", { input_seq: input.seq });
	});
}

/** A turn the engine woke by itself records no start. */
export async function guardUnknownTurn(m: Modules): Promise<void> {
	noQuote(m, (h) => h.store.appendEvent("main", "turn.completed", {}));
}

export async function guardUserSteer(m: Modules): Promise<void> {
	const h = setup(m);
	try {
		h.begin(workReport);
		const user = h.say("main", "message.user", "그렇게 해");
		h.store.consumeMainInput(h.store.appendEvent("main", "main.input", { origin: "user", input_ref: { message_seq: user } }));
		h.say("main", "message.user", "아직 읽지 않은 말");
		deepStrictEqual(contextOf(h.ask("실행할까요?").decision), [{ seq: user, role: "user", text: "그렇게 해" }]);
	} finally {
		h.close();
	}
}

export async function guardAgentConversation(m: Modules): Promise<void> {
	const h = setup(m);
	try {
		h.say("other", "message.final", "이전 답");
		const user = h.say("other", "message.user", "에이전트에게 한 말");
		h.beginUser(user, "other");
		deepStrictEqual(contextOf(h.ask("실행할까요?", otherOwner).decision), [{ seq: user, role: "user", text: "에이전트에게 한 말" }]);
		h.begin(workReport, "other");
		strictEqual(contextOf(h.ask("다시 실행할까요?", otherOwner).decision), undefined);
	} finally {
		h.close();
	}
}

/** Main's git security card takes its quotes by the same rule as a question. */
export async function guardGitCardContext(m: Modules): Promise<void> {
	const h = setup(m);
	try {
		earlier(h);
		h.begin(workReport);
		strictEqual(contextOf(h.guardCard("g1")), undefined);
		const push = h.say("main", "message.user", "푸시해");
		h.beginUser(push);
		deepStrictEqual(contextOf(h.guardCard("g2")), [{ seq: push, role: "user", text: "푸시해" }]);
		strictEqual((h.guardCard("g2").payload as Record<string, unknown>).sourceEventSeq, push);
	} finally {
		h.close();
	}
}

/** Guard 4: token parsing takes positive seqs once, in order, from title, detail and grouped questions, at most four. */
export async function guardCitedSeqs(m: Modules): Promise<void> {
	deepStrictEqual(m.citedSeqs({ title: "[참조 #3]", detail: "[참조 #1] [참조 #3]", questions: [{ question: "[참조 #2]" }, { header: "[참조 #9]" }] }), [3, 1, 2, 9]);
	deepStrictEqual(m.citedSeqs({ title: "[참조 #1][참조 #2][참조 #3][참조 #4][참조 #5]" }), [1, 2, 3, 4]);
	deepStrictEqual(m.citedSeqs({ title: "[참조 #0] 참조 #7 [ref #8]" }), []);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "cited context", run: guardCitedContext },
	{ name: "main fallback", run: guardMainFallback },
	{ name: "stable context", run: guardStableContext },
	{ name: "cited seqs", run: guardCitedSeqs },
	{ name: "work report turn", run: guardWorkReportTurn },
	{ name: "posted report turn", run: guardPostedReportTurn },
	{ name: "report after card answer", run: guardReportAfterCardAnswer },
	{ name: "card answer turn", run: guardCardAnswerTurn },
	{ name: "absent citation", run: guardAbsentCitation },
	{ name: "zero citation", run: guardZeroCitation },
	{ name: "collaboration turn", run: guardCollaborationTurn },
	{ name: "unknown turn", run: guardUnknownTurn },
	{ name: "user steer", run: guardUserSteer },
	{ name: "agent conversation", run: guardAgentConversation },
	{ name: "git card", run: guardGitCardContext },
];

export const MUTATION_REGIONS = [
	{ file: "src/decision-context.ts", anchor: "export function citedSeqs(" },
	{ file: "src/decision-context.ts", anchor: "function turnUserSeqs(" },
	{ file: "src/decision-context.ts", anchor: "export function decisionContext(" },
	{ file: "src/decisions.ts", anchor: "const sourceReferences = decision && record(decision.payload)", lines: 6 },
	{ file: "src/decisions.ts", anchor: "const sourceReferences = decisionContext(", lines: 1 },
] as const;

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => {
	const store = await import(join(src, "store.ts")) as typeof import("../../src/store.ts");
	const decisions = await import(join(src, "decisions.ts")) as typeof import("../../src/decisions.ts");
	const context = await import(join(src, "decision-context.ts")) as typeof import("../../src/decision-context.ts");
	return { Store: store.Store, DecisionService: decisions.DecisionService, citedSeqs: context.citedSeqs };
};
