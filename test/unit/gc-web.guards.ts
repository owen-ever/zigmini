import { deepStrictEqual, doesNotMatch, notStrictEqual, strictEqual } from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type * as WebModule from "../../web/gc.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for web/gc.js: improvement 142 (the 정리 전체 선택 box) and housekeeping todo 13 (the two roles
// 상태 정리 / 회수, read-only rows and the 되돌릴 수 없음 badge). They take the module as a parameter so the mutation run can
// execute them against a mutated copy. The expected texts are Korean; load() sets the language.

export type Modules = typeof WebModule;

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
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/gc.js", anchor: "export function reasonLabel(" },
	{ file: "web/gc.js", anchor: "export function selectAllState(" },
	{ file: "web/gc.js", anchor: "export function selectAllTarget(" },
	{ file: "web/gc.js", anchor: "export function rowFlags(" },
	{ file: "web/gc.js", anchor: "function candidateRow(" },
	{ file: "web/gc.js", anchor: "function keptRow(" },
	{ file: "web/gc.js", anchor: "export function gcView(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "i18n.js"));
	i18n.setLanguage("ko");
	return await import(join(root, "gc.js")) as Modules;
};
