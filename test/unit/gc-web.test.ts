import { expect, test } from "bun:test";
import { setLanguage } from "../../web/i18n.js";
import {
	AUDIT_LINES, auditView, AUTO_CLEAN_PATH, autoCleanDays, autoCleanRequest, cleanRequest, cleanResultLine, formatAge, formatBytes, GC_EMPTY_LINE, GC_FAILED_LINE, gcView,
	HOUSEKEEPING_AUDIT_PATH, HOUSEKEEPING_CLEAN_PATH, HOUSEKEEPING_PATH, KIND_LABELS, reasonLabel,
} from "../../web/gc.js";
import * as web from "../../web/gc.js";
import strings from "../../web/i18n/gc.js";
import { emittedReasonCodes, GUARDS, REPORT, VIEW } from "./gc-web.guards.ts";
import { HOUSEKEEPING_AUDIT_PATH as SERVER_AUDIT_PATH, HOUSEKEEPING_CLEAN_PATH as SERVER_CLEAN_PATH, HOUSEKEEPING_PATH as SERVER_PATH } from "../../src/housekeeping/api.ts";
import { AUTO_CLEAN_PATH as SERVER_AUTO_CLEAN_PATH, parseAutoCleanUpdate } from "../../src/housekeeping/auto-clean.ts";
import { registry, type RegistryDeps } from "../../src/housekeeping/registry.ts";

setLanguage("ko");

// Improvement 66 and housekeeping todo 13: the 설정 "정리" area. Decisions live in web/gc.js; the app.js wiring is checked on its source.

const read = (path: string) => Bun.file(new URL(path, import.meta.url)).text();

test("the web client and the gateway use the same housekeeping paths, and the log shows 20 lines", () => {
	expect([HOUSEKEEPING_PATH, HOUSEKEEPING_CLEAN_PATH, HOUSEKEEPING_AUDIT_PATH]).toEqual([SERVER_PATH, SERVER_CLEAN_PATH, SERVER_AUDIT_PATH]);
	expect(AUDIT_LINES).toBe(20);
});

test("sizes and ages read as short Korean labels", () => {
	expect([formatBytes(512), formatBytes(2048), formatBytes(48 * 1024 ** 2), formatBytes(1.5 * 1024 ** 3), formatBytes(null), formatBytes(-1)])
		.toEqual(["512B", "2.0KB", "48MB", "1.5GB", "크기 알 수 없음", "크기 알 수 없음"]);
	expect([formatAge(59_000), formatAge(3 * 3_600_000), formatAge(40 * 86_400_000), formatAge(-5)]).toEqual(["0분", "3시간", "40일", "0분"]);
});

test("the view groups the report by role in Korean and English, with the failure and empty lines", () => {
	expect(gcView(REPORT)).toEqual(VIEW);
	expect(gcView({ kind: "npm", roles: { reconcile: { candidates: [], kept: [] }, gc: { bytes: 0, candidates: [], kept: [] } } }).summary).toBe(GC_EMPTY_LINE);
	for (const body of [null, "x", { candidates: [] }]) expect(gcView(body)).toEqual({ summary: GC_FAILED_LINE, groups: [], error: true });
	setLanguage("en");
	try {
		const view = gcView(REPORT);
		expect(view.summary).toBe("4 candidates · 2.0GB");
		expect(view.groups.map((g) => g.title)).toEqual(["Work state", "Reclaim"]);
		const [confirm, closed] = view.groups[0]!.rows;
		expect([confirm!.label, confirm!.sub, confirm!.note]).toEqual(["Work state · 메모 화면 손보기", "The work session stopped after receiving the command, but it sent no report", "Main will ask you to confirm"]);
		expect(closed!.note).toBe("Closed from evidence");
		const [backup, image, cache] = view.groups[1]!.rows;
		expect(backup!.sub).toBe("최근 10개 밖이고 30일 지남 · 40 days · 4.0KB");
		expect([image!.label, image!.sub, image!.badge]).toEqual(["Gateway Docker image · 0.7.0-beta.3", "Old tag, not dev or previous · 12 days · 2.0GB", "Cannot be undone"]);
		expect([cache!.label, cache!.sub, cache!.selectable]).toEqual(["Docker build cache", "Shared with other projects, size only · 3.0GB", false]);
	} finally {
		setLanguage("ko");
	}
});

