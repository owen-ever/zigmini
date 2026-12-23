import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { registeredModels } from "./engine-5179-category-models.guards.ts";
import { importPlaced, MANIFEST, patchedEngine, PIN } from "./engine-5179-patched.ts";

// Improvement 687: before a sub task starts, the engine runs `$SENPI_BIN --list-models` and refuses a model that is not in that list
// (model_not_in_child_profile), then goes on with the next one. The launcher set SENPI_BIN to the npm shim, which starts dist/bundle/cli.js,
// while the gateway runs dist/cli.js, where its patches are. So Opus 5.6 and Sonnet 5.6 were refused and sub tasks stayed on 5.5. The
// child-engine patch points SENPI_BIN at dist/cli.js.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-child-engine.patch`;
const LIB = "omo-ai/bin/lib";
const ENVIRONMENT = `${LIB}/engine-environment.js`;
const PATHS = `${LIB}/package-paths.js`;

export interface Modules {
	/** The CLI the launcher runs as the gateway's engine, and the one it names for the engine's own child processes. */
	readonly cli: { readonly own: string; readonly child: string | undefined };
	readonly registered: readonly string[];
	readonly integrity: () => void;
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const lib = await importPlaced(patched, [ENVIRONMENT, PATHS]);
	const { senpiEnvironment } = lib[ENVIRONMENT] as { senpiEnvironment: (senpiRoot: string) => Record<string, string | undefined> };
	const { resolveSenpi } = lib[PATHS] as { resolveSenpi: () => { cliPath: string; packageRoot: string } };
	const { cliPath, packageRoot } = resolveSenpi();
	return {
		cli: { own: realpathSync(cliPath), child: withHome((home) => {
			const before = process.env.OMO_CODING_AGENT_DIR;
			process.env.OMO_CODING_AGENT_DIR = join(home, "agent");
			try {
				return senpiEnvironment(packageRoot).SENPI_BIN;
			} finally {
				if (before === undefined) delete process.env.OMO_CODING_AGENT_DIR;
				else process.env.OMO_CODING_AGENT_DIR = before;
			}
		}) },
		registered: (await registeredModels(src, root)).ids,
		integrity: () => patched.integrity([ENVIRONMENT]),
	};
}

function withHome<T>(use: (home: string) => T): T {
	const home = mkdtempSync(join(tmpdir(), "zgw-c687-child-"));
	try {
		mkdirSync(join(home, "agent"));
		return use(home);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

/** The model ids of the engine's own check, with the arguments omo-task.js gives it. */
function listed(cli: string): ReadonlySet<string> {
	return withHome((home) => {
		const agent = join(home, "agent");
		const { exitCode, stdout, stderr } = Bun.spawnSync([cli, "--no-extensions", "--no-skills", "--no-prompt-templates", "--no-context-files", "--list-models"], {
			cwd: home, timeout: 20_000,
			env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, DO_NOT_TRACK: "1", OMO_OFFLINE: "1", SENPI_OFFLINE: "1", OMO_CODING_AGENT_DIR: agent, SENPI_CODING_AGENT_DIR: agent },
		});
		strictEqual(exitCode, 0, stderr.toString().slice(-500));
		return new Set(stdout.toString().split("\n").map((line) => line.trim().split(/\s+/)[1] ?? ""));
	});
}

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "5179 child-engine: SENPI_BIN names the engine CLI that carries the gateway's patches, not the npm bundle",
		run({ cli }) {
			strictEqual(cli.child === undefined ? undefined : realpathSync(cli.child), cli.own);
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{
		name: "every model our engine patches register is in the model list a sub task start checks",
		run({ cli, registered }) {
			const known = listed(cli.child!);
			deepStrictEqual(registered.filter((id) => !known.has(id)), [], "A sub task on these models is refused before it starts (model_not_in_child_profile).");
		},
	},
	{ name: "5179 child-engine patch binds its file to the manifest", run: ({ integrity }) => integrity() },
];

const added = (anchor: string): MutationRegion => ({ file: PATCH, anchor, lines: 1 });
export const MUTATION_REGIONS: readonly MutationRegion[] = [added("+    const engineCli = "), added("+    if (existsSync(engineCli))")];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "bundle-again", pattern: /"dist", "cli\.js"/g, replace: () => '"dist", "bundle", "cli.js"' },
	{ name: "platform-flipped", pattern: /=== "win32"/g, replace: () => '!== "win32"' },
	{ name: "check-inverted", pattern: /if \(existsSync/g, replace: () => "if (!existsSync" },
	{ name: "not-set", pattern: /env\.SENPI_BIN = engineCli/g, replace: () => "env.SENPI_BIN = undefined" },
];
