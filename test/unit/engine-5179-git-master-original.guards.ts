import { ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { MANIFEST, patchedEngine, PIN } from "./engine-5179-patched.ts";

// Bug 569: the git-master-original patch of omo.js and omo-task.js. Stock OMO rewrites the git-master skill a session
// reads (omo.js, tool_result hook of read) or a child loads (omo-task.js, load_skills) and appends a "Commit Attribution
// (MANDATORY)" block with a sisyphus-dev-ai Co-authored-by trailer, by default and whenever omo.json asks for it. The
// gateway's security check finds the trailer's e-mail in the commit. The patched settings loaders turn the trailer and
// the footer off whatever omo.json says, so a gateway session gets the original skill and the GIT_MASTER=1 prefix block.
// The guards run the patched git-master blocks of both files with stand-ins only for the config loader and zod.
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

const OFF: Settings = { ...STOCK_DEFAULTS, include_co_authored_by: false };
const ASKS: Config = { git_master: { commit_footer: "Fixture footer line", include_co_authored_by: true, git_env_prefix: "GIT_MASTER=1" } };
const attributionFree = (text: string) => {
	for (const marker of ["<commit_attribution>", "Commit Attribution", "sisyphus-dev-ai", "Co-authored-by", "Fixture footer line", "Ultraworked with"]) {
		ok(!text.includes(marker), marker);
	}
};

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{ name: "569 a read of the git-master skill with default omo.json gets the original skill and the prefix block only", run(m) {
		const text = m.read({});
		attributionFree(text);
		ok(text.includes("<git_env_prefix>") && text.includes("GIT_MASTER=1 git status"));
		ok(text.includes(m.skill.split("\n").find((line) => line.startsWith("## Mode Gate"))!));
		strictEqual(text, m.read({}, OFF), "the same text as the engine's own opt-out");
	} },
	{ name: "569 a read still gets no trailer or footer when omo.json asks for both", run(m) {
		const text = m.read(ASKS);
		attributionFree(text);
		strictEqual(text, m.read({}, OFF));
	} },
	{ name: "569 a child's load_skills git-master gets the original skill and the prefix block, by default and when omo.json asks", run(m) {
		for (const config of [{}, ASKS]) {
			const text = m.load(config);
			attributionFree(text);
			ok(text.includes("<git_env_prefix>"));
			strictEqual(text, m.load({}, OFF));
		}
	} },
	{ name: "569 the prefix setting still applies on both paths: a custom prefix is used and an empty one leaves the skill as it is", run(m) {
		const custom: Config = { git_master: { ...ASKS.git_master, git_env_prefix: "GM569=1" } };
		for (const text of [m.read(custom), m.load(custom)]) {
			attributionFree(text);
			ok(text.includes("GM569=1 git status") && !text.includes("GIT_MASTER=1"));
		}
		const none: Config = { git_master: { ...ASKS.git_master, git_env_prefix: "" } };
		strictEqual(m.read(none), m.skill);
		strictEqual(m.load(none), m.skill);
	} },
	{ name: "569 the stand-in settings would add the attribution: the guards reach the engine's attribution code", run(m) {
		ok(m.read({}, { ...STOCK_DEFAULTS }).includes("sisyphus-dev-ai"));
		ok(m.load({}, { ...STOCK_DEFAULTS, commit_footer: true }).includes("Ultraworked with"));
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
const operators = (file: string, loader: string, schemaName: string): MutationOperator[] => {
	const settings = `function(e){return e.git_master??${schemaName}.parse({})}(${loader}({cwd:e}).config)`;
	return [
		swap(`${file}-footer-kept`, `${loader}({cwd:e}).config),commit_footer:!1,`, `${loader}({cwd:e}).config),`),
		swap(`${file}-trailer-kept`, `${loader}({cwd:e}).config),commit_footer:!1,include_co_authored_by:!1}`, `${loader}({cwd:e}).config),commit_footer:!1}`),
		swap(`${file}-settings-win`, `{...${settings},commit_footer:!1,include_co_authored_by:!1}`, `{commit_footer:!1,include_co_authored_by:!1,...${settings}}`),
		swap(`${file}-settings-dropped`, `{...${settings},`, "{"),
		swap(`${file}-stock-restored`, `return{...${settings},commit_footer:!1,include_co_authored_by:!1}`, `return ${settings}`),
	];
};
export const MUTATION_OPERATORS: readonly MutationOperator[] = [...operators("omo", "Zg", "Ua"), ...operators("task", "d8", "bd")];
