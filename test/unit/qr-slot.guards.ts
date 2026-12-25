import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as SlotModule from "../../web/qr-slot.js";
import qrcode from "../../web/vendor/qrcode.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 762: mutation guard tests for the place of a phone QR code in the settings (web/qr-slot.js). They take the module
// as a parameter so the mutation run can execute them against a mutated copy. The clock is moved, never waited for, and times
// are literals on purpose: a mutated constant must not move the expectation with it.

export type Modules = typeof SlotModule;
type Made = SlotModule.QrMade & { readonly note: string };
type Res = { status: number; json(): Promise<unknown> };

const T0 = Date.parse("2026-12-24T03:00:00.000Z");
const json = (status: number, body: unknown): Res => ({ status, json: async () => body });

class Harness {
	at = T0;
	calls: { path: string; init: SlotModule.RequestSpec["init"] }[] = [];
	paints: SlotModule.QrState<Made>[] = [];
	timers = new Map<number, () => void>();
	periods: number[] = [];
	answer: () => Res | Promise<Res> = () => this.minted("first");
	readonly slot: SlotModule.QrSlot<Made>;

	constructor(m: Modules, withQr = true) {
		this.slot = m.createQrSlot<Made>({
			request: () => ({ path: "/api/qa-token", init: { method: "POST" } }),
			parse: (body) => typeof (body as Made | null)?.text === "string" ? body as Made : null,
			paint: () => { this.paints.push(this.slot.state()); },
		}, {
			fetch: async (path, init) => {
				this.calls.push({ path, init });
				return await this.answer();
			},
			now: () => this.at, qrcode: withQr ? qrcode : undefined,
			setInterval: (fn, ms) => {
				this.periods.push(ms);
				this.timers.set(this.periods.length, fn);
				return this.periods.length;
			},
			clearInterval: (timer) => { this.timers.delete(timer as number); },
		});
	}

	minted(text: string): Res {
		return json(200, { text, expiresAt: this.at + 600_000, note: "kept" });
	}

	/** One second of the open settings: every running timer fires once. */
	tick(): void {
		for (const fire of [...this.timers.values()]) fire();
	}

	get last() {
		return this.paints.at(-1)!;
	}
}

