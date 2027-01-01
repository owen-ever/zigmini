import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { appFunction, appFunctions } from "./settings-i18n-web.guards.ts";

export const A = { provider: "provider-a", id: "model-x", name: "Model X A" };
export const B = { provider: "provider-b", id: "model-x", name: "Model X B" };
export const Y = { provider: "provider-a", id: "model-y", name: "Model Y A" };
export const main = { current: A, pending: null, thinkingLevel: "medium", options: [A, B, Y] };
export const scoped = (conv: string, source = "dedicated") => ({
	...main, conv, source, dedicated: source === "dedicated" ? B : null, sessionActive: true,
});

class Node {
	readonly children: Node[] = [];
	readonly attrs = new Map<string, string>();
	readonly dataset: Record<string, string> = {};
	readonly classList = { toggle() {}, add() {}, remove() {} };
	private selection = "";
	textContent = ""; title = ""; label = ""; hidden = false; disabled = false;
	onchange: (() => Promise<void>) | null = null;
	constructor(text = "", value = "", readonly isSelect = false) { this.textContent = text; this.value = value; }
	get value(): string { return this.isSelect && !this.options.some(option => option.value === this.selection) ? "" : this.selection; }
	set value(value: string) { this.selection = value; }
	append(...nodes: Node[]): void { this.children.push(...nodes); }
	replaceChildren(...nodes: Node[]): void { this.children.splice(0, this.children.length, ...nodes); this.value = ""; }
	setAttribute(key: string, value: string): void { this.attrs.set(key, value); }
	getAttribute(key: string): string | null { return this.attrs.get(key) ?? null; }
	get options(): Node[] { return this.children.flatMap(node => node.children.length ? node.children : [node]); }
}

interface Request {
	readonly url: string;
	readonly init?: RequestInit;
	readonly answer: (body: unknown, status?: number) => void;
}
interface Header {
	loadModels(): Promise<void>;
	renderModels(info: unknown): void;
	selectConversation(conv: string, resume?: boolean): void;
	onServerEvent(event: { readonly type: string; readonly conv?: string; readonly data?: unknown }): void;
	setOmo(status: string): void;
	rerenderLanguage(): void;
}

