import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HEAVY_SLOTS_PATH } from "../../src/heavy-switch.ts";
import type { Dictionary, UiLanguage } from "../../web/i18n.js";
import type * as WebI18n from "../../web/i18n.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Mutation guard tests for the web/app.js side of the 헤비슬롯 settings (improvement 514, todo 14): the auto-sizing switch
// that setupSwitch binds to GET/PUT /api/settings/heavy-slots and to the heavy-slots.updated event. app.js draws the page
// at import, so the guards take its source text and run the named functions over an injected context, as
// settings-i18n-web.guards.ts does; the mutation run hands them the mutant's copy.

export interface Modules {
	/** The text of web/app.js. */
	readonly app: string;
	readonly i18n: typeof WebI18n;
	/** The dictionary of web/i18n/main.js. */
	readonly strings: Dictionary;
}

const NAME_KEY = "settings.heavySlots.title";

/** The switch button as app.js uses it; `shown` is what the user sees: aria-checked, the "on" look and whether it takes a click. */
class FakeSwitch {
	readonly attrs = new Map<string, string>();
	readonly classes = new Set<string>();
	readonly classList = {
		toggle: (name: string, force?: boolean): boolean => {
			const on = force ?? !this.classes.has(name);
			if (on) this.classes.add(name);
			else this.classes.delete(name);
			return on;
		},
	};
	disabled = false;
	onclick: (() => Promise<void>) | null = null;
	setAttribute(name: string, value: string): void { this.attrs.set(name, value); }
	shown(): [string | undefined, boolean, boolean] { return [this.attrs.get("aria-checked"), this.classes.has("on"), this.disabled]; }
}

const ON: ReturnType<FakeSwitch["shown"]> = ["true", true, false];
const OFF: ReturnType<FakeSwitch["shown"]> = ["false", false, false];
const MALFORMED = Symbol("malformed json");

interface Call {
	readonly url: string;
	readonly init: RequestInit | undefined;
	answer(status: number, body: unknown): void;
	fail(message: string): void;
}

/** A fetch whose requests stay on the wire until the guard answers them, so the guard decides the order of arrival. */
function wire() {
	const calls: Call[] = [];
	const fetch = (url: string, init?: RequestInit) => new Promise((resolve, reject) => {
		calls.push({
			url, init,
			answer: (status, body) => resolve({
				ok: status >= 200 && status < 300, status,
				json: async () => { if (body === MALFORMED) throw new SyntaxError("Unexpected token <"); return body; },
			}),
			fail: (message) => reject(new TypeError(message)),
		});
	});
	return { calls, fetch };
}

interface Switch { read(): Promise<void>; apply(body: unknown): void; render(): void }
type SetupSwitch = (options: { path: string; button: FakeSwitch; nameKey: string; enabled?: boolean }) => Switch;

function rig(m: Modules) {
	m.i18n.registerStrings(m.strings);
	m.i18n.setLanguage("en", null);
	const { calls, fetch } = wire();
	const lines: [string, boolean][] = [];
	const { setupSwitch } = appFunctions<{ setupSwitch: SetupSwitch }>(m.app, ["setupSwitch", "renderSwitch"],
		{ fetch, t: m.i18n.t, systemLine: (text: string, error = false) => lines.push([text, error]) });
	const button = new FakeSwitch();
	const sw = setupSwitch({ path: HEAVY_SLOTS_PATH, button, nameKey: NAME_KEY, enabled: false });
	const call = (index: number): Call => {
		const found = calls[index];
		if (!found) throw new Error(`no request ${index}: ${calls.length} sent`);
		return found;
	};
	const click = (): Promise<void> => {
		if (!button.onclick) throw new Error("the switch has no click handler");
		return button.onclick();
	};
	return { calls, call, lines, button, sw, click, setupSwitch };
}

