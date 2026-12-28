import { existsSync, readFileSync } from "node:fs";
import { join, win32 } from "node:path";
import { installKind } from "../runtime/install-kind.ts";
import { isWindows, platformPath } from "../runtime/platform.ts";
import type { EngineAdapter, EngineLaunch, EngineLaunchArgs } from "./adapter.ts";
import { supportedSchema } from "./thread-schema.ts";

export const ENGINE_PACKAGE = "omo-ai";
export const CORE_NAME = "senpi";
/** Where the core's scripts are below node_modules/, as engineFile names them. */
export const CORE_SCRIPTS = "@code-yeongyu/senpi/dist/";
/** The engine's per-process registry of registered-agent tool authorities (294 patch, permission-system/dispatch.js), keyed by session manager. */
export const AGENT_AUTHORITY_REGISTRY = Symbol.for(`${CORE_NAME}.externalPermissionAuthority`);
export const PLUGIN = /^(.*)\/node_modules\/omo-ai\/plugin\/?$/;
export const OMO_REGISTRY_URL = "https://registry.npmjs.org/omo-ai/latest";
/** `version` is our own of the engine that is pinned; the engines without one are named by the OMO version. */
export interface EnginePin { readonly version?: string; readonly omo?: string; readonly senpi?: string }

export function readEnginePin(value: Record<string, unknown>): EnginePin {
	return { omo: typeof value.omo === "string" ? value.omo : undefined,
		senpi: typeof value.senpi === "string" ? value.senpi : undefined };
}

export function formatEnginePin(pin: EnginePin): string {
	return `${pin.version ? `${pin.version} / OMO ` : ""}${pin.omo}${pin.senpi ? ` / senpi ${pin.senpi}` : ""}`;
}

/**
 * The PATH of the engine and every session it starts. Improvement 514: `packageBin` (the bin folder of the package this bridge runs
 * from, which holds the `zigmini` launcher) comes last, so agents find the command of the running version without a global
 * install while a user's own `zigmini` earlier on the PATH still wins. The bridge's generation snapshot stays until that bridge
 * has exited (src/update/handoff.ts keep set), so the folder outlives every session of this engine process.
 */
export function engineSearchPath(bin: string, path: string | undefined, packageBin: string, platform: string = process.platform): string | undefined {
	if (bin === "omo" && path === undefined) return path;
	const rules = platformPath(platform);
	// Windows starts the engine script (engineExecutable, node_modules/omo-ai/bin/omo.js): its .bin folder is two levels up.
	const bins = isWindows(platform) ? rules.join(rules.dirname(bin), "..", "..", ".bin") : rules.dirname(bin);
	const pinned = bin === "omo" ? [] : [bins, rules.join(bins, "..", "omo-ai", "node_modules", ".bin")];
	const inherited = path ? path.split(rules.delimiter) : [];
	return [...pinned, ...inherited, ...(inherited.includes(packageBin) ? [] : [packageBin])].join(rules.delimiter);
}

/**
 * The engine folder name in the command line of a Windows engine host, or null for any other process. Windows runs no detached
 * daemons, so a host is the engine script itself (engineExecutable) or the core it started, in RPC mode. Windows paths may be
 * quoted, use either separator and differ in case.
 */
export function windowsHostFolder(command: string, omoRoot: string): string | null {
	if (!/\s--mode rpc(?=\s|$)/.test(command)) return null;
	const root = win32.normalize(omoRoot).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const script = "node_modules\\\\(?:omo-ai\\\\bin\\\\omo\\.js|@code-yeongyu\\\\senpi\\\\dist\\\\)";
	return new RegExp(`(?:^|[\\s"])${root}\\\\([^\\\\"]+)\\\\${script}`, "i").exec(command.replaceAll("/", "\\"))?.[1] ?? null;
}

/** The file that starts the engine of an engine folder. Windows has no .bin links (Bun writes .exe shims), so there it is the script behind the link. */
export function engineExecutable(root: string, platform: string = process.platform): string {
	return isWindows(platform) ? join(root, "node_modules", "omo-ai", "bin", "omo.js") : join(root, "node_modules", ".bin", "omo");
}

/** The install a private copy of the core package was made from: its runtime-snapshot.json (senpi runtime-snapshot/marker.ts), or null. */
function copiedFrom(folder: string): string | null {
	try {
		const { installPackageDir } = JSON.parse(readFileSync(join(folder, "runtime-snapshot.json"), "utf8")) as { readonly installPackageDir?: unknown };
		return typeof installPackageDir === "string" ? installPackageDir : null;
	} catch {
		return null;
	}
}

