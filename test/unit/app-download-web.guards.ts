import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type * as WebModule from "../../web/app-download.js";
import strings from "../../web/i18n/app-download.js";
import qrcode from "../../web/vendor/qrcode.js";
import { qrSvg } from "../../web/qr-slot.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Mutation guard tests for plan Todo 20 (web/app-download.js, the 앱 내려받기 area of 설정). They take the module as a
// parameter so the mutation run can execute them against a mutated copy. Times are literals on purpose. When a token is made and
// how long its QR code shows are the slot's rules (qr-slot.guards.ts).

export type Modules = typeof WebModule;

const T0 = Date.parse("2026-10-15T12:00:00.000Z");
const TOKEN = "Zig1Zig1Zig1Zig1Zig1Zig1Zig1Zig1Zig1Zig1Zig";
export const LINK = `http://192.0.2.10:18401/app/zigmini.apk?t=${TOKEN}`;
/** Contract 8 (work 56d17a48): with home Wi-Fi the QR code carries the GitHub release of the app's own version. */
const RELEASE = "https://github.com/example/zigmini/releases/download/v0.7.0-beta.15/zigmini.apk";
/** The Korean text of a dictionary key, as the page shows it. */
const ko = (key: string): string => strings.ko[key]!;
const GOOD = { url: LINK, path: `/app/zigmini.apk?t=${TOKEN}`, expiresAt: "2026-10-15T12:10:00.000Z", versionCode: 7, versionName: "0.7.0-beta.15" };
const NONE = { qr: false, version: null, countdown: null, renew: false, error: false };
const IDLE = { ...NONE, renew: true, message: "생성을 누르면 내려받기 QR 코드가 나옵니다. QR 코드는 10분 동안 보입니다." };
/** Bug 761: the same words as in the device enrollment (enroll-web.guards.ts). */
const UNSET = { ...NONE, message: "폰이 접속할 방법을 먼저 고르세요. 외부 접속에서 고르면 여기에 생성 버튼이 나옵니다." };
const LOADING = { ...NONE, message: "내려받기 QR 코드를 만드는 중…" };
const EXPIRED = { ...NONE, renew: true, message: "10분이 지나 내려받기 QR 코드를 지웠습니다. 새 QR 코드가 필요하면 생성을 누르세요." };
const live = (left: string) => ({ ...NONE, qr: true, version: "지그미니 0.7.0-beta.15", countdown: `남은 시간: ${left}`,
	message: "출처를 알 수 없는 앱 설치를 허용해야 합니다. 휴대전화 카메라로 QR 코드를 찍어 APK를 내려받은 뒤 설치하세요." });

type Res = { status: number; json(): Promise<unknown> };
const json = (status: number, body: unknown): Res => ({ status, json: async () => body });

class Harness {
	at = T0;
	timers: (() => void)[] = [];
	intervals: number[] = [];
	cleared: unknown[] = [];
	calls: { path: string; init: { method: string } }[] = [];
	painted: { view: WebModule.DownloadViewModel; svg: string | null }[] = [];
	answer: () => Res | Promise<Res> = () => json(200, GOOD);

	controller(m: Modules, withQr = true): WebModule.AppDownloadController {
		return m.createAppDownload({
			fetch: async (path, init) => {
				this.calls.push({ path, init });
				return await this.answer();
			},
			now: () => this.at,
			qrcode: withQr ? qrcode : undefined,
			setInterval: (fn, ms) => {
				this.intervals.push(ms);
				return this.timers.push(fn);
			},
			clearInterval: (timer) => { this.cleared.push(timer); },
			render: (view, svg) => { this.painted.push({ view, svg }); },
		});
	}

