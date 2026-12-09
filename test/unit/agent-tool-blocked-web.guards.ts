import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as agentsModule from "../../web/agents.js";
import * as decisionsModule from "../../web/decisions.js";
import * as i18n from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { FakeDocument, FakeNode, grant, page, READ_KEY, type ToolPage } from "./agent-tool-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Agent isolation todo 29 F1 and todo 30 (V3-1): while all of an agent's access is blocked the editor offers no inbox way back,
// neither the empty-list hint nor a revoked row's "allow its next request in the inbox" line; with access open both stay.
// The guards render the real renderToolPermissions/renderToolGrantRow of the app.js text they are given (a mutant tree's).

i18n.registerStrings(mainStrings);
i18n.setLanguage("ko");

const FUNCTIONS = [
	"make", "peSpan", "peButton", "peSection", "renderSwitch", "renderToolPermissions", "renderToolGrantRow", "diffLine", "renderScopeEditor", "refreshToolPermissions",
	"freshToolSearch", "renderToolSearch", "renderToolSearchResults", "renderToolSearchRow", "refreshToolSearchResults",
] as const;

function render(app: string, toolPage: ToolPage): FakeNode {
	const document = new FakeDocument();
	const noop = async () => {};
	const context = {
		document, t: i18n.t, agentView: { editor: { kind: "agent", id: "abcdef01" } },
		agentToolView: { agentId: "abcdef01", status: "ready", page: toolPage, note: null, busy: new Set<string>(), editing: new Map(), confirmAll: false },
		revokeGrant: noop, revokeAllGrants: noop, submitScopeEdit: noop, loadToolPermissions: noop, loadToolCatalog: noop, addToolGrant: noop, openInbox: () => {},
		focusToolSearch: () => {}, infoTipButton: (text: string) => Object.assign(new FakeNode("button"), { className: "info-tip", textContent: text }),
		...agentsModule, ...decisionsModule,
	};
	const fns = appFunctions<Record<(typeof FUNCTIONS)[number], (...args: unknown[]) => FakeNode>>(app, FUNCTIONS, context);
	const section = fns.renderToolPermissions("abcdef01");
	document.body.replaceChildren(section);
	return section;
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
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "if (page.policy?.accessState !== \"blocked\") section.append(make(\"p\", \"pe-empty\", t(\"agents.tool.empty\")));", lines: 1 },
	{ file: "web/app.js", anchor: "if (page.policy?.accessState !== \"blocked\") {", lines: 6 },
];

export async function load(_srcDir: string, rootDir: string): Promise<string> {
	return readFileSync(join(rootDir, "web/app.js"), "utf8");
}
