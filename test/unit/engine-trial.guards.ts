import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import type * as TrialModule from "../../host/omo-check/source/trial.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Guards of the verdict of the engine trial (host/omo-check/source/trial.ts): what it takes for a fault of an engine. They start no engine. The
// trial itself runs on the real one in every build, and the evidence of work 28f59c8e has its run on the engine before bugs 1004 to 1007.
export type Modules = typeof TrialModule;
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "host/omo-check/source/trial.ts")) as Modules;

const CALLS: readonly TrialModule.Call[] = [{ id: "one", tool: "read", args: {}, wants: /^right/ }, { id: "two", tool: "read", args: {}, wants: /^right/ }];
const RIGHT: TrialModule.Report = { answers: [{ id: "one", text: "right" }, { id: "two", text: "right, too" }], languages: ["js"] };
const DOCUMENT = (program: string, script = "a.mjs") => `Run it:\n\n\`\`\`bash\n${program} "$SKILL_DIR/scripts/${script}" --json\n\`\`\`\n`;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "an engine whose tools all answer as they should has no problem", run: ({ trialProblems }) => deepStrictEqual(trialProblems(CALLS, RIGHT, false), []) },
	{ name: "a wrong answer, an error and a missing answer are problems that name the tool and what it said", run({ trialProblems }) {
		const two = (answer: object) => trialProblems(CALLS, { ...RIGHT, answers: [RIGHT.answers[0]!, { id: "two", ...answer }] }, false);
		deepStrictEqual(two({ text: "BINARY_NOT_FOUND\nno program" }), ["engine_trial_tool: two: BINARY_NOT_FOUND / no program"]);
		deepStrictEqual(two({ error: "two: no answer in 5 ms" }), ["engine_trial_tool: two: two: no answer in 5 ms"]);
		deepStrictEqual(trialProblems(CALLS, { ...RIGHT, answers: [RIGHT.answers[0]!] }, false), ["engine_trial_tool: two: no answer"]);
	} },
	{ name: "an engine that stopped is a problem, also when every answer is there", run: ({ trialProblems }) =>
		deepStrictEqual(trialProblems(CALLS, { ...RIGHT, failed: "the engine ended" }, false), ["engine_trial_stopped: the engine ended"]) },
	{ name: "bug 1006: py is offered exactly when there is a usable Python, and js always", run({ trialProblems }) {
		const offered = (languages: string[], python: boolean) => trialProblems(CALLS, { ...RIGHT, languages }, python);
		deepStrictEqual(offered(["js", "py"], true), []);
		strictEqual(offered(["js", "py"], false).length, 1);
		ok(offered(["js", "py"], false)[0]!.includes("py is offered, although there is no usable Python"));
		ok(offered(["js"], true)[0]!.includes("py is not offered, although there is a usable Python"));
		strictEqual(offered([], false).length, 1);
	} },
	{ name: "bug 1005: a skill's script is started with the program its document names", run({ documentedProgram }) {
		strictEqual(documentedProgram([DOCUMENT("bun")], "scripts/a.mjs"), "bun");
		strictEqual(documentedProgram(["no command", DOCUMENT("node")], "scripts/a.mjs"), "node");
		strictEqual(documentedProgram(['then `bun "<skill-root>/scripts/a.mjs"` runs'], "scripts/a.mjs"), "bun");
	} },
	{ name: "documents that name no program for a script, or two, are an error", run({ documentedProgram }) {
		throws(() => documentedProgram([DOCUMENT("bun")], "scripts/b.mjs"), /engine_trial_skill_command:scripts\/b\.mjs:none/);
		throws(() => documentedProgram([DOCUMENT("bun", "aXmjs")], "scripts/a.mjs"), /engine_trial_skill_command:scripts\/a\.mjs:none/);
		throws(() => documentedProgram([DOCUMENT("bun"), DOCUMENT("node")], "scripts/a.mjs"), /engine_trial_skill_command:scripts\/a\.mjs:bun,node/);
	} },
];

const TRIAL = "host/omo-check/source/trial.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: TRIAL, anchor: "export function documentedProgram(", lines: 6 },
	{ file: TRIAL, anchor: "export function trialProblems(", lines: 10 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "answer-not-read", pattern: / \|\| !wants\.test\(answer\.text\)/g, replace: () => "" },
	{ name: "missing-answer-ignored", pattern: /answer\?\.text === undefined \|\| /g, replace: () => "answer?.text !== undefined && " },
	{ name: "stop-ignored", pattern: /failed === undefined \? \[\] : \[[^\]]*\]/g, replace: () => "[] as string[]" },
	{ name: "two-programs-allowed", pattern: /programs\.size !== 1/g, replace: () => "programs.size === 0" },
	{ name: "any-script", pattern: /\$\{script\.replaceAll\("\.", "\\\\\."\)\}/g, replace: () => "${script}" },
	{ name: "one-form-only", pattern: /\|<skill-root>/g, replace: () => "" },
];
