import { deepStrictEqual, doesNotMatch, notStrictEqual, strictEqual } from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type * as WebModule from "../../web/gc.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for web/gc.js: improvement 142 (the 정리 전체 선택 box), housekeeping todo 13 (the two roles
// 상태 정리 / 회수, read-only rows and the 되돌릴 수 없음 badge) and improvement 683 (자동 정리: what the switch and the period show,
// what is sent, and the line of a refused change) and bug 896 (one list request under way, the checking line). They take the module as a parameter so the mutation run can
// execute them against a mutated copy. The expected texts are Korean; load() sets the language.

export type Modules = typeof WebModule & { setLanguage: (lang: "ko" | "en") => void };

const DAY = 86_400_000;
const GIB = 1024 ** 3;
const state = (hidden: boolean, checked: boolean, indeterminate: boolean) => ({ hidden, checked, indeterminate });

const role = (candidates: unknown[], kept: unknown[] = [], bytes = 0) => ({ total: candidates.length, bytes, counts: {}, candidates, kept, collectors: [] });

/** A GET /api/housekeeping body: a 상태 정리 confirm and a closure, a DB backup, an old Docker image and the kept shared build cache. */
export const REPORT = {
	kind: "npm",
	roles: {
		reconcile: role([
			{ id: "reconcile:reconcile_confirm_no_report:c1", collector: "reconcile-work", target: "w1", reason: "reconcile_confirm_no_report", ageMs: null, bytes: null,
				details: { kind: "confirm", workId: "w1", title: "메모 화면 손보기", status: "submitted", commandSeq: 3, at: "2026-11-04T07:00:00.000Z" },
				verdict: { kind: "act", why: "reconcile_confirm_no_report", evidence: {} }, confirmation: "operator_via_main", reversibility: "state_reopen" },
			{ id: "reconcile:reconcile_session_closed:c2", collector: "reconcile-work", target: "w2", reason: "reconcile_session_closed", ageMs: null, bytes: null,
				details: { kind: "close", workId: "w2", title: "로그 정리", status: "failed", commandSeq: 1, at: "2026-11-04T06:00:00.000Z" },
				verdict: { kind: "act", why: "reconcile_session_closed", evidence: {} }, confirmation: "operator_via_main", reversibility: "state_reopen" },
		]),
		gc: role([
			{ id: "db-backup:/h/data/backups/a.sqlite", collector: "db-backup", target: "/h/data/backups/a.sqlite", reason: "최근 10개 밖이고 30일 지남", ageMs: 40 * DAY, bytes: 4096,
				verdict: { kind: "act", why: "rule_holds", evidence: {} }, confirmation: "operator", reversibility: "trash" },
			{ id: "docker-image:0.7.0-beta.3", collector: "docker-image", target: "zigmini-gateway:0.7.0-beta.3", reason: "old_tag", ageMs: 12 * DAY, bytes: 2 * GIB,
				details: { tag: "0.7.0-beta.3", imageId: "sha256:abc" }, verdict: { kind: "act", why: "unused_old_tag", evidence: {} }, confirmation: "operator", reversibility: "irreversible" },
		], [
			{ id: "docker-build-cache", collector: "docker-build-cache", target: "docker build cache", why: "shared_with_other_projects", bytes: 3 * GIB, reversibility: "irreversible" },
		], 2 * GIB + 4096),
	},
};

const HOUSEKEEPING_SRC = new URL("../../src/housekeeping/", import.meta.url);

/**
 * Every code the gateway can put in a row or audit line the web view labels: candidate `reason`s, verdict `why`s
 * (keep, act, confirm), act `error`s and `?? "code"` fallbacks, read from the string literals in every file under
 * src/housekeeping (collectors, reconcile classifier, engine, API, trash). Sentences (`say(...)`) are not codes.
 */