/** Run the actual model block and actual event/conversation entry points, not a replacement implementation. */
export function wire(app: string, current = "agent-a") {
	const select = new Node("", "", true), pending = new Node(), designated = new Node();
	const thinking = new Node("", "", true), choice = new Node();
	choice.hidden = true;
	designated.hidden = true;
	const requests: Request[] = [];
	const arrivals = new Map<number, ReturnType<typeof Promise.withResolvers<Request>>>();
	const state = { current, conversations: [{ id: "main" }, { id: "agent-a", agentId: "coach-a" }, { id: "agent-b", agentId: "coach-b" }, { id: "plain" }], running: new Set<string>(),
		sessionTransitions: new Set<string>(), pendingByConv: new Map<string, number>(), liveItems: new Map() };
	const begin = app.indexOf('const modelSelect = $("model-select");');
	const end = app.indexOf("\nfunction sendWebPresence", begin);
	if (begin < 0 || end < begin) throw new TypeError("model_block_missing");
	const names = ["selectConversation", "onServerEvent", "setOmo", "rerenderLanguage"];
	const source = app.slice(begin, end) + "\n" + names.map(name => appFunction(app, name)).join("\n");
	const wrapped = `function createHeader() {\n${source.split("\n").map(line => `\t${line}`).join("\n")}\n\treturn { loadModels, renderModels, ${names.join(",")} };\n}`;
	const noop = () => {};
	const context: Record<string, unknown> = Object.fromEntries([
		"saveDocumentDraftView", "clearPendingReportSpeech", "clearReferences", "renderReferences", "resetSlashCommands",
		"restoreDocumentDraftView", "renderAgentHeader", "renderConversations", "renderAgentProfile", "renderInterrupt",
		"renderSessionTransition", "clearMessages", "sendHistory", "devLog", "receiveAgentApplied",
		"renderAgentGroup", "trackSeq", "renderEvent", "renderOmo", "renderLanguageSelect", "renderConn", "renderTtsToggle",
		"renderClapToggle", "setWakeStatus", "renderVoiceToggle", "renderVoiceInstall", "setMicState", "renderSendButton",
		"updateScrollNav", "renderComposerMode", "syncStatusFold", "renderWorkStatusAll", "renderTray", "renderDeviceRequests",
		"renderSide", "loadAgents", "recountPending", "applyActivitySnapshot", "applyWorkStatusSnapshot", "syncInbox", "receiveAgentUpdate",
		"tellLogo", "tellLogoTurn",
	].map(name => [name, noop]));
	Object.assign(context, {
		$: (id: string) => id === "thinking-select" ? thinking : id === "thinking-choice" ? choice
			: id === "model-select" ? select : id === "model-designated" ? designated : pending,
		document: { createElement: () => new Node() }, Option: Node, state, omoStatus: "ready",
		PROVIDER_LABELS: {}, t: (key: string, args?: unknown) => JSON.stringify({ key, args }),
		fetch: (url: string, init?: RequestInit) => {
			const result = Promise.withResolvers<Response>();
			const request: Request = { url, init, answer: (body, status = 200) => result.resolve(Response.json(body, { status })) };
			requests.push(request); arrivals.get(requests.length - 1)?.resolve(request);
			return result.promise;
		},
		shownConversation: (_convs: unknown, id: string) => id,
		hist: { conv: current, newest: 1, seen: new Set() }, refs: { state: {} },
		documents: { close: noop, render: noop, snapshot: noop }, bookmark: { show: noop, receive: noop }, els: { title: new Node(), thread: new Node(), input: new Node() },
		applyWaits: [], reconcileAgents: () => false, agentState: { list: [] }, agentView: { editor: null },
		turnEndRefreshes: () => false, tts: { enabled: false, lastText: new Map() }, speechTextForTurn: () => null,
		activity: {}, workStatus: {}, wake: {}, micState: "idle", lastSent: { el: new Node() }, HISTORY_PAGE: 50,
	});
	const header = appFunctions<{ createHeader(): Header }>(wrapped, ["createHeader"], context).createHeader();
	return { header, select, pending, designated, thinking, choice, state, requests,
		requestAt(index: number): Promise<Request> {
			const found = requests[index];
			if (found) return Promise.resolve(found);
			const signal = Promise.withResolvers<Request>(); arrivals.set(index, signal); return signal.promise;
		},
		async read(info: unknown): Promise<void> {
			const index = requests.length, loaded = header.loadModels();
			(await this.requestAt(index)).answer(info); await loaded;
		},
		async change(value: string): Promise<void> {
			select.value = value;
			if (!select.onchange) throw new TypeError("model_change_handler_missing");
			await select.onchange();
		},
	};
}