test("every registered collector has a label, reason codes read as natural text and server sentences pass through", () => {
	const names = registry({} as unknown as RegistryDeps).map((c) => c.name);
	expect(names).toHaveLength(13);
	for (const lang of ["ko", "en"] as const) {
		setLanguage(lang);
		for (const name of names) expect(web.KIND_LABELS[name], `${lang} ${name}`).toMatch(/\S/);
		for (const code of ["old_tag", "shared_build_cache", "shared_with_other_projects", "in_use", "protected_tag", "not_merged_into_dev", "uncommitted_changes", "younger_than_7_days",
			"reconcile_session_closed", "reconcile_cancel_unreachable", "reconcile_confirm_undelivered", "reconcile_confirm_no_report", "reconcile_confirm_unreachable"]) {
			expect(web.reasonLabel(code), `${lang} ${code}`).not.toBe(code);
			expect(web.reasonLabel(code)).not.toMatch(/_/);
		}
	}
	setLanguage("ko");
	expect(reasonLabel("최근 10개 밖이고 30일 지남")).toBe("최근 10개 밖이고 30일 지남");
	expect(reasonLabel("some_unknown_code")).toBe("some_unknown_code");
	expect(KIND_LABELS["reconcile-work"]).toBe("작업 상태");
});

test("every reason code the housekeeping collectors, engine and API emit has a Korean and an English label", () => {
	const codes = emittedReasonCodes();
	for (const code of ["has_parent", "temp_path_exists", "stat_failed", "process_check_failed", "docker_ps_failed", "old_tag", "reconcile_session_closed", "confirm_through_main"]) {
		expect(codes).toContain(code);
	}
	for (const lang of ["ko", "en"] as const) {
		setLanguage(lang);
		for (const code of codes) {
			expect((strings[lang] as Record<string, string>)[`gc.reason.${code}`], `${lang} ${code}`).toMatch(/\S/);
			expect(reasonLabel(code), `${lang} ${code}`).not.toBe(code);
		}
	}
	setLanguage("ko");
});

test("cleaning posts only the ticked ids and reports what happened, including items a rule kept", () => {
	expect(cleanRequest(new Set(["a", "b"]))).toEqual({ method: "POST", headers: { "content-type": "application/json" }, body: '{"ids":["a","b"]}' });
	expect(cleanResultLine({ cleaned: [{}, {}], failed: [], kept: [], missing: [] })).toBe("정리함 2개");
	expect(cleanResultLine({ cleaned: [], failed: [{}], kept: [{}], missing: [{}, {}] })).toBe("정리함 0개, 실패 1개, 규칙이 남긴 항목 1개, 이미 후보가 아닌 항목 2개");
	expect(cleanResultLine({ cleaned: [], failed: [], missing: [] })).toBe("정리함 0개");
});

test("the cleanup log reads newest first with who, what and the outcome, and has empty and failure lines", () => {
	const lines = [
		{ at: "2026-11-04T07:00:00.000Z", trigger: "start", actor: "auto", collector: "rpc-daemon", id: "rpc-daemon:12", target: "pid 12", verdict: "act", evidence: {}, method: "sigterm", ok: true },
		{ at: "2026-11-04T07:01:00.000Z", trigger: "web_open", actor: "auto", collector: "docker-image", id: null, target: null, verdict: "error", evidence: null, method: null, ok: false, error: "docker_failed" },
		{ at: "2026-11-04T07:02:00.000Z", trigger: null, actor: "operator", collector: "db-backup", id: "db-backup:/h/data/backups/a.sqlite", target: "/h/data/backups/a.sqlite", verdict: "act", evidence: {}, method: "trash", ok: true },
		{ at: "2026-11-04T07:03:00.000Z", trigger: null, actor: "operator", collector: "docker-image", id: "docker-image:0.7.0-beta.3", target: "zigmini-gateway:0.7.0-beta.3", verdict: "act", evidence: {}, method: "docker_rmi", ok: false, error: "exit_1" },
	];
	expect(auditView({ lines })).toEqual({ line: "", error: false, rows: [
		{ at: "2026-11-04T07:03:00.000Z", text: "운영자 · 게이트웨이 Docker 이미지 · 0.7.0-beta.3 · 실패: exit_1", title: "zigmini-gateway:0.7.0-beta.3", error: true },
		{ at: "2026-11-04T07:02:00.000Z", text: "운영자 · DB 백업 · a.sqlite · 휴지통으로 옮김", title: "/h/data/backups/a.sqlite", error: false },
		{ at: "2026-11-04T07:01:00.000Z", text: "자동 · 게이트웨이 Docker 이미지 · 검사 실패: docker_failed", title: "", error: true },
		{ at: "2026-11-04T07:00:00.000Z", text: "자동 · 이전 RPC 데몬 · 프로세스 종료함", title: "pid 12", error: false },
	] });
	const viaMain = { at: "2026-11-04T07:04:00.000Z", trigger: null, actor: "operator", collector: "reconcile-work", id: "reconcile:reconcile_confirm_no_report:c1", target: "w1", verdict: "act", evidence: {}, method: null, ok: false, error: "confirm_through_main" };
	expect(auditView({ lines: [viaMain] }).rows[0]!.text).toBe("운영자 · 작업 상태 · w1 · 실패: 작업 상태는 main이 확인해야 합니다");
	expect(auditView({ lines: [] })).toEqual({ line: "아직 정리 기록이 없습니다", error: false, rows: [] });
	for (const body of [null, "x", { lines: "no" }]) expect(auditView(body)).toEqual({ line: "정리 기록을 읽지 못했습니다", error: true, rows: [] });
});

