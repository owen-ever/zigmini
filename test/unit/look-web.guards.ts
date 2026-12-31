import { deepStrictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as LookModule from "../../web/look.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Works 52664c6d and 129dc19a: the colours and the effects of one browser, and whether its chats show their steps (web/look.js).
// They take the module as a parameter so the mutation run can execute them against a mutated copy.

export type Modules = typeof LookModule;

class Storage {
	readonly items = new Map<string, string>();
	getItem(key: string) { return this.items.get(key) ?? null; }
	setItem(key: string, value: string) { this.items.set(key, value); }
}

/** The page's root element: the marks on it. */
class Root {
	readonly marks = new Map<string, string>();
	setAttribute(name: string, value: string) { this.marks.set(name, value); }
	removeAttribute(name: string) { this.marks.delete(name); }
	toggleAttribute(name: string, on?: boolean) {
		if (on) this.marks.set(name, "");
		else this.marks.delete(name);
		return on === true;
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "L01 a browser that chose nothing, or holds a word this version does not know, follows the device and has the standard effects", run(m) {
		const storage = new Storage();
		deepStrictEqual(m.readLook(storage), { theme: "system", spec: "basic" });
		storage.setItem(m.THEME_KEY, "sepia");
		storage.setItem(m.SPEC_KEY, "yes");
		deepStrictEqual(m.readLook(storage), { theme: "system", spec: "basic" });
	} },
	{ name: "L02 every choice comes back as it was written, and neither choice changes the other", run(m) {
		const storage = new Storage();
		for (const theme of ["light", "dark", "system"] as const) for (const spec of ["low", "basic", "high"] as const) {
			m.writeTheme(storage, theme);
			m.writeSpec(storage, spec);
			deepStrictEqual(m.readLook(storage), { theme, spec });
		}
		deepStrictEqual([[...m.THEMES], Object.keys(m.SPECS)], [["light", "dark", "system"], ["low", "basic", "high"]]);
	} },
	{ name: "L03 the page carries the chosen colours and the mark of its effects, and carries neither once it follows the device with the standard effects", run(m) {
		const root = new Root();
		const seen = ([["dark", "low"], ["light", "low"], ["light", "high"], ["light", "basic"], ["system", "low"], ["system", "basic"]] as const).map(([theme, spec]) => {
			m.applyLook(root, { theme, spec });
			return Object.fromEntries(root.marks);
		});
		deepStrictEqual(seen, [{ "data-theme": "dark", "data-lite": "" }, { "data-theme": "light", "data-lite": "" }, { "data-theme": "light", "data-high": "" }, { "data-theme": "light" }, { "data-lite": "" }, {}]);
	} },
	{ name: "L05 the choice of the switch that was there before holds: a browser with low-spec mode on stays in it, and an older page still reads what is written now", run(m) {
		const storage = new Storage(), read = (word: string) => { storage.setItem("zgw.lite", word); return m.readLook(storage).spec; };
		deepStrictEqual([read("1"), read("0")], ["low", "basic"]);
		const older = (["low", "basic", "high"] as const).map((spec) => { m.writeSpec(storage, spec); return storage.getItem("zgw.lite") === "1"; });
		deepStrictEqual(older, [true, false, false]);
	} },
	{ name: "L04 a chat hides its steps until the user turns them on, and each of the two chats has a choice of its own", run(m) {
		const storage = new Storage(), shown = () => [m.readSteps(storage, "main"), m.readSteps(storage, "work")];
		deepStrictEqual(shown(), [false, false]);
		m.writeSteps(storage, "main", true);
		deepStrictEqual(shown(), [true, false]);
		m.writeSteps(storage, "work", true);
		m.writeSteps(storage, "main", false);
		deepStrictEqual(shown(), [false, true]);
		// A word that this version does not know shows nothing.
		storage.setItem(m.STEPS_KEYS.work, "some");
		deepStrictEqual([shown(), m.readLook(storage)], [[false, false], { theme: "system", spec: "basic" }]);
	} },
	{ name: "L06 what 4.0.0-beta kept for the steps is off now, on or off as it was, and a page of it that is still open reads what is written now", run(m) {
		for (const chat of ["main", "work"] as const) {
			const storage = new Storage(), key = `zgw.steps.${chat}`;
			const now = ["1", "0"].map((word) => { storage.setItem(key, word); return m.readSteps(storage, chat); });
			// That version shows the steps unless it reads "0".
			const older = [true, false].map((shown) => { m.writeSteps(storage, chat, shown); return storage.getItem(key) !== "0"; });
			deepStrictEqual([now, older], [[false, false], [true, false]]);
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/look.js", anchor: "export const THEMES", lines: 1 },
	{ file: "web/look.js", anchor: "export const SPECS", lines: 1 },
	{ file: "web/look.js", anchor: "export const STEPS_KEYS", lines: 1 },
	{ file: "web/look.js", anchor: "export function readSteps(" },
	{ file: "web/look.js", anchor: "export function writeSteps(" },
	{ file: "web/look.js", anchor: "export function readLook(" },
	{ file: "web/look.js", anchor: "export function writeTheme(" },
	{ file: "web/look.js", anchor: "export function writeSpec(" },
	{ file: "web/look.js", anchor: "export function applyLook(" },
];

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "web/look.js")) as Modules;
