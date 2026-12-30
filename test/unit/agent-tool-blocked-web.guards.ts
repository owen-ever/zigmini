import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as agentsModule from "../../web/agents.js";
import * as decisionsModule from "../../web/decisions.js";
import * as i18n from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import { keep } from "../../web/motion.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, FakeNode, grant, page, READ_KEY, type ToolPage } from "./agent-tool-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Agent isolation todo 29 F1 and todo 30 (V3-1): while all of an agent's access is blocked the editor offers no inbox way back,
// neither the empty-list hint nor a revoked row's "allow its next request in the inbox" line; with access open both stay.
// The guards render the real renderToolPermissions/renderToolGrantRow of the app.js text they are given (a mutant tree's).
// Work 2a31df47: the switch of a grant, and the switch of a permission in the editor, stay in the page and slide to a new value.

i18n.registerStrings(mainStrings);
i18n.setLanguage("ko");

const FUNCTIONS = [
	"make", "peSpan", "peButton", "peSection", "renderSwitch", "renderToolPermissions", "drawToolPermissions", "renderToolGrantRow", "diffLine", "renderScopeEditor", "refreshToolPermissions",
	"freshToolSearch", "renderToolSearch", "renderToolSearchResults", "renderToolSearchRow", "refreshToolSearchResults",
] as const;

function mount(app: string, toolPage: ToolPage) {
	const document = new FakeDocument();
	const noop = async () => {};
	const revoked: string[] = [];
	const view = { agentId: "abcdef01", status: "ready", page: toolPage as ToolPage | null, note: null as { text: string; error: boolean } | null, busy: new Set<string>(), editing: new Map(), confirmAll: false };
	const context = {
		document, t: i18n.t, keep, agentView: { editor: { kind: "agent", id: "abcdef01" } }, agentToolView: view,
		revokeGrant: async (_agentId: string, item: { id: string }) => { revoked.push(item.id); }, revokeAllGrants: noop, submitScopeEdit: noop, loadToolPermissions: noop, loadToolCatalog: noop, addToolGrant: noop, openInbox: () => {},
		focusToolSearch: () => {}, infoTipButton: (text: string) => Object.assign(new FakeNode("button"), { className: "info-tip", textContent: text }),
		...agentsModule, ...decisionsModule,
	};
	const fns = appFunctions<Record<(typeof FUNCTIONS)[number], (...args: unknown[]) => FakeNode>>(app, FUNCTIONS, context);
	const section = fns.renderToolPermissions("abcdef01");
	document.body.replaceChildren(section);
	return { document, section, view, revoked, refresh: () => { fns.refreshToolPermissions(); } };
}

const render = (app: string, toolPage: ToolPage): FakeNode => mount(app, toolPage).section;

/** A log of the parts taken out of the page, which ends the move of what is in them. */
function taken(parts: readonly FakeNode[]): string[] {
	const log: string[] = [];
	for (const box of new Set(parts.map((part) => part.parentNode!))) {
		const remove = box.removeChild;
		box.removeChild = (node) => {
			if (parts.includes(node)) log.push(node.className);
			remove.call(box, node);
		};
	}
	return log;
}

/** One row of the agent editor for a setting with a value of its own, drawn by the real functions; clearing it leaves the inherited value. */
function editorRow(app: string, widget: "toggle" | "text", own: unknown, inherited: unknown) {
	const document = new FakeDocument();
	const agentView = { editor: { own } as { own?: unknown } };
	const rows = (editor: { own?: unknown }) => {
		const set = "own" in editor;
		return [{ kind: "field", name: "tools.web", label: "Web", widget, value: set ? editor.own : inherited, clearable: set, origin: set ? "own" : "default", originLabel: set ? "own value" : "default value" }];
	};
	const { renderEditorRow } = appFunctions<{ renderEditorRow(row: unknown): FakeNode }>(app, ["renderEditorRow", "peClearButton", "refreshEditorRow", "peSpan", "peButton", "renderSwitch"], {
		document, t: i18n.t, agentView, editorRows: rows, clearField: () => ({}), setField: (_editor: unknown, _name: string, value: unknown) => ({ own: value }),
		widgetValue: (_row: unknown, value: unknown) => ({ value }), commitEditor: (next: { own?: unknown }) => { agentView.editor = next; },
	});
	const wrap = renderEditorRow(rows(agentView.editor)[0]);
	document.body.append(wrap);
	return { document, wrap };
}