test("the settings card has the 정리 area with the log, and app.js loads it on open and cleans only ticked enabled rows", async () => {
	const html = await read("../../web/index.html");
	for (const id of ["gc-title", "gc-summary", "gc-list", "gc-message", "gc-audit", "gc-clean", "gc-audit-list"]) expect(html).toContain(`id="${id}"`);
	expect(html).toMatch(/id="gc-clean" disabled/);
	expect(html).toMatch(/<button type="button" class="text-btn" id="gc-audit" aria-expanded="false" aria-controls="gc-audit-list" data-i18n="settings\.gc\.audit">[^<]+<\/button>/);
	expect(html).toMatch(/<ul class="gc-audit" id="gc-audit-list" data-i18n-attr="aria-label:settings\.gc\.audit\.label" hidden><\/ul>/);
	const app = await read("../../web/app.js");
	const open = app.slice(app.indexOf("function openSettings()"), app.indexOf("function closeSettings()"));
	expect(open).toContain("gcEls.auditList.hidden = true;");
	expect(open).toContain("void loadGc();");
	const click = app.slice(app.indexOf("gcEls.clean.onclick"), app.indexOf("function openSettings()"));
	expect(click).toContain("const ids = gcTicked();");
	expect(click).toContain("if (ids.length === 0) return;");
	expect(click).toContain("fetch(HOUSEKEEPING_CLEAN_PATH, cleanRequest(ids))");
	expect(click).toContain("if (!gcEls.auditList.hidden) await loadGcAudit();");
	expect(app).toContain('querySelectorAll("input[type=checkbox]:enabled")');
	expect(app).toContain('querySelectorAll("input[type=checkbox]:enabled:checked")');
	expect(app).toContain('const loadGc = gcLoader((path) => fetch(path, { cache: "no-store" }), renderGc);');
	const audit = app.slice(app.indexOf("function renderGcAudit()"), app.indexOf("gcEls.clean.onclick"));
	expect(audit).toContain("fetch(`${HOUSEKEEPING_AUDIT_PATH}?limit=${AUDIT_LINES}`, { cache: \"no-store\" })");
	expect(audit).toContain("gcEls.audit.onclick");
	expect(audit).toContain("`${dateTimeLabel(row.at)} · ${row.text}`");
});

test("a 상태 정리 row has no box, a kept row has a disabled box, and the badge and note are drawn when the view has them", async () => {
	const app = await read("../../web/app.js");
	const row = app.slice(app.indexOf("function gcRow("), app.indexOf("function gcGroup("));
	expect(row).toContain('if (row.role === "reconcile") {');
	expect(row).toContain('mark.className = "gc-mark";');
	expect(row).toContain("box.disabled = !row.selectable;");
	expect(row).toContain('const kept = row.role === "gc" && !row.selectable;');
	expect(row).toContain('line.className = kept ? "gc-row readonly" : "gc-row";');
	expect(row).toContain("if (row.badge !== null) {");
	expect(row).toContain('badge.className = "gc-badge";');
	expect(row).toContain("if (row.note !== null) {");
	expect(row).toContain('note.className = "gc-note";');
	const group = app.slice(app.indexOf("function gcGroup("), app.indexOf("function renderGc("));
	expect(group).toContain("li.hidden = group.hidden;");
	expect(group).toContain("count.textContent = String(group.count);");
	expect(group).toContain("rows.append(...group.rows.map(gcRow));");
	const css = await read("../../web/style.css");
	for (const rule of [".gc-group-head", ".gc-count", ".gc-row.readonly", ".gc-mark", ".gc-badge", ".gc-note", ".gc-audit"]) expect(css).toContain(rule);
});

