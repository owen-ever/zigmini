import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { installKind } from "../runtime/install-kind.ts";
import type { EngineAdapter, EngineLaunch, EngineLaunchArgs } from "./adapter.ts";
import { supportedSchema } from "./thread-schema.ts";

export const ENGINE_PACKAGE = "omo-ai";
export const CORE_NAME = "senpi";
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
export function engineSearchPath(bin: string, path: string | undefined, packageBin: string): string | undefined {
	if (bin === "omo" && path === undefined) return path;
	const pinned = bin === "omo" ? [] : [dirname(bin), join(dirname(bin), "..", "omo-ai", "node_modules", ".bin")];
	const inherited = path ? path.split(":") : [];
	return [...pinned, ...inherited, ...(inherited.includes(packageBin) ? [] : [packageBin])].join(":");
}

/** Only the engine adapter knows the installed core's daemon paths. */
export function daemonPattern(omoRoot: string): RegExp {
	const escaped = omoRoot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return new RegExp(`(?:^|\\s)${escaped}/([^/\\s]+)/node_modules/@code-yeongyu/senpi/dist/(\\S+)(?=\\s|$)`);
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
 * The engine folder under `omoRoot` that a daemon command belongs to, and its script below the core package's dist/. The bundled engine
 * (5.1.188) runs from a copy of its core package that it keeps in the agent folder, so its commands do not name the engine folder.
 */
export function daemonScript(command: string, omoRoot: string): { readonly version: string; readonly script: string } | null {
	const found = daemonPattern(omoRoot).exec(command);
	if (found !== null) return { version: found[1]!, script: found[2]! };
	const copied = /\/dist\/(bundle\/\S+)/.exec(command);
	if (copied === null) return null;
	// A folder name can hold spaces: try every start of a path before /dist/, the nearest first.
	for (let at = command.lastIndexOf(" /", copied.index); at > 0; at = command.lastIndexOf(" /", at - 1)) {
		const original = copiedFrom(command.slice(at + 1, copied.index));
		if (original !== null) return daemonScript(`${original}/dist/${copied[1]}`, omoRoot);
	}
	return null;
}

function launchArgs({ socket, sessionDir, extensions }: EngineLaunchArgs): string[] {
	return ["--mode", "rpc", "--listen", `unix://${socket}`, "--session-dir", sessionDir,
		...extensions.flatMap((extension) => ["-e", extension])];
}

function binPath(home: string, override = process.env.ZGW_OMO_BIN): string {
	if (override) return override;
	const bin = join(home, "omo", "current", "node_modules", ".bin", "omo");
	if (existsSync(bin)) return bin;
	throw new Error(`gateway OMO is not pinned: ${bin} does not exist. Pin one with ./check-omo.sh <version> --accept; the bridge does not fall back to an omo on PATH.`);
}

function launchCommand(options: EngineLaunch): string[] {
	const root = options.engineRoot ?? join(options.home, "omo", "current");
	const bin = options.bin ?? (options.engineRoot ? join(root, "node_modules", ".bin", "omo") : binPath(options.home));
	const args = launchArgs(options);
	// Explicit candidate executables retain their own interpreter in either installation mode.
	if ((options.kind ?? installKind()) === "npm" && !options.bin && !process.env.ZGW_OMO_BIN) {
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
	async smoke(home) {
		const command = installKind() === "npm"
			? [process.execPath, join(home, "omo/current/node_modules/omo-ai/bin/omo.js")]
			: [binPath(home, "")];
		const proc = Bun.spawn([...command, "--version"], {
			env: { ...process.env, HOME: home, ...this.env(join(home, "agent")) },
			stdout: "pipe", stderr: "pipe", signal: AbortSignal.timeout(10_000),
		});
		const [code, out] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
		if (code !== 0 || !/^omo\s+\S+\s+\(engine:\s*senpi\s+[^)\s]+\)/.test(out.trim())) {
			throw new Error(`engine_smoke_failed:${code}`);
		}
	},
};