export const GUARDS: readonly Guard<string>[] = [
	{ name: "A08 dedicated blocks a programmatic change", run: async app => {
		// Given a proven designation different from the actual model.
		const rig = wire(app); await rig.read(scoped("agent-a"));
		rig.select.disabled = false;
		// When a script fires the real change handler.
		const changed = rig.change("provider-b/model-x");
		// Then no PUT occurs and the designation stays selected and locked.
		deepStrictEqual(rig.requests.map(r => r.init?.method ?? "GET"), ["GET"]);
		await changed;
		strictEqual(rig.select.disabled, true); strictEqual(rig.select.value, "provider-b/model-x");
		strictEqual(rig.designated.hidden, false);
	} },
	{ name: "A08 unknown blocks a programmatic change", run: async app => {
		// Given an unproven origin.
		const rig = wire(app); await rig.read(scoped("agent-a", "unknown"));
		rig.select.disabled = false;
		const forged = rig.select.options[0];
		if (!forged) throw new TypeError("unknown_option_missing");
		forged.value = "provider-a/model-y";
		// When a script tries to change it.
		const changed = rig.change("provider-a/model-y");
		// Then no global request escapes.
		strictEqual(rig.requests.length, 1);
		await changed;
		strictEqual(rig.select.disabled, true);
		strictEqual(rig.designated.hidden, true);
	} },
	{ name: "A09 late GET cannot paint another conversation", run: async app => {
		// Given two in-flight scoped reads.
		const rig = wire(app), old = rig.header.loadModels();
		rig.state.current = "agent-b"; const current = rig.header.loadModels();
		(await rig.requestAt(1)).answer({ ...scoped("agent-b"), dedicated: Y }); await current;
		// When the old conversation answers last.
		(await rig.requestAt(0)).answer(scoped("agent-a")); await old;
		// Then the new conversation remains visible.
		strictEqual(rig.select.value, "provider-a/model-y");
		deepStrictEqual(rig.requests.map(r => r.url), ["/api/model?conv=agent-a", "/api/model?conv=agent-b"]);
	} },
	{ name: "A09 older same-conversation GET cannot win", run: async app => {
		// Given two reads of one conversation.
		const rig = wire(app), old = rig.header.loadModels(), fresh = rig.header.loadModels();
		(await rig.requestAt(1)).answer({ ...scoped("agent-a"), dedicated: Y }); await fresh;
		// When the superseded read arrives.
		(await rig.requestAt(0)).answer(scoped("agent-a")); await old;
		// Then the newest read still owns the header.
		strictEqual(rig.select.value, "provider-a/model-y");
	} },
	{ name: "A09 mismatched scoped response cannot unlock", run: async app => {
		// Given a read of agent A answered with agent B.
		const rig = wire(app);
		// When the malformed scope crosses the response boundary.
		await rig.read(scoped("agent-b", "global"));
		// Then no selection is enabled.
		strictEqual(rig.select.disabled, true);
	} },
	{ name: "A10 main event refreshes an agent instead of painting main", run: async app => {
		// Given a dedicated agent on screen.
		const rig = wire(app); await rig.read(scoped("agent-a"));
		// When the actual event entry point receives a main event.
		rig.header.onServerEvent({ type: "model.changed", conv: "*", data: { ...main, current: Y } });
		// Then it requests this agent, never paints Y, and stays locked.
		strictEqual(rig.requests[1]?.url, "/api/model?conv=agent-a");
		strictEqual(rig.select.value, "provider-b/model-x"); strictEqual(rig.select.disabled, true);
		(await rig.requestAt(1)).answer(scoped("agent-a"));
	} },
	{ name: "A12 main retains no-query PUT and exact provider pair", run: async app => {
		// Given the unchanged main API shape.
		const rig = wire(app, "main"); await rig.read(main);
		// When the other provider's identically named ID is selected.
		const changed = rig.change("provider-b/model-x");
		strictEqual(rig.requests.length, 2);
		const put = await rig.requestAt(1);
		put.answer({ ...main, current: B }); await changed;
		// Then the unchanged global endpoint receives the precise pair.
		deepStrictEqual([put.url, put.init?.method, JSON.parse(String(put.init?.body))],
			["/api/model", "PUT", { provider: "provider-b", modelId: "model-x" }]);
		strictEqual(rig.select.value, "provider-b/model-x");
		strictEqual(rig.designated.hidden, true);
		strictEqual(rig.select.getAttribute("aria-describedby"), "model-pending");
	} },
	{ name: "C21-q2 an undesignated agent conversation sends a conversation-scoped PUT", run: async app => {
		// Given an agent conversation that inherits the global model.
		const rig = wire(app); await rig.read(scoped("agent-a", "global"));
		// When its header picks the other provider's identically named model.
		const changed = rig.change("provider-b/model-x");
		const put = await rig.requestAt(1);
		put.answer({ ...scoped("agent-a", "conversation"), current: B, choice: B }); await changed;
		// Then only this conversation is addressed and its own answer paints the header.
		deepStrictEqual([put.url, put.init?.method, JSON.parse(String(put.init?.body))],
			["/api/model?conv=agent-a", "PUT", { provider: "provider-b", modelId: "model-x" }]);
		strictEqual(rig.select.value, "provider-b/model-x"); strictEqual(rig.select.disabled, false);
		strictEqual(rig.requests.length, 2);
	} },
	{ name: "C21-q2 a plain conversation keeps the global PUT", run: async app => {
		// Given a non-agent conversation, outside the per-conversation decision.
		const rig = wire(app, "plain"); await rig.read(scoped("plain", "global"));
		// When its header changes.
		const changed = rig.change("provider-a/model-y");
		const put = await rig.requestAt(1);
		put.answer({ ...main, current: Y });
		const reread = await rig.requestAt(2);
		reread.answer({ ...scoped("plain", "global"), current: Y }); await changed;
		// Then it still uses the unchanged global endpoint and rereads its own scope.
		deepStrictEqual([put.url, put.init?.method, reread.url], ["/api/model", "PUT", "/api/model?conv=plain"]);
	} },
	{ name: "C21-I3 agent.updated rereads the current agent conversation", run: async app => {
		// Given a designated agent on screen.
		const rig = wire(app); await rig.read(scoped("agent-a"));
		// When an agent definition update arrives.
		rig.header.onServerEvent({ type: "agent.updated", conv: "*", data: {} });
		// Then the header rereads this conversation, so a cleared designation unlocks.
		strictEqual(rig.requests[1]?.url, "/api/model?conv=agent-a");
		(await rig.requestAt(1)).answer(scoped("agent-a", "global"));
		await Promise.resolve();
	} },
	{ name: "C21-I4 a stale scoped read is retried once", run: async app => {
		// Given a read that races a session rotation.
		const rig = wire(app), loaded = rig.header.loadModels();
		// When the first answer is stale and the retry succeeds.
		(await rig.requestAt(0)).answer({ error: "stale_model_state" }, 503);
		const retry = await Promise.race([rig.requestAt(1), loaded.then(() => null)]);
		if (retry === null) throw new TypeError("stale_retry_missing");
		retry.answer(scoped("agent-a")); await loaded;
		// Then the header shows the fresh state, not a failure.
		strictEqual(rig.select.value, "provider-b/model-x"); strictEqual(rig.designated.hidden, false);
		deepStrictEqual(rig.requests.map(r => r.url), ["/api/model?conv=agent-a", "/api/model?conv=agent-a"]);
		// And a stale retry is the only retry: the next stale pair ends in a failure, not a third read.
		const again = rig.header.loadModels();
		(await rig.requestAt(2)).answer({ error: "stale_model_state" }, 503);
		(await rig.requestAt(3)).answer({ error: "stale_model_state" }, 503);
		strictEqual(await Promise.race([again.then(() => "settled"), rig.requestAt(4).then(() => "third read")]), "settled");
		strictEqual(rig.select.disabled, true);
	} },
	{ name: "C27 an undesignated agent conversation returns to the global model with a scoped DELETE", run: async app => {
		// Given an agent conversation on its own choice.
		const rig = wire(app); await rig.read({ ...scoped("agent-a", "conversation"), current: B, choice: B });
		strictEqual(rig.select.value, "provider-b/model-x");
		// When its header picks "follow global".
		const changed = rig.change("follow-global");
		const removal = await rig.requestAt(1);
		removal.answer({ ...scoped("agent-a", "global"), current: A, choice: null }); await changed;
		// Then only this conversation's choice is removed and the header shows that it follows global.
		deepStrictEqual([removal.url, removal.init?.method], ["/api/model?conv=agent-a", "DELETE"]);
		deepStrictEqual([rig.select.value, rig.select.disabled, rig.requests.length], ["follow-global", false, 2]);
	} },
	{ name: "C27 follow-global is offered only in undesignated agent conversations", run: async app => {
		// Given headers for an inheriting agent, a designated agent, main and a plain conversation.
		const agent = wire(app), locked = wire(app), home = wire(app, "main"), plain = wire(app, "plain");
		// When each reads its model state.
		await agent.read(scoped("agent-a", "global")); await locked.read(scoped("agent-a"));
		await home.read(main); await plain.read(scoped("plain", "global"));
		// Then only the undesignated agent offers it, selected because it follows global.
		const offered = (rig: ReturnType<typeof wire>) => rig.select.options.some(option => option.value === "follow-global");
		deepStrictEqual([offered(agent), agent.select.value, offered(locked), offered(home), offered(plain)],
			[true, "follow-global", false, false, false]);
	} },
	{ name: "C27 a header without any model keeps the not-started placeholder", run: async app => {
		// Given a plain conversation whose session has not started.
		const rig = wire(app, "plain");
		// When its state has no current model and no choice.
		await rig.read({ ...scoped("plain", "global"), current: null, sessionActive: false });
		// Then the placeholder stays selected instead of an invented model, and the list stays usable (no load failure).
		deepStrictEqual([rig.select.value, rig.select.options[0]?.value, rig.select.disabled], ["", "", false]);
	} },
	{ name: "C27 an unstarted agent conversation scoped to itself without a choice keeps the not-started placeholder", run: async app => {
		// Given an agent conversation whose recorded origin was dedicated, with no designation, no choice and no session.
		const rig = wire(app);
		// When its state is conversation-scoped with no current model and no choice.
		await rig.read({ ...scoped("agent-a", "conversation"), current: null, choice: null, sessionActive: false });
		// Then the not-started placeholder is selected (not a blank list), and follow-global is still offered.
		const placeholder = rig.select.options.find(option => option.value === "");
		deepStrictEqual([rig.select.value, placeholder !== undefined, rig.select.options.some(option => option.value === "follow-global")],
			["", true, true]);
		// The placeholder names why there is no model: a session that has not started reads "not started"; a running session whose
		// model is not known yet reads "unknown".
		const running = wire(app);
		await running.read({ ...scoped("agent-a", "conversation"), current: null, choice: null, sessionActive: true });
		const label = (r: ReturnType<typeof wire>) => JSON.parse(r.select.options.find(option => option.value === "")?.textContent ?? "{}").key;
		deepStrictEqual([label(rig), label(running)], ["model.notStarted", "model.unknown"]);
	} },
	{ name: "C27 a header that follows global or has a model shows no empty placeholder", run: async app => {
		// Given agent conversations that follow global (with and without a known model) and one on its own choice.
		const known = wire(app), unknown = wire(app), chosen = wire(app);
		// When each reads its model state.
		await known.read(scoped("agent-a", "global"));
		await unknown.read({ ...scoped("agent-a", "global"), current: null, choice: null });
		await chosen.read({ ...scoped("agent-a", "conversation"), current: B, choice: B });
		// Then the list holds the follow-global entry and the models only: the empty "not started" entry is for a header
		// with neither a model nor follow-global, so a following or chosen header never offers it.
		const values = (rig: ReturnType<typeof wire>) => rig.select.options.map(option => option.value);
		const listed = ["follow-global", "provider-a/model-x", "provider-a/model-y", "provider-b/model-x"];
		deepStrictEqual([values(known), values(unknown), values(chosen)], [listed, listed, listed]);
		deepStrictEqual([known.select.value, unknown.select.value, chosen.select.value], ["follow-global", "follow-global", "provider-b/model-x"]);
	} },
	{ name: "A11 rejected PUT rereads actual state without cached rollback", run: async app => {
		// Given a change whose engine partially advanced before refusing.
		const rig = wire(app, "main"); await rig.read(main);
		const refresh = rig.requestAt(2), changed = rig.change("provider-b/model-x");
		// When the PUT fails and the real read reports Y, not cached A.
		(await rig.requestAt(1)).answer({ error: "auth_rejected" }, 503);
		const readback = await Promise.race([refresh, changed.then(() => null)]);
		if (readback === null) throw new TypeError("actual_state_readback_missing");
		readback.answer({ ...main, current: Y }); await changed;
		// Then actual Y is displayed, not an invented rollback.
		strictEqual(rig.select.value, "provider-a/model-y");
		strictEqual(rig.requests[2]?.url, "/api/model");
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: 'case "model.changed":', lines: 6 },
	{ file: "web/app.js", anchor: 'const designated = source === "dedicated"', lines: 1 },
	{ file: "web/app.js", anchor: "modelDesignated.hidden = !designated;", lines: 1 },
	{ file: "web/app.js", anchor: "if (load !== modelLoad || conv !== state.current) return;", lines: 1 },
	{ file: "web/app.js", anchor: 'if (modelSelect.disabled || (state.current !== "main"', lines: 1 },
	{ file: "web/app.js", anchor: "const chosen = modelInfo.options.find", lines: 1 },
	{ file: "web/app.js", anchor: "body: JSON.stringify({ provider: chosen.provider, modelId: chosen.id })", lines: 1 },
];
/** Command21 seams: conversation-scoped PUT routing, the unlock condition, agent.updated refresh and the stale retry. */
export const COMMAND21_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "const scopedPut =", lines: 1 },
	{ file: "web/app.js", anchor: "const changeable =", lines: 1 },
	{ file: "web/app.js", anchor: 'case "agent.updated":', lines: 3 },
	{ file: "web/app.js", anchor: 'if (retry && body.error === "stale_model_state")', lines: 1 },
	// Command27 (N5): the follow-global option, its selection and its scoped DELETE.
	{ file: "web/app.js", anchor: "const followable = changeable &&", lines: 2 },
	{ file: "web/app.js", anchor: "if (followable) modelSelect.append", lines: 1 },
	{ file: "web/app.js", anchor: "if (!following && !selected) modelSelect.append", lines: 1 },
	{ file: "web/app.js", anchor: "modelSelect.value = following ? FOLLOW_GLOBAL", lines: 1 },
	{ file: "web/app.js", anchor: "const followGlobal = scopedPut &&", lines: 3 },
	{ file: "web/app.js", anchor: 'followGlobal ? { method: "DELETE" }', lines: 1 },
];
export async function load(_srcDir: string, rootDir: string): Promise<string> {
	return readFileSync(join(rootDir, "web/app.js"), "utf8");
}
