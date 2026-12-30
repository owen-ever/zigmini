import { onLanguageChange, registerStrings, t } from "./i18n.js";
import strings from "./i18n/gc.js";

registerStrings(strings);

// Improvement 66 and housekeeping todo 13: the settings cleanup area. Only decisions live here, with no DOM, so
// test/unit/gc-web.test.ts can exercise them. The gateway lists candidates by role at GET /api/housekeeping (상태 정리 rows
// wait for main, 회수 rows can be ticked, kept items are information) and cleans only the ids the user ticked.

export const HOUSEKEEPING_PATH = "/api/housekeeping";
export const HOUSEKEEPING_CLEAN_PATH = "/api/housekeeping/clean";
export const HOUSEKEEPING_AUDIT_PATH = "/api/housekeeping/audit";
export const AUDIT_LINES = 20;
export const ROLES = Object.freeze(["reconcile", "gc"]);
export let KIND_LABELS;
export let GC_EMPTY_LINE = t("gc.empty");
export let GC_FAILED_LINE = t("gc.failed");
let REASON_LABELS;
// Every code with a `gc.reason.<code>` entry in the dictionary; test/unit/gc-web.test.ts checks that every code the
// collectors, the engine and the API emit has one.
const REASON_CODES = Object.keys(strings.en).filter((key) => key.startsWith("gc.reason.")).map((key) => key.slice("gc.reason.".length));
function refreshStrings() {
	KIND_LABELS = Object.freeze({
		"db-backup": t("gc.dbBackup"),
		"omo-version": t("gc.omoVersion"),
		"update-file": t("gc.updateFile"),
		"temp-dir": t("gc.tempDir"),
		"rpc-daemon": t("gc.rpcDaemon"),
		"agent-trash": t("gc.agentTrash"),
		"agent-file-trash": t("gc.agentFileTrash"),
		"agent-drafts": t("gc.agentDrafts"),
		"orphan-test-process": t("gc.orphanTestProcess"),
		worktree: t("gc.worktree"),
		"work-worktree": t("gc.workWorktree"),
		"docker-image": t("gc.dockerImage"),
		"docker-build-cache": t("gc.dockerBuildCache"),
		"reconcile-work": t("gc.reconcileWork"),
		"attachment-cleanup": t("gc.attachmentCleanup"),
	});
	REASON_LABELS = Object.freeze(Object.fromEntries(REASON_CODES.map((code) => [code, t(`gc.reason.${code}`)])));
	GC_EMPTY_LINE = t("gc.empty");
	GC_FAILED_LINE = t("gc.failed");
}
refreshStrings();
onLanguageChange(refreshStrings);

export function formatBytes(bytes) {
	if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return t("gc.unknownSize");
	const units = [["GB", 1024 ** 3], ["MB", 1024 ** 2], ["KB", 1024]];
	for (const [unit, size] of units) if (bytes >= size) return `${(bytes / size).toFixed(bytes >= 10 * size ? 0 : 1)}${unit}`;
	return `${bytes}B`;
}

export function formatAge(ms) {
	const minutes = Math.floor(Math.max(0, ms) / 60_000);
	if (minutes >= 1440) return t("gc.ageDays", { count: Math.floor(minutes / 1440) });
	if (minutes >= 60) return t("gc.ageHours", { count: Math.floor(minutes / 60) });
	return t("gc.ageMinutes", { count: minutes });
}

// A reason is either a sentence the gateway already wrote in the UI language (the six old kinds) or a code of a newer
// collector (`old_tag`, `reconcile_confirm_no_report`); a code the dictionary does not know is shown as written.
// `kept:<why>` (a picked item a rule now keeps, in a failed clean or the log) reads as the kept line with the label of <why>.
export function reasonLabel(reason) {
	if (reason.startsWith("kept:")) return t("gc.keptReason", { why: reasonLabel(reason.slice("kept:".length)) });
	return REASON_LABELS[reason] ?? reason;
}

function kindLabel(collector) {
	return KIND_LABELS[collector] ?? collector;
}

// The last segment of a path, or the tag of an image reference (`zigmini-gateway:0.7.0-beta.3`); a target with spaces is
// a description, not a name.
function shortName(target) {
	if (target.includes(" ")) return null;
	return target.slice((target.includes("/") ? target.lastIndexOf("/") : target.lastIndexOf(":")) + 1);
}

