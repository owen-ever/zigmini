import { deepStrictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as MotionModule from "../../web/motion.js";
import type { PartMove } from "../../web/motion.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Work 52664c6d, opening and closing: the one thing the stylesheets cannot do (web/motion.js). A part that closes keeps what
// it shows until its picture is gone. The guards take the module as a parameter so the mutation run can execute them against
// a mutated copy. A move ends when the guard says so: no guard waits for a time.

export type Modules = typeof MotionModule;

/**
 * A move of a part that the guard ends by hand: it arrives where it goes, or it is cut short because the part opens again.
 * Without a property it is a picture of the part's own, which glides nothing.
 */
function move(property: string | null) {
	const done = Promise.withResolvers<void>();
	const told: PartMove = property === null ? { finished: done.promise } : { transitionProperty: property, finished: done.promise };
	return { told, arrive: () => done.resolve(), cut: () => done.reject(new Error("the part opened again")) };
}

/** A part with these moves under way, and a log of when its `after` ran. */
function part(m: Modules, moves: readonly PartMove[] | null) {
	const ran: string[] = [];
	const asked = { times: 0 };
	const el = moves === null ? {} : { getAnimations: () => { asked.times += 1; return moves; } };
	m.whenGone(el, () => { ran.push("after"); });
	return { ran, asked };
}

/** Lets every promise that is ready by now run, also one that only became ready through another. */
async function settle() {
	for (let turn = 0; turn < 10; turn++) await Promise.resolve();
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "G01 a part that does not glide is gone already: what comes after it runs before the call returns", run(m) {
		deepStrictEqual(part(m, []).ran, ["after"]);
		// A page without the browser's moves at all (an old browser, a test's own page).
		deepStrictEqual(part(m, null).ran, ["after"]);
		const still = part(m, []);
		deepStrictEqual([still.ran, still.asked.times], [["after"], 1]);
	} },
	{ name: "G02 while its picture leaves, a closed part keeps what it shows: what comes after waits for the last of its moves, and runs once", async run(m) {
		const fade = move("opacity"), slide = move("transform");
		const p = part(m, [fade.told, slide.told]);
		await settle();
		deepStrictEqual(p.ran, []);
		fade.arrive();
		await settle();
		deepStrictEqual(p.ran, []);
		slide.arrive();
		await settle();
		deepStrictEqual(p.ran, ["after"]);
		await settle();
		deepStrictEqual(p.ran, ["after"]);
	} },
	{ name: "G03 a part that is opened again on the way ends its way out early, and what comes after runs then and breaks nothing", async run(m) {
		const slide = move("transform");
		const p = part(m, [slide.told]);
		slide.cut();
		await settle();
		deepStrictEqual(p.ran, ["after"]);
		// One move is cut and one arrives: neither holds what comes after, and it still runs once.
		const first = move("opacity"), second = move("display");
		const both = part(m, [first.told, second.told]);
		first.cut();
		await settle();
		deepStrictEqual(both.ran, []);
		second.arrive();
		await settle();
		deepStrictEqual(both.ran, ["after"]);
	} },
	{ name: "G04 only a move that glides the part counts: a picture of its own that turns for ever never holds what comes after", async run(m) {
		const spin = move(null);
		deepStrictEqual(part(m, [spin.told]).ran, ["after"]);
		const slide = move("transform");
		const p = part(m, [spin.told, slide.told]);
		await settle();
		deepStrictEqual(p.ran, []);
		slide.arrive();
		await settle();
		deepStrictEqual(p.ran, ["after"]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/motion.js", anchor: "export function whenGone(" },
];

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "web/motion.js")) as Modules;
