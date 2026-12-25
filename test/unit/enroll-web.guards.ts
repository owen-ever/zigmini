import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import type * as EnrollModule from "../../web/enroll.js";
import strings from "../../web/i18n/enroll.js";
import { qrSvg } from "../../web/qr-slot.js";
import qrcode from "../../web/vendor/qrcode.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Mutation guard tests for plan Todo 15 (web/enroll.js, the 기기 등록 area of the web 설정 panel). They take the module as a
// parameter so the mutation run can execute them against a mutated copy. node:assert keeps a killed mutant from failing
// the test. Times are literals on purpose: a mutated constant must not move the expectation with it. When a token is made and
// how long its QR code shows are the slot's rules (qr-slot.guards.ts).

export type Modules = typeof EnrollModule;
type Device = EnrollModule.PublicDeviceLike;
type View = EnrollModule.EnrollViewModel;
type Row = EnrollModule.DeviceRow;

const T0 = Date.parse("2026-10-15T12:00:00.000Z");
const TOKEN = "Zig1".repeat(11).slice(0, 43);
const GATEWAY = "a".repeat(32);
const URL_LAN = "http://192.0.2.10:18301";
export const PAYLOAD = `zigmini://enroll?v=1&u=${encodeURIComponent(URL_LAN)}&t=${TOKEN}&g=${GATEWAY}&n=${encodeURIComponent("지그")}`;
const URL_TLS = "https://192.0.2.10:18302";
const PIN = "Pin0".repeat(11).slice(0, 43);
/** Contract 3 (work 56d17a48): the text of a version 2 QR code, for the encrypted connection, as the gateway builds it. */
export const PAYLOAD_V2 = `zigmini://enroll?${new URLSearchParams({ v: "2", u: URL_TLS, f: PIN, t: TOKEN, g: GATEWAY, n: "지그" })}`;
/** The Korean text of a dictionary key, as the page shows it. */
const ko = (key: string, params: Record<string, string> = {}): string => strings.ko[key]!.replace(/\{(\w+)\}/g, (_, name: string) => params[name]!);
/** The id the gateway gives the token of a QR code, and names again in the request of the phone that scanned it. */
const ENROLLMENT = "e".repeat(16);
/** Contract 6: a phone that scanned a QR code and waits to be allowed on the computer, as the device lists carry it. */
const request = (id: string, patch: Partial<Device> = {}): Device => ({
	id: id.repeat(16), name: "Galaxy S24", model: "S24 Ultra", code: "4821", status: "pending", createdAt: "2026-10-15T12:00:30.000Z", expiresAt: "2026-10-15T12:10:30.000Z",
	lastSeen: null, enrollmentId: ENROLLMENT, encrypted: true, ...patch,
});
const DEVICES: Device[] = [
	{ id: "a".repeat(16), name: "Pixel 9", status: "approved", createdAt: "2026-10-01T00:00:00.000Z", lastSeen: "2026-10-15T11:58:00.000Z", model: "Pixel 9 Pro" },
	{ id: "b".repeat(16), name: "iPhone · Safari", status: "approved", createdAt: "2026-10-02T00:00:00.000Z", lastSeen: "2026-10-15T11:59:30.000Z", model: null },
	{ id: "c".repeat(16), name: "Old phone", status: "denied", createdAt: "2026-10-03T00:00:00.000Z", lastSeen: "2026-10-15T11:59:59.000Z", model: "X" },
	{ id: "e".repeat(16), name: "Never seen", status: "approved", createdAt: "2026-09-01T00:00:00.000Z", lastSeen: null, model: "Tab" },
];

type Response = { ok: boolean; status: number; json(): Promise<unknown> };
type Call = { path: string; init: ReturnType<Modules["tokenRequest"]>["init"] };

/** A fake page: a clock, a recorded fetch, recorded timers and recorded renders. */
export class Harness {
	now = T0;
	calls: Call[] = [];
	renders: { view: View; svg: string | null; rows: Row[]; armedId: string | null }[] = [];
	intervals: { fn: () => void; ms: number }[] = [];
	clears: unknown[] = [];
	copied: string[] = [];
	/** What went out with the owner proof of the page: the answers to requests. */
	owner: Call[] = [];
	announced: string[] = [];
	answerResponse: () => Response | Promise<Response> = () => json(200, { ok: true });
	copyResult: () => Promise<boolean> = async () => true;
	tokenResponse: () => Response | Promise<Response> = () => this.minted();
	deviceResponse: () => Response = () => json(200, DEVICES);
	revokeResponse: () => Response = () => json(200, { ok: true });
	qrcode: EnrollModule.EnrollmentDeps["qrcode"] = qrcode;

