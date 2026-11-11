import { expect, test } from "bun:test";
import { strict as assert, AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { enumerateMutants, sampleMutants, type MutationOperator } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/live-q03-host-network.ts";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
console.log(`MUTATION_SEED seed=${seed}`);
type HostNetwork = typeof import("../fixtures/attachments/runtime/live-q03-host-network.ts");

async function load(source: string, policySource: string): Promise<HostNetwork> {
	const transpiler = new Bun.Transpiler({ loader: "ts", target: "bun" });
	const policy = `data:application/javascript;base64,${Buffer.from(transpiler.transformSync(policySource)).toString("base64")}`;
	const linked = source.replace('"./live-q03-policy.ts"', JSON.stringify(policy));
	assert.notEqual(linked, source);
	return import(`data:application/javascript;base64,${Buffer.from(transpiler.transformSync(linked)).toString("base64")}`);
}

function guard(module: HostNetwork): void {
	const root = realpathSync(tmpdir());
	const profile = module.q03HostNetworkProfile(root, 15379);
	assert.ok(profile.includes("(deny network-outbound)"));
	assert.ok(profile.includes('(remote ip "localhost:15379")'));
	assert.ok(profile.includes(`(remote unix-socket (subpath ${JSON.stringify(root)}))`));
	assert.equal(profile.includes("localhost:*"), false);
	for (const invalid of [0, -1, 65536, 1.5, Number.NaN]) {
		assert.throws(() => module.q03HostNetworkProfile(root, invalid));
	}
	assert.throws(() => module.q03HostNetworkProfile("/", 15379));
	assert.throws(() => module.q03HostNetworkProfile("relative", 15379));
}

test("Q03 host network policy detects seeded source mutations", async () => {
	const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-host-network.ts", import.meta.url)).text();
	const policy = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-policy.ts", import.meta.url)).text();
	guard(await load(source, policy));
	const operators: readonly MutationOperator[] = [
		{ name: "allow-outbound", pattern: /\(deny network-outbound\)/g, replace: () => "(allow network-outbound)" },
		{ name: "allow-all-loopback", pattern: /localhost:\$\{allowedTcpPort\}/g, replace: () => "localhost:*" },
		{ name: "allow-all-unix", pattern: /subpath \$\{JSON\.stringify\(canonical\)\}/g, replace: () => 'subpath "/"' },
	];
	const candidates = enumerateMutants([{ file, anchor: "export function q03HostNetworkProfile" }], operators)
		.filter((mutant) => operators.some((operator) => operator.name === mutant.operator));
	const sample = sampleMutants(candidates, seed, 3);
	expect(sample).toHaveLength(3);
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
	console.log("Q03_HOST_NETWORK_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
	expect(results.filter((result) => !result.killed)).toEqual([]);
});
