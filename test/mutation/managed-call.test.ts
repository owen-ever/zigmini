import { expect, test } from "bun:test";
import { join } from "node:path";
import { enumerateMutants, runControl, runMutant, sampleMutants, type MutantResult, overBudget } from "../fixtures/mutation.ts";
import { GUARDS } from "../unit/managed-call.guards.ts";

const gateway = "src/agent/managed-call.ts";
const bridge = "host/omo-bridge/managed-call.ts";
// Each bucket models an observable authentication defect. The fresh seed chooses
// one real source replacement per bucket, not random test input or a mock verdict.
const targets = [
	{ file: gateway, anchor: "request.method, request.route", match: /request\.method/g,
		values: ['""', '"POST"'], guard: "rejects tampered method" },
	{ file: gateway, anchor: "request.method, request.route", match: /request\.route/g,
		values: ['""', '"/ignored"'], guard: "rejects tampered route" },
	{ file: gateway, anchor: "request.method, request.route", match: /request\.operation/g,
		values: ['""', '"ignored"'], guard: "rejects tampered operation" },
	{ file: gateway, anchor: 'return createHash("sha256")', match: /createHash\("sha256"\)\.update\(body\)\.digest\("hex"\)/g,
		values: ['"0".repeat(64)', '"1".repeat(64)'], guard: "rejects tampered bytes including JSON whitespace" },
	{ file: gateway, anchor: "if (!timingSafeEqual", match: /!timingSafeEqual\(Buffer\.from\(mac, "hex"\), Buffer\.from\(proof\.mac, "hex"\)\)/g,
		values: ["false", 'mac.length !== proof.mac.length'], guard: "rejects another session secret" },
	{ file: gateway, anchor: "if (!binding.claimNonce", match: /!binding\.claimNonce\(proof\.nonce\)/g,
		values: ["false", 'proof.nonce.length === 0'], guard: "rejects consumed nonce while fresh retry preserves logical operation" },
	{ file: gateway, anchor: 'JSON.stringify(["zigmini.managed-call"', match: /IDENTITY_KEYS\.map\(key => binding\.identity\[key\]\)/g,
		values: ["[]", '["ignored"]'], guard: "rejects forged proof identity even when resolver now matches it" },
	{ file: gateway, anchor: "return IDENTITY_KEYS.every", match: /IDENTITY_KEYS\.every\(key => left\[key\] === right\[key\]\)/g,
		values: ["true", "left.role === right.role"], guard: "rejects changed trusted gatewayGeneration" },
	{ file: bridge, anchor: "if (manager !== context.nativeInstance", match: /manager !== context\.nativeInstance/g,
		values: ["false", "manager === undefined"], guard: "rejects foreign native instance with matching persisted IDs" },
	{ file: bridge, anchor: "if (current === null", match: /!sameManagedCallIdentity\(identity, current\)/g,
		values: ["false", "identity.role !== current.role"], guard: "rejects retired bridge identity even with live native manager" },
] as const;

test("managed-call watchers kill randomized source authentication defects", async () => {
	// Given: a new seed and bounded real source-change catalog covering both modules.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 32);
	const selected = targets.map((target, targetIndex) => {
		const candidates = enumerateMutants([{ file: target.file, anchor: target.anchor, lines: 1 }],
			target.values.map((value, index) => ({ name: `managed-${targetIndex}-${index}`, pattern: target.match, replace: () => value })))
			.filter(candidate => candidate.operator.startsWith("managed-"));
		expect(candidates).toHaveLength(2);
		const [mutant] = sampleMutants(candidates, seed ^ targetIndex, 1);
		if (!mutant) throw new Error("managed_mutation_sample_missing");
		return { mutant, guard: target.guard };
	});
	const spec = { module: join(import.meta.dir, "../unit/managed-call.guards.ts"),
		copy: [gateway, bridge], timeoutMs: 10000 };
	console.log(`MUTATION_SEED seed=${seed} sample=${selected.length} catalog=20 excluded=0`);
	const first = selected[0];
	if (!first) throw new Error("managed_mutation_control_missing");
	await runControl(first.mutant, spec);
	// When: apply one actual source mutation at a time and execute its behavioral watcher.
	const results: MutantResult[] = [];
	const start = performance.now();
	for (const { mutant, guard } of selected) {
		if (overBudget(start, 120000)) throw new Error("managed_mutation_budget_exceeded");
		results.push(await runMutant(mutant, { ...spec, only: guard }));
	}
	// Then: every mutant fails for its named behavioral assertion, not timeout/load failure.
	const survivors = results.filter(result => result.verdict !== "killed");
	const watchers = new Set(results.flatMap(result => {
		const guard = GUARDS.find(item => result.killedBy?.startsWith(`${item.name}:`));
		return guard ? [guard.name] : [];
	}));
	console.log(`MANAGED_MUTATION_JSON ${JSON.stringify({ seed, created: results.length, killed: results.length - survivors.length,
		survivors: survivors.length, equivalent: [], watchers: watchers.size, newCases: GUARDS.length + 1, results })}`);
	expect(survivors).toEqual([]);
	expect(watchers.size).toBe(targets.length);
	expect(watchers.size / (GUARDS.length + 1)).toBeGreaterThanOrEqual(0.2);
}, 180000);
