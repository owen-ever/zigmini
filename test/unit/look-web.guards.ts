import { deepStrictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as LookModule from "../../web/look.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Work 52664c6d: the colours and the low-spec look of one browser, and whether its chats show their steps (web/look.js).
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
	{ name: "L01 a browser that chose nothing, or holds a word this version does not know, follows the device and keeps the liquid buttons", run(m) {
		const storage = new Storage();
		deepStrictEqual(m.readLook(storage), { theme: "system", lite: false });
		storage.setItem(m.THEME_KEY, "sepia");
		storage.setItem(m.LITE_KEY, "yes");
		deepStrictEqual(m.readLook(storage), { theme: "system", lite: false });
	} },
	{ name: "L02 every choice comes back as it was written, and neither choice changes the other", run(m) {
		const storage = new Storage();
		for (const theme of ["light", "dark", "system"] as const) for (const lite of [true, false]) {
			m.writeTheme(storage, theme);
			m.writeLite(storage, lite);
			deepStrictEqual(m.readLook(storage), { theme, lite });
		}
		deepStrictEqual([...m.THEMES], ["light", "dark", "system"]);
	} },
	{ name: "L03 the page carries the chosen colours and the low-spec mark, and carries neither once it follows the device with liquid buttons", run(m) {
		const root = new Root();
		const seen = ([["dark", true], ["light", true], ["light", false], ["system", true], ["system", false]] as const).map(([theme, lite]) => {
			m.applyLook(root, { theme, lite });
			return Object.fromEntries(root.marks);
		});
		deepStrictEqual(seen, [{ "data-theme": "dark", "data-lite": "" }, { "data-theme": "light", "data-lite": "" }, { "data-theme": "light" }, { "data-lite": "" }, {}]);
	} },
	{ name: "L04 a chat shows its steps until the user turns them off, and each of the two chats has a choice of its own", run(m) {
		const storage = new Storage(), shown = () => [m.readSteps(storage, "main"), m.readSteps(storage, "work")];
		deepStrictEqual(shown(), [true, true]);
		m.writeSteps(storage, "main", false);
		deepStrictEqual(shown(), [false, true]);
		m.writeSteps(storage, "work", false);
		m.writeSteps(storage, "main", true);
		deepStrictEqual(shown(), [true, false]);
		// A word that this version does not know hides nothing.
		storage.setItem(m.STEPS_KEYS.work, "some");
		deepStrictEqual([shown(), m.readLook(storage)], [[true, true], { theme: "system", lite: false }]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/look.js", anchor: "export const THEMES", lines: 1 },
	{ file: "web/look.js", anchor: "export const STEPS_KEYS", lines: 1 },
	{ file: "web/look.js", anchor: "export function readSteps(" },
	{ file: "web/look.js", anchor: "export function writeSteps(" },
	{ file: "web/look.js", anchor: "export function readLook(" },
	{ file: "web/look.js", anchor: "export function writeTheme(" },
	{ file: "web/look.js", anchor: "export function writeLite(" },
	{ file: "web/look.js", anchor: "export function applyLook(" },
];

export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "web/look.js")) as Modules;
