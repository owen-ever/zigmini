import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";

// Mutation guard tests for the CI workflow (plan npm-distribution Todo 29, improvement 47). Each guard takes the path of a
// workflow file so the mutation run can check a mutated copy. They pin what protects the GitHub Actions free minutes:
// no dev trigger, the mutation job only on a manual run with the input on, a commit-SHA seed, and the time limits.

export const ROOT = join(import.meta.dir, "..", "..");
export const CI_FILE = ".github/workflows/ci.yml";
export const MUTATION_IF = "github.event_name == 'workflow_dispatch' && inputs.mutation == true";
export const SEED_STEP = "Derive the mutation seed from the commit SHA";
export const PACK_STEP = "Check the npm package file list";

/** Line ranges of ci.yml this todo owns: from the line starting with `from` up to (not including) the line starting with `to`. */
export const MUTATION_REGIONS: readonly { file: string; from: string; to?: string }[] = [
	{ file: CI_FILE, from: "on:", to: "concurrency:" },
	{ file: CI_FILE, from: "  unit:", to: "  contract:" },
	{ file: CI_FILE, from: "  mutation:" },
];

type Step = { name?: string; uses?: string; run?: string; with?: unknown };
type Job = { if?: string; "runs-on"?: string; "timeout-minutes"?: number; steps?: Step[]; env?: unknown };
type Workflow = { on: Record<string, unknown>; jobs: Record<string, Job> };

export function loadWorkflow(path: string): Workflow {
	const parsed = Bun.YAML.parse(readFileSync(path, "utf8")) as Workflow | null;
	ok(parsed && typeof parsed.on === "object" && parsed.on !== null && typeof parsed.jobs === "object", "workflow has on and jobs");
	return parsed;
}

const describeStep = (step: Step) => step.uses ? `uses ${step.uses}` : `${step.name ? `${step.name}: ` : ""}run ${step.run}`;

/** Runs the seed step's shell exactly as the runner would and returns what it appended to $GITHUB_ENV. */
export function runSeedStep(script: string, sha: string): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-ci-seed-"));
	try {
		const envFile = join(dir, "github_env");
		const run = spawnSync("bash", ["-e", "-c", script], { env: { PATH: "/usr/bin:/bin", GITHUB_SHA: sha, GITHUB_ENV: envFile }, encoding: "utf8", timeout: 10_000 });
		strictEqual(run.status, 0, `seed step failed: ${run.stderr}`);
		return readFileSync(envFile, "utf8");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<string>[] = [
	{
		name: "triggers are main push, main PR and manual run only (no dev push, no schedule)",
		run: (path) => {
			const { on } = loadWorkflow(path);
			deepStrictEqual(Object.keys(on).sort(), ["pull_request", "push", "workflow_dispatch"]);
			deepStrictEqual(on.push, { branches: ["main"] });
			deepStrictEqual(on.pull_request, { branches: ["main"] });
		},
	},
	{
		name: "the manual run has one boolean input mutation that is off by default",
		run: (path) => {
			const dispatch = loadWorkflow(path).on.workflow_dispatch as { inputs?: Record<string, { type?: string; default?: unknown; description?: unknown }> } | null;
			ok(dispatch?.inputs, "workflow_dispatch has inputs");
			deepStrictEqual(Object.keys(dispatch.inputs), ["mutation"]);
			const input = dispatch.inputs.mutation!;
			strictEqual(input.type, "boolean");
			strictEqual(input.default, false);
			ok(typeof input.description === "string" && input.description.length > 0, "mutation input has a description");
		},
	},
	{
		name: "jobs are unit, contract, android (automatic, unchanged limits) and mutation",
		run: (path) => {
			const { jobs } = loadWorkflow(path);
			deepStrictEqual(Object.keys(jobs).sort(), ["android", "contract", "mutation", "unit"]);
			for (const [name, minutes] of [["unit", 15], ["contract", 30], ["android", 30]] as const) {
				strictEqual(jobs[name]!.if, undefined, `${name} runs on every trigger`);
				strictEqual(jobs[name]!["timeout-minutes"], minutes, `${name} timeout`);
			}
		},
	},
	{
		name: "the mutation job runs only on a manual run with the input on, within 15 minutes, with the default count",
		run: (path) => {
			const job = loadWorkflow(path).jobs.mutation!;
			strictEqual(job.if, MUTATION_IF);
			strictEqual(job["runs-on"], "ubuntu-latest");
			strictEqual(job["timeout-minutes"], 15);
			strictEqual(job.env, undefined, "no job-level env (ZGW_MUTATION_COUNT keeps each test's default)");
			deepStrictEqual((job.steps ?? []).map(describeStep), [
				"uses actions/checkout@v4",
				"uses oven-sh/setup-bun@v2",
				"run bun install --frozen-lockfile",
				`${SEED_STEP}: run echo "ZGW_MUTATION_SEED=$((16#\${GITHUB_SHA:0:8}))" >> "$GITHUB_ENV"`,
				"run bun run test:mutation --all",
			]);
		},
	},
	{
		name: "the seed is the first 8 hex digits of the commit SHA as a decimal number",
		run: (path) => {
			const step = (loadWorkflow(path).jobs.mutation?.steps ?? []).find((s) => s.name === SEED_STEP);
			ok(step?.run, "seed step exists");
			for (const sha of ["0a1b2c3d4e5f60718293a4b5c6d7e8f901234567", "ffffffff00000000000000000000000000000000", "1234abcd99999999999999999999999999999999"]) {
				strictEqual(runSeedStep(step.run, sha), `ZGW_MUTATION_SEED=${Number.parseInt(sha.slice(0, 8), 16)}\n`);
			}
		},
	},
	{
		name: "the unit job checks the npm pack file list before the unit tests",
		run: (path) => {
			const job = loadWorkflow(path).jobs.unit!;
			strictEqual(job["runs-on"], "ubuntu-latest");
			deepStrictEqual((job.steps ?? []).map(describeStep), [
				"uses actions/checkout@v4",
				"uses oven-sh/setup-bun@v2",
				"run bun install --frozen-lockfile",
				"run bun run typecheck",
				`${PACK_STEP}: run bun test test/unit/package-shape.test.ts`,
				"run bun scripts/test-split.ts unit",
			]);
		},
	},
];