function rowLabel(collector, name) {
	return name === null ? kindLabel(collector) : `${kindLabel(collector)} · ${name}`;
}

// Only an open 회수 candidate can be ticked: a 상태 정리 row waits for main and a kept item is information. "Cannot be
// undone" marks a tickable row whose collector cannot restore what it removes (Docker images).
export function rowFlags(role, kept, reversibility) {
	const selectable = role === "gc" && !kept;
	return { selectable, irreversible: selectable && reversibility === "irreversible" };
}

function candidateRow(role, c) {
	const flags = rowFlags(role, false, c.reversibility);
	const reconcile = role === "reconcile";
	const parts = [reasonLabel(c.reason)];
	if (!reconcile) parts.push(...(typeof c.ageMs === "number" ? [formatAge(c.ageMs)] : []), formatBytes(c.bytes));
	return {
		id: c.id,
		role,
		selectable: flags.selectable,
		label: rowLabel(c.collector, reconcile ? c.details?.title ?? c.target : shortName(c.target)),
		sub: parts.join(" · "),
		title: c.target,
		badge: flags.irreversible ? t("gc.irreversible") : null,
		note: reconcile ? t(c.details?.kind === "close" ? "gc.reconcileClosed" : "gc.reconcileNote") : null,
	};
}

function keptRow(role, k) {
	return {
		id: k.id,
		role,
		selectable: false,
		label: rowLabel(k.collector, shortName(k.target)),
		sub: `${reasonLabel(k.why)} · ${formatBytes(k.bytes)}`,
		title: k.target,
		badge: null,
		note: null,
	};
}

/** What gcView draws while the list request is under way. */
export const GC_CHECKING = Object.freeze({ checking: true });

// Bug 896: each opening of the settings sent its own list request, and a browser opens only six connections to one
// address, so a slow scan opened six times held every other request of the page. A call while one is under way therefore
// sends nothing and shares its end. `render` gets GC_CHECKING first, then the body, or null when no result came.
export function gcLoader(fetchPage, render) {
	let pending = null;
	const load = async () => {
		let body = null;
		try {
			const res = await fetchPage(HOUSEKEEPING_PATH);
			if (res.ok) body = await res.json();
		} catch {
			// No result: the body stays null and reads as the failure line.
		}
		render(body);
	};
	return () => {
		if (pending === null) {
			render(GC_CHECKING);
			pending = load().finally(() => { pending = null; });
		}
		return pending;
	};
}

// One group per role, 상태 정리 first. `count` is the open candidates; kept items follow them as read-only rows and a group
// with no rows at all is hidden. The summary counts both roles and shows the 회수 bytes. While the list is being checked
// there are no rows, so none of the old ones can be ticked.
export function gcView(report) {
	if (report === GC_CHECKING) return { summary: t("gc.checking"), groups: [], error: false };
	const roles = report?.roles;
	if (roles === null || typeof roles !== "object" || !ROLES.every((role) => Array.isArray(roles[role]?.candidates))) return { summary: t("gc.failed"), groups: [], error: true };
	const groups = ROLES.map((role) => {
		const kept = Array.isArray(roles[role].kept) ? roles[role].kept : [];
		const rows = [...roles[role].candidates.map((c) => candidateRow(role, c)), ...kept.map((k) => keptRow(role, k))];
		return { role, title: t(`gc.role.${role}`), count: roles[role].candidates.length, hidden: rows.length === 0, rows };
	});
	const count = groups.reduce((sum, group) => sum + group.count, 0);
	const summary = count === 0 ? t("gc.empty") : t("gc.summary", { count, bytes: formatBytes(roles.gc.bytes) });
	return { summary, groups, error: false };
}

// Improvement 142: the select-all box beside the summary. It is hidden with no rows, checked when every row is ticked and
// indeterminate when only some are.
export function selectAllState(ticked, total) {
	return { hidden: total === 0, checked: total > 0 && ticked === total, indeterminate: ticked > 0 && ticked < total };
}

// A click on select-all ticks every row unless every row was already ticked; then it clears them all.
export function selectAllTarget(ticked, total) {
	return ticked < total;
}

export function cleanRequest(ids) {
	return { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: [...ids] }) };
}

