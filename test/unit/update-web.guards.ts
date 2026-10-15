import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type * as UpdateModule from "../../web/update.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for plan Todo 22 (web/update.js, the header line and the 설정 "업데이트" area). They take the module
// as a parameter so the mutation run can execute them against a mutated copy. Expected texts are literals on purpose.

export type Modules = typeof UpdateModule;

const NOT_CHECKED = "아직 새 버전을 확인하지 않았습니다.";
const UP_TO_DATE = "최신 버전을 쓰고 있습니다.";
const CHECKOUT = "이 설치는 저장소에서 배포합니다. 앱 안 업데이트는 npm 설치에서만 씁니다.";
const EVENT = { current: "0.7.0-beta.14", latest: "0.7.0-beta.15", updatable: true, changelogUrl: "https://www.npmjs.com/package/zigmini/v/0.7.0-beta.15" };
const STATUS = { current: "0.7.0-beta.14", kind: "npm", updatable: true, latest: "0.7.0-beta.15", available: true, changelogUrl: EVENT.changelogUrl, checkedAt: "2026-10-15T12:00:00.000Z", error: null };
const UNKNOWN = { current: "지금 버전: 알 수 없음", latest: NOT_CHECKED, note: null, changelogUrl: null };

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
		strictEqual(m.noticeLine(m.parseNotice(EVENT)), "새 버전 0.7.0-beta.15이 나왔습니다 (지금 0.7.0-beta.14).");
		strictEqual(m.UPDATE_STATUS_PATH, "/api/update/status");
	} },
	{ name: "the-settings-area-shows-versions-and-the-checkout-note-but-never-the-lookup-error", run: (m) => {
		deepStrictEqual(m.updateView(STATUS), { current: "지금 버전: 0.7.0-beta.14", latest: "새 버전: 0.7.0-beta.15", note: null, changelogUrl: EVENT.changelogUrl });
		deepStrictEqual(m.updateView({ ...STATUS, kind: "checkout", updatable: false, changelogUrl: null }), { current: "지금 버전: 0.7.0-beta.14", latest: "새 버전: 0.7.0-beta.15", note: CHECKOUT, changelogUrl: null });
		deepStrictEqual(m.updateView({ ...STATUS, latest: "0.7.0-beta.14", available: false, changelogUrl: null }), { current: "지금 버전: 0.7.0-beta.14", latest: UP_TO_DATE, note: null, changelogUrl: null });
		deepStrictEqual(m.updateView({ ...STATUS, updatable: "true", latest: "0.7.0-beta.14", available: false }), { current: "지금 버전: 0.7.0-beta.14", latest: UP_TO_DATE, note: CHECKOUT, changelogUrl: null });
		const failed = { ...STATUS, latest: null, available: false, changelogUrl: null, error: "레지스트리 HTTP 500" };
		deepStrictEqual(m.updateView(failed), { current: "지금 버전: 0.7.0-beta.14", latest: NOT_CHECKED, note: null, changelogUrl: null });
		ok(!JSON.stringify(m.updateView({ ...failed, latest: "0.7.0-beta.14" })).includes("HTTP 500"));
		deepStrictEqual(m.updateView({ ...STATUS, latest: null, available: false, checkedAt: null }), { current: "지금 버전: 0.7.0-beta.14", latest: NOT_CHECKED, note: null, changelogUrl: null });
		deepStrictEqual(m.updateView({ ...STATUS, latest: "0.7.0-beta.14", available: false, checkedAt: null }), { current: "지금 버전: 0.7.0-beta.14", latest: NOT_CHECKED, note: null, changelogUrl: null });
	} },
	{ name: "the-settings-area-without-a-gateway-answer-shows-unknown", run: (m) => {
		for (const bad of [null, undefined, "x", {}, { current: 5 }]) deepStrictEqual(m.updateView(bad), UNKNOWN, JSON.stringify(bad));
		strictEqual(m.NOT_CHECKED_LINE, NOT_CHECKED);
		strictEqual(m.UP_TO_DATE_LINE, UP_TO_DATE);
		strictEqual(m.CHECKOUT_LINE, CHECKOUT);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/update.js", anchor: "export function parseNotice(" },
	{ file: "web/update.js", anchor: "export function noticeLine(" },
	{ file: "web/update.js", anchor: "export function updateView(" },
];