export function emittedReasonCodes(): string[] {
	const codes = new Set<string>();
	const files = readdirSync(HOUSEKEEPING_SRC, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"));
	for (const file of files) {
		const text = readFileSync(new URL(file, HOUSEKEEPING_SRC), "utf8");
		for (const match of text.matchAll(/(?:keep\(|why: |reason: |error(?::| =) |\?\? )"([a-z0-9_]+)"/g)) codes.add(match[1]!);
	}
	return [...codes].sort();
}

export const EMPTY_REPORT = { kind: "npm", roles: { reconcile: role([]), gc: role([]) } };

/** gcView(REPORT) in Korean. */
export const VIEW: ReturnType<Modules["gcView"]> = {
	summary: "후보 4개 · 2.0GB",
	error: false,
	groups: [
		{ role: "reconcile", title: "상태 정리", count: 2, hidden: false, rows: [
			{ id: "reconcile:reconcile_confirm_no_report:c1", role: "reconcile", selectable: false, label: "작업 상태 · 메모 화면 손보기", sub: "작업 세션이 명령을 받은 뒤 보고 없이 멈췼습니다",
				title: "w1", badge: null, note: "main이 확인을 요청합니다" },
			{ id: "reconcile:reconcile_session_closed:c2", role: "reconcile", selectable: false, label: "작업 상태 · 로그 정리", sub: "작업 세션이 보고 없이 닫혔습니다",
				title: "w2", badge: null, note: "근거를 확인하고 정리했습니다" },
		] },
		{ role: "gc", title: "회수", count: 2, hidden: false, rows: [
			{ id: "db-backup:/h/data/backups/a.sqlite", role: "gc", selectable: true, label: "DB 백업 · a.sqlite", sub: "최근 10개 밖이고 30일 지남 · 40일 · 4.0KB",
				title: "/h/data/backups/a.sqlite", badge: null, note: null },
			{ id: "docker-image:0.7.0-beta.3", role: "gc", selectable: true, label: "게이트웨이 Docker 이미지 · 0.7.0-beta.3", sub: "dev도 previous도 아닌 옛 태그 · 12일 · 2.0GB",
				title: "zigmini-gateway:0.7.0-beta.3", badge: "되돌릴 수 없음", note: null },
			{ id: "docker-build-cache", role: "gc", selectable: false, label: "Docker 빌드 캐시", sub: "다른 프로젝트와 함께 써서 크기만 보여 드립니다 · 3.0GB",
				title: "docker build cache", badge: null, note: null },
		] },
	],
};

/** A GET or PUT /api/housekeeping/auto-clean answer (improvement 683): off and never run unless the times are given. */
const autoClean = (enabled: boolean, days: number, nextRunAt: string | null = null, lastRunAt: string | null = null) =>
	({ enabled, days, choices: [1, 7, 30], min: 1, max: 365, lastRunAt, nextRunAt });
const NEXT_RUN = "2026-12-29T03:00:00.000Z";
const LAST_RUN = "2026-12-22T03:00:00.000Z";
/** Stands in for dateTimeLabel of app.js: the date shows which time went into which half of the status. */
const day = (iso: string) => iso.slice(0, 10);
const controls = (enabled: boolean, choice: string, custom: string, status: string) => ({ error: false, enabled, choice, custom, status });

type Page = { ok: boolean; json(): Promise<unknown> };

/** A loader whose requests the guard ends itself, so "under way" is a state it holds and not a time. */
function openLoader(m: Modules) {
	const sent: string[] = [];
	const drawn: unknown[] = [];
	const open: { resolve(page: Page): void; reject(err: Error): void }[] = [];
	const load = m.gcLoader((path) => {
		sent.push(path);
		return new Promise<Page>((resolve, reject) => open.push({ resolve, reject }));
	}, (body) => drawn.push(body));
	return { load, sent, drawn, open };
}

const page = (body: unknown, ok = true): Page => ({ ok, json: async () => body });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "with no rows the 전체 선택 box is hidden and neither checked nor indeterminate", run: (m) => {
		deepStrictEqual(m.selectAllState(0, 0), state(true, false, false));
	} },
	{ name: "the 전체 선택 box is clear with none ticked, indeterminate with some and checked with all", run: (m) => {
		deepStrictEqual(m.selectAllState(0, 1), state(false, false, false));
		deepStrictEqual(m.selectAllState(0, 3), state(false, false, false));
		deepStrictEqual(m.selectAllState(1, 2), state(false, false, true));
		deepStrictEqual(m.selectAllState(2, 3), state(false, false, true));
		deepStrictEqual(m.selectAllState(1, 1), state(false, true, false));
		deepStrictEqual(m.selectAllState(3, 3), state(false, true, false));
	} },
	{ name: "a click ticks every row from none or some ticked, and clears them all when all were ticked", run: (m) => {
		deepStrictEqual([m.selectAllTarget(0, 3), m.selectAllTarget(2, 3), m.selectAllTarget(0, 1)], [true, true, true]);
		strictEqual(m.selectAllTarget(3, 3), false);
		strictEqual(m.selectAllTarget(1, 1), false);
	} },
	{ name: "only an open 회수 candidate can be ticked: 상태 정리 rows and kept items never", run: (m) => {
		deepStrictEqual(m.rowFlags("gc", false, "trash"), { selectable: true, irreversible: false });
		deepStrictEqual(m.rowFlags("gc", true, "trash"), { selectable: false, irreversible: false });
		deepStrictEqual(m.rowFlags("reconcile", false, "state_reopen"), { selectable: false, irreversible: false });
		deepStrictEqual(m.rowFlags("reconcile", true, "state_reopen"), { selectable: false, irreversible: false });
	} },
	{ name: "되돌릴 수 없음 marks a tickable row of an irreversible collector and nothing else", run: (m) => {
		deepStrictEqual(m.rowFlags("gc", false, "irreversible"), { selectable: true, irreversible: true });
		deepStrictEqual(m.rowFlags("gc", true, "irreversible"), { selectable: false, irreversible: false });
		deepStrictEqual(m.rowFlags("reconcile", false, "irreversible"), { selectable: false, irreversible: false });
		deepStrictEqual(m.rowFlags("gc", false, "process_none"), { selectable: true, irreversible: false });
	} },
	{ name: "every reason code the gateway emits reads as a Korean sentence, never as the code", run: (m) => {
		for (const code of emittedReasonCodes()) {
			notStrictEqual(m.reasonLabel(code), code, code);
			doesNotMatch(m.reasonLabel(code), /_/, code);
		}
	} },
	{ name: "기록 보기 shows no raw code for any failure code or a kept:<why> line, and passes unknown text through", run: (m) => {
		const line = (error: string, verdict = "act") => ({ at: "2026-11-04T07:00:00.000Z", trigger: null, actor: "operator", collector: "worktree", id: "worktree:/h/wt/a",
			target: "/h/wt/a", verdict, evidence: {}, method: "trash", ok: false, error });
		const errors = [...emittedReasonCodes(), "kept:not_merged_into_dev", "kept:uncommitted_changes"];
		const rows = m.auditView({ lines: [...errors.map((e) => line(e)), ...errors.map((e) => line(e, "error"))] }).rows;
		strictEqual(rows.length, errors.length * 2);
		for (const row of rows) {
			doesNotMatch(row.text, /[a-z0-9]_[a-z0-9]/, row.text);
			doesNotMatch(row.text, /kept:/, row.text);
		}
		strictEqual(m.auditView({ lines: [line("kept:not_merged_into_dev")] }).rows[0]!.text, "운영자 · Git worktree · a · 실패: 규칙에 따라 남겼습니다: dev에 머지되지 않았습니다");
		strictEqual(m.auditView({ lines: [line("path_rejected")] }).rows[0]!.text, "운영자 · Git worktree · a · 실패: 허용되지 않는 경로라 옮기지 않았습니다");
		strictEqual(m.reasonLabel("kept:some_unknown_code"), "규칙에 따라 남겼습니다: some_unknown_code");
		strictEqual(m.reasonLabel("some_unknown_code"), "some_unknown_code");
		strictEqual(m.reasonLabel("최근 10개 밖이고 30일 지남"), "최근 10개 밖이고 30일 지남");
		strictEqual(m.reasonLabel(""), "");
	} },
	{ name: "the view lists 상태 정리 before 회수 with open-candidate counts, kept items as read-only rows after the candidates", run: (m) => {
		deepStrictEqual(m.gcView(REPORT), VIEW);
	} },
	{ name: "nothing to clean hides empty groups but keeps an information row, and a bad body fails", run: (m) => {
		const hidden = (r: string, title: string) => ({ role: r, title, count: 0, hidden: true, rows: [] });
		deepStrictEqual(m.gcView(EMPTY_REPORT), { summary: "정리할 항목이 없습니다", error: false, groups: [hidden("reconcile", "상태 정리"), hidden("gc", "회수")] });
		const keptOnly = { kind: "npm", roles: { reconcile: role([]), gc: role([], REPORT.roles.gc.kept) } };
		deepStrictEqual(m.gcView(keptOnly), { summary: "정리할 항목이 없습니다", error: false, groups: [hidden("reconcile", "상태 정리"),
			{ role: "gc", title: "회수", count: 0, hidden: false, rows: [VIEW.groups[1]!.rows[2]] }] });
		for (const body of [null, "x", { candidates: [] }, { roles: "no" }, { roles: { gc: role([]) } }]) {
			deepStrictEqual(m.gcView(body), { summary: "정리 후보를 읽지 못했습니다", groups: [], error: true });
		}
	} },
	{ name: "자동 정리: 1, 7 and 30 days read as their choice, and any other number of days as the custom choice with its text", run: (m) => {
		deepStrictEqual(m.autoCleanView(autoClean(false, 1), day), controls(false, "1", "", ""));
		deepStrictEqual(m.autoCleanView(autoClean(false, 7), day), controls(false, "7", "", ""));
		deepStrictEqual(m.autoCleanView(autoClean(false, 30), day), controls(false, "30", "", ""));
		deepStrictEqual(m.autoCleanView(autoClean(false, 14), day), controls(false, "custom", "14", ""));
		for (const days of [2, 8, 31, 365]) deepStrictEqual(m.autoCleanView(autoClean(false, days), day), controls(false, "custom", String(days), ""));
	} },
	{ name: "자동 정리: the status names the next run while the switch is on and the last run once there was one", run: (m) => {
		deepStrictEqual(m.autoCleanView(autoClean(true, 7, NEXT_RUN), day), controls(true, "7", "", "다음 실행: 2026-12-29"));
		deepStrictEqual(m.autoCleanView(autoClean(true, 14, NEXT_RUN, LAST_RUN), day), controls(true, "custom", "14", "다음 실행: 2026-12-29 · 마지막 실행: 2026-12-22"));
		deepStrictEqual(m.autoCleanView(autoClean(false, 30, null, LAST_RUN), day), controls(false, "30", "", "마지막 실행: 2026-12-22"));
		deepStrictEqual(m.autoCleanView(autoClean(false, 7), day), controls(false, "7", "", ""));
		// No next run is named unless the switch is on and the gateway sent its time.
		strictEqual(m.autoCleanView(autoClean(true, 7, null), day).status, "");
		strictEqual(m.autoCleanView(autoClean(false, 7, NEXT_RUN), day).status, "");
	} },
	{ name: "자동 정리: a body that is not the setting reads as off and 7 days with the failure line", run: (m) => {
		for (const body of [null, undefined, "x", 7, [], {}, { enabled: true }, { days: 7 }, { enabled: "yes", days: 7 }, { enabled: true, days: 2.5 }, { enabled: true, days: "7" }]) {
			deepStrictEqual(m.autoCleanView(body, day), { error: true, enabled: false, choice: "7", custom: "", status: "자동 정리 설정을 읽지 못했습니다" });
		}
	} },
	{ name: "자동 정리: the switch and the period are each saved with a PUT of that one field", run: (m) => {
		strictEqual(m.AUTO_CLEAN_PATH, "/api/housekeeping/auto-clean");
		const put = (body: string) => ({ method: "PUT", headers: { "content-type": "application/json" }, body });
		deepStrictEqual(m.autoCleanRequest({ enabled: true }), put('{"enabled":true}'));
		deepStrictEqual(m.autoCleanRequest({ enabled: false }), put('{"enabled":false}'));
		deepStrictEqual(m.autoCleanRequest({ days: 30 }), put('{"days":30}'));
		deepStrictEqual(m.autoCleanRequest({ days: null }), put('{"days":null}'));
	} },
	{ name: "자동 정리: the custom text goes as the number typed, and a text that is no number goes as null", run: (m) => {
		deepStrictEqual(["14", " 14 ", "1", "365", "2.5", "0", "400", "-3"].map((text) => m.autoCleanDays(text)), [14, 14, 1, 365, 2.5, 0, 400, -3]);
		deepStrictEqual(["", "   ", "abc", "14 days", "1,5", "Infinity"].map((text) => m.autoCleanDays(text)), [null, null, null, null, null, null]);
	} },
	{ name: "자동 정리: a refused change reads as its reason with the range the gateway sent, an unknown code as written, and no code as the fallback", run: (m) => {
		const refused = (error: string) => ({ error, min: 1, max: 365 });
		strictEqual(m.autoCleanErrorLine(refused("days_not_integer"), "HTTP 400"), "주기는 1일에서 365일 사이의 정수로 입력하세요");
		strictEqual(m.autoCleanErrorLine(refused("days_out_of_range"), "HTTP 400"), "주기는 1일에서 365일 사이여야 합니다");
		strictEqual(m.autoCleanErrorLine({ error: "days_out_of_range", min: 2, max: 90 }, "HTTP 400"), "주기는 2일에서 90일 사이여야 합니다");
		strictEqual(m.autoCleanErrorLine(refused("setting_required"), "HTTP 400"), "바꿀 설정이 전달되지 않았습니다");
		strictEqual(m.autoCleanErrorLine(refused("enabled_not_boolean"), "HTTP 400"), "스위치 값은 켬 또는 끔이어야 합니다");
		strictEqual(m.autoCleanErrorLine({ error: "some_new_code" }, "HTTP 400"), "자동 정리 설정을 저장하지 못했습니다: some_new_code");
		for (const body of [null, "x", {}, { error: 7 }]) strictEqual(m.autoCleanErrorLine(body, "HTTP 500"), "자동 정리 설정을 저장하지 못했습니다: HTTP 500");
		strictEqual(m.autoCleanErrorLine(null, "Failed to fetch"), "자동 정리 설정을 저장하지 못했습니다: Failed to fetch");
	} },
	{ name: "bug 896: calls while the list request is under way send nothing and end with its answer, after one checking line", run: async (m) => {
		const { load, sent, drawn, open } = openLoader(m);
		const calls = Array.from({ length: 6 }, () => load());
		deepStrictEqual(sent, ["/api/housekeeping"]);
		for (const call of calls) strictEqual(call, calls[0]);
		deepStrictEqual(drawn, [m.GC_CHECKING]);
		open[0]!.resolve(page(REPORT));
		await Promise.all(calls);
		deepStrictEqual(drawn, [m.GC_CHECKING, REPORT]);
	} },
	{ name: "bug 896: once a list request ended the next call sends a new one, and a request with no result draws the failure line", run: async (m) => {
		const ends: [string, (request: ReturnType<typeof openLoader>["open"][number]) => void, unknown][] = [
			["an answer", (request) => request.resolve(page(REPORT)), REPORT],
			["a failed request", (request) => request.reject(new TypeError("Failed to fetch")), null],
			["an answer that is not ok", (request) => request.resolve(page(REPORT, false)), null],
			["an answer that is not JSON", (request) => request.resolve({ ok: true, json: () => Promise.reject(new SyntaxError("Unexpected token")) }), null],
		];
		for (const [what, end, body] of ends) {
			const { load, sent, drawn, open } = openLoader(m);
			const first = load();
			end(open[0]!);
			await first;
			deepStrictEqual(drawn, [m.GC_CHECKING, body], what);
			const second = load();
			strictEqual(sent.length, 2, what);
			deepStrictEqual(drawn, [m.GC_CHECKING, body, m.GC_CHECKING], what);
			open[1]!.resolve(page(EMPTY_REPORT));
			await second;
			deepStrictEqual(drawn.at(-1), EMPTY_REPORT, what);
		}
		deepStrictEqual(m.gcView(null), { summary: "정리 후보를 읽지 못했습니다", groups: [], error: true });
	} },
	{ name: "bug 896: the waiting state reads as the checking line with no rows and no error, in the language of the page", run: (m) => {
		deepStrictEqual(m.gcView(m.GC_CHECKING), { summary: "정리 후보를 확인하는 중입니다", groups: [], error: false });
		m.setLanguage("en");
		try {
			deepStrictEqual(m.gcView(m.GC_CHECKING), { summary: "Checking for cleanup candidates", groups: [], error: false });
		} finally {
			m.setLanguage("ko");
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/gc.js", anchor: "export function gcLoader(" },
	{ file: "web/gc.js", anchor: "export function reasonLabel(" },
	{ file: "web/gc.js", anchor: "export function selectAllState(" },
	{ file: "web/gc.js", anchor: "export function selectAllTarget(" },
	{ file: "web/gc.js", anchor: "export function rowFlags(" },
	{ file: "web/gc.js", anchor: "function candidateRow(" },
	{ file: "web/gc.js", anchor: "function keptRow(" },
	{ file: "web/gc.js", anchor: "export function gcView(" },
	{ file: "web/gc.js", anchor: "const AUTO_CLEAN_CHOICES =", lines: 1 },
	{ file: "web/gc.js", anchor: "export function autoCleanView(" },
	{ file: "web/gc.js", anchor: "export function autoCleanRequest(" },
	{ file: "web/gc.js", anchor: "export function autoCleanDays(" },
	{ file: "web/gc.js", anchor: "export function autoCleanErrorLine(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "i18n.js"));
	i18n.setLanguage("ko");
	return { ...await import(join(root, "gc.js")), setLanguage: i18n.setLanguage } as Modules;
};
