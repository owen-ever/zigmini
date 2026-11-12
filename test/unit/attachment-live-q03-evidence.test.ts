import { expect, test } from "bun:test";
import { evaluateQ03Evidence } from "../fixtures/attachments/runtime/live-q03-evidence.ts";

const answer = {
	fourPage: ["NATIVE ORCHID 742", "BLUE ORCHID SEVEN", "NATIVE HEADER 829"],
	mixed: ["NATIVE HEADER 829", "BLUE ORCHID SEVEN"],
	rotated: ["BLUE ORCHID SEVEN"],
};
const ids = ["one", "two", "three"];
const accepted = { type: "message.user", conv: "main", data: { submissionId: "submission", attachments: ids.map((id) => ({ id })) } };
const final = { type: "message.final", conv: "main", data: { text: JSON.stringify(answer) } };
const done = { type: "turn.completed", conv: "main", data: { status: "completed" } };
const reads = ids.flatMap((id) => [
	{ type: "tool_execution_start", sessionId: "session", toolName: "zgw_attachment_read", toolCallId: id, args: { attachmentId: id } },
	{ type: "tool_execution_end", sessionId: "session", toolName: "zgw_attachment_read", toolCallId: id, isError: false },
]);
const end = { type: "message_end", sessionId: "session", message: {
	role: "assistant", provider: "anthropic-subscription", model: "claude-opus-5-5", stopReason: "stop",
	responseModel: "claude-opus-5-5",
	content: [{ type: "text", text: JSON.stringify(answer) }],
} };
const evidence = {
	events: [accepted, final, done], native: [...reads, end], ids, sessionId: "session",
	submissionId: "submission", requests: 2, observedModels: ["claude-opus-5-5"],
};

test("Q03 accepts only matching real-model, document-read and answer evidence", () => {
	expect(evaluateQ03Evidence(evidence)).toEqual({ reads: 3, requests: 2 });
	const { responseModel: _omitted, ...message } = end.message;
	expect(evaluateQ03Evidence({ ...evidence, native: [...reads, { ...end, message }] })).toEqual({ reads: 3, requests: 2 });
});

test("Q03 rejects fixture-only, failed, wrong-session and interrupted evidence", () => {
	for (const changed of [
		{ native: [end] },
		{ native: [...reads, { ...end, sessionId: "other" }] },
		{ native: [...reads, { ...end, message: { ...end.message, provider: "fake" } }] },
		{ native: [...reads, { ...end, message: { ...end.message, responseModel: "other" } }] },
		{ native: [end, ...reads] },
		{ native: [reads[1], reads[0], ...reads.slice(2), end] },
		{ native: [...reads, { ...end, message: { ...end.message, content: [{ type: "text", text: "{}" }] } }] },
		{ events: [accepted, { type: "error", conv: "main" }, final, done] },
		{ events: [accepted, final, { ...done, data: { status: "interrupted" } }] },
		{ requests: 0 },
		{ requests: 4 },
		{ observedModels: [] },
		{ observedModels: ["claude-sonnet-5-5"] },
	]) expect(() => evaluateQ03Evidence({ ...evidence, ...changed })).toThrow();
});

test("Q03 rejects missing document reads and answers not bound to the submission", () => {
	expect(() => evaluateQ03Evidence({ ...evidence, native: [...reads.slice(0, 4), end] })).toThrow();
	expect(() => evaluateQ03Evidence({ ...evidence, events: [{ ...accepted, data: { submissionId: "other" } }, final, done] })).toThrow();
	expect(() => evaluateQ03Evidence({ ...evidence, events: [{ ...accepted, data: { ...accepted.data, attachments: [] } }, final, done] })).toThrow();
	expect(() => evaluateQ03Evidence({ ...evidence, events: [accepted, { ...final, data: { text: "{}" } }, done] })).toThrow();
	expect(() => evaluateQ03Evidence({
		...evidence,
		events: [accepted, { ...final, data: { text: "{}" } }, done],
		native: [...reads, { ...end, message: { ...end.message, content: [{ type: "text", text: "{}" }] } }],
	})).toThrow();
});
