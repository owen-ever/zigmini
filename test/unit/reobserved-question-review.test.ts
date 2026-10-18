import { expect, test } from "bun:test";
import { DecisionService } from "../../src/decisions.ts";
import { blockedMainQuestion, Store } from "../../src/store.ts";
import { answers, owner, setup, type Modules } from "./blocked-main-question.guards.ts";

// Bug 46: needs_review set while the binding was unknown (OMO reconnect) must not outlive a re-observation of the
// still pending question. A committed submission and a changed chat context are different reasons and must stay.

const real: Modules = { Store, DecisionService, blockedMainQuestion };

test("bug 46 (a): a required main question re-observed after reconnect and chat is answerable again", () => {
	const t = setup(real);
	try {
		const asked = t.ask();
		t.native.pending = false;
		t.service.release(owner);
		expect(t.service.get(asked.id)).toMatchObject({ status: "needs_review", bindingState: "unknown", allowedActions: ["recheck"] });
		t.chat("a message while the binding is unknown");
		t.native.pending = true;
		t.service.observe(owner, asked);
		const after = t.service.get(asked.id);
		expect(after.bindingState).toBe("live");
		expect(after).toMatchObject({ status: "pending", allowedActions: ["answer"] });
		expect([null, "pending_observed"]).toContain(after.reason);
		expect(t.mainInputs).toEqual([]);
	} finally {
		t.close();
	}
});

test("bug 46 (b): a required main question re-observed after reconnect without chat is answerable again", () => {
	const t = setup(real);
	try {
		const asked = t.ask();
		t.native.pending = false;
		t.service.release(owner);
		t.native.pending = true;
		t.service.observe(owner, asked);
		const after = t.service.get(asked.id);
		expect(after.bindingState).toBe("live");
		expect(after).toMatchObject({ status: "pending", allowedActions: ["answer"] });
		expect([null, "pending_observed"]).toContain(after.reason);
		expect(t.store.decisionCounters()).toMatchObject({ unresolved: 1, required: 1 });
	} finally {
		t.close();
	}
});

test("bug 46 (c): a required work question re-observed after reconnect with no newer instruct is answerable again", () => {
	const t = setup(real);
	try {
		const { work } = t.store.createWork({ ownerConv: "main", title: "Ask", goal: "Ask the user", cwd: "/work",
			sessionPath: `/sessions/${crypto.randomUUID()}.jsonl`, requestKey: crypto.randomUUID(),
			sourceSessionPath: owner.sessionPath, payload: { instructions: "Ask" } });
		const workOwner = { conv: "main", scope: `work:${work.id}`, sessionPath: work.sessionPath };
		const requestId = crypto.randomUUID();
		const observation = {
			actionId: `${workOwner.scope}::${requestId}`, sourceRequestId: requestId, method: "question" as const, permission: false, required: true,
			payload: { title: "Install", detail: "", options: [], questions: [{ id: "install", header: "Install", question: "Install?", options: [{ label: "Yes" }, { label: "No" }] }] },
			deadlineAt: null,
		};
		const asked = t.service.observe(workOwner, observation)!;
		expect(t.service.get(asked.id)).toMatchObject({ status: "pending", bindingState: "live", allowedActions: ["answer"] });
		t.service.release(workOwner);
		expect(t.service.get(asked.id)).toMatchObject({ status: "needs_review", bindingState: "unknown" });
		t.service.observe(workOwner, observation);
		const after = t.service.get(asked.id);
		expect(after.bindingState).toBe("live");
		expect(after).toMatchObject({ status: "pending", allowedActions: ["answer"] });
		expect([null, "pending_observed"]).toContain(after.reason);
	} finally {
		t.close();
	}
});

test("bug 46 guard (d): re-observation never erases an unknown receipt of a committed answer", () => {
	const t = setup(real);
	try {
		const asked = t.ask();
		t.native.pending = false;
		const submitted = t.request(t.store.getDecision(asked.id)!, { mode: "answer", response: { answers } });
		expect(submitted).toMatchObject({ status: "needs_review", reason: "binding_unknown", allowedActions: ["recheck"] });
		t.service.release(owner);
		t.native.pending = true;
		t.service.observe(owner, asked);
		const after = t.service.get(asked.id);
		expect(after.submissionId).not.toBeNull();
		expect(after).toMatchObject({ status: "needs_review", bindingState: "live", allowedActions: ["recheck"] });
	} finally {
		t.close();
	}
});

// Bug 93: chat no longer puts a main question in review, so re-observation after chat makes it answerable again.
test("bug 46 guard (e): an optional main question re-observed after chat and reconnect is answerable", () => {
	const t = setup(real);
	try {
		const deadline = Date.now() + 600_000;
		const asked = t.ask(deadline);
		t.chat("a newer instruction");
		expect(t.service.get(asked.id)).toMatchObject({ status: "pending", allowedActions: ["answer"] });
		t.service.release(owner);
		expect(t.service.get(asked.id)).toMatchObject({ status: "needs_review", bindingState: "unknown" });
		t.service.observe(owner, asked);
		expect(t.service.get(asked.id)).toMatchObject({ status: "pending", bindingState: "live", allowedActions: ["answer"] });
	} finally {
		t.close();
	}
});