export function cleanResultLine(result) {
	const cleaned = result?.cleaned?.length ?? 0;
	const failed = result?.failed?.length ?? 0;
	const kept = result?.kept?.length ?? 0;
	const missing = result?.missing?.length ?? 0;
	return t("gc.cleanResult", {
		cleaned,
		failed: failed > 0 ? t("gc.failedCount", { count: failed }) : "",
		kept: kept > 0 ? t("gc.keptCount", { count: kept }) : "",
		missing: missing > 0 ? t("gc.missingCount", { count: missing }) : "",
	});
}

function auditRow(line) {
	const what = rowLabel(line.collector, line.target === null ? null : shortName(line.target));
	const error = reasonLabel(line.error ?? "");
	// A keep line (an automatic collector left the item, improvement 470) carries its reason in evidence.why.
	const outcome = line.verdict === "error" ? t("gc.audit.error", { error })
		: line.verdict === "keep" ? t("gc.keptReason", { why: reasonLabel(String(line.evidence?.why ?? "")) })
		: line.ok ? t(`gc.method.${line.method}`) : t("gc.audit.failedLine", { error });
	return { at: line.at, text: `${t(`gc.actor.${line.actor}`)} · ${what} · ${outcome}`, title: line.target ?? "", error: !line.ok };
}

// 기록 보기: the audit lines GET /api/housekeeping/audit returned (oldest first), newest first for reading.
export function auditView(body) {
	if (body === null || typeof body !== "object" || !Array.isArray(body.lines)) return { line: t("gc.audit.failed"), error: true, rows: [] };
	const rows = body.lines.map(auditRow).reverse();
	return { line: rows.length === 0 ? t("gc.audit.empty") : "", error: false, rows };
}

// Improvement 683: the gateway can clean the "Leftover update files" items (collector update-file) by itself, once per
// period. It is off by default because it moves files without a click: until the user turns the switch on, ticking rows
// in the list stays the only way anything is removed. GET and PUT /api/housekeeping/auto-clean answer with the same body.
// Only decisions live here; the gateway alone checks the values (a whole number of days from its `min` to its `max`).
export const AUTO_CLEAN_PATH = "/api/housekeeping/auto-clean";
// The periods the select offers. Any other saved number of days is the user's own and reads as the custom choice.
const AUTO_CLEAN_CHOICES = Object.freeze([1, 7, 30]);

// What the controls show for an answer: `choice` is the value of the select and `custom` the text of the number input
// (only when the saved days are none of the choices). The status names the next run while the switch is on and the last
// run once there was one; `formatTime` (dateTimeLabel of app.js) writes their times. A body that is not the setting (the
// gateway did not answer) reads as the defaults, off and 7 days, with the failure line.
export function autoCleanView(body, formatTime) {
	if (body === null || typeof body !== "object" || typeof body.enabled !== "boolean" || !Number.isInteger(body.days)) {
		return { error: true, enabled: false, choice: "7", custom: "", status: t("gc.auto.failed") };
	}
	const preset = AUTO_CLEAN_CHOICES.includes(body.days);
	const times = [];
	if (body.enabled && typeof body.nextRunAt === "string") times.push(t("gc.auto.next", { time: formatTime(body.nextRunAt) }));
	if (typeof body.lastRunAt === "string") times.push(t("gc.auto.last", { time: formatTime(body.lastRunAt) }));
	return { error: false, enabled: body.enabled, choice: preset ? String(body.days) : "custom", custom: preset ? "" : String(body.days), status: times.join(" · ") };
}

// One change per PUT: `{ enabled }` from the switch or `{ days }` from the period.
export function autoCleanRequest(change) {
	return { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(change) };
}

// The days to send for the text of the custom input. A text that is no number (empty, "abc") goes as null, which the
// gateway answers with days_not_integer; a number goes as typed (2.5, 400), because the gateway checks it.
export function autoCleanDays(text) {
	const typed = text.trim();
	const days = Number(typed);
	return typed === "" || !Number.isFinite(days) ? null : days;
}

// The line for a change the gateway refused or that did not reach it. A refusal carries a code: the four codes of the
// setting read as a sentence with the range the gateway sent, and a code the dictionary does not know shows as written.
// Without a code `fallback` names the failure (the HTTP status or the network error).
export function autoCleanErrorLine(body, fallback) {
	const code = typeof body?.error === "string" ? body.error : null;
	if (code !== null && Object.hasOwn(strings.en, `gc.auto.error.${code}`)) return t(`gc.auto.error.${code}`, { min: body.min, max: body.max });
	return t("gc.auto.saveFailed", { error: code ?? fallback });
}
