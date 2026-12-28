import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { replaceFile } from "../runtime/replace-file.ts";
import { DAY_MS } from "./collectors/shared.ts";
import type { CleanResult } from "./engine.ts";

/**
 * Improvement 683: Cleanup's "Leftover update files" (collector `update-file`, improvement 680) can be cleaned on a schedule.
 * Why: every update leaves two packages (about 35 MB together) in `<home>/update/`, and an operator who never opens Cleanup
 * keeps them all. The operator asked for an on/off switch with a period of 1, 7 or 30 days or a custom number of days
 * (default 7).
 * - Off by default: the package goes to every install and this moves files on its own, so it runs only once the operator
 *   turns it on.
 * - Only that one collector, through the same engine clean as a pick in Cleanup: the files go to the Trash, each act writes
 *   one audit line (actor "auto"), and the collector's own rules still keep the newest `prev-*.tgz` and the packages of a
 *   running update. No other collector, and never the session or conversation records.
 * - It never starts while an update runs; it runs at the first check after the update ends.
 * - The first run is one period after the switch was turned on, later runs one period after the last run. Both times are
 *   saved in the setting file, so a gateway restart keeps the period.
 */

export const AUTO_CLEAN_PATH = "/api/housekeeping/auto-clean";
export const AUTO_CLEAN_COLLECTOR = "update-file";
export const AUTO_CLEAN_CHOICES: readonly number[] = [1, 7, 30];
/** A day is the smallest step. Past a year the switch would do nothing in practice, and the bound keeps days * DAY_MS safe. */
export const AUTO_CLEAN_MIN_DAYS = 1;
export const AUTO_CLEAN_MAX_DAYS = 365;

export interface AutoCleanSetting {
	readonly enabled: boolean;
	readonly days: number;
	/** When the switch was last turned on (ISO); null while it is off. */
	readonly since: string | null;
	/** When the last automatic clean started (ISO); null before the first one. */
	readonly lastRunAt: string | null;
}

export const AUTO_CLEAN_DEFAULT: AutoCleanSetting = { enabled: false, days: 7, since: null, lastRunAt: null };

export type AutoCleanError = "setting_required" | "enabled_not_boolean" | "days_not_integer" | "days_out_of_range";
export interface AutoCleanUpdate { readonly enabled?: boolean; readonly days?: number }

export interface AutoCleanView {
	readonly enabled: boolean;
	readonly days: number;
	readonly choices: readonly number[];
	readonly min: number;
	readonly max: number;
	readonly lastRunAt: string | null;
	readonly nextRunAt: string | null;
}

function validDays(value: unknown): value is number {
	return Number.isInteger(value) && (value as number) >= AUTO_CLEAN_MIN_DAYS && (value as number) <= AUTO_CLEAN_MAX_DAYS;
}

