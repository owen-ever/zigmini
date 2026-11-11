import { expect, test } from "bun:test";
import { strict as assert, AssertionError } from "node:assert";
import { createHash, randomInt } from "node:crypto";
import { enumerateMutants, sampleMutants, type MutationOperator } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/live-q03-coverage.ts";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);
const docs = [
	{ id: "one", sha256: "a".repeat(64), pages: 4 },
	{ id: "two", sha256: "b".repeat(64), pages: 1 },
	{ id: "three", sha256: "c".repeat(64), pages: 1 },
] as const;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
function pair(doc: typeof docs[number], pages: number[]) {
	const call = `${doc.id}-${pages.join("-")}`;
	const images = pages.map((page) => `${doc.id}-page-${page}`);
	return {
		start: { type: "tool_execution_start", sessionId: "session", toolName: "zgw_attachment_read", toolCallId: call, args: { attachmentId: doc.id, view: "pages" } },
		end: { type: "tool_execution_end", sessionId: "session", toolName: "zgw_attachment_read", toolCallId: call, isError: false,
			result: { details: { attachmentId: doc.id, originalSha256: doc.sha256, view: "pages", truncated: false,
				coverage: { totalPages: doc.pages, pages: pages.map((page) => ({ page, representation: "rendered-image" })) } },
			content: images.map((value) => ({ type: "image", mimeType: "image/png", data: Buffer.from(value).toString("base64") })) } },
		hashes: images.map(hash),
	};
}
const pairs = [pair(docs[0], [1, 2]), pair(docs[0], [3, 4]), pair(docs[1], [1]), pair(docs[2], [1])] as const;
const native = pairs.flatMap((item) => [item.start, item.end]);
const images = pairs.flatMap((item) => item.hashes);
type Coverage = typeof import("../fixtures/attachments/runtime/live-q03-coverage.ts");

async function load(source: string, policySource: string): Promise<Coverage> {
	const transpiler = new Bun.Transpiler({ loader: "ts", target: "bun" });
	const policy = `data:application/javascript;base64,${Buffer.from(transpiler.transformSync(policySource)).toString("base64")}`;
	const linked = source.replace('"./live-q03-policy.ts"', JSON.stringify(policy));
	assert.notEqual(linked, source);
	return import(`data:application/javascript;base64,${Buffer.from(transpiler.transformSync(linked)).toString("base64")}`);
}

function guard(module: Coverage): void {
	assert.doesNotThrow(() => assert.deepEqual(module.verifyQ03PageCoverage(native, docs, "session", images), { documents: 3, pages: 6 }));
	const detail = pairs[0].end.result.details;
	const invalid = [
		{ events: native.slice(2), docs, images },
		{ events: native, docs, images: images.slice(1) },
		{ events: native, docs: [{ ...docs[0], sha256: "d".repeat(64) }, ...docs.slice(1)], images },
		{ events: [{ ...pairs[0].start, args: { attachmentId: "one", view: "text" } }, ...native.slice(1)], docs, images },
		{ events: [pairs[0].start, { ...pairs[0].end, isError: true }, ...native.slice(2)], docs, images },
		{ events: [pairs[0].start, { ...pairs[0].end, result: { ...pairs[0].end.result, details: { ...detail, view: "text" } } }, ...native.slice(2)], docs, images },
		{ events: [pairs[0].start, { ...pairs[0].end, result: { ...pairs[0].end.result, details: { ...detail, coverage: { ...detail.coverage, totalPages: 5 } } } }, ...native.slice(2)], docs, images },
	];
	for (const row of invalid) {
		assert.throws(() => module.verifyQ03PageCoverage(row.events, row.docs, "session", row.images), { code: "invalid_request" });
	}
}

const operators: readonly MutationOperator[] = [
	{ name: "skip-digest", pattern: /details\.originalSha256 !== document\.sha256/g, replace: () => "false" },
	{ name: "skip-view", pattern: /details\.view !== "pages"/g, replace: () => "false" },
	{ name: "skip-total", pattern: /details\.coverage\.totalPages !== document\.pages/g, replace: () => "false" },
	{ name: "skip-forward", pattern: /!forwarded\.has\(createHash\("sha256"\)\.update\(bytes\)\.digest\("hex"\)\)/g, replace: () => "false" },
	{ name: "skip-complete", pattern: /if \(seen\.size !== document\.pages\) refuse\(\);/g, replace: () => "void seen;" },
	{ name: "skip-error", pattern: /end\.isError !== false/g, replace: () => "false" },
	{ name: "skip-start-view", pattern: /start\.args\.view !== "pages"/g, replace: () => "false" },
];

test("Q03 full page coverage detects seeded source mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-coverage.ts", import.meta.url)).text();
	const policy = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-policy.ts", import.meta.url)).text();
	guard(await load(source, policy));
	const candidates = enumerateMutants([{ file, anchor: "export function verifyQ03PageCoverage" }], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 5);
	expect(sample).toHaveLength(5);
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
	console.log("Q03_COVERAGE_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});
