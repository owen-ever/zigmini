import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Agent isolation todo 19, the omo part. The read-only research child of a registered agent has a bash tool that runs gh or curl itself,
// outside the engine's shell. With the patch it asks the engine's lineage registry for the session's restricted launch and runs the program
// in it, so it never gets more than the agent's own shell; any other session runs it as before. The guards run the patched tool with a
// stand-in gh in a temp folder: no network and no account.
const NAME = "agent-isolation-t19";
const TOOL = "packages/senpi-task/src/runners/in-process/curated-readonly-bash.ts";
const LINEAGE = Symbol.for("senpi.agentLineage");
const BARREL = Symbol.for("omo.senpi-task.senpiBarrel");

interface Tool { execute(id: string, input: object, signal: AbortSignal | undefined, onUpdate: undefined, ctx: object): Promise<{ content: { text: string }[] }> }
type Executor = (command: { program: string; args: readonly string[] }, cwd: string) => Promise<string>;
export interface Modules {
	readonly create: (cwd: string, executor?: Executor) => Tool;
	readonly targets: readonly string[];
}
export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const module = (await importPlaced(source, [TOOL]))[TOOL]!;
	return { create: module.createCuratedReadonlyBashTool as Modules["create"], targets: source.targets };
}

/** Runs `run` with these process-wide values in place; the real ones come back. */
async function withGlobals(values: Record<symbol, unknown>, run: () => Promise<void>): Promise<void> {
	const holder = globalThis as unknown as Record<symbol, unknown>;
	const symbols = Object.getOwnPropertySymbols(values);
	const before = symbols.map((symbol) => holder[symbol]);
	for (const symbol of symbols) holder[symbol] = values[symbol];
	try { await run(); } finally { symbols.forEach((symbol, index) => { holder[symbol] = before[index]; }); }
}
const barrel = { DEFAULT_MAX_BYTES: 50_000, DEFAULT_MAX_LINES: 2_000, truncateHead: () => ({ truncated: false }) };
interface World {
	readonly dir: string;
	/** The restricted launch of the governed session, and what was asked and released. */
	readonly asked: unknown[];
	readonly released: unknown[];
	readonly session: object;
}
/** A governed session whose launch is a shell with only the stand-in gh on its path; `refuse` makes the executor refuse. */
const world = (run: (m: Modules, w: World) => Promise<void>, refuse = false) => async (m: Modules): Promise<void> => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "zgw-t19-omo-")));
	const bin = join(dir, "bin");
	mkdirSync(bin);
	writeFileSync(join(bin, "gh"), '#!/bin/sh\n[ "$2" = commits ] && { echo "no access" >&2; exit 3; }\nprintf "%s|" "$@" "$PWD" "$GH_PAGER" "$' + '{T19_HOST-unset}"\n');
	chmodSync(join(bin, "gh"), 0o755);
	const session = {}, asked: unknown[] = [], released: unknown[] = [];
	const lineage = {
		restrictedLaunch: async (caller: unknown, request: object) => {
			if (caller !== session) return undefined;
			asked.push(request);
			if (refuse) throw new Error("agent_exec_restricted_unavailable");
			return { shell: "/bin/sh", args: ["-c"], cwd: dir, env: { PATH: bin }, release: async (outcome: unknown) => { released.push(outcome); } };
		},
	};
	process.env.T19_HOST = "host value";
	try {
		await withGlobals({ [LINEAGE]: lineage, [BARREL]: { module: barrel, promise: Promise.resolve(barrel), exports: undefined } }, () => run(m, { dir, asked, released, session }));
	} finally {
		delete process.env.T19_HOST;
		rmSync(dir, { recursive: true, force: true });
	}
};
const text = async (tool: Tool, input: object, sessionManager?: object, signal?: AbortSignal) => (await tool.execute("c1", input, signal, undefined, { sessionManager })).content[0]!.text;
const onHost: string[] = [];
const host: Executor = async ({ program }) => { onHost.push(program); return "ran on the host"; };
const search = (kind: string, query: string) => ({ program: "gh", args: ["search", kind, query] });

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a registered agent's research child runs gh in the restricted launch, with its arguments intact and only the launch's environment",
		run: world(async (m, w) => {
			const { signal } = new AbortController();
			const query = "it's \"$HOME\" ; $(id) `id`";
			strictEqual(await text(m.create("/elsewhere", host), search("repos", query), w.session, signal), `search|repos|${query}|${w.dir}|cat|unset|`);
			strictEqual(w.asked.length, 1);
			const request = w.asked[0] as { kind: string; signal: unknown };
			strictEqual(request.kind, "bash");
			ok(request.signal === signal);
			deepStrictEqual(w.released, [{ exitCode: 0 }]);
			await text(m.create("/elsewhere", host), search("repos", "x"), w.session);
			deepStrictEqual(w.asked[1], { kind: "bash" });
		}),
	},
	{
		name: "a request that fails in the launch is an error, and the launch is released without an exit code",
		run: world(async (m, w) => {
			let message = "";
			try { message = await text(m.create("/elsewhere", host), search("commits", "x"), w.session); } catch (error) { message = (error as Error).message; }
			strictEqual(message, "Read-only gh request failed: no access");
			deepStrictEqual(w.released, [{ exitCode: null }]);
		}),
	},
	{
		name: "a refused launch runs nothing, not even on the host",
		run: world(async (m, w) => {
			onHost.length = 0;
			await rejects(text(m.create("/elsewhere", host), search("repos", "x"), w.session), /agent_exec_restricted_unavailable/);
			deepStrictEqual([onHost, w.released], [[], []]);
		}, true),
	},
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "any other session's request runs as before, also on an engine without the registry",
		run: world(async (m, w) => {
			strictEqual(await text(m.create("/elsewhere", host), search("repos", "x"), {}), "ran on the host");
			await withGlobals({ [LINEAGE]: undefined }, async () => strictEqual(await text(m.create("/elsewhere", host), search("repos", "x"), w.session), "ran on the host"));
			const path = process.env.PATH;
			process.env.PATH = join(w.dir, "bin");
			try { strictEqual(await text(m.create(w.dir), search("repos", "a b"), {}), `search|repos|a b|${w.dir}|cat|host value|`); } finally { process.env.PATH = path; }
			deepStrictEqual([w.asked, w.released], [[], []]);
		}),
	},
	{
		name: "a request that is not read-only is refused before any launch",
		run: world(async (m, w) => {
			await rejects(text(m.create("/elsewhere", host), { program: "gh", args: ["pr", "merge", "1"] }, w.session), /read-only/);
			deepStrictEqual([w.asked, w.released], [[], []]);
		}),
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes the read-only bash tool only", run: ({ targets }) => deepStrictEqual(targets, [TOOL]) },
];

