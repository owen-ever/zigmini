import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import type * as EnrollModule from "../../web/enroll.js";
import qrcode from "../../web/vendor/qrcode.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Mutation guard tests for plan Todo 15 (web/enroll.js, the 기기 등록 area of the web 설정 panel). They take the module as a
// parameter so the mutation run can execute them against a mutated copy. node:assert keeps a killed mutant from failing
// the test. Times are literals on purpose: a mutated constant must not move the expectation with it.

export type Modules = typeof EnrollModule;
type Device = EnrollModule.PublicDeviceLike;
type View = EnrollModule.EnrollViewModel;
type Row = EnrollModule.DeviceRow;

const T0 = Date.parse("2026-10-15T12:00:00.000Z");
const TOKEN = "Zig1".repeat(11).slice(0, 43);
const GATEWAY = "a".repeat(32);
const URL_LAN = "http://192.0.2.10:18301";
export const PAYLOAD = `zigmini://enroll?v=1&u=${encodeURIComponent(URL_LAN)}&t=${TOKEN}&g=${GATEWAY}&n=${encodeURIComponent("지그")}`;
const DEVICES: Device[] = [
	{ id: "a".repeat(16), name: "Pixel 9", status: "approved", createdAt: "2026-10-01T00:00:00.000Z", lastSeen: "2026-10-15T11:58:00.000Z", model: "Pixel 9 Pro" },
	{ id: "b".repeat(16), name: "iPhone · Safari", status: "approved", createdAt: "2026-10-02T00:00:00.000Z", lastSeen: "2026-10-15T11:59:30.000Z", model: null },
	{ id: "c".repeat(16), name: "Old phone", status: "denied", createdAt: "2026-10-03T00:00:00.000Z", lastSeen: "2026-10-15T11:59:59.000Z", model: "X" },
	{ id: "d".repeat(16), name: "Waiting", status: "pending", createdAt: "2026-10-15T11:59:00.000Z", lastSeen: null, model: null },
	{ id: "e".repeat(16), name: "Never seen", status: "approved", createdAt: "2026-09-01T00:00:00.000Z", lastSeen: null, model: "Tab" },
];

type Response = { ok: boolean; status: number; json(): Promise<unknown> };
type Call = { path: string; init: EnrollModule.RequestSpec["init"] };

/** A fake page: a clock, a recorded fetch, recorded timers and recorded renders. */
export class Harness {
	now = T0;
	calls: Call[] = [];
	renders: { view: View; svg: string | null; rows: Row[]; armedId: string | null }[] = [];
	intervals: { fn: () => void; ms: number }[] = [];
	clears: unknown[] = [];
	tokenResponse: () => Response | Promise<Response> = () => this.minted();
	deviceResponse: () => Response = () => json(200, DEVICES);
	revokeResponse: () => Response = () => json(200, { ok: true });
	qrcode: EnrollModule.EnrollmentDeps["qrcode"] = qrcode;

	constructor(readonly m: Modules) {}

	minted(ttlMs = 600_000): Response {
		return json(200, { token: TOKEN, expiresAt: new Date(this.now + ttlMs).toISOString(), payload: PAYLOAD });
	}

	deps(): EnrollModule.EnrollmentDeps {
		return {
			fetch: async (path, init) => {
				this.calls.push({ path, init });
				if (path === "/api/enroll/tokens") return await this.tokenResponse();
				if (path === "/api/devices") return this.deviceResponse();
				if (path.startsWith("/api/devices/")) return this.revokeResponse();
				throw new Error(`unexpected fetch ${path}`);
			},
			now: () => this.now,
			qrcode: this.qrcode,
			setInterval: (fn, ms) => {
				this.intervals.push({ fn, ms });
				return this.intervals.length;
			},
			clearInterval: (timer) => { this.clears.push(timer); },
			render: (view, svg, rows, armedId) => { this.renders.push({ view, svg, rows: [...rows], armedId }); },
		};
	}

	get last(): { view: View; svg: string | null; rows: Row[]; armedId: string | null } {
		const last = this.renders.at(-1);
		if (!last) throw new Error("nothing rendered");
		return last;
	}

	tick(): void {
		for (const { fn } of this.intervals) fn();
	}
}

function json(status: number, body: unknown): Response {
	return { ok: status >= 200 && status < 300, status, json: async () => body };
}