	constructor(readonly m: Modules) {}

	minted(ttlMs = 600_000, enrollmentId?: string): Response {
		return json(200, { token: TOKEN, expiresAt: new Date(this.now + ttlMs).toISOString(), payload: PAYLOAD, ...(enrollmentId === undefined ? {} : { enrollmentId }) });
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
			ownerFetch: async (path, init) => {
				this.owner.push({ path, init });
				return await this.answerResponse();
			},
			announce: (text) => { this.announced.push(text); },
			copy: (text) => {
				this.copied.push(text);
				return this.copyResult();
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

const HINT = "폰의 지그미니 앱에서 이 QR을 찍으세요. 찍을 수 없으면 등록 글을 복사해 앱에 붙여 넣으세요. 10분 동안 한 번만 쓸 수 있습니다.";
const COPIED = "복사했습니다. 글을 폰으로 보내 지그미니 앱의 등록 글 붙여 넣기 칸에 넣으세요. 이 글로 폰을 등록할 수 있으니 다른 사람에게 보이지 마세요.";
const COPY_FAILED = "등록 글을 복사하지 못했습니다. 버튼을 다시 누르세요.";
const without = (message: string, renew = true, error = false): View => ({ qr: false, countdown: null, renew, error, message, note: null, requests: [] });
const IDLE_VIEW = without("생성을 누르면 QR이 나옵니다. QR은 10분 동안 보이고, 한 번만 쓸 수 있습니다.");
const UNSET_VIEW = without("폰이 접속할 방법을 먼저 고르세요. 외부 접속에서 고르면 여기에 생성 버튼이 나옵니다.", false);
const LOADING_VIEW = without("QR을 만드는 중…", false);
const EXPIRED_VIEW = without("10분이 지나 QR을 지웠습니다. 새 QR이 필요하면 생성을 누르세요.");
const USED_VIEW = without("기기를 등록했습니다. 다른 기기도 등록하려면 생성을 누르세요.");
const ready = (countdown: string, message = HINT, error = false, note: string | null = null): View => ({ qr: true, countdown, renew: false, error, message, note, requests: [] });
/** The place of the QR code while phones ask to connect: their requests alone. */
const asked = (...requests: EnrollModule.RequestView[]): View => ({ qr: false, countdown: null, renew: false, error: false, message: "", note: null, requests });
const tokens = (h: Harness) => h.calls.filter((c) => c.path === "/api/enroll/tokens").length;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a token response is accepted only as { payload: zigmini://enroll?…, expiresAt: <ISO time> }", run: (m) => {
		deepStrictEqual(m.parseEnrollment({ token: TOKEN, payload: PAYLOAD, expiresAt: "2026-10-15T12:10:00.000Z" }), { text: PAYLOAD, expiresAt: T0 + 600_000, enrollmentId: null });
		// Contract 6: the id of the token, by which the page knows the request of the phone that scanned this QR code.
		deepStrictEqual([ENROLLMENT, 7, null].map((enrollmentId) => m.parseEnrollment({ payload: PAYLOAD, expiresAt: "2026-10-15T12:10:00.000Z", enrollmentId })?.enrollmentId), [ENROLLMENT, null, null]);
		for (const bad of [null, undefined, "x", 7, [], {}, { payload: PAYLOAD }, { payload: PAYLOAD, expiresAt: 5 }, { payload: PAYLOAD, expiresAt: "soon" },
			{ payload: 7, expiresAt: "2026-10-15T12:10:00.000Z" }, { payload: `https://x/?t=${TOKEN}`, expiresAt: "2026-10-15T12:10:00.000Z" }]) {
			strictEqual(m.parseEnrollment(bad), null, JSON.stringify(bad));
		}
	} },
	{ name: "the view shows the QR with the remaining time and no 생성 button; without a QR the button is there unless one is on its way or the phone cannot connect yet", run: (m) => {
		const state = (status: "unset" | "idle" | "loading" | "expired" | "used" | "error", error = "") => ({ status, error, made: null, svg: null, left: 0 });
		deepStrictEqual(m.enrollView(state("unset"), null), UNSET_VIEW);
		deepStrictEqual(m.enrollView(state("idle"), null), IDLE_VIEW);
		deepStrictEqual(m.enrollView(state("loading"), null), LOADING_VIEW);
		deepStrictEqual(m.enrollView(state("expired"), null), EXPIRED_VIEW);
		deepStrictEqual(m.enrollView(state("used"), null), USED_VIEW);
		const shown = { status: "ready", error: "", made: { text: PAYLOAD, expiresAt: T0 + 600_000 }, svg: "<svg/>", left: 599 } as const;
		deepStrictEqual([null, true, false].map((copied) => m.enrollView(shown, copied)), [ready("남은 시간 9:59"), ready("남은 시간 9:59", COPIED), ready("남은 시간 9:59", COPY_FAILED, true)]);
		deepStrictEqual(m.enrollView(state("error", "access_url_unknown"), null), without("접속 주소를 알 수 없습니다. 맥이 Wi-Fi에 연결되어 있는지 확인한 뒤 생성을 다시 누르세요.", true, true));
		deepStrictEqual(m.enrollView(state("error", "http_500"), null), without("QR을 만들지 못했습니다 (http_500). 생성을 다시 누르세요.", true, true));
		strictEqual(m.errorLine("network"), "게이트웨이에 연결하지 못했습니다. 잠시 뒤 생성을 다시 누르세요.");
		strictEqual(m.errorLine("qr_unavailable"), "QR 라이브러리를 불러오지 못했습니다. 페이지를 새로 고치세요.");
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
		deepStrictEqual(m.deviceRows([...DEVICES, request("d"), request("f", { status: "accepted" })], T0), [
			{ id: "b".repeat(16), name: "iPhone · Safari", model: "모델 정보 없음", lastSeen: "방금 접속", status: "승인됨", approved: true, reenroll: null },
			{ id: "a".repeat(16), name: "Pixel 9", model: "Pixel 9 Pro", lastSeen: "2분 전 접속", status: "승인됨", approved: true, reenroll: null },
			{ id: "e".repeat(16), name: "Never seen", model: "Tab", lastSeen: "접속 기록 없음", status: "승인됨", approved: true, reenroll: null },
			{ id: "c".repeat(16), name: "Old phone", model: "X", lastSeen: "방금 접속", status: "거절됨", approved: false, reenroll: null },
		]);
		deepStrictEqual(m.deviceRows([{ ...DEVICES[2]!, status: "odd" }], T0)[0]?.status, "odd");
		deepStrictEqual(m.deviceRows([], T0), []);
	} },
	{ name: "opening the panel lists the devices and shows the 생성 button without asking for a token, however long it stays open", run: async (m) => {
		const h = new Harness(m);
		const panel = m.createEnrollment(h.deps());
		await panel.start();
		deepStrictEqual(h.calls.map((c) => `${c.init.method ?? "GET"} ${c.path}`), ["GET /api/devices"]);
		deepStrictEqual([h.renders[0]!.view, h.last.view, h.last.svg, h.last.rows.length, h.intervals.map((i) => i.ms)], [IDLE_VIEW, IDLE_VIEW, null, 4, [1000]]);
		h.now += 3_600_000;
		h.tick();
		deepStrictEqual([h.last.view, tokens(h)], [IDLE_VIEW, 0]);
	} },
	{ name: "a press on 생성 shows the QR of one token for ten minutes, also after the panel was closed and opened; then the button is back", run: async (m) => {
		const h = new Harness(m);
		const panel = m.createEnrollment(h.deps());
		await panel.start();
		const pressed = panel.renew();
		deepStrictEqual(h.last, { ...h.last, view: LOADING_VIEW, svg: null });
		await pressed;
		deepStrictEqual(h.calls.at(-1), { path: "/api/enroll/tokens", init: { method: "POST", headers: { "content-type": "application/json" }, body: '{"createdBy":"web"}' } });
		deepStrictEqual([h.last.view, h.last.svg], [ready("남은 시간 10:00"), qrSvg(qrcode, PAYLOAD)]);
		h.now += 61_000;
		h.tick();
		deepStrictEqual(h.last.view, ready("남은 시간 8:59"));
		panel.stop();
		deepStrictEqual(h.clears, [1]);
		await panel.start();
		deepStrictEqual([h.last.view, panel.view(), tokens(h)], [ready("남은 시간 8:59"), ready("남은 시간 8:59"), 1]);
		h.now += 539_000;
		h.tick();
		deepStrictEqual([h.last.view, h.last.svg, tokens(h)], [EXPIRED_VIEW, null, 1]);
		await panel.renew();
		deepStrictEqual([h.last.view, tokens(h)], [ready("남은 시간 10:00"), 2]);
		panel.setAddress("https://other.example.com");
		deepStrictEqual([h.last.view, h.last.svg, tokens(h)], [IDLE_VIEW, null, 2]);
	} },
	{ name: "bug 760: 등록 글 복사 puts the text of the shown QR on the clipboard, says how that ended until the QR goes, and does nothing without a QR", run: async (m) => {
		const h = new Harness(m);
		const panel = m.createEnrollment(h.deps());
		await panel.copy();
		deepStrictEqual([h.copied, h.renders.length], [[], 0]);
		await panel.renew();
		await panel.copy();
		// The same text the phone would scan: no second token, and no part of it in what the page draws.
		deepStrictEqual([h.copied, tokens(h), h.last.view, panel.view()], [[PAYLOAD], 1, ready("남은 시간 10:00", COPIED), ready("남은 시간 10:00", COPIED)]);
		ok(!JSON.stringify(h.renders).includes(TOKEN));
		h.copyResult = async () => false;
		await panel.copy();
		deepStrictEqual(h.last.view, ready("남은 시간 10:00", COPY_FAILED, true));
		h.now += 600_000;
		await panel.copy();
		deepStrictEqual([h.copied.length, panel.view()], [2, EXPIRED_VIEW]);
		// The next QR starts with its own line, also when the last copy ends only after the QR it was taken from is gone.
		await panel.renew();
		deepStrictEqual(h.last.view, ready("남은 시간 10:00"));
		const slow = Promise.withResolvers<boolean>();
		h.copyResult = () => slow.promise;
		const late = panel.copy();
		h.now += 600_000;
		panel.paint();
		await panel.renew();
		slow.resolve(true);
		await late;
		deepStrictEqual(h.last.view, ready("남은 시간 10:00"));
	} },
	{ name: "bug 761: until somebody chose how the phone connects the area says that alone, and a press asks for nothing", run: async (m) => {
		const h = new Harness(m);
		const panel = m.createEnrollment(h.deps());
		await panel.start();
		panel.setAddress(null);
		await panel.renew();
		deepStrictEqual([h.last.view, tokens(h)], [UNSET_VIEW, 0]);
		panel.setAddress("https://phone.example.com");
		deepStrictEqual([h.last.view, tokens(h)], [IDLE_VIEW, 0]);
	} },
	{ name: "a refused token shows its reason, the 생성 button and no QR", run: async (m) => {
		for (const [response, error] of [[() => json(503, { error: "access_url_unknown" }), "access_url_unknown"], [() => json(200, { payload: PAYLOAD }), "http_200"]] as const) {
			const h = new Harness(m);
			h.tokenResponse = response;
			const panel = m.createEnrollment(h.deps());
			await panel.renew();
			deepStrictEqual([h.last.view, h.last.svg, panel.view()], [without(m.errorLine(error), true, true), null, without(m.errorLine(error), true, true)]);
		}
	} },
	{ name: "the QR goes when a phone has enrolled with it, and stays through every other change of the device list", run: async (m) => {
		const phone = (id: string, status = "approved"): Device => ({ id: id.repeat(16), name: "New phone", status, createdAt: "2026-10-15T12:01:00.000Z", lastSeen: null, model: "P" });
		const h = new Harness(m);
		const panel = m.createEnrollment(h.deps());
		await panel.renew();
		// The first list names the devices that were there before the QR, whenever it arrives.
		panel.setDevices(DEVICES);
		strictEqual(h.last.view.qr, true);
		for (const list of [DEVICES, DEVICES.slice(1), [...DEVICES.slice(1), phone("f", "denied")], { not: "a list" }, DEVICES.slice(1)]) {
			panel.setDevices(list);
			strictEqual(h.last.view.qr, true, JSON.stringify(list));
		}
		panel.setDevices([...DEVICES.slice(1), phone("f")]);
		deepStrictEqual([h.last.view, h.last.svg, h.last.rows.some((row) => row.id === "f".repeat(16)), tokens(h)], [USED_VIEW, null, true, 1]);
		// Without a QR a new device changes the list alone.
		const quiet = new Harness(m);
		const closed = m.createEnrollment(quiet.deps());
		await closed.start();
		closed.setDevices([...DEVICES, phone("f")]);
		deepStrictEqual(quiet.last.view, IDLE_VIEW);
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
	{ name: "under a version 2 QR code the area also names the older app's own answer and what to do, with every copy line; under any other text it adds nothing", run: (m) => {
		const shown = (text: string) => ({ status: "ready", error: "", made: { text, expiresAt: T0 + 600_000 }, svg: "<svg/>", left: 599 } as const);
		const note = ko("enroll.olderApp");
		deepStrictEqual([null, true, false].map((copied) => m.enrollView(shown(PAYLOAD_V2), copied)),
			[ready("남은 시간 9:59", HINT, false, note), ready("남은 시간 9:59", COPIED, false, note), ready("남은 시간 9:59", COPY_FAILED, true, note)]);
		for (const text of [PAYLOAD, PAYLOAD.replace("v=1", "v=3"), PAYLOAD.replace("v=1&", ""), `${PAYLOAD}&x=v%3D2`]) strictEqual(m.enrollView(shown(text), null).note, null, text);
	} },
	{ name: "a QR code for the encrypted connection is drawn like any other, shows neither its token nor its fingerprint as text, and takes its note along when it ends", run: async (m) => {
		const h = new Harness(m);
		h.tokenResponse = () => json(200, { token: TOKEN, expiresAt: new Date(h.now + 600_000).toISOString(), payload: PAYLOAD_V2 });
		const panel = m.createEnrollment(h.deps());
		await panel.renew();
		deepStrictEqual([h.last.view, h.last.svg], [ready("남은 시간 10:00", HINT, false, ko("enroll.olderApp")), qrSvg(qrcode, PAYLOAD_V2)]);
		ok(!JSON.stringify(h.last.view).includes(TOKEN) && !JSON.stringify(h.last.view).includes(PIN));
		h.now += 600_000;
		panel.paint();
		deepStrictEqual([h.last.view, h.last.svg], [EXPIRED_VIEW, null]);
	} },
	{ name: "a token the gateway refuses because the encrypted connection is not open has its own line and keeps the Create button", run: async (m) => {
		const line = ko("enroll.error.encrypted_port_unavailable");
		strictEqual(m.errorLine("encrypted_port_unavailable"), line);
		const h = new Harness(m);
		h.tokenResponse = () => json(503, { error: "encrypted_port_unavailable", message: "Cannot open port 18302 for the encrypted phone connection: address already in use. Close the program that uses the port, then try again." });
		const panel = m.createEnrollment(h.deps());
		await panel.renew();
		deepStrictEqual([h.last.view, h.last.svg], [without(line, true, true), null]);
	} },
	{ name: "a phone enrolled before the encrypted connection carries the line that it has to enroll again, and the list gets one line above it while any row has one", run: (m) => {
		const [pixel, iphone, old] = DEVICES as [Device, Device, Device, ...Device[]];
		const rows = m.deviceRows([{ ...pixel, reenroll: true }, iphone, { ...old, reenroll: false }], T0);
		deepStrictEqual(rows.map((row) => [row.name, row.reenroll]), [["iPhone · Safari", null], ["Pixel 9", ko("enroll.reenroll.row")], ["Old phone", null]]);
		strictEqual(m.reenrollNotice(rows), ko("enroll.reenroll.notice"));
		strictEqual(m.reenrollNotice(rows.filter((row) => row.reenroll === null)), null);
		strictEqual(m.reenrollNotice([]), null);
	} },
	{ name: "an open request shows the phone, its number and the time it has left; the line under them is the question, the wait after Allow, or why the last answer did not work", run: (m) => {
		const id = "d".repeat(16);
		const base = { id, name: "Galaxy S24", model: "S24 Ultra", code: "4821", left: "남은 시간 10:30", allowed: false, busy: false, line: ko("enroll.request.question"), error: false };
		deepStrictEqual(m.requestView(request("d"), T0), base);
		deepStrictEqual(m.requestView(request("d", { model: null }), T0 + 629_000), { ...base, model: "모델 정보 없음", left: "남은 시간 0:01" });
		deepStrictEqual(m.requestView(request("d"), T0, true), { ...base, busy: true });
		deepStrictEqual(m.requestView(request("d"), T0, false, "why not"), { ...base, line: "why not", error: true });
		// Once allowed, the request only waits for the phone, whatever went before.
		deepStrictEqual(m.requestView(request("d", { status: "accepted" }), T0, true, "why not"), { ...base, allowed: true, busy: true, line: ko("enroll.request.allowed"), error: false });
		deepStrictEqual([request("d"), request("d", { status: "accepted" }), ...DEVICES].map((device) => m.openRequest(device)), [true, true, false, false, false, false]);
		deepStrictEqual(m.answerRequest(id, "approve"), { path: `/api/devices/${id}/approve`, init: { method: "POST" } });
		deepStrictEqual(m.answerRequest(id, "deny"), { path: `/api/devices/${id}/deny`, init: { method: "POST" } });
	} },
	{ name: "while a phone asks to connect, the place of the QR code shows its request alone and counts its time down, and the device list leaves requests out", run: async (m) => {
		const h = new Harness(m);
		const panel = m.createEnrollment(h.deps());
		await panel.start();
		panel.setDevices([...DEVICES, request("d")]);
		const one = asked(m.requestView(request("d"), T0));
		deepStrictEqual([h.last.view, panel.view(), h.last.svg, h.last.rows.length], [one, one, null, 4]);
		h.now += 61_000;
		h.tick();
		strictEqual(h.last.view.requests[0]?.left, "남은 시간 9:29");
		// Several phones can ask at once; they keep the order of the list.
		panel.setDevices([...DEVICES, request("d"), request("f", { name: "Tab S9", code: "0073", status: "accepted" })]);
		deepStrictEqual(h.last.view.requests.map((item) => [item.name, item.code, item.allowed]), [["Galaxy S24", "4821", false], ["Tab S9", "0073", true]]);
		// When no request is left, the place is the QR slot's again.
		panel.setDevices(DEVICES);
		deepStrictEqual([h.last.view.requests, h.last.view.renew], [[], true]);
	} },
	{ name: "the request of the shown QR code takes that QR code away at once; the request of another QR code only covers it", run: async (m) => {
		const h = new Harness(m);
		h.tokenResponse = () => h.minted(600_000, ENROLLMENT);
		const panel = m.createEnrollment(h.deps());
		await panel.start();
		await panel.renew();
		const other = request("f", { enrollmentId: "0".repeat(16) });
		panel.setDevices([...DEVICES, other]);
		deepStrictEqual([h.last.view, h.last.svg], [asked(m.requestView(other, T0)), null]);
		panel.setDevices(DEVICES);
		deepStrictEqual([h.last.view, h.last.svg, tokens(h)], [ready("남은 시간 10:00"), qrSvg(qrcode, PAYLOAD), 1]);
		panel.setDevices([...DEVICES, request("d")]);
		strictEqual(h.last.view.requests.length, 1);
		// That request ends without an answer: the QR code it used does not come back.
		panel.setDevices(DEVICES);
		deepStrictEqual([h.last.view, h.last.svg, tokens(h)], [without(ko("enroll.ended")), null, 1]);
		// A token answer without an id (an older gateway) matches no request.
		const old = new Harness(m);
		const before = m.createEnrollment(old.deps());
		await before.renew();
		before.setDevices([request("d", { enrollmentId: undefined })]);
		before.setDevices([]);
		strictEqual(old.last.view.qr, true);
	} },
	{ name: "Allow goes out once with the owner proof of the page and keeps the buttons off, then the request waits for the phone; when its device is there, the place says so", run: async (m) => {
		const id = "d".repeat(16);
		const h = new Harness(m);
		const panel = m.createEnrollment(h.deps());
		await panel.start();
		panel.setDevices([...DEVICES, request("d")]);
		const gate = Promise.withResolvers<Response>();
		h.answerResponse = () => gate.promise;
		const sent = panel.answer(id, "approve");
		deepStrictEqual([h.owner, h.last.view], [[{ path: `/api/devices/${id}/approve`, init: { method: "POST" } }], asked(m.requestView(request("d"), T0, true))]);
		strictEqual(await panel.answer(id, "deny"), null);
		strictEqual(h.owner.length, 1);
		gate.resolve(json(200, { ok: true }));
		strictEqual(await sent, null);
		const waiting = asked(m.requestView(request("d", { status: "accepted" }), T0, true));
		deepStrictEqual(h.last.view, waiting);
		panel.setDevices([...DEVICES, request("d", { status: "accepted" })]);
		deepStrictEqual(h.last.view, waiting);
		const enrolled: Device = { id: "9".repeat(16), name: "Galaxy S24", status: "approved", createdAt: "2026-10-15T12:01:00.000Z", lastSeen: null, model: "S24 Ultra" };
		panel.setDevices([...DEVICES, enrolled]);
		deepStrictEqual([h.last.view, h.last.rows.some((row) => row.id === enrolled.id)], [USED_VIEW, true]);
		// Nothing of it went through the plain fetch.
		deepStrictEqual(h.calls.map((c) => c.path), ["/api/devices"]);
	} },
	{ name: "Deny takes the request away and brings the Create button back with the line that the phone was denied, also when the gateway's list comes first", run: async (m) => {
		const id = "d".repeat(16);
		const denied = without(ko("enroll.denied"));
		const h = new Harness(m);
		const panel = m.createEnrollment(h.deps());
		await panel.start();
		panel.setDevices([...DEVICES, request("d")]);
		strictEqual(await panel.answer(id, "deny"), null);
		deepStrictEqual([h.owner, h.last.view], [[{ path: `/api/devices/${id}/deny`, init: { method: "POST" } }], denied]);
		panel.setDevices(DEVICES);
		deepStrictEqual(h.last.view, denied);
		const early = new Harness(m);
		const page = m.createEnrollment(early.deps());
		await page.start();
		page.setDevices([...DEVICES, request("d")]);
		const gate = Promise.withResolvers<Response>();
		early.answerResponse = () => gate.promise;
		const sent = page.answer(id, "deny");
		page.setDevices(DEVICES);
		deepStrictEqual(early.last.view, denied);
		gate.resolve(json(200, { ok: true }));
		await sent;
		deepStrictEqual(early.last.view, denied);
		// The next request starts with its buttons on.
		page.setDevices([...DEVICES, request("d")]);
		deepStrictEqual(early.last.view, asked(m.requestView(request("d"), T0)));
	} },
	{ name: "an answer the gateway does not take: a request that is over goes with its own line, and an answer from another computer or a failed one stays on the request with the buttons on again", run: async (m) => {
		const id = "d".repeat(16);
		const open = async () => {
			const h = new Harness(m);
			const panel = m.createEnrollment(h.deps());
			await panel.start();
			panel.setDevices([...DEVICES, request("d")]);
			return { h, panel };
		};
		const over = await open();
		over.h.answerResponse = () => json(409, { error: "request_ended" });
		strictEqual(await over.panel.answer(id, "approve"), ko("enroll.request.over"));
		deepStrictEqual(over.h.last.view, without(ko("enroll.ended")));
		const far = await open();
		far.h.answerResponse = () => json(403, { ok: false, code: "mac_only", error: "mac_only", message: "refused" });
		strictEqual(await far.panel.answer(id, "approve"), null);
		deepStrictEqual(far.h.last.view, asked(m.requestView(request("d"), T0, false, ko("enroll.request.macOnly"))));
		// The next press clears that line while its answer is on its way.
		const gate = Promise.withResolvers<Response>();
		far.h.answerResponse = () => gate.promise;
		const again = far.panel.answer(id, "deny");
		deepStrictEqual(far.h.last.view, asked(m.requestView(request("d"), T0, true)));
		gate.resolve(json(500, { error: "boom" }));
		await again;
		deepStrictEqual(far.h.last.view, asked(m.requestView(request("d"), T0, false, ko("enroll.request.failed", { error: "boom" }))));
		const cases: [() => Response | Promise<Response>, string][] = [[() => { throw new Error("offline"); }, "network"], [() => json(502, null), "http_502"], [() => json(403, { error: "forbidden" }), "forbidden"]];
		for (const [answer, error] of cases) {
			const lost = await open();
			lost.h.answerResponse = answer;
			strictEqual(await lost.panel.answer(id, "deny"), null);
			deepStrictEqual(lost.h.last.view, asked(m.requestView(request("d"), T0, false, ko("enroll.request.failed", { error }))), error);
		}
	} },
	{ name: "a new request is announced once, with its number digit by digit; a list drawn or pushed again says nothing, and a list that is no list ends no request", run: async (m) => {
		const h = new Harness(m);
		const panel = m.createEnrollment(h.deps());
		await panel.start();
		deepStrictEqual(h.announced, []);
		panel.setDevices([...DEVICES, request("d")]);
		deepStrictEqual(h.announced, [ko("enroll.request.announce", { name: "Galaxy S24", model: "S24 Ultra", code: "4 8 2 1" })]);
		panel.setDevices([...DEVICES, request("d")]);
		panel.setDevices([...DEVICES, request("d", { status: "accepted" })]);
		h.tick();
		panel.paint();
		panel.setDevices({ not: "a list" });
		deepStrictEqual([h.announced.length, h.last.view.requests], [1, []]);
		panel.setDevices([...DEVICES, request("d", { status: "accepted" })]);
		deepStrictEqual([h.announced.length, h.last.view.requests.length], [1, 1]);
		// Two phones in one list are one announcement.
		panel.setDevices([...DEVICES, request("d"), request("f", { name: "Tab S9", model: null, code: "0073" }), request("7", { name: "Fold", code: "1200" })]);
		deepStrictEqual(h.announced.slice(1), [`${ko("enroll.request.announce", { name: "Tab S9", model: "모델 정보 없음", code: "0 0 7 3" })} ${ko("enroll.request.announce", { name: "Fold", model: "S24 Ultra", code: "1 2 0 0" })}`]);
	} },
	{ name: "a request that leaves by itself ends with its own line, one that leaves as a new device with the line of a finished enrollment, and neither touches a QR code on its way or the line that no way to connect is chosen", run: async (m) => {
		const h = new Harness(m);
		const panel = m.createEnrollment(h.deps());
		await panel.start();
		panel.setDevices([...DEVICES, request("d")]);
		panel.setDevices(DEVICES);
		deepStrictEqual(h.last.view, without(ko("enroll.ended")));
		panel.setDevices([...DEVICES, request("f")]);
		panel.setDevices([...DEVICES, { id: "9".repeat(16), name: "Galaxy S24", status: "approved", createdAt: "2026-10-15T12:01:00.000Z", lastSeen: null, model: "S24 Ultra" }]);
		deepStrictEqual(h.last.view, USED_VIEW);
		const unset = new Harness(m);
		const none = m.createEnrollment(unset.deps());
		none.setAddress(null);
		none.setDevices([request("d")]);
		none.setDevices([]);
		deepStrictEqual(unset.last.view, UNSET_VIEW);
		const slow = new Harness(m);
		const gate = Promise.withResolvers<Response>();
		slow.tokenResponse = () => gate.promise;
		const busy = m.createEnrollment(slow.deps());
		busy.setDevices([request("d")]);
		const pressed = busy.renew();
		busy.setDevices([]);
		deepStrictEqual(slow.last.view, LOADING_VIEW);
		gate.resolve(slow.minted());
		await pressed;
		deepStrictEqual(slow.last.view, ready("남은 시간 10:00"));
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/enroll.js", anchor: "export const REVOKE_ARM_MS", lines: 1 },
	{ file: "web/enroll.js", anchor: "export function parseEnrollment(" },
	{ file: "web/enroll.js", anchor: "export function errorLine(" },
	{ file: "web/enroll.js", anchor: "function secondVersion(" },
	{ file: "web/enroll.js", anchor: "export function enrollView(" },
	{ file: "web/enroll.js", anchor: "export function tokenRequest(" },
	{ file: "web/enroll.js", anchor: "export function revokeRequest(" },
	{ file: "web/enroll.js", anchor: "export function lastSeenLabel(" },
	{ file: "web/enroll.js", anchor: "function contactTime(" },
	{ file: "web/enroll.js", anchor: "function newestFirst(" },
	{ file: "web/enroll.js", anchor: "export function deviceRows(" },
	{ file: "web/enroll.js", anchor: "export function reenrollNotice(" },
	{ file: "web/enroll.js", anchor: "export function openRequest(" },
	{ file: "web/enroll.js", anchor: "export function requestView(" },
	{ file: "web/enroll.js", anchor: "export function answerRequest(" },
	{ file: "web/enroll.js", anchor: "function announcement(" },
	{ file: "web/enroll.js", anchor: "export function createEnrollment(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runMutant runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const i18n = await import(join(root, "web/i18n.js"));
	i18n.setLanguage("ko");
	return await import(join(root, "web/enroll.js")) as Modules;
};
