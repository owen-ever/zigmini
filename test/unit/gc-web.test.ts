import { expect, test } from "bun:test";
import { setLanguage } from "../../web/i18n.js";
import { cleanRequest, cleanResultLine, formatAge, formatBytes, GC_CLEAN_PATH, GC_EMPTY_LINE, GC_FAILED_LINE, GC_PATH, gcView } from "../../web/gc.js";
import * as web from "../../web/gc.js";
import { GUARDS } from "./gc-web.guards.ts";
import { GC_CLEAN_PATH as SERVER_CLEAN_PATH, GC_PATH as SERVER_PATH } from "../../src/gc.ts";

setLanguage("ko");

// Improvement 66: the 설정 "정리" area. Decisions live in web/gc.js; the app.js wiring is checked on its source.

const read = (path: string) => Bun.file(new URL(path, import.meta.url)).text();

test("the web client and the gateway use the same two paths", () => {
	expect([GC_PATH, GC_CLEAN_PATH]).toEqual([SERVER_PATH, SERVER_CLEAN_PATH]);
});

test("sizes and ages read as short Korean labels", () => {
	expect([formatBytes(512), formatBytes(2048), formatBytes(48 * 1024 ** 2), formatBytes(1.5 * 1024 ** 3), formatBytes(null), formatBytes(-1)])
		.toEqual(["512B", "2.0KB", "48MB", "1.5GB", "크기 알 수 없음", "크기 알 수 없음"]);
	expect([formatAge(59_000), formatAge(3 * 3_600_000), formatAge(40 * 86_400_000), formatAge(-5)]).toEqual(["0분", "3시간", "40일", "0분"]);
});

test("the view shows the count and total size, one row per candidate, and a failure line for a bad body", () => {
	const view = gcView({ total: 1, bytes: 2048, candidates: [{ id: "db-backup:/h/data/backups/a.sqlite", kind: "db-backup", target: "/h/data/backups/a.sqlite",
		reason: "최근 10개 밖이고 30일 지남", ageMs: 40 * 86_400_000, bytes: 2048 }] });
	expect(view).toEqual({ summary: "후보 1개 · 2.0KB", error: false, rows: [{ id: "db-backup:/h/data/backups/a.sqlite", label: "DB 백업 · a.sqlite",
		sub: "최근 10개 밖이고 30일 지남 · 40일 · 2.0KB", title: "/h/data/backups/a.sqlite" }] });
	expect(gcView({ total: 0, bytes: 0, candidates: [] })).toEqual({ summary: GC_EMPTY_LINE, rows: [], error: false });
	for (const body of [null, "x", { candidates: "no" }]) expect(gcView(body)).toEqual({ summary: GC_FAILED_LINE, rows: [], error: true });
});

test("cleaning posts only the ticked ids and reports what happened", () => {
	expect(cleanRequest(new Set(["a", "b"]))).toEqual({ method: "POST", headers: { "content-type": "application/json" }, body: '{"ids":["a","b"]}' });
	expect(cleanResultLine({ cleaned: [{}, {}], failed: [], missing: [] })).toBe("정리함 2개");
	expect(cleanResultLine({ cleaned: [], failed: [{}], missing: [{}, {}] })).toBe("정리함 0개, 실패 1개, 이미 후보가 아닌 항목 2개");
});

test("the settings card has the 정리 area and app.js loads it on open and cleans only ticked rows", async () => {
	const html = await read("../../web/index.html");
	for (const id of ["gc-title", "gc-summary", "gc-list", "gc-message", "gc-clean"]) expect(html).toContain(`id="${id}"`);
	expect(html).toMatch(/id="gc-clean" disabled/);
	const app = await read("../../web/app.js");
	const open = app.slice(app.indexOf("function openSettings()"), app.indexOf("function closeSettings()"));
	expect(open).toContain("void loadGc();");
	const click = app.slice(app.indexOf("gcEls.clean.onclick"), app.indexOf("function openSettings()"));
	expect(click).toContain("const ids = gcTicked();");
	expect(click).toContain("if (ids.length === 0) return;");
	expect(click).toContain("fetch(GC_CLEAN_PATH, cleanRequest(ids))");
	expect(app).toContain('querySelectorAll("input[type=checkbox]:checked")');
});

for (const guard of GUARDS) test(`gc-web guard: ${guard.name}`, () => guard.run(web));

test("improvement 142: the 전체 선택 box sits beside the summary and app.js ticks or clears every row with it", async () => {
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
	const render = app.slice(app.indexOf("function renderGc("), app.indexOf("async function loadGc()"));
	expect(render).toContain("gcEls.list.replaceChildren(...view.rows.map(gcRow));\n\tgcSync();");
	const load = app.slice(app.indexOf("async function loadGc()"), app.indexOf("gcEls.clean.onclick"));
	expect(load).toContain("renderGc(body);");
});
