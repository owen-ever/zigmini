import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";
import { omoUnderTest } from "../fixtures/contract-engine.ts";

// Bug 369: the engine half. In an engine started with ZGW_THINKING_SCOPE=session (the gateway's host), SettingsManager
// never reads or writes the per-model thinking memory that every OMO process on this Mac shares (state.json), and a
// model switch keeps the session's own level. Without the variable (terminal OMO) the stock behavior stays.
// The guards apply the patch in the repository copy (the mutation run mutates it) to the files the earlier manifest
// patches produced. Import SettingsManager and the exercised AgentSession methods next to their real dependencies.
// The pinned engine version (src/engine/compat.json) names the stock folder, the patch and the manifest; the file name
// of this guard keeps the origin of the patch (5.1.51).
export const PIN: string = (JSON.parse(readFileSync(join(import.meta.dir, "../../src/engine/compat.json"), "utf8")) as { omo: string }).omo;
export const PATCH = `host/omo-check/patches/omo-${PIN}-thinking-scope.patch`;
export const MANIFEST = `host/omo-check/patches/omo-${PIN}-gateway-port.manifest.json`;
const CORE = "@code-yeongyu/senpi/dist/core";

type Model = { provider: string; id: string; reasoning: boolean; thinkingLevelMap?: Record<string, string | null>; defaultThinkingLevel?: string };
type Switch = { level: string; source: string; selection?: { level: string; requested?: string } };
type Proto = {
	_getThinkingForModelSwitch(this: unknown, model: Model, explicitLevel?: string): Switch;
	_setThinkingLevel(this: unknown, level: string, remember: boolean, selection: unknown): void;
	_clampThinkingLevel(level: string, available: readonly string[]): string;
};
type Settings = {
	getModelThinkingLevel(provider: string, id: string): string | undefined;
	getAllModelThinkingLevels(): Record<string, string>;
	setModelThinkingLevel(provider: string, id: string, level: string): void;
	getModelLastOnThinkingLevel(provider: string, id: string): string | undefined;
	setModelLastOnThinkingLevel(provider: string, id: string, level: string): void;
	getDefaultThinkingLevel(): string | undefined;
	flush(): Promise<void>;
};
export interface Modules {
	readonly session: Proto;
	readonly createSettings: (cwd: string, agentDir: string) => Settings;
}

/** The built contract test engine (a test cache); guard files are only ever written into that cache. */
function engineRoots(): { readonly stock: string; readonly candidate: string } {
	const candidate = dirname(dirname(dirname(omoUnderTest())));
	if (!candidate.includes("zgw-contract-engine")) throw new Error("thinking_scope_guard_needs_contract_engine");
	return { stock: join(dirname(candidate), PIN), candidate };
}

