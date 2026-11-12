import { expect, test } from "bun:test";
import { strict as assert, AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { enumerateMutants, sampleMutants, type MutationOperator } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/live-q03-tool-guard.ts";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
type Guard = typeof import("../fixtures/attachments/runtime/live-q03-tool-guard.ts");
type Decision = { block: true; reason: string } | undefined;

async function load(source: string): Promise<Guard> {
	const js = new Bun.Transpiler({ loader: "ts", target: "bun" }).transformSync(source);
	return import(`data:application/javascript;base64,${Buffer.from(js).toString("base64")}`);
}

function guard(module: Guard): void {
	let handler: ((event: { readonly toolName: string }) => Decision) | undefined;
	let status: unknown;
	module.default({
		on(_event, callback) { handler = callback; },
		rpc: { handle(name, callback) { assert.equal(name, "q03.tool-guard"); status = callback(); } },
	});
	assert.deepEqual(status, { allowed: "zgw_attachment_read" });
	assert.notEqual(handler, undefined);
	if (!handler) throw new Error("guard_handler_missing");
	assert.equal(handler({ toolName: "zgw_attachment_read" }), undefined);
	assert.equal(handler({ toolName: "bash" })?.block, true);
}

test("Q03 host tool guard detects seeded source mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-tool-guard.ts", import.meta.url)).text();
	guard(await load(source));
	const alternateName: MutationOperator = {
		name: "wrong-attachment-tool", pattern: /"zgw_attachment_read"/g, replace: () => '"zgw_other"',
	};
	const candidates = enumerateMutants([{ file, anchor: "export default function q03ToolGuard" }], [alternateName])
		.filter((mutant) => ["equality-flip", "wrong-attachment-tool"].includes(mutant.operator));
	const sample = sampleMutants(candidates, seed, 2);
	expect(sample).toHaveLength(2);
	const results = [];
	for (const mutant of sample) {
		const lines = source.split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		lines[mutant.line - 1] = mutant.after;
		let killed = false;
		try { guard(await load(lines.join("\n"))); }
		catch (error) {
			if (!(error instanceof AssertionError)) throw error;
			killed = true;
		}
		results.push({ id: mutant.id, killed });
	}
	console.log("Q03_TOOL_GUARD_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});
