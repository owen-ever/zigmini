import { ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { MANIFEST, patchedEngine, PIN } from "./engine-5179-patched.ts";

// Bug 569: the git-master-original patch of omo.js and omo-task.js. Stock OMO rewrites the git-master skill a session
// reads (omo.js, tool_result hook of read) or a child loads (omo-task.js, load_skills) and appends a "Commit Attribution
// (MANDATORY)" block with a sisyphus-dev-ai Co-authored-by trailer, by default and whenever omo.json asks for it. The
// gateway's security check finds the trailer's e-mail in the commit. Both paths also put a GIT_MASTER=1 prefix block in
// front of the skill and prefix its git command examples. The patched settings loaders turn the trailer, the footer and
// the prefix off whatever omo.json says (revision 14 adds the prefix, operator decision), so a gateway session gets the
// SKILL.md text unchanged. The guards run the patched git-master blocks of both files with stand-ins only for the config
// loader and zod.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-git-master-original.patch`;
const OMO = "omo-ai/plugin/extensions/omo.js";
const TASK = "omo-ai/plugin/extensions/omo-task.js";
const SKILL = "omo-ai/plugin/skills/git-master/SKILL.md";

type Settings = Record<string, unknown>;
type Config = { git_master?: Settings };
type Handler = (event: Record<string, unknown>) => { content: { text?: string }[] } | undefined;
type Extension = { register(pi: { on(name: string, handler: Handler): void; cwd: string }, host: { logger: { info(): void } }): void };
type Loaded = { skills: { name: string; content: string }[]; prepend?: string };
type Loader = (name: string, cwd: string) => Loaded;
export interface Modules {
	readonly skill: string;
	/** What a read of git-master/SKILL.md returns; `settings` replaces the patched loader (the engine's own opt-out path). */
	readonly read: (config: Config, settings?: Settings) => string;
	/** The git-master skill a child gets from load_skills; `settings` replaces the patched loader. */
	readonly load: (config: Config, settings?: Settings) => string;
	readonly integrity: () => void;
}

function piece(text: string, start: string, end: string): string {
	const from = text.indexOf(start);
	const to = text.indexOf(end, from + start.length);
	if (from < 0 || to < 0) throw new Error(`git_master_original_piece_missing:${start}`);
	return text.slice(from, to);
}

const STOCK_DEFAULTS: Settings = { commit_footer: false, include_co_authored_by: true, git_env_prefix: "GIT_MASTER=1" };
const zod = () => ({ refine() { return this; }, default() { return this; } });
const configLoader = (config: Config) => () => ({ config });
const schema = { parse: () => ({ ...STOCK_DEFAULTS }) };

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const omo = patched.texts.get(OMO), task = patched.texts.get(TASK);
	if (omo === undefined || task === undefined) throw new Error("git_master_original_unpatched");
	const omoBlock = new Function("Zg", "Ua", "Gi", `${piece(omo, "var rM=/^", "import{join as AM}")}\nreturn EM;`);
	const taskBlock = new Function("d8", "bd", "Yo", "w6", `${piece(task, "var Ole=/^", "function ece(")}\nreturn [Xle, Qle];`);
	const skill = readFileSync(join(patched.candidate, SKILL), "utf8");
	return {
		skill,
		read: (config, settings) => {
			const EM = omoBlock(configLoader(config), schema, zod) as (options?: { loadSettings?: () => Settings }) => Extension;
			const handlers: Handler[] = [];
			EM(settings === undefined ? {} : { loadSettings: () => settings }).register({ on: (_name, handler) => handlers.push(handler), cwd: "/r" },
				{ logger: { info() {} } });
			const result = handlers[0]!({ type: "tool_result", toolName: "read", isError: false, input: { path: `/s/git-master/SKILL.md` },
				content: [{ type: "text", text: skill }] });
			if (result === undefined) return skill;
			return result.content.map((part) => part.text ?? "").join("\n\n");
		},
		load: (config, settings) => {
			const [Xle, Qle] = taskBlock(configLoader(config), schema, zod, (skills: { content: string }[]) => skills.map((s) => s.content).join("\n\n")) as
				[(loader: Loader, settings: (cwd: string) => Settings) => Loader, (cwd: string) => Settings];
			const loader: Loader = () => ({ skills: [{ name: "git-master", content: skill }, { name: "other", content: "other skill" }] });
			const loaded = Xle(loader, settings === undefined ? Qle : () => settings)("git-master", "/r");
			strictEqual(loaded.skills[1]!.content, "other skill");
			return loaded.skills[0]!.content;
		},
		integrity: () => {
			patched.integrity([OMO, TASK]);
			strictEqual(readFileSync(join(root, PATCH), "utf8").split("\n").filter((line) => line === "@@ replace @@").length, 2);
		},
	};
}

