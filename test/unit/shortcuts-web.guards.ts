import { strictEqual } from "node:assert/strict";
import type * as Shortcuts from "../../web/shortcuts.js";
import type { Guard } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Mutation guard tests for improvement 42 (확인함 shortcut Ctrl+C that yields to copy when text is selected; Ctrl+I removed).
// They take the module as a parameter so the mutation run can execute them against a mutated copy of web/shortcuts.js.

export type Modules = typeof Shortcuts;

const key = (code: string, mods: Partial<Record<"metaKey" | "altKey" | "shiftKey" | "isComposing", boolean>> = {}) => ({
	code, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, isComposing: false, ...mods,
});
const page = (rangeCount: number, isCollapsed: boolean) => ({ rangeCount, isCollapsed });
const field = (selectionStart: number | null, selectionEnd: number | null) => ({ selectionStart, selectionEnd });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "ctrl-c-without-selection-opens-inbox", run: (m) => {
		strictEqual(m.panelShortcut(key("KeyC"), false), "inbox");
		strictEqual(m.panelShortcut(key("KeyC")), "inbox");
	} },
	{ name: "ctrl-c-with-selection-is-not-intercepted", run: (m) => {
		strictEqual(m.panelShortcut(key("KeyC"), true), null);
		strictEqual(m.panelShortcut(key("KeyE"), true), "events");
	} },
	{ name: "ctrl-i-does-nothing", run: (m) => {
		strictEqual(m.panelShortcut(key("KeyI"), false), null);
	} },
	{ name: "composition-and-modifiers-ignored", run: (m) => {
		for (const mod of ["metaKey", "altKey", "shiftKey", "isComposing"] as const) strictEqual(m.panelShortcut(key("KeyC", { [mod]: true })), null, mod);
		strictEqual(m.panelShortcut({ ...key("KeyC"), ctrlKey: false }), null);
	} },
	{ name: "page-selection-detected", run: (m) => {
		strictEqual(m.hasTextSelection(page(1, false), null), true);
		strictEqual(m.hasTextSelection(page(1, true), null), false);
		strictEqual(m.hasTextSelection(page(0, false), null), false);
		strictEqual(m.hasTextSelection(null, null), false);
	} },
	{ name: "input-selection-detected", run: (m) => {
		strictEqual(m.hasTextSelection(page(1, true), field(2, 5)), true);
		strictEqual(m.hasTextSelection(page(1, true), field(3, 3)), false);
		strictEqual(m.hasTextSelection(page(0, true), field(null, null)), false);
		strictEqual(m.hasTextSelection(page(1, false), field(3, 3)), true);
	} },
];

export const MUTATION_REGIONS = [
	{ file: "web/shortcuts.js", anchor: "export function panelShortcut" },
	{ file: "web/shortcuts.js", anchor: "export function hasTextSelection" },
] as const;

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "shortcuts.js")) as Modules;