/** The failure line of the dictionary for this switch, so the guard pins the composition and not the wording. */
function failureLine(m: Modules, lang: UiLanguage, error: string): string {
	const text = m.strings[lang]["settings.switchFailed"];
	const name = m.strings[lang][NAME_KEY];
	if (!text || !name) throw new Error(`missing dictionary text: ${lang}`);
	return text.replace("{name}", name).replace("{error}", error);
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the 헤비슬롯 switch starts off while a switch without a start value starts on, and nothing is sent before the first read", run: (m) => {
		const { button, calls, setupSwitch } = rig(m);
		deepStrictEqual(button.shown(), OFF);
		const other = new FakeSwitch();
		setupSwitch({ path: "/api/settings/main-goal", button: other, nameKey: "settings.mainGoal.title" });
		deepStrictEqual(other.shown(), ON);
		strictEqual(calls.length, 0);
	} },
	{ name: "the first read sets the switch from GET /api/settings/heavy-slots, and an answer that is no state changes nothing", run: async (m) => {
		const { button, sw, call, calls } = rig(m);
		const first = sw.read();
		deepStrictEqual([call(0).url, call(0).init?.method, call(0).init?.cache, call(0).init?.body], ["/api/settings/heavy-slots", undefined, "no-store", undefined]);
		// Nothing is shown before the gateway answers.
		deepStrictEqual(button.shown(), OFF);
		call(0).answer(200, { enabled: true });
		await first;
		deepStrictEqual(button.shown(), ON);
		// A refusal that carries a state, a body without a boolean, unreadable JSON and a dead connection all leave the switch alone.
		const answers: ((request: Call) => void)[] = [
			(request) => request.answer(500, { enabled: false }),
			(request) => request.answer(200, { enabled: "false" }),
			(request) => request.answer(200, {}),
			(request) => request.answer(200, null),
			(request) => request.answer(200, MALFORMED),
			(request) => request.fail("network down"),
		];
		for (const answer of answers) {
			const read = sw.read();
			answer(call(calls.length - 1));
			await read;
			deepStrictEqual(button.shown(), ON);
		}
		const off = sw.read();
		call(calls.length - 1).answer(200, { enabled: false });
		await off;
		deepStrictEqual([button.shown(), calls.length, calls.every((request) => request.url === HEAVY_SLOTS_PATH)], [OFF, 8, true]);
	} },
	{ name: "a click sends PUT with the opposite state and the switch shows what the gateway answers, never its own guess", run: async (m) => {
		const { button, call, lines, click } = rig(m);
		const on = click();
		deepStrictEqual([call(0).url, call(0).init?.method, new Headers(call(0).init?.headers).get("content-type"), JSON.parse(String(call(0).init?.body))],
			["/api/settings/heavy-slots", "PUT", "application/json", { enabled: true }]);
		deepStrictEqual(button.shown(), OFF);
		call(0).answer(200, { enabled: true });
		await on;
		deepStrictEqual(button.shown(), ON);
		const off = click();
		deepStrictEqual(JSON.parse(String(call(1).init?.body)), { enabled: false });
		call(1).answer(200, { enabled: false });
		await off;
		deepStrictEqual(button.shown(), OFF);
		// The gateway kept the old state: the switch shows that, not what the click asked for.
		const kept = click();
		call(2).answer(200, { enabled: false });
		await kept;
		deepStrictEqual([button.shown(), lines], [OFF, []]);
	} },
	{ name: "a failed PUT leaves the switch as it was and says why in the UI language", run: async (m) => {
		const { button, call, calls, lines, click } = rig(m);
		const failures: [(request: Call) => void, string][] = [
			[(request) => request.answer(403, { error: "forbidden" }), "forbidden"],
			// A refusal never changes the switch, even when its body names a state.
			[(request) => request.answer(500, { enabled: true, error: "boom" }), "boom"],
			[(request) => request.answer(502, MALFORMED), "502"],
			[(request) => request.answer(400, {}), "400"],
			[(request) => request.fail("network down"), "network down"],
		];
		for (const [answer] of failures) {
			const pressed = click();
			answer(call(calls.length - 1));
			await pressed;
			deepStrictEqual(button.shown(), OFF);
		}
		deepStrictEqual(lines, failures.map(([, error]) => [failureLine(m, "en", error), true]));
		// A 200 whose body carries no state changes nothing and reports nothing: the setting's event brings the state.
		for (const body of [MALFORMED, {}, { enabled: 1 }]) {
			const pressed = click();
			call(calls.length - 1).answer(200, body);
			await pressed;
		}
		deepStrictEqual([button.shown(), lines.length], [OFF, failures.length]);
		m.i18n.setLanguage("ko", null);
		try {
			const pressed = click();
			call(calls.length - 1).answer(403, { error: "forbidden" });
			await pressed;
			deepStrictEqual([lines.at(-1), failureLine(m, "ko", "forbidden") === failureLine(m, "en", "forbidden")], [[failureLine(m, "ko", "forbidden"), true], false]);
		} finally {
			m.i18n.setLanguage("en", null);
		}
	} },
	{ name: "a second click while a PUT is on the wire sends nothing, and the switch takes a click again after an answer or a failure", run: async (m) => {
		const { button, call, calls, click } = rig(m);
		const first = click();
		const ignored = click();
		strictEqual(calls.length, 1);
		call(0).answer(200, { enabled: true });
		await Promise.all([first, ignored]);
		const second = click();
		strictEqual(calls.length, 2);
		call(1).fail("network down");
		await second;
		const third = click();
		deepStrictEqual([calls.length, JSON.parse(String(call(2).init?.body))], [3, { enabled: false }]);
		call(2).answer(200, { enabled: false });
		await third;
		deepStrictEqual(button.shown(), OFF);
	} },
	{ name: "a change from another window arrives as heavy-slots.updated and is shown; an event without a state changes nothing", run: (m) => {
		const { button, sw, calls } = rig(m);
		const { onServerEvent } = appFunctions<{ onServerEvent: (event: unknown) => void }>(m.app, ["onServerEvent"], {
			heavySlots: sw, devLog: () => {}, applyWaits: [], reconcileAgents: () => false, agentState: { list: [] }, state: { current: "main" },
		});
		const event = (data: unknown) => onServerEvent({ type: "heavy-slots.updated", conv: "*", data });
		event({ enabled: true });
		deepStrictEqual(button.shown(), ON);
		for (const data of [{ enabled: "false" }, {}, null, undefined]) event(data);
		deepStrictEqual(button.shown(), ON);
		event({ enabled: false });
		deepStrictEqual(button.shown(), OFF);
		// The event is the gateway's word; the page asks nothing back.
		strictEqual(calls.length, 0);
	} },
	{ name: "an answer that was on the wire while a newer state arrived is dropped, for a read and for a click", run: async (m) => {
		const { button, sw, call, click } = rig(m);
		// The gateway answered the read with "off" just before another window turned the switch on; the event comes first.
		const slow = sw.read();
		sw.apply({ enabled: true });
		call(0).answer(200, { enabled: false });
		await slow;
		deepStrictEqual(button.shown(), ON);
		// Two reads after a reconnect: the older one's answer comes last and is dropped.
		const older = sw.read();
		const newer = sw.read();
		call(2).answer(200, { enabled: false });
		await newer;
		call(1).answer(200, { enabled: true });
		await older;
		deepStrictEqual(button.shown(), OFF);
		// A click's answer comes after the events of that change and of another window's later change.
		const pressed = click();
		sw.apply({ enabled: true });
		sw.apply({ enabled: false });
		call(3).answer(200, { enabled: true });
		await pressed;
		deepStrictEqual(button.shown(), OFF);
		// An event without a state is no newer state: the answer on the wire still counts.
		const plain = sw.read();
		sw.apply({});
		call(4).answer(200, { enabled: true });
		await plain;
		deepStrictEqual(button.shown(), ON);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "function setupSwitch(" },
];

/** The app.js text and the i18n modules of a mutant tree (runMutant copies web/app.js, web/i18n.js and web/i18n/main.js). */
export const load = async (_src: string, root: string): Promise<Modules> => ({
	app: readFileSync(join(root, "web/app.js"), "utf8"),
	i18n: await import(join(root, "web/i18n.js")),
	strings: (await import(join(root, "web/i18n/main.js"))).default as Dictionary,
});