export async function load(src: string, root: string): Promise<Modules> {
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts"));
	const manifest: { readonly patches: readonly string[] } = JSON.parse(readFileSync(join(root, MANIFEST), "utf8"));
	const own = PATCH.split("/").at(-1)!;
	// The manifest lists the compaction-original patches after this one; they are not applied here.
	const at = manifest.patches.indexOf(own);
	if (at < 0) throw new Error("thinking_scope_patch_unlisted");
	const { stock, candidate } = engineRoots();
	// The input of this patch: stock files with every earlier manifest patch applied, in manifest order.
	const texts = new Map<string, string>();
	const read = (path: string) => texts.get(path) ?? readFileSync(join(stock, "node_modules", path), "utf8");
	for (const name of manifest.patches.slice(0, at)) {
		const patch = readFileSync(join(root, "host/omo-check/patches", name), "utf8");
		for (const [path, text] of applyPatch(patch, read) as Map<string, string>) texts.set(path, text);
	}
	const patched: Map<string, string> = applyPatch(readFileSync(join(root, PATCH), "utf8"), read);
	// A fresh folder next to dist/core: Bun caches a folder listing at its first import, and another test file in the
	// same process may already have listed dist/core, so a file written there later would not be found. Imports of
	// sibling files point back at dist/core; "../" imports resolve the same from either folder.
	const folder = join(candidate, "node_modules", dirname(CORE), `core-guard-${crypto.randomUUID()}`);
	mkdirSync(folder);
	const place = (name: string) => {
		const text = patched.get(`${CORE}/${name}`);
		if (text === undefined) throw new Error(`thinking_scope_patch_missing:${name}`);
		const path = join(folder, name);
		writeFileSync(path, text.replace(/(\bfrom\s*|\bimport\s*\(?\s*)"\.\//g, "$1\"../core/"));
		return path;
	};
	try {
		const settingsPath = place("settings-manager.js");
		const source = patched.get(`${CORE}/agent-session.js`);
		ok(source, "thinking_scope_patch_missing:agent-session.js");
		const methods = ["_getThinkingForModelSwitch", "_setThinkingLevel", "_clampThinkingLevel"].map((name) => {
			const start = source.indexOf(`\n    ${name}(`);
			const end = source.indexOf("\n    }\n", start);
			ok(start >= 0 && end > start, `thinking_scope_method_missing:${name}`);
			return source.slice(start, end + 6);
		});
		const levels = /^const THINKING_LEVELS_WITH_MAX = .*;$/m.exec(source)?.[0];
		ok(levels, "thinking_scope_levels_missing");
		const sessionPath = join(folder, "agent-session.js");
		// These guards call methods on a stand-in session. Loading the complete class also
		// loads tools, providers, and the UI, none of which that stand-in can exercise.
		writeFileSync(sessionPath, [
			'import { supportsConfigurationUpdate } from "@earendil-works/pi-ai";',
			'import { DEFAULT_THINKING_LEVEL } from "../core/defaults.js";',
			'import { clampThinkingSelection, getSupportedThinkingLevels } from "../core/thinking-levels.js";',
			levels,
			`export const session = {${methods.join(",")}};`,
		].join("\n"));
		const settings = await import(settingsPath);
		const session = await import(sessionPath);
		return {
			session: session.session,
			createSettings: (cwd, agentDir) => settings.SettingsManager.create(cwd, agentDir) as Settings,
		};
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

async function scoped<T>(value: "session" | undefined, run: () => Promise<T> | T): Promise<T> {
	const saved = process.env.ZGW_THINKING_SCOPE;
	if (value === undefined) delete process.env.ZGW_THINKING_SCOPE;
	else process.env.ZGW_THINKING_SCOPE = value;
	try { return await run(); } finally {
		if (saved === undefined) delete process.env.ZGW_THINKING_SCOPE;
		else process.env.ZGW_THINKING_SCOPE = saved;
	}
}

function agentDir(): { readonly dir: string; readonly agent: string; readonly state: () => string } {
	const dir = mkdtempSync(join(tmpdir(), "zgw-thinking-engine-"));
	const agent = join(dir, "agent");
	mkdirSync(agent);
	writeFileSync(join(agent, "settings.json"), JSON.stringify({ defaultThinkingLevel: "high" }));
	writeFileSync(join(agent, "state.json"), JSON.stringify({ modelThinkingLevels: { "fake/a": "low" }, modelLastOnThinkingLevels: { "fake/a": "low" } }));
	return { dir, agent, state: () => readFileSync(join(agent, "state.json"), "utf8") };
}

const LEVELS = { off: null, minimal: "minimal", low: "low", medium: "medium", high: "high" };
const MODEL: Model = { provider: "fake", id: "b", reasoning: true, thinkingLevelMap: LEVELS, defaultThinkingLevel: "minimal" };

/** The members of AgentSession the two patched methods use; the shared memory always answers "low". */
function fakeSession(m: Modules, scope: boolean, level: string) {
	const remembered: string[] = [];
	const self = {
		settingsManager: {
			isThinkingSessionScoped: () => scope,
			getModelThinkingLevel: () => "low",
			getDefaultThinkingLevel: () => "minimal",
			setModelThinkingLevel: (_provider: string, _id: string, value: string) => { remembered.push(value); },
		},
		_sessionThinkingMemory: { levelFor: () => "low" },
		_scopedThinkingLevel: level,
		_lastManualThinkingLevel: "low",
		_clampThinkingLevel: m.session._clampThinkingLevel,
		model: MODEL,
		agent: { state: { thinkingLevel: level, thinkingSelection: { level, source: "explicit" } } },
		getAvailableThinkingLevels: () => ["off", "minimal", "low", "medium", "high"],
		supportsThinking: () => true,
		_retryFallback: { noteManualThinkingLevel() {} },
		sessionManager: { appendThinkingLevelChange() {} },
		_emit() {},
		_extensionRunner: { emit: () => Promise.resolve() },
		_emitHighReasoningWarningIfNeeded() {},
		_emitThinkingClampWarningIfNeeded() {},
	};
	return { self, remembered };
}

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a session-scoped engine neither reads nor writes the shared per-model memory but still reads the configured default",
		async run(m) {
			const t = agentDir();
			try {
				await scoped("session", async () => {
					const before = t.state();
					const settings = m.createSettings(t.dir, t.agent);
					strictEqual(settings.getModelThinkingLevel("fake", "a"), undefined);
					deepStrictEqual(settings.getAllModelThinkingLevels(), {});
					strictEqual(settings.getModelLastOnThinkingLevel("fake", "a"), undefined);
					strictEqual(settings.getDefaultThinkingLevel(), "high");
					settings.setModelThinkingLevel("fake", "a", "medium");
					settings.setModelLastOnThinkingLevel("fake", "a", "medium");
					await settings.flush();
					strictEqual(t.state(), before);
				});
			} finally { rmSync(t.dir, { recursive: true, force: true }); }
		},
	},
	{
		name: "without the scope (terminal OMO) the shared per-model memory is read and written as before",
		async run(m) {
			const t = agentDir();
			try {
				await scoped(undefined, async () => {
					const settings = m.createSettings(t.dir, t.agent);
					strictEqual(settings.getModelThinkingLevel("fake", "a"), "low");
					strictEqual(settings.getModelLastOnThinkingLevel("fake", "a"), "low");
					settings.setModelThinkingLevel("fake", "a", "medium");
					await settings.flush();
					strictEqual(JSON.parse(t.state()).modelThinkingLevels["fake/a"], "medium");
				});
			} finally { rmSync(t.dir, { recursive: true, force: true }); }
		},
	},
	{
		name: "a scoped model switch keeps the session's own level over session, shared and model memory",
		run(m) {
			const scopedSwitch = fakeSession(m, true, "high");
			const kept = m.session._getThinkingForModelSwitch.call(scopedSwitch.self, MODEL);
			strictEqual(kept.level, "high");
			strictEqual(kept.source, "session");
			strictEqual(m.session._getThinkingForModelSwitch.call(scopedSwitch.self, MODEL, "medium").level, "medium");
			// Stock order (unscoped): this session's memory of the target model wins.
			const stock = fakeSession(m, false, "high");
			strictEqual(m.session._getThinkingForModelSwitch.call(stock.self, MODEL).level, "low");
		},
	},
	{
		name: "a scoped switch to a model without the level applies a supported one and keeps the requested level",
		run(m) {
			const t = fakeSession(m, true, "xhigh");
			const clamped = m.session._getThinkingForModelSwitch.call(t.self, MODEL);
			strictEqual(clamped.level, "high");
			strictEqual(clamped.selection?.requested, "xhigh");
			m.session._setThinkingLevel.call(t.self, clamped.level, false, clamped.selection);
			strictEqual(t.self._scopedThinkingLevel, "xhigh");
		},
	},
	{
		name: "a scoped explicit level becomes the session level; a level without a selection does not",
		run(m) {
			const t = fakeSession(m, true, "high");
			m.session._setThinkingLevel.call(t.self, "medium", true, { level: "medium", source: "explicit" });
			strictEqual(t.self._scopedThinkingLevel, "medium");
			m.session._setThinkingLevel.call(t.self, "low", false, undefined);
			strictEqual(t.self._scopedThinkingLevel, "medium");
			const stock = fakeSession(m, false, "high");
			m.session._setThinkingLevel.call(stock.self, "medium", true, { level: "medium", source: "explicit" });
			strictEqual(stock.self._scopedThinkingLevel, "high");
			ok(stock.remembered.includes("medium"));
		},
	},
];
