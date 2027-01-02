import { expect, test } from "bun:test";
import { citedSeqs, decisionContext, MAX_CONTEXT_TEXT } from "../../src/decision-context.ts";
import { DecisionService } from "../../src/decisions.ts";
import { Store } from "../../src/store.ts";
import {
	contextOf, GUARDS, guardCitedContext, guardCitedSeqs, guardMainFallback, guardStableContext, mainOwner, setup, type Modules,
} from "./inbox-chat-question.guards.ts";

const shipped: Modules = { Store, DecisionService, citedSeqs };

test("mutation guard: a cited chat message is quoted, a foreign or missing one is not", () => guardCitedContext(shipped));
test("mutation guard: a main question without a citation quotes the user message of its turn", () => guardMainFallback(shipped));
test("mutation guard: re-observing an open question keeps its first context", () => guardStableContext(shipped));
test("mutation guard: reference tokens parse once, in order, at most four", () => guardCitedSeqs(shipped));
for (const guard of GUARDS.slice(4)) test(`mutation guard (bug 987): ${guard.name}`, () => guard.run(shipped));

test("a cited non-chat event or empty message gives no context; a long message is cut", () => {
	const h = setup(shipped);
	try {
		const notice = h.store.appendEvent("main", "turn.completed", { text: "not chat" }).seq;
		const empty = h.say("main", "message.final", "   ");
		const long = h.say("main", "message.final", "가".repeat(MAX_CONTEXT_TEXT + 10));
		expect(decisionContext(h.store, "main", { title: `[참조 #${notice}] [참조 #${empty}]` }, false)).toEqual([]);
		const [quoted] = decisionContext(h.store, "main", { title: `[참조 #${long}]` }, false);
		expect(quoted?.text).toHaveLength(MAX_CONTEXT_TEXT + 1);
		expect(quoted?.text.endsWith("…")).toBe(true);
	} finally {
		h.close();
	}
});

test("the inbox direct-input answer goes to the asking session as submitted, and only its receipt delivers it", () => {
	const h = setup(shipped);
	try {
		const asked = h.say("main", "message.final", "sudo pfctl -s rules 등 5개를 실행할까요?");
		const { decision, requestId } = h.ask(`[참조 #${asked}] 위 5개 읽기 전용 명령만 실행할까요?`);
		expect(h.service.info(decision).allowedActions).toEqual(["answer"]);
		const answers = { q: { selected: [], text: "1~3번만 실행해" } };
		const submitted = h.service.answer(decision.id, {
			expectedRevision: decision.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { answers },
		});
		expect(submitted.status).toBe("submitted");
		expect(h.sent.map((sent) => sent.sourceRequestId)).toEqual([requestId]);
		expect(contextOf(submitted)).toEqual([{ seq: asked, role: "assistant", text: "sudo pfctl -s rules 등 5개를 실행할까요?" }]);
		h.service.questionResolved(mainOwner, { type: "question_resolved", id: requestId, outcome: "answered", answers, comment: "", unanswered: [] });
		expect(h.store.getDecision(decision.id)?.status).toBe("delivered");
	} finally {
		h.close();
	}
});

test("a chat reply that references the question is not an answer and leaves the required item open", () => {
	const h = setup(shipped);
	try {
		const asked = h.say("main", "message.final", "실행할까요?");
		const { decision } = h.ask(`[참조 #${asked}] 실행할까요?`);
		h.store.appendEvent("main", "message.user", { text: "응 허가", references: [{ seq: asked, role: "assistant", text: "실행할까요?" }] });
		h.service.refresh();
		const after = h.store.getDecision(decision.id)!;
		expect(after.status).toBe("pending");
		expect(after.revision).toBe(decision.revision);
		expect(after.submissionId).toBeNull();
		expect(h.sent).toEqual([]);
	} finally {
		h.close();
	}
});

test("deleting an open linked question cancels it to the asker and closes it", () => {
	const h = setup(shipped);
	try {
		const { decision } = h.ask(`[참조 #${h.say("main", "message.final", "실행할까요?")}] 실행할까요?`);
		const closed = h.service.dismiss(decision.id, { expectedRevision: decision.revision });
		expect(closed.status).toBe("closed");
		expect(h.sent).toHaveLength(1);
	} finally {
		h.close();
	}
});
