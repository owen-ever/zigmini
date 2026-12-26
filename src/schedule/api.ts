import { statSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { OwnerPrincipal } from "../agent/tool-permissions.ts";
import { defaultChecker } from "../security-check.ts";
import type { Store } from "../store.ts";
import { occurrences, validateRule } from "./run-time.ts";
import { SCHEDULE_LIMIT, ScheduledRunStoreError, type ScheduledRun, type ScheduledRunInput, type SecretFindingCount } from "./run-types.ts";
import type { ScheduledRunEvent, ScheduledRunLoop } from "./runs.ts";
import { MAX_RUNNING_SCRIPTS } from "./runs.ts";
import type { ContentInput, ContentResult } from "./script-runner.ts";
import { unsupportedFeature } from "../runtime/platform.ts";
import { say } from "../server-text.ts";

/**
 * Improvement 477 todo 7: the settings API for scheduled runs. Every route needs a request on the Mac's web port
 * (`trusted`); every change also needs the verified owner (web cookie and page nonce, or an approved device), because
 * any local process can reach the web port and a saved script runs later with nobody watching (plan "운영자 신원").
 */

export const SCHEDULED_RUNS_PATH = "/api/settings/scheduled-runs";

export const SCHEDULE_INPUT_LIMITS = {
	nameChars: 80,
	textChars: 8000,
	scriptBytes: 16 * 1024,
	scriptTimeoutS: { min: 5, max: 600, default: 60 },
	workLimitMin: { min: 10, max: 1440, default: 120 },
} as const;

const RECENT_OCCURRENCES = 5;
/** `once` rules can be far ahead; the repeating ones fire at least once a week. */
const NEXT_WINDOW_MS = 8 * 24 * 60 * 60_000;

export type ScheduleInputError = "invalid_body" | "name_required" | "name_too_long" | "content_required" | "content_too_long" | "invalid_content_kind"
	| "invalid_rule" | "once_in_past" | "secret_in_script" | "cwd_not_directory" | "invalid_limit" | "script_unsupported";

export type ScheduleFields = Omit<ScheduledRunInput, "createdBy">;

export type ScheduleCheck =
	| { readonly ok: true; readonly value: ScheduleFields }
	| { readonly ok: false; readonly code: ScheduleInputError; readonly findings?: readonly SecretFindingCount[]; readonly message?: string };

const checker = defaultChecker();

function field(input: object, key: string): unknown {
	return key in input ? (input as Record<string, unknown>)[key] : undefined;
}

function limit(value: unknown, range: { readonly min: number; readonly max: number; readonly default: number }): number | null {
	if (value === undefined || value === null) return range.default;
	return typeof value === "number" && Number.isInteger(value) && value >= range.min && value <= range.max ? value : null;
}

function contentError(kind: unknown, content: unknown): ScheduleInputError | null {
	if (kind !== "text" && kind !== "script") return "invalid_content_kind";
	if (typeof content !== "string" || content.length === 0) return "content_required";
	const size = kind === "text" ? content.length : Buffer.byteLength(content);
	return size > (kind === "text" ? SCHEDULE_INPUT_LIMITS.textChars : SCHEDULE_INPUT_LIMITS.scriptBytes) ? "content_too_long" : null;
}

/**
 * Parses an untrusted schedule (web form or main's tool, todo 8). An empty `cwd` means `config.omoCwd`. The content is
 * scanned for secrets before anything is saved; a finding answers kinds and counts, never the value.
 */
export function validateScheduleInput(input: unknown, now: number, timeZone: string, config: { readonly omoCwd: string }, platform: string = process.platform): ScheduleCheck {
	if (typeof input !== "object" || input === null || Array.isArray(input)) return { ok: false, code: "invalid_body" };
	const rawName = field(input, "name");
	const name = typeof rawName === "string" ? rawName.trim() : "";
	if (name.length === 0) return { ok: false, code: "name_required" };
	if (name.length > SCHEDULE_INPUT_LIMITS.nameChars) return { ok: false, code: "name_too_long" };
	const rule = validateRule(field(input, "rule"), now, timeZone);
	if (!rule.ok) return { ok: false, code: rule.code };
	const contentKind = field(input, "contentKind");
	const content = field(input, "content");
	const bad = contentError(contentKind, content);
	if (bad !== null || (contentKind !== "text" && contentKind !== "script") || typeof content !== "string") return { ok: false, code: bad ?? "invalid_content_kind" };
	// Improvement 700: the script runner needs /bin/sh and process groups; a written instruction still works on Windows.
	const noScripts = contentKind === "script" ? unsupportedFeature("scheduleScript", platform) : null;
	if (noScripts !== null) return { ok: false, code: "script_unsupported", message: say(noScripts) };
	const rawCwd = field(input, "cwd");
	const cwd = rawCwd === undefined || rawCwd === null || rawCwd === "" ? config.omoCwd : rawCwd;
	if (typeof cwd !== "string" || !isAbsolute(cwd) || statSync(cwd, { throwIfNoEntry: false })?.isDirectory() !== true) return { ok: false, code: "cwd_not_directory" };
	const scriptTimeoutS = limit(field(input, "scriptTimeoutS"), SCHEDULE_INPUT_LIMITS.scriptTimeoutS);
	const workLimitMin = limit(field(input, "workLimitMin"), SCHEDULE_INPUT_LIMITS.workLimitMin);
	if (scriptTimeoutS === null || workLimitMin === null) return { ok: false, code: "invalid_limit" };
	const findings = checker.scan([content]);
	if (findings.length > 0) return { ok: false, code: "secret_in_script", findings: findings.map(({ kind, count }) => ({ kind, count })) };
	const enabled = field(input, "enabled");
	return { ok: true, value: { name, rule: rule.rule, contentKind, content, cwd, scriptTimeoutS, workLimitMin, enabled: typeof enabled === "boolean" ? enabled : true } };
}

type ApiStore = Pick<Store, "listScheduledRuns" | "getScheduledRun" | "createScheduledRun" | "updateScheduledRun" | "deleteScheduledRun"
	| "recentScheduledOccurrences" | "lastStartedOccurrence">;

export interface ScheduledRunsApiDeps {
	readonly store: ApiStore;
	readonly loop: Pick<ScheduledRunLoop, "runNow" | "scriptsRunning" | "reserveScriptSlot">;
	readonly runContent: (input: ContentInput) => Promise<ContentResult>;
	/** The same owner check as the tool permission answers (src/main.ts agentToolClients.principal). */
	readonly owner: (req: Request, trusted: boolean) => OwnerPrincipal | Response;
	readonly publish: (event: ScheduledRunEvent) => void;
	readonly timeZone: string;
	/** config.omoCwd: an empty cwd means this folder. */
	readonly defaultCwd: string;
	readonly clock: () => number;
	/** Improvement 700: the platform whose features decide what a schedule may hold; this computer's when absent. */
	readonly platform?: string;
}

const fail = (error: string, status: number, extra: Record<string, unknown> = {}) => Response.json({ error, ...extra }, { status });

export class ScheduledRunsApi {
	/** Schedules with a test run in flight; a second test of the same schedule gets 409 test_running. */
	private readonly testing = new Set<string>();

	constructor(private readonly deps: ScheduledRunsApiDeps) {}

	/** Answers this API's routes; null for any other path. */
	async handle(req: Request, url: URL, trusted: boolean): Promise<Response | null> {
		const route = this.route(url.pathname);
		if (!route) return null;
		if (!trusted) return fail("forbidden", 403);
		if (route.id === null && route.action === null && req.method === "GET") return this.list();
		const owner = this.deps.owner(req, trusted);
		if (owner instanceof Response) return owner;
		if (route.id === null) return req.method === "POST" && route.action === null ? this.create(req) : fail("method_not_allowed", 405);
		const run = this.deps.store.getScheduledRun(route.id);
		const method = `${req.method} ${route.action ?? ""}`;
		if (!["PUT ", "DELETE ", "POST run", "POST test"].includes(method)) return fail("method_not_allowed", 405);
		if (!run) return fail("not_found", 404);
		try {
			switch (method) {
				case "PUT ":
					return await this.update(req, run);
				case "DELETE ":
					return this.remove(run.id);
				case "POST run":
					return await this.runNow(run);
				default:
					return await this.test(run);
			}
		} catch (error) {
			if (error instanceof ScheduledRunStoreError && error.code === "schedule_not_found") return fail("not_found", 404);
			throw error;
		}
	}

	private route(path: string): { readonly id: string | null; readonly action: "run" | "test" | null } | null {
		if (path === SCHEDULED_RUNS_PATH) return { id: null, action: null };
		if (!path.startsWith(`${SCHEDULED_RUNS_PATH}/`)) return null;
		const parts = path.slice(SCHEDULED_RUNS_PATH.length + 1).split("/");
		const [id, action] = parts;
		if (!id || parts.length > 2) return null;
		if (action === undefined) return { id: decodeURIComponent(id), action: null };
		return action === "run" || action === "test" ? { id: decodeURIComponent(id), action } : null;
	}

	private changed(): void {
		this.deps.publish({ type: "scheduled-runs.updated", conv: "*" });
	}

	private nextAt(run: ScheduledRun, now: number): string | null {
		if (!run.enabled) return null;
		const to = run.rule.kind === "once" ? Number.POSITIVE_INFINITY : now + NEXT_WINDOW_MS;
		const next = occurrences(run.rule, now, to, this.deps.timeZone)[0];
		return next === undefined ? null : new Date(next).toISOString();
	}

	private view(run: ScheduledRun, now: number) {
		return { ...run, nextAt: this.nextAt(run, now), recent: this.deps.store.recentScheduledOccurrences(run.id, RECENT_OCCURRENCES) };
	}

	private list(): Response {
		const now = this.deps.clock();
		// Improvement 700: the web form blocks the script kind by `unsupported` alone, so it is sent only where scripts cannot run.
		const noScripts = unsupportedFeature("scheduleScript", this.deps.platform);
		return Response.json({
			timeZone: this.deps.timeZone,
			limits: { ...SCHEDULE_INPUT_LIMITS, maxSchedules: SCHEDULE_LIMIT, maxRunningScripts: MAX_RUNNING_SCRIPTS },
			runningScripts: this.deps.loop.scriptsRunning,
			defaultCwd: this.deps.defaultCwd,
			schedules: this.deps.store.listScheduledRuns().map((run) => this.view(run, now)),
			...(noScripts === null ? {} : { unsupported: { script: noScripts } }),
		});
	}

	private async body(req: Request): Promise<Record<string, unknown> | null> {
		const body: unknown = await req.json().catch(() => null);
		return typeof body === "object" && body !== null && !Array.isArray(body) ? body as Record<string, unknown> : null;
	}

	private check(input: unknown, now: number): ScheduleCheck {
		return validateScheduleInput(input, now, this.deps.timeZone, { omoCwd: this.deps.defaultCwd }, this.deps.platform);
	}

	private refused(check: Extract<ScheduleCheck, { ok: false }>): Response {
		return fail(check.code, 400, { ...(check.findings ? { findings: check.findings } : {}), ...(check.message ? { message: check.message } : {}) });
	}

	private async create(req: Request): Promise<Response> {
		const now = this.deps.clock();
		const check = this.check(await this.body(req), now);
		if (!check.ok) return this.refused(check);
		try {
			const run = this.deps.store.createScheduledRun({ ...check.value, createdBy: "web" }, new Date(now).toISOString());
			this.changed();
			return Response.json({ schedule: this.view(run, now) }, { status: 201 });
		} catch (error) {
			if (error instanceof ScheduledRunStoreError && error.code === "schedule_limit") return fail("schedule_limit", 409);
			throw error;
		}
	}

	private async update(req: Request, run: ScheduledRun): Promise<Response> {
		const now = this.deps.clock();
		const body = await this.body(req);
		if (!body) return fail("invalid_body", 400);
		const expectedRevision = body.expectedRevision;
		if (typeof expectedRevision !== "number" || !Number.isInteger(expectedRevision)) return fail("revision_required", 400);
		const check = this.check({ enabled: run.enabled, ...body }, now);
		if (!check.ok) return this.refused(check);
		try {
			const next = this.deps.store.updateScheduledRun(run.id, expectedRevision, check.value, new Date(now).toISOString());
			this.changed();
			return Response.json({ schedule: this.view(next, now) });
		} catch (error) {
			if (error instanceof ScheduledRunStoreError && error.code === "revision_conflict") return fail("revision_conflict", 409);
			throw error;
		}
	}

	private remove(id: string): Response {
		if (!this.deps.store.deleteScheduledRun(id)) return fail("not_found", 404);
		this.changed();
		return Response.json({ deleted: id });
	}

	/** Answers only the claim; the script's result shows up later in `recent` and through scheduled-runs.updated. */
	private async runNow(run: ScheduledRun): Promise<Response> {
		const outcome = await this.deps.loop.runNow(run, this.deps.clock());
		if (outcome instanceof Response) return outcome;
		if (outcome === "scripts_busy") return fail("scripts_busy", 409);
		return Response.json({ claim: outcome });
	}

	/** Runs the content once and shows what a real run would turn into; no occurrence, no work. */
	private async test(run: ScheduledRun): Promise<Response> {
		if (this.testing.has(run.id)) return fail("test_running", 409);
		const release = this.deps.loop.reserveScriptSlot(run.contentKind);
		if (!release) return fail("scripts_busy", 409);
		this.testing.add(run.id);
		const started = performance.now();
		try {
			const result = await this.deps.runContent({ contentKind: run.contentKind, content: run.content, cwd: run.cwd, timeoutS: run.scriptTimeoutS,
				schedule: { id: run.id, name: run.name, dueAt: new Date(this.deps.clock()).toISOString(), lastStartedAt: this.deps.store.lastStartedOccurrence(run.id)?.dueAt ?? "" } });
			const failed = result.kind === "failed" ? result : null;
			const counts = (findings: readonly { kind: string; count: number }[] | undefined) => (findings ?? []).map(({ kind, count }) => ({ kind, count }));
			return Response.json({
				kind: result.kind,
				text: result.kind === "output" ? result.text.slice(0, SCHEDULE_INPUT_LIMITS.scriptBytes) : null,
				reason: failed?.reason ?? null,
				stderrHead: failed?.stderrHead ?? null,
				stderrFindings: counts(failed?.stderrFindings),
				findings: counts(failed?.findings),
				durationMs: Math.round(performance.now() - started),
			});
		} finally {
			release();
			this.testing.delete(run.id);
		}
	}
}
