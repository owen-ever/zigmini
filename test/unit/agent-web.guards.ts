import { deepStrictEqual, notStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type * as Agents from "../../web/agents.js";
import { mergeAgentDefinition, parseAgentDefinition } from "../../src/agent/definition.ts";
import { AGENT_FIELDS, registryMetadata, type AgentField } from "../../src/agent/fields.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { GUARDS as T26_WEB_GUARDS, type WebModules } from "./agent-isolation-t26-web.guards.ts";

// Mutation guard tests for the agent web screens (agent-sessions todo 10). They take the modules as a parameter so
// the mutation run can execute them against a mutated copy of web/agents.js or src/hub.ts. node:assert is used so a
// killed mutant does not fail the test.

export interface Modules {
	readonly agents: typeof Agents;
	readonly hub: () => Promise<Pick<typeof import("../../src/hub.ts"), "allowedAgentCommands">>;
	/** The i18n runtime beside the loaded web/agents.js (the same tree). */
	readonly i18n: WebModules["i18n"];
}

const ROOT = join(import.meta.dir, "../..");

const AGENT = { id: "abcdef01", name: "면접관", description: "모의 면접", icon: null, convId: "c1", definitionSha: "sha-1", stale: false };
const CONVS = [
	{ id: "main", title: "main", threadId: null, createdAt: "2026-10-30T00:00:00.000Z", agentId: null },
	{ id: "c1", title: "면접관", threadId: null, createdAt: "2026-10-30T00:00:00.000Z", agentId: "abcdef01" },
];
const SOURCE = "---\n# note\nname: 면접관\ndescription: 모의 면접\ntools:\n  web: true\ncustom: kept\n---\n너는 면접관이다.\n";
/** The registry as the gateway's detail and defaults answers carry it (the same function the API calls). */
const REGISTRY = registryMetadata();
const DETAIL = {
	...AGENT, source: SOURCE, body: "너는 면접관이다.\n", defaultsBody: "", sha: "sha-1", registry: REGISTRY,
	fields: { schema: 1, name: "면접관", description: "모의 면접", skills: ["ulw-research"], tools: { web: true }, notify: false, rules: { gateway: true, install: false }, memory: { maxBytes: 8192 } },
	origins: { name: "agent", description: "agent", tools: "agent", "tools.web": "agent", skills: "defaults", rules: "defaults", "rules.install": "defaults" },
	// defaults.md as the gateway parsed it, carried by every detail answer (the shared layer under the agent's own values, todo 12 fix 2).
	defaultsFields: { skills: ["ulw-research"], rules: { install: false } },
};
/** GET /api/model `options` as the gateway sends them (improvement 348): one id under two providers, and a second model of the first. */
const MODELS = [
	{ provider: "provider-a", id: "model-x", name: "Model X (A)" },
	{ provider: "provider-b", id: "model-x", name: "Model X (B)" },
	{ provider: "provider-a", id: "model-y", name: "Model Y" },
];

function view(current: string, running: string[] = [], busy: string[] = [], pending: string[] = []) {
	return { current, running: new Set(running), busy: (id: string) => busy.includes(id), pending: new Map(pending.map((id) => [id, 1])) };
}

export const GUARDS: readonly Guard<Modules>[] = [
	// Agent isolation todo 26 attempt 2: capabilities() is in this suite's regions, so the todo-26 guards of its tool and skill lines run here too.
	{ name: "todo-26-tool-and-skill-lines-of-the-box", run: async ({ agents, i18n }) => {
		const box = T26_WEB_GUARDS.filter((guard) => /can\/cannot box|counts as usable|skills line/.test(guard.name));
		strictEqual(box.length, 4);
		for (const guard of box) await guard.run({ agents, i18n });
	} },
	// Bug 299: settle reports the last save's answer: true or undefined is saved, false or a rejection is not.
	{ name: "settle-reports-whether-the-last-sync-or-async-save-was-saved", run: async ({ agents: m }) => {
		const answers: unknown[] = [true, undefined, false, Promise.resolve(true), Promise.resolve(undefined), Promise.resolve(false), Promise.reject(new Error("x"))];
		const got: boolean[] = [];
		const unused = m.createDraftSaver<{ draftId: string }>(() => { throw new Error("untouched draft must not save"); });
		strictEqual(await unused.settle("new-draft"), true);
		for (const [index, answer] of answers.entries()) {
			if (answer instanceof Promise) answer.catch(() => {});
			const saver = m.createDraftSaver<{ draftId: string }>(() => answer as boolean, { setTimer: () => 0, clearTimer: () => {} });
			saver.touch({ draftId: `draft-${index}` });
			got.push(await saver.settle(`draft-${index}`));
		}
		deepStrictEqual(got, [true, true, false, true, true, false, false]);
	} },
	{ name: "delete-button-needs-the-exact-current-name", run: ({ agents: m }) => {
		strictEqual(m.deleteEnabled("면접관", "면접관"), true);
		strictEqual(m.deleteEnabled("면접관 ", "면접관"), false);
		strictEqual(m.deleteEnabled("면접", "면접관"), false);
		strictEqual(m.deleteEnabled("", ""), false);
		strictEqual(m.deleteEnabled("x", null), false);
		strictEqual(m.deleteEnabled("x", undefined), false);
	} },
	{ name: "agent-updated-hidden-removes-the-agent-and-its-conversation", run: ({ agents: m }) => {
		const result = m.applyAgentUpdate([AGENT], CONVS, { id: "abcdef01", convId: "c1", hidden: true });
		deepStrictEqual(result.agents, []);
		deepStrictEqual(result.conversations.map((c) => c.id), ["main"]);
		strictEqual(result.removedConv, "c1");
		strictEqual(result.restoredConv, null);
		const untouched = m.applyAgentUpdate([AGENT], CONVS, { hidden: true });
		deepStrictEqual(untouched.agents, [AGENT]);
		deepStrictEqual(untouched.conversations, CONVS);
		strictEqual(untouched.removedConv, null);
		const byAgent = m.applyAgentUpdate([], CONVS, { id: "abcdef01", hidden: true });
		deepStrictEqual(byAgent.conversations.map((c) => c.id), ["main"]);
		strictEqual(byAgent.removedConv, null);
		const byConv = m.applyAgentUpdate([AGENT], [...CONVS, { id: "c9", title: "x", threadId: null, createdAt: "", agentId: null }], { id: "abcdef01", convId: "c9", hidden: true });
		deepStrictEqual(byConv.conversations.map((c) => c.id), ["main"]);
		const other = { ...AGENT, id: "other", convId: "c2" };
		const twoConvs = [...CONVS, { id: "c2", title: "other", threadId: null, createdAt: "", agentId: "other" }];
		const ownConv = m.applyAgentUpdate([AGENT, other], twoConvs, { id: "abcdef01", hidden: true });
		strictEqual(ownConv.removedConv, "c1");
		deepStrictEqual(ownConv.agents, [other]);
		deepStrictEqual(ownConv.conversations.map((c) => c.id), ["main", "c2"]);
		for (const bad of [null, "abcdef01", { name: "x" }, { id: 7, hidden: true }]) deepStrictEqual(m.applyAgentUpdate([AGENT], CONVS, bad), { agents: [AGENT], conversations: CONVS, removedConv: null, restoredConv: null });
	} },
	{ name: "agent-updated-summary-upserts-and-brings-a-missing-conversation-back", run: ({ agents: m }) => {
		const restored = m.applyAgentUpdate([], [CONVS[0]!], { ...AGENT, definitionSha: "sha-2" }, 0);
		deepStrictEqual(restored.agents, [{ ...AGENT, definitionSha: "sha-2" }]);
		strictEqual(restored.restoredConv, "c1");
		strictEqual(restored.removedConv, null);
		deepStrictEqual(restored.conversations[1], { id: "c1", title: "면접관", threadId: null, createdAt: "1970-01-01T00:00:00.000Z", agentId: "abcdef01" });
		const renamed = m.applyAgentUpdate([AGENT], CONVS, { ...AGENT, name: "면접관 2" });
		strictEqual(renamed.restoredConv, null);
		strictEqual(renamed.agents.length, 1);
		strictEqual(renamed.agents[0]!.name, "면접관 2");
		strictEqual(renamed.conversations[1]!.title, "면접관 2");
		strictEqual(renamed.conversations[0]!.title, "main");
		strictEqual(renamed.conversations.length, 2);
	} },
	{ name: "agent-applied-sha-keeps-the-stale-badge-only-while-the-definition-differs", run: ({ agents: m }) => {
		const stale = m.applyAgentApplied([AGENT, { ...AGENT, id: "other", convId: "c2" }], "c1", { sha: "sha-9" });
		strictEqual(stale[0]!.stale, true);
		strictEqual(stale[1]!.stale, false);
		strictEqual(m.applyAgentApplied([{ ...AGENT, stale: true }], "c1", { sha: "sha-1" })[0]!.stale, false);
		deepStrictEqual(m.applyAgentApplied([AGENT], "c1", {}), [AGENT]);
	} },
	{ name: "sidebar-items-are-the-agent-conversations-with-active-running-pending-and-stale", run: ({ agents: m }) => {
		const items = m.sidebarItems(CONVS, [{ ...AGENT, stale: true }], view("c1", ["c1"], [], ["c1"]));
		strictEqual(items.length, 1);
		deepStrictEqual(items[0], { convId: "c1", agentId: "abcdef01", name: "면접관", description: "모의 면접", icon: "면", active: true, running: true, pending: true, stale: true });
		const quiet = m.sidebarItems(CONVS, [{ ...AGENT, icon: "🎯" }], view("main"))[0]!;
		strictEqual(quiet.active, false);
		strictEqual(quiet.running, false);
		strictEqual(quiet.pending, false);
		strictEqual(quiet.stale, false);
		strictEqual(quiet.icon, "🎯");
		strictEqual(m.sidebarItems(CONVS, [AGENT], view("main", [], ["c1"]))[0]!.running, true);
		strictEqual(m.sidebarItems(CONVS, [], view("main"))[0]!.name, "면접관");
	} },
	{ name: "header-view-names-the-agent-with-its-icon-and-badge-and-nothing-for-main", run: ({ agents: m }) => {
		deepStrictEqual(m.headerView(CONVS[1], [{ ...AGENT, stale: true, icon: "🎯" }]), { agent: true, agentId: "abcdef01", name: "면접관", icon: "🎯", stale: true, staleReason: null });
		deepStrictEqual(m.headerView(CONVS[1], [AGENT]), { agent: true, agentId: "abcdef01", name: "면접관", icon: "면", stale: false, staleReason: null });
		deepStrictEqual(m.headerView(CONVS[0], [AGENT]), { agent: false, icon: "", name: "", stale: false, staleReason: null, agentId: null });
		strictEqual(m.headerView(null, [AGENT]).agent, false);
	} },
	{ name: "stale-definition-is-a-status-text-and-the-new-session-button-applies-it", run: ({ agents: m }) => {
		// Bug 283 (agent-ux todo 20): the header says the state; the new-session button carries the action and asks with its own question.
		const normal = { shown: false, textKey: null, attention: false, labelKey: "head.newSession", confirmKey: "head.newSession.confirm" };
		const apply = { shown: true, textKey: "agent.stale.changed", attention: true, labelKey: "head.newSession.apply", confirmKey: "head.newSession.confirm.apply" };
		deepStrictEqual(m.staleNotice(m.headerView(CONVS[1], [{ ...AGENT, stale: true }])), apply);
		deepStrictEqual(m.staleNotice(m.headerView(CONVS[1], [{ ...AGENT, stale: true, staleReason: "unknown" }])), { ...apply, textKey: "agent.stale.unknown" });
		deepStrictEqual(m.staleNotice(m.headerView(CONVS[1], [AGENT])), normal);
		deepStrictEqual(m.staleNotice(m.headerView(CONVS[1], [{ ...AGENT, stale: false, staleReason: "unknown" }])), normal);
		deepStrictEqual(m.staleNotice(m.headerView(CONVS[0], [{ ...AGENT, stale: true }])), normal);
		deepStrictEqual(m.staleNotice(m.headerView(null, [{ ...AGENT, stale: true }])), normal);
		// The header carries the reason only while stale and only the one the gateway names; an applied sha ends the unknown state.
		strictEqual(m.headerView(CONVS[1], [{ ...AGENT, stale: true, staleReason: "unknown" }]).staleReason, "unknown");
		strictEqual(m.headerView(CONVS[1], [{ ...AGENT, stale: true, staleReason: "other" }]).staleReason, null);
		strictEqual(m.headerView(CONVS[1], [{ ...AGENT, stale: false, staleReason: "unknown" }]).staleReason, null);
		const applied = m.applyAgentApplied([{ ...AGENT, stale: true, staleReason: "unknown" }, { ...AGENT, id: "other", convId: "c2", stale: true, staleReason: "unknown" }], "c1", { sha: "sha-9" });
		deepStrictEqual([applied[0]!.stale, "staleReason" in applied[0]!, applied[1]!.staleReason], [true, false, "unknown"]);
		strictEqual("staleReason" in m.applyAgentApplied([{ ...AGENT, stale: true, staleReason: "unknown" }], "c1", { sha: "sha-1" })[0]!, false);
	} },
	{ name: "agent-conversation-speaker-is-the-agent-with-its-text-icon-while-main-keeps-its-own-name-and-picture", run: ({ agents: m }) => {
		// bug 284: bubbles, reference labels and the sidebar profile follow the open conversation's speaker.
		const main = { name: "지그", iconUrl: "/api/profile/icon?v=1" };
		deepStrictEqual(m.speakerView(CONVS[1], [{ ...AGENT, icon: "🎯" }], main), { agent: true, agentId: "abcdef01", name: "면접관", icon: "🎯", iconUrl: null });
		deepStrictEqual(m.speakerView(CONVS[1], [AGENT], main), { agent: true, agentId: "abcdef01", name: "면접관", icon: "면", iconUrl: null });
		deepStrictEqual(m.speakerView(CONVS[1], [{ ...AGENT, icon: " " }], main).icon, "면");
		deepStrictEqual(m.speakerView(CONVS[1], [], main), { agent: true, agentId: "abcdef01", name: "면접관", icon: "면", iconUrl: null });
		deepStrictEqual(m.speakerView(CONVS[0], [AGENT], main), { agent: false, agentId: null, name: "지그", icon: null, iconUrl: "/api/profile/icon?v=1" });
		deepStrictEqual(m.speakerView(null, [AGENT], main), { agent: false, agentId: null, name: "지그", icon: null, iconUrl: "/api/profile/icon?v=1" });
		deepStrictEqual(m.speakerView(undefined, [AGENT], { name: "Zig" }), { agent: false, agentId: null, name: "Zig", icon: null, iconUrl: null });
		strictEqual(m.speakerView(CONVS[1], [{ ...AGENT, name: "면접관 2" }], main).name, "면접관 2");
		strictEqual(m.speakerView(CONVS[0], [{ ...AGENT, name: "면접관 2" }], main).name, "지그");
		// A list that arrives later (deferred load or a reconnect refresh) wins over the conversation title the rows were painted with.
		deepStrictEqual(m.speakerView(CONVS[1], [{ ...AGENT, name: "면접관 2", icon: "🎯" }], main), { agent: true, agentId: "abcdef01", name: "면접관 2", icon: "🎯", iconUrl: null });
		deepStrictEqual(m.speakerView(CONVS[1], [{ ...AGENT, id: "other001", name: "다른 에이전트", icon: "🤖" }], main), { agent: true, agentId: "abcdef01", name: "면접관", icon: "면", iconUrl: null });
	} },
	{ name: "editor-rows-label-every-value-with-its-origin-and-offer-clearing-only-for-own-optional-values", run: ({ agents: m }) => {
		const rows = m.editorRows(m.editorState(DETAIL, "agent"));
		const field = (name: string) => {
			const row = rows.find((r) => r.kind === "field" && r.name === name);
			if (!row || row.kind !== "field") throw new Error(`row ${name} missing`);
			return row;
		};
		strictEqual(field("name").origin, "agent");
		strictEqual(field("name").clearable, false);
		strictEqual(field("tools.web").origin, "agent");
		strictEqual(field("tools.web").clearable, true);
		strictEqual(field("tools.web").value, true);
		strictEqual(field("skills").origin, "defaults");
		deepStrictEqual(field("skills").value, ["ulw-research"]);
		strictEqual(field("rules.install").origin, "defaults");
		strictEqual(field("rules.gateway").origin, "package");
		strictEqual(field("notify").origin, "package");
		strictEqual(field("icon").origin, "none");
		strictEqual(field("icon").value, null);
		strictEqual(rows.some((r) => r.kind === "field" && (r.name === "tools.bash" || r.name === "tools.eval")), false);
		// The model pair is one field (improvement 348), so the groups are the other keyed objects.
		strictEqual(rows.filter((r) => r.kind === "group").map((r) => r.name).join(","), "collaboration,tools,rules,memory");
		deepStrictEqual([field("memory.maxBytes").min, field("memory.maxBytes").max, "min" in field("name"), "max" in field("name")], [0, 32768, false, false]);
		deepStrictEqual(field("thinking").options, m.THINKING_LEVELS);
		strictEqual(rows.every((r) => r.kind !== "field" || r.unparsed === false), true);
		const anchored = m.editorState({ ...DETAIL, source: "---\nname: &a 면접관\ndescription: d\n---\n" }, "agent");
		const unparsedOf = (state: ReturnType<typeof m.editorState>, name: string) => {
			const row = m.editorRows(state).find((r) => r.kind === "field" && r.name === name);
			return row && row.kind === "field" ? row.unparsed : null;
		};
		strictEqual(unparsedOf(anchored, "name"), true);
		strictEqual(unparsedOf(m.setField(anchored, "name", "면접관"), "name"), false);
		strictEqual(unparsedOf(anchored, "description"), false);
		const defaults = m.editorRows(m.editorState({ source: "---\nskills: [a]\n---\n", registry: REGISTRY }, "defaults"));
		strictEqual(defaults.some((r) => r.name === "name" || r.name === "description"), false);
		const skills = defaults.find((r) => r.name === "skills");
		ok(skills && skills.kind === "field" && skills.origin === "defaults" && skills.clearable === true);
		const notify = defaults.find((r) => r.name === "notify");
		ok(notify && notify.kind === "field" && notify.origin === "package" && notify.value === false);
	} },
	{ name: "editor-rows-follow-the-registry-the-gateway-sent-so-a-new-registry-row-renders-without-a-web-change", run: ({ agents: m }) => {
		const added: AgentField[] = [
			{ name: "greeting", type: "string", default: "안녕", required: false, merge: "replace", applies: "extension", widget: "text", forbidden: false },
			{ name: "limits", type: "object", default: {}, required: false, merge: "keys", applies: "extension", widget: "group", forbidden: false },
			{ name: "limits.turns", type: "integer", default: 20, required: false, merge: "replace", applies: "extension", widget: "number", forbidden: false },
			{ name: "limits.raw", type: "boolean", default: undefined, required: false, merge: "replace", applies: "extension", widget: "toggle", forbidden: true },
		];
		const registry = registryMetadata([...AGENT_FIELDS, ...added]);
		const fields = m.editorFields(registry);
		strictEqual(fields.length, registry.length);
		deepStrictEqual(fields.map((f) => f.name), registry.map((f) => f.name));
		deepStrictEqual(fields.find((f) => f.name === "greeting"), { ...added[0]!, label: "greeting", help: "" });
		deepStrictEqual([fields.find((f) => f.name === "name")?.label, fields.find((f) => f.name === "thinking")?.options], ["이름", m.THINKING_LEVELS]);
		deepStrictEqual(m.editorFields(undefined), []);
		deepStrictEqual(m.topLevelKeys(registry), ["schema", "name", "description", "icon", "model", "thinking", "skills", "collaboration", "tools", "notify", "rules", "memory", "greeting", "limits"]);
		deepStrictEqual(m.packageDefaults(registry), { schema: 1, skills: [], collaboration: { targets: [] }, tools: { web: false }, notify: false, rules: { gateway: true, install: true }, memory: { maxBytes: 8192 }, greeting: "안녕", limits: { turns: 20 } });
		const source = "---\nname: 면접관\ndescription: d\nlimits:\n  turns: 3\n---\nbody\n";
		const state = m.editorState({ ...DETAIL, source, registry, fields: { ...DETAIL.fields, greeting: "안녕", limits: { turns: 3 } }, origins: { name: "agent", description: "agent", limits: "agent", "limits.turns": "agent" } }, "agent");
		strictEqual(state.unknownRaw, "");
		const rows = m.editorRows(state);
		// Every row but the hidden ones: the schema row, and the model pair's children drawn by the model row itself (improvement 348).
		deepStrictEqual(rows.map((r) => r.name), registry.filter((f) => !["schema", "model.provider", "model.modelId"].includes(f.name)).map((f) => f.name));
		deepStrictEqual(rows.find((r) => r.name === "limits.raw"), { kind: "forbidden", name: "limits.raw", label: "limits.raw", help: "" });
		deepStrictEqual(rows.find((r) => r.name === "greeting"), { kind: "field", name: "greeting", label: "greeting", help: "", widget: "text", type: "string", required: false, value: "안녕", own: false, origin: "package", originLabel: "패키지 기본값", clearable: false, unparsed: false });
		deepStrictEqual(rows.find((r) => r.name === "limits"), { kind: "group", name: "limits", label: "limits", help: "" });
		const turns = rows.find((r) => r.name === "limits.turns");
		if (!turns || turns.kind !== "field") throw new Error("limits.turns row missing");
		deepStrictEqual([turns.widget, turns.value, turns.own, turns.origin, turns.clearable], ["number", 3, true, "agent", true]);
		deepStrictEqual(m.widgetValue(turns, " 7 "), { value: 7 });
		const edited = m.setField(m.setField(state, "greeting", "hi"), "limits.turns", 7);
		strictEqual(m.composeSource(edited), "---\nname: 면접관\ndescription: d\ngreeting: hi\nlimits:\n  turns: 7\n---\nbody\n");
		strictEqual(m.composeSource(m.clearField(state, "limits.turns")), "---\nname: 면접관\ndescription: d\n---\nbody\n");
		deepStrictEqual(m.validateEditor(m.setField(state, "limits.raw", true)).map((e) => e.name), ["limits.raw"]);
		deepStrictEqual(m.validateEditor(state), []);
		// The gateway's registry, not a web constant, decides what is a field: without the added rows the same key stays raw YAML.
		const plain = m.editorState({ ...DETAIL, source }, "agent");
		strictEqual(plain.unknownRaw, "limits:\n  turns: 3\n");
		strictEqual(m.editorRows(plain).some((r) => r.name === "limits" || r.name === "limits.turns" || r.name === "greeting"), false);
		strictEqual(m.composeSource(plain), source);
		// A new agent and the defaults editor draw from the same registry; a required added row is hidden from defaults.
		const required = registryMetadata([...AGENT_FIELDS, { ...added[0]!, name: "title", default: undefined, required: true }]);
		strictEqual(m.editorRows(m.editorState({ registry: required }, "new")).some((r) => r.name === "title"), true);
		strictEqual(m.editorRows(m.editorState({ source: "---\n---\n", registry: required }, "defaults")).some((r) => r.name === "title"), false);
	} },
	{ name: "hidden-registry-rows-are-left-out-while-forbidden-rows-are-drawn-read-only-with-their-reason", run: ({ agents: m }) => {
		// agent-ux todo 8: schema is hidden by the web's own presentation, so an old gateway answer without `hidden` hides it too.
		// The old-server registry is explicit fixture metadata: the current registry with any `hidden` flag stripped.
		const oldServerRegistry = REGISTRY.map((f) => { const { hidden: _hidden, ...rest } = f as AgentField & { hidden?: boolean }; return rest; });
		strictEqual(oldServerRegistry.some((f) => "hidden" in f), false);
		const source = "---\nschema: 1\nname: 면접관\ndescription: d\n---\nbody\n";
		const detail = { ...DETAIL, registry: oldServerRegistry, source, fields: { schema: 1, name: "면접관", description: "d" }, origins: { name: "agent", description: "agent", schema: "agent" } };
		const plain = m.editorState(detail, "agent");
		const rows = m.editorRows(plain);
		strictEqual(rows.some((r) => r.name === "schema"), false);
		strictEqual(rows.filter((r) => r.name === "name").length, 1);
		// A row the gateway marks hidden is left out of every editor; `hidden: false` draws it.
		const extra = (hidden: boolean) => [...REGISTRY, { name: "internal", type: "string" as const, default: "x", required: false, merge: "replace" as const, applies: "gateway" as const, widget: "text" as const, forbidden: false, hidden }];
		strictEqual(m.editorRows(m.editorState({ ...detail, registry: extra(true) }, "agent")).some((r) => r.name === "internal"), false);
		strictEqual(m.editorRows(m.editorState({ registry: extra(true) }, "new")).some((r) => r.name === "internal"), false);
		strictEqual(m.editorRows(m.editorState({ source: "---\n---\n", registry: extra(true) }, "defaults")).some((r) => r.name === "internal"), false);
		strictEqual(m.editorRows(m.editorState({ ...detail, registry: extra(false) }, "agent")).some((r) => r.kind === "field" && r.name === "internal"), true);
		// The hidden value survives saving, untouched and after another edit.
		strictEqual(m.composeSource(plain), source);
		strictEqual(m.composeSource(m.setField(plain, "description", "e")), "---\nschema: 1\nname: 면접관\ndescription: e\n---\nbody\n");
		// The prohibited tools are read-only rows right after tools.web, with the visible reason, in every editor kind.
		const reason = "금지 이유: 셸과 코드 실행은 지식 폴더 경로 검사를 우회합니다. 이 에이전트는 명령 실행, 프로그램 설치, 지식 폴더 밖 파일 읽기·쓰기를 할 수 없습니다.";
		const names = rows.map((r) => r.name);
		strictEqual(names.indexOf("tools.bash"), names.indexOf("tools.web") + 1);
		strictEqual(names.indexOf("tools.eval"), names.indexOf("tools.bash") + 1);
		deepStrictEqual(rows.find((r) => r.name === "tools.bash"), { kind: "forbidden", name: "tools.bash", label: "셸 (금지)", help: reason });
		deepStrictEqual(rows.find((r) => r.name === "tools.eval"), { kind: "forbidden", name: "tools.eval", label: "코드 실행 (금지)", help: reason });
		for (const state of [m.editorState({ registry: REGISTRY }, "new"), m.editorState({ source: "---\n---\n", registry: REGISTRY }, "defaults")]) {
			deepStrictEqual(m.editorRows(state).filter((r) => r.kind === "forbidden").map((r) => r.name), ["tools.bash", "tools.eval"]);
		}
		strictEqual(rows.filter((r) => r.kind === "forbidden").length, 2);
		strictEqual(rows.some((r) => r.kind === "field" && (r.name === "tools.bash" || r.name === "tools.eval")), false);
	} },
	{ name: "saved-skills-that-are-not-installed-stay-checked-and-marked-and-a-failed-list-keeps-the-saved-values", run: ({ agents: m }) => {
		// agent-ux todo 10: the check list comes from the installed skill commands; a saved name outside it is kept at the top.
		const commands = [{ name: "skill:b", description: "B", source: "skill" }, { name: "a", description: "", source: "skill" }, { name: "skill:a", description: "dup", source: "skill" }, { name: "x", description: "", source: "extension" }];
		const loaded = m.skillOptions(commands, ["zzz", "skill:b", "zzz"]);
		strictEqual(loaded.loaded, true);
		deepStrictEqual(loaded.options, [
			{ name: "zzz", checked: true, installed: false, description: "" },
			{ name: "a", checked: false, installed: true, description: "" },
			{ name: "b", checked: true, installed: true, description: "B" },
		]);
		deepStrictEqual(m.skillOptions(commands, []).options.map((o) => o.checked), [false, false]);
		deepStrictEqual(m.skillOptions([], ["only"]), { loaded: true, options: [{ name: "only", checked: true, installed: false, description: "" }] });
		deepStrictEqual(m.skillOptions(null, ["a", " ", "a"]), { loaded: false, options: [{ name: "a", checked: true, installed: null, description: "" }] });
		deepStrictEqual(m.skillOptions(undefined, null), { loaded: false, options: [] });
		deepStrictEqual(m.skillOptions([{ name: "skill:a", source: "skill" }], ["skill:a"]).options, [{ name: "a", checked: true, installed: true, description: "" }]);
		// The widget keeps an array as the de-duplicated trimmed list, in order; the composed source carries the not-installed name.
		const field = m.editorFields(REGISTRY).find((f) => f.name === "skills");
		if (!field) throw new Error("skills field missing");
		deepStrictEqual(m.widgetValue(field, ["zzz", " b ", "zzz", ""]), { value: ["zzz", "b"] });
		deepStrictEqual(m.widgetValue(field, []), { value: [] });
		const state = m.setField(m.editorState(DETAIL, "agent"), "skills", ["zzz", "b"]);
		ok(m.composeSource(state).includes("skills: [zzz, b]\n"));
	} },
	{ name: "the-create-request-carries-the-draft-id-and-no-other-save-does", run: async ({ agents: m }) => {
		// agent-ux todo 11: POST /api/agents with draftId makes the gateway archive the draft; PUT of an agent or the defaults never sends one.
		const fresh = m.editorState({ registry: REGISTRY, draftId: "abcdefghijkl" }, "new");
		strictEqual(fresh.draftId, "abcdefghijkl");
		const named = m.setField(m.setField(fresh, "name", "면접관"), "description", "d");
		const request = m.saveRequest(named);
		deepStrictEqual([request.method, request.path], ["POST", "/api/agents"]);
		deepStrictEqual(JSON.parse(request.body ?? "{}"), { source: m.composeSource(named), draftId: "abcdefghijkl" });
		deepStrictEqual(Object.keys(JSON.parse(m.saveRequest(m.editorState({ registry: REGISTRY }, "new")).body ?? "{}")), ["source"]);
		// Only a non-empty string id is sent; a create keeps POST whatever the kind says when there is no id, and never PUTs a new agent that carries one.
		deepStrictEqual(Object.keys(JSON.parse(m.saveRequest({ ...named, draftId: "" }).body ?? "{}")), ["source"]);
		deepStrictEqual(Object.keys(JSON.parse(m.saveRequest({ ...named, draftId: 12 } as never).body ?? "{}")), ["source"]);
		strictEqual(m.saveRequest({ ...named, id: "abcdef01" }).method, "POST");
		strictEqual(m.saveRequest({ ...m.editorState(DETAIL, "agent"), id: null }).method, "POST");
		strictEqual(m.editorState({ registry: REGISTRY }, "new").draftId, null);
		strictEqual(m.editorState({ registry: REGISTRY, draftId: 12 } as never, "new").draftId, null);
		strictEqual(m.editorState({ ...DETAIL, draftId: "abcdefghijkl" } as never, "agent").draftId, null);
		const agentState = m.editorState(DETAIL, "agent");
		deepStrictEqual(m.saveRequest(agentState), { method: "PUT", path: "/api/agents/abcdef01", headers: { "content-type": "application/json" }, body: JSON.stringify({ source: m.composeSource(agentState) }) });
		const defaultsState = m.editorState({ source: "---\n---\n", registry: REGISTRY, draftId: "abcdefghijkl" } as never, "defaults");
		deepStrictEqual(m.saveRequest(defaultsState), { method: "PUT", path: "/api/agents/defaults", headers: { "content-type": "application/json" }, body: JSON.stringify({ source: m.composeSource(defaultsState) }) });
		// The list rows keep a string id only; a missing or empty name is null and a missing time is "" (gateway order kept).
		deepStrictEqual(m.draftRows([{ id: "abcdefghijkl", name: null, updatedAt: "2026-11-05T03:12:00.000Z" }, { id: 7, name: "x", updatedAt: "t" }, { id: "mnopqrstuvwx", name: "면접관", updatedAt: 3 }, { id: "zzzzzzzzzzzz", name: "" }, null]), [
			{ id: "abcdefghijkl", name: null, updatedAt: "2026-11-05T03:12:00.000Z" }, { id: "mnopqrstuvwx", name: "면접관", updatedAt: "" }, { id: "zzzzzzzzzzzz", name: null, updatedAt: "" },
		]);
		deepStrictEqual(m.draftRows(null), []);
		deepStrictEqual(m.draftRows({ id: "abcdefghijkl" }), []);
		deepStrictEqual(m.draftLoadRequest("abcdefghijkl"), { method: "GET", path: "/api/agents/drafts/abcdefghijkl" });
		deepStrictEqual(m.discardDraftRequest("abcdefghijkl"), { method: "DELETE", path: "/api/agents/drafts/abcdefghijkl" });
		// The autosave request is a PUT of the composed source with the file names and sizes, never validated here.
		const put = m.draftRequest(fresh, [{ name: "a.pdf", size: 3 }]);
		deepStrictEqual([put.method, put.path], ["PUT", "/api/agents/drafts/abcdefghijkl"]);
		deepStrictEqual(JSON.parse(put.body ?? "{}"), { source: m.composeSource(fresh), kind: "new", files: [{ name: "a.pdf", size: 3 }] });
		// The debounce fires once per quiet period with the latest state, and only when its own timer fires.
		const timers: { fn: () => void; cleared: boolean }[] = [];
		const saved: string[] = [];
		const draft = (text: string) => ({ draftId: "abcdefghijkl", text });
		const autosave = m.createDraftSaver<{ draftId: string; text: string }>((state) => { saved.push(state.text); }, { delayMs: 1500, setTimer: (fn, ms) => { strictEqual(ms, 1500); timers.push({ fn, cleared: false }); return timers.length - 1; }, clearTimer: (handle) => { timers[handle as number]!.cleared = true; } });
		autosave.touch(draft("a"));
		autosave.touch(draft("b"));
		strictEqual(autosave.pending, true);
		deepStrictEqual(timers.map((timer) => timer.cleared), [true, false]);
		if (!timers[0]!.cleared) timers[0]!.fn();
		timers[1]!.fn();
		deepStrictEqual(saved, ["b"]);
		strictEqual(autosave.pending, false);
		strictEqual(autosave.flush(), false);
		autosave.touch(draft("c"));
		strictEqual(autosave.flush(), true);
		strictEqual(timers[2]!.cleared, true);
		// settle(draftId) saves what waits for that draft now (todo 18 fix 2); another draft's timer keeps running.
		autosave.touch(draft("d"));
		autosave.touch({ draftId: "zzzzzzzzzzzz", text: "z" });
		await autosave.settle("abcdefghijkl");
		// a: cleared by b's touch; b: fired; c: cleared by flush; d: cleared by settle; z: still running.
		deepStrictEqual(timers.map((timer) => timer.cleared), [true, false, true, true, false]);
		deepStrictEqual(saved, ["b", "c", "d"]);
		timers[4]!.fn();
		deepStrictEqual(saved, ["b", "c", "d", "z"]);
	} },
	{ name: "draft-saver-keeps-each-draft-in-order-when-a-finished-draft-is-touched-again-and-under-a-reentrant-save", run: async ({ agents: m }) => {
		// Todo 21 gate review (GATE_EQ_ORDER, GATE_EQ_REENTRANT): a draft whose saves all finished keeps its own order when it is
		// touched again after another draft, and a save callback that touches and flushes its own draft while its request is
		// out never lets a third state pass the second one on the wire.
		type Draft = { draftId: string; text: string };
		const A = (text: string): Draft => ({ draftId: "aaaaaaaaaaaa", text });
		const B = (text: string): Draft => ({ draftId: "bbbbbbbbbbbb", text });
		const scheduler = () => {
			const timers = new Map<number, () => void>();
			let next = 0;
			return { delayMs: 1500, setTimer: (fn: () => void) => { timers.set(++next, fn); return next; }, clearTimer: (handle: unknown) => { timers.delete(handle as number); } };
		};
		const saved: string[] = [];
		const order = m.createDraftSaver<Draft>((state) => { saved.push(`${state.draftId[0]}:${state.text}`); }, scheduler());
		order.touch(A("1"));
		order.flush();
		order.touch(B("1"));
		order.touch(A("2"));
		order.flush();
		deepStrictEqual([saved.filter((entry) => entry.startsWith("a")), saved.filter((entry) => entry.startsWith("b")), saved.length], [["a:1", "a:2"], ["b:1"], 3]);
		deepStrictEqual([order.pending, order.latest("aaaaaaaaaaaa")?.text], [false, "2"]);
		const held = Promise.withResolvers<void>();
		const sent: string[] = [];
		let saver: ReturnType<typeof m.createDraftSaver<Draft>> | null = null;
		saver = m.createDraftSaver<Draft>((state) => {
			sent.push(state.text);
			if (state.text === "1") {
				saver!.touch(A("2"));
				saver!.flush();
				return undefined;
			}
			return state.text === "2" ? held.promise : undefined;
		}, scheduler());
		saver.touch(A("1"));
		saver.flush();
		saver.touch(A("3"));
		saver.flush();
		deepStrictEqual([sent, saver.pending], [["1", "2"], true]);
		held.resolve();
		await saver.idle;
		await saver.settle("aaaaaaaaaaaa");
		deepStrictEqual([sent, saver.pending], [["1", "2", "3"], false]);
	} },
	{ name: "draft-saver-keeps-one-request-per-draft-on-the-wire-and-never-drops-a-due-state", run: async ({ agents: m }) => {
		// agent-ux todo 11 fix (B1/B2) and todo 18 fix 2 (T18-B2): deferred answers give the ordering; one request per draft on the wire; a due state
		// (its quiet period ended, or flushed) goes out in order whatever is touched afterwards; settle(draftId) resolves only once that draft's wire is clear.
		type Draft = { draftId: string; text: string };
		const A = (text: string): Draft => ({ draftId: "aaaaaaaaaaaa", text });
		const B = (text: string): Draft => ({ draftId: "bbbbbbbbbbbb", text });
		const timers: { fn: () => void; cleared: boolean }[] = [];
		const fire = () => { for (const timer of timers.filter((timer) => !timer.cleared)) { timer.cleared = true; timer.fn(); } };
		const wire: { state: Draft; resolve: () => void; reject: (error: Error) => void }[] = [];
		const states = () => wire.map((request) => `${request.state.draftId[0]}:${request.state.text}`);
		const saver = m.createDraftSaver<Draft>((state) => new Promise<void>((resolve, reject) => { wire.push({ state, resolve, reject }); }), {
			delayMs: 1500, setTimer: (fn) => { timers.push({ fn, cleared: false }); return timers.length - 1; }, clearTimer: (handle) => { timers[handle as number]!.cleared = true; },
		});
		strictEqual(saver.pending, false);
		saver.touch(A("1"));
		fire();
		saver.touch(A("2"));
		fire();
		deepStrictEqual(states(), ["a:1"]);
		strictEqual(saver.pending, true);
		wire[0]!.resolve();
		await saver.idle;
		deepStrictEqual(states(), ["a:1", "a:2"]);
		strictEqual(saver.pending, false);
		wire[1]!.reject(new Error("refused"));
		await saver.idle;
		// A change while the quiet period runs restarts it: only the newest goes out, after its own timer.
		saver.touch(A("3"));
		saver.touch(A("4"));
		fire();
		deepStrictEqual(states(), ["a:1", "a:2", "a:4"]);
		// Two due states behind the wire go out in order; another draft's touch and timer do not drop them and run on their own wire.
		saver.touch(A("5"));
		fire();
		saver.touch(A("6"));
		strictEqual(saver.flush(), true);
		saver.touch(B("1"));
		strictEqual(saver.pending, true);
		wire[2]!.resolve();
		await saver.idle;
		deepStrictEqual(states(), ["a:1", "a:2", "a:4", "a:5"]);
		wire[3]!.resolve();
		await saver.idle;
		deepStrictEqual(states(), ["a:1", "a:2", "a:4", "a:5", "a:6"]);
		fire();
		deepStrictEqual(states(), ["a:1", "a:2", "a:4", "a:5", "a:6", "b:1"]);
		wire[4]!.resolve();
		wire[5]!.resolve();
		await saver.idle;
		strictEqual(saver.pending, false);
		// settle(draftId): the waiting state of that draft goes out now and settle resolves once its wire is clear; an unknown id resolves at once.
		saver.touch(A("7"));
		let settled = false;
		const settling = saver.settle("aaaaaaaaaaaa").then(() => { settled = true; });
		deepStrictEqual(states(), ["a:1", "a:2", "a:4", "a:5", "a:6", "b:1", "a:7"]);
		await Promise.resolve();
		strictEqual(settled, false);
		wire[6]!.resolve();
		await settling;
		strictEqual(saver.pending, false);
		strictEqual(await saver.settle("nobody"), true);
		// latest(draftId) is the newest state this page holds for a draft, sent or not; an unknown draft has none (todo 18 fix 4).
		deepStrictEqual([saver.latest("aaaaaaaaaaaa")?.text, saver.latest("bbbbbbbbbbbb")?.text, saver.latest("nobody")], ["7", "1", null]);
		saver.touch(A("8"));
		strictEqual(saver.latest("aaaaaaaaaaaa")?.text, "8");
		strictEqual(saver.flush(), true);
		wire[7]!.resolve();
		await saver.idle;
		// A sync save never holds a wire: due states go out at once, in order.
		const sent: string[] = [];
		const plainTimers: (() => void)[] = [];
		const sync = m.createDraftSaver<Draft>((state) => { sent.push(state.text); }, { delayMs: 1500, setTimer: (fn) => plainTimers.push(fn) - 1, clearTimer: () => {} });
		sync.touch(A("x"));
		plainTimers[0]!();
		sync.touch(B("y"));
		strictEqual(sync.flush(), true);
		deepStrictEqual(sent, ["x", "y"]);
		strictEqual(sync.pending, false);
	} },
	{ name: "preview-requester-is-owned-by-one-editor-and-discard-drops-what-waits", run: async ({ agents: m }) => {
		// agent-ux todo 18 fix 2 (T18-B3): one request on the wire, the latest state after it; discard() drops waiting and flushed states and moves the
		// owner token on, so the caller can ignore an answer of an earlier owner; the next editor's request carries the new token.
		type Text = { text: string };
		const timers: { fn: () => void; cleared: boolean }[] = [];
		const fire = () => { for (const timer of timers.filter((timer) => !timer.cleared)) { timer.cleared = true; timer.fn(); } };
		const requests: { text: string; token: number; resolve: () => void }[] = [];
		const sent = () => requests.map((request) => `${request.text}@${request.token}`);
		const preview = m.createPreviewRequester<Text>((state, token) => new Promise<void>((resolve) => { requests.push({ text: state.text, token, resolve }); }), {
			delayMs: 300, setTimer: (fn, ms) => { strictEqual(ms, 300); timers.push({ fn, cleared: false }); return timers.length - 1; }, clearTimer: (handle) => { timers[handle as number]!.cleared = true; },
		});
		const first = preview.token;
		// A fresh requester waits for nothing (mutation seed 1441147002) and owns its first token.
		deepStrictEqual([preview.pending, preview.owns(first), preview.flush()], [false, true, false]);
		preview.touch({ text: "s1" });
		preview.touch({ text: "s2" });
		strictEqual(preview.pending, true);
		fire();
		deepStrictEqual(sent(), [`s2@${first}`]);
		preview.touch({ text: "s3" });
		fire();
		strictEqual(preview.pending, true);
		requests[0]!.resolve();
		await preview.idle;
		deepStrictEqual(sent(), [`s2@${first}`, `s3@${first}`]);
		strictEqual(preview.pending, false);
		// Discard while a request is on the wire and a flushed state waits behind it: the flushed state never goes out, the token moves on.
		preview.touch({ text: "s4" });
		strictEqual(preview.flush(), true);
		preview.discard();
		strictEqual(preview.pending, false);
		deepStrictEqual([preview.owns(first), preview.owns(first + 1), preview.token], [false, true, first + 1]);
		preview.touch({ text: "c1" });
		strictEqual(preview.flush(), true);
		requests[1]!.resolve();
		await preview.idle;
		deepStrictEqual(sent(), [`s2@${first}`, `s3@${first}`, `c1@${first + 1}`]);
		// Discard with a timer running clears it; flush with nothing waiting does nothing.
		preview.touch({ text: "c2" });
		preview.discard();
		strictEqual(timers.at(-1)!.cleared, true);
		strictEqual(preview.flush(), false);
		requests[2]!.resolve();
		await preview.idle;
		deepStrictEqual([sent().length, preview.pending, preview.token], [3, false, first + 2]);
		// Work 63902443 (bug 607 sweep): a touch while a state waits behind the wire starts a new quiet period, so the end of
		// the request on the wire sends nothing and the newest state goes out when that period ends.
		const next = first + 2;
		preview.touch({ text: "d1" });
		fire();
		preview.touch({ text: "d2" });
		fire();
		preview.touch({ text: "d3" });
		requests[3]!.resolve();
		await preview.idle;
		deepStrictEqual([sent().slice(3), preview.pending], [[`d1@${next}`], true]);
		fire();
		deepStrictEqual(sent().slice(3), [`d1@${next}`, `d3@${next}`]);
	} },
	{ name: "web-research-moves-between-can-and-cannot-with-the-switch-and-no-skills-is-said-so", run: ({ agents: m }) => {
		// agent-ux todo 12: the box is computed from the merged values; web off lists web research under cannot.
		// Agent isolation todo 26: the tool lines come from the permission list; a legacy agent keeps its pre-294 tools, web only with the switch.
		const legacy = { mode: "legacy", blocked: false, granted: [], waiting: [], baseline: ["read", "write", "edit", "zgw_agent_history_search", "web_search", "webfetch"] };
		const keys = (merged: Record<string, unknown>) => { const result = m.capabilities(merged, legacy); return [result.can.map((item) => item.key), result.cannot.map((item) => item.key)]; };
		deepStrictEqual(keys({ tools: { web: false }, notify: false, skills: [] }), [["read", "write", "history", "ask"], ["shell", "source", "outside", "works", "others", "web", "skills"]]);
		deepStrictEqual(keys({ tools: { web: true }, notify: true, skills: ["a"] }), [["read", "write", "history", "ask", "web", "skills", "notify"], ["shell", "source", "outside", "works", "others"]]);
		deepStrictEqual(keys({ tools: { web: "true" }, notify: 1, skills: "a" }), keys({}));
		deepStrictEqual(keys({ tools: { web: true }, notify: false, skills: [" ", 7] }), [["read", "write", "history", "ask", "web"], ["shell", "source", "outside", "works", "others", "skills"]]);
		strictEqual(m.capabilities({ skills: ["a", "b", "c"] }).can.find((item) => item.key === "skills")?.text, "저장했고 아직 세션이 적용하지 않은 스킬 3개: a, b, c");
		strictEqual(m.capabilities({ skills: [] }).cannot.find((item) => item.key === "skills")?.text, "스킬 사용 (허용 스킬 없음)");
		strictEqual(m.capabilities({ tools: { web: false } }, legacy).cannot.find((item) => item.key === "web")?.tip, "도구 › 웹 리서치 스위치를 켜면 할 수 있습니다.");
		ok([...m.capabilities({}, legacy).can, ...m.capabilities({}, legacy).cannot].every((item) => item.text.length > 0 && item.tip.length > 0));
		// The box's request (todo 12 fix 3) is the composed text for POST /api/agents/preview, raw YAML included; its state follows the gateway's answer, never a guess.
		const state = m.editorState(DETAIL, "agent");
		const typed = m.setUnknownRaw(state, "skills: [a]\n");
		deepStrictEqual(m.previewRequest(typed), { method: "POST", path: "/api/agents/preview", headers: { "content-type": "application/json" }, body: JSON.stringify({ source: m.composeSource(typed) }) });
		ok(m.composeSource(typed).includes("skills: [a]\n"));
		deepStrictEqual(JSON.parse(m.previewRequest(m.setField(state, "tools.web", false)).body ?? "{}"), { source: m.composeSource(m.setField(state, "tools.web", false)) });
		// The create screen's request says the text is a new agent's, so the gateway evaluates it before it has a name (agent-ux int); the defaults editor's does not.
		const creating = m.editorState({ registry: REGISTRY, draftId: "abcdefghijkl" }, "new");
		deepStrictEqual(JSON.parse(m.previewRequest(creating).body ?? "{}"), { source: m.composeSource(creating), kind: "new" });
		const sharedEditor = m.editorState({ source: "---\n---\n", registry: REGISTRY }, "defaults");
		deepStrictEqual(JSON.parse(m.previewRequest(sharedEditor).body ?? "{}"), { source: m.composeSource(sharedEditor) });
		const ready = { status: "ready" as const, fields: { tools: { web: true } } };
		deepStrictEqual(m.previewState({ valid: true, fields: { tools: { web: true } }, origins: {} }), ready);
		deepStrictEqual(m.previewState({ valid: true, fields: { notify: true } }), { status: "ready", fields: { notify: true } });
		deepStrictEqual(m.previewState({ valid: false, error: "invalid_agent_definition", field: "frontmatter" }), { status: "unavailable", fields: null });
		deepStrictEqual(m.previewState({ valid: false }), { status: "unavailable", fields: null });
		// A failed request or an unreadable answer is `failed` with no fields (todo 12 fix 4, T12-D2): the current text was not evaluated, so no older answer is kept as if it were.
		for (const answer of [null, undefined, "x", 7, { valid: "true", fields: {} }, { valid: true }, { valid: true, fields: [] }, { valid: true, fields: "x" }, {}]) deepStrictEqual(m.previewState(answer), { status: "failed", fields: null }, JSON.stringify(answer));
		deepStrictEqual([m.PREVIEW_PATH, m.PREVIEW_DELAY_MS], ["/api/agents/preview", 300]);
		// The rows read the gateway's layers (gate review B3, T12-B1): defaults.md as the gateway parsed it under the own values; a cleared override's row falls back;
		// an untouched field of an existing agent keeps what the gateway merged and named.
		const SHARED = "---\ntools:\n  web: true\nnotify: true\nskills: [research]\n---\n";
		const shared = parseAgentDefinition(SHARED, "defaults").fields;
		deepStrictEqual(shared, { tools: { web: true }, notify: true, skills: ["research"] });
		const fresh = m.editorState({ registry: REGISTRY, defaultsFields: shared }, "new");
		const sharedSource = "---\nname: 면접관\ndescription: d\ntools:\n  web: false\n---\n";
		const sharedMerge = mergeAgentDefinition(parseAgentDefinition(sharedSource), parseAgentDefinition(SHARED, "defaults"));
		const sharedAgent = m.editorState({ ...DETAIL, source: sharedSource, fields: sharedMerge.fields, origins: sharedMerge.origins, defaultsFields: shared }, "agent");
		deepStrictEqual(m.editorState({ source: "---\ntools:\n  web: true\n---\n", registry: REGISTRY, defaultsFields: shared }, "defaults").defaults, {});
		const rowOf = (state: ReturnType<typeof m.editorState>, name: string) => { const row = m.editorRows(state).find((r) => r.kind === "field" && r.name === name); return row && row.kind === "field" ? [row.value, row.origin, row.originLabel] : null; };
		deepStrictEqual(rowOf(fresh, "tools.web"), [true, "defaults", "공통"]);
		deepStrictEqual(rowOf(fresh, "rules.gateway"), [true, "package", "패키지 기본값"]);
		// A keyed object in defaults.md (registry merge "keys") lays over the package value per key, so the other key's package value stays in its row; a list replaces whole.
		const keyed = m.editorState({ registry: REGISTRY, defaultsFields: { rules: { install: false }, skills: ["a", "b"] } }, "new");
		deepStrictEqual([rowOf(keyed, "rules.gateway"), rowOf(keyed, "rules.install"), rowOf(keyed, "skills")], [[true, "package", "패키지 기본값"], [false, "defaults", "공통"], [["a", "b"], "defaults", "공통"]]);
		deepStrictEqual(rowOf(sharedAgent, "tools.web"), [false, "agent", "에이전트"]);
		deepStrictEqual(rowOf(m.clearField(sharedAgent, "tools.web"), "tools.web"), [true, "defaults", "공통"]);
		deepStrictEqual(rowOf(m.clearField(state, "tools.web"), "tools.web"), [false, "package", "패키지 기본값"]);
		deepStrictEqual(rowOf(state, "skills"), [["ulw-research"], "defaults", "공통"]);
		const serverSays = m.editorState({ ...DETAIL, defaultsFields: undefined, fields: { ...DETAIL.fields, notify: true }, origins: { ...DETAIL.origins, notify: "defaults" } as Record<string, "agent" | "defaults" | "package"> }, "agent");
		deepStrictEqual(rowOf(serverSays, "notify"), [true, "defaults", "공통"]);
		deepStrictEqual(rowOf(m.setField(serverSays, "tools.web", false), "notify"), [true, "defaults", "공통"]);
		deepStrictEqual(rowOf(m.setField(serverSays, "notify", false), "notify"), [false, "agent", "에이전트"]);
		const FLOW = "---\n{tools: {web: true}, notify: true, skills: [research]}\n---\n";
		const flowFresh = m.setField(m.setField(m.editorState({ registry: REGISTRY, defaultsFields: parseAgentDefinition(FLOW, "defaults").fields }, "new"), "name", "n"), "description", "d");
		deepStrictEqual(rowOf(flowFresh, "tools.web"), [true, "defaults", "공통"]);
		deepStrictEqual(m.editorState({ registry: REGISTRY, defaultsFields: FLOW } as never, "new").defaults, {});
		const ANCHORED = "---\nname: Anchored\ndescription: Valid definition\nskills: &skills [research]\ntools: &tools {web: true}\nnotify: &notify true\n---\nRole\n";
		const anchoredMerge = mergeAgentDefinition(parseAgentDefinition(ANCHORED));
		const anchored = m.editorState({ id: "abcdef02", name: "Anchored", source: ANCHORED, registry: REGISTRY, fields: anchoredMerge.fields, origins: anchoredMerge.origins, defaultsFields: {} }, "agent");
		deepStrictEqual([...anchored.unparsed].sort(), ["notify", "skills", "tools"]);
		deepStrictEqual(rowOf(anchored, "tools.web"), [true, "agent", "에이전트"]);
		strictEqual(m.composeSource(anchored), ANCHORED);
	} },
	{ name: "unchanged 저장엔 지금 적용 없음", run: ({ agents: m }) => {
		// agent-ux todo 21: the button follows a save that changed the definition of an agent whose open session now lags, and only while it lags.
		const state = m.editorState({ ...DETAIL, definitionSha: "sha-1" }, "agent");
		const body = { id: "abcdef01", convId: "c1", definitionSha: "sha-2", stale: true };
		const target = { agentId: "abcdef01", convId: "c1", sha: "sha-2" };
		strictEqual(m.applyNowTarget(m.saveOutcome(state, { ...body, definitionSha: "sha-1" }), { ...body, definitionSha: "sha-1" }), null);
		deepStrictEqual(m.applyNowTarget(m.saveOutcome(state, body), body), target);
		strictEqual(m.applyNowTarget(m.saveOutcome(state, { ...body, stale: false }), { ...body, stale: false }), null);
		for (const broken of [{ ...body, id: 7 }, { ...body, convId: null }, { ...body, definitionSha: null }]) strictEqual(m.applyNowTarget({ changed: true, stale: true }, broken as never), null, JSON.stringify(broken));
		strictEqual(m.applyNowShown(target, [{ ...AGENT, stale: true }]), true);
		strictEqual(m.applyNowShown(target, [AGENT]), false);
		strictEqual(m.applyNowShown(target, [{ ...AGENT, id: "abcdef02", stale: true }]), false);
		strictEqual(m.applyNowShown(null, [{ ...AGENT, stale: true }]), false);
	} },
	{ name: "지금 적용 성공은 회전 뒤 applied sha가 저장 sha와 같을 때만", run: ({ agents: m }) => {
		const target = { agentId: "abcdef01", convId: "c1", sha: "sha-2" };
		const run = (events: { type: string; conv: string; data?: unknown }[]) => {
			const follow = m.applyWatch(target);
			for (const event of events) {
				const result = follow(event);
				if (result !== null) return result;
			}
			return null;
		};
		const rotated = { type: "session.rotated", conv: "c1", data: {} };
		const applied = (sha: unknown, conv = "c1") => ({ type: "agent.applied", conv, data: { sha } });
		strictEqual(run([rotated, applied("sha-2")]), "applied");
		strictEqual(run([applied("sha-2"), rotated]), null);
		strictEqual(run([{ ...rotated, conv: "c2" }, applied("sha-2")]), null);
		strictEqual(run([rotated, applied("sha-2", "c2")]), null);
		strictEqual(run([rotated, applied("sha-3")]), "mismatch");
		strictEqual(run([rotated, applied(null)]), "mismatch");
		strictEqual(run([rotated, { type: "error", conv: "c1", data: { message: "agent_open_failed" } }]), "open_failed");
		strictEqual(run([{ type: "error", conv: "c1", data: { message: "x", code: "turn_running" } }]), "turn_running");
		strictEqual(run([{ type: "error", conv: "c2", data: { message: "agent_open_failed", code: "turn_running" } }, { type: "error", conv: "c1", data: { message: "x" } }, { type: "notice", conv: "c1", data: {} }]), null);
		// Only an error event decides a failure: another event carrying the same fields is not one.
		strictEqual(run([rotated, { type: "notice", conv: "c1", data: { message: "agent_open_failed", code: "turn_running" } }]), null);
		deepStrictEqual(["applied", "mismatch", "open_failed", "turn_running", "unconfirmed", "zzz"].map((result) => m.applyLine(result)), [
			"새 세션에 적용했습니다", "새 세션을 열었지만 저장한 정의와 다릅니다. 다시 저장한 뒤 적용하세요.", "새 세션을 열지 못했습니다. 다음 메시지를 보낼 때 바뀐 정의로 열립니다.",
			"답하는 중이라 지금 적용하지 못했습니다. 답이 끝난 뒤 다시 누르세요.", "적용을 확인하지 못했습니다", "적용을 확인하지 못했습니다",
		]);
		// T21W-B1: the page asks the gateway again after an agent conversation's rotation, any agent.applied and a failed open only.
		const agentsNow = [{ ...AGENT, stale: true }];
		strictEqual(m.reconcileAgents({ type: "session.rotated", conv: "c1", data: {} }, agentsNow), true);
		strictEqual(m.reconcileAgents({ type: "agent.applied", conv: "c9", data: {} }, agentsNow), true);
		strictEqual(m.reconcileAgents({ type: "error", conv: "c1", data: { message: "agent_open_failed" } }, agentsNow), true);
		strictEqual(m.reconcileAgents({ type: "session.rotated", conv: "main", data: {} }, agentsNow), false);
		strictEqual(m.reconcileAgents({ type: "error", conv: "c1", data: { message: "x", code: "turn_running" } }, agentsNow), false);
		strictEqual(m.reconcileAgents({ type: "notice", conv: "c1", data: { message: "agent_open_failed" } }, agentsNow), false);
		strictEqual(m.reconcileAgents(undefined, agentsNow), false);
		// T21W-B2: a list answer lands only at the stamp its request was sent at.
		strictEqual(m.freshListAnswer(4, 4), true);
		strictEqual(m.freshListAnswer(3, 4), false);
		strictEqual(m.freshListAnswer(5, 4), false);
		// The header new-session button opens at once only in an agent conversation whose definition changed.
		deepStrictEqual(m.rotateRequest("c1", m.headerView(CONVS[1], [{ ...AGENT, stale: true }])), { type: "conversation.rotate", conv: "c1", open: true });
		deepStrictEqual(m.rotateRequest("c1", m.headerView(CONVS[1], [AGENT])), { type: "conversation.rotate", conv: "c1" });
		deepStrictEqual(m.rotateRequest("main", m.headerView(CONVS[0], [{ ...AGENT, stale: true }])), { type: "conversation.rotate", conv: "main" });
	} },
	{ name: "an-unchanged-source-is-not-saved-and-the-answered-sha-decides-whether-the-definition-changed", run: ({ agents: m }) => {
		// agent-ux todo 13 (bug 285): no request when the composed text equals the server text; the sha pair decides the message.
		const state = m.editorState({ ...DETAIL, definitionSha: "sha-1" }, "agent");
		strictEqual(state.serverSource, SOURCE);
		strictEqual(state.definitionSha, "sha-1");
		strictEqual(m.unchangedSource(state), true);
		strictEqual(m.unchangedSource(m.setField(state, "tools.web", false)), false);
		strictEqual(m.unchangedSource(m.setUnknownRaw(state, "custom: changed\n")), false);
		strictEqual(m.unchangedSource(m.setBody(state, "x")), false);
		strictEqual(m.unchangedSource(m.editorState({ registry: REGISTRY }, "new")), false);
		strictEqual(m.unchangedSource({ ...state, serverSource: null }), false);
		deepStrictEqual(m.saveOutcome(state, { definitionSha: "sha-1", stale: true }), { changed: false, stale: true });
		deepStrictEqual(m.saveOutcome(state, { definitionSha: "sha-2", stale: true }), { changed: true, stale: true });
		deepStrictEqual(m.saveOutcome(state, { definitionSha: "sha-2" }), { changed: true, stale: false });
		deepStrictEqual(m.saveOutcome({ ...state, definitionSha: null }, { definitionSha: "sha-1" }), { changed: true, stale: false });
		// The save-specific sentences: the agent_busy save line differs from the delete line; the field label names the invalid value.
		const fields = m.editorFields(REGISTRY);
		strictEqual(m.saveErrorLine({ code: "agent_busy", status: 409 }, fields), "에이전트를 지우는 중이라 저장하지 못했습니다. 잠시 뒤 다시 저장하세요.");
		notStrictEqual(m.saveErrorLine({ code: "agent_busy", status: 409 }, fields), m.errorLine({ error: "agent_busy" }, 409));
		strictEqual(m.saveErrorLine({ code: "invalid_agent_definition", field: "tools.bash", status: 400 }, fields), "셸 (금지) 값이 올바르지 않습니다.");
		strictEqual(m.saveErrorLine({ code: "invalid_agent_definition", field: "zzz", status: 400 }, fields), "zzz 값이 올바르지 않습니다.");
		for (const field of [undefined, null, "", 7]) strictEqual(m.saveErrorLine({ code: "invalid_agent_definition", field, status: 400 } as never, fields), "정의가 올바르지 않습니다", String(field));
		strictEqual(m.saveErrorLine({ network: true, message: "x" }, fields), "게이트웨이에 연결하지 못했습니다. 쓴 내용은 그대로 있습니다.");
		strictEqual(m.saveErrorLine({ code: "too_large", status: 413, message: "m" }, fields), "정의가 너무 커서 저장하지 못했습니다.");
		strictEqual(m.saveErrorLine({ code: "zzz", status: 400, message: "fallback" }, fields), "fallback");
		strictEqual(m.saveErrorLine(new Error("boom"), fields), "boom");
	} },
	{ name: "a-draft-retouched-while-its-request-is-on-the-wire-keeps-its-lane-and-its-one-request-at-a-time", run: async ({ agents: m }) => {
		// Mutation seed 1062417859: a lane whose request ends while a newer state waits for its quiet period stays (pending), and the newer
		// state replaces the waiting one in the same lane - one timer, one request - instead of a second lane racing the first.
		type Draft = { draftId: string; text: string };
		const A = (text: string): Draft => ({ draftId: "aaaaaaaaaaaa", text });
		const timers: { fn: () => void; cleared: boolean }[] = [];
		const fire = () => { for (const timer of timers.filter((timer) => !timer.cleared)) { timer.cleared = true; timer.fn(); } };
		const wire: { state: Draft; resolve: () => void }[] = [];
		const saver = m.createDraftSaver<Draft>((state) => new Promise<void>((resolve) => { wire.push({ state, resolve }); }), {
			delayMs: 1500, setTimer: (fn) => { timers.push({ fn, cleared: false }); return timers.length - 1; }, clearTimer: (handle) => { timers[handle as number]!.cleared = true; },
		});
		saver.touch(A("1"));
		fire();
		saver.touch(A("2"));
		wire[0]!.resolve();
		await saver.idle;
		strictEqual(saver.pending, true);
		saver.touch(A("3"));
		fire();
		deepStrictEqual(wire.map((request) => request.state.text), ["1", "3"]);
	} },
	{ name: "upload-rows-keep-the-saved-name-only-when-done-and-an-error-line-only-when-failed", run: ({ agents: m }) => {
		// Mutation seed 1062417859: savedName and errorLine follow the row's status.
		const rows = m.uploadRows([{ name: "a.md", size: 3 }]);
		const key = rows[0]!.key;
		const uploading = m.advanceUpload(rows, key, { status: "uploading", progress: 0.5, savedName: "x.md", errorLine: "x" })[0]!;
		deepStrictEqual([uploading.savedName, uploading.errorLine, uploading.error], [null, null, null]);
		deepStrictEqual([m.advanceUpload(rows, key, { status: "done", savedName: "a (2).md" })[0]!.savedName, m.advanceUpload(rows, key, { status: "done" })[0]!.savedName], ["a (2).md", "a.md"]);
		const failed = m.advanceUpload(rows, key, { status: "failed", error: "too_large", errorLine: "too big", savedName: "x.md" })[0]!;
		deepStrictEqual([failed.errorLine, failed.savedName, m.advanceUpload(rows, key, { status: "failed", error: "rejected" })[0]!.errorLine === null], ["too big", null, false]);
	} },
	{ name: "files-over-the-upload-limit-are-failed-before-any-request-and-never-become-the-next-upload", run: ({ agents: m }) => {
		// agent-ux todo 14: the web checks the gateway's MEDIA_MAX_BYTES first; such a row fails at once and nextUpload skips it.
		const limit = m.UPLOAD_MAX_BYTES;
		strictEqual(limit, 10 * 1024 * 1024);
		const rows = m.uploadRows([{ name: "big.zip", size: limit + 1 }, { name: "edge.md", size: limit }, { name: "small.md", size: 1 }, { name: "zero.md", size: 0 }]);
		deepStrictEqual(rows.map((row) => [row.status, row.error]), [["failed", "too_large"], ["waiting", null], ["waiting", null], ["failed", "missing_file"]]);
		strictEqual(m.nextUpload(rows)?.name, "edge.md");
		const sent = m.advanceUpload(m.advanceUpload(rows, rows[1]!.key, { status: "done", progress: 1 }), rows[2]!.key, { status: "done", progress: 1 });
		strictEqual(m.nextUpload(sent), null);
		strictEqual(m.retryUpload(sent, rows[0]!.key)[0]!.status, "failed");
		strictEqual(m.retryUpload(sent, rows[3]!.key)[3]!.status, "failed");
		const refused = m.advanceUpload(rows, rows[1]!.key, { status: "failed", error: "too_large", errorLine: "x" });
		strictEqual(m.retryUpload(refused, rows[1]!.key)[1]!.status, "waiting");
		deepStrictEqual(m.uploadSummary(rows), { total: 4, done: 0, failed: 2, waiting: 2, uploading: 0, active: true });
		deepStrictEqual(m.uploadSummary(sent), { total: 4, done: 2, failed: 2, waiting: 0, uploading: 0, active: false });
		const uploading = m.advanceUpload(rows, rows[1]!.key, { status: "uploading", progress: 0.5 });
		strictEqual(m.uploadSummary(uploading).active, true);
		strictEqual(m.nextUpload(uploading)?.name, "small.md");
		strictEqual(m.uploadStateLine(uploading[1]!), "올리는 중 50%");
		strictEqual(m.uploadStateLine(rows[0]!), "실패: 파일이 너무 큽니다 (최대 10MB)");
		// A dotfile name, a name with a path separator or NUL, and an empty name are each invalid on their own (mutation seed 293920913).
		deepStrictEqual(m.uploadRows([{ name: ".hidden", size: 1 }, { name: "a/b.txt", size: 1 }, { name: "a\\b.txt", size: 1 }, { name: "", size: 1 }, { name: "fine.txt", size: 1 }]).map((row) => row.error), ["invalid_filename", "invalid_filename", "invalid_filename", "invalid_filename", null]);
		// A done row carries the name the gateway saved it under (the picked name when the gateway kept it); other patches leave it (mutation seed 308709225).
		strictEqual(m.advanceUpload(rows, rows[1]!.key, { status: "done", progress: 1, savedName: "edge (2).md" })[1]!.savedName, "edge (2).md");
		strictEqual(m.advanceUpload(rows, rows[1]!.key, { status: "done", progress: 1 })[1]!.savedName, "edge.md");
		strictEqual(m.advanceUpload(rows, rows[1]!.key, { status: "uploading", progress: 0.5, savedName: "x" })[1]!.savedName, null);
		// No pick at all (a cancelled dialog hands null, an input without files has none) is an empty queue, never a throw (mutation seed 1656805509).
		for (const none of [null, undefined, {}, { length: "3" }]) deepStrictEqual(m.uploadRows(none as never), [], JSON.stringify(none));
		// A size that is not a finite number counts as no size: the row fails as missing, never as too large or as waiting (mutation seed 930567574).
		deepStrictEqual(m.uploadRows([{ name: "inf.bin", size: Number.POSITIVE_INFINITY }, { name: "nan.bin", size: Number.NaN }, { name: "text.bin", size: "12" }]).map((row) => [row.size, row.error]), [[0, "missing_file"], [0, "missing_file"], [0, "missing_file"]]);
	} },
	{ name: "file-rows-are-split-by-area-with-the-top-folders-as-headings-and-other-paths-left-out", run: ({ agents: m }) => {
		// agent-ux todo 15: source/ and outputs/ files under their headings, MEMORY.md and notes/ under 기록, depth counted under the folder.
		const rows = m.fileRows([
			{ path: "MEMORY.md", type: "file", size: 1, area: "memory" }, { path: "notes", type: "directory", size: 0, area: "notes" }, { path: "notes/daily", type: "directory", size: 0, area: "notes" },
			{ path: "notes/daily/d.md", type: "file", size: 1, area: "notes" }, { path: "outputs", type: "directory", size: 0, area: "outputs" }, { path: "outputs/r.md", type: "file", size: 1, area: "outputs" },
			{ path: "source", type: "directory", size: 0, area: "source" }, { path: "source/a.txt", type: "file", size: 1, area: "source" }, { path: "source/sub/b.txt", type: "file", size: 1, area: "source" },
			{ path: "other/x", type: "file", size: 1, area: "other" }, { path: "sourcex/y", type: "file", size: 1 }, { path: "source/c.txt", type: "file", size: 1 },
		]);
		const areas = m.fileAreas(rows);
		deepStrictEqual(areas.source.map((row) => `${row.path}@${row.depth}`), ["source/a.txt@0", "source/c.txt@0", "source/sub/b.txt@1"]);
		deepStrictEqual(areas.outputs.map((row) => row.path), ["outputs/r.md"]);
		deepStrictEqual(areas.notes.map((row) => `${row.path}@${row.depth}`), ["MEMORY.md@0", "notes/daily@0", "notes/daily/d.md@1"]);
		deepStrictEqual(rows.map((row) => row.area), ["memory", "notes", "notes", "notes", "other", "outputs", "outputs", "source", "source", "source", "source", "other"]);
		// The source/ tree flag covers the folder itself and what is under it, not a sibling whose name starts the same (mutation seed 1723176833).
		deepStrictEqual(rows.filter((row) => row.source).map((row) => row.path), ["source", "source/a.txt", "source/c.txt", "source/sub/b.txt"]);
		// A folder row is labelled as a folder and a file row with its size (mutation seed 436458976).
		deepStrictEqual(rows.filter((row) => row.path === "source" || row.path === "source/a.txt").map((row) => [row.type, row.label]), [["directory", "폴더"], ["file", "1B"]]);
		deepStrictEqual(m.fileAreas([]), { source: [], outputs: [], notes: [] });
		strictEqual(m.uploadedLine([{ name: "a", savedName: "a", size: 1 }]), "올렸습니다: a. 에이전트가 바로 씁니다(새 세션 필요 없음).");
		strictEqual(m.uploadedLine([{ name: "a", savedName: "a (2)", size: 1 }, { name: "b", savedName: "b", size: 1 }]), "2개 파일을 올렸습니다. 에이전트가 바로 씁니다(새 세션 필요 없음). 같은 이름이 있어 a (2)로 저장했습니다.");
		strictEqual(m.uploadedLine([]), "");
		strictEqual(m.lastDailyLine(""), "마지막 일일 기록: 아직 없음");
		strictEqual(m.lastDailyLine("2026-01-02"), "마지막 일일 기록: 2026-01-02");
	} },
	{ name: "a-file-row-carries-the-gateway-size-and-modified-time-and-shows-no-time-when-none-was-sent", run: ({ agents: m }) => {
		// Exhaustive mutation run (agent-ux int, seed 2046983961): the row keeps the entry's own size and modified time; a missing
		// or non-number size is 0 and a missing or non-string time is none, so the screen shows no time for it.
		const [sent, bare] = m.fileRows([
			{ path: "source/a.txt", type: "file", size: 2048, modifiedAt: "2026-11-05T01:02:00.000Z", area: "source" },
			{ path: "source/b.txt", type: "file", size: "12", modifiedAt: 1730768520000, area: "source" },
		]);
		deepStrictEqual([sent!.size, sent!.label, bare!.size], [2048, "2.0KB", 0]);
		strictEqual(m.modifiedLabel(sent!.modifiedAt, "en-US"), new Date("2026-11-05T01:02:00.000Z").toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" }));
		strictEqual(m.modifiedLabel(bare!.modifiedAt, "en-US"), "");
		strictEqual(m.modifiedLabel(m.fileRows([{ path: "source/c.txt", type: "file", size: 1 }])[0]!.modifiedAt, "en-US"), "");
		// Only the two origins the gateway names reach the row; any other or missing origin is none.
		deepStrictEqual(m.fileRows([
			{ path: "a", type: "file", size: 1, origin: "collaboration-copy" }, { path: "b", type: "file", size: 1, origin: "user-upload" },
			{ path: "c", type: "file", size: 1, origin: "other" }, { path: "d", type: "file", size: 1 },
		]).map((row) => row.origin), ["collaboration-copy", "user-upload", null, null]);
	} },
	{ name: "a-failed-or-requeued-upload-shows-an-empty-bar-even-when-it-had-progress", run: ({ agents: m }) => {
		// Exhaustive mutation run (agent-ux int, seed 2046983961): failing or putting back an upload half way drops its bar to 0,
		// whatever progress the patch or the row carried; an uploading row follows the patch's progress.
		const rows = m.uploadRows([{ name: "a.md", size: 3 }]);
		const key = rows[0]!.key;
		const half = m.advanceUpload(rows, key, { status: "uploading", progress: 0.5 });
		strictEqual(half[0]!.progress, 0.5);
		deepStrictEqual([
			m.advanceUpload(half, key, { status: "failed", error: "rejected" })[0]!.progress,
			m.advanceUpload(half, key, { status: "failed", error: "rejected", progress: 0.7 })[0]!.progress,
			m.advanceUpload(half, key, { status: "waiting" })[0]!.progress,
			m.advanceUpload(half, key, { status: "waiting", progress: 0.7 })[0]!.progress,
		], [0, 0, 0, 0]);
	} },
	{ name: "memory-and-notes-rows-get-no-delete-button-while-source-and-outputs-files-do", run: ({ agents: m }) => {
		// agent-ux todo 16: delete is offered only for regular files under source/ and outputs/ (what the gateway accepts); MEMORY.md, notes/, folders and .lock files never.
		const row = (path: string, type: "file" | "directory" = "file", area?: string) => m.fileRows([{ path, type, size: 1, area }])[0]!;
		strictEqual(m.deletableFile(row("MEMORY.md")), false);
		strictEqual(m.deletableFile(row("MEMORY.md", "file", "memory")), false);
		strictEqual(m.deletableFile(row("notes/daily/2026-11-05.md")), false);
		strictEqual(m.deletableFile(row("notes/x.md", "file", "notes")), false);
		strictEqual(m.deletableFile(row("source/a.txt")), true);
		strictEqual(m.deletableFile(row("outputs/r.md")), true);
		strictEqual(m.deletableFile(row("outputs/r.md", "directory")), false);
		strictEqual(m.deletableFile(row("source/.lock")), false);
		strictEqual(m.deletableFile(row("source/a.lock")), false);
		strictEqual(m.deletableFile(row("source", "directory")), false);
		strictEqual(m.deletableFile(row("other/a.txt")), false);
		strictEqual(m.deletableFile(row("sourcex/a.txt")), false);
		deepStrictEqual(m.fileDeleteRequest("abcdef01", "source/a.txt"), { method: "POST", path: "/api/agents/abcdef01/files/delete", headers: { "content-type": "application/json" }, body: '{"path":"source/a.txt"}' });
		deepStrictEqual(m.fileRestoreRequest("abcdef01", "a/b"), { method: "POST", path: "/api/agents/abcdef01/files/trash/a%2Fb/restore" });
		deepStrictEqual(m.fileTrashRows([{ entry: "e", path: "source/a.txt", size: 1, deletedAt: "2026-11-05T00:00:00.000Z" }, { path: "x" }]).map((row) => [row.entry, row.name, row.area]), [["e", "a.txt", "source"]]);
		// The archived row's size is the entry's number (0 when the entry carries none or a non-number) and its deletion time the entry's string, else null (mutation seeds 930567574, 436458976).
		deepStrictEqual(m.fileTrashRows([{ entry: "e", path: "source/a.txt", size: 5, deletedAt: "2026-11-05T00:00:00.000Z" }, { entry: "f", path: "outputs/b.md", size: "5", deletedAt: 7 }, { entry: "g", path: "outputs/c.md" }]).map((row) => [row.size, row.label, row.deletedAt]), [[5, "5B", "2026-11-05T00:00:00.000Z"], [0, "크기 알 수 없음", null], [0, "크기 알 수 없음", null]]);
		strictEqual(m.fileTrashLabel(3), "삭제한 파일 (3)");
		// Work 63902443 (bug 607 sweep): an answer that is not a list gives no rows instead of an error.
		for (const bad of [null, undefined, {}, "source/a.txt", 7]) deepStrictEqual([m.fileRows(bad as never), m.fileTrashRows(bad as never)], [[], []]);
	} },
	{ name: "queued-create-screen-files-are-never-the-next-upload-until-the-create-answer-carries-an-id", run: ({ agents: m }) => {
		// agent-ux todo 18: zero upload requests before the definition exists - queued rows are not sent, and only a created id turns them into waiting rows.
		const queued = m.queuedUploadRows([{ name: "a.pdf", size: 10 }, { name: "big.bin", size: m.UPLOAD_MAX_BYTES + 1 }, { name: "b.md", size: 1 }]);
		deepStrictEqual(queued.map((row) => row.status), ["queued", "failed", "queued"]);
		strictEqual(m.nextUpload(queued), null);
		strictEqual(m.uploadSummary(queued).active, false);
		deepStrictEqual(m.draftFileList(queued), [{ name: "a.pdf", size: 10 }, { name: "b.md", size: 1 }]);
		for (const body of [null, undefined, {}, { error: "exists" }, { id: 7 }, { id: "" }, { name: "x" }]) strictEqual(m.uploadsAfterCreate(body, queued), null, JSON.stringify(body));
		strictEqual(m.uploadsAfterCreate({ id: "abcdef01" }, []), null);
		strictEqual(m.uploadsAfterCreate({ id: "abcdef01" }, queued.filter((row) => row.status === "failed")), null);
		const started = m.uploadsAfterCreate({ id: "abcdef01" }, queued);
		strictEqual(started?.id, "abcdef01");
		deepStrictEqual(started?.rows.map((row) => row.status), ["waiting", "failed", "waiting"]);
		strictEqual(m.nextUpload(started!.rows)?.name, "a.pdf");
		deepStrictEqual(queued.map((row) => row.status), ["queued", "failed", "queued"]);
		strictEqual(m.uploadStateLine(queued[0]!), "만들기 뒤 올립니다");
	} },
	{ name: "composed-source-keeps-untouched-entries-verbatim-and-re-emits-touched-or-dropped-ones", run: ({ agents: m }) => {
		const state = m.editorState(DETAIL, "agent");
		strictEqual(m.composeSource(state), SOURCE);
		const touched = m.setField(state, "tools.web", false);
		strictEqual(m.composeSource(touched), "---\n# note\nname: 면접관\ndescription: 모의 면접\ntools:\n  web: false\ncustom: kept\n---\n너는 면접관이다.\n");
		const cleared = m.clearField(state, "tools.web");
		strictEqual(m.composeSource(cleared), "---\n# note\nname: 면접관\ndescription: 모의 면접\ncustom: kept\n---\n너는 면접관이다.\n");
		const extra = m.setUnknownRaw(m.setBody(state, "새 본문\n"), "custom: changed\nmore: 1\n\n");
		strictEqual(m.composeSource(extra), "---\n# note\nname: 면접관\ndescription: 모의 면접\ntools:\n  web: true\ncustom: changed\nmore: 1\n---\n새 본문\n");
		strictEqual(touched.dirty, true);
		strictEqual(state.dirty, false);
	} },
	{ name: "validation-reports-required-fields-lengths-ranges-the-model-pair-and-forbidden-tools", run: ({ agents: m }) => {
		const fresh = m.editorState({ registry: REGISTRY }, "new");
		deepStrictEqual(m.validateEditor(fresh).map((e) => e.name), ["name", "description"]);
		const good = m.setField(m.setField(fresh, "name", "면접관"), "description", "가".repeat(120));
		deepStrictEqual(m.validateEditor(good), []);
		deepStrictEqual(m.validateEditor(m.setField(good, "description", "가".repeat(121))).map((e) => e.name), ["description"]);
		deepStrictEqual(m.validateEditor(m.setField(good, "memory.maxBytes", 32768)), []);
		deepStrictEqual(m.validateEditor(m.setField(good, "memory.maxBytes", 32769)).map((e) => e.name), ["memory.maxBytes"]);
		deepStrictEqual(m.validateEditor(m.setField(good, "memory.maxBytes", -1)).map((e) => e.name), ["memory.maxBytes"]);
		deepStrictEqual(m.validateEditor(m.setField(good, "model.provider", "anthropic")).map((e) => e.name), ["model"]);
		deepStrictEqual(m.validateEditor(m.setField(good, "model.modelId", "claude-x")).map((e) => e.name), ["model"]);
		deepStrictEqual(m.validateEditor(m.setField(m.setField(good, "model.provider", " "), "model.modelId", "claude-x")).map((e) => e.name), ["model"]);
		deepStrictEqual(m.validateEditor(m.setField(m.setField(good, "model.provider", "anthropic"), "model.modelId", "claude-x")), []);
		deepStrictEqual(m.validateEditor(m.setField(good, "thinking", "turbo")).map((e) => e.name), ["thinking"]);
		deepStrictEqual(m.validateEditor(m.setField(good, "schema", 2)).map((e) => e.name), ["schema"]);
		deepStrictEqual(m.validateEditor(m.setField(good, "tools.bash", true)).map((e) => e.name), ["tools.bash"]);
		const defaults = m.editorState({ source: "---\nname: x\n---\n", registry: REGISTRY }, "defaults");
		deepStrictEqual(m.validateEditor(defaults).map((e) => e.name), ["name"]);
		deepStrictEqual(m.validateEditor(m.setBody(good, "가".repeat(32768))).map((e) => e.name), ["file"]);
	} },
	{ name: "widget-values-coerce-numbers-skills-selects-and-clear-an-empty-optional-text", run: ({ agents: m }) => {
		const field = (name: string) => {
			const row = m.editorFields(REGISTRY).find((f) => f.name === name);
			if (!row) throw new Error(`field ${name} missing`);
			return row;
		};
		deepStrictEqual(m.widgetValue(field("memory.maxBytes"), " 12 "), { value: 12 });
		deepStrictEqual(m.widgetValue(field("memory.maxBytes"), ""), { value: undefined });
		ok(m.widgetValue(field("memory.maxBytes"), "1.5").error);
		ok(m.widgetValue(field("memory.maxBytes"), "32769").error);
		ok(m.widgetValue(field("memory.maxBytes"), "-1").error);
		deepStrictEqual(m.widgetValue(field("memory.maxBytes"), "32768"), { value: 32768 });
		deepStrictEqual(m.widgetValue(field("skills"), "a, b\n c,, a "), { value: ["a", "b", "c"] });
		deepStrictEqual(m.widgetValue(field("skills"), ""), { value: [] });
		deepStrictEqual(m.widgetValue(field("thinking"), ""), { value: undefined });
		deepStrictEqual(m.widgetValue(field("thinking"), "high"), { value: "high" });
		ok(m.widgetValue(field("thinking"), "turbo").error);
		deepStrictEqual(m.widgetValue(field("icon"), "  "), { value: undefined });
		deepStrictEqual(m.widgetValue(field("icon"), null), { value: undefined });
		deepStrictEqual(m.widgetValue(field("icon"), undefined), { value: undefined });
		deepStrictEqual(m.widgetValue(field("icon"), 7), { value: "7" });
		deepStrictEqual(m.widgetValue(field("icon"), "🎯"), { value: "🎯" });
		deepStrictEqual(m.widgetValue(field("name"), ""), { value: "" });
		deepStrictEqual(m.widgetValue(field("name"), null), { value: "" });
		deepStrictEqual(m.widgetValue(field("tools.web"), true), { value: true });
		deepStrictEqual(m.widgetValue(field("tools.web"), false), { value: false });
	} },
	{ name: "split-source-separates-the-preamble-the-top-level-entries-and-the-body", run: ({ agents: m }) => {
		const split = m.splitSource(SOURCE);
		strictEqual(split.ok, true);
		strictEqual(split.preamble, "# note\n");
		deepStrictEqual(split.entries.map((e) => e.key), ["name", "description", "tools", "custom"]);
		strictEqual(split.entries[2]!.raw, "tools:\n  web: true\n");
		strictEqual(split.body, "너는 면접관이다.\n");
		const none = m.splitSource("no frontmatter");
		strictEqual(none.ok, false);
		deepStrictEqual(none.entries, []);
		strictEqual(none.body, "no frontmatter");
		deepStrictEqual(m.splitSource("---\n{ a: 1 }\n---\n").entries.map((e) => e.key), [null]);
		deepStrictEqual(m.splitSource("---\nname: x\n---\n").entries, [{ key: "name", raw: "name: x\n" }]);
		deepStrictEqual(m.splitSource("---\n\"quoted key\": 1\n'single key': 2\n---\n").entries.map((e) => e.key), ["quoted key", "single key"]);
	} },
	{ name: "main-conversations-exclude-agent-conversations", run: ({ agents: m }) => {
		deepStrictEqual(m.mainConversations(CONVS).map((c) => c.id), ["main"]);
		deepStrictEqual(m.mainConversations([]), []);
	} },
	// Improvement 262: the sidebar is main plus one conversation per agent; other conversations stay hidden.
	{ name: "main-list-hides-conversations-that-are-neither-main-nor-an-agent", run: ({ agents: m }) => {
		const general = { id: "c2", title: "작업", threadId: null, createdAt: "2026-10-30T00:00:00.000Z", agentId: null };
		deepStrictEqual(m.mainConversations([general, ...CONVS]).map((c) => c.id), ["main"]);
		deepStrictEqual(m.mainConversations([{ ...CONVS[0]!, agentId: "abcdef01" }]), []);
	} },
	{ name: "sidebar-lists-one-conversation-per-agent", run: ({ agents: m }) => {
		const second = { id: "c3", title: "면접관", threadId: null, createdAt: "2026-10-31T00:00:00.000Z", agentId: "abcdef01" };
		const other = { id: "c4", title: "코치", threadId: null, createdAt: "2026-10-31T00:00:00.000Z", agentId: "abcdef02" };
		deepStrictEqual(m.sidebarItems([...CONVS, second, other], [AGENT], view("main")).map((item) => item.convId), ["c1", "c4"]);
	} },
	{ name: "shown-conversation-opens-main-for-a-hidden-conversation", run: ({ agents: m }) => {
		const convs = [...CONVS, { id: "c2", title: "작업", threadId: null, createdAt: "", agentId: null }, { id: "c3", title: "면접관", threadId: null, createdAt: "", agentId: "abcdef01" }];
		strictEqual(m.shownConversation(convs, "main"), "main");
		strictEqual(m.shownConversation([], "main"), "main");
		strictEqual(m.shownConversation(convs, "c1"), "c1");
		strictEqual(m.shownConversation(convs, "c2"), "main");
		strictEqual(m.shownConversation(convs, "c3"), "main");
		strictEqual(m.shownConversation(convs, "missing"), "main");
	} },
	{ name: "emit-scalar-quotes-what-yaml-would-read-as-another-type-or-structure", run: ({ agents: m }) => {
		strictEqual(m.emitScalar("plain"), "plain");
		strictEqual(m.emitScalar("한글 이름"), "한글 이름");
		strictEqual(m.emitScalar("true"), '"true"');
		strictEqual(m.emitScalar("12"), '"12"');
		strictEqual(m.emitScalar("1e3"), '"1e3"');
		strictEqual(m.emitScalar("a: b"), '"a: b"');
		strictEqual(m.emitScalar("x #y"), '"x #y"');
		strictEqual(m.emitScalar("[a]"), '"[a]"');
		strictEqual(m.emitScalar(""), '""');
		strictEqual(m.emitScalar(" lead"), '" lead"');
		strictEqual(m.emitScalar(true), "true");
		strictEqual(m.emitScalar(12), "12");
		strictEqual(m.emitScalar(null), "null");
		strictEqual(m.emitScalar(Number.NaN), "null");
	} },
	{ name: "trash-rows-carry-the-agent-id-and-deletion-time-from-the-entry-name", run: ({ agents: m }) => {
		const rows = m.trashRows([{ entry: "abcdef01-2026-10-30T05:00:00.000Z", name: "면접관", description: "d", icon: null }, { entry: "bad", name: "x", description: "", icon: "🎯" }]);
		deepStrictEqual(rows[0], { entry: "abcdef01-2026-10-30T05:00:00.000Z", id: "abcdef01", name: "면접관", description: "d", icon: "면", deletedAt: "2026-10-30T05:00:00.000Z" });
		strictEqual(rows[1]!.id, null);
		strictEqual(rows[1]!.deletedAt, null);
		strictEqual(rows[1]!.icon, "🎯");
		strictEqual(m.trashRows([{ entry: "bad", name: "면접관", description: "", icon: "" }])[0]!.icon, "면");
		deepStrictEqual(m.trashRows(null), []);
	} },
	{ name: "error-lines-name-the-field-and-fall-back-to-the-code-or-the-status", run: ({ agents: m }) => {
		strictEqual(m.errorLine({ error: "name_mismatch" }, 400), "이름이 다릅니다. 에이전트 이름을 똑같이 입력하세요");
		strictEqual(m.errorLine({ error: "invalid_agent_definition", field: "tools.bash" }, 400), "정의가 올바르지 않습니다: tools.bash");
		strictEqual(m.errorLine({ error: "zzz" }, 400), "요청이 거절됐습니다 (zzz)");
		// ffix-mut: an archive entry that is a file or a link is refused by the folder move as unsafe_path; the row says it in words.
		strictEqual(m.errorLine({ error: "unsafe_path" }, 400), "이 경로는 쓸 수 없습니다");
		strictEqual(m.errorLine(null, 503), "요청이 거절됐습니다 (HTTP 503)");
		strictEqual(m.errorLine({ error: "agent_busy", field: "" }, 409), "진행 중인 턴이나 열린 질문이 있어 지금은 할 수 없습니다. 끝난 뒤 다시 시도하세요");
	} },
	{ name: "agent-command-lists-keep-allowlisted-skills-and-every-other-source", run: async ({ hub }) => {
		const { allowedAgentCommands } = await hub();
		const commands = [
			{ name: "skill:ulw-research", description: "", source: "skill" },
			{ name: "skill:browser", description: "", source: "skill" },
			{ name: "plain", description: "", source: "skill" },
			{ name: "compact", description: "", source: "extension" },
			{ name: "tpl", description: "", source: "prompt" },
		];
		deepStrictEqual(allowedAgentCommands(commands, new Set(["ulw-research", "plain"])).map((c) => c.name), ["skill:ulw-research", "plain", "compact", "tpl"]);
		deepStrictEqual(allowedAgentCommands(commands, new Set(["skill:browser"])).map((c) => c.name), ["skill:browser", "compact", "tpl"]);
		deepStrictEqual(allowedAgentCommands(commands, new Set()).map((c) => c.name), ["compact", "tpl"]);
		deepStrictEqual(allowedAgentCommands([], new Set(["x"])), []);
	} },
	{ name: "parse-yaml-reads-the-frontmatter-subset-and-refuses-what-it-does-not-know", run: ({ agents: m }) => {
		deepStrictEqual(m.parseYaml("a: 1\nb: [x, 'y z']\nc:\n  d: true\n  e: null\nf: \"q\\\"t\"\n"), { a: 1, b: ["x", "y z"], c: { d: true, e: null }, f: 'q"t' });
		deepStrictEqual(m.parseYaml("s:\n  - a\n  - b: 1\n    c: 2\n  - - 3\n    - 4\n"), { s: ["a", { b: 1, c: 2 }, [3, 4]] });
		deepStrictEqual(m.parseYaml("a: \"x #y\" # c\nb: false\nc: 'it''s # not'\nd: -12\ne: 1.5\nf: [\"p #q\", 'r''s']\ng: \"x\\\" #y\"\nh: 'a\\' # c\n"), { a: "x #y", b: false, c: "it's # not", d: -12, e: 1.5, f: ["p #q", "r's"], g: 'x" #y', h: "a\\" });
		deepStrictEqual(m.parseYaml("t: |\n  one\n  two\nu: >-\n  folded\n  text\n"), { t: "one\ntwo\n", u: "folded text" });
		deepStrictEqual(m.parseYaml("k: v # comment\n# full\n"), { k: "v" });
		strictEqual(m.parseYaml(""), null);
		deepStrictEqual(m.parseYaml("n: ~\no: [~, '']\n"), { n: null, o: [null, ""] });
		throws(() => m.parseYaml("a: 'x' y\n"));
		throws(() => m.parseYaml("a: \"x\" y\n"));
		throws(() => m.parseYaml("a: &x 1\n"));
		throws(() => m.parseYaml("a: 1\n  b: 2\n"));
		throws(() => m.parseYaml("a: [1, 2\n"));
	} },
	// Improvement 348 (A06): the dedicated model is one select over the registry's model pair; its children are hidden, the
	// chosen pair is written in one change, clearing reveals the shared layer's model, and a partial own entry shows what the gateway merges.
	{ name: "model-row-is-one-select-over-the-hidden-pair-and-shows-the-pair-the-gateway-merges", run: ({ agents: m }) => {
		const modelRow = (state: ReturnType<typeof m.editorState>) => {
			const row = m.editorRows(state).find((r) => r.kind === "field" && r.name === "model");
			if (!row || row.kind !== "field") throw new Error("model row missing");
			return row;
		};
		const fresh = m.editorState({ registry: REGISTRY }, "new");
		const rows = m.editorRows(fresh);
		deepStrictEqual([modelRow(fresh).widget, modelRow(fresh).value, modelRow(fresh).own, modelRow(fresh).origin, modelRow(fresh).clearable], ["model-select", null, false, "none", false]);
		strictEqual(rows.some((r) => r.name === "model.provider" || r.name === "model.modelId"), false);
		strictEqual(rows.some((r) => r.kind === "group" && r.name === "model"), false);
		deepStrictEqual(m.editorFields(REGISTRY).filter((f) => f.hidden === true).map((f) => f.name), ["schema", "model.provider", "model.modelId"]);
		deepStrictEqual(m.editorFields(REGISTRY).find((f) => f.name === "model")?.widget, "model-select");
		// The same id under two providers: the chosen option's own pair, in one change, both keys in the source.
		const chosen = m.setField(fresh, "model", { provider: "provider-b", modelId: "model-x" });
		deepStrictEqual([modelRow(chosen).value, modelRow(chosen).own, modelRow(chosen).origin, modelRow(chosen).clearable], [{ provider: "provider-b", modelId: "model-x" }, true, "agent", true]);
		strictEqual(m.composeSource(chosen).includes("model:\n  provider: provider-b\n  modelId: model-x\n"), true);
		deepStrictEqual(parseAgentDefinition(m.composeSource(m.setField(m.setField(chosen, "name", "n"), "description", "d"))).fields.model, { provider: "provider-b", modelId: "model-x" });
		// Clearing the own pair in one change reveals defaults.md's model (a dedicated model too), labelled 공통 - not the global default.
		const shared = m.editorState({ registry: REGISTRY, defaultsFields: { model: { provider: "provider-a", modelId: "model-y" } } }, "new");
		deepStrictEqual([modelRow(shared).value, modelRow(shared).origin], [{ provider: "provider-a", modelId: "model-y" }, "defaults"]);
		const cleared = m.clearField(m.setField(shared, "model", { provider: "provider-b", modelId: "model-x" }), "model");
		deepStrictEqual([modelRow(cleared).value, modelRow(cleared).own, modelRow(cleared).origin, modelRow(cleared).clearable, cleared.own.model], [{ provider: "provider-a", modelId: "model-y" }, false, "defaults", false, undefined]);
		strictEqual(m.composeSource(cleared).includes("model"), false);
		// Only an own object lays its keys over the shared pair: an own scalar (a hand-written `model: model-x`) stays the row's value as
		// written, so the row shows the broken entry instead of a pair it never named.
		deepStrictEqual(modelRow(m.setField(shared, "model", "model-x")).value, "model-x");
		// An existing agent's untouched row shows the pair the gateway merged for it; its own half over the shared half is the merged pair in every editor kind.
		const partialSource = "---\nname: 면접관\ndescription: d\nmodel:\n  modelId: model-x\n---\nbody\n";
		const merged = mergeAgentDefinition(parseAgentDefinition(partialSource), parseAgentDefinition("---\nmodel:\n  provider: provider-a\n  modelId: model-y\n---\n", "defaults"));
		deepStrictEqual(merged.fields.model, { provider: "provider-a", modelId: "model-x" });
		const agent = m.editorState({ ...DETAIL, source: partialSource, fields: merged.fields, origins: merged.origins, defaultsFields: { model: { provider: "provider-a", modelId: "model-y" } } }, "agent");
		deepStrictEqual([modelRow(agent).value, modelRow(agent).own, modelRow(agent).origin], [{ provider: "provider-a", modelId: "model-x" }, true, "agent"]);
		deepStrictEqual(modelRow(m.setField(agent, "description", "e")).value, { provider: "provider-a", modelId: "model-x" });
		// Without a shared half the own half stays a partial pair (the row says so, see modelSelection); the defaults editor edits the shared layer itself.
		deepStrictEqual(modelRow(m.editorState({ ...DETAIL, source: partialSource, fields: { name: "면접관", description: "d", model: { modelId: "model-x" } }, origins: { model: "agent" }, defaultsFields: {} }, "agent")).value, { modelId: "model-x" });
		const defaults = m.editorState({ source: "---\nmodel:\n  provider: provider-a\n  modelId: model-y\n---\n", registry: REGISTRY }, "defaults");
		deepStrictEqual([modelRow(defaults).value, modelRow(defaults).own, modelRow(defaults).origin, modelRow(defaults).clearable], [{ provider: "provider-a", modelId: "model-y" }, true, "defaults", true]);
		deepStrictEqual([modelRow(m.clearField(defaults, "model")).value, modelRow(m.clearField(defaults, "model")).origin], [null, "none"]);
	} },
	// Improvement 348 (A07): the select's view keeps what is saved in every list state and enables choosing only from a loaded, non-empty list.
	{ name: "model-selection-keeps-a-saved-pair-outside-the-list-or-half-of-one-as-a-selected-disabled-entry-and-only-a-ready-list-enables-choosing", run: ({ agents: m }) => {
		const fresh = m.editorState({ registry: REGISTRY }, "new");
		const rowFor = (value: unknown) => {
			const row = m.editorRows(value === null ? fresh : m.setField(fresh, "model", value)).find((r) => r.kind === "field" && r.name === "model");
			if (!row || row.kind !== "field") throw new Error("model row missing");
			return row;
		};
		const listed = m.modelSelection(rowFor({ provider: "provider-b", modelId: "model-x" }), MODELS, "ready");
		deepStrictEqual([listed.state, listed.disabled, listed.value], ["ready", false, "provider-b/model-x"]);
		deepStrictEqual(listed.current, { kind: "listed", key: "provider-b/model-x", label: "Model X (B)", provider: "provider-b", modelId: "model-x" });
		deepStrictEqual(listed.groups.map((group) => [group.provider, group.options.map((option) => [option.key, option.name])]), [["provider-a", [["provider-a/model-x", "Model X (A)"], ["provider-a/model-y", "Model Y"]]], ["provider-b", [["provider-b/model-x", "Model X (B)"]]]]);
		deepStrictEqual(m.modelSelection(rowFor({ provider: "provider-a", modelId: "model-x" }), MODELS, "ready").current?.label, "Model X (A)");
		const none = m.modelSelection(rowFor(null), MODELS, "ready");
		deepStrictEqual([none.state, none.disabled, none.value, none.current], ["ready", false, "", null]);
		// A complete pair the list does not carry stays selected and disabled, named with its status; the first option is never taken for it.
		const outside = m.modelSelection(rowFor({ provider: "ghost", modelId: "ghost-9" }), MODELS, "ready");
		deepStrictEqual([outside.state, outside.disabled, outside.value], ["ready", false, "saved"]);
		deepStrictEqual(outside.current, { kind: "unknown", key: "saved", label: "ghost/ghost-9 (목록에 없음)", provider: "ghost", modelId: "ghost-9" });
		// Half of a pair (a legacy entry) names the half it has and that it cannot be checked.
		deepStrictEqual(m.modelSelection(rowFor({ modelId: "model-x" }), MODELS, "ready").current, { kind: "partial", key: "saved", label: "?/model-x (확인 불가)", provider: null, modelId: "model-x" });
		deepStrictEqual(m.modelSelection(rowFor({ provider: "provider-a", modelId: " " }), MODELS, "ready").current, { kind: "partial", key: "saved", label: "provider-a/? (확인 불가)", provider: "provider-a", modelId: null });
		strictEqual(m.modelSelection(rowFor({ provider: "provider-a", modelId: " " }), MODELS, "ready").value, "saved");
		// A partly written catalog entry must not turn a partial saved selection into a listed choice.
		const partial = m.modelSelection(rowFor({ modelId: "model-x" }), [{ provider: null, id: "model-x" }, ...MODELS], "ready");
		deepStrictEqual([partial.value, partial.current?.kind, partial.groups.map((group) => group.provider)], ["saved", "partial", ["provider-a", "provider-b"]]);
		// While the list loads, failed or came back empty, choosing is disabled and the saved pair is shown as it is, never dropped or replaced.
		for (const [status, options, state] of [["loading", null, "loading"], ["idle", null, "loading"], ["failed", null, "failed"], ["ready", [], "empty"]] as const) {
			const view = m.modelSelection(rowFor({ provider: "provider-b", modelId: "model-x" }), options, status);
			deepStrictEqual([status, view.state, view.disabled, view.value, view.current, view.groups], [status, state, true, "saved", { kind: "saved", key: "saved", label: "provider-b/model-x", provider: "provider-b", modelId: "model-x" }, []]);
			deepStrictEqual([status, m.modelSelection(rowFor(null), options, status).value, m.modelSelection(rowFor(null), options, status).current], [status, "", null]);
		}
		// Entries that are not provider/id objects are not options; a name-less option is named by its id.
		strictEqual(m.modelSelection(rowFor(null), [null, { provider: 1, id: "x" }, "x", { provider: "", id: "x" }], "ready").state, "empty");
		deepStrictEqual(m.modelSelection(rowFor(null), [{ provider: "p", id: "q" }], "ready").groups, [{ provider: "p", options: [{ key: "p/q", provider: "p", id: "q", name: "q" }] }]);
		for (const name of ["", undefined, 7]) {
			const choice = m.modelSelection(rowFor({ provider: "p", modelId: "q" }), [{ provider: "p", id: "q", name }], "ready");
			strictEqual(choice.current?.label, "q", "a selected model without a usable name displays its ID");
			strictEqual(choice.groups[0]?.options[0]?.name, "q");
		}
	} },
	// Improvement 348 model lanes (B-t26-3): an option the gateway marks unavailable for agents, or one on a lane agents cannot use,
	// is never offered; a saved pair is unavailable only when that exact provider and model is, never because of a neighbour.
	{ name: "model-selection-offers-no-agent-unavailable-or-unsupported-lane-option-and-marks-only-the-exact-saved-pair-unavailable", run: ({ agents: m }) => {
		const fresh = m.editorState({ registry: REGISTRY }, "new");
		const rowFor = (value: unknown) => {
			const row = m.editorRows(value === null ? fresh : m.setField(fresh, "model", value)).find((r) => r.kind === "field" && r.name === "model");
			if (!row || row.kind !== "field") throw new Error("model row missing");
			return row;
		};
		const options = [...MODELS, { provider: "provider-c", id: "model-z", name: "Z", agentUnavailable: true },
			{ provider: "provider-c", id: "model-x", name: "X (C)", agentUnavailable: true }, { provider: "provider-b", id: "model-q", name: "Q", agentUnavailable: true },
			{ provider: "cursor", id: "model-w", name: "W" }];
		const offered = (view: { groups: readonly { provider: string; options: readonly { key: string }[] }[] }) => view.groups.flatMap((group) => group.options.map((option) => option.key));
		deepStrictEqual(offered(m.modelSelection(rowFor(null), options, "ready")), ["provider-a/model-x", "provider-a/model-y", "provider-b/model-x"]);
		const unavailable = m.modelSelection(rowFor({ provider: "provider-c", modelId: "model-z" }), options, "ready");
		deepStrictEqual([unavailable.value, unavailable.current?.kind, unavailable.current?.key, unavailable.current?.provider, unavailable.current?.modelId], ["saved", "unavailable", "saved", "provider-c", "model-z"]);
		deepStrictEqual(m.modelSelection(rowFor({ provider: "cursor", modelId: "model-w" }), options, "ready").current?.kind, "unavailable");
		// provider-c/model-x and provider-b/model-q are unavailable neighbours (same id, same provider) of the listed pair.
		const listed = m.modelSelection(rowFor({ provider: "provider-b", modelId: "model-x" }), options, "ready");
		deepStrictEqual([listed.value, listed.current?.kind, listed.current?.label], ["provider-b/model-x", "listed", "Model X (B)"]);
	} },
	{ name: "model-select-value-is-the-exact-chosen-option-pair-the-empty-entry-clears-and-anything-else-is-refused", run: ({ agents: m }) => {
		deepStrictEqual(m.modelSelectValue(MODELS, "provider-b/model-x"), { value: { provider: "provider-b", modelId: "model-x" } });
		deepStrictEqual(m.modelSelectValue(MODELS, "provider-a/model-x"), { value: { provider: "provider-a", modelId: "model-x" } });
		deepStrictEqual(m.modelSelectValue(MODELS, ""), { value: undefined });
		deepStrictEqual(m.modelSelectValue(null, ""), { value: undefined });
		for (const key of ["saved", "model-x", "provider-c/model-x", "provider-a/", "/model-x", "Provider-a/model-x", undefined, null, 0]) ok(m.modelSelectValue(MODELS, key as never).error, String(key));
		ok(m.modelSelectValue(null, "provider-a/model-x").error);
		ok(m.modelSelectValue(MODELS, { toString: () => "provider-a/model-x" }).error, "a key must match without coercion");
		ok(m.modelSelectValue([{ provider: "provider-a", id: "model-x" }, 7, { provider: "provider-a" }], "provider-a/model-x").value);
		// Two options with one key (a provider name carrying a slash) cannot be told apart, so neither is chosen.
		ok(m.modelSelectValue([{ provider: "a/b", id: "c", name: "1" }, { provider: "a", id: "b/c", name: "2" }], "a/b/c").error);
		strictEqual(m.modelOptionKey({ provider: "provider-a", id: "model-x", name: "n" }), "provider-a/model-x");
		// The row's apply path reads the resolved choice through widgetValue: the pair, the empty entry, and nothing else.
		const modelField = m.editorFields(REGISTRY).find((f) => f.name === "model");
		if (!modelField) throw new Error("model field missing");
		deepStrictEqual(m.widgetValue(modelField, { provider: "provider-b", modelId: "model-x" }), { value: { provider: "provider-b", modelId: "model-x" } });
		deepStrictEqual(m.widgetValue(modelField, ""), { value: undefined });
		deepStrictEqual(m.widgetValue(modelField, undefined), { value: undefined });
		for (const input of ["provider-b/model-x", { provider: "provider-b" }, { modelId: "model-x" }, { provider: " ", modelId: "model-x" }, 7, []]) ok(m.widgetValue(modelField, input as never).error, JSON.stringify(input));
	} },
	// Improvement 348 (A07): a legacy half pair the user did not touch is saved exactly as written beside other edits, and the pair check runs once the model is touched.
	{ name: "an-untouched-partial-model-entry-is-saved-verbatim-beside-other-edits-and-validated-only-once-the-model-is-touched", run: ({ agents: m }) => {
		const source = "---\nname: 면접관\ndescription: d\nmodel:\n  modelId: model-x\n---\nbody\n";
		const state = m.editorState({ ...DETAIL, source, fields: { name: "면접관", description: "d", model: { modelId: "model-x" } }, origins: { name: "agent", description: "agent", model: "agent", "model.modelId": "agent" }, defaultsFields: {} }, "agent");
		deepStrictEqual(m.validateEditor(state), []);
		const edited = m.setField(state, "description", "e");
		deepStrictEqual(m.validateEditor(edited), []);
		strictEqual(m.composeSource(edited), "---\nname: 면접관\ndescription: e\nmodel:\n  modelId: model-x\n---\nbody\n");
		strictEqual(m.unchangedSource({ ...state, serverSource: source }), true);
		// Touching the pair brings the check back: a chosen pair and a cleared one pass, half a pair is refused.
		deepStrictEqual(m.validateEditor(m.setField(state, "model", { provider: "provider-a", modelId: "model-x" })), []);
		deepStrictEqual(m.validateEditor(m.setField(state, "model.provider", " ")).map((e) => e.name), ["model"]);
		deepStrictEqual(m.validateEditor(m.setField(state, "model", { modelId: "model-x" })).map((e) => e.name), ["model"]);
		deepStrictEqual(m.validateEditor(m.clearField(state, "model")), []);
		strictEqual(m.composeSource(m.clearField(state, "model")), "---\nname: 면접관\ndescription: d\n---\nbody\n");
		const named = m.setField(m.setField(m.editorState({ registry: REGISTRY }, "new"), "name", "n"), "description", "d");
		deepStrictEqual(m.validateEditor(m.setField(named, "model.modelId", "x")).map((e) => e.name), ["model"]);
		deepStrictEqual(m.validateEditor(m.setField(named, "model", { provider: "p", modelId: "x" })), []);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/agents.js", anchor: "export function deleteEnabled" },
	{ file: "web/agents.js", anchor: "export function applyAgentUpdate" },
	{ file: "web/agents.js", anchor: "export function applyAgentApplied" },
	{ file: "web/agents.js", anchor: "export function sidebarItems" },
	{ file: "web/agents.js", anchor: "export function headerView" },
	{ file: "web/agents.js", anchor: "export function staleNotice" },
	{ file: "web/agents.js", anchor: "export function speakerView" },
	{ file: "web/agents.js", anchor: "export function editorFields" },
	{ file: "web/agents.js", anchor: "export function topLevelKeys" },
	{ file: "web/agents.js", anchor: "export function editorRows" },
	{ file: "web/agents.js", anchor: "export function modelOptionKey" },
	{ file: "web/agents.js", anchor: "export function modelSelection" },
	{ file: "web/agents.js", anchor: "export function modelSelectValue" },
	{ file: "web/agents.js", anchor: "export function composeSource" },
	{ file: "web/agents.js", anchor: "export function validateEditor" },
	{ file: "web/agents.js", anchor: "export function widgetValue" },
	{ file: "web/agents.js", anchor: "export function skillOptions" },
	{ file: "web/agents.js", anchor: "export function saveRequest" },
	{ file: "web/agents.js", anchor: "export function createDraftSaver" },
	{ file: "web/agents.js", anchor: "export function createPreviewRequester" },
	{ file: "web/agents.js", anchor: "export function draftRows" },
	{ file: "web/agents.js", anchor: "export function previewRequest" },
	{ file: "web/agents.js", anchor: "export function previewState" },
	{ file: "web/agents.js", anchor: "function inheritedFields(" },
	{ file: "web/agents.js", anchor: "function applyLayer(" },
	{ file: "web/agents.js", anchor: "export function capabilities" },
	{ file: "web/agents.js", anchor: "export function unchangedSource" },
	{ file: "web/agents.js", anchor: "export function saveOutcome" },
	{ file: "web/agents.js", anchor: "export function saveErrorLine" },
	{ file: "web/agents.js", anchor: "export function applyNowTarget" },
	{ file: "web/agents.js", anchor: "export function applyNowShown" },
	{ file: "web/agents.js", anchor: "export function rotateRequest" },
	{ file: "web/agents.js", anchor: "export function applyWatch" },
	{ file: "web/agents.js", anchor: "export function applyLine" },
	{ file: "web/agents.js", anchor: "export function reconcileAgents" },
	{ file: "web/agents.js", anchor: "export function freshListAnswer" },
	{ file: "web/agents.js", anchor: "export function splitSource" },
	{ file: "web/agents.js", anchor: "export function mainConversations" },
	{ file: "web/agents.js", anchor: "function agentConversations" },
	{ file: "web/agents.js", anchor: "export function shownConversation" },
	{ file: "web/agents.js", anchor: "export function emitScalar" },
	{ file: "web/agents.js", anchor: "export function trashRows" },
	{ file: "web/agents.js", anchor: "export function fileRows" },
	{ file: "web/agents.js", anchor: "export function fileAreas" },
	{ file: "web/agents.js", anchor: "export function uploadedLine" },
	{ file: "web/agents.js", anchor: "export function deletableFile" },
	{ file: "web/agents.js", anchor: "export function fileTrashRows" },
	{ file: "web/agents.js", anchor: "export function queuedUploadRows" },
	{ file: "web/agents.js", anchor: "export function draftFileList" },
	{ file: "web/agents.js", anchor: "export function uploadsAfterCreate" },
	{ file: "web/agents.js", anchor: "export function uploadRows" },
	{ file: "web/agents.js", anchor: "export function nextUpload" },
	{ file: "web/agents.js", anchor: "export function advanceUpload" },
	{ file: "web/agents.js", anchor: "export function retryUpload" },
	{ file: "web/agents.js", anchor: "export function uploadSummary" },
	{ file: "web/agents.js", anchor: "export function errorLine" },
	{ file: "web/agents.js", anchor: "function parsePlain(raw)" },
	{ file: "web/agents.js", anchor: "function stripComment(line)" },
	{ file: "src/hub.ts", anchor: "export function allowedAgentCommands" },
];

/** Improvement 348: the model row's regions alone, for the bounded second sample of test/mutation/agent-web.test.ts (12 mutants, 120 s). */
export const MODEL_SELECT_REGIONS: readonly MutationRegion[] = [
	{ file: "web/agents.js", anchor: "export const FIELD_PRESENTATION" },
	{ file: "web/agents.js", anchor: "export function editorRows" },
	{ file: "web/agents.js", anchor: "export function modelOptionKey" },
	{ file: "web/agents.js", anchor: "export function modelSelection" },
	{ file: "web/agents.js", anchor: "export function modelSelectValue" },
	{ file: "web/agents.js", anchor: "export function validateEditor" },
];

/** Imports what the guards test from a mutant tree the suite prepared: the web module beside `root`, src/hub.ts under `src`. */
export const load = async (src: string, root: string): Promise<Modules> => {
	const web = existsSync(join(root, "agents.js")) ? join(root, "agents.js") : join(ROOT, "web/agents.js");
	const hub = existsSync(join(src, "hub.ts")) ? join(src, "hub.ts") : join(ROOT, "src/hub.ts");
	// The guards compare the Korean texts; the i18n runtime sits beside the module the guards load.
	const i18n = await import(join(web, "../i18n.js"));
	i18n.setLanguage("ko");
	return { agents: await import(web) as typeof Agents, hub: () => import(hub), i18n };
};
