import { strictEqual } from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { importPlaced, upstreamSource } from "../fixtures/engine-source.ts";
import type { Guard } from "../fixtures/mutation.ts";

// Improvement 687: before a sub task starts in its own process, the engine runs `$SENPI_BIN --list-models` and refuses a
// model that is not listed. The 5.1.79 launcher set SENPI_BIN to the npm `senpi` shim (the bundle), while the gateway ran
// the unbundled dist/cli.js that carried its patches, so the two engines differed. The child-engine patch pointed
// SENPI_BIN at dist/cli.js. In 5.1.188 the launcher itself runs the bundle CLI beside the bundle's runtime manifest
// (omo-native/bin/lib/package-paths.js:113-132), and the `senpi` bin of the engine package is that same file
// (senpi packages/coding-agent/package.json bin.senpi = dist/bundle/cli.js), so SENPI_BIN (engine-environment.js:116-117)
// already names the engine the launcher runs. A port of the old line would point at a dist/cli.js the package no longer
// ships. The guards run the unmodified launcher modules on an install laid out as npm lays it out.
const LIB = "packages/omo-native/bin/lib";
const ENVIRONMENT = `${LIB}/engine-environment.js`;
const PATHS = `${LIB}/package-paths.js`;
const ENGINE_MANIFEST = "packages/coding-agent/package.json";

type Env = Record<string, string | undefined>;
interface Launcher {
	senpiEnvironment(senpiRoot: string): Env;
	resolveSenpi(options: { resolveManifest: () => string }): { cliPath: string; packageRoot: string };
}
interface Install {
	readonly manifest: string;
	readonly agentDir: string;
}
export interface Modules {
	readonly launcher: Launcher;
	readonly bins: Readonly<Record<string, string>>;
	readonly withInstall: <T>(shims: boolean, use: (install: Install) => T) => T;
}

export async function load(): Promise<Modules> {
	const omo = upstreamSource("omo");
	const lib = await importPlaced(omo, [ENVIRONMENT, PATHS]);
	const launcher: Launcher = {
		senpiEnvironment: lib[ENVIRONMENT]!.senpiEnvironment as Launcher["senpiEnvironment"],
		resolveSenpi: lib[PATHS]!.resolveSenpi as Launcher["resolveSenpi"],
	};
	const { name, bin } = JSON.parse(upstreamSource("senpi").read(ENGINE_MANIFEST)) as { name: string; bin: Record<string, string> };
	return {
		launcher,
		bins: bin,
		// A global install: <prefix>/node_modules/<engine package> holding the bundle, and <prefix>/node_modules/.bin with one
		// shim per `bin` entry of the engine's package.json, a link to that file (as npm makes it on POSIX).
		withInstall(shims, use) {
			const prefix = mkdtempSync(join(tmpdir(), "zgw-c687-upstream-"));
			try {
				const modules = join(prefix, "node_modules");
				const engine = join(modules, ...name.split("/"));
				const bundle = join(engine, "dist", "bundle");
				mkdirSync(bundle, { recursive: true });
				writeFileSync(join(engine, "package.json"), JSON.stringify({ name, bin }));
				writeFileSync(join(bundle, "runtime-manifest.json"), "{}");
				writeFileSync(join(bundle, "cli.js"), "");
				const shimDir = join(modules, ".bin");
				mkdirSync(shimDir);
				if (shims) for (const [command, file] of Object.entries(bin)) symlinkSync(relative(shimDir, join(engine, file)), join(shimDir, command));
				const agentDir = join(prefix, "agent");
				return use({ manifest: join(bundle, "runtime-manifest.json"), agentDir });
			} finally {
				rmSync(prefix, { recursive: true, force: true });
			}
		},
	};
}

/** senpiEnvironment with the agent dir in the temporary install, so the launcher never resolves a real one. */
function environment(launcher: Launcher, packageRoot: string, agentDir: string, inherited: Env = {}): Env {
	const saved: Env = {};
	const set = { OMO_CODING_AGENT_DIR: agentDir, ...inherited };
	for (const [key, value] of Object.entries(set)) {
		saved[key] = process.env[key];
		process.env[key] = value;
	}
	try {
		return launcher.senpiEnvironment(packageRoot);
	} finally {
		for (const [key, value] of Object.entries(saved)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{
		// Fails if engine-environment.js:116-117 names another file, package-paths.js:127 runs another CLI, or the engine's
		// `bin.senpi` stops being the bundle CLI.
		name: "upstream child-engine: SENPI_BIN names the same engine CLI that the launcher runs",
		run({ launcher, withInstall }) {
			withInstall(true, ({ manifest, agentDir }) => {
				const { cliPath, packageRoot } = launcher.resolveSenpi({ resolveManifest: () => manifest });
				strictEqual(dirname(cliPath), dirname(manifest));
				const child = environment(launcher, packageRoot, agentDir).SENPI_BIN;
				strictEqual(child === undefined ? undefined : realpathSync(child), realpathSync(cliPath));
			});
		},
	},
	{
		// Fails if engine-environment.js:93 stops dropping an inherited SENPI_BIN or :117 sets one without a shim on disk.
		name: "upstream child-engine: without the shim a child gets no SENPI_BIN, not one inherited from the parent",
		run({ launcher, withInstall }) {
			withInstall(false, ({ manifest, agentDir }) => {
				const { packageRoot } = launcher.resolveSenpi({ resolveManifest: () => manifest });
				strictEqual(environment(launcher, packageRoot, agentDir, { SENPI_BIN: "/elsewhere/senpi" }).SENPI_BIN, undefined);
			});
		},
	},
	{
		// The old patch's point: the `senpi` command an engine child starts by name is the bundle, the same file as above.
		name: "upstream child-engine: the engine package's senpi and pi commands start the bundle CLI",
		run({ bins }) {
			strictEqual(bins.senpi, "dist/bundle/cli.js");
			strictEqual(bins.pi, "dist/bundle/cli.js");
		},
	},
];
