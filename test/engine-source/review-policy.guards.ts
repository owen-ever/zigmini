import { deepStrictEqual } from "node:assert/strict";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The senpi part of the review-policy patch. A reviewer's research tool is named bash but takes { program, args } instead
// of a shell command, so upstream asks for bash "*" only: a rule about `gh search code` or `curl` never sees the call, and
// "Allow always" would store "*" for the whole shell. The omo part (loading the permission system) is its own patch.
export const PATCH = patchFile("senpi", "review-policy");
const PARSERS = "packages/coding-agent/src/core/extensions/builtin/permission-system/parsers.ts";
const CWD = "/work/project";

interface Request { readonly permission: string; readonly patterns: readonly string[]; readonly always: readonly string[] }
export interface Modules {
	readonly parse: (tool: string, input: Readonly<Record<string, unknown>>) => readonly Request[];
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", "review-policy", options);
	const module = (await importPlaced(source, [PARSERS]))[PARSERS] as unknown as
		{ createBuiltinParserRegistry(): { parse(tool: string, input: object, cwd: string): readonly Request[] } };
	const registry = module.createBuiltinParserRegistry();
	return { parse: (tool, input) => registry.parse(tool, input, CWD), targets: source.targets };
}

const ANY: Request = { permission: "bash", patterns: ["*"], always: ["*"] };

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a research call is checked as any shell call and by its own command prefix, and is never remembered",
		run({ parse }) {
			deepStrictEqual(parse("bash", { program: "gh", args: ["search", "code", "needle", "--limit", "5"] }),
				[{ permission: "bash", patterns: ["*", "gh search code"], always: [] }]);
			deepStrictEqual(parse("bash", { program: "curl", args: ["-sL", "https://example.com/"] }),
				[{ permission: "bash", patterns: ["*", "curl"], always: [] }]);
		},
	},
	{
		name: "a call that also carries a command keeps every check of that command",
		run({ parse }) {
			const requests = parse("bash", { command: "git status && cat /outside/file", program: "gh", args: ["pr", "view", "1"] });
			const native = parse("bash", { command: "git status && cat /outside/file" });
			deepStrictEqual(requests.map((request) => request.permission), ["bash", "external_directory"]);
			deepStrictEqual(requests[0], { ...native[0]!, patterns: [...native[0]!.patterns, "gh pr view"], always: [] });
			deepStrictEqual(requests[1], native[1]);
		},
	},
	{
		name: "a prefix the command already has is listed once",
		run({ parse }) {
			deepStrictEqual(parse("bash", { command: "gh pr view 1", program: "gh", args: ["pr", "view", "2"] }),
				[{ permission: "bash", patterns: ["gh pr view"], always: [] }]);
		},
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an ordinary shell command keeps its request and may be remembered",
		run({ parse }) {
			deepStrictEqual(parse("bash", { command: "gh pr view 1" }), [{ permission: "bash", patterns: ["gh pr view"], always: ["gh pr view", "gh pr view *"] }]);
		},
	},
	{
		name: "any other program and malformed arguments keep the plain shell request",
		run({ parse }) {
			for (const input of [{}, { program: "git", args: ["status"] }, { program: "gh" }, { program: "gh", args: "pr list" }, { program: "gh", args: ["pr", 1] }, { program: 1, args: [] }])
				deepStrictEqual(parse("bash", input), [ANY], JSON.stringify(input));
		},
	},
	{
		name: "the other shell tools do not read program and args",
		run({ parse }) {
			for (const tool of ["bash_input", "monitor"]) deepStrictEqual(parse(tool, { program: "gh", args: ["pr", "list"] }), [ANY], tool);
		},
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes the permission parsers only", run: ({ targets }) => deepStrictEqual(targets, [PARSERS]) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: '+			(program !== "gh" && program !== "curl") ||', lines: 3 },
	{ file: PATCH, anchor: "+		const prefix = BashArity.prefix(", lines: 1 },
	{ file: PATCH, anchor: '+			request.permission === "bash"', lines: 2 },
];
// apply-patch checks hunk line counts, so each mutant changes one added line in place.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "prefix-not-checked", pattern: /, prefix\]/g, replace: () => "]" },
	{ name: "floor-dropped", pattern: /\.\.\.request\.patterns, /g, replace: () => "" },
	{ name: "remembered", pattern: /always: \[\]/g, replace: () => "always: request.always" },
	{ name: "duplicates-kept", pattern: /uniq\((\[[^\]]*\])\)/g, replace: (match) => match.slice("uniq(".length, -1) },
	{ name: "whole-command-line", pattern: /BashArity\.prefix\((\[[^\]]*\])\)/g, replace: (match) => match.slice("BashArity.prefix(".length, -1) },
	{ name: "program-dropped", pattern: /\[program, /g, replace: () => "[" },
];