for (const guard of GUARDS) test(`gc-web guard: ${guard.name}`, () => guard.run({ ...web, setLanguage }));

test("bug 896: however often Settings is opened, app.js has one list request under way", async () => {
	const app = await read("../../web/app.js");
	const source = app.slice(app.search(/^(?:async function|const) loadGc\b/m), app.indexOf("function renderGcAudit()"));
	const sent: string[] = [];
	const drawn: unknown[] = [];
	let answer!: (res: unknown) => void;
	const open = new Promise((resolve) => { answer = resolve; });
	const fetchPage = (path: string, init: RequestInit) => {
		sent.push(`${path} ${init.cache}`);
		return open;
	};
	const loadGc = new Function("gcLoader", "HOUSEKEEPING_PATH", "fetch", "renderGc", "gcEls", `${source}\nreturn loadGc;`)(
		web.gcLoader, HOUSEKEEPING_PATH, fetchPage, (body: unknown) => drawn.push(body), { clean: {} }) as () => Promise<void>;
	const calls = Array.from({ length: 6 }, () => loadGc());
	expect(sent).toEqual([`${HOUSEKEEPING_PATH} no-store`]);
	answer({ ok: true, json: async () => REPORT });
	await Promise.all(calls);
	expect(drawn).toEqual([web.GC_CHECKING, REPORT]);
});

test("improvement 683: the web uses the gateway's auto-clean path, sends what the gateway reads, and has a sentence in both languages for every reason a change is refused", () => {
	expect(AUTO_CLEAN_PATH).toBe(SERVER_AUTO_CLEAN_PATH);
	const sent = (change: Parameters<typeof autoCleanRequest>[0]) => parseAutoCleanUpdate(JSON.parse(autoCleanRequest(change).body));
	expect([sent({ enabled: true }), sent({ days: autoCleanDays("14") })]).toEqual([{ enabled: true }, { days: 14 }]);
	const refused = [sent({}), sent({ days: autoCleanDays("abc") }), sent({ days: autoCleanDays("") }), sent({ days: autoCleanDays("2.5") }), sent({ days: autoCleanDays("0") }), sent({ days: autoCleanDays("366") })].map(String);
	expect(refused).toEqual(["setting_required", "days_not_integer", "days_not_integer", "days_not_integer", "days_out_of_range", "days_out_of_range"]);
	for (const lang of ["ko", "en"] as const) {
		for (const code of [...refused, "enabled_not_boolean"]) expect((strings[lang] as Record<string, string>)[`gc.auto.error.${code}`], `${lang} ${code}`).toMatch(/\S/);
	}
});

test("improvement 142: the 전체 선택 box sits beside the summary and app.js ticks or clears every enabled row with it", async () => {
	const html = await read("../../web/index.html");
	const label = html.slice(html.indexOf('id="gc-title"'), html.indexOf('id="gc-list"'));
	expect(label).toMatch(/id="gc-summary"[^]*<label class="gc-all" id="gc-all-label" hidden><input type="checkbox" id="gc-all"><span data-i18n="settings\.gc\.selectAll">[^<]+<\/span><\/label>/);
	const app = await read("../../web/app.js");
	const all = app.slice(app.indexOf("gcEls.all.onchange"), app.indexOf("function gcRow("));
	expect(all).toContain("const tick = selectAllTarget(gcTicked().length, boxes.length);");
	expect(all).toContain("for (const box of boxes) box.checked = tick;");
	const sync = app.slice(app.indexOf("function gcSync()"), app.indexOf("gcEls.all.onchange"));
	for (const line of ["selectAllState(ticked, gcBoxes().length)", "gcEls.allLabel.hidden = state.hidden;", "gcEls.all.checked = state.checked;",
		"gcEls.all.indeterminate = state.indeterminate;", "gcEls.clean.disabled = ticked === 0;"]) expect(sync).toContain(line);
	expect(app).toContain("box.onchange = gcSync;");
	const render = app.slice(app.indexOf("function renderGc("), app.indexOf("const loadGc ="));
	expect(render).toContain("gcEls.list.replaceChildren(...view.groups.map(gcGroup));\n\tgcSync();\n\trenderGcAudit();");
});
