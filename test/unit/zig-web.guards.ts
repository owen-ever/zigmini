import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as ZigModule from "../../web/zig.js";
import type { Pose, ZigState } from "../../web/zig.js";
import { LogoPage, withDrawing } from "../fixtures/logo-page.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Work 129dc19a: the figure of Zig and its motion (web/zig.js), which the work status drawing and the logo share. The poses are the
// table the app is held to as well (ZigPoseGuardTest).

export type Modules = typeof ZigModule;

const TABLE = JSON.parse(readFileSync(join(import.meta.dir, "../../android/core/src/test/resources/zig-poses.json"), "utf8")) as {
	fields: (keyof Pose)[]; still: { state: ZigState; pose: number[] }[]; moving: { state: ZigState; q: number; pose: number[] }[];
};
const STATES: readonly ZigState[] = ["wait", "rest", "listen", "work", "hand", "call", "talk", "done", "hurt", "lost"];
const near = (a: number, b: number, what: string) => { ok(Math.abs(a - b) < 1e-4, `${what}: ${a} ${b}`); };
type Node = ReturnType<LogoPage["element"]>;
const figure = (m: Modules, page: LogoPage, state: ZigState, options: ConstructorParameters<Modules["Zig"]>[2] = {}) => {
	const seat = page.element("g");
	return { seat, zig: new m.Zig(seat as unknown as Element, state, options) };
};
const picture = (seat: Node) => JSON.stringify(seat.all().map((node) => [...node.attrs]));
/** Runs with a pointer that moves over the page, as followPointer hears it. */
const pointed = (m: Modules, run: (point: (x: number, y: number) => void, leave: () => void) => void) => {
	const page = new LogoPage(), had = Object.getOwnPropertyDescriptor(globalThis, "addEventListener");
	let moved: (ev: { clientX: number; clientY: number }) => void = () => {}, left: () => void = () => {};
	return withDrawing(page, () => {
		Object.assign(globalThis.document, { addEventListener: (type: string, heard: () => void) => { strictEqual(type, "pointerleave"); left = heard; } });
		Object.defineProperty(globalThis, "addEventListener", { configurable: true, writable: true, value: (type: string, heard: typeof moved, options: unknown) => { deepStrictEqual([type, options], ["pointermove", { passive: true }]); moved = heard; } });
		try {
			m.followPointer();
			run((clientX, clientY) => { moved({ clientX, clientY }); }, () => { left(); });
		} finally {
			left();
			if (had) Object.defineProperty(globalThis, "addEventListener", had);
			else delete (globalThis as { addEventListener?: unknown }).addEventListener;
		}
	});
};

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "Z01 every pose is the one the app has, still and on the way", run(m) {
		const check = (state: ZigState, q: number, calm: boolean, want: readonly number[]) => {
			const pose = m.poseOf(state, q, { calm });
			TABLE.fields.forEach((field, i) => { near(pose[field], want[i]!, `${state} ${q} ${field}`); });
		};
		for (const { state, pose } of TABLE.still) check(state, 0, true, pose);
		for (const { state, q, pose } of TABLE.moving) check(state, q, false, pose);
		ok(TABLE.still.length >= 8 && TABLE.moving.length >= 20);
	} },
	{ name: "Z02 a drawing that takes 10 pictures a second ends in the same pose as one that takes 30: no step throws the spring out", run: (m) => {
		const page = new LogoPage();
		return withDrawing(page, () => {
			for (const state of STATES) for (const dt of [1 / 30, 0.05, 0.09, 0.1, 0.4]) {
				const { zig } = figure(m, page, "call"), to = m.poseOf(state, 0, { calm: true });
				zig.set(state);
				for (let q = 0; q < 6; q += dt) zig.move(dt);
				for (const field of ["top", "wt", "wb", "bot", "eye"] as const) ok(Math.abs(zig.v[field] - to[field]) < 0.03, `${state} ${dt} ${field} ${zig.v[field]} ${to[field]}`);
			}
		});
	} },
	{ name: "Z09 a picture is two steps of the figure, at the pace of the liquid logo and of the brand's, so the motion is the approved one", run: (m) => {
		const page = new LogoPage();
		return withDrawing(page, () => {
			for (const fps of [24, 30]) for (const state of STATES) {
				const whole = figure(m, page, "wait").zig, halves = figure(m, page, "wait").zig;
				whole.set(state);
				halves.set(state);
				for (let i = 0; i < 2 * fps; i++) {
					whole.move(1 / fps);
					halves.move(1 / fps / 2);
					halves.move(1 / fps / 2);
					for (const field of TABLE.fields) near(whole.v[field], halves.v[field], `${state} ${fps} ${i} ${field}`);
				}
			}
		});
	} },
	{ name: "Z03 what stands still belongs to a figure: a still one beside a moving one changes nothing of it", run: (m) => {
		const page = new LogoPage();
		return withDrawing(page, () => {
			const alone = figure(m, page, "work"), moving = figure(m, page, "work"), still = figure(m, page, "work", { calm: true });
			for (let i = 0; i < 40; i++) {
				alone.zig.draw(1 / 30);
				still.zig.draw(1 / 30);
				moving.zig.draw(1 / 30);
				strictEqual(picture(moving.seat), picture(alone.seat));
			}
			const before = picture(still.seat);
			still.zig.draw(1);
			strictEqual(picture(still.seat), before);
			ok(picture(moving.seat) !== before);
		});
	} },
	{ name: "Z04 only what changed is written: a figure that has come to rest writes nothing", run: (m) => {
		const page = new LogoPage();
		return withDrawing(page, () => {
			const { zig } = figure(m, page, "work", { minis: [{ x: 1, hw: 0.2, top: 0, color: "#4FD18B", grow: true }] });
			zig.set("wait");
			for (let i = 0; i < 100; i++) zig.draw(1 / 30);
			const before = page.writes;
			zig.settle();
			const settled = page.writes;
			zig.settle();
			deepStrictEqual([page.writes - settled, settled >= before], [0, true]);
			zig.move(1);
			strictEqual(page.writes, settled, "move() paints nothing");
		});
	} },
	{ name: "Z05 while it listens, speaks or asks Zig looks at the pointer, near or far, unless it was told not to; in every other state and without a pointer the pose says where", run: (m) => pointed(m, (point, leave) => {
		const page = new LogoPage(), seat = page.element("g") as unknown as Element;
		strictEqual(m.gazeAt(seat, "listen"), null);
		// The figure's box is 138 x 50 at the corner of the page: its middle is at 69, 25.
		point(69 + 480, 25);
		deepStrictEqual(m.gazeAt(seat, "listen")!.map((value) => Math.round(value * 1000) / 1000), [0.085, 0]);
		point(69, 25 - 120);
		deepStrictEqual(m.gazeAt(seat, "call")!.map((value) => Math.round(value * 10_000) / 10_000), [0, -0.0325]);
		deepStrictEqual(STATES.filter((state) => m.gazeAt(seat, state) !== null), ["listen", "call", "talk"]);
		const looks = (follows: boolean) => {
			const { zig } = figure(m, page, "listen", { follows });
			for (let i = 0; i < 60; i++) zig.draw(1 / 30);
			return Math.round(zig.gaze[1] * 100) / 100;
		};
		deepStrictEqual([looks(true), looks(false)], [-0.03, 0]);
		leave();
		strictEqual(m.gazeAt(seat, "listen"), null);
	}) },
	{ name: "Z06 a talk that has to read at the size of the logo moves the mouth and the bolt more, and its still picture is one moment of that", run(m) {
		const most = (loud: boolean, field: keyof Pose) => Math.max(...Array.from({ length: 90 }, (_, i) => Math.abs(m.poseOf("talk", i / 30, { loud })[field])));
		ok(most(true, "md") > 1.5 * most(false, "md") && most(true, "by") > most(false, "by") + 0.1 && most(true, "br") > 1.8 * most(false, "br"));
		const still = m.poseOf("talk", 1, { loud: true, calm: true });
		near(still.mw, 0.21, "the wide mouth");
		near(still.bk, 0.46, "the big bolt");
		deepStrictEqual(m.poseOf("talk", 7, { loud: true, calm: true }), still);
		for (const state of STATES.filter((name) => name !== "talk")) deepStrictEqual(m.poseOf(state, 1, { loud: true }), m.poseOf(state, 1));
		// A drawing that asks for nothing gets the moving pose of a figure that stands alone.
		for (const state of STATES) deepStrictEqual(m.poseOf(state, 0.3), m.poseOf(state, 0.3, { calm: false, tight: false, loud: false }), state);
	} },
	{ name: "Z07 the minis wake up one after the other when their bolt has come, and sleep again in the next state", run: (m) => {
		const page = new LogoPage();
		return withDrawing(page, () => {
			const minis = [1, 2].map((x, i) => ({ x, hw: 0.18, top: -0.5, color: m.MINI[i]!, ink: "#1E1838" })), { zig } = figure(m, page, "wait", { minis });
			const awake = () => zig.crew.map((mini) => mini.awake > 0.01);
			zig.set("hand");
			const seen = new Set<string>();
			for (let i = 0; i < 60; i++) { zig.draw(1 / 60); seen.add(String(awake())); }
			deepStrictEqual([...seen], ["false,false", "true,false", "true,true"]);
			ok(m.throwAt(1) > m.throwAt(0));
			zig.set("rest");
			for (let i = 0; i < 60; i++) zig.draw(1 / 30);
			deepStrictEqual(awake(), [false, false]);
		});
	} },
	{ name: "Z08 a blink closes the eyes for a moment and opens them again; closed eyes do not blink", run(m) {
		deepStrictEqual([m.lids(1, m.BLINK_S), m.lids(1, 1), m.lids(0, m.BLINK_S / 2)], [1, 1, 0]);
		ok(m.lids(1, m.BLINK_S / 2) < 0.1 && m.lids(1, m.BLINK_S * 0.9) > 0.7 && m.lids(1, 0.01) > 0.7);
		for (const [random, want] of [[0.1, 0.32], [0.18, 2.8 + 0.18 * 3.6], [0.99, 2.8 + 0.99 * 3.6]] as const) {
			const had = Math.random;
			Math.random = () => random;
			try { near(m.nextBlink(), want, "blink"); } finally { Math.random = had; }
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/zig.js", anchor: "const STATE = {" },
	{ file: "web/zig.js", anchor: "export function poseOf(" },
	{ file: "web/zig.js", anchor: "export function approach(" },
	{ file: "web/zig.js", anchor: "export function put(" },
	{ file: "web/zig.js", anchor: "export function followPointer(" },
	{ file: "web/zig.js", anchor: "export function gazeAt(" },
	{ file: "web/zig.js", anchor: "export const lids = ", lines: 1 },
	{ file: "web/zig.js", anchor: "export const nextBlink = ", lines: 1 },
];

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "web/zig.js")) as Modules;
