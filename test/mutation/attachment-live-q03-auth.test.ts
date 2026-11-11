import { expect, test } from "bun:test";
import { strict as assert, AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { enumerateMutants, RELATIONAL_FLIP, sampleMutants } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/live-q03-auth.ts";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);
const now = 2_000_000;
const slot = { name: "one", access: "synthetic-access", refresh: "synthetic-refresh", expires: now + 900_001 };
const credential = {
	type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed",
	expires: 4_102_444_800_000, accounts: [slot],
};
type Auth = typeof import("../fixtures/attachments/runtime/live-q03-auth.ts");

async function load(authSource: string, policySource: string): Promise<Auth> {
	const transpiler = new Bun.Transpiler({ loader: "ts", target: "bun" });
	const policy = `data:application/javascript;base64,${Buffer.from(transpiler.transformSync(policySource)).toString("base64")}`;
	const linked = authSource.replace('"./live-q03-policy.ts"', JSON.stringify(policy));
	assert.notEqual(linked, authSource);
	const js = transpiler.transformSync(linked);
	return import(`data:application/javascript;base64,${Buffer.from(js).toString("base64")}`);
}

function guard(module: Auth): void {
	assert.doesNotThrow(() => assert.equal(module.isolateQ03Credential(credential, now).pinned, "one"));
	assert.doesNotThrow(() => assert.equal(module.isolateQ03Credential({
		...credential, accounts: [{ ...slot, blockedUntil: now, modelBlocks: {} }],
	}, now).accounts.length, 1));
	for (const changed of [
		{ expires: now }, { expires: now + 900_000 }, { blockedUntil: now + 1 },
		{ blockReason: "auth_error" }, { modelBlocks: { opus: now + 1 } },
	]) assert.throws(() => module.isolateQ03Credential({ ...credential, accounts: [{ ...slot, ...changed }] }, now));
	assert.throws(() => module.isolateQ03Credential({ ...credential, accounts: [slot, { ...slot, name: "two" }] }, now));
}

test("Q03 account isolation detects seeded source mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-auth.ts", import.meta.url)).text();
	const policy = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-policy.ts", import.meta.url)).text();
	guard(await load(source, policy));
	const candidates = enumerateMutants([
		{ file, anchor: 'if (value.blockReason === "auth_error")', lines: 1 },
		{ file, anchor: "if (value.blockedUntil !== undefined", lines: 1 },
		{ file, anchor: "if (value.modelBlocks !== undefined", lines: 1 },
		{ file, anchor: 'typeof value.expires === "number"', lines: 1 },
		{ file, anchor: "const selected = pinned === undefined", lines: 1 },
	], [RELATIONAL_FLIP]).filter((mutant) => ["equality-flip", "logical-flip", "relational-flip"].includes(mutant.operator));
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
	console.log("Q03_AUTH_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});
