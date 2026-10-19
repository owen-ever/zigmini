import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type * as WorkId from "../../web/workid.js";
import type { Guard } from "../fixtures/mutation.ts";
import { join } from "node:path";

// Mutation guard tests for improvement 76 (right-click on a work card copies its full work id).
// They take the module as a parameter so the mutation run can execute them against a mutated copy of web/workid.js.

export type Modules = typeof WorkId;

export const WORK_ID = "3737b255-a03f-45da-89c0-2c289697377a";

/** An element whose nearest `g.ws-node` ancestor carries [key] as its data-key; null [key] means no card around it. */
export const inside = (key: string | null) => ({
	closest: (selector: string) => selector === "g.ws-node" && key !== null ? { getAttribute: (name: string) => name === "data-key" ? key : null } : null,
});

export function menuEvent(target: unknown) {
	const event = { target, prevented: 0, preventDefault() { event.prevented++; } };
	return event;
}

export function recordingIo(clipboard: "ok" | "reject" | "missing", exec: boolean | "throw") {
	const calls: string[] = [];
	return {
		calls,
		io: {
			clipboard: clipboard === "missing" ? undefined : {
				writeText: async (text: string) => {
					calls.push(`clipboard:${text}`);
					if (clipboard === "reject") throw new Error("denied");
				},
			},
			execCopy: (text: string) => {
				calls.push(`exec:${text}`);
				if (exec === "throw") throw new Error("no copy");
				return exec;
			},
		},
	};
}

export function fakeDocument(exec: boolean | "throw") {
	const events: string[] = [];
	const area = {
		value: "", style: { cssText: "" }, attributes: new Map<string, string>(),
		setAttribute(name: string, value: string) { area.attributes.set(name, value); },
		select() { events.push(`select:${area.value}`); },
		remove() { events.push("remove"); },
	};
	const doc = {
		activeElement: { focus: (options?: FocusOptions) => void events.push(`refocus:${options?.preventScroll}`) },
		body: { append: (node: unknown) => void events.push(node === area ? "append" : "append-other") },
		createElement: (tag: string) => { events.push(`create:${tag}`); return area; },
		execCommand: (command: string) => {
			events.push(`exec:${command}`);
			if (exec === "throw") throw new Error("blocked");
			return exec;
		},
	};
	return { doc, area, events };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-work-card-yields-its-full-id", run: (m) => {
		strictEqual(m.workIdOf(inside(`work:${WORK_ID}`)), WORK_ID);
		strictEqual(m.workIdOf(inside("work:w1")), "w1");
	} },
	{ name: "other-elements-yield-no-id", run: (m) => {
		strictEqual(m.workIdOf(inside(null)), null);
		strictEqual(m.workIdOf(inside("session:main")), null);
		strictEqual(m.workIdOf(inside("work:")), null);
		strictEqual(m.workIdOf(inside("")), null);
		strictEqual(m.workIdOf({}), null);
		strictEqual(m.workIdOf(null), null);
	} },
	{ name: "the-clipboard-api-is-used-first", run: async (m) => {
		const { calls, io } = recordingIo("ok", true);
		strictEqual(await m.copyWorkId(WORK_ID, io), true);
		deepStrictEqual(calls, [`clipboard:${WORK_ID}`]);
	} },
	{ name: "the-legacy-copy-takes-over-and-reports-honestly", run: async (m) => {
		for (const [clipboard, exec, expected] of [
			["missing", true, true], ["reject", true, true], ["missing", false, false], ["reject", "throw", false],
		] as const) {
			const { calls, io } = recordingIo(clipboard, exec);
			strictEqual(await m.copyWorkId(WORK_ID, io), expected, `${clipboard}/${exec}`);
			strictEqual(calls.at(-1), `exec:${WORK_ID}`, `${clipboard}/${exec}`);
		}
	} },
	{ name: "only-a-work-card-blocks-the-menu-and-copies", run: async (m) => {
		const card = recordingIo("ok", true);
		const onCard = menuEvent(inside(`work:${WORK_ID}`));
		deepStrictEqual(await m.onWorkCardMenu(onCard, card.io), { id: WORK_ID, ok: true });
		strictEqual(onCard.prevented, 1);
		deepStrictEqual(card.calls, [`clipboard:${WORK_ID}`]);
		const failing = recordingIo("missing", false);
		deepStrictEqual(await m.onWorkCardMenu(menuEvent(inside(`work:${WORK_ID}`)), failing.io), { id: WORK_ID, ok: false });
		for (const key of [null, "session:main"]) {
			const other = recordingIo("ok", true);
			const elsewhere = menuEvent(inside(key));
			strictEqual(await m.onWorkCardMenu(elsewhere, other.io), null, String(key));
			strictEqual(elsewhere.prevented, 0, String(key));
			deepStrictEqual(other.calls, [], String(key));
		}
	} },
	{ name: "the-notice-confirms-or-shows-the-id-on-failure", run: (m) => {
		strictEqual(m.copyNotice({ id: WORK_ID, ok: true }), m.ID_COPIED);
		const failed = m.copyNotice({ id: WORK_ID, ok: false });
		ok(failed.startsWith(m.ID_COPY_FAILED), failed);
		ok(failed.endsWith(WORK_ID), failed);
		ok(m.ID_COPIED !== m.ID_COPY_FAILED);
	} },
	{ name: "the-hidden-textarea-copy-selects-the-id-and-cleans-up", run: (m) => {
		for (const exec of [true, false] as const) {
			const { doc, area, events } = fakeDocument(exec);
			strictEqual(m.legacyCopy(doc, WORK_ID), exec);
			strictEqual(area.value, WORK_ID);
			deepStrictEqual([...area.attributes], [["readonly", ""], ["aria-hidden", "true"]]);
			deepStrictEqual(events, ["create:textarea", "append", `select:${WORK_ID}`, "exec:copy", "remove", "refocus:true"]);
		}
		const { doc, events } = fakeDocument("throw");
		strictEqual(m.legacyCopy(doc, WORK_ID), false);
		deepStrictEqual(events.slice(-2), ["remove", "refocus:true"]);
	} },
];

export const MUTATION_REGIONS = [
	{ file: "web/workid.js", anchor: "export function workIdOf" },
	{ file: "web/workid.js", anchor: "export function legacyCopy" },
	{ file: "web/workid.js", anchor: "export async function copyWorkId" },
	{ file: "web/workid.js", anchor: "export async function onWorkCardMenu" },
	{ file: "web/workid.js", anchor: "export function copyNotice" },
] as const;

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, "workid.js")) as Modules;
