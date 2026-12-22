import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as lock from "../../web/agent-lock.js";
import * as agents from "../../web/agents.js";
import type { ConversationRow } from "../../web/agents.js";
import * as collaboration from "../../web/collaboration.js";
import * as decisions from "../../web/decisions.js";
import * as i18n from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import * as tour from "../../web/tour.js";
import { GUARDS, type Modules } from "./agent-lock-web.guards.ts";
import { FakeDocument, FakeNode, toolDecision } from "./agent-tool-web.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";
import { runTour } from "./tour-web.guards.ts";

// app.js draws the page at import, so its lock wiring is run the way the other web tests run it: the named top-level
// functions over an injected context. web/agents.js registers the agents dictionary the guards read.

const app = readFileSync(join(import.meta.dir, "../../web/app.js"), "utf8");
i18n.registerStrings(mainStrings);
const modules: Modules = { lock, i18n };

for (const guard of GUARDS) {
	test(`guard: ${guard.name}`, async () => {
		await guard.run(modules);
	});
}

const keyed = (key: string) => `[${key}]`;
const noop = () => {};
const MAIN: ConversationRow = { id: "main", title: "main", threadId: null, agentId: null };
const AGENT_CONV: ConversationRow = { id: "c1", title: "Researcher", threadId: null, agentId: "abcdef01" };
const AGENT = { id: "abcdef01", name: "Researcher", description: "Finds sources", icon: null, convId: "c1", definitionSha: "sha-1", stale: false };
const refusal = (status: number, code: string | null) => Object.assign(new Error("refused"), { code, field: null, status, network: false });

test("app.js: while agents are locked the sidebar group holds only the locked line, and no agent row", () => {
	const document = new FakeDocument();
	const list = document.createElement("ul");
	const opened: string[] = [];
	const fns = appFunctions<{ renderAgentGroup(): void }>(app, ["renderAgentGroup", "agentSidebarView", "peSpan"], {
		document, t: keyed, agentEls: { list }, activity: {}, isBusy: () => false,
		agentState: { list: [AGENT], locked: true },
		state: { current: "main", conversations: [MAIN, AGENT_CONV], running: new Set<string>(), pendingByConv: new Map<string, number>() },
		sidebarItems: agents.sidebarItems, lockedRow: lock.lockedRow, EMPTY_AGENTS_LINE: "[empty]", selectConversation: (id: string) => { opened.push(id); },
	});
	fns.renderAgentGroup();
	expect(list.children.map((row) => [row.className, row.textContent, row.getAttribute("data-conv")])).toEqual([["agent-empty agent-locked", "[agents.locked.side]", null]]);
	list.children[0]?.click();
	expect(opened).toEqual([]);
});

test("app.js: a gateway that is not locked lists each agent's conversation as a row that opens it", () => {
	const document = new FakeDocument();
	const list = document.createElement("ul");
	const opened: string[] = [];
	const fns = appFunctions<{ renderAgentGroup(): void }>(app, ["renderAgentGroup", "agentSidebarView", "peSpan"], {
		document, t: keyed, agentEls: { list }, activity: {}, isBusy: () => false,
		agentState: { list: [AGENT], locked: false },
		state: { current: "main", conversations: [MAIN, AGENT_CONV], running: new Set<string>(), pendingByConv: new Map<string, number>() },
		sidebarItems: agents.sidebarItems, lockedRow: lock.lockedRow, EMPTY_AGENTS_LINE: "[empty]", selectConversation: (id: string) => { opened.push(id); },
	});
	fns.renderAgentGroup();
	expect(list.children.map((row) => [row.getAttribute("data-conv"), row.classList.contains("agent-locked")])).toEqual([["c1", false]]);
	list.children[0]?.click();
	expect(opened).toEqual(["c1"]);
});

interface ListRig {
	readonly fns: { loadAgents(): Promise<void>; setAgentsLocked(locked: boolean): void };
	readonly agentState: { list: unknown[]; loaded: boolean; writes: number; locked: boolean };
	readonly agentView: { open: boolean; view: string; applyNow: unknown };
	readonly nav: Readonly<Record<"list" | "defaults" | "trash", FakeNode>>;
	readonly buttons: { readonly manage: FakeNode; readonly toggle: FakeNode };
	readonly calls: string[];
	readonly warnings: unknown[][];
}

