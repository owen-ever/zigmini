import { deepStrictEqual, rejects, strictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import type * as Live from "../fixtures/compaction-live.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { RELATIONAL_FLIP, type MutationOperator } from "../fixtures/mutation.ts";

type Modules = { readonly live: typeof Live };
export const ARGS = ["--provider", "chatgpt-subscription", "--max-dispatches", "6", "--max-queries", "6",
	"--deadline-ms", "360000", "--max-input-tokens", "120000", "--evidence-dir", "public-evidence"] as const;
export const options = (live: typeof Live) => live.parseLiveArgs(ARGS, "/tmp/public-candidate/node_modules/.bin/omo");

function driver(live: typeof Live, budget: Live.LiveBudget, answer = JSON.stringify(live.FACTS)) {
	let prompts = 0, compacts = 0, closes = 0, requests = 0;
	return {
		get counts() { return { prompts, compacts, closes, requests }; },
		async prompt() { prompts++; budget.dispatch(budget.options.provider); budget.query(); requests++; return prompts === 4 ? answer : "ACK"; },
		prepare: () => ({ summarizedFacts: [true, true, true, true], retainedFacts: [false, false, false, false], inputTokens: 100 }),
		async compact() { budget.dispatch(budget.options.provider); budget.query(); requests++; compacts++; },
		verify() {},
		async close() { closes++; },
	};
}
export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "explicit account selection refuses missing and ambiguous labels without default fallback", run({ live }) {
		const slots = [{ name: "default", displayName: "other" }, { name: "selected", displayName: "public-selected" }];
		strictEqual(live.selectLiveAccount(slots, "public-selected"), slots[1]);
		throws(() => live.selectLiveAccount(slots, "absent"), /account_label_not_unique/);
		throws(() => live.selectLiveAccount([...slots, { name: "public-selected" }], "public-selected"), /account_label_not_unique/);
	} },
	{ name: "arguments reject missing invalid duplicate and excessive budgets before admission", run({ live }) {
		// Given the complete finite CLI; when a boundary argument is invalid, then parsing fails.
		for (const [flag, max] of [["--max-dispatches", 6], ["--max-queries", 6], ["--deadline-ms", 360000], ["--max-input-tokens", 120000]] as const) {
			for (const value of ["0", "-1", "1.5", "NaN", "Infinity", `${max + 1}`]) {
				const args: string[] = [...ARGS]; args[args.indexOf(flag) + 1] = value;
				throws(() => live.parseLiveArgs(args, "candidate"));
			}
		}
		throws(() => live.parseLiveArgs(ARGS, undefined));
		throws(() => live.parseLiveArgs(ARGS.slice(0, -2), "candidate"));
		throws(() => live.parseLiveArgs([...ARGS, "--max-dispatches", "1"], "candidate"));
		throws(() => live.parseLiveArgs([...ARGS, "--other", "1"], "candidate"));
		const args: string[] = [...ARGS]; args[1] = "other-provider";
		throws(() => live.parseLiveArgs(args, "candidate"));
		strictEqual(options(live).maxDispatches, 6);
	} },
	{ name: "dispatch budget refuses the seventh native operation before it starts", run({ live }) {
		// Given six completed admissions; when another native dispatch is offered, then no counter advances.
		const budget = new live.LiveBudget(options(live), () => 0);
		for (let i = 0; i < 6; i++) budget.dispatch(budget.options.provider);
		throws(() => budget.dispatch(budget.options.provider), /dispatch_budget/);
		strictEqual(budget.dispatches, 6);
		throws(() => new live.LiveBudget(options(live), () => 0).dispatch("other-provider"), /provider_boundary/);
	} },
	{ name: "query budget refuses the seventh SDK or HTTP start before it starts", run({ live }) {
		// Given six starts; when a seventh is offered, then the underlying start cannot be admitted.
		const budget = new live.LiveBudget(options(live), () => 0);
		for (let i = 0; i < 6; i++) budget.query();
		throws(() => budget.query(), /query_budget/);
		strictEqual(budget.queries, 6);
	} },
	{ name: "wall and summary input boundaries are exact and deterministic", run({ live }) {
		// Given a controllable clock; when it reaches the wall, then even a first dispatch is refused.
		let now = 0;
		const budget = new live.LiveBudget(options(live), () => now);
		budget.input(0); budget.input(120000);
		for (const value of [-1, 120001, Number.NaN, Infinity]) throws(() => budget.input(value), /input_budget/);
		now = 359999; budget.check();
		now = 360000; throws(() => budget.dispatch(budget.options.provider), /wall_budget/);
		strictEqual(budget.dispatches, 0);
		now = 360001; throws(() => budget.check(), /wall_budget/);
	} },
	...(["dispatch", "query"] as const).map((kind) => ({
		name: `${kind} exhaustion prevents the next provider operation and disposes once`,
		async run({ live }: Modules) {
			// Given a single admitted operation; when the next boundary is reached, then it cannot start.
			const base = options(live);
			const budget = new live.LiveBudget({ ...base, ...(kind === "dispatch" ? { maxDispatches: 1 } : { maxQueries: 1 }) }, () => 0);
			const native = driver(live, budget);
			await rejects(live.runLiveSequence(native, budget), new RegExp(`${kind}_budget`));
			deepStrictEqual(native.counts, { prompts: 2, compacts: 0, closes: 1, requests: 1 });
		},
	})),
	{ name: "finite sequence checks only the first postcompact answer and cleans success", async run({ live }) {
		// Given valid public facts; when the sequence runs, then it makes only four prompts and one compaction.
		const budget = new live.LiveBudget(options(live), () => 0);
		const native = driver(live, budget);
		await live.runLiveSequence(native, budget);
		deepStrictEqual(native.counts, { prompts: 4, compacts: 1, closes: 1, requests: 5 });
	} },
	{ name: "wrong first answer fails without another query and still cleans", async run({ live }) {
		// Given an incorrect first answer; when exact recall fails, then no success-hunting call occurs.
		const budget = new live.LiveBudget(options(live), () => 0);
		const native = driver(live, budget, JSON.stringify({ ...live.FACTS, schemaRevision: "7" }));
		await rejects(live.runLiveSequence(native, budget));
		deepStrictEqual(native.counts, { prompts: 4, compacts: 1, closes: 1, requests: 5 });
	} },
	{ name: "deadline transition prevents another operation and disposes without timing luck", async run({ live }) {
		// Given an exact clock transition after the first response, not a timer or sleep.
		let now = 0;
		const budget = new live.LiveBudget(options(live), () => now);
		const native = driver(live, budget);
		const bounded = { ...native, async prompt() { const answer = await native.prompt(); now = 360000; return answer; } };
		// When the finite sequence reaches its next admission, then cleanup still executes once.
		await rejects(live.runLiveSequence(bounded, budget), /wall_budget/);
		deepStrictEqual(native.counts, { prompts: 1, compacts: 0, closes: 1, requests: 1 });
	} },
	{ name: "public fact geometry is checked before manual compaction", async run({ live }) {
		// Given a protected fact left in the tail; when preparing compaction, then no compact dispatch occurs.
		const budget = new live.LiveBudget(options(live), () => 0);
		const native = driver(live, budget);
		const bad = { ...native, prepare: () => ({ summarizedFacts: [true, true, true, true], retainedFacts: [true, false, false, false], inputTokens: 100 }) };
		await rejects(live.runLiveSequence(bad, budget), /facts_in_tail/);
		strictEqual(native.counts.compacts, 0);
		strictEqual(native.counts.closes, 1);
		deepStrictEqual(live.factPresence(live.ORIGINAL), [true, true, true, true]);
		deepStrictEqual(live.factPresence(live.publicTail()), [false, false, false, false]);
		for (const value of [{ ...live.FACTS, artifactPrefix: "public-orchard-build" }, { ...live.FACTS, extra: true }]) {
			throws(() => live.assertFirstAnswer(JSON.stringify(value)));
		}
	} },
];
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "test/fixtures/compaction-live.ts", anchor: 'requireLive(matches.length === 1', lines: 1 },
	{ file: "test/fixtures/compaction-live.ts", anchor: 'requireLive(this.now() - this.started <', lines: 1 },
	{ file: "test/fixtures/compaction-live.ts", anchor: 'requireLive(this.dispatches <', lines: 1 },
	{ file: "test/fixtures/compaction-live.ts", anchor: 'requireLive(this.queries <', lines: 1 },
	{ file: "test/fixtures/compaction-live.ts", anchor: 'requireLive(Number.isFinite(tokens)', lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [RELATIONAL_FLIP,
	{ name: "admission-deletion", pattern: /requireLive\(.*\);/g, replace: () => "void 0;" }];
export async function load(_src: string, root: string): Promise<Modules> {
	return { live: await import(join(root, "test/fixtures/compaction-live.ts")) };
}
