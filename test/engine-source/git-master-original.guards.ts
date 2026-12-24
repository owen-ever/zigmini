import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 569: the git-master-original patch. Upstream rewrites the git skill a session reads (git-master component,
// tool_result hook of read) or a child loads (task skill loader, load_skills): it appends a "Commit Attribution
// (MANDATORY)" block with a sisyphus-dev-ai Co-authored-by trailer by default and whenever omo.json asks for it, and puts
// a GIT_MASTER=1 prefix block in front of the skill. The gateway's security check finds the trailer's e-mail in the
// commit. The patched settings loaders turn the trailer, the footer and the prefix off whatever omo.json says, so a
// gateway session gets the SKILL.md text unchanged. The guards run both real paths with omo.json in a temp OMO_HOME.
const NAME = "git-master-original";
const COMPONENT = "packages/omo-senpi/src/components/git-master/index.ts";
const LOADER = "packages/omo-senpi/src/components/task/task-skill-loader.ts";
const CONFIG = "packages/omo-senpi/src/components/config-resolution/index.ts";
const SKILL = "packages/shared-skills/skills/git/SKILL.md";

type Settings = Readonly<Record<string, unknown>>;
type Config = { readonly git_master?: Settings };
type ResultHandler = (event: Record<string, unknown>) => { content: { text?: string }[] } | undefined;
interface ComponentModule {
	createGitMasterAttributionComponent(options?: { loadSettings?: () => Settings }): {
		register(pi: { on(name: string, handler: ResultHandler): void; cwd: string }, ctx: { logger: { info(): void } }): void;
	};
}
interface LoaderModule {
	createTaskSkillLoader(options: Record<string, unknown>): (names: readonly string[], cwd: string) => { skills?: { name: string; content: string }[] };
}
interface ConfigModule { loadSenpiOmoConfig(options: { cwd: string }): { config: Config } }
export interface Modules {
	readonly skill: string;
	/** What a read of `<dir>/SKILL.md` returns with `config` as the user omo.json; `settings` replaces the default loader. */
	readonly read: (config: Config, settings?: Settings, dir?: string) => string;
	/** The git skill a child gets from load_skills; `settings` replaces the default loader. */
	readonly load: (config: Config, settings?: Settings) => string;
	/** The git_master settings the engine's own config loader reads for `config`. */
	readonly configured: (config: Config) => Settings | undefined;
	readonly targets: readonly string[];
}

const ENV_NAMES = ["HOME", "USERPROFILE", "OMO_HOME", "OMO_CODING_AGENT_DIR", "SENPI_CODING_AGENT_DIR", "PI_CODING_AGENT_DIR"] as const;

/** Runs `use` with HOME and OMO_HOME in a fresh temp folder whose omo.json is `config`; the process env comes back. */
function inHome<T>(config: Config, use: (home: string) => T): T {
	const home = mkdtempSync(join(tmpdir(), "zgw-git-master-guard-"));
	const saved = ENV_NAMES.map((name) => [name, process.env[name]] as const);
	try {
		mkdirSync(join(home, ".omo"));
		mkdirSync(join(home, "project"));
		writeFileSync(join(home, ".omo", "omo.json"), JSON.stringify(config));
		for (const name of ENV_NAMES) delete process.env[name];
		process.env.HOME = home;
		process.env.OMO_HOME = join(home, ".omo");
		return use(home);
	} finally {
		for (const [name, value] of saved) {
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
		}
		rmSync(home, { recursive: true, force: true });
	}
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const component = (await importPlaced(source, [COMPONENT]))[COMPONENT] as unknown as ComponentModule;
	const loader = (await importPlaced(source, [LOADER]))[LOADER] as unknown as LoaderModule;
	const config = await import(join(source.tree, CONFIG)) as ConfigModule;
	const skill = readFileSync(join(source.tree, SKILL), "utf8");
	return {
		skill,
		read: (omoJson, settings, dir = "git") => inHome(omoJson, (home) => {
			const handlers: ResultHandler[] = [];
			component.createGitMasterAttributionComponent(settings === undefined ? {} : { loadSettings: () => settings })
				.register({ on: (name, handler) => { if (name === "tool_result") handlers.push(handler); }, cwd: join(home, "project") }, { logger: { info() {} } });
			strictEqual(handlers.length, 1);
			const result = handlers[0]!({ type: "tool_result", toolName: "read", isError: false, input: { path: `/skills/${dir}/SKILL.md` },
				content: [{ type: "text", text: skill }] });
			return result === undefined ? skill : result.content.map((part) => part.text ?? "").join("\n\n");
		}),
		load: (omoJson, settings) => inHome(omoJson, (home) => {
			const skills = join(home, "plugin-skills");
			for (const [name, text] of [["git", skill], ["other", "---\nname: other\ndescription: other\n---\nother skill\n"]]) {
				mkdirSync(join(skills, name!), { recursive: true });
				writeFileSync(join(skills, name!, "SKILL.md"), text!);
			}
			const load = loader.createTaskSkillLoader({ env: { HOME: home, OMO_HOME: join(home, ".omo") }, homeDir: home, agentDir: join(home, "agent"),
				pluginSkillsDirs: [skills], ...(settings === undefined ? {} : { loadSettings: () => settings }) });
			const loaded = load(["git", "other"], join(home, "project")).skills ?? [];
			deepStrictEqual(loaded.map((entry) => entry.name), ["git", "other"]);
			strictEqual(loaded[1]!.content, "other skill");
			return loaded[0]!.content;
		}),
		configured: (omoJson) => inHome(omoJson, (home) => config.loadSenpiOmoConfig({ cwd: join(home, "project") }).config.git_master),
		targets: source.targets,
	};
}

/** The engine's own opt-out: no footer, no trailer, an empty prefix. */
const OFF: Settings = { commit_footer: false, include_co_authored_by: false, git_env_prefix: "" };
const STOCK: Settings = { commit_footer: false, include_co_authored_by: true, git_env_prefix: "GIT_MASTER=1" };
const ASKS: Config = { git_master: { commit_footer: "Fixture footer line", include_co_authored_by: true, git_env_prefix: "GIT_MASTER=1" } };
const CUSTOM: Config = { git_master: { ...ASKS.git_master, git_env_prefix: "GM569=1" } };

/** The text is the skill as the engine gives it with its own opt-out: no attribution, no footer, no prefix. */
function original(text: string, plain: string, label: string): void {
	ok(!text.includes("GIT_MASTER") && !text.includes("GM569"), `${label}: prefix`);
	ok(!text.includes("sisyphus-dev-ai") && !text.includes("Fixture footer line"), `${label}: attribution`);
	strictEqual(text, plain, label);
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "569 a read of the git skill with default omo.json gets the SKILL.md text unchanged, under its new and retired name", run(m) {
		ok(!m.skill.includes("GIT_MASTER"), "the stock SKILL.md has no prefix");
		for (const dir of ["git", "git-master"]) original(m.read({}, undefined, dir), m.skill, `read default ${dir}`);
	} },
	{ name: "569 a read still gets the SKILL.md text when omo.json asks for the trailer, the footer and a prefix", run(m) {
		original(m.read(ASKS), m.skill, "read asks");
		original(m.read(CUSTOM), m.skill, "read custom prefix");
	} },
	{ name: "569 a child's load_skills git skill is the opt-out text, by default and when omo.json asks", run(m) {
		const plain = m.load({}, OFF);
		for (const [label, config] of [["default", {}], ["asks", ASKS], ["custom prefix", CUSTOM]] as const) original(m.load(config), plain, `load ${label}`);
	} },
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "569 the engine's own opt-out gives the SKILL.md text, and the guard's omo.json reaches the engine's config loader", run(m) {
		strictEqual(m.read({}, OFF), m.skill);
		deepStrictEqual(m.configured(CUSTOM), CUSTOM.git_master);
	} },
	{ name: "569 stand-in settings still add the attribution and the prefix: the guards reach the engine's rewrite on both paths", run(m) {
		ok(m.read({}, STOCK).includes("sisyphus-dev-ai"));
		ok(m.load({}, { ...STOCK, commit_footer: true }).includes("Ultraworked with"));
		const prefixOnly = { ...OFF, git_env_prefix: "GIT_MASTER=1" };
		for (const text of [m.read({}, prefixOnly), m.load({}, prefixOnly)]) ok(text.includes("<git_env_prefix>\nRun git with `GIT_MASTER=1`"));
	} },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes the two default settings loaders only", run({ targets }) {
		deepStrictEqual(targets, [COMPONENT, LOADER]);
	} },
];

const PATCH = patchFile("omo", NAME);
// Both loaders add the same lines; enumerateMutants tells the second copy apart by its "#copy2" id. Each region runs from
// the loader's added comment to the closing brace of its function.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+// zigmini: a gateway session reads the git skill" },
	{ file: PATCH, anchor: "+// zigmini: a child's load_skills git skill" },
];
const lineSwap = (name: string, line: string, to: string): MutationOperator => ({ name, pattern: new RegExp(`^\\+    ${line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "g"), replace: () => `+    ${to}` });
// apply-patch checks hunk line counts, so each mutant rewrites one added line in place. No "settings dropped" operator
// (the spread of the configured settings removed): the three overrides set every key of the settings, so it is equivalent.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	lineSwap("footer-kept", "commit_footer: false,", "commit_footer: \"Fixture footer line\","),
	lineSwap("trailer-kept", "include_co_authored_by: false,", "include_co_authored_by: true,"),
	lineSwap("prefix-kept", "git_env_prefix: \"\",", "git_env_prefix: \"GIT_MASTER=1\","),
];
