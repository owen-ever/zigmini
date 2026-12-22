import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type Mutant, type MutantResult, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";

// Web onboarding todo 5: one sentinel per branch of the auth_rpc install probe (src/engine/install.ts). The auth-rpc guards of
// the packaging suite must kill every sampled mutant of the provider list check, the login cancel and the final proof.
const SPEC: GuardSpec = { module: join(import.meta.dir, "../unit/agent-tool-packaging.guards.ts"), only: "auth-rpc", copy: ["src", "scripts/package-shape.ts", "host/omo-check/patches"] };

const EQUIVALENT: Record<string, string> = {};

const CANDIDATES = enumerateMutants([{ file: "src/engine/install.ts", anchor: "async auth_rpc(" }], [
	{ name: "provider-list-session-drop", pattern: /"get_auth_providers", \{ sessionId \}/g, replace: () => '"get_auth_providers", {}' },
	{ name: "login-cancel-drop", pattern: /await command\("login_cancel", .*\);/g, replace: () => "void 0;" },
	{ name: "probe-provider-change", pattern: /"zgw-probe-none"/g, replace: () => '"anthropic-subscription"' },
]).filter((mutant) => !(mutant.id in EQUIVALENT));

const BRANCHES: Readonly<Record<string, (mutant: Mutant) => boolean>> = {
	"provider-list": (mutant) => mutant.before.includes("providers"),
	"login-cancel": (mutant) => mutant.before.includes("login_cancel"),
	"proof": (mutant) => mutant.before.trim() === "return true;",
};

const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
const count = Number(process.env.ZGW_MUTATION_COUNT ?? 8);
if (!Number.isInteger(count) || count < 1 || count > 60) throw new Error("mutation_count_must_be_1_to_60");

for (const [branch, owns] of Object.entries(BRANCHES)) {
	test(`auth_rpc probe guards kill a fresh seeded sample of ${branch} mutants`, async () => {
		const candidates = CANDIDATES.filter(owns);
		expect(candidates.length).toBeGreaterThan(0);
		const sample = sampleMutants(candidates, seed, count);
		console.log(`MUTATION_SEED seed=${seed} branch=${branch} sample=${sample.length} candidates=${candidates.length}`);
		const started = performance.now();
		await runControl(sample[0]!, SPEC);
		const results: MutantResult[] = [];
		for (const mutant of sample) {
			if (overBudget(started, 240_000)) throw new Error(`mutation_budget_exceeded:${seed}`);
			const result = await runMutant(mutant, SPEC);
			results.push(result);
			console.log(`MUTANT ${JSON.stringify(result)}`);
		}
		const survivors = results.filter((result) => result.killedBy === null);
		const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
		mkdirSync(dir, { recursive: true });
		const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-engine-auth-rpc-probe-${branch}-seed${seed}.json`);
		writeFileSync(file, `${JSON.stringify({ target: `web onboarding todo 5 auth_rpc install probe: ${branch}`, seed, count, candidates: candidates.length, excluded: EQUIVALENT, results, survivors: survivors.map((result) => result.id) }, null, 2)}\n`);
		console.log(`MUTATION_RESULT seed=${seed} branch=${branch} killed=${results.length - survivors.length}/${results.length}`);
		console.log(`MUTATION_EVIDENCE ${file}`);
		expect(survivors.map((result) => result.id)).toEqual([]);
	}, 300_000);
}
