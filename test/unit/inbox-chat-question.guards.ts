import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Context from "../../src/decision-context.ts";
import type * as Decisions from "../../src/decisions.ts";
import type * as StoreModule from "../../src/store.ts";
import type { Decision } from "../../src/store.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Mutation guard tests for improvement 37 (chat questions answered in the inbox). They take the modules as a parameter
// so the mutation run executes them against a mutated copy of src/; node:assert keeps a killed mutant out of expect.

export interface Modules {
	readonly Store: typeof StoreModule.Store;
	readonly DecisionService: typeof Decisions.DecisionService;
	readonly citedSeqs: typeof Context.citedSeqs;
}

export const mainOwner = { conv: "main", scope: "conv:main", sessionPath: "/sessions/main.jsonl" };

export function setup(m: Modules) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-inbox-chat-question-"));
	const store = new m.Store(dir);
	store.createConversation("main", "main");
	store.createConversation("other", "other");
	store.setThread("main", mainOwner.sessionPath);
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
	const ask = (question: string, owner: Decisions.DecisionOwner = mainOwner, requestId: string = crypto.randomUUID()) => {
		const decision = service.observe(owner, {
			actionId: `${owner.scope}::${requestId}`, sourceRequestId: requestId, method: "question", permission: false,
			payload: { title: "허가", detail: "", options: [], questions: [{ id: "q", header: "허가", question, options: [{ label: "예" }, { label: "아니오" }] }] },
			deadlineAt: null,
		});
		if (!decision) throw new Error("decision_missing");
		return { decision, requestId };
	};
	return { store, service, native, sent, close, say, ask };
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

/** Guard 2: without a citation, a main question quotes the last reply and the user message it answers, in seq order. */
export async function guardMainFallback(m: Modules): Promise<void> {
	const h = setup(m);
	try {
		h.say("main", "message.final", "오래된 답변");
		const reply = h.say("main", "message.final", "실행 허가가 필요합니다");
		const user = h.say("main", "message.user", "확인함으로 물어봐");
		const { decision } = h.ask("실행할까요?");
		deepStrictEqual(contextOf(decision), [
			{ seq: reply, role: "assistant", text: "실행 허가가 필요합니다" },
			{ seq: user, role: "user", text: "확인함으로 물어봐" },
		]);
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
		const { decision, requestId } = h.ask("진행할까요?");
		h.say("main", "message.user", "나중 메시지");
		const again = h.ask("진행할까요?", mainOwner, requestId);
		strictEqual(again.decision.id, decision.id);
		strictEqual(again.decision.status, "pending");
		strictEqual(again.decision.revision, decision.revision);
		deepStrictEqual(contextOf(again.decision), [{ seq: first, role: "user", text: "첫 질문" }]);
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
];

export const MUTATION_REGIONS = [
	{ file: "src/decision-context.ts", anchor: "export function citedSeqs(" },
	{ file: "src/decision-context.ts", anchor: "export function decisionContext(" },
	{ file: "src/decisions.ts", anchor: "const sourceReferences = decision && record(decision.payload)", lines: 6 },
] as const;

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => {
	const store = await import(join(src, "store.ts")) as typeof import("../../src/store.ts");
	const decisions = await import(join(src, "decisions.ts")) as typeof import("../../src/decisions.ts");
	const context = await import(join(src, "decision-context.ts")) as typeof import("../../src/decision-context.ts");
	return { Store: store.Store, DecisionService: decisions.DecisionService, citedSeqs: context.citedSeqs };
};
