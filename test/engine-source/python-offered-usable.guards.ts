import { deepStrictEqual, match, rejects, throws } from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 1006: a command name can be a launcher with nothing to launch, or an interpreter too old for kernel permissions.
export const PATCH = patchFile("senpi", "python-offered-usable");
const SRC = "packages/senpi-codemode/src";
const FACTORY = `${SRC}/extension/runtime-factory.ts`, DETECT = `${SRC}/interpreters/detect.ts`, PROBE = `${SRC}/interpreters/version-probe.ts`;
const TOOL = `${SRC}/tool/eval-tool.ts`;
type Detection = { ok: boolean; version?: string; reason?: string };
type Detector = { detect(language: string): Promise<Detection>; detectExplicit(path: string): Promise<Detection> };
type Runtime = {
	enabledLanguages: { py: boolean; js: boolean };
	runtimes: { py?: unknown };
	settings: { cellTimeoutSeconds: number };
	pythonUnavailableReason?: string;
};
interface Modules {
	cwd: string;
	create: (pi: object, ctx: object, event: object, complete: () => void, options: object) => Promise<Runtime>;
	detector: (options: object) => Detector;
	cache: () => unknown;
	probe: (command: string, args: string[], options: { timeoutMs: number }) => Promise<{ stdout: string }>;
	tool: (options: object) => { execute(id: string, input: object): Promise<unknown> };
	validate: (tool: object, call: object) => unknown;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "senpi", "python-offered-usable", options);
	const placed = await importPlaced(source, [FACTORY, DETECT, PROBE, TOOL]);
	// The validator registry is a module-local WeakMap. Resolve the same package as eval, not a second copy from ai/src.
	const ai = await import(Bun.resolveSync("@earendil-works/pi-ai", join(source.tree, SRC, "tool")));
	const cwd = join(source.tree, "project");
	mkdirSync(join(cwd, ".senpi"), { recursive: true });
	return {
		cwd, create: placed[FACTORY]!.createRuntime as Modules["create"], detector: placed[DETECT]!.createInterpreterDetector as Modules["detector"],
		cache: placed[DETECT]!.createInterpreterProbeCache as Modules["cache"], probe: placed[PROBE]!.defaultExecFileProbe as Modules["probe"],
		tool: placed[TOOL]!.createEvalTool as Modules["tool"], validate: ai.validateToolArguments as Modules["validate"],
	};
}

async function open(m: Modules, detector: Detector, languages: object = {}, options: object = {}) {
	const notices: string[] = [], { cwd } = m;
	writeFileSync(join(cwd, ".senpi/codemode.json"), JSON.stringify({ languages }));
	const ctx = {
		cwd, agentDir: cwd, isProjectTrusted: () => true, hasUI: true, ui: { notify: (text: string) => notices.push(text) },
		sessionManager: { getSessionId: () => "test", getSessionFile: () => join(cwd, "test.jsonl") },
	};
	let detected: Detection | undefined;
	const runtime = await m.create({ getAllTools: () => [], getActiveTools: () => [] }, ctx, {}, () => {}, {
		detector, ...options, createSessionManager: ({ availability }: { availability: { py: { detected: Detection } } }) => {
			detected = availability.py.detected;
			return {};
		},
	});
	return { runtime, notices, detected };
}

function machine(m: Modules, versions: Record<string, string>, options: object = {}) {
	const starts: string[] = [];
	const detector = m.detector({
		platform: "linux", resolveCommandPath: (name: string) => versions[name] ? `/bin/${name}` : undefined,
		execFile: async (name: string, args: string[]) => {
			if (!versions[name]) throw new Error("not found");
			starts.push([name, ...args].join(" "));
			if (name === "py") throw Object.assign(new Error("Command failed: py -3 --version"), { code: 103, stderr: versions[name] });
			return { stdout: versions[name], stderr: "" };
		},
		...options,
	});
	return { detector, starts };
}