function isTime(value: unknown): value is string {
	return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

/** A setting that cannot be read as a whole reads as the default: off. An enabled setting needs the time it was turned on. */
export function parseAutoClean(value: unknown): AutoCleanSetting {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return AUTO_CLEAN_DEFAULT;
	const s = value as Record<string, unknown>;
	if (typeof s.enabled !== "boolean" || !validDays(s.days)) return AUTO_CLEAN_DEFAULT;
	const since = isTime(s.since) ? s.since : null;
	if (s.enabled && since === null) return AUTO_CLEAN_DEFAULT;
	return { enabled: s.enabled, days: s.days, since, lastRunAt: isTime(s.lastRunAt) ? s.lastRunAt : null };
}

export function readAutoClean(file: string): AutoCleanSetting {
	try {
		return parseAutoClean(JSON.parse(readFileSync(file, "utf8")));
	} catch {
		return AUTO_CLEAN_DEFAULT;
	}
}

/** Temp file + rename, so a reader never sees half a file. */
export function writeAutoClean(file: string, setting: AutoCleanSetting): void {
	mkdirSync(dirname(file), { recursive: true });
	const tmp = `${file}.tmp`;
	writeFileSync(tmp, `${JSON.stringify(setting, null, 2)}\n`, { mode: 0o600 });
	replaceFile(tmp, file);
}

export function nextRunAt(setting: AutoCleanSetting): number | null {
	if (!setting.enabled || setting.since === null) return null;
	const since = Date.parse(setting.since);
	const base = setting.lastRunAt === null ? since : Math.max(since, Date.parse(setting.lastRunAt));
	return base + setting.days * DAY_MS;
}

/** The body of PUT /api/housekeeping/auto-clean: `{ enabled?: boolean, days?: integer 1..365 }` with at least one field. */
export function parseAutoCleanUpdate(body: unknown): AutoCleanUpdate | AutoCleanError {
	if (typeof body !== "object" || body === null || Array.isArray(body)) return "setting_required";
	const b = body as Record<string, unknown>;
	const hasEnabled = "enabled" in b;
	const hasDays = "days" in b;
	if (!hasEnabled && !hasDays) return "setting_required";
	if (hasEnabled && typeof b.enabled !== "boolean") return "enabled_not_boolean";
	if (hasDays && !Number.isInteger(b.days)) return "days_not_integer";
	if (hasDays && !validDays(b.days)) return "days_out_of_range";
	return { ...(hasEnabled ? { enabled: b.enabled as boolean } : {}), ...(hasDays ? { days: b.days as number } : {}) };
}

/**
 * Turning the switch on starts the period now; turning it off forgets that start. A new period keeps both times, so it
 * counts from the same start or last run.
 */
export function applyAutoCleanUpdate(setting: AutoCleanSetting, update: AutoCleanUpdate, now: number): AutoCleanSetting {
	const enabled = update.enabled ?? setting.enabled;
	const since = !enabled ? null : setting.enabled ? setting.since : new Date(now).toISOString();
	return { enabled, days: update.days ?? setting.days, since, lastRunAt: setting.lastRunAt };
}

export function autoCleanView(setting: AutoCleanSetting): AutoCleanView {
	const next = nextRunAt(setting);
	return {
		enabled: setting.enabled,
		days: setting.days,
		choices: AUTO_CLEAN_CHOICES,
		min: AUTO_CLEAN_MIN_DAYS,
		max: AUTO_CLEAN_MAX_DAYS,
		lastRunAt: setting.lastRunAt,
		nextRunAt: next === null ? null : new Date(next).toISOString(),
	};
}

export type AutoCleanTick = "off" | "not_due" | "update_running" | "busy" | "ran" | "failed";

export interface AutoCleanDeps {
	/** `<data>/auto-clean.json` (runtimePaths().autoCleanFile). */
	readonly file: string;
	readonly now: () => number;
	/** True until the update helper has ended (src/update/state.ts updateUnfinished). */
	readonly updateRunning: () => Promise<boolean>;
	/** The engine clean of AUTO_CLEAN_COLLECTOR only, actor "auto". */
	readonly clean: () => Promise<CleanResult>;
	readonly log: (line: string) => void;
}

export interface AutoClean {
	tick(): Promise<AutoCleanTick>;
	handle(req: Request): Promise<Response | null>;
}

export function createAutoClean(deps: AutoCleanDeps): AutoClean {
	let running = false;
	const run = async (now: number): Promise<AutoCleanTick> => {
		try {
			const result = await deps.clean();
			deps.log(`auto-clean: ${result.cleaned.length} cleaned, ${result.failed.length} failed, ${result.kept.length} kept`);
			return "ran";
		} catch (error) {
			deps.log(`auto-clean failed: ${error instanceof Error ? error.message : String(error)}`);
			return "failed";
		} finally {
			// Saved whatever the run did, so a failing run waits a period instead of repeating at every check. The file is
			// read again because the operator may have changed the setting while the run went on.
			writeAutoClean(deps.file, { ...readAutoClean(deps.file), lastRunAt: new Date(now).toISOString() });
		}
	};
	const bad = (error: AutoCleanError) => Response.json({ error, min: AUTO_CLEAN_MIN_DAYS, max: AUTO_CLEAN_MAX_DAYS }, { status: 400 });
	return {
		async tick() {
			if (running) return "busy";
			const next = nextRunAt(readAutoClean(deps.file));
			if (next === null) return "off";
			const now = deps.now();
			if (now < next) return "not_due";
			running = true;
			try {
				return await deps.updateRunning() ? "update_running" : await run(now);
			} finally {
				running = false;
			}
		},

		async handle(req) {
			if (new URL(req.url).pathname !== AUTO_CLEAN_PATH) return null;
			if (req.method === "GET") return Response.json(autoCleanView(readAutoClean(deps.file)));
			if (req.method !== "PUT") return null;
			const update = parseAutoCleanUpdate(await req.json().catch(() => null));
			if (typeof update === "string") return bad(update);
			const saved = applyAutoCleanUpdate(readAutoClean(deps.file), update, deps.now());
			writeAutoClean(deps.file, saved);
			return Response.json(autoCleanView(saved));
		},
	};
}
