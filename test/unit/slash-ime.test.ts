import { afterAll, expect, test } from "bun:test";
import { join } from "node:path";
import { restoreDom } from "./attachment-compose.machine.ts";
import { GUARDS, load, type Modules } from "./slash-ime.guards.ts";

// Bug 298: the Enter (or Tab) that commits a Korean IME composition must not pick a slash command or send the message.
// The guard cases replay the browsers' event orders against the real slash-menu wiring of web/app.js (slash-ime.guards.ts);
// the cases below check the pure decisions of web/slash.js slashComposition.

afterAll(restoreDom);
const modules: Modules = await load("", join(import.meta.dir, "../.."));

for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));

const enter = { key: "Enter", shiftKey: false } as const;
const raised = () => {
	const guard = modules.slash.slashComposition();
	guard.composition(false);
	return guard;
};

test("after compositionend the guard consumes one unshifted Enter or Tab while the menu is open, and nothing else", () => {
	// Given: a composition just ended. When: the first keydown outside a composition arrives. Then: only Enter/Tab with an open menu is consumed.
	const first = (key: string, shiftKey = false, open = true) => raised().consumes({ key, shiftKey }, open);
	expect([first("Enter"), first("Tab"), first("Enter", true), first(" "), first("ArrowDown"), first("Escape"), first("Enter", false, false)])
		.toEqual([true, true, false, false, false, false, false]);
	const once = raised();
	expect([once.consumes(enter, true), once.consumes(enter, true)]).toEqual([true, false]);
	expect(modules.slash.slashComposition().consumes(enter, true)).toBe(false);
});

test("a keyup or keydown with the composing press's key and timeStamp belongs to that press; another stamp or key does not", () => {
	// Given: Chrome's committing Enter was seen inside the composition at t=50 and the composition ended.
	const pressed = () => { const guard = modules.slash.slashComposition(); guard.composingKey({ key: "Enter", timeStamp: 50 }); guard.composition(false); return guard; };
	const afterKeyup = (key: string, at: number, next: number) => { const guard = pressed(); guard.keyup(key, at); return guard.consumes({ key: "Enter", shiftKey: false, timeStamp: next }, true); };
	// Then: the same press's keyup keeps the guard for its second keydown; a real release or another key's keyup lowers it
	// for the next press.
	expect([afterKeyup("Enter", 50, 50), afterKeyup("Enter", 60, 70), afterKeyup("Escape", 50, 70)]).toEqual([true, false, false]);
	// The same press's keydown is consumed even without compositionend; a composing letter keydown forgets the press.
	const early = modules.slash.slashComposition();
	early.composingKey({ key: "Enter", timeStamp: 50 });
	const letter = modules.slash.slashComposition();
	letter.composingKey({ key: "Enter", timeStamp: 50 });
	letter.composingKey({ key: "ㄱ", timeStamp: 55 });
	expect([early.consumes({ key: "Enter", shiftKey: false, timeStamp: 50 }, true), letter.consumes({ key: "Enter", shiftKey: false, timeStamp: 50 }, true)])
		.toEqual([true, false]);
});

test("a non-letter keyup, a release and any keydown lower the guard; a letter keyup leaves it, and a new composition raises it again at its end", () => {
	const after = (act: (guard: ReturnType<typeof raised>) => void) => { const guard = raised(); act(guard); return guard.consumes(enter, true); };
	expect([
		after((g) => g.keyup("Enter")), after((g) => g.keyup(" ")), after((g) => g.keyup(undefined)),
		after((g) => g.release()), after((g) => g.consumes({ key: "a", shiftKey: false }, true)),
	]).toEqual([false, false, false, false, false]);
	expect([after((g) => g.keyup("ㄴ")), after((g) => g.keyup("a")), after((g) => { g.composition(true); g.composition(false); })]).toEqual([true, true, true]);
});
