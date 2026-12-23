import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type * as WebModule from "../../web/app-download.js";
import qrcode from "../../web/vendor/qrcode.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Mutation guard tests for plan Todo 20 (web/app-download.js, the 앱 내려받기 area of 설정). They take the module as a
// parameter so the mutation run can execute them against a mutated copy. Times are literals on purpose.

export type Modules = typeof WebModule;

const T0 = Date.parse("2026-10-15T12:00:00.000Z");
const TOKEN = "Zig1Zig1Zig1Zig1Zig1Zig1Zig1Zig1Zig1Zig1Zig";
export const LINK = `http://192.0.2.10:18401/app/zigmini.apk?t=${TOKEN}`;
const GOOD = { url: LINK, path: `/app/zigmini.apk?t=${TOKEN}`, expiresAt: "2026-10-15T12:10:00.000Z", versionCode: 7, versionName: "0.7.0-beta.15" };
const NONE = { qr: false, version: null, countdown: null, renew: false, expired: false, error: false };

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
		deepStrictEqual(m.parseDownloadLink(GOOD), { url: LINK, expiresAt: T0 + 600_000, versionName: "0.7.0-beta.15" });
		deepStrictEqual(m.parseDownloadLink({ ...GOOD, url: `https://home.example/app/zigmini.apk?t=a-_9` })?.url, "https://home.example/app/zigmini.apk?t=a-_9");
		const bad: unknown[] = [null, "x", 1, { ...GOOD, url: 1 }, { ...GOOD, url: `${LINK}/` }, { ...GOOD, url: LINK.replace("t=", "x=") },
			{ ...GOOD, url: LINK.replace("http", "ftp") }, { ...GOOD, url: `${LINK}%` }, { ...GOOD, url: "http://a/app/zigmini.apk?t=" },
			{ ...GOOD, versionName: "" }, { ...GOOD, versionName: 7 }, { ...GOOD, expiresAt: "later" }, { ...GOOD, expiresAt: T0 }];
		for (const body of bad) strictEqual(m.parseDownloadLink(body), null, JSON.stringify(body));
		strictEqual(m.DOWNLOAD_LINK_PATH, "/api/app/download-link");
		deepStrictEqual(m.linkRequest(), { path: "/api/app/download-link", init: { method: "POST" } });
	} },
	{ name: "the countdown rounds seconds up, never goes below zero and shows minutes:seconds", run: (m) => {
		deepStrictEqual([600_000, 1001, 1000, 1, 0, -5000].map((ms) => m.secondsLeft(T0 + ms, T0)), [600, 2, 1, 1, 0, 0]);
		deepStrictEqual([600, 61, 60, 59, 9, 0].map((s) => m.formatLeft(s)), ["10:00", "1:01", "1:00", "0:59", "0:09", "0:00"]);
	} },
	{ name: "each state has its view: loading, failures (no button when no APK), the hint before a link, a live QR, an expired QR", run: (m) => {
		deepStrictEqual(m.downloadView({ status: "loading", error: "", link: null }, T0), { ...NONE, message: m.LOADING_LINE });
		deepStrictEqual(m.downloadView({ status: "error", error: "apk_unavailable", link: null }, T0), { ...NONE, error: true, message: m.ERROR_LINES.apk_unavailable });
		deepStrictEqual(m.downloadView({ status: "error", error: "network", link: null }, T0), { ...NONE, renew: true, error: true, message: m.ERROR_LINES.network });
		deepStrictEqual(m.downloadView({ status: "error", error: "http_500", link: null }, T0), { ...NONE, renew: true, error: true, message: m.errorLine("http_500") });
		deepStrictEqual(m.downloadView({ status: "idle", error: "", link: null }, T0), { ...NONE, renew: true, message: m.INSTALL_HINT });
		const link = { url: LINK, expiresAt: T0 + 600_000, versionName: "0.7.0-beta.15" };
		deepStrictEqual(m.downloadView({ status: "ready", error: "", link }, T0 + 1), {
			...NONE, qr: true, version: "지그미니 0.7.0-beta.15", countdown: "남은 시간: 10:00", message: m.INSTALL_HINT,
		});
		deepStrictEqual(m.downloadView({ status: "ready", error: "", link }, T0 + 599_001).countdown, "남은 시간: 0:01");
		deepStrictEqual(m.downloadView({ status: "ready", error: "", link }, T0 + 600_000), { ...NONE, renew: true, expired: true, message: m.EXPIRED_LINE });
		ok(m.INSTALL_HINT.startsWith("출처를 알 수 없는 앱 설치를 허용해야 합니다"));
	} },
	{ name: "the QR is the library's scalable SVG of the link with a 4-module margin", run: (m) => {
		const qr = qrcode(0, "M");
		qr.addData(LINK);
		qr.make();
		strictEqual(m.downloadQrSvg(qrcode, LINK), qr.createSvgTag({ cellSize: 1, margin: 4, scalable: true }));
		strictEqual(m.QR_MARGIN, 4);
	} },
	{ name: "opening mints once and starts a 1-second repaint; reopening repaints without a new link; stopping clears the timer", run: async (m) => {
		const h = new Harness();
		const c = h.controller(m);
		await c.start();
		deepStrictEqual(h.calls, [{ path: "/api/app/download-link", init: { method: "POST" } }]);
		deepStrictEqual(h.intervals, [1000]);
		deepStrictEqual(h.painted.map((p) => p.view.message), [m.LOADING_LINE, m.INSTALL_HINT]);
		strictEqual(h.last.svg, m.downloadQrSvg(qrcode, LINK));
		strictEqual(h.last.view.qr, true);
		ok(!JSON.stringify(h.painted.map((p) => p.view)).includes(TOKEN));
		h.at = T0 + 600_000;
		h.timers[0]!();
		deepStrictEqual([h.last.view.expired, h.last.svg], [true, null]);
		c.stop();
		deepStrictEqual(h.cleared, [1]);
		c.stop();
		deepStrictEqual(h.cleared, [1]);
		await c.start();
		strictEqual(h.calls.length, 1);
		deepStrictEqual(h.cleared, [1]);
		strictEqual(h.timers.length, 2);
		await c.start();
		deepStrictEqual(h.cleared, [1, 2]);
		h.at = T0;
		await c.renew();
		strictEqual(h.calls.length, 2);
		strictEqual(h.last.view.qr, true);
	} },
	{ name: "a failed link shows the reason and no QR: network, no APK, no address, other statuses, bad bodies, no library; a second renew in flight is ignored", run: async (m) => {
		const reasons: [() => Res | Promise<Res>, string, boolean][] = [
			[() => { throw new Error("down"); }, m.ERROR_LINES.network!, true],
			[() => json(404, { error: "apk_unavailable" }), m.ERROR_LINES.apk_unavailable!, false],
			[() => json(503, { error: "access_url_unknown" }), m.ERROR_LINES.access_url_unknown!, true],
			[() => json(503, { error: "access_url_unknown", windows: true }), m.errorLine("access_url_unknown_windows"), true],
			[() => json(500, null), m.errorLine("http_500"), true],
			[() => json(201, GOOD), m.errorLine("http_201"), true],
			[() => json(200, { error: "x" }), m.errorLine("x"), true],
			[() => ({ status: 200, json: async () => { throw new Error("bad"); } }), m.errorLine("http_200"), true],
		];
		for (const [answer, message, renew] of reasons) {
			const h = new Harness();
			h.answer = answer;
			await h.controller(m).renew();
			deepStrictEqual([h.last.view.message, h.last.view.renew, h.last.view.error, h.last.view.qr, h.last.svg], [message, renew, true, false, null], message);
		}
		const h = new Harness();
		await h.controller(m, false).renew();
		strictEqual(h.last.view.message, m.ERROR_LINES.qr_unavailable);
		const slow = new Harness();
		const gate = Promise.withResolvers<Res>();
		slow.answer = () => gate.promise;
		const c = slow.controller(m);
		const first = c.renew();
		await c.renew();
		strictEqual(slow.calls.length, 1);
		gate.resolve(json(200, GOOD));
		await first;
		strictEqual(c.view().qr, true);
		const recover = new Harness();
		recover.answer = () => json(500, null);
		const r = recover.controller(m);
		await r.renew();
		recover.answer = () => json(200, GOOD);
		await r.renew();
		deepStrictEqual([r.view().qr, r.view().error], [true, false]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app-download.js", anchor: "export const QR_MARGIN", lines: 1 },
	{ file: "web/app-download.js", anchor: "export function parseDownloadLink(" },
	{ file: "web/app-download.js", anchor: "export function secondsLeft(" },
	{ file: "web/app-download.js", anchor: "export function formatLeft(" },
	{ file: "web/app-download.js", anchor: "export function errorLine(" },
	{ file: "web/app-download.js", anchor: "export function downloadView(" },
	{ file: "web/app-download.js", anchor: "export function downloadQrSvg(" },
	{ file: "web/app-download.js", anchor: "export function linkRequest(" },
	{ file: "web/app-download.js", anchor: "export function createAppDownload(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "i18n.js"));
	i18n.setLanguage("ko");
	return await import(join(root, "app-download.js")) as Modules;
};
