import { onLanguageChange, registerStrings, t } from "./i18n.js";
import strings from "./i18n/gc.js";

registerStrings(strings);

// Improvement 66 (plan Todo 24): the settings cleanup area. Only decisions live here, with no DOM, so test/unit/gc-web.test.ts
// can exercise them. The gateway lists candidates at GET /api/gc and cleans only the ids the user ticked.

export const GC_PATH = "/api/gc";
export const GC_CLEAN_PATH = "/api/gc/clean";
export let KIND_LABELS;
export let GC_EMPTY_LINE = t("gc.empty");
export let GC_FAILED_LINE = t("gc.failed");
function refreshStrings() {
	KIND_LABELS = Object.freeze({
		"db-backup": t("gc.dbBackup"),
		"omo-version": t("gc.omoVersion"),
		"update-file": t("gc.updateFile"),
		"temp-dir": t("gc.tempDir"),
		"rpc-daemon": t("gc.rpcDaemon"),
		"persona-trash": t("gc.personaTrash"),
	});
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

export function gcView(report) {
	if (report === null || typeof report !== "object" || !Array.isArray(report.candidates)) return { summary: t("gc.failed"), rows: [], error: true };
	const rows = report.candidates.map((c) => ({
		id: c.id,
		label: `${KIND_LABELS[c.kind] ?? c.kind} · ${c.target.slice(c.target.lastIndexOf("/") + 1)}`,
		sub: `${c.reason} · ${formatAge(c.ageMs)} · ${formatBytes(c.bytes)}`,
		title: c.target,
	}));
	const summary = rows.length === 0 ? t("gc.empty") : t("gc.summary", { count: rows.length, bytes: formatBytes(report.bytes) });
	return { summary, rows, error: false };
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
	const missing = result?.missing?.length ?? 0;
	return t("gc.cleanResult", { cleaned, failed: failed > 0 ? t("gc.failedCount", { count: failed }) : "", missing: missing > 0 ? t("gc.missingCount", { count: missing }) : "" });
}
