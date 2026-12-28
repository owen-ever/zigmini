import { deepStrictEqual, ok, rejects, strictEqual } from "node:assert/strict";
import type * as PairModule from "../../src/cli/pair.ts";
import qrcode from "../../web/vendor/qrcode.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { borrowed } from "../fixtures/windows-guards.ts";
import * as windowsPhone from "./windows-phone.guards.ts";
import { join } from "node:path";

// Mutation guard tests for plan Todo 15 (src/cli/pair.ts: `zigmini pair` and the setup QR step). They take the module as a
// parameter so the mutation run can execute them against a mutated copy of src/ (plus web/vendor for the drawing).
// node:assert keeps a killed mutant from failing the test. Times and limits are literals on purpose.

export type Modules = typeof PairModule;

const T0 = Date.parse("2026-10-15T12:00:00.000Z");
export const TOKEN = "Zig1".repeat(11).slice(0, 43);
const URL_LAN = "http://192.0.2.10:18301";
export const PAYLOAD = `zigmini://enroll?v=1&u=${encodeURIComponent(URL_LAN)}&t=${TOKEN}&g=${"a".repeat(32)}&n=${encodeURIComponent("지그")}`;
const EXPIRES = "2026-10-15T12:10:00.000Z";
const URL_TLS = "https://192.0.2.10:18302";
const PAYLOAD_2 = `zigmini://enroll?v=2&u=${encodeURIComponent(URL_TLS)}&f=${"p".repeat(43)}&t=${TOKEN}&g=${"a".repeat(32)}&n=Zig`;

type Res = { status: number; json(): Promise<unknown> };
export type Recorded = { url: string; init: RequestInit };

export function fakeFetch(answer: () => Res | Promise<Res>, calls: Recorded[] = []): PairModule.FetchLike {
	return async (url, init) => {
		calls.push({ url, init });
		return await answer();
	};
}

export const json = (status: number, body: unknown): Res => ({ status, json: async () => body });

const ID = "0123456789abcdef";
const GOOD = () => json(200, { token: TOKEN, enrollmentId: ID, expiresAt: EXPIRES, payload: PAYLOAD });

type Row = { id: string; name: string; model: string; code: string; status: string; expiresAt: string; enrollmentId?: string };
const REQUEST: Row = { id: "fedcba9876543210", name: "Pixel\u001b[2J 9", model: "Pro", code: "4821", status: "pending", expiresAt: EXPIRES, enrollmentId: ID };

/**
 * `zigmini pair` against a gateway of the test. `lists` are its answers to the device list, one per question ("down": no answer, "broken": an
 * error, whatever it holds), the last
 * one repeated; a pause waits for nothing. `answer` is what is typed (null: the input ended); with `silent` nobody ever types.
 */
async function pairWorld(m: Modules, w: { lists: (Row[] | "down" | "broken")[]; answer?: string | null; silent?: boolean; decided?: number; terminal?: boolean; now?: () => number }) {
	const out: string[] = [], err: string[] = [], posts: string[] = [], questions: string[] = [];
	let asked = 0;
	const code = await m.pairCommand({
		lang: "en", webPort: 18300, now: w.now ?? (() => T0), out: (t) => { out.push(t); }, err: (t) => { err.push(t); },
		sleep: () => new Promise((resolve) => { setImmediate(resolve); }),
		fetch: async (url, init) => {
			if (url.endsWith("/api/enroll/tokens")) return json(200, { token: TOKEN, enrollmentId: ID, expiresAt: EXPIRES, payload: PAYLOAD_2 });
			if (init.method === "POST") { posts.push(url.replace("http://127.0.0.1:18300", "")); return json(w.decided ?? 200, {}); }
			const list = w.lists[Math.min(asked++, w.lists.length - 1)]!;
			if (list === "down") throw new Error("refused");
			if (list === "broken") return json(500, [REQUEST]);
			return json(200, list);
		},
		...(w.terminal === false ? {} : { ask: async (question: string) => { questions.push(question); return w.silent ? await new Promise<never>(() => {}) : w.answer ?? null; } }),
	});
	const before = asked;
	for (let i = 0; i < 5; i++) await new Promise((resolve) => { setImmediate(resolve); });
	return { code, out: out.slice(1).join(""), err: err.join(""), posts, questions, asked: before, askedLater: asked - before };
}