const LOADING_VIEW: View = { qr: false, countdown: null, renew: false, expired: false, error: false, message: "QR을 만드는 중…" };
const HINT = "폰의 지그미니 앱에서 이 QR을 찍으세요. QR 하나는 10분 동안 한 번만 쓸 수 있습니다.";
const EXPIRED_VIEW: View = { qr: false, countdown: null, renew: true, expired: true, error: false, message: "QR이 만료되었습니다. 새로 만들어 다시 찍으세요." };
const ready = (countdown: string): View => ({ qr: true, countdown, renew: false, expired: false, error: false, message: HINT });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a token response is accepted only as { payload: zigmini://enroll?…, expiresAt: <ISO time> }", run: (m) => {
		deepStrictEqual(m.parseEnrollment({ token: TOKEN, payload: PAYLOAD, expiresAt: "2026-10-15T12:10:00.000Z" }), { payload: PAYLOAD, expiresAt: T0 + 600_000 });
		for (const bad of [null, undefined, "x", 7, [], {}, { payload: PAYLOAD }, { payload: PAYLOAD, expiresAt: 5 }, { payload: PAYLOAD, expiresAt: "soon" },
			{ payload: 7, expiresAt: "2026-10-15T12:10:00.000Z" }, { payload: `https://x/?t=${TOKEN}`, expiresAt: "2026-10-15T12:10:00.000Z" }]) {
			strictEqual(m.parseEnrollment(bad), null, JSON.stringify(bad));
		}
	} },
	{ name: "the countdown counts whole seconds up, never below zero, and formats as m:ss", run: (m) => {
		deepStrictEqual([T0 + 1500, T0 + 1001, T0 + 1000, T0 + 999, T0, T0 - 5000].map((at) => m.secondsLeft(at, T0)), [2, 2, 1, 1, 0, 0]);
		deepStrictEqual([598, 600, 5, 0, 61, 3599].map(m.formatLeft), ["9:58", "10:00", "0:05", "0:00", "1:01", "59:59"]);
	} },
	{ name: "the view shows the QR with the remaining time, and an expired or failed token leaves only 새로 만들기", run: (m) => {
		const enrollment = { payload: PAYLOAD, expiresAt: T0 + 600_000 };
		deepStrictEqual(m.enrollView({ status: "loading", error: "", enrollment: null }, T0), LOADING_VIEW);
		deepStrictEqual(m.enrollView({ status: "loading", error: "", enrollment }, T0), LOADING_VIEW);
		deepStrictEqual(m.enrollView({ status: "idle", error: "", enrollment: null }, T0), { qr: false, countdown: null, renew: true, expired: false, error: false, message: HINT });
		deepStrictEqual(m.enrollView({ status: "ready", error: "", enrollment }, T0), ready("남은 시간 10:00"));
		deepStrictEqual(m.enrollView({ status: "ready", error: "", enrollment }, T0 + 599_000), ready("남은 시간 0:01"));
		deepStrictEqual(m.enrollView({ status: "ready", error: "", enrollment }, T0 + 599_001), ready("남은 시간 0:01"));
		deepStrictEqual(m.enrollView({ status: "ready", error: "", enrollment }, T0 + 600_000), EXPIRED_VIEW);
		deepStrictEqual(m.enrollView({ status: "ready", error: "", enrollment }, T0 + 700_000), EXPIRED_VIEW);
		deepStrictEqual(m.enrollView({ status: "error", error: "access_url_unknown", enrollment }, T0),
			{ qr: false, countdown: null, renew: true, expired: false, error: true, message: "접속 주소를 알 수 없습니다. 맥이 Wi-Fi에 연결되어 있는지 확인한 뒤 새로 만드세요." });
		strictEqual(m.enrollView({ status: "error", error: "http_500", enrollment: null }, T0).message, "QR을 만들지 못했습니다 (http_500). 새로 만들기를 누르세요.");
		strictEqual(m.errorLine("network"), "게이트웨이에 연결하지 못했습니다. 잠시 후 새로 만드세요.");
		strictEqual(m.errorLine("qr_unavailable"), "QR 라이브러리를 불러오지 못했습니다. 페이지를 새로 고치세요.");
	} },
	{ name: "the QR is the vendored library's scalable SVG with a 4-module quiet zone and carries no token text", run: (m) => {
		const svg = m.enrollQrSvg(qrcode, PAYLOAD);
		const qr = qrcode(0, "M");
		qr.addData(PAYLOAD);
		qr.make();
		strictEqual(svg, qr.createSvgTag({ cellSize: 1, margin: 4, scalable: true }));
		ok(svg.startsWith("<svg "));
		ok(svg.includes(`viewBox="0 0 ${qr.getModuleCount() + 8} ${qr.getModuleCount() + 8}"`));
		ok(svg.includes("<path "));
		ok(!svg.includes(TOKEN) && !svg.includes("zigmini://"));
		strictEqual(m.QR_MARGIN, 4);
	} },
	{ name: "the requests are POST /api/enroll/tokens as the web and DELETE /api/devices/<id>", run: (m) => {
		deepStrictEqual(m.tokenRequest(), { path: "/api/enroll/tokens", init: { method: "POST", headers: { "content-type": "application/json" }, body: '{"createdBy":"web"}' } });
		deepStrictEqual(m.revokeRequest("ab12"), { path: "/api/devices/ab12", init: { method: "DELETE" } });
		strictEqual(m.ENROLL_TOKENS_PATH, "/api/enroll/tokens");
		strictEqual(m.DEVICES_PATH, "/api/devices");
	} },
	{ name: "the last contact reads 방금, minutes, hours or days, and 접속 기록 없음 without a time", run: (m) => {
		const at = (secondsAgo: number) => new Date(T0 - secondsAgo * 1000).toISOString();
		deepStrictEqual([null, undefined, "yesterday"].map((v) => m.lastSeenLabel(v, T0)), ["접속 기록 없음", "접속 기록 없음", "접속 기록 없음"]);
		deepStrictEqual([0, 59, 60, 120, 3599, 3600, 7200, 86399, 86400, 172800, -30].map((s) => m.lastSeenLabel(at(s), T0)),
			["방금 접속", "방금 접속", "1분 전 접속", "2분 전 접속", "59분 전 접속", "1시간 전 접속", "2시간 전 접속", "23시간 전 접속", "1일 전 접속", "2일 전 접속", "방금 접속"]);
		strictEqual(m.NO_CONTACT_LINE, "접속 기록 없음");
	} },
	{ name: "device rows list approved devices first and newest first, label missing models and statuses, and skip pending requests", run: (m) => {
		deepStrictEqual(m.deviceRows(DEVICES, T0), [
			{ id: "b".repeat(16), name: "iPhone · Safari", model: "모델 정보 없음", lastSeen: "방금 접속", status: "승인됨", approved: true },
			{ id: "a".repeat(16), name: "Pixel 9", model: "Pixel 9 Pro", lastSeen: "2분 전 접속", status: "승인됨", approved: true },
			{ id: "e".repeat(16), name: "Never seen", model: "Tab", lastSeen: "접속 기록 없음", status: "승인됨", approved: true },
			{ id: "c".repeat(16), name: "Old phone", model: "X", lastSeen: "방금 접속", status: "거절됨", approved: false },
		]);
		deepStrictEqual(m.deviceRows([{ ...DEVICES[2]!, status: "odd" }], T0)[0]?.status, "odd");
		deepStrictEqual(m.deviceRows([], T0), []);
	} },
	{ name: "opening the panel mints one QR, lists the devices and ticks every second; reopening repaints without a new token", run: async (m) => {
		const h = new Harness(m);
		const panel = m.createEnrollment(h.deps());
		await panel.start();
		deepStrictEqual(h.calls.map((c) => `${c.init.method ?? "GET"} ${c.path}`), ["GET /api/devices", "POST /api/enroll/tokens"]);
		deepStrictEqual(h.calls[1]!.init, { method: "POST", headers: { "content-type": "application/json" }, body: '{"createdBy":"web"}' });
		strictEqual(h.renders[0]!.view.message, "QR을 만드는 중…");
		deepStrictEqual(h.last.view, ready("남은 시간 10:00"));
		ok(h.last.svg!.startsWith("<svg "));
		strictEqual(h.last.rows.length, 4);
		deepStrictEqual(h.intervals.map((i) => i.ms), [1000]);
		deepStrictEqual(h.clears, []);
		h.now += 61_000;
		h.tick();
		deepStrictEqual(h.last.view, ready("남은 시간 8:59"));
		panel.stop();
		deepStrictEqual(h.clears, [1]);
		panel.stop();
		deepStrictEqual(h.clears, [1]);
		await panel.start();
		strictEqual(h.calls.filter((c) => c.path === "/api/enroll/tokens").length, 1);
		deepStrictEqual(h.intervals.map((i) => i.ms), [1000, 1000]);
		deepStrictEqual(h.clears, [1]);
		deepStrictEqual(h.last.view, ready("남은 시간 8:59"));
		deepStrictEqual(panel.view(), ready("남은 시간 8:59"));
	} },
	{ name: "when the token expires the QR disappears and only 새로 만들기 stays; pressing it mints a fresh token", run: async (m) => {
		const h = new Harness(m);
		const panel = m.createEnrollment(h.deps());
		await panel.start();
		h.now += 599_999;
		h.tick();
		deepStrictEqual(h.last.view, ready("남은 시간 0:01"));
		ok(h.last.svg !== null);
		h.now += 1;
		h.tick();
		const expired = h.last;
		deepStrictEqual(expired.view, EXPIRED_VIEW);
		strictEqual(expired.svg, null);
		deepStrictEqual(panel.view(), EXPIRED_VIEW);
		await panel.renew();
		strictEqual(h.calls.filter((c) => c.path === "/api/enroll/tokens").length, 2);
		const renewed = h.last;
		deepStrictEqual(renewed.view, ready("남은 시간 10:00"));
		ok(renewed.svg !== null && renewed.svg.startsWith("<svg "));
	} },
	{ name: "a second renew while one is in flight is ignored", run: async (m) => {
		const h = new Harness(m);
		let release!: (r: Response) => void;
		h.tokenResponse = () => new Promise<Response>((resolve) => { release = resolve; });
		const panel = m.createEnrollment(h.deps());
		const first = panel.renew();
		const second = panel.renew();
		deepStrictEqual(panel.view(), LOADING_VIEW);
		release(h.minted());
		await Promise.all([first, second]);
		strictEqual(h.calls.filter((c) => c.path === "/api/enroll/tokens").length, 1);
		deepStrictEqual(h.last.view, ready("남은 시간 10:00"));
	} },
	{ name: "a failed mint shows the reason and 새로 만들기 but no QR: network error, 503 without an address, other statuses, a bad body, no library", run: async (m) => {
		const errorView = (message: string): View => ({ qr: false, countdown: null, renew: true, expired: false, error: true, message });
		const cases: [() => Response | Promise<Response>, string][] = [
			[() => { throw new Error("offline"); }, "게이트웨이에 연결하지 못했습니다. 잠시 후 새로 만드세요."],
			[() => json(503, { error: "access_url_unknown" }), "접속 주소를 알 수 없습니다. 맥이 Wi-Fi에 연결되어 있는지 확인한 뒤 새로 만드세요."],
			[() => json(503, { error: "access_url_unknown", windows: true }), "접속 주소를 알 수 없습니다. PC가 Wi-Fi나 공유기에 연결되어 있는지 확인한 뒤 새로 만드세요."],
			[() => json(503, "not json"), "QR을 만들지 못했습니다 (http_503). 새로 만들기를 누르세요."],
			[() => json(500, { error: 7 }), "QR을 만들지 못했습니다 (http_500). 새로 만들기를 누르세요."],
			[() => json(200, { payload: PAYLOAD }), "QR을 만들지 못했습니다 (http_200). 새로 만들기를 누르세요."],
			[() => json(200, { error: "access_url_unknown" }), "접속 주소를 알 수 없습니다. 맥이 Wi-Fi에 연결되어 있는지 확인한 뒤 새로 만드세요."],
		];
		for (const [response, message] of cases) {
			const h = new Harness(m);
			h.tokenResponse = response;
			const panel = m.createEnrollment(h.deps());
			await panel.start();
			deepStrictEqual(h.last.view, errorView(message), message);
			strictEqual(h.last.svg, null);
			deepStrictEqual(panel.view(), errorView(message));
		}
		const h = new Harness(m);
		h.qrcode = undefined;
		const panel = m.createEnrollment(h.deps());
		await panel.start();
		deepStrictEqual(h.last.view, errorView("QR 라이브러리를 불러오지 못했습니다. 페이지를 새로 고치세요."));
		strictEqual(h.last.svg, null);
	} },
	{ name: "the device list follows device.list pushes, refuses non-arrays and survives a failed read", run: async (m) => {
		const h = new Harness(m);
		h.deviceResponse = () => { throw new Error("offline"); };
		const panel = m.createEnrollment(h.deps());
		await panel.start();
		const names = (harness: Harness) => harness.last.rows.map((r) => r.name);
		deepStrictEqual(names(h), []);
		panel.setDevices(DEVICES.slice(0, 1));
		deepStrictEqual(names(h), ["Pixel 9"]);
		panel.setDevices({ not: "a list" });
		deepStrictEqual(names(h), []);
		const closed = new Harness(m);
		closed.deviceResponse = () => json(403, { error: "forbidden" });
		await m.createEnrollment(closed.deps()).start();
		deepStrictEqual(names(closed), []);
	} },
	{ name: "등록 취소 arms a device for 5 seconds first, then a second press sends DELETE /api/devices/<id> and drops the row", run: async (m) => {
		const h = new Harness(m);
		const panel = m.createEnrollment(h.deps());
		await panel.start();
		const id = "a".repeat(16);
		strictEqual(await panel.revoke(id), "armed");
		strictEqual(h.last.armedId, id);
		strictEqual(h.calls.filter((c) => c.init.method === "DELETE").length, 0);
		h.now += 5000;
		h.tick();
		strictEqual(h.last.armedId, id);
		strictEqual(await panel.revoke("b".repeat(16)), "armed");
		strictEqual(h.last.armedId, "b".repeat(16));
		strictEqual(await panel.revoke(id), "armed");
		h.now += 5001;
		h.tick();
		strictEqual(h.last.armedId, null);
		strictEqual(await panel.revoke(id), "armed");
		strictEqual(h.calls.filter((c) => c.init.method === "DELETE").length, 0);
		h.now += 5000;
		strictEqual(await panel.revoke(id), "revoked");
		deepStrictEqual(h.calls.filter((c) => c.init.method === "DELETE"), [{ path: `/api/devices/${id}`, init: { method: "DELETE" } }]);
		strictEqual(h.last.armedId, null);
		deepStrictEqual(h.last.rows.map((r) => r.id), ["b".repeat(16), "e".repeat(16), "c".repeat(16)]);
		strictEqual(m.REVOKE_ARM_MS, 5000);
	} },
	{ name: "a refused DELETE throws its status, disarms and keeps the row", run: async (m) => {
		const h = new Harness(m);
		h.revokeResponse = () => json(404, { error: "unknown_device" });
		const panel = m.createEnrollment(h.deps());
		await panel.start();
		const id = "c".repeat(16);
		strictEqual(await panel.revoke(id), "armed");
		await rejects(panel.revoke(id), { message: "http_404" });
		strictEqual(h.last.armedId, null);
		ok(h.last.rows.some((r) => r.id === id));
		strictEqual(h.calls.filter((c) => c.init.method === "DELETE").length, 1);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/enroll.js", anchor: "export const QR_MARGIN", lines: 2 },
	{ file: "web/enroll.js", anchor: "export function parseEnrollment(" },
	{ file: "web/enroll.js", anchor: "export function secondsLeft(" },
	{ file: "web/enroll.js", anchor: "export function formatLeft(" },
	{ file: "web/enroll.js", anchor: "export function errorLine(" },
	{ file: "web/enroll.js", anchor: "export function enrollView(" },
	{ file: "web/enroll.js", anchor: "export function enrollQrSvg(" },
	{ file: "web/enroll.js", anchor: "export function tokenRequest(" },
	{ file: "web/enroll.js", anchor: "export function revokeRequest(" },
	{ file: "web/enroll.js", anchor: "export function lastSeenLabel(" },
	{ file: "web/enroll.js", anchor: "function contactTime(" },
	{ file: "web/enroll.js", anchor: "function newestFirst(" },
	{ file: "web/enroll.js", anchor: "export function deviceRows(" },
	{ file: "web/enroll.js", anchor: "export function createEnrollment(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "i18n.js"));
	i18n.setLanguage("ko");
	return await import(join(root, "enroll.js")) as Modules;
};