function listRig(options: { readonly current: ConversationRow; readonly open: boolean; readonly locked: boolean; readonly answer: () => Promise<unknown> }): ListRig {
	const nav = { list: new FakeNode("button"), defaults: new FakeNode("button"), trash: new FakeNode("button") };
	for (const button of Object.values(nav)) button.hidden = options.locked;
	const buttons = { manage: new FakeNode("button"), toggle: new FakeNode("button") };
	const list: unknown[] = [];
	const agentState = { list, loaded: false, writes: 0, locked: options.locked };
	const agentView: ListRig["agentView"] = { open: options.open, view: options.locked ? "locked" : "editor", applyNow: null };
	const calls: string[] = [];
	const warnings: unknown[][] = [];
	let current = options.current;
	const fns = appFunctions<ListRig["fns"]>(app, ["writeAgents", "loadAgents", "setAgentsLocked"], {
		agentApi: options.answer, AGENTS_PATH: agents.AGENTS_PATH, freshListAnswer: agents.freshListAnswer,
		lockedFailure: lock.lockedFailure, selectableWhileLocked: lock.selectableWhileLocked,
		agentState, agentView, agentEls: { nav, ...buttons }, t: keyed, console: { warn: (...args: unknown[]) => { warnings.push(args); } },
		currentConversation: () => current,
		selectConversation: (id: string) => { calls.push(`select:${id}`); current = MAIN; },
		renderAgentGroup: () => { calls.push("group"); }, renderAgentHeader: noop, renderApplyNow: noop, repaintSpeaker: noop,
		renderAgentList: () => { calls.push("list"); }, refreshTargetRows: noop,
		showAgentStatus: (text: string) => { calls.push(`status:${text}`); },
		showAgentView: async (view: string) => { calls.push(`view:${view}`); },
	});
	return { fns, agentState, agentView, nav, buttons, calls, warnings };
}

const hidden = (rig: ListRig) => Object.values(rig.nav).map((button) => button.hidden);

test("app.js: HTTP 423 agents_locked on the agent list locks the page: main opens instead of the agent's conversation, the view buttons hide and the open dialog is drawn again", async () => {
	const rig = listRig({ current: AGENT_CONV, open: true, locked: false, answer: () => Promise.reject(refusal(423, "agents_locked")) });
	await rig.fns.loadAgents();
	expect([rig.agentState.locked, rig.agentView.view, hidden(rig)]).toEqual([true, "locked", [true, true, true]]);
	expect(rig.calls).toEqual(["select:main", "status:", "view:list"]);
	expect(rig.warnings).toEqual([]);
});

test("app.js: the lock found while main is open and the dialog is closed only redraws the sidebar group", async () => {
	const rig = listRig({ current: MAIN, open: false, locked: false, answer: () => Promise.reject(refusal(423, "agents_locked")) });
	await rig.fns.loadAgents();
	expect([rig.agentState.locked, rig.agentView.view, hidden(rig)]).toEqual([true, "locked", [true, true, true]]);
	expect(rig.calls).toEqual(["group"]);
});

test("app.js: the same locked answer on a reconnect redraws nothing and logs nothing", async () => {
	const rig = listRig({ current: MAIN, open: true, locked: true, answer: () => Promise.reject(refusal(423, "agents_locked")) });
	await rig.fns.loadAgents();
	expect([rig.agentState.locked, rig.agentView.view, hidden(rig)]).toEqual([true, "locked", [true, true, true]]);
	expect([rig.calls, rig.warnings]).toEqual([[], []]);
});

test("app.js: any other failed agent list request leaves the page unlocked and is logged as before", async () => {
	for (const failure of [refusal(423, "agent_busy"), refusal(404, "agents_locked"), refusal(503, null), Object.assign(new Error("down"), { code: null, field: null, status: 0, network: true })]) {
		const rig = listRig({ current: AGENT_CONV, open: true, locked: false, answer: () => Promise.reject(failure) });
		await rig.fns.loadAgents();
		expect([rig.agentState.locked, rig.agentView.view, hidden(rig), rig.calls]).toEqual([false, "editor", [false, false, false], []]);
		expect(rig.warnings).toEqual([["agents load:", failure]]);
	}
});

test("app.js: a list answer ends the lock: the view buttons return, the open dialog goes back to the list and the agents are drawn", async () => {
	const rig = listRig({ current: MAIN, open: true, locked: true, answer: async () => [AGENT] });
	await rig.fns.loadAgents();
	expect([rig.agentState.locked, rig.agentView.view, hidden(rig)]).toEqual([false, "list", [false, false, false]]);
	expect(rig.agentState.list).toEqual([AGENT]);
	expect(rig.calls).toEqual(["group", "status:", "view:list", "group", "list"]);
});

