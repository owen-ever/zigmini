import { deepStrictEqual, rejects, strictEqual } from "node:assert/strict";
import type * as UpdateModule from "../../web/update.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Mutation guard tests for plan Todo 22 (web/update.js, the header line and the 설정 "업데이트" area). They take the module
// as a parameter so the mutation run can execute them against a mutated copy. Expected texts are literals on purpose.

export type Modules = typeof UpdateModule;

const NOT_CHECKED = "아직 새 버전을 확인하지 않았습니다.";
const UP_TO_DATE = "최신 버전을 쓰고 있습니다.";
const CHECKOUT = "이 설치는 저장소에서 배포합니다. 앱 안 업데이트는 npm 설치에서만 쓸 수 있습니다.";
const EVENT = { current: "0.7.0-beta.14", latest: "0.7.0-beta.15", updatable: true, changelogUrl: "https://www.npmjs.com/package/zigmini/v/0.7.0-beta.15" };
const STATUS = { current: "0.7.0-beta.14", kind: "npm", updatable: true, latest: "0.7.0-beta.15", available: true, changelogUrl: EVENT.changelogUrl, checkedAt: "2026-10-15T12:00:00.000Z", error: null };
const RESTART = "업데이트하면 게이트웨이와 브리지가 다시 시작됩니다. 연결과 진행 중인 대화나 작업이 잠시 끊길 수 있습니다.";
const RETRY = "지금 확인을 눌러 다시 시도하세요.";
const UNKNOWN = { current: "현재 버전: 알 수 없음", latest: NOT_CHECKED, note: null, changelogUrl: null, error: null, warning: null };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "parseNotice-reads-a-version-available-payload-and-a-status-body-with-a-newer-version", run: (m) => {
		deepStrictEqual(m.parseNotice(EVENT), EVENT);
		deepStrictEqual(m.parseNotice({ current: "1.0.0", latest: "1.0.1" }), { current: "1.0.0", latest: "1.0.1", updatable: false, changelogUrl: null });
		deepStrictEqual(m.parseNotice({ ...EVENT, updatable: "true", changelogUrl: 5 }), { ...EVENT, updatable: false, changelogUrl: null });
		deepStrictEqual(m.parseNotice(STATUS), EVENT);
		deepStrictEqual(m.parseNotice({ ...STATUS, updatable: false }), { ...EVENT, updatable: false });
	} },
	{ name: "parseNotice-is-null-for-no-newer-version-and-for-every-malformed-shape", run: (m) => {
		strictEqual(m.parseNotice({ ...STATUS, available: false }), null);
		for (const bad of [null, undefined, "x", 5, {}, { ...EVENT, current: 5 }, { ...EVENT, latest: null }, { ...EVENT, current: "" }, { ...EVENT, latest: "" }]) {
			strictEqual(m.parseNotice(bad), null, JSON.stringify(bad));
		}
	} },
	{ name: "the-header-line-names-both-versions-and-is-hidden-without-a-notice", run: (m) => {
		strictEqual(m.noticeLine(null), null);
		strictEqual(m.noticeLine(m.parseNotice(EVENT)), "새 0.7.0-beta.15 버전이 나왔습니다 (현재 0.7.0-beta.14).");
		strictEqual(m.UPDATE_STATUS_PATH, "/api/update/status");
	} },
	{ name: "the-settings-area-shows-versions-the-checkout-note-and-the-restart-warning-only-with-the-update-button", run: (m) => {
		const v = (fields: Record<string, unknown>) => ({ current: "현재 버전: 0.7.0-beta.14", note: null, changelogUrl: null, error: null, warning: null, ...fields });
		deepStrictEqual(m.updateView(STATUS), v({ latest: "새 버전: 0.7.0-beta.15", changelogUrl: EVENT.changelogUrl, warning: RESTART }));
		deepStrictEqual(m.updateView({ ...STATUS, kind: "checkout", updatable: false, changelogUrl: null }), v({ latest: "새 버전: 0.7.0-beta.15", note: CHECKOUT }));
		deepStrictEqual(m.updateView({ ...STATUS, latest: "0.7.0-beta.14", available: false, changelogUrl: null }), v({ latest: UP_TO_DATE }));
		deepStrictEqual(m.updateView({ ...STATUS, updatable: "true", latest: "0.7.0-beta.14", available: false }), v({ latest: UP_TO_DATE, note: CHECKOUT }));
		deepStrictEqual(m.updateView({ ...STATUS, latest: null, available: false, checkedAt: null }), v({ latest: NOT_CHECKED }));
		deepStrictEqual(m.updateView({ ...STATUS, latest: "0.7.0-beta.14", available: false, checkedAt: null }), v({ latest: NOT_CHECKED }));
		strictEqual(m.RESTART_NOTICE, RESTART);
	} },
	{ name: "a-failed-lookup-is-shown-with-a-retry-hint-in-place-of-the-version-line-or-under-the-last-known-one", run: (m) => {
		const v = (fields: Record<string, unknown>) => ({ current: "현재 버전: 0.7.0-beta.14", note: null, changelogUrl: null, error: null, warning: null, ...fields });
		const failed = { ...STATUS, latest: null, available: false, changelogUrl: null, error: "시간 초과 (15초)" };
		deepStrictEqual(m.updateView(failed), v({ latest: `새 버전을 확인하지 못했습니다 (시간 초과 (15초)). ${RETRY}` }));
		deepStrictEqual(m.updateView({ ...failed, latest: "0.7.0-beta.14" }), v({ latest: UP_TO_DATE, error: `마지막 확인에 실패했습니다 (시간 초과 (15초)). ${RETRY}` }));
		deepStrictEqual(m.updateView({ ...STATUS, error: "레지스트리 HTTP 500" }), v({ latest: "새 버전: 0.7.0-beta.15", changelogUrl: EVENT.changelogUrl, warning: RESTART,
			error: `마지막 확인에 실패했습니다 (레지스트리 HTTP 500). ${RETRY}` }));
		for (const quiet of ["", 5, null, undefined]) deepStrictEqual(m.updateView({ ...failed, error: quiet }), v({ latest: NOT_CHECKED }), String(quiet));
		strictEqual(m.checkFailedLine(0), `새 버전을 확인하지 못했습니다 (게이트웨이 응답 없음). ${RETRY}`);
		strictEqual(m.checkFailedLine(503), `새 버전을 확인하지 못했습니다 (HTTP 503). ${RETRY}`);
		strictEqual(m.UPDATE_CHECK_PATH, "/api/update/check");
	} },
	{ name: "the-settings-area-without-a-gateway-answer-shows-unknown", run: (m) => {
		for (const bad of [null, undefined, "x", {}, { current: 5 }]) deepStrictEqual(m.updateView(bad), UNKNOWN, JSON.stringify(bad));
		strictEqual(m.NOT_CHECKED_LINE, NOT_CHECKED);
		strictEqual(m.UP_TO_DATE_LINE, UP_TO_DATE);
		strictEqual(m.CHECKOUT_LINE, CHECKOUT);
	} },
	{ name: "waiting-questions-in-the-inbox-counters-hold-the-update-button-and-name-their-count", run: (m) => {
		const line = (n: number) => `답을 기다리는 질문이 ${n}개 있습니다. 확인함에서 먼저 답해 주세요. 답한 뒤 업데이트할 수 있습니다.`;
		const c = (pending: number, needsReview: number, submitted = 0) => ({ pending, needsReview, submitted, unresolved: pending + needsReview + submitted, required: 0 });
		strictEqual(m.questionGate(c(1, 0)), line(1));
		strictEqual(m.questionGate(c(0, 1)), line(1));
		strictEqual(m.questionGate(c(2, 3, 4)), line(5));
		for (const none of [null, undefined, c(0, 0), c(0, 0, 2)]) strictEqual(m.questionGate(none), null, JSON.stringify(none));
	} },
	{ name: "a-pending-questions-refusal-becomes-the-questions-step-with-the-server-words", run: (m) => {
		deepStrictEqual(m.updateStep(409, { ok: false, code: "pending_questions", message: "m", count: 2, titles: ["a", "b"] }), { kind: "questions", message: "m" });
		deepStrictEqual(m.updateStep(409, { ok: false, code: "busy", message: "b" }), { kind: "busy", message: "b" });
	} },
	{ name: "updateStep-maps-a-start-each-question-refusal-and-anything-else", run: (m) => {
		deepStrictEqual(m.updateStep(202, { id: "u1", from: "1.0.0", to: "1.0.1" }), { kind: "started", id: "u1", line: "업데이트를 시작했습니다: 1.0.0 → 1.0.1" });
		deepStrictEqual(m.updateStep(409, { code: "consent_required", message: "m", notice: { version: 2, text: "t" } }), { kind: "consent", message: "m", text: "t", accept: { noticeVersion: 2 } });
		deepStrictEqual(m.updateStep(409, { code: "consent_required", message: "m", notice: { version: "2", text: "t" } }), { kind: "error", message: "m" });
		// Bug 983: the license is asked for like the notice; the phone app gets the words without the text.
		deepStrictEqual(m.updateStep(409, { code: "license_required", message: "m", license: { sha256: "s", text: "t" } }), { kind: "consent", message: "m", text: "t", accept: { licenseSha256: "s" } });
		for (const license of [undefined, null, { sha256: 5, text: "t" }, { sha256: "s" }]) deepStrictEqual(m.updateStep(409, { code: "license_required", message: "m", license }), { kind: "error", message: "m" });
		deepStrictEqual(m.updateStep(409, { code: "schema_confirm", message: "m", lines: ["a", 5] }), { kind: "schema", message: "m", lines: ["a"] });
		deepStrictEqual(m.updateStep(409, { code: "schema_confirm", message: "m" }), { kind: "error", message: "m" });
		deepStrictEqual(m.updateStep(409, { code: "in_progress", message: "m" }), { kind: "error", message: "m" });
		deepStrictEqual(m.updateStep(409, { id: "u1", code: "busy", message: "b" }), { kind: "busy", message: "b" });
		deepStrictEqual(m.updateStep(202, { id: 5, message: "m" }), { kind: "error", message: "m" });
		deepStrictEqual(m.updateStep(0, null), { kind: "error", message: "업데이트 요청 실패 (HTTP 0)" });
	} },
	{ name: "a-reload-on-the-new-version-hides-the-stored-ok-result-that-ended-at-that-version", run: (m) => {
		const ok = { phase: "done", from: "0.8.0-beta.4", to: "0.8.0-beta.5", label: "x", result: { ok: true, from: "0.8.0-beta.4", to: "0.8.0-beta.5" } };
		strictEqual(m.progressLine(ok, "0.8.0-beta.5"), null);
		strictEqual(m.progressLine({ result: ok.result }, "0.8.0-beta.5"), null);
	} },
	{ name: "a-stored-ok-result-still-shows-on-a-page-loaded-on-another-version-or-without-a-known-version", run: (m) => {
		const ok = { phase: "done", from: "0.8.0-beta.4", to: "0.8.0-beta.5", label: "x", result: { ok: true, from: "0.8.0-beta.4", to: "0.8.0-beta.5" } };
		const line = "업데이트를 마쳤습니다: 0.8.0-beta.4 → 0.8.0-beta.5. 페이지를 새로 고치세요.";
		strictEqual(m.progressLine(ok, "0.8.0-beta.4"), line);
		strictEqual(m.progressLine(ok, null), line);
		strictEqual(m.progressLine(ok), line);
		strictEqual(m.resultLine(ok.result), line);
		for (const bad of [null, undefined, "x", 5, {}, { ok: "yes" }]) strictEqual(m.resultLine(bad), null, JSON.stringify(bad));
	} },
	{ name: "a-failure-result-and-an-update-in-progress-show-on-a-reload-whatever-the-page-version", run: (m) => {
		const failed = { phase: "failed", from: "1.0.0", to: "1.0.1", label: "x", result: { ok: false, from: "1.0.0", to: "1.0.1", message: "깨졌습니다", logPath: "/l" } };
		strictEqual(m.progressLine(failed, "1.0.1"), "깨졌습니다 (로그: /l)");
		strictEqual(m.progressLine(failed, "1.0.0"), "깨졌습니다 (로그: /l)");
		const emptyLog = { ...failed.result, message: "PUBLIC_UPDATE_FAILURE", logPath: "" };
		strictEqual(m.resultLine(emptyLog), emptyLog.message);
		strictEqual(m.progressLine({ ...failed, result: emptyLog }, "1.0.1"), emptyLog.message);
		const running = { phase: "install", from: "1.0.0", to: "1.0.1", label: "설치" };
		strictEqual(m.progressLine(running, "1.0.1"), "업데이트 중 (1.0.0 → 1.0.1): 설치");
		strictEqual(m.progressLine({ ...running, phase: "done" }, "1.0.1"), null);
		strictEqual(m.progressLine(null, "1.0.1"), null);
	} },
	{ name: "bug-961-a-state-that-was-read-before-the-result-does-not-stand-over-it", run: async (m) => {
		const shown: (string | null)[] = [];
		const news = m.createUpdateNews((line) => shown.push(line));
		const connect = Promise.withResolvers<string | null>();
		const first = news.read(() => connect.promise);
		news.tell("finished");
		connect.resolve("restarting");
		await first;
		deepStrictEqual(shown, ["finished"], "a frame is newer than a read on its way");
		const slow = Promise.withResolvers<string | null>();
		const older = news.read(() => slow.promise);
		await news.read(async () => null);
		slow.resolve("restarting");
		await older;
		deepStrictEqual(shown, ["finished", null], "a later read is newer than an earlier one");
	} },
	{ name: "bug-961-a-read-shows-its-line-and-a-failed-one-changes-nothing", run: async (m) => {
		const shown: (string | null)[] = [];
		const news = m.createUpdateNews((line) => shown.push(line));
		news.tell("restarting");
		await rejects(news.read(() => Promise.reject(new Error("offline"))), /offline/);
		deepStrictEqual(shown, ["restarting"]);
		await news.read(async () => null);
		deepStrictEqual(shown, ["restarting", null]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/update.js", anchor: "export function createUpdateNews(" },
	{ file: "web/update.js", anchor: "export function progressLine(" },
	{ file: "web/update.js", anchor: "export function resultLine(" },
	{ file: "web/update.js", anchor: "export function questionGate(" },
	{ file: "web/update.js", anchor: "export function updateStep(" },
	{ file: "web/update.js", anchor: "export function parseNotice(" },
	{ file: "web/update.js", anchor: "export function noticeLine(" },
	{ file: "web/update.js", anchor: "export function updateView(" },
	{ file: "web/update.js", anchor: "export function checkFailedLine(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "i18n.js"));
	i18n.setLanguage("ko");
	return await import(join(root, "update.js")) as Modules;
};
