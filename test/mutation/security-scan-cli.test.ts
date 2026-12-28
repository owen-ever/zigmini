import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enumerateMutants, RELATIONAL_FLIP, runControl, runMutant, sampleMutants,
	type GuardSpec, type Mutant, type MutantResult,
	overBudget,
} from "../fixtures/mutation.ts";
import { MUTATION_REGIONS, ROOT } from "../unit/security-scan-cli.guards.ts";

const SPEC: GuardSpec = {
	module: join(ROOT, "test/unit/security-scan-cli.guards.ts"),
	guards: ["GUARDS", "BASELINE_GUARDS", "FILE_GUARDS", "PROBE_GUARDS", "CLI_ALLOW_GUARDS", "REPORT_GUARDS", "SYNC_GUARDS"],
	copy: ["src/cli/scan.ts", "src/security", "src/security-allow.ts", "src/runtime/paths.ts",
		"src/security/secret-rules.ts", "src/security/secret-scan.rules.json", "src/security/secret-scan.allow.json"],
	// Bug 299: the unmutated child (bun start, importing src/security and the rule files, seven guard groups) takes about
	// 1.1 s on this Mac, over a tenth of the 10 s default, so the control check refused every run. The per-mutant limit
	// must be ten times an ordinary run (runControl); 30 s keeps that ratio, as release-publish does.
	timeoutMs: 30_000,
};
const EQUIVALENT: Readonly<Record<string, string>> = {
	"src/security/revision-probe.ts#statement-deletion#0#return false;":
		"the last statement of active() in probeRevision; every caller reads active() only as a condition (`!active()`, `if (active())`), so the undefined it returns without the statement is falsy like false, and expired() has already run",
};

type Critical = readonly [name: string, matches: (mutant: Mutant) => boolean];
const on = (operator: string, before = ""): Critical => [before === "" ? operator : `${operator} on ${before}`, (mutant) => mutant.operator === operator && mutant.before.includes(before)];
/** The mutants every run takes, whatever the seed. */
const CRITICAL: readonly Critical[] = [
	on("equality-flip", 'freshness !== "verified"'), on("equality-flip", "options.baselineFlag !=="), on("equality-flip", "env.ZGW_SECURITY_BASELINE_FILE !=="),
	on("permission-change", "entry.mode"), on("negation-removal", "privateFile(opened"), on("exit-code-change", 'result.error === "empty"'),
	on("relational-flip", "input.revision > file.revision"), on("relational-flip", "clock.now() - started < budget()"),
	on("negation-removal", "const offline = !connected"), on("equality-flip", 'throw new ScanError(error.code === "ENOENT"'),
	on("statement-deletion", 'if (!(error instanceof Error) || !("code" in error)) throw error;'), on("logical-flip", '|| !("baselineId" in input)'),
	on("repo-allow-bypass"), on("redaction-bypass"), on("out-overwrite"), on("negation-removal", "didScan: !options.syncHashes"),
	on("sync-prune-invert"), on("sync-length-change"), on("probe-budget-revert"), on("probe-code-filter-bypass"),
];

test("scan CLI guards kill a fresh seeded sample of argument and exit-code mutations", async () => {
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 31);
	// Bug 381 added two critical operators (25 critical mutants); the sample keeps room for seeded non-critical ones.
	const count = Number(process.env.ZGW_MUTATION_COUNT ?? 32);
	const candidates = enumerateMutants(MUTATION_REGIONS, [
		RELATIONAL_FLIP,
		{ name: "exit-code-change", pattern: /return 2;|return 0;|error\.exitCode|\? 3 : 2/g,
			replace: (value) => value === "return 2;" ? "return 3;" : value === "return 0;" ? "return 1;" : value === "? 3 : 2" ? "? 2 : 3" : "2" },
		{ name: "permission-change", pattern: /0o600/g, replace: () => "0o644" },
		{ name: "repo-allow-bypass", pattern: /baseline\.file\?\.allow \?\? \[\]/g, replace: () => "[]" },
		{ name: "redaction-bypass", pattern: /file: redactScanLocation\(finding\.file, result\.redaction\)/g,
			replace: () => "file: finding.file" },
		{ name: "out-overwrite", pattern: /flag: "wx"/g, replace: () => 'flag: "w"' },
		{ name: "sync-prune-invert", pattern: /options\.prune \? \[\] : existing/g, replace: () => "options.prune ? existing : []" },
		{ name: "sync-length-change", pattern: /length < 8|length < 10/g,
			replace: (value) => value === "length < 8" ? "length < 7" : "length < 9" },
		// Bug 381: back to one second for the answer of a gateway that took the connection, and raw error text in the trace.
		{ name: "probe-budget-revert", pattern: /connected \? ANSWER_MS : CONNECT_MS/g, replace: () => "CONNECT_MS" },
		{ name: "probe-code-filter-bypass", pattern: /\/\^\[A-Z\]\[A-Z0-9_\]\{0,31\}\$\/\.test\(code\)/g, replace: () => "true" },
	]).filter(({ id }) => !(id in EQUIVALENT));
	// Bug 752: every entry names code that must be mutated on every seed; one that matches nothing used to drop out unnoticed.
	const lost = CRITICAL.filter(([, matches]) => !candidates.some(matches)).map(([name]) => name);
	if (lost.length > 0) throw new Error(`mutation_critical_target_missing:${lost.join(",")}`);
	const critical = candidates.filter((mutant) => CRITICAL.some(([, matches]) => matches(mutant)));
	expect(critical.length).toBeGreaterThan(0);
	expect(count).toBeGreaterThanOrEqual(critical.length);
	const criticalIds = new Set(critical.map(({ id }) => id));
	const sample = [...critical, ...sampleMutants(candidates.filter(({ id }) => !criticalIds.has(id)), seed, count - critical.length)];
	expect(sample.length).toBeGreaterThan(0);
	console.log(`MUTATION_SEED seed=${seed} sample=${sample.length} candidates=${candidates.length} excluded=${Object.keys(EQUIVALENT).length}`);
	const first = sample[0];
	if (!first) throw new Error("scan_cli_mutation_sample_empty");
	const started = performance.now();
	const control = await runControl(first, SPEC);
	const results: MutantResult[] = [];
	for (const mutant of sample) {
		if (overBudget(started, 240_000)) throw new Error("scan_cli_mutation_budget_exceeded");
		const result = await runMutant(mutant, SPEC);
		results.push(result);
		console.log(`MUTANT ${JSON.stringify(result)}`);
	}
	const survivors = results.filter(({ killedBy }) => killedBy === null);
	const ms = Math.round(performance.now() - started);
	console.log(`MUTATION_RESULT seed=${seed} killed=${results.length - survivors.length}/${results.length} ms=${ms}`);
	const directory = process.env.ZGW_MUTATION_EVIDENCE_DIR ?? join(ROOT, ".omo/evidence/mutation");
	mkdirSync(directory, { recursive: true });
	const file = join(directory, `${new Date().toISOString().replaceAll(":", "")}-security-scan-cli-seed${seed}.json`);
	writeFileSync(file, `${JSON.stringify({ target: "src/cli/scan.ts", seed, count, candidates: candidates.length,
		excluded: EQUIVALENT, control, ms, results, survivors: survivors.map(({ id }) => id) }, null, 2)}\n`);
	console.log(`MUTATION_EVIDENCE ${file.replace(process.env.HOME ?? "\0", "~")}`);
	expect(survivors.map(({ id }) => id)).toEqual([]);
}, 300_000);