test("app.js: a list answer on a page that was never locked draws the list once and leaves the dialog's view alone", async () => {
	const rig = listRig({ current: AGENT_CONV, open: true, locked: false, answer: async () => [AGENT] });
	await rig.fns.loadAgents();
	expect([rig.agentState.locked, rig.agentView.view, hidden(rig)]).toEqual([false, "editor", [false, false, false]]);
	expect(rig.calls).toEqual(["group"]);
});

const buttonTips = (rig: ListRig) => [rig.buttons.manage, rig.buttons.toggle].map((button) => [button.dataset.i18nAttr, button.title]);

test("app.js: while agents are locked the two Agents buttons and the tour's Agents step say the short locked line, and a list answer brings their own texts back", async () => {
	const rig = listRig({ current: MAIN, open: false, locked: false, answer: async () => [AGENT] });
	rig.fns.setAgentsLocked(true);
	expect(buttonTips(rig)).toEqual([["title:agents.locked.side", "[agents.locked.side]"], ["title:agents.locked.side", "[agents.locked.side]"]]);
	expect(rig.buttons.toggle.getAttribute(tour.TOUR_TEXT_ATTR)).toBe("agents.locked.side");
	await rig.fns.loadAgents();
	expect(buttonTips(rig)).toEqual([["title:side.agentManage.tip", "[side.agentManage.tip]"], ["title:head.agents.tip", "[head.agents.tip]"]]);
	expect(rig.buttons.toggle.getAttribute(tour.TOUR_TEXT_ATTR)).toBeNull();
});

interface DialogView { open: boolean; view: string; editor: unknown; load: number; returnFocus: unknown }

function dialogRig(view: string, answer: () => Promise<unknown> = () => Promise.reject(new Error("unexpected request"))) {
	const document = new FakeDocument();
	const make = (tag: string) => document.createElement(tag);
	const agentEls = { el: make("aside"), toggle: make("button"), manage: make("button"), title: make("h2"), body: make("div"), nav: { list: make("button"), defaults: make("button"), trash: make("button") } };
	agentEls.el.hidden = true;
	const agentView: DialogView = { open: false, view, editor: { kind: "agent", id: AGENT.id }, load: 0, returnFocus: null };
	const calls: string[] = [];
	const fns = appFunctions<{ openAgents(view?: string, target?: string | null): void; showAgentView(view: string, target?: string | null): Promise<void>; setAgentsLocked(locked: boolean): void }>(app, ["openAgents", "showAgentView", "setAgentsLocked"], {
		document, t: keyed, agentView, agentEls, lockedPanel: lock.lockedPanel, AGENTS_PATH: agents.AGENTS_PATH,
		agentState: { locked: view === "locked" }, selectableWhileLocked: lock.selectableWhileLocked, currentConversation: () => MAIN,
		selectConversation: (id: string) => { calls.push(`select:${id}`); }, renderAgentGroup: () => { calls.push("group"); },
		draftAutosave: { flush: noop }, capabilityPreview: { discard: noop },
		showAgentStatus: (text: string) => { calls.push(`status:${text}`); },
		agentApi: (request: { readonly path: string }) => { calls.push(`api:${request.path}`); return answer(); },
		renderAgentList: () => { calls.push("list"); }, refreshDrafts: () => { calls.push("drafts"); },
		renderAgentTrash: async () => { calls.push("trash"); }, renderAgentEditor: () => { calls.push("editor"); },
	});
	return { fns, agentEls, agentView, calls };
}

test("app.js: while agents are locked every view of the agents dialog is the one locked panel, and the gateway is asked nothing", async () => {
	const rig = dialogRig("locked");
	for (const [view, target] of [["list", null], ["editor", AGENT.id], ["editor", null], ["defaults", null], ["trash", null]] as const) {
		await rig.fns.showAgentView(view, target);
		expect(rig.agentEls.body.children.map((child) => child.className)).toEqual(["pe-section agent-locked-panel"]);
		expect(rig.agentEls.body.querySelectorAll("button, input, select, textarea")).toEqual([]);
	}
	expect([rig.agentView.view, rig.agentView.editor]).toEqual(["locked", null]);
	expect(rig.calls).toEqual([]);
});

test("app.js: the way into an agent's editor opens the dialog on the locked panel while agents are locked", () => {
	const rig = dialogRig("locked");
	rig.fns.openAgents("editor", AGENT.id);
	expect([rig.agentEls.el.hidden, rig.agentEls.title.focused, rig.agentEls.toggle.getAttribute("aria-expanded")]).toEqual([false, true, "true"]);
	expect(rig.agentEls.body.querySelector(".agent-locked-panel .section-label")?.textContent).toBe("[agents.locked.title]");
	expect(rig.agentEls.body.querySelector(".agent-locked-panel .pe-note")?.textContent).toBe("[agents.locked.body]");
	expect(rig.calls).toEqual(["status:"]);
});