/** The engine's own opt-out: no footer, no trailer, an empty prefix. */
const OFF: Settings = { commit_footer: false, include_co_authored_by: false, git_env_prefix: "" };
const ASKS: Config = { git_master: { commit_footer: "Fixture footer line", include_co_authored_by: true, git_env_prefix: "GIT_MASTER=1" } };
const CUSTOM: Config = { git_master: { ...ASKS.git_master, git_env_prefix: "GM569=1" } };
/** The text is the SKILL.md file byte for byte: no attribution block, no footer, no prefix block, no prefixed examples. */
const original = (m: Modules, text: string, label: string) => {
	ok(!text.includes("GIT_MASTER"), `${label}: GIT_MASTER`);
	strictEqual(text, m.skill, label);
};

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{ name: "569 a read of the git-master skill with default omo.json gets the SKILL.md text unchanged", run(m) {
		ok(!m.skill.includes("GIT_MASTER"), "the stock SKILL.md has no prefix");
		original(m, m.read({}), "read default");
		strictEqual(m.read({}, OFF), m.skill, "the same text as the engine's own opt-out");
	} },
	{ name: "569 a read still gets the SKILL.md text when omo.json asks for the trailer, the footer and a prefix", run(m) {
		original(m, m.read(ASKS), "read asks");
		original(m, m.read(CUSTOM), "read custom prefix");
	} },
	{ name: "569 a child's load_skills git-master gets the SKILL.md text, by default and when omo.json asks", run(m) {
		for (const [label, config] of [["default", {}], ["asks", ASKS], ["custom prefix", CUSTOM]] as const) original(m, m.load(config), `load ${label}`);
	} },
	{ name: "569 the stand-in settings would add the attribution: the guards reach the engine's attribution code", run(m) {
		ok(m.read({}, { ...STOCK_DEFAULTS }).includes("sisyphus-dev-ai"));
		ok(m.load({}, { ...STOCK_DEFAULTS, commit_footer: true }).includes("Ultraworked with"));
	} },
	{ name: "569 the stand-in settings would add the prefix: the guards reach the engine's prefix code on both paths", run(m) {
		const prefixOnly = { ...OFF, git_env_prefix: "GIT_MASTER=1" };
		for (const text of [m.read({}, prefixOnly), m.load({}, prefixOnly)]) ok(text.includes("<git_env_prefix>") && text.includes("GIT_MASTER=1 git status"));
	} },
];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 git-master-original patch binds omo.js and omo-task.js with one replace block each", run: ({ integrity }) => integrity() },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+function $M(", lines: 1 },
	{ file: PATCH, anchor: "+function Qle(", lines: 1 },
];
const swap = (name: string, from: string, to: string): MutationOperator => ({ name, pattern: new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), replace: () => to });
// No "settings dropped" operator ({...settings, overrides} -> {overrides}): since revision 14 the overrides set every
// setting the git-master rewrite reads (commit_footer, include_co_authored_by, git_env_prefix; kM/Zle and their callers
// read nothing else), so that mutant is equivalent and no input can tell it apart.
const operators = (file: string, loader: string, schemaName: string): MutationOperator[] => {
	const settings = `function(e){return e.git_master??${schemaName}.parse({})}(${loader}({cwd:e}).config)`;
	const overrides = `commit_footer:!1,include_co_authored_by:!1,git_env_prefix:""`;
	const tail = `${loader}({cwd:e}).config),${overrides}}`;
	return [
		swap(`${file}-footer-kept`, `${loader}({cwd:e}).config),commit_footer:!1,`, `${loader}({cwd:e}).config),`),
		swap(`${file}-trailer-kept`, tail, `${loader}({cwd:e}).config),commit_footer:!1,git_env_prefix:""}`),
		swap(`${file}-prefix-kept`, tail, `${loader}({cwd:e}).config),commit_footer:!1,include_co_authored_by:!1}`),
		swap(`${file}-prefix-default`, tail, `${loader}({cwd:e}).config),commit_footer:!1,include_co_authored_by:!1,git_env_prefix:"GIT_MASTER=1"}`),
		swap(`${file}-settings-win`, `{...${settings},${overrides}}`, `{${overrides},...${settings}}`),
		swap(`${file}-stock-restored`, `return{...${settings},${overrides}}`, `return ${settings}`),
	];
};
export const MUTATION_OPERATORS: readonly MutationOperator[] = [...operators("omo", "Zg", "Ua"), ...operators("task", "d8", "bd")];
