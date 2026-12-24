import { deepStrictEqual, rejects, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Engine, type FauxModel, type Opened, type OpenOptions, type Session, sessionEngine } from "../fixtures/engine-source-session.ts";
import { patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 369: the engine half. In an engine started with ZGW_THINKING_SCOPE=session (the gateway's host), SettingsManager
// never reads or writes the per-model thinking memory that every OMO process on this Mac shares (state.json), and a
// model switch or a resume keeps the session's own level. Without the variable (terminal OMO) the stock behavior stays.
export const PATCH = patchFile("senpi", "thinking-scope");

interface Settings {
	getModelThinkingLevel(provider: string, id: string): string | undefined;
	getAllModelThinkingLevels(): Record<string, string>;
	setModelThinkingLevel(provider: string, id: string, level: string): void;
	getModelLastOnThinkingLevel(provider: string, id: string): string | undefined;
	setModelLastOnThinkingLevel(provider: string, id: string, level: string): void;
	getDefaultThinkingLevel(): string | undefined;
	flush(): Promise<void>;
}
interface Switch { readonly level: string; readonly source: string }
/** The private members the guards call or replace on a real session. */
interface Inside {
	_getThinkingForModelSwitch(model: object, level?: string, selection?: undefined, priority?: "fallback" | "explicit"): Switch;
	_setThinkingLevel(level: string, remember: boolean, selection: undefined): void;
	_applyEphemeralThinkingLevel(level: string): void;
	_setModel(model: object, persist: boolean, origin: object, level?: string): Promise<unknown>;
	_emitModelSelect?: () => Promise<undefined>;
	_projectSwitchDeferral?: () => object | undefined;
	_admitSwitchCompactionRequired?: () => void;
}
export interface Modules {
	readonly engine: Engine;
	readonly createSettings: (cwd: string, agentDir: string) => Settings;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const engine = await sessionEngine(await patchedSource(src, root, "senpi", "thinking-scope", options));
	const settings = engine.core["settings-manager.ts"]!.SettingsManager as { create(cwd: string, agentDir: string): Settings };
	return { engine, createSettings: (cwd, agentDir) => settings.create(cwd, agentDir) };
}

async function scoped<T>(value: "session" | undefined, run: () => Promise<T>): Promise<T> {
	const saved = process.env.ZGW_THINKING_SCOPE;
	if (value === undefined) delete process.env.ZGW_THINKING_SCOPE;
	else process.env.ZGW_THINKING_SCOPE = value;
	try { return await run(); } finally {
		if (saved === undefined) delete process.env.ZGW_THINKING_SCOPE;
		else process.env.ZGW_THINKING_SCOPE = saved;
	}
}

async function withFolder<T>(run: (dir: string) => Promise<T>): Promise<T> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-thinking-source-"));
	try { return await run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
function agentFolder(dir: string): { readonly agent: string; readonly state: () => string } {
	const agent = join(dir, "agent");
	mkdirSync(agent);
	writeFileSync(join(agent, "settings.json"), JSON.stringify({ defaultThinkingLevel: "high" }));
	writeFileSync(join(agent, "state.json"), JSON.stringify({ modelThinkingLevels: { "fake/a": "low" }, modelLastOnThinkingLevels: { "fake/a": "low" } }));
	return { agent, state: () => readFileSync(join(agent, "state.json"), "utf8") };
}

/** `wide` runs xhigh; `plain` stops at high and declares a default of its own. */
const MODELS: readonly [FauxModel, FauxModel] = [
	{ id: "wide", reasoning: true, thinkingLevelMap: { xhigh: "xhigh" } },
	{ id: "plain", reasoning: true, defaultThinkingLevel: "minimal" },
];
const DEFAULTS = { defaultThinkingLevel: "high" };
const inside = (session: Session): Inside => session as unknown as Inside;

async function withSession<T>(m: Modules, options: Partial<OpenOptions>, run: (opened: Opened) => Promise<T>): Promise<T> {
	const opened = await m.engine.open({ models: MODELS, modelId: "wide", settings: DEFAULTS, ...options });
	try { return await run(opened); } finally { await opened.close(); }
}
const levelOf = (m: Modules, options: Partial<OpenOptions>) =>
	withSession(m, options, async ({ session }) => [session.thinkingLevel, session.thinkingLevelSource]);

/** Runs `change` in a session that is written to a file, closes it, reopens the file with `options` and runs `check`. */
async function resumed<T>(m: Modules, change: (opened: Opened) => Promise<void>, options: Partial<OpenOptions>, check: (opened: Opened) => Promise<T>): Promise<T> {
	return await withFolder(async (dir) => {
		const manager = m.engine.persisted(dir);
		await withSession(m, { sessionManager: manager, thinkingLevel: "high", provider: "faux-resume" }, async (opened) => {
			opened.faux.setResponses([m.engine.say("hello")]);
			await opened.session.prompt("hello");
			await change(opened);
		});
		const file = manager.getSessionFile();
		if (file === undefined) throw new Error("engine_source_thinking_scope_file");
		return await withSession(m, { provider: "faux-resume", ...options, sessionManager: m.engine.reopen(file) }, check);
	});
}
const toPlainAtLow = async ({ session, model }: Opened) => {
	await session.setModel(model("plain"));
	session.setSessionThinkingLevel("low");
};

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a session-scoped engine neither reads nor writes the shared per-model memory but still reads the configured default",
		run: (m) => withFolder((dir) => scoped("session", async () => {
			const t = agentFolder(dir);
			const before = t.state();
			const settings = m.createSettings(dir, t.agent);
			strictEqual(settings.getModelThinkingLevel("fake", "a"), undefined);
			deepStrictEqual(settings.getAllModelThinkingLevels(), {});
			strictEqual(settings.getModelLastOnThinkingLevel("fake", "a"), undefined);
			strictEqual(settings.getDefaultThinkingLevel(), "high");
			settings.setModelThinkingLevel("fake", "a", "medium");
			await settings.flush();
			strictEqual(t.state(), before);
			settings.setModelLastOnThinkingLevel("fake", "a", "medium");
			await settings.flush();
			strictEqual(t.state(), before);
		})),
	},
	{
		name: "a scoped model switch keeps the session's own level over this session's memory of the model and the model's default",
		run: (m) => scoped("session", () => withSession(m, { thinkingLevel: "high" }, async ({ session, model }) => {
			await session.setModel(model("plain"));
			deepStrictEqual([session.thinkingLevel, session.thinkingLevelSource], ["high", "session"]);
			session.setThinkingLevel("low");
			await session.setModel(model("wide"));
			deepStrictEqual([session.thinkingLevel, session.thinkingLevelSource], ["low", "session"]);
		})),
	},
	{
		name: "a scoped switch to a model without the level applies a supported one, keeps the requested level and returns to it",
		run: (m) => scoped("session", () => withSession(m, { thinkingLevel: "xhigh" }, async ({ session, model }) => {
			await session.setModel(model("plain"));
			deepStrictEqual([session.thinkingLevel, session.thinkingSelection?.requested], ["high", "xhigh"]);
			await session.setModel(model("wide"));
			strictEqual(session.thinkingLevel, "xhigh");
		})),
	},
	{
		name: "a fallback's level and a level without a selection do not become the session's level",
		run: (m) => scoped("session", () => withSession(m, { thinkingLevel: "high" }, async ({ session, model }) => {
			inside(session)._applyEphemeralThinkingLevel("minimal");
			await session.setModel(model("plain"));
			strictEqual(session.thinkingLevel, "high");
			inside(session)._setThinkingLevel("low", false, undefined);
			await session.setModel(model("wide"));
			strictEqual(session.thinkingLevel, "high");
		})),
	},
	{
		name: "a scoped session starts at the configured default before the model's own one",
		run: (m) => scoped("session", async () => deepStrictEqual(await levelOf(m, { modelId: "plain" }), ["high", "default"])),
	},
	{
		name: "a scoped session resumes at the level it last asked for, on whatever model",
		run: (m) => scoped("session", async () => {
			const read = async ({ session }: Opened) => [session.thinkingLevel, session.thinkingLevelSource];
			deepStrictEqual(await resumed(m, toPlainAtLow, { modelId: "wide" }, read), ["low", "session"]);
			deepStrictEqual(await resumed(m, toPlainAtLow, { modelId: "wide", thinkingLevel: "medium" }, read), ["medium", "explicit"]);
		}),
	},
	{
		name: "a level the resumed model cannot run stays the session's requested level",
		run: (m) => scoped("session", async () => {
			const change = async ({ session, model }: Opened) => {
				session.setSessionThinkingLevel("xhigh");
				await session.setModel(model("plain"));
			};
			await resumed(m, change, { modelId: "plain" }, async ({ session, model }) => {
				strictEqual(session.thinkingLevel, "high");
				await session.setModel(model("wide"));
				strictEqual(session.thinkingLevel, "xhigh");
			});
		}),
	},
	{
		name: "a switch that is refused or held back leaves the session's level as it was",
		run: (m) => scoped("session", () => withSession(m, { thinkingLevel: "high" }, async ({ session, model }) => {
			const own = inside(session);
			const next = () => own._getThinkingForModelSwitch(model("plain")).level;
			own._emitModelSelect = () => Promise.reject(new Error("refused"));
			await rejects(own._setModel(model("plain"), false, { source: "sdk" }, "low"), /refused/);
			delete own._emitModelSelect;
			strictEqual(next(), "high");
			let asked = 0;
			own._projectSwitchDeferral = () => asked++ === 0 ? undefined : {};
			own._admitSwitchCompactionRequired = () => {};
			await own._setModel(model("plain"), false, { source: "sdk" }, "low");
			strictEqual(asked, 2);
			strictEqual(next(), "high");
		})),
	},
];

export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "without the scope (terminal OMO) the shared per-model memory is read and written as before",
		run: (m) => withFolder((dir) => scoped(undefined, async () => {
			const t = agentFolder(dir);
			const settings = m.createSettings(dir, t.agent);
			strictEqual(settings.getModelThinkingLevel("fake", "a"), "low");
			deepStrictEqual(settings.getAllModelThinkingLevels(), { "fake/a": "low" });
			strictEqual(settings.getModelLastOnThinkingLevel("fake", "a"), "low");
			settings.setModelThinkingLevel("fake", "a", "medium");
			settings.setModelLastOnThinkingLevel("fake", "a", "high");
			await settings.flush();
			const state = JSON.parse(t.state()) as Record<string, Record<string, string>>;
			deepStrictEqual([state.modelThinkingLevels!["fake/a"], state.modelLastOnThinkingLevels!["fake/a"]], ["medium", "high"]);
		})),
	},
	{
		name: "without the scope a switch and a resume return to the model's own last level, and a new session to its default",
		run: (m) => scoped(undefined, async () => {
			await withSession(m, { thinkingLevel: "high" }, async (opened) => {
				await toPlainAtLow(opened);
				await opened.session.setModel(opened.model("wide"));
				strictEqual(opened.session.thinkingLevel, "high");
			});
			strictEqual(await resumed(m, toPlainAtLow, { modelId: "wide" }, async ({ session }) => session.thinkingLevel), "high");
			deepStrictEqual(await levelOf(m, { modelId: "plain" }), ["minimal", "model-default"]);
			deepStrictEqual(await levelOf(m, { modelId: "plain", thinkingLevel: "low" }), ["low", "explicit"]);
		}),
	},
	{
		name: "a scoped session without a configured default starts at the model's own default",
		run: (m) => scoped("session", async () => deepStrictEqual(await levelOf(m, { modelId: "plain", settings: {} }), ["minimal", "model-default"])),
	},
	{
		name: "an explicit level and a fallback's level decide a scoped switch",
		run: (m) => scoped("session", () => withSession(m, { thinkingLevel: "high" }, async ({ session, model }) => {
			const pick = (level: string, priority?: "fallback" | "explicit") => {
				const { level: applied, source } = inside(session)._getThinkingForModelSwitch(model("plain"), level, undefined, priority);
				return [applied, source];
			};
			deepStrictEqual(pick("medium"), ["medium", "explicit"]);
			deepStrictEqual(pick("medium", "explicit"), ["medium", "explicit"]);
			deepStrictEqual(pick("minimal", "fallback"), ["minimal", "fallback"]);
		})),
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...KEPT_GUARDS];