test("app.js: an editor load still on the wire when the lock arrives says nothing over the locked panel", async () => {
	const held = Promise.withResolvers<unknown>();
	const rig = dialogRig("list", () => held.promise);
	rig.agentView.open = true;
	const loading = rig.fns.showAgentView("editor", AGENT.id);
	rig.fns.setAgentsLocked(true);
	held.reject(refusal(423, "agents_locked"));
	await loading;
	expect(rig.agentEls.body.children.map((child) => child.className)).toEqual(["pe-section agent-locked-panel"]);
	expect(rig.calls).toEqual([`api:${agents.AGENTS_PATH}/${AGENT.id}`, "group", "status:"]);
});

test("app.js: a gateway that is not locked opens the dialog on its list as before", () => {
	const rig = dialogRig("list");
	rig.fns.openAgents("list");
	expect(rig.calls).toEqual(["status:", "list", "drafts"]);
	expect(rig.agentEls.body.querySelector(".agent-locked-panel")).toBeNull();
	expect(Object.values(rig.agentEls.nav).map((button) => button.getAttribute("aria-current"))).toEqual(["true", "false", "false"]);
});

test("app.js: the apply-now button stays hidden while agents are locked and shows for a stale agent when they are not", () => {
	const applyNow = { hidden: false };
	const agentState = { list: [{ ...AGENT, stale: true }], locked: true };
	const fns = appFunctions<{ renderApplyNow(): void }>(app, ["renderApplyNow"], {
		agentEls: { applyNow }, agentState, applyNowShown: agents.applyNowShown,
		agentView: { applyNow: { agentId: AGENT.id, convId: AGENT.convId, sha: "sha-2" } },
	});
	fns.renderApplyNow();
	expect(applyNow.hidden).toBe(true);
	agentState.locked = false;
	fns.renderApplyNow();
	expect(applyNow.hidden).toBe(false);
});

function conversationRig(locked: boolean) {
	const state = { current: "main", conversations: [MAIN, AGENT_CONV] };
	const els = { title: new FakeNode("div"), thread: new FakeNode("div") };
	const history: unknown[] = [];
	const stubs = Object.fromEntries([
		"saveDocumentDraftView", "clearPendingReportSpeech", "clearReferences", "renderReferences", "resetSlashCommands", "loadModels", "restoreDocumentDraftView",
		"renderAgentHeader", "renderConversations", "renderAgentProfile", "renderInterrupt", "renderActivity", "renderSessionTransition", "clearMessages",
	].map((name) => [name, noop]));
	const fns = appFunctions<{ selectConversation(requested: string, resume?: boolean): void }>(app, ["selectConversation"], {
		...stubs, state, els, agentState: { locked }, refs: { state: {} }, documents: { close: noop, render: noop }, hist: { conv: "main", newest: 0 }, HISTORY_PAGE: 100,
		shownConversation: agents.shownConversation, selectableWhileLocked: lock.selectableWhileLocked,
		sendHistory: (request: unknown) => { history.push(request); },
	});
	return { fns, state, els, history };
}

test("app.js: selecting an agent's conversation opens main while agents are locked", () => {
	const rig = conversationRig(true);
	rig.fns.selectConversation("c1");
	expect([rig.state.current, rig.els.title.textContent, rig.history]).toEqual(["main", "main", [{ conv: "main", limit: 100 }]]);
});

test("app.js: selecting an agent's conversation opens it on a gateway that is not locked", () => {
	const rig = conversationRig(false);
	rig.fns.selectConversation("c1");
	expect([rig.state.current, rig.els.title.textContent, rig.history]).toEqual(["c1", "Researcher", [{ conv: "c1", limit: 100 }]]);
});

test("app.js: the lock's error envelope is written as the locked line in the page's language, and other errors keep their own lines", () => {
	const lines: [string, boolean][] = [];
	const fns = appFunctions<{ renderEvent(event: unknown): void }>(app, ["renderEvent"], {
		renderSeq: null, sink: null, t: i18n.t, lockedErrorLine: lock.lockedErrorLine, scrollToBottom: noop,
		systemLine: (text: string, error: boolean) => { lines.push([text, error]); },
	});
	const previous = i18n.getLanguage();
	try {
		for (const lang of ["en", "ko"] as const) {
			i18n.setLanguage(lang);
			lines.length = 0;
			fns.renderEvent({ type: "error", conv: "c1", data: { message: "agents_locked" } });
			fns.renderEvent({ type: "error", conv: "c1", data: { message: "turn_running" } });
			fns.renderEvent({ type: "error", conv: "c1", data: { kind: "agent-definition", message: "bad definition" } });
			expect(lines).toEqual([[i18n.t("agents.locked.error"), true], [i18n.t("chat.error", { message: "turn_running" }), true], [i18n.t("agent.definitionError"), true]]);
			expect(lines[0]?.[0]).not.toContain("agents_locked");
		}
	} finally {
		i18n.setLanguage(previous);
	}
});

