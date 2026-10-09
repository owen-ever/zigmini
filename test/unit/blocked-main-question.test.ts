import { expect, test } from "bun:test";
import fc from "fast-check";
import { DecisionService } from "../../src/decisions.ts";
import { blockedMainQuestion, Store } from "../../src/store.ts";
import { answers, GUARDS, owner, setup, type Modules } from "./blocked-main-question.guards.ts";

const real: Modules = { Store, DecisionService, blockedMainQuestion };

// The mutation guards also run here against the real code as regression tests; the mutant run is test/mutation only.
for (const guard of GUARDS) test(`bug 43 guard: ${guard.name}`, () => guard.run(real));

function check<T>(name: string, arbitrary: fc.Arbitrary<T>, predicate: (value: T) => void, numRuns = 40): void {
	const seed = process.env.ZGW_TEST_SEED ? Number(process.env.ZGW_TEST_SEED) : Math.floor(Math.random() * 2 ** 31);
	console.log(`PROPERTY_SEED ${name} seed=${seed} runs=${numRuns}`);
	fc.assert(fc.property(arbitrary, predicate), { seed, numRuns });
}

type Step = { kind: "chat"; text: string } | { kind: "reconnect" } | { kind: "reobserve" } | { kind: "recheck" };
const step: fc.Arbitrary<Step> = fc.oneof(
	fc.record({ kind: fc.constant("chat" as const), text: fc.string({ minLength: 1, maxLength: 20 }) }),
	fc.constant({ kind: "reconnect" as const }),
	fc.constant({ kind: "reobserve" as const }),
	fc.constant({ kind: "recheck" as const }),
);

test("property: chat, reconnect and recheck sequences never strand a blocked main question or queue input to main", () => {
	check("blocked-main-question-sequences", fc.array(step, { maxLength: 12 }), (steps) => {
		const t = setup(real);
		try {
			const asked = t.ask();
			for (const next of steps) {
				if (next.kind === "chat") t.chat(next.text);
				else if (next.kind === "reconnect") { t.native.pending = false; t.service.release(owner); }
				else if (next.kind === "reobserve") { t.native.pending = true; t.service.observe(owner, asked); }
				else {
					const current = t.service.get(asked.id);
					if (current.allowedActions.includes("recheck") && t.native.pending) {
						expect(t.request(current, { mode: "recheck" }).allowedActions).toEqual(["answer"]);
					}
				}
				const current = t.service.get(asked.id);
				if (current.bindingState === "live") expect(current.allowedActions).toEqual(["answer"]);
				expect(t.mainInputs).toEqual([]);
			}
			t.native.pending = true;
			t.service.observe(owner, asked);
			expect(t.request(t.service.get(asked.id), { mode: "answer", response: { answers } }).status).toBe("submitted");
			t.service.questionResolved(owner, t.resolved(asked.sourceRequestId));
			expect(t.store.getDecision(asked.id)?.status).toBe("delivered");
			expect(t.mainInputs).toEqual([]);
		} finally {
			t.close();
		}
	});
});

test("property: an optional main question needs a recheck exactly when an ordinary chat message follows it", () => {
	const input = fc.array(fc.record({ ordinary: fc.boolean(), text: fc.string({ minLength: 1, maxLength: 20 }) }), { maxLength: 6 });
	check("optional-main-question-context", input, (messages) => {
		const t = setup(real);
		try {
			const asked = t.ask(Date.now() + 600_000);
			for (const message of messages) {
				if (message.ordinary) t.chat(message.text);
				else t.store.acceptMainUser("main", { text: message.text, decision_id: asked.id, decision_operation: "recheck" });
			}
			t.service.refresh();
			expect(t.service.get(asked.id).allowedActions).toEqual(messages.some((message) => message.ordinary) ? ["recheck"] : ["answer"]);
		} finally {
			t.close();
		}
	});
});

test("property: chat changes the context only of decisions that do not block main", () => {
	const shape = fc.record({
		method: fc.constantFrom("question" as const, "select" as const, "confirm" as const),
		permission: fc.boolean(),
		bindingState: fc.constantFrom("live" as const, "unknown" as const, "expired" as const),
		deadline: fc.boolean(),
		chats: fc.nat({ max: 3 }),
	});
	check("decision-shape-context", shape, (s) => {
		const t = setup(real);
		try {
			const decision = t.store.createDecision({
				ownerConv: "main", scope: "conv:main", sourceSessionPath: owner.sessionPath, sourceRequestId: crypto.randomUUID(),
				method: s.method, permission: s.permission, payload: { title: "Choose", options: ["A"], sourceEventSeq: t.store.lastSeq("main", "message.user") },
				bindingState: s.bindingState, deadlineAt: s.deadline ? Date.now() + 600_000 : null,
			});
			for (let i = 0; i < s.chats; i++) t.store.acceptMainUser("main", { text: `chat ${i}` });
			const blocking = s.method === "question" && !s.permission && s.bindingState === "live" && !s.deadline;
			expect(t.store.decisionContextReason(t.store.getDecision(decision.id)!)).toBe(s.chats > 0 && !blocking ? "context_changed" : null);
		} finally {
			t.close();
		}
	});
});
