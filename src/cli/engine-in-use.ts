import { existsSync, realpathSync } from "node:fs";
import { CORE_SCRIPTS, engineFile, ENGINE_PACKAGE } from "../engine/index.ts";
import { readEngineLink } from "../runtime/engine-link.ts";
import type { RuntimePaths } from "../runtime/paths.ts";
import { isWindows } from "../runtime/platform.ts";
import { readRegistry } from "../runtime/slots.ts";
import type { LaunchdContext } from "./launchd.ts";

/**
 * Bug 971: whether an engine runs from the folder omo/<id>, asked before setup replaces a damaged one. The bridge starts an engine
 * that ended again after 1 to 60 seconds (host/omo-bridge/bridge.ts), so one that cannot start is there now and then: only an
 * engine that is there at every look counts.
 */
export const LOOKS = 30;
export const LOOK_EVERY_MS = 500;

export async function staysInUse(runs: () => boolean | Promise<boolean>, sleep: (ms: number) => Promise<void> = Bun.sleep): Promise<boolean> {
	for (let look = 1; await runs(); look++) {
		if (look >= LOOKS) return true;
		await sleep(LOOK_EVERY_MS);
	}
	return false;
}

/**
 * Whether `ps -o command=` lists an engine of the folder `id`; one started through omo/current counts for the folder the link names.
 * The engine's helpers (its language server runs from the same folder) do not: they hold no work and can outlive `zigmini stop`.
 */
export function engineListed(ps: string, paths: Pick<RuntimePaths, "omo" | "omoCurrent">, id: string): boolean {
	const roots = [...new Set([paths.omo, existsSync(paths.omo) ? realpathSync(paths.omo) : paths.omo])];
	const names = readEngineLink(paths.omoCurrent) === id ? [id, "current"] : [id];
	return ps.split("\n").some((line) => roots.some((root) => {
		const found = engineFile(line.trim(), root);
		return found !== null && names.includes(found.version) && (found.file.startsWith(CORE_SCRIPTS) || found.file.startsWith(`${ENGINE_PACKAGE}/bin/`) || found.file.startsWith(".bin/"));
	}));
}

/**
 * Whether one of the engines that `left` names on Windows (enginesLeft in src/supervisor/commands.ts) runs from the folder `id`. It asks
 * them on their pipes, because Windows tells no command lines in an SSH session. A slot without an engine of its own runs omo/current.
 */
export async function engineAnswers(paths: Pick<RuntimePaths, "slotsFile" | "omoCurrent">, id: string, left: () => Promise<readonly string[]>): Promise<boolean> {
	const names = (readRegistry(paths.slotsFile)?.slots ?? [{ slot: "a", engine: null } as const])
		.filter(({ engine }) => (engine ?? readEngineLink(paths.omoCurrent, "win32")) === id).map(({ slot }) => `engine (slot ${slot})`);
	return names.length > 0 && (await left()).some((name) => names.includes(name));
}

export async function engineInUse(ctx: LaunchdContext, agentDir: string, id: string, platform: string = process.platform): Promise<boolean> {
	const { paths } = ctx;
	return await staysInUse(async () => {
		if (!isWindows(platform)) {
			const ps = Bun.spawnSync(["ps", "-axww", "-o", "command="], { stdout: "pipe", stderr: "ignore", windowsHide: true });
			if (ps.exitCode !== 0) throw new Error(`ps_failed:${ps.exitCode}`);
			return engineListed(ps.stdout.toString(), paths, id);
		}
		const { enginesLeft } = await import("../supervisor/commands.ts");
		return await engineAnswers(paths, id, () => enginesLeft(ctx, agentDir));
	});
}