	get last() {
		return this.painted.at(-1)!;
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a link is read only from an http(s) APK link with a token, a version name and a parseable expiry", run: (m) => {
		deepStrictEqual(m.parseDownloadLink(GOOD), { text: LINK, expiresAt: T0 + 600_000, versionName: "0.7.0-beta.15" });
		deepStrictEqual(m.parseDownloadLink({ ...GOOD, url: `https://home.example/app/zigmini.apk?t=a-_9` })?.text, "https://home.example/app/zigmini.apk?t=a-_9");
		const bad: unknown[] = [null, "x", 1, { ...GOOD, url: 1 }, { ...GOOD, url: `${LINK}/` }, { ...GOOD, url: LINK.replace("t=", "x=") },
			{ ...GOOD, url: LINK.replace("http", "ftp") }, { ...GOOD, url: `${LINK}%` }, { ...GOOD, url: "http://a/app/zigmini.apk?t=" },
			{ ...GOOD, versionName: "" }, { ...GOOD, versionName: 7 }, { ...GOOD, expiresAt: "later" }, { ...GOOD, expiresAt: T0 }];
		for (const body of bad) strictEqual(m.parseDownloadLink(body), null, JSON.stringify(body));
		strictEqual(m.DOWNLOAD_LINK_PATH, "/api/app/download-link");
		deepStrictEqual(m.linkRequest(), { path: "/api/app/download-link", init: { method: "POST" } });
	} },
	{ name: "each state has its view: the Create button with its hint, loading, failures (no button when no APK), a live QR, an expired QR", run: (m) => {
		const state = (status: "unset" | "idle" | "loading" | "expired" | "error", error = "") => ({ status, error, made: null, svg: null, left: 0 });
		deepStrictEqual(m.downloadView(state("unset")), UNSET);
		deepStrictEqual(m.downloadView(state("idle")), IDLE);
		deepStrictEqual(m.downloadView(state("loading")), LOADING);
		deepStrictEqual(m.downloadView(state("expired")), EXPIRED);
		deepStrictEqual(m.downloadView(state("error", "apk_unavailable")), { ...NONE, error: true, message: "이 설치에서는 내려받을 앱(APK)이 없습니다." });
		deepStrictEqual(m.downloadView(state("error", "network")), { ...NONE, renew: true, error: true, message: "게이트웨이에 연결하지 못했습니다. 잠시 뒤 생성을 다시 누르세요." });
		deepStrictEqual(m.downloadView(state("error", "http_500")), { ...NONE, renew: true, error: true, message: "내려받기 QR 코드를 만들지 못했습니다 (http_500). 생성을 다시 누르세요." });
		strictEqual(m.errorLine("access_url_unknown"), "접속 주소를 알 수 없습니다. 맥을 Wi-Fi에 연결한 뒤 생성을 다시 누르세요.");
		strictEqual(m.errorLine("qr_unavailable"), "QR 라이브러리를 불러오지 못했습니다. 페이지를 새로 고치세요.");
		const made = { text: LINK, expiresAt: T0 + 600_000, versionName: "0.7.0-beta.15" };
		deepStrictEqual(m.downloadView({ status: "ready", error: "", made, svg: "<svg/>", left: 599 }), live("9:59"));
	} },
	{ name: "opening shows the Create button and asks for nothing; a press shows the QR of one link for ten minutes, and reopening asks for no other", run: async (m) => {
		const h = new Harness();
		const c = h.controller(m);
		c.start();
		deepStrictEqual([h.calls, h.intervals, h.last], [[], [1000], { view: IDLE, svg: null }]);
		await c.renew();
		deepStrictEqual(h.calls, [{ path: "/api/app/download-link", init: { method: "POST" } }]);
		deepStrictEqual(h.painted.slice(1), [{ view: LOADING, svg: null }, { view: live("10:00"), svg: qrSvg(qrcode, LINK) }]);
		ok(!JSON.stringify(h.painted.map((p) => p.view)).includes(TOKEN));
		c.stop();
		deepStrictEqual(h.cleared, [1]);
		h.at = T0 + 540_000;
		c.start();
		deepStrictEqual([h.last.view, h.calls.length], [live("1:00"), 1]);
		h.at = T0 + 600_000;
		h.timers[1]!();
		deepStrictEqual([h.last, c.view(), h.calls.length], [{ view: EXPIRED, svg: null }, EXPIRED, 1]);
		h.at = T0;
		await c.renew();
		deepStrictEqual([h.calls.length, h.last.view], [2, live("10:00")]);
		c.setAddress("https://other.example.com");
		deepStrictEqual([h.last, h.calls.length], [{ view: IDLE, svg: null }, 2]);
		c.paint();
		deepStrictEqual(h.last, { view: IDLE, svg: null });
	} },
	{ name: "bug 761: a new installation says to choose the connection first, not to check the Wi-Fi, and the choice brings the Create button", run: async (m) => {
		const h = new Harness();
		const c = h.controller(m);
		c.start();
		c.setAddress(null);
		await c.renew();
		deepStrictEqual([h.last, h.calls], [{ view: UNSET, svg: null }, []]);
		c.setAddress("https://phone.example.com");
		deepStrictEqual([h.last, h.calls], [{ view: IDLE, svg: null }, []]);
	} },
	{ name: "a failed link shows its reason and no QR, with a button to press again unless there is no APK", run: async (m) => {
		const reasons: [() => Res | Promise<Res>, string, boolean][] = [
			[() => { throw new Error("down"); }, m.errorLine("network"), true],
			[() => json(404, { error: "apk_unavailable" }), m.errorLine("apk_unavailable"), false],
			[() => json(503, { error: "access_url_unknown" }), m.errorLine("access_url_unknown"), true],
			[() => json(200, { ...GOOD, url: "https://x.example.com/other" }), m.errorLine("http_200"), true],
		];
		for (const [answer, message, renew] of reasons) {
			const h = new Harness();
			h.answer = answer;
			await h.controller(m).renew();
			deepStrictEqual([h.last.view.message, h.last.view.renew, h.last.view.error, h.last.view.qr, h.last.svg], [message, renew, true, false, null], message);
		}
		const h = new Harness();
		await h.controller(m, false).renew();
		strictEqual(h.last.view.message, m.errorLine("qr_unavailable"));
	} },
	{ name: "the GitHub release of the app's own version is taken as a link in one form alone, and no other address there", run: (m) => {
		deepStrictEqual(m.parseDownloadLink({ ...GOOD, url: RELEASE }), { text: RELEASE, expiresAt: T0 + 600_000, versionName: "0.7.0-beta.15" });
		const bad = [RELEASE.replace("https", "http"), RELEASE.replace("github.com", "github.com.example.net"), RELEASE.replace("github.com", "www.github.com"), `${RELEASE}?t=1`, `${RELEASE}#x`,
			RELEASE.replace("zigmini.apk", "other.apk"), RELEASE.replace("/v0.7.0-beta.15/", "/v0.7.0-beta.14/"), RELEASE.replace("/v0.7.0", "/0.7.0"), RELEASE.replace("releases/download", "releases/latest/download"),
			RELEASE.replace("/example/zigmini/", "/example/zigmini/extra/"), RELEASE.replace("/example/", "/"), "https://github.com/example/zigmini/raw/main/zigmini.apk", `https://example.com/?u=${RELEASE}`, ` ${RELEASE}`, `${RELEASE}\n`];
		for (const url of bad) strictEqual(m.parseDownloadLink({ ...GOOD, url }), null, url);
		// The release is the one of the version the answer names.
		strictEqual(m.parseDownloadLink({ ...GOOD, url: RELEASE, versionName: "0.7.0-beta.16" }), null);
	} },
	{ name: "the QR code of a GitHub release has its own line under it, and a link on the gateway keeps the line it had", run: async (m) => {
		const made = (text: string) => ({ status: "ready", error: "", made: { text, expiresAt: T0 + 600_000, versionName: "0.7.0-beta.15" }, svg: "<svg/>", left: 599 } as const);
		const release = { ...live("9:59"), message: ko("appDownload.releaseHint") };
		deepStrictEqual([m.downloadView(made(RELEASE)), m.downloadView(made(LINK))], [release, live("9:59")]);
		const h = new Harness();
		h.answer = () => json(200, { ...GOOD, url: RELEASE });
		await h.controller(m).renew();
		deepStrictEqual(h.last, { view: { ...release, countdown: "남은 시간: 10:00" }, svg: qrSvg(qrcode, RELEASE) });
	} },
	{ name: "a release that is missing, is another file or cannot be checked shows its own reason and keeps the Create button", run: async (m) => {
		const reasons = [["apk_release_missing", "appDownload.releaseMissing"], ["apk_release_differs", "appDownload.releaseDiffers"], ["apk_release_unreachable", "appDownload.releaseUnreachable"]] as const;
		for (const [error, key] of reasons) {
			strictEqual(m.errorLine(error), ko(key));
			const h = new Harness();
			h.answer = () => json(503, { error });
			await h.controller(m).renew();
			deepStrictEqual(h.last, { view: { ...NONE, renew: true, error: true, message: ko(key) }, svg: null }, error);
		}
		strictEqual(new Set(reasons.map(([, key]) => ko(key))).size, 3);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app-download.js", anchor: "function releaseVersion(" },
	{ file: "web/app-download.js", anchor: "export function parseDownloadLink(" },
	{ file: "web/app-download.js", anchor: "export function errorLine(" },
	{ file: "web/app-download.js", anchor: "export function downloadView(" },
	{ file: "web/app-download.js", anchor: "export function linkRequest(" },
	{ file: "web/app-download.js", anchor: "export function createAppDownload(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runMutant runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "web/i18n.js"));
	i18n.setLanguage("ko");
	return await import(join(root, "web/app-download.js")) as Modules;
};