function asciiLines(): string[] {
	const qr = qrcode(0, "M");
	qr.addData(PAYLOAD);
	qr.make();
	return qr.createASCII(1, 4).split("\n");
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the address in the payload is read back only from a zigmini://enroll payload with an http(s) u parameter", run: (m) => {
		strictEqual(m.payloadUrl(PAYLOAD), URL_LAN);
		strictEqual(m.payloadUrl(`zigmini://enroll?v=1&u=${encodeURIComponent("https://home.example")}&t=${TOKEN}`), "https://home.example");
		for (const bad of [`https://enroll?u=${encodeURIComponent(URL_LAN)}`, "zigmini://enroll?v=1&t=x", "zigmini://enroll?u=ftp%3A%2F%2Fx", "zigmini://enroll?u=", ""]) {
			strictEqual(m.payloadUrl(bad), null, bad);
		}
	} },
	{ name: "the terminal QR is the library's half-block art, each line black on bright white, with a 4-module quiet zone and no token", run: (m) => {
		const text = m.qrAnsi(qrcode, PAYLOAD);
		const expected = asciiLines();
		ok(text.endsWith("\n"));
		const lines = text.slice(0, -1).split("\n");
		strictEqual(lines.length, expected.length);
		for (const [i, line] of lines.entries()) strictEqual(line, `\x1b[30;107m${expected[i]}\x1b[0m`, `line ${i}`);
		ok(!text.includes(TOKEN) && !text.includes("zigmini://"));
		strictEqual(m.QR_MARGIN, 4);
	} },
	{ name: "the caption rounds the remaining time up to whole minutes and never below zero", run: (m) => {
		deepStrictEqual([600_000, 599_999, 60_001, 60_000, 1, 0, -1, -60_000].map((ms) => m.minutesLeft(T0 + ms, T0)), [10, 10, 2, 1, 1, 0, 0, 0]);
	} },
	{ name: "the terminal text is caption, QR, address and the pair hint, and carries neither the token nor the payload", run: (m) => {
		const enrollment = { payload: PAYLOAD, expiresAt: T0 + 600_000, url: URL_LAN, enrollmentId: ID };
		const text = m.enrollmentText(qrcode, enrollment, T0);
		strictEqual(text, `폰 등록 QR (10분 안에 한 번만 쓸 수 있음)\n${m.qrAnsi(qrcode, PAYLOAD)}접속 주소: ${URL_LAN}\n폰의 지그미니 앱에서 QR을 찍으세요. 만료되면 \`zigmini pair\`로 새 QR을 만듭니다.\n`);
		ok(!text.includes(TOKEN) && !text.includes("zigmini://"));
		ok(m.enrollmentText(qrcode, enrollment, T0 + 540_001).startsWith("폰 등록 QR (1분 안에"));
	} },
	{ name: "next to a version 2 QR code the terminal says what an older app answers, and next to version 1 it does not", run: async (m) => {
		const minted = await m.mintEnrollment(fakeFetch(() => json(200, { token: TOKEN, enrollmentId: ID, expiresAt: EXPIRES, payload: PAYLOAD_2 })), 18300);
		deepStrictEqual(minted, { payload: PAYLOAD_2, expiresAt: T0 + 600_000, url: URL_TLS, enrollmentId: ID });
		// The quoted sentences are what the older app shows (android AppStrings.kt, app.notEnrollQr).
		const quoted = { en: "This is not a Zigmini device enrollment QR code.", ko: "지그미니 기기 등록 QR이 아닙니다." };
		for (const lang of ["en", "ko"] as const) {
			ok(m.enrollmentText(qrcode, minted, T0, lang).includes(quoted[lang]), lang);
			ok(!m.enrollmentText(qrcode, { payload: PAYLOAD, expiresAt: T0, url: URL_LAN, enrollmentId: ID }, T0, lang).includes(quoted[lang]), lang);
		}
	} },
	{ name: "an encrypted port that is closed is reported with the gateway's own reason", run: async (m) => {
		const refused = m.mintEnrollment(fakeFetch(() => json(503, { error: "encrypted_port_unavailable", message: "port 8702 is in use" })), 18300);
		await rejects(refused, (error: unknown) => error instanceof m.PairError && error.reason === "encrypted_port_unavailable" && m.pairFailureLine(error, "en").endsWith(": port 8702 is in use"));
	} },
	{ name: "minting posts createdBy cli to the web port and maps every failure to a PairError reason", run: async (m) => {
		const calls: Recorded[] = [];
		const minted = await m.mintEnrollment(fakeFetch(GOOD, calls), 18300);
		deepStrictEqual(minted, { payload: PAYLOAD, expiresAt: T0 + 600_000, url: URL_LAN, enrollmentId: ID });
		deepStrictEqual(calls, [{ url: "http://127.0.0.1:18300/api/enroll/tokens", init: { method: "POST", headers: { "content-type": "application/json" }, body: '{"createdBy":"cli"}', keepalive: false } }]);
		strictEqual(m.PAIR_CREATED_BY, "cli");
		const reason = async (answer: () => Res | Promise<Res>): Promise<string> => {
			try {
				await m.mintEnrollment(fakeFetch(answer), 18300);
				return "ok";
			} catch (error) {
				return error instanceof m.PairError ? error.reason : `other:${String(error)}`;
			}
		};
		strictEqual(await reason(() => { throw new Error("ECONNREFUSED"); }), "gateway_down");
		strictEqual(await reason(() => json(503, { error: "access_url_unknown" })), "access_url_unknown");
		strictEqual(await reason(() => json(503, { error: "busy" })), "http_503");
		strictEqual(await reason(() => json(500, "not json")), "http_500");
		strictEqual(await reason(() => json(201, { token: TOKEN, expiresAt: EXPIRES, payload: PAYLOAD })), "http_201");
		strictEqual(await reason(() => json(200, { error: "access_url_unknown" })), "bad_response");
		strictEqual(await reason(() => json(200, { payload: PAYLOAD })), "bad_response");
		strictEqual(await reason(() => json(200, { payload: PAYLOAD, expiresAt: "soon" })), "bad_response");
		strictEqual(await reason(() => json(200, { payload: `zigmini://enroll?v=1&t=${TOKEN}`, expiresAt: EXPIRES })), "bad_response");
		strictEqual(await reason(() => json(200, { payload: 7, expiresAt: EXPIRES })), "bad_response");
		strictEqual(await reason(() => json(200, null)), "bad_response");
		strictEqual(await reason(GOOD), "ok");
	} },
	{ name: "a failure line names the known reasons and quotes the others", run: (m) => {
		strictEqual(m.pairFailureLine(new m.PairError("gateway_down")), "폰 등록 QR을 만들지 못했습니다: 게이트웨이에 연결하지 못했습니다. `zigmini start`로 시작한 뒤 다시 하세요.");
		strictEqual(m.pairFailureLine(new m.PairError("access_url_unknown")), "폰 등록 QR을 만들지 못했습니다: 폰 앱을 쓰려면 먼저 `zigmini setup --access <tailscale|lan|domain>`, 그 뒤 `zigmini pair --apk`, `zigmini pair`를 실행하세요.");
		strictEqual(m.pairFailureLine(new m.PairError("bad_response")), "폰 등록 QR을 만들지 못했습니다: 게이트웨이가 알 수 없는 응답을 보냈습니다.");
		strictEqual(m.pairFailureLine(new m.PairError("http_500")), "폰 등록 QR을 만들지 못했습니다: 게이트웨이 응답 http_500");
		strictEqual(m.pairFailureLine(new Error("boom")), "폰 등록 QR을 만들지 못했습니다: 게이트웨이 응답 boom");
		strictEqual(m.pairFailureLine("odd"), "폰 등록 QR을 만들지 못했습니다: 게이트웨이 응답 odd");
	} },
	{ name: "the terminal waits for the phone of its own QR code, shows it with its number and sends the answer", run: async (m) => {
		const other = { ...REQUEST, id: "0".repeat(16), enrollmentId: "f".repeat(16), code: "1111" };
		const registered = { id: "1".repeat(16), name: "Old", model: "Old", code: "2222", status: "approved", expiresAt: "" };
		for (const [answer, path, text] of [["y", "approve", "Allowed."], [" YES ", "approve", "Allowed."], ["n", "deny", "Denied."], ["", "deny", "Denied."], ["yep", "deny", "Denied."]] as const) {
			const run = await pairWorld(m, { lists: ["down", "broken", [registered], [other], [registered, other, REQUEST]], answer });
			deepStrictEqual([run.asked, run.askedLater], [5, 0], "it asks until the request is there, and no more after the answer");
			deepStrictEqual([run.code, run.err, run.posts], [0, "", [`/api/devices/${REQUEST.id}/${path}`]], answer);
			ok(run.out.includes(text), run.out);
			strictEqual(run.questions.length, 1);
			ok(run.questions[0]!.includes("Pixel[2J 9 (Pro)") && run.questions[0]!.includes("4821") && !run.questions[0]!.includes("\u001b"), String(run.questions));
		}
	} },
	{ name: "an answer on the web page ends the question in the terminal without an error", run: async (m) => {
		const { enrollmentId: _enrollmentId, ...phone } = REQUEST;
		const registered = { ...phone, id: "1".repeat(16), status: "approved" };
		for (const after of [[{ ...REQUEST, status: "accepted" }], [registered]]) {
			const run = await pairWorld(m, { lists: [[REQUEST], [REQUEST], "down", after], silent: true });
			deepStrictEqual([run.code, run.err, run.posts, run.asked, run.askedLater], [0, "", [], 4, 0]);
			ok(run.out.includes("already answered on the gateway web page"), run.out);
		}
		const accepted = await pairWorld(m, { lists: [[{ ...REQUEST, status: "accepted" }]] });
		deepStrictEqual([accepted.code, accepted.questions], [0, []]);
		const crossed = await pairWorld(m, { lists: [[REQUEST], [registered]], answer: "y", decided: 409 });
		deepStrictEqual([crossed.code, crossed.err], [0, ""]);
		ok(crossed.out.includes("already answered"));
		const failed = await pairWorld(m, { lists: [[REQUEST]], answer: "y", decided: 500 });
		deepStrictEqual([failed.code, failed.err.includes("http_500")], [1, true]);
	} },
	{ name: "a QR code nobody scanned and a request nobody answered end with exit 1", run: async (m) => {
		let now = T0;
		const unscanned = await pairWorld(m, { lists: [[]], now: () => { now += 200_000; return now; } });
		deepStrictEqual([unscanned.code, unscanned.questions, unscanned.err.includes("zigmini pair"), unscanned.asked], [1, [], true, 2], "it ends when the QR code does");
	} },
	{ name: "a request that is gone, before its time is over or after, ends with one neutral sentence and exit 1", run: async (m) => {
		const ended = "The request has ended. Run `zigmini pair` for a new QR code and scan it.\n";
		// Other phones: the same name with another number, the same number with another name, and one that is not registered.
		const { enrollmentId: _enrollmentId, ...phone } = REQUEST;
		const others = [{ ...phone, id: "1".repeat(16), status: "approved", code: "1111" }, { ...phone, id: "2".repeat(16), status: "approved", name: "Galaxy" }, { ...phone, id: "3".repeat(16), status: "denied" }];
		for (const now of [T0, T0 + 600_000]) {
			for (const after of [[], others]) {
				const gone = await pairWorld(m, { lists: [[REQUEST], after], silent: true, now: () => now });
				deepStrictEqual([gone.code, gone.err, gone.posts], [1, ended, []]);
				const crossed = await pairWorld(m, { lists: [[REQUEST], after], answer: "y", decided: 409, now: () => now });
				deepStrictEqual([crossed.code, crossed.err], [1, ended]);
			}
		}
		const down = await pairWorld(m, { lists: [[REQUEST], "down"], answer: "y", decided: 409 });
		deepStrictEqual([down.code, down.err], [1, ended]);
	} },
	{ name: "without a terminal to ask in, or at the end of its input, the web page is named and the request stays open", run: async (m) => {
		const page = "http://127.0.0.1:18300";
		const none = await pairWorld(m, { lists: [[REQUEST]], terminal: false });
		deepStrictEqual([none.code, none.posts, none.out.includes(page)], [0, [], true]);
		const closed = await pairWorld(m, { lists: [[REQUEST]], answer: null });
		deepStrictEqual([closed.code, closed.posts, closed.out.includes(page)], [0, [], true]);
	} },
	{ name: "pair prints the terminal text of a version 1 QR code and exits 0 without a question, or prints the failure line to stderr and exits 1", run: async (m) => {
		const text = m.enrollmentText(qrcode, { payload: PAYLOAD, expiresAt: T0 + 600_000, url: URL_LAN, enrollmentId: ID }, T0);
		const out: string[] = [];
		const err: string[] = [];
		const deps = (answer: () => Res) => ({ ask: async () => { throw new Error("no question for version 1"); }, fetch: fakeFetch(answer), webPort: 18300, now: () => T0, out: (t: string) => { out.push(t); }, err: (t: string) => { err.push(t); } });
		strictEqual(await m.pairCommand(deps(GOOD)), 0);
		deepStrictEqual([out, err], [[text], []]);
		strictEqual(await m.pairCommand(deps(() => { throw new Error("down"); })), 1);
		deepStrictEqual([out, err], [[text], ["폰 등록 QR을 만들지 못했습니다: 게이트웨이에 연결하지 못했습니다. `zigmini start`로 시작한 뒤 다시 하세요.\n"]]);
		const apk = () => json(200, { url: `${URL_LAN}/app/zigmini.apk?t=${TOKEN}`, expiresAt: EXPIRES, versionName: "1.0.0" });
		deepStrictEqual([await m.pairCommand(deps(apk), true), out.length, err.length], [0, 2, 1]);
	} },
	...borrowed(windowsPhone, (pair: Modules) => ({ pair }),
		"pair asks before it makes the QR code, waits for the answer and the app port, and makes none after a no"),
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/cli/pair.ts", anchor: "export const QR_MARGIN", lines: 1 },
	{ file: "src/cli/pair.ts", anchor: "export async function mintEnrollment(" },
	{ file: "src/cli/pair.ts", anchor: "export function payloadUrl(" },
	{ file: "src/cli/pair.ts", anchor: "export function qrAnsi(" },
	{ file: "src/cli/pair.ts", anchor: "export function minutesLeft(" },
	{ file: "src/cli/pair.ts", anchor: "export function enrollmentText(" },
	{ file: "src/cli/pair.ts", anchor: "function failureReason(" },
	{ file: "src/cli/pair.ts", anchor: "export function pairFailureLine(" },
	{ file: "src/cli/pair.ts", anchor: "function needsApproval(" },
	{ file: "src/cli/pair.ts", anchor: "async function findRow(" },
	{ file: "src/cli/pair.ts", anchor: "async function allowPhone(" },
	{ file: "src/cli/pair.ts", anchor: "async function enroll(" },
	{ file: "src/cli/pair.ts", anchor: "export async function pairCommand(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "src/cli/pair.ts")) as Modules;