const STUB = "/usr/bin/python3", OLD = "Python 3.9.6", GOOD = "Python 3.12.0";
const XCODE = "/Applications/Xcode.app/Contents/Developer", CLT = "/Library/Developer/CommandLineTools";
function mac(m: Modules, files: string[], developerDir = "", link = "", fallback = false) {
	return machine(m, { python3: OLD, ...(fallback ? { python: GOOD } : {}), [STUB]: GOOD }, {
		platform: "darwin", resolveCommandPath: (name: string) => name === "python" ? (fallback ? "/opt/bin/python" : undefined) : STUB,
		developerFiles: {
			developerDir, exists: (path: string) => files.includes(path),
			readLink: (path: string) => {
				if (path === "/var/db/xcode_select_link" && link) return link;
				throw new Error("no selection");
			},
		},
	});
}

export async function offer(m: Modules) {
	const { runtime: { enabledLanguages, runtimes }, detected } = await open(m, machine(m, { python3: GOOD }).detector);
	return { enabledLanguages, runtimes, detected };
}

export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "Python 3.9.6 leaves only js without a notice",
		run: async (m) => {
			const { runtime, notices } = await open(m, machine(m, { python3: OLD }).detector);
			deepStrictEqual([runtime.enabledLanguages, runtime.runtimes.py, notices], [{ py: false, js: true, rb: false, jl: false }, undefined, []]);
		},
	},
	{
		name: "eval explains old Python to the caller",
		run: async (m) => {
			const { runtime } = await open(m, machine(m, { python3: OLD }).detector);
			const tool = m.tool({ ...runtime, kernelManager: {}, cellTimeoutSeconds: runtime.settings.cellTimeoutSeconds });
			const input = { language: "py", code: "1", summary: "Calculate" };
			throws(() => m.validate(tool, { name: "eval", arguments: input }), /Python 3\.9\.6.*3\.10/);
			await rejects(tool.execute("id", input), /Python 3\.9\.6.*3\.10/);
			const js = { ...input, language: "js" };
			deepStrictEqual(m.validate(tool, { name: "eval", arguments: js }), js);
			deepStrictEqual(m.validate(tool, { name: "eval", arguments: { action: "list" } }), { action: "list" });
		},
	},
	{
		name: "a Windows launcher alone does not offer py",
		run: async (m) => {
			const pc = machine(m, { py: "Installed Pythons found by ... Launcher for Windows" }, { platform: "win32" });
			const { runtime, notices } = await open(m, pc.detector);
			deepStrictEqual([runtime.enabledLanguages.py, pc.starts.includes("py -3 --version"), notices], [false, true, []]);
		},
	},
	{
		name: "the next session sees a newly installed Python",
		run: async (m) => {
			const sharedCache = m.cache(), answers = [];
			for (const python3 of [OLD, GOOD]) {
				const { detector } = machine(m, { python3 }, { sharedCache, resolveCommandPath: (name: string) => name === "python3" ? process.execPath : undefined });
				answers.push((await open(m, detector)).runtime.enabledLanguages.py);
			}
			deepStrictEqual(answers, [false, true]);
		},
	},
	{
		name: "a Mac without tools never starts the stub at open or on demand",
		run: async (m) => {
			const { detector, starts } = mac(m, []);
			const { runtime } = await open(m, detector);
			const first = await detector.detect("py"), explicit = await detector.detectExplicit(STUB);
			deepStrictEqual([runtime.enabledLanguages.py, first.ok, explicit.ok, starts], [false, false, false, []]);
		},
	},
	{
		name: "the selected developer folder must contain python3",
		run: async (m) => {
			for (const [dir, link, files, usable] of [
				["", "", [CLT, CLT + STUB], true], ["", "", [XCODE, XCODE + STUB], true],
				["", "/selected", ["/selected" + STUB], true], ["/custom", "/selected", ["/custom" + STUB], true],
				["/custom", "/selected", ["/selected" + STUB], false], ["", "/selected", [CLT, CLT + STUB], false],
				["", "", [XCODE, CLT, CLT + STUB], false],
			] as const) {
				const { detector, starts } = mac(m, [...files], dir, link);
				const { runtime } = await open(m, detector);
				deepStrictEqual([runtime.enabledLanguages.py, starts], [false, usable ? ["python3 --version"] : []]);
			}
		},
	},
	{
		name: "a Mac skips the stub and tries python",
		run: async (m) => {
			const { detector, starts } = mac(m, [], "", "", true);
			const { runtime, detected } = await open(m, detector);
			deepStrictEqual([runtime.enabledLanguages.py, starts, detected], [true, ["python --version"],
				{ ok: true, path: "python", version: "", resolvedPath: "/opt/bin/python" }]);
		},
	},
	{
		name: "only the version probe forbids automatic installation",
		run: async (m) => {
			const command = join(m.cwd, "python"), before = process.env.PYTHON_MANAGER_AUTOMATIC_INSTALL;
			writeFileSync(command, '#!/bin/sh\nprintf "%s" "$PYTHON_MANAGER_AUTOMATIC_INSTALL"\n', { mode: 0o755 });
			const result = await m.probe(command, ["--version"], { timeoutMs: 3_000 });
			deepStrictEqual([result.stdout, process.env.PYTHON_MANAGER_AUTOMATIC_INSTALL], ["false", before]);
		},
	},
];

