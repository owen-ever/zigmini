import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, type GuardSpec, type MutantResult, type MutationRegion, RELATIONAL_FLIP, runControl, runMutant, sampleMutants, overBudget } from "../fixtures/mutation.ts";

// Local only (bun run test:mutation agent-skill-sdk-readiness, before a dev merge); not part of test:all or CI. ZGW_MUTATION_SEED replays a
// run. Final-wave finding F4-B3 (work 8a5b5044): a skill whose texts import an SDK root a registered agent never gets is missing_sdk, not
// ready. Mutants change one line of that rule: the SDK roots and tools of a requirement (src/agent/skill-requirements.ts), the state, the
// warning, the prompt and the launch packages (host/omo-bridge/agent-control.ts), the Hub's coded notice (src/hub.ts) and the editor's
// can't-run line and plain-words notice (web/agents.js). A server mutant is killed by the F4-B3 guards of agent-isolation-t05 or t19; a web
// mutant by the F4-B3 guard of agent-isolation-t26-web. The Android side has its own JVM run (AgentWarningNoticeMutationTest).
const CONTROL = "host/omo-bridge/agent-control.ts", REQUIREMENTS = "src/agent/skill-requirements.ts";
const SERVER_REGIONS: readonly MutationRegion[] = [
	{ file: REQUIREMENTS, anchor: "export function unapprovedSdkRoots(" },
	{ file: REQUIREMENTS, anchor: "const sdk = [...new Set([...text.matchAll(", lines: 2 },
	{ file: REQUIREMENTS, anchor: "for (const root of sdk) {", lines: 5 },
	{ file: CONTROL, anchor: "if (unapprovedSdkRoots(binding.requirement).length > 0) return \"missing_sdk\";", lines: 1 },
	{ file: CONTROL, anchor: "if (unapprovedSdkRoots(binding.requirement).length > 0) warn(", lines: 1 },
	{ file: CONTROL, anchor: "const selected = [...[...skillManifest?.bindings.values() ?? []]", lines: 2 },
	// F2 B1-r3: a warning is a startup one (in the open list, no live notice) only while session_start runs.
	{ file: CONTROL, anchor: "if (starting > 0) startupWarnings.push(", lines: 1 },
	{ file: CONTROL, anchor: "pi.rpc.emit(\"zgw.agent_warning\", { ...data, message, startup: starting > 0 });", lines: 1 },
	{ file: "src/hub.ts", anchor: "export function agentWarningNotice(" },
	{ file: "src/hub.ts", anchor: "} else if (event.name === AGENT_WARNING_EVENT) {", lines: 3 },
];
const WEB_REGIONS: readonly MutationRegion[] = [
	{ file: "web/agents.js", anchor: "export function agentWarningText(" },
	{ file: "web/agents.js", anchor: "const missingSdk = skills.items.filter(", lines: 2 },
	{ file: "web/agents.js", anchor: "const sdk = names.filter((name) => runtime.missingSdk.includes(name));", lines: 4 },
];
const COPY = ["src", "host/omo-bridge", "assets", "test/fixtures"];
const T05: GuardSpec = { module: join(import.meta.dir, "../unit/agent-isolation-t05.guards.ts"), only: "F4-B3", copy: COPY, timeoutMs: 60_000 };
const T19: GuardSpec = { module: join(import.meta.dir, "../unit/agent-isolation-t19.guards.ts"), only: "F4-B3", copy: COPY, timeoutMs: 60_000 };
const WEB: GuardSpec = { module: join(import.meta.dir, "../unit/agent-isolation-t26-web.guards.ts"), only: "F4-B3", copy: ["web"], timeoutMs: 60_000 };
/** Mutants that cannot change behavior, with the reason. A surviving mutant not listed here fails the run. */
const EQUIVALENT: Record<string, string> = {};

/** A server mutant survives only when both server guard sets pass on it. */
async function runServer(mutant: Parameters<typeof runMutant>[0]): Promise<MutantResult> {
	const first = await runMutant(mutant, T05);
	return first.killedBy !== null ? first : runMutant(mutant, T19);
}

test("F4-B3 guards kill a fresh seeded sample of mutants of the missing_sdk readiness rule, its warning and its web text", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	const candidates = enumerateMutants([...SERVER_REGIONS, ...WEB_REGIONS], [RELATIONAL_FLIP]).filter((mutant) => !(mutant.id in EQUIVALENT));
	const sample = sampleMutants(candidates, seed, Number(process.env.ZGW_MUTATION_COUNT ?? 40));
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const web = sample.find((mutant) => mutant.file.startsWith("web/"));
	const server = sample.find((mutant) => !mutant.file.startsWith("web/"));
	if (web) await runControl(web, WEB);
	if (server) {
		await runControl(server, T05);
		await runControl(server, T19);
	}
	const started = performance.now();
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 1_200_000)) throw new Error(`mutation_budget_exceeded after ${results.length} mutants (seed ${seed})`);
		const result = mutant.file.startsWith("web/") ? await runMutant(mutant, WEB) : await runServer(mutant);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify({ file: result.file, line: result.line, operator: result.operator, before: result.before.trim(), after: result.after.trim(), killedBy: result.killedBy })}`);
	}
	const survivors = results.filter((result) => result.killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const dir = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(import.meta.dir, "../../.omo/evidence/mutation");
	mkdirSync(dir, { recursive: true });
	const file = join(dir, `${new Date().toISOString().replaceAll(":", "")}-agent-skill-sdk-readiness-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "F4-B3 missing_sdk readiness: skill-requirements.ts SDK roots and tools, agent-control.ts state/warning/prompt, hub.ts agentWarningNotice and its event, web/agents.js can't-run line and notice text",
		seed, candidates: candidates.length, sample: sample.length, excluded: EQUIVALENT, ms, results, survivors: survivors.map((survivor) => survivor.id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "", "~")}`);
	expect(survivors.map((survivor) => survivor.id)).toEqual([]);
}, 1_500_000);