function toolCardNames(agentState: { readonly list: unknown[]; readonly locked: boolean }) {
	const fns = appFunctions<{ renderToolGrantFields(decision: unknown, presentation: { readonly form: boolean }, locked: boolean): FakeNode[] }>(app, ["make", "agentDisplayName", "renderToolGrantFields"], {
		document: new FakeDocument(), t: i18n.t, agentState, ...decisions,
	});
	const [facts] = fns.renderToolGrantFields(toolDecision({ originKind: "agent_collaboration", originAgentId: "peer0001" }), { form: false }, false);
	const [agent, source] = facts?.querySelectorAll("dd").map((value) => value.textContent) ?? [];
	return { agent, source };
}

test("app.js: an inbox tool card names an agent the page cannot name as the neutral agent while agents are locked, and by its id when they are not", () => {
	const previous = i18n.getLanguage();
	try {
		const neutral = (["en", "ko"] as const).map((lang) => {
			i18n.setLanguage(lang);
			const name = i18n.t("agents.locked.name");
			expect(toolCardNames({ list: [], locked: true })).toEqual({ agent: name, source: i18n.t("decisions.tool.source.peer", { name }) });
			return name;
		});
		expect(new Set(neutral).size).toBe(2);
		expect(neutral).not.toContain("agents.locked.name");
		expect(toolCardNames({ list: [AGENT], locked: true }).agent).toBe(AGENT.name);
		expect(toolCardNames({ list: [], locked: false })).toEqual({ agent: AGENT.id, source: i18n.t("decisions.tool.source.peer", { name: "peer0001" }) });
	} finally {
		i18n.setLanguage(previous);
	}
});

function cardParties(agentState: { readonly list: unknown[]; readonly locked: boolean }, current: ConversationRow = MAIN) {
	const fns = appFunctions<{ collaborationContext(): collaboration.CardContext }>(app, ["collaborationContext"], {
		agentState, currentConversation: () => current, agentName: "Zig", t: i18n.t,
	});
	const received = collaboration.applyCollaborationEvent(collaboration.emptyCards(), {
		type: "message.collaboration", seq: 5, ts: "2026-12-09T01:02:03.000Z", conv: "main",
		data: { requestId: "req-1", rootId: "req-1", direction: "request", text: "Summarize the file", files: [], actor: { kind: "agent", id: AGENT.id }, outgoing: false },
	}).cards.get("req-1");
	if (!received) throw new Error("the request event made no card");
	const sent: collaboration.Card = { ...received, actor: { kind: "main", id: null }, outgoing: true, targetAgent: AGENT.id };
	const context = fns.collaborationContext();
	return [received, sent].map((card) => {
		const view = collaboration.cardView(card, context);
		return [view.from, view.to];
	});
}

test("app.js: a collaboration card names an agent the page cannot name as the neutral agent while agents are locked, and as a deleted agent when they are not", () => {
	const neutral = i18n.t("agents.locked.name");
	const deleted = i18n.t("collab.party.deleted");
	expect(neutral).not.toBe(deleted);
	expect(cardParties({ list: [], locked: true })).toEqual([[neutral, "Zig"], ["Zig", neutral]]);
	expect(cardParties({ list: [], locked: true }, AGENT_CONV)).toEqual([[neutral, neutral], [neutral, neutral]]);
	expect(cardParties({ list: [AGENT], locked: true })).toEqual([[AGENT.name, "Zig"], ["Zig", AGENT.name]]);
	expect(cardParties({ list: [], locked: false })).toEqual([[deleted, "Zig"], ["Zig", deleted]]);
});

test("tour: the Agents step says the short locked line while its button carries the lock's mark, and its own sentence without it", () => {
	const agentsStep = (mark: string | null) => {
		const run = runTour(tour);
		if (mark !== null) run.toggleAgents.setAttribute(tour.TOUR_TEXT_ATTR, mark);
		run.toStep(6);
		const shown = [run.count(), run.query("#zgw-tour .tour-text")?.textContent];
		run.tour.skip();
		return shown;
	};
	expect(agentsStep(null)).toEqual(["6/10", i18n.t("tour.step.agents")]);
	expect(agentsStep("agents.locked.side")).toEqual(["6/10", i18n.t("agents.locked.side")]);
});