// Each region is a run of added lines only, so every mutant still applies; the guards above run each mutated patch.
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ anchor: "+        const text = await (launch === undefined", lines: 4 },
	{ anchor: "+        await launch?.release({ exitCode })", lines: 1 },
	{ anchor: "+  return await lineage?.restrictedLaunch(session,", lines: 1 },
	{ anchor: "+const shellQuoted = ", lines: 1 },
	{ anchor: "+  return runProgram(command, launch.shell,", lines: 1 },
	{ anchor: "+        env: { ...env,", lines: 1 },
].map((region) => ({ file: patchFile("omo", NAME), ...region }));
// apply-patch checks hunk line counts, so a dropped statement leaves its "+" line.
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "release-dropped", pattern: /await launch\?\.release\(\{ exitCode \}\)/g, replace: () => "" },
	{ name: "exit-code-lost", pattern: /exitCode = 0/g, replace: () => "exitCode = null" },
	{ name: "quoting-dropped", pattern: /\.replace\(.*\)(?=\}'`$)/g, replace: () => "" },
	{ name: "host-environment", pattern: /launch\.env|\.\.\.env/g, replace: (match) => match === "launch.env" ? "process.env" : "...process.env" },
	{ name: "launch-folder-lost", pattern: /launch\.cwd/g, replace: () => '"/"' },
];