/**
 * What a command line of ps holds before the file that the process runs: Bun or Node with its options, or what the first line of an
 * engine script names (#!/bin/sh in bin/omo.js of 5.1.188, else #!/usr/bin/env node). ps joins the arguments with spaces, so a folder
 * of the runtime may hold one, and an option may have the next word as its value. In doubt the process counts as an engine: a missed
 * engine could work on while its store is put back.
 */
const RUNS = String.raw`(?:\S*/env )?(?:/(?:(?! [-/]).)*/|\S*/)?(?:(?:bun|node)(?:[-.\d]\S*)? (?:-\S+ (?:[^-\s]\S* )??)*?|sh )`;

/**
 * The engine folder under `omoRoot` whose file a process runs, and that file below node_modules/. Bug 829: a path among the arguments
 * does not count, because an editor, a search or the command keeper has one, too. The bundled engine (5.1.188) also runs from a copy of
 * its core package that it keeps in the agent folder; such a file counts for the engine folder the copy was made from.
 */
export function engineFile(command: string, omoRoot: string): { readonly version: string; readonly file: string } | null {
	const root = omoRoot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const found = new RegExp(String.raw`^(?:${RUNS})?${root}/([^/\s]+)/node_modules/(\S+)`).exec(command);
	if (found !== null) return { version: found[1]!, file: found[2]! };
	const copy = new RegExp(String.raw`^${RUNS}(/.+?)(/dist/bundle/\S+)`).exec(command);
	const original = copy === null ? null : copiedFrom(copy[1]!);
	return original === null ? null : engineFile(original + copy![2]!, omoRoot);
}

function launchArgs({ socket, sessionDir, extensions }: EngineLaunchArgs): string[] {
	return ["--mode", "rpc", "--listen", `unix://${socket}`, "--session-dir", sessionDir,
		...extensions.flatMap((extension) => ["-e", extension])];
}

function binPath(home: string, override = process.env.ZGW_OMO_BIN, platform: string = process.platform): string {
	if (override) return override;
	const bin = engineExecutable(join(home, "omo", "current"), platform);
	if (existsSync(bin)) return bin;
	throw new Error(`gateway OMO is not pinned: ${bin} does not exist. Pin one with ./check-omo.sh <version> --accept; the bridge does not fall back to an omo on PATH.`);
}

function launchCommand(options: EngineLaunch, platform: string = process.platform): string[] {
	const root = options.engineRoot ?? join(options.home, "omo", "current");
	const bin = options.bin ?? (options.engineRoot ? engineExecutable(root, platform) : binPath(options.home, undefined, platform));
	const args = launchArgs(options);
	// Explicit candidate executables retain their own interpreter in either installation mode.
	const explicit = Boolean(options.bin) || Boolean(process.env.ZGW_OMO_BIN);
	// Improvement 700: Windows has no .bin link to run, so Bun runs the engine script (bin) for a checkout too.
	if (isWindows(platform) && !explicit) return [options.bun ?? process.execPath, bin, ...args];
	if ((options.kind ?? installKind()) === "npm" && !explicit) {
		return [options.bun ?? process.execPath, join(root, "node_modules", "omo-ai", "bin", "omo.js"), ...args];
	}
	return [bin, ...args];
}

export const omoAi: EngineAdapter = {
	id: ENGINE_PACKAGE,
	pinnedVersion(pinUrl = new URL("./compat.json", import.meta.url)) {
		const pin: unknown = JSON.parse(readFileSync(pinUrl, "utf8"));
		if (typeof pin !== "object" || pin === null || !("omo" in pin) || typeof pin.omo !== "string") {
			throw new Error("engine_pin_invalid");
		}
		return pin.omo;
	},
	installDir: (home, version) => join(home, "omo", version),
	binPath,
	launchArgs,
	launchCommand,
	env: (agentDir) => ({ OMO_CODING_AGENT_DIR: agentDir, SENPI_CODING_AGENT_DIR: agentDir }),
	supportedThreadSchema: (home, engineRoot) => supportedSchema(engineRoot ?? join(home, "omo", "current")),
	async smoke(home, platform = process.platform) {
		const command = isWindows(platform) || installKind() === "npm"
			? [process.execPath, join(home, "omo/current/node_modules/omo-ai/bin/omo.js")]
			: [binPath(home, "", platform)];
		const proc = Bun.spawn([...command, "--version"], {
			env: { ...process.env, HOME: home, ...this.env(join(home, "agent")) },
			stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(10_000), windowsHide: true,
		});
		const [code, out] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
		if (code !== 0 || !/^omo\s+\S+\s+\(engine:\s*senpi\s+[^)\s]+\)/.test(out.trim())) {
			throw new Error(`engine_smoke_failed:${code}`);
		}
	},
};