const none = (status: SlotModule.QrStatus, error = ""): SlotModule.QrState<Made> => ({ status, error, made: null, svg: null, left: 0 });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the time left counts whole seconds up, never goes below zero and reads as minutes and seconds", run: (m) => {
		deepStrictEqual([600_000, 1500, 1001, 1000, 999, 1, 0, -5000].map((ms) => m.secondsLeft(T0 + ms, T0)), [600, 2, 2, 1, 1, 1, 0, 0]);
		deepStrictEqual([600, 598, 61, 60, 59, 9, 0, 3599].map(m.formatLeft), ["10:00", "9:58", "1:01", "1:00", "0:59", "0:09", "0:00", "59:59"]);
	} },
	{ name: "the drawing is the vendored library's scalable SVG with a 4-module quiet zone, and the text is not in it", run: (m) => {
		const text = `zigmini://enroll?v=1&t=${"Zig1".repeat(11).slice(0, 43)}`;
		const svg = m.qrSvg(qrcode, text);
		const qr = qrcode(0, "M");
		qr.addData(text);
		qr.make();
		strictEqual(svg, qr.createSvgTag({ cellSize: 1, margin: 4, scalable: true }));
		ok(svg.startsWith("<svg ") && svg.includes(`viewBox="0 0 ${qr.getModuleCount() + 8} ${qr.getModuleCount() + 8}"`) && !svg.includes("zigmini://"));
		strictEqual(m.QR_MARGIN, 4);
	} },
	{ name: "opening the settings draws once and then every second, and asks for no token however long they stay open", run: async (m) => {
		const h = new Harness(m);
		h.slot.start();
		deepStrictEqual([h.paints, h.periods, h.calls], [[none("idle")], [1000], []]);
		h.at += 3_600_000;
		h.tick();
		deepStrictEqual([h.paints.length, h.last, h.calls], [2, none("idle"), []]);
		// Opened again without a close in between: one timer runs, not two.
		h.slot.start();
		strictEqual(h.timers.size, 1);
		h.slot.stop();
		strictEqual(h.timers.size, 0);
		h.slot.stop();
		h.slot.start();
		deepStrictEqual([h.timers.size, h.calls], [1, []]);
	} },
	{ name: "a press makes one token; its QR code shows until the ten minutes end and then leaves neither drawing nor token behind", run: async (m) => {
		const h = new Harness(m);
		h.slot.start();
		await h.slot.create();
		deepStrictEqual(h.calls, [{ path: "/api/qa-token", init: { method: "POST" } }]);
		deepStrictEqual(h.paints[1], none("loading"));
		deepStrictEqual(h.last, { status: "ready", error: "", made: { text: "first", expiresAt: T0 + 600_000, note: "kept" }, svg: m.qrSvg(qrcode, "first"), left: 600 });
		h.at = T0 + 599_999;
		h.tick();
		deepStrictEqual([h.last.status, h.last.left, h.last.svg !== null], ["ready", 1, true]);
		h.at = T0 + 600_000;
		h.tick();
		deepStrictEqual(h.last, none("expired"));
		// It stays gone, also when the clock of the Mac goes back, and only another press asks for a token.
		h.at = T0;
		h.tick();
		deepStrictEqual([h.last, h.calls.length], [none("expired"), 1]);
		h.answer = () => h.minted("second");
		await h.slot.create();
		deepStrictEqual([h.last.made?.text, h.last.svg, h.calls.length], ["second", m.qrSvg(qrcode, "second"), 2]);
	} },
	{ name: "a QR code keeps its time while the settings are closed: reopened before its end it is there, after it it is gone, with no new token", run: async (m) => {
		const h = new Harness(m);
		h.slot.start();
		await h.slot.create();
		h.slot.stop();
		h.at = T0 + 240_000;
		h.slot.start();
		deepStrictEqual([h.last.status, h.last.left, h.last.made?.text], ["ready", 360, "first"]);
		h.slot.stop();
		h.at = T0 + 600_001;
		h.slot.start();
		deepStrictEqual([h.last, h.calls.length], [none("expired"), 1]);
	} },
	{ name: "a second press while the token is on its way is ignored", run: async (m) => {
		const h = new Harness(m);
		const gate = Promise.withResolvers<Res>();
		h.answer = () => gate.promise;
		const first = h.slot.create();
		await h.slot.create();
		deepStrictEqual([h.calls.length, h.slot.state()], [1, none("loading")]);
		gate.resolve(h.minted("first"));
		await first;
		strictEqual(h.slot.state().status, "ready");
	} },
	{ name: "a failed request shows its reason and no QR code, and the next press can work", run: async (m) => {
		const cases: [() => Res | Promise<Res>, string][] = [
			[() => { throw new Error("offline"); }, "network"], [() => json(503, { error: "access_url_unknown" }), "access_url_unknown"], [() => json(503, "no object"), "http_503"],
			[() => json(503, { error: "access_url_unknown", windows: true }), "access_url_unknown_windows"],
			[() => json(500, { error: 7 }), "http_500"], [() => json(500, null), "http_500"], [() => json(201, { text: "x", expiresAt: T0 + 1000 }), "http_201"],
			[() => json(200, { error: "odd" }), "odd"], [() => ({ status: 200, json: async () => { throw new Error("bad"); } }), "http_200"],
		];
		for (const [answer, error] of cases) {
			const h = new Harness(m);
			h.answer = answer;
			await h.slot.create();
			deepStrictEqual(h.last, none("error", error), error);
			h.answer = () => h.minted("again");
			await h.slot.create();
			deepStrictEqual([h.last.status, h.last.error, h.last.made?.text], ["ready", "", "again"], error);
		}
		const bare = new Harness(m, false);
		await bare.slot.create();
		deepStrictEqual(bare.last, none("error", "qr_unavailable"));
	} },
	{ name: "bug 761: another address takes away the QR code of the old one and the answer still on its way; the same address keeps it", run: async (m) => {
		const h = new Harness(m);
		h.slot.setAddress("https://a.example.com");
		await h.slot.create();
		const paints = h.paints.length;
		h.slot.setAddress("https://a.example.com");
		deepStrictEqual([h.paints.length, h.slot.state().made?.text], [paints, "first"]);
		h.slot.setAddress("https://b.example.com");
		deepStrictEqual([h.paints.length, h.last, h.calls.length], [paints + 1, none("idle"), 1]);
		const gate = Promise.withResolvers<Res>();
		h.answer = () => gate.promise;
		const late = h.slot.create();
		h.slot.setAddress("https://c.example.com");
		const before = h.paints.length;
		gate.resolve(h.minted("for b"));
		await late;
		deepStrictEqual([h.slot.state(), h.paints.length], [none("idle"), before]);
		h.answer = () => h.minted("for c");
		await h.slot.create();
		strictEqual(h.slot.state().made?.text, "for c");
		// An address that can no longer be read is another address too, and an old reason goes with it.
		h.slot.setAddress(undefined);
		deepStrictEqual(h.slot.state(), none("idle"));
		h.answer = () => json(503, { error: "access_url_unknown" });
		await h.slot.create();
		h.slot.setAddress("https://a.example.com");
		deepStrictEqual(h.last, none("idle"));
	} },
	{ name: "bug 761: while no way to connect is chosen a press asks for nothing, and the choice makes the press work", run: async (m) => {
		const h = new Harness(m);
		await h.slot.create();
		h.slot.setAddress(null);
		await h.slot.create();
		deepStrictEqual([h.last, h.calls.length], [none("unset"), 1]);
		h.slot.setAddress("");
		deepStrictEqual(h.last, none("idle"));
		await h.slot.create();
		deepStrictEqual([h.last.status, h.calls.length], ["ready", 2]);
	} },
	{ name: "a QR code that was used is taken away with that word", run: async (m) => {
		const h = new Harness(m);
		await h.slot.create();
		h.slot.drop("used");
		deepStrictEqual(h.slot.state(), none("used"));
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/qr-slot.js", anchor: "export const QR_MARGIN", lines: 1 },
	{ file: "web/qr-slot.js", anchor: "export function secondsLeft(" },
	{ file: "web/qr-slot.js", anchor: "export function formatLeft(" },
	{ file: "web/qr-slot.js", anchor: "export function qrSvg(" },
	{ file: "web/qr-slot.js", anchor: "export function createQrSlot(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runMutant runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "web/qr-slot.js")) as Modules;
