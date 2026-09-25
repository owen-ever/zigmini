import { describe, expect, test } from "bun:test";
import { DialogGate, type DialogResolution } from "../../src/approvals.ts";

const base = {
	conv: "main",
	method: "select" as const,
	permission: true,
	title: "권한 요청: write",
	detail: "File: a.txt",
	options: ["Allow once", "Allow always", "Deny", "Deny with feedback"],
};

describe("DialogGate", () => {
	test("first valid answer wins and later answers are rejected", () => {
		const gate = new DialogGate(60_000);
		const seen: DialogResolution[] = [];
		gate.open({ ...base, actionId: "a1" }, (r) => seen.push(r));
		expect(gate.answer("a1", { kind: "value", value: "Allow once" })).toBe(true);
		expect(gate.answer("a1", { kind: "value", value: "Deny" })).toBe(false);
		expect(seen).toEqual([{ actionId: "a1", answer: { kind: "value", value: "Allow once" }, by: "user" }]);
	});

	test("a select answer outside the offered options is refused", () => {
		const gate = new DialogGate(60_000);
		gate.open({ ...base, actionId: "a2" }, () => {});
		expect(gate.answer("a2", { kind: "value", value: "Allow everything" })).toBe(false);
		expect(gate.list()).toHaveLength(1);
		gate.cancel("a2", "cleanup");
	});

	test("deadline expiry cancels with a reason", async () => {
		const gate = new DialogGate(20);
		const resolution = await new Promise<DialogResolution>((resolve) => gate.open({ ...base, actionId: "a3" }, resolve));
		expect(resolution.by).toBe("timeout");
		expect(resolution.answer.kind).toBe("cancel");
	});

	test("cancelConversation settles only that conversation", () => {
		const gate = new DialogGate(60_000);
		const seen: string[] = [];
		gate.open({ ...base, actionId: "x", conv: "main" }, (r) => seen.push(`${r.actionId}:${r.by}`));
		gate.open({ ...base, actionId: "y", conv: "other" }, (r) => seen.push(`${r.actionId}:${r.by}`));
		gate.cancelConversation("main", "turn ended");
		expect(seen).toEqual(["x:cancelled"]);
		expect(gate.list().map((r) => r.actionId)).toEqual(["y"]);
		gate.cancel("y", "cleanup");
	});
});