const line = (anchor: string, lines = 1): MutationRegion => ({ file: PATCH, anchor, lines });
/** Context lines in a region are not mutated: the mutation test keeps the added lines only. */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	line('+		return process.env.ZGW_THINKING_SCOPE === "session";'),
	line("+		if (this.isThinkingSessionScoped()) return {};"),
	line(" 	getModelThinkingLevel(provider: string, modelId: string): ThinkingLevel | undefined {", 2),
	line(" 		options: { preserveLastOn?: boolean } = {},", 3),
	line(" 	getModelLastOnThinkingLevel(provider: string, modelId: string): ThinkingLevel | undefined {", 2),
	line(" 	setModelLastOnThinkingLevel(provider: string, modelId: string, level: ThinkingLevel | undefined): void {", 2),
	line("+		this._scopedThinkingLevel = startSelection?.requested ??"),
	line("+				this._scopedThinkingLevel = previousScopedThinkingLevel;"),
	line("+			this._scopedThinkingLevel = previousScopedThinkingLevel;"),
	line("+		if (effectiveSelection !== undefined && this.settingsManager.isThinkingSessionScoped())", 3),
	line("+					this.settingsManager.isThinkingSessionScoped()", 4),
	line("+		thinkingLevel === undefined &&", 4),
	line("+			(thinkingSelection as ClampedThinkingSelection | undefined)?.requested ??"),
	line("+		settingsManager.isThinkingSessionScoped() && settingsManager.getDefaultThinkingLevel() !== undefined;", 2),
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "scope-negated", pattern: /(?:this\.settingsManager|settingsManager|this)\.isThinkingSessionScoped\(\)/g, replace: (m) => `!${m}` },
	{ name: "scope-value", pattern: /"session";$/g, replace: () => '"sessions";' },
	{ name: "gate-removed", pattern: /if \(this\.isThinkingSessionScoped\(\)\) return.*$/g, replace: () => "" },
	{ name: "requested-dropped", pattern: /startSelection\?\.requested \?\? |\(effectiveSelection as ClampedThinkingSelection\)\.requested \?\? /g, replace: () => "" },
	{ name: "resume-request-dropped", pattern: /\(thinkingSelection as ClampedThinkingSelection \| undefined\)\?\.requested \?\?/g, replace: () => "" },
	{ name: "restore-removed", pattern: /this\._scopedThinkingLevel = previousScopedThinkingLevel;/g, replace: () => "" },
	{ name: "candidate-dropped", pattern: /\[(?:explicitLevel|this\._scopedThinkingLevel), "(?:explicit|session)"\],/g, replace: () => "" },
];