export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a newer python after old python3 keeps the original peek",
		run: async (m) => {
			const { detector } = machine(m, { python3: OLD, python: GOOD });
			const { runtime, detected } = await open(m, detector);
			deepStrictEqual([runtime.enabledLanguages.py, detected, (await detector.detect("py")).version],
				[true, { ok: true, path: "python3", version: "", resolvedPath: "/bin/python3" }, "3.12.0"]);
		},
	},
	{
		name: "a pending probe leaves py offered at the deadline",
		run: async (m) => {
			const { detector } = machine(m, { python3: GOOD });
			const pending = Promise.withResolvers<Detection>();
			const { runtime, detected } = await open(m, { ...detector, detect: () => pending.promise }, {}, { pythonProbeLimitMs: 1 });
			deepStrictEqual([runtime.enabledLanguages.py, detected?.version], [true, ""]);
			pending.resolve({ ok: false });
		},
	},
	{
		name: "disabled or absent Python starts nothing",
		run: async (m) => {
			for (const py of [false, true]) {
				const { detector, starts } = machine(m, py ? {} : { python3: GOOD });
				const { runtime, notices } = await open(m, detector, { py });
				deepStrictEqual([runtime.enabledLanguages.py, starts, notices], [false, [], []]);
			}
		},
	},
	{
		name: "Linux system Python does not need Apple tools",
		run: async (m) => {
			const { detector } = machine(m, { python3: GOOD }, {
				resolveCommandPath: () => STUB, developerFiles: { exists: () => false, readLink: () => "/selection" },
			});
			deepStrictEqual((await open(m, detector)).runtime.enabledLanguages.py, true);
		},
	},
	{
		name: "configured Python still reports a broken choice",
		run: async (m) => {
			for (const version of [OLD, GOOD]) {
				const { detector, starts } = machine(m, { python3: GOOD, custom: version });
				const { runtime, notices } = await open(m, detector, { pyInterpreter: "custom" });
				deepStrictEqual([runtime.enabledLanguages.py, starts, notices.length], [version === GOOD, ["custom --version"], version === GOOD ? 0 : 1]);
				if (version === OLD) match(notices[0]!, /languages.pyInterpreter.*custom.*3\.9\.6/);
			}
		},
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+		: peeked.py.detected.ok", lines: 1 },
	{ file: PATCH, anchor: "+	if (checked && !checked.ok)", lines: 1 },
	{ file: PATCH, anchor: "+		if (hostPlatform !==", lines: 1 },
	{ file: PATCH, anchor: "+	return folder", lines: 1 },
	{ file: PATCH, anchor: "+			env: { ...process.env, PYTHON_MANAGER_AUTOMATIC_INSTALL:", lines: 1 },
	{ file: PATCH, anchor: "+		if (pythonUnavailableReason", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "different-stub", pattern: /"\/usr\/bin\/python3"/g, replace: () => '"/usr/bin/python2"' },
	{ name: "skip-detection", pattern: /detector\.detect\("py"\)/g, replace: () => 'detector.detect("js")' },
];