const withAccess = (accessState: "open" | "blocked", items: ToolPage["items"]): ToolPage =>
	({ ...page({ items }), mode: "managed", baseline: [], policy: { ...page().policy, accessState } }) as ToolPage;
const revoked = () => ({ ...grant({ id: "g1", toolKey: READ_KEY, scope: null, revision: 2 }), state: "revoked" }) as ToolPage["items"][number];

export const GUARDS: readonly Guard<string>[] = [
	{ name: "an-empty-list-shows-its-hint-only-while-access-is-open", run: (app) => {
		const open = render(app, withAccess("open", []));
		strictEqual(open.querySelector(".pe-empty")?.textContent, i18n.t("agents.tool.empty"));
		strictEqual(open.querySelector(".pe-tool-blocked"), null);
		const blocked = render(app, withAccess("blocked", []));
		strictEqual(blocked.querySelector(".pe-empty"), null);
		ok(blocked.querySelector(".pe-tool-blocked"));
	} },
	{ name: "a-revoked-row-offers-the-inbox-way-back-only-while-access-is-open", run: (app) => {
		const open = render(app, withAccess("open", [revoked()]));
		const why = open.querySelector(".pe-tool-reallow");
		deepStrictEqual([why?.textContent, why?.id], [i18n.t("agents.tool.reallow"), "pe-tool-reallow-g1"]);
		strictEqual(open.querySelector("#pe-tool-switch-g1")?.getAttribute("aria-describedby"), "pe-tool-reallow-g1");
		const blocked = render(app, withAccess("blocked", [revoked()]));
		ok(blocked.querySelector(".pe-tool-row"));
		strictEqual(blocked.querySelector(".pe-tool-reallow"), null);
		strictEqual(blocked.querySelector("#pe-tool-switch-g1")?.getAttribute("aria-describedby") ?? null, null);
	} },
	{ name: "a-grant-keeps-its-row-and-its-switch-through-a-revoke-so-the-switch-slides-off-and-a-refused-revoke-leaves-it-on", run: (app) => {
		const active = (id: string) => ({ ...grant({ id, toolKey: READ_KEY, scope: null, revision: 1 }), state: "active" }) as ToolPage["items"][number];
		const m = mount(app, withAccess("open", [active("g1"), active("g2")]));
		const parts = (id: string) => [m.section.querySelector(".pe-tool-list")!, ...["", " .pe-tool-switch", " .switch"].map((inner) => m.section.querySelector(`[data-grant="${id}"]${inner}`)!)];
		const first = parts("g1"), second = parts("g2"), sw = first[3]!, [title, note] = m.section.children;
		const out = taken([...new Set([m.section, ...first, ...second])]);
		const same = (id: string, before: readonly FakeNode[]) => parts(id).every((part, at) => part === before[at]);
		/** The switch as a user meets it: its value, whether it takes a press, the word beside it and the line that describes it. */
		const shown = () => [sw.getAttribute("aria-checked"), sw.disabled, first[2]!.children.map((part) => part.textContent), sw.getAttribute("aria-describedby")];
		deepStrictEqual(shown(), ["true", false, ["", i18n.t("common.onShort")], null]);
		deepStrictEqual([sw.getAttribute("role"), sw.getAttribute("aria-label")], ["switch", i18n.t("agents.tool.switch.label", { tool: first[1]!.querySelector(".pe-tool-name")!.childNodes[0]!.textContent })]);
		// While the gateway is asked, the switch takes no press and still shows what holds.
		m.view.busy.add("g1");
		m.refresh();
		deepStrictEqual([same("g1", first), shown()], [true, ["true", true, ["", i18n.t("common.onShort")], null]]);
		// Refused: the same switch, on as it was, and it can be pressed again.
		m.view.busy.clear();
		m.view.note = { text: "refused", error: true };
		m.refresh();
		deepStrictEqual([same("g1", first), shown(), m.section.querySelector(".pe-tool-status")?.textContent], [true, ["true", false, ["", i18n.t("common.onShort")], null], "refused"]);
		sw.click();
		deepStrictEqual(m.revoked, ["g1"]);
		// Revoked: the same switch goes off, says how the tool comes back, and does nothing on a press.
		m.view.page = withAccess("open", [revoked(), active("g2")]);
		m.refresh();
		deepStrictEqual([same("g1", first), same("g2", second), shown(), sw.onclick], [true, true, ["false", true, ["", i18n.t("common.offShort")], "pe-tool-reallow-g1"], null]);
		// Allowed again in the inbox: on again, without the line.
		m.view.page = withAccess("open", [active("g1"), active("g2")]);
		m.refresh();
		deepStrictEqual([same("g1", first), shown(), out], [true, ["true", false, ["", i18n.t("common.onShort")], null], []]);
		deepStrictEqual([m.section.children[0] === title, m.section.children[1] === note, m.section.id], [true, true, "pe-tools"]);
		// A list that is read again shows the title and its state alone; a grant that is gone takes its row with it.
		m.view.page = withAccess("open", [active("g2")]);
		m.refresh();
		deepStrictEqual([m.section.querySelectorAll(".pe-tool-row").map((li) => li.dataset.grant), same("g2", second)], [["g2"], true]);
		Object.assign(m.view, { page: null, status: "loading", note: null });
		m.refresh();
		deepStrictEqual(m.section.children.map((part) => part.className), ["section-label", "pe-note", "pe-tool-status"]);
		// An answer that comes when the editor shows no agent any more, or has left the page, draws nothing.
		const drawn = [...m.section.children];
		Object.assign(m.view, { agentId: null, status: "ready" });
		m.refresh();
		deepStrictEqual(m.section.children.map((part, at) => part === drawn[at]), [true, true, true]);
		m.view.agentId = "abcdef01";
		m.document.body.replaceChildren();
		m.refresh();
		deepStrictEqual([m.document.body.children.length, m.section.children.map((part, at) => part === drawn[at])], [0, [true, true, true]]);
	} },
	{ name: "clearing-the-own-value-of-a-switch-in-the-editor-leaves-the-switch-in-the-page-with-the-value-it-falls-back-to", run: (app) => {
		const { document, wrap } = editorRow(app, "toggle", false, true);
		const sw = wrap.querySelector(".switch")!, out = taken([wrap, wrap.querySelector(".pe-toggle")!, sw]);
		const shown = () => [document.body.children[0] === wrap, wrap.querySelector(".switch") === sw, sw.getAttribute("aria-checked"), wrap.querySelector(".pe-toggle span")?.textContent, wrap.querySelector(".pe-origin")?.textContent, wrap.querySelector(".pe-clear") !== null];
		deepStrictEqual(shown(), [true, true, "false", i18n.t("common.offShort"), "own value", true]);
		wrap.querySelector(".pe-clear")!.click();
		deepStrictEqual([shown(), out], [[true, true, "true", i18n.t("common.onShort"), "default value", false], []]);
		// Pressed again it has a value of its own again, on the same switch.
		sw.click();
		deepStrictEqual([shown(), out], [[true, true, "false", i18n.t("common.offShort"), "own value", true], []]);
		// A field with words is drawn anew with the inherited ones: it has nothing that slides.
		const text = editorRow(app, "text", "mine", "theirs");
		text.wrap.querySelector(".pe-clear")!.click();
		deepStrictEqual([text.document.body.children.length, text.document.body.children[0] === text.wrap, text.document.body.querySelector("input")?.value], [1, false, "theirs"]);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "if (page.policy?.accessState !== \"blocked\") parts.push(make(\"p\", \"pe-empty\", t(\"agents.tool.empty\")));", lines: 1 },
	{ file: "web/app.js", anchor: "if (page.policy?.accessState !== \"blocked\") {", lines: 6 },
	{ file: "web/app.js", anchor: "function refreshToolPermissions(" },
	{ file: "web/app.js", anchor: "const list = section.querySelector(\".pe-tool-list\")", lines: 3 },
	{ file: "web/app.js", anchor: "const holder = li.querySelector(\".pe-tool-switch\")", lines: 10 },
	{ file: "web/app.js", anchor: "if (row?.widget === \"toggle\") refreshEditorRow(wrap, name);", lines: 2 },
];

export async function load(_srcDir: string, rootDir: string): Promise<string> {
	return readFileSync(join(rootDir, "web/app.js"), "utf8");
}
