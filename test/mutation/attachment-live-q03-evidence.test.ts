import { expect, test } from "bun:test";
import { strict as assert, AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { enumerateMutants, sampleMutants, type MutationOperator } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/live-q03-evidence.ts";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);
const ids = ["one", "two", "three"];
const answer = {
	fourPage: ["NATIVE ORCHID 742", "BLUE ORCHID SEVEN", "NATIVE HEADER 829"],
	mixed: ["NATIVE HEADER 829", "BLUE ORCHID SEVEN"], rotated: ["BLUE ORCHID SEVEN"],
};
const accepted = { type: "message.user", conv: "main", data: { submissionId: "submission", attachments: ids.map((id) => ({ id })) } };
const final = { type: "message.final", conv: "main", data: { text: JSON.stringify(answer) } };
const done = { type: "turn.completed", conv: "main", data: { status: "completed" } };
const reads = ids.flatMap((id) => [
	{ type: "tool_execution_start", sessionId: "session", toolName: "zgw_attachment_read", toolCallId: id, args: { attachmentId: id } },
	{ type: "tool_execution_end", sessionId: "session", toolName: "zgw_attachment_read", toolCallId: id, isError: false },
]);
const end = { type: "message_end", sessionId: "session", message: {
	role: "assistant", provider: "anthropic-subscription", model: "claude-opus-5-5", responseModel: "claude-opus-5-5",
	stopReason: "stop", content: [{ type: "text", text: JSON.stringify(answer) }],
} };
const evidence = {
	events: [accepted, final, done], native: [...reads, end], ids, sessionId: "session",
	submissionId: "submission", requests: 2, observedModels: ["claude-opus-5-5"],
};
type Evaluator = typeof import("../fixtures/attachments/runtime/live-q03-evidence.ts");

async function load(source: string, policySource: string): Promise<Evaluator> {
	const transpiler = new Bun.Transpiler({ loader: "ts", target: "bun" });
	const policy = `data:application/javascript;base64,${Buffer.from(transpiler.transformSync(policySource)).toString("base64")}`;
	const linked = source.replace('"./live-q03-policy.ts"', JSON.stringify(policy));
	assert.notEqual(linked, source);
	return import(`data:application/javascript;base64,${Buffer.from(transpiler.transformSync(linked)).toString("base64")}`);
}

function guard(module: Evaluator): void {
	assert.doesNotThrow(() => assert.deepEqual(module.evaluateQ03Evidence(evidence), { reads: 3, requests: 2 }));
	for (const changed of [
		{ native: [...reads, { ...end, message: { ...end.message, provider: "fake" } }] },
		{ native: [...reads, { ...end, message: { ...end.message, model: "other" } }] },
		{ native: [...reads, { ...end, message: { ...end.message, content: [{ type: "text", text: "{}" }] } }] },
		{ native: [reads[1], reads[0], ...reads.slice(2), end] },
		{ events: [accepted, { type: "error", conv: "main" }, final, done] },
		{ events: [accepted, { ...final, data: { text: "{}" } }, done] },
		{ events: [accepted, { ...final, data: { text: "{}" } }, done],
			native: [...reads, { ...end, message: { ...end.message, content: [{ type: "text", text: "{}" }] } }] },
		{ events: [{ ...accepted, data: { ...accepted.data, attachments: [] } }, final, done] },
		{ requests: 4 },
		{ observedModels: [] },
		{ observedModels: ["claude-sonnet-5-5"] },
	]) assert.throws(() => module.evaluateQ03Evidence({ ...evidence, ...changed }), { code: "invalid_request" });
}

const operators: readonly MutationOperator[] = [
	{ name: "skip-provider", pattern: /message\.provider !== "anthropic-subscription"/g, replace: () => "false" },
	{ name: "skip-model", pattern: /message\.model !== "claude-opus-5-5"/g, replace: () => "false" },
	{ name: "skip-response-match", pattern: /return text === finalText;/g, replace: () => "return true;" },
	{ name: "skip-answer", pattern: /if \(!validQ03Answer\(answer\)\) refuse\(\);/g, replace: () => "void answer;" },
	{ name: "skip-error", pattern: /if \(turn\.some\(\(event\) => event\.type === "error" && event\.conv === "main"\)\) refuse\(\);/g, replace: () => "void turn;" },
	{ name: "skip-read-order", pattern: /index > start\.index/g, replace: () => "true" },
	{ name: "skip-budget", pattern: /input\.requests > 3/g, replace: () => "false" },
	{ name: "skip-attachments", pattern: /attached\.length !== input\.ids\.length \|\| input\.ids\.some\(\(id\) => !attached\.includes\(id\)\)/g, replace: () => "false" },
];

test("Q03 real-evidence checks detect seeded source mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-evidence.ts", import.meta.url)).text();
	const policy = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-policy.ts", import.meta.url)).text();
	guard(await load(source, policy));
	const candidates = enumerateMutants([{ file, anchor: "export function evaluateQ03Evidence" }], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 6);
	expect(sample).toHaveLength(6);
	const results = [];
	for (const mutant of sample) {
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		let killed = false;
		try { guard(await load(lines.join("\n"), policy)); }
		catch (error) {
			if (!(error instanceof AssertionError)) throw error;
			killed = true;
		}
		results.push({ id: mutant.id, killed });
	}
	console.log("Q03_EVIDENCE_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});
