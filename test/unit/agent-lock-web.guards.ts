import { deepStrictEqual, notStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type * as AgentLock from "../../web/agent-lock.js";
import type * as WebI18n from "../../web/i18n.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument } from "./agent-tool-web.guards.ts";

// Mutation guard tests for the web side of the registered-agent lock (improvement 592, web/agent-lock.js): which gateway
// answer is the lock, which conversation opens while it holds, and the two locked views. They take the modules as a
// parameter so the mutation run can execute them against a mutated copy; node:assert is used so a killed mutant does not
// fail the test. The app.js wiring is covered by test/unit/agent-lock-web.test.ts.

export interface Modules {
	readonly lock: typeof AgentLock;
	readonly i18n: typeof WebI18n;
}

const ROOT = join(import.meta.dir, "../..");

/** A lookup that answers with its key in brackets: what a view shows then names the dictionary key it asked for. */
const keyed = (key: string) => `[${key}]`;

function inLanguage<T>(m: Modules, lang: WebI18n.UiLanguage, body: () => T): T {
	const previous = m.i18n.getLanguage();
	m.i18n.setLanguage(lang);
	try {
		return body();
	} finally {
		m.i18n.setLanguage(previous);
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "only-http-423-with-the-agents-locked-code-is-the-locks-refusal", run: ({ lock: m }) => {
		strictEqual(m.lockedFailure({ status: 423, code: "agents_locked" }), true);
		// The shape app.js agentApi throws: an Error carrying the gateway's code and the HTTP status.
		strictEqual(m.lockedFailure(Object.assign(new Error("refused"), { code: "agents_locked", field: null, status: 423, network: false })), true);
		strictEqual(m.lockedFailure({ status: 423, code: "agent_busy" }), false);
		strictEqual(m.lockedFailure({ status: 423, code: null }), false);
		strictEqual(m.lockedFailure({ status: 404, code: "agents_locked" }), false);
		strictEqual(m.lockedFailure({ status: 200, code: "agents_locked" }), false);
		strictEqual(m.lockedFailure({ status: 0, code: null, network: true }), false);
		strictEqual(m.lockedFailure(new Error("down")), false);
		strictEqual(m.lockedFailure(null), false);
		strictEqual(m.lockedFailure(undefined), false);
	} },
	{ name: "the-locks-error-envelope-becomes-its-dictionary-line-and-any-other-error-stays-null", run: ({ lock: m }) => {
		strictEqual(m.lockedErrorLine({ message: "agents_locked" }, keyed), "[agents.locked.error]");
		strictEqual(m.lockedErrorLine({ message: "agent_open_failed" }, keyed), null);
		strictEqual(m.lockedErrorLine({ message: "turn_running", code: "turn_running" }, keyed), null);
		strictEqual(m.lockedErrorLine({ kind: "agent-definition" }, keyed), null);
		strictEqual(m.lockedErrorLine(null, keyed), null);
		strictEqual(m.lockedErrorLine(undefined, keyed), null);
	} },
	{ name: "while-locked-only-a-conversation-that-belongs-to-no-agent-opens", run: ({ lock: m }) => {
		strictEqual(m.selectableWhileLocked({ id: "c1", title: "Researcher", agentId: "abcdef01" }), false);
		strictEqual(m.selectableWhileLocked({ id: "main", title: "main", agentId: null }), true);
		strictEqual(m.selectableWhileLocked({ id: "main", title: "main" }), true);
		// Before the first snapshot the page holds no row for main.
		strictEqual(m.selectableWhileLocked(undefined), true);
		strictEqual(m.selectableWhileLocked(null), true);
	} },
	{ name: "the-sidebar-row-is-one-plain-line-with-the-empty-rows-look-and-never-a-control", run: ({ lock: m }) => {
		const row = m.lockedRow(new FakeDocument(), keyed);
		strictEqual(row.tagName, "li");
		deepStrictEqual(row.className.split(" ").sort(), ["agent-empty", "agent-locked"]);
		strictEqual(row.textContent, "[agents.locked.side]");
		strictEqual(row.childElementCount, 0);
		// An agent row is a click target that names its conversation (app.js renderAgentGroup, the tour's hit selector); this line is neither.
		strictEqual(row.onclick, null);
		strictEqual(row.getAttribute("data-conv"), null);
	} },
	{ name: "the-dialog-panel-is-one-section-with-the-heading-and-the-body-text-and-no-control", run: ({ lock: m }) => {
		const panel = m.lockedPanel(new FakeDocument(), keyed);
		strictEqual(panel.tagName, "section");
		deepStrictEqual(panel.className.split(" ").sort(), ["agent-locked-panel", "pe-section"]);
		deepStrictEqual(panel.children.map((child) => [child.tagName, child.className, child.textContent]), [
			["div", "section-label", "[agents.locked.title]"],
			["p", "pe-note", "[agents.locked.body]"],
		]);
		deepStrictEqual(panel.querySelectorAll("button, input, select, textarea, a"), []);
	} },
	{ name: "a-language-change-redraws-every-locked-line-from-the-key-it-carries", run: (m) => {
		const document = new FakeDocument();
		inLanguage(m, "en", () => document.body.append(m.lock.lockedRow(document, m.i18n.t), m.lock.lockedPanel(document, m.i18n.t)));
		const lines = () => document.body.querySelectorAll("[data-i18n]");
		const english = lines().map((line) => line.textContent);
		strictEqual(english.length, 3);
		inLanguage(m, "ko", () => {
			// What web/i18n.js setLanguage does to the page: every element that carries data-i18n is drawn again.
			m.i18n.applyI18n(document.body);
			const korean = lines().map((line) => line.textContent);
			deepStrictEqual(korean, lines().map((line) => m.i18n.t(String(line.getAttribute("data-i18n")))));
			for (const [index, text] of korean.entries()) notStrictEqual(text, english[index], `line ${index} kept its English text`);
		});
	} },
	{ name: "every-locked-line-has-its-own-text-in-both-languages-and-never-shows-a-key-or-the-code", run: (m) => {
		const shown = (lang: WebI18n.UiLanguage) => inLanguage(m, lang, () => {
			const document = new FakeDocument();
			return [
				m.lock.lockedRow(document, m.i18n.t).textContent,
				...m.lock.lockedPanel(document, m.i18n.t).children.map((child) => child.textContent),
				m.lock.lockedErrorLine({ message: "agents_locked" }, m.i18n.t),
			];
		});
		const english = shown("en");
		const korean = shown("ko");
		strictEqual(english.length, 4);
		for (const [index, text] of english.entries()) {
			const other = korean[index];
			for (const line of [text, other]) {
				ok(typeof line === "string" && line.trim() !== "", `line ${index} is empty`);
				ok(!line.startsWith("agents.locked."), `line ${index} shows its key`);
				ok(!line.includes("agents_locked"), `line ${index} shows the code`);
			}
			// t() answers with the English text for a key the Korean dictionary lacks.
			notStrictEqual(other, text, `line ${index} has no Korean text`);
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/agent-lock.js", anchor: "const LOCKED_STATUS", lines: 1 },
	{ file: "web/agent-lock.js", anchor: "export function lockedFailure" },
	{ file: "web/agent-lock.js", anchor: "export function lockedErrorLine" },
	{ file: "web/agent-lock.js", anchor: "export function selectableWhileLocked" },
	{ file: "web/agent-lock.js", anchor: "function say(" },
	{ file: "web/agent-lock.js", anchor: "export function lockedRow" },
	{ file: "web/agent-lock.js", anchor: "export function lockedPanel" },
];

/** Imports web/agent-lock.js with the i18n runtime and the agents dictionary from a mutant tree the suite prepared (`<root>/agent-lock.js`), else the repository's. */
export const load = async (_src: string, root: string): Promise<Modules> => {
	const web = existsSync(join(root, "agent-lock.js")) ? root : join(ROOT, "web");
	const i18n: typeof WebI18n = await import(join(web, "i18n.js"));
	const strings: { readonly default: WebI18n.Dictionary } = await import(join(web, "i18n/agents.js"));
	i18n.registerStrings(strings.default);
	const lock: typeof AgentLock = await import(join(web, "agent-lock.js"));
	return { lock, i18n };
};
