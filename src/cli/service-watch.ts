import { join } from "node:path";
import { readGuardState } from "../engine/schema-guard.ts";
import { SERVICE_NAMES, SERVICE_WATCH_NOTICE, say } from "../server-text.ts";
import { parseState, STATE_FILE, updateDir, updateRunning } from "../update/state.ts";
import { agentState, bootstrap, type LaunchdContext, type LaunchdDeps, ownership, plistPath, RUN_SERVICES, serviceLabels, updaterJob } from "./launchd.ts";

/**
 * The service watch: launchd runs it every minute (watchSpec) and it registers the gateway or the bridge again when launchd
 * no longer has the job, or has it from the plist of another HOME. Its own registration is the wish to keep the services up:
 * `zigmini stop` takes it away, so nothing comes back after a stop. An uninstalled service has no plist and stays away too.
 */

export const WATCH_FILE = "service-watch.json";
/** start, restart and the restarter boot a job out and in within about 5 seconds; only a longer gap is a lost job. */
export const RECHECK_MS = 10_000;
export const MAX_ATTEMPTS = 3;
export const RESET_MS = 60 * 60_000;

interface WatchRecord {
	readonly attempts: number;
	readonly lastAt: number;
	readonly services: readonly (typeof RUN_SERVICES)[number][];
	readonly gaveUp: boolean;
	/** What the gateway has not told the user yet (takeWatchNotice). */
	readonly notice: keyof typeof SERVICE_WATCH_NOTICE | null;
}

function parseText(text: string | null): unknown {
	try {
		return JSON.parse(text ?? "null");
	} catch {
		return null;
	}
}

function readRecord(deps: Pick<LaunchdDeps, "readText">, run: string): WatchRecord | null {
	const value = parseText(deps.readText(join(run, WATCH_FILE))) as Partial<WatchRecord> | null;
	return typeof value?.attempts === "number" ? value as WatchRecord : null;
}

/**
 * state.json alone keeps saying "running" for 20 minutes after a helper died, so its job must run too. The job alone is not enough
 * either: after the result it only waits for the old engine, for hours at worst, and a lost gateway must come back meanwhile.
 */
async function updating(deps: LaunchdDeps, ctx: LaunchdContext): Promise<boolean> {
	const state = parseState(parseText(deps.readText(join(updateDir(ctx.paths.home), STATE_FILE))));
	return updateRunning(state, deps.now()) && await updaterJob(deps, ctx, "npm", "darwin") !== "stopped";
}

function lostServices(deps: LaunchdDeps, ctx: LaunchdContext) {
	return RUN_SERVICES.flatMap((name) => {
		const label = serviceLabels(deps, ctx, name)[0]!;
		const plist = plistPath(ctx.userHome, label);
		const { loaded, path } = agentState(deps, ctx, label);
		if (loaded && (path === null || path === plist)) return [];
		if (ownership(deps.readAgent(plist), ctx, name) !== "ours") return [];
		// `zigmini start` leaves a bridge down that the schema guard refused. The saved refusal is read, not made again: a new
		// one counts as a new refusal, and the gateway would send its notice every minute.
		if (name === "bridge" && readGuardState(ctx.paths.run)?.mode === "enforce") return [];
		return [{ name, label, plist, loaded }];
	});
}

export async function watchServices(deps: LaunchdDeps, ctx: LaunchdContext): Promise<number> {
	const file = join(ctx.paths.run, WATCH_FILE);
	const before = readRecord(deps, ctx.paths.run);
	if (lostServices(deps, ctx).length === 0) {
		if (before !== null && deps.now() - before.lastAt >= RESET_MS) deps.remove(file);
		return 0;
	}
	if (before?.gaveUp) return 1;
	await deps.sleep(RECHECK_MS);
	if (await updating(deps, ctx)) return 0;
	const lost = lostServices(deps, ctx);
	if (lost.length === 0) return 0;
	const services = lost.map(({ name }) => name);
	const save = (record: WatchRecord) => {
		deps.mkdir(ctx.paths.run);
		deps.writeText(file, `${JSON.stringify(record)}\n`);
	};
	const attempts = before?.attempts ?? 0;
	if (attempts >= MAX_ATTEMPTS) {
		deps.err(`${new Date(deps.now()).toISOString()} ${MAX_ATTEMPTS}번 다시 등록한 뒤에도 사라져 복구를 멈춤: ${services.join(", ")}\n`);
		save({ attempts, lastAt: before!.lastAt, services, gaveUp: true, notice: "gave_up" });
		return 1;
	}
	// Saved before the jobs start, so an attempt that never ends still counts.
	save({ attempts: attempts + 1, lastAt: deps.now(), services, gaveUp: false, notice: "restored" });
	let code = 0;
	for (const { label, plist, loaded } of lost) {
		if (loaded) deps.launchctl(["bootout", `gui/${ctx.uid}/${label}`]);
		const booted = await bootstrap(deps, ctx, plist);
		if (booted.code !== 0) code = 1;
		deps.err(`${new Date(deps.now()).toISOString()} ${booted.code === 0 ? "다시 등록함" : `다시 등록 실패(${booted.stderr.trim()})`}: ${label} (${plist})\n`);
	}
	return code;
}

/** The notice the gateway owes the user, once: a recovery when the bridge is ready again, giving up at once. */
export function takeWatchNotice(deps: Pick<LaunchdDeps, "readText" | "writeText">, run: string, ready: boolean): { readonly title: string; readonly note: string } | null {
	const record = readRecord(deps, run);
	if (record === null || record.notice === null || (record.notice === "restored" && !ready)) return null;
	deps.writeText(join(run, WATCH_FILE), `${JSON.stringify({ ...record, notice: null })}\n`);
	const { title, note } = SERVICE_WATCH_NOTICE[record.notice];
	const services = record.services.map((name) => say(SERVICE_NAMES[name])).join(", ");
	return { title: say(title), note: say(note, { services, attempts: MAX_ATTEMPTS }) };
}
