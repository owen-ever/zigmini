import { expect, test } from "bun:test";
import { Q03Budget, Q03BoundaryError, validQ03Answer } from "../fixtures/attachments/runtime/live-q03-policy.ts";

const request = {
	provider: "anthropic-subscription",
	model: "claude-opus-5-5",
	method: "POST",
	path: "/v1/messages",
};

test("Q03 admits only the approved subscription model and message route", () => {
	const budget = new Q03Budget();
	for (const change of [
		{ provider: "anthropic" },
		{ provider: "openai" },
		{ model: "claude-sonnet-5-5" },
		{ method: "GET" },
		{ path: "/v1/other" },
	]) {
		expect(() => budget.admit({ ...request, ...change })).toThrow(Q03BoundaryError);
	}
	expect(budget.used).toBe(0);
	budget.admit(request);
	expect(budget.used).toBe(1);
});

test("Q03 refuses a fourth outbound message before forwarding", () => {
	const budget = new Q03Budget();
	for (let index = 0; index < 3; index++) budget.admit(request);
	expect(() => budget.admit(request)).toThrow(Q03BoundaryError);
	expect(budget.used).toBe(3);
});

test("Q03 rejects missing or malformed model request identity", () => {
	const budget = new Q03Budget();
	for (const value of [null, {}, { ...request, model: null }, { ...request, path: "/v1/messages?other=1" }]) {
		expect(() => budget.admit(value)).toThrow(Q03BoundaryError);
	}
	expect(budget.used).toBe(0);
});

test("Q03 accepts complete structured facts from all three synthetic PDFs", () => {
	const answer = {
		fourPage: ["NATIVE ORCHID 742", "BLUE ORCHID SEVEN", "NATIVE HEADER 829"],
		mixed: ["NATIVE HEADER 829", "BLUE ORCHID SEVEN"],
		rotated: ["BLUE ORCHID SEVEN"],
	};
	expect(validQ03Answer(answer)).toBe(true);
});

test("Q03 refuses a partial, fabricated, or non-structured answer", () => {
	const complete = {
		fourPage: ["NATIVE ORCHID 742", "BLUE ORCHID SEVEN", "NATIVE HEADER 829"],
		mixed: ["NATIVE HEADER 829", "BLUE ORCHID SEVEN"],
		rotated: ["BLUE ORCHID SEVEN"],
	};
	const disguisedArray = Object.assign([], complete);
	for (const answer of [
		null,
		"fixture reply",
		disguisedArray,
		{ ...complete, rotated: [] },
		{ ...complete, rotated: ["OTHER"] },
		{ ...complete, mixed: ["NATIVE HEADER 829"] },
		{ ...complete, fourPage: ["NATIVE ORCHID 742"] },
	]) expect(validQ03Answer(answer)).toBe(false);
});
