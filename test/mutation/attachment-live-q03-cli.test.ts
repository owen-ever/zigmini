import { expect, test } from "bun:test";
import { strict as assert, AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { enumerateMutants, sampleMutants } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/live-q03-cli.ts";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);
type Cli = typeof import("../fixtures/attachments/runtime/live-q03-cli.ts");

async function load(source: string): Promise<Cli> {
	const js = new Bun.Transpiler({ loader: "ts", target: "bun" }).transformSync(source);
	return import(`data:application/javascript;base64,${Buffer.from(js).toString("base64")}`);
}

function guard(module: Cli): void {
	assert.equal(module.configuredQ03Arguments(["--scenario", "Q03", "--provider", "configured"]), true);
	assert.equal(module.configuredQ03Arguments(["--provider", "configured", "--scenario", "Q03"]), true);
	for (const args of [
		[], ["--scenario", "Q01", "--provider", "configured"], ["--scenario", "Q03", "--provider", "anthropic"],
		["--scenario", "Q03,Q01", "--provider", "configured"], ["--scenario", "Q03", "--provider", "configured", "--extra"],
		["--provider", "configured", "--scenario", "Q01"], ["--provider", "anthropic", "--scenario", "Q03"],
		["--other", "configured", "--scenario", "Q03"], ["--provider", "configured", "--other", "Q03"],
		["--scenario", "Q03", "--other", "configured"], ["--other", "Q03", "--provider", "configured"],
	]) assert.equal(module.configuredQ03Arguments(args), false);
	assert.equal(module.configuredQ03Mode(["--scenario", "Q03", "--provider", "configured"]), "blocked");
	assert.equal(module.configuredQ03Mode(["--scenario", "Q03", "--provider", "configured", "--transport", "sdk-isolated"]), "sdk-isolated");
	for (const args of [
		["--scenario", "Q03", "--provider", "configured", "--transport", "live"],
		["--scenario", "Q03", "--provider", "configured", "--other", "sdk-isolated"],
		["--scenario", "Q01", "--provider", "configured", "--transport", "sdk-isolated"],
		["--scenario", "Q03", "--provider", "configured", "--transport", "sdk-isolated", "--extra"],
	]) assert.equal(module.configuredQ03Mode(args), undefined);
}

test("Q03 configured CLI restriction detects seeded source mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-cli.ts", import.meta.url)).text();
	guard(await load(source));
	const candidates = enumerateMutants([
		{ file, anchor: "function base" }, { file, anchor: "export function configuredQ03Mode" },
	])
		.filter((mutant) => ["equality-flip", "logical-flip"].includes(mutant.operator));
	const sample = sampleMutants(candidates, seed, 6);
	expect(sample).toHaveLength(6);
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
	console.log("Q03_CLI_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});
