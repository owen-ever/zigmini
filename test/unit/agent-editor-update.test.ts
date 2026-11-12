import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setLanguage, t } from "../../web/i18n.js";
import agentStrings from "../../web/i18n/agents.js";
import * as agents from "../../web/agents.js";
import { GUARDS } from "./agent-editor-update.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Ledger gap T11-A4 (agent-collaboration-292): the open agent editor follows a definition changed elsewhere (a revoked
// collaboration target) through agent.updated. The guard cases are the mutation watchers of web/agents.js editorUpdateAction;
// the cases below run app.js's receiveAgentUpdate and reloadOpenEditor over fakes.
setLanguage("ko");

for (const guard of GUARDS) test(`guard: ${guard.name}`, () => guard.run({ agents }));

const APP = readFileSync(join(import.meta.dir, "../../web/app.js"), "utf8");
type Wired = { receiveAgentUpdate(data: unknown): void; reloadOpenEditor(id: string): Promise<void> };

function wire(editor: Record<string, unknown> | null, options: { saving?: boolean; detail?: Record<string, unknown> } = {}) {
	const calls: { api: unknown[]; status: [string, string][]; rendered: number; previews: unknown[] } = { api: [], status: [], rendered: 0, previews: [] };
	const reloaded = Promise.withResolvers<void>();
	const agentView = { open: true, view: "editor", editor, load: 3 };
	const fns = appFunctions<Wired>(APP, ["receiveAgentUpdate", "reloadOpenEditor"], {
		applyAgentUpdate: (list: unknown[], conversations: unknown[]) => ({ agents: list, conversations, removedConv: null, restoredConv: null }),
		agentState: { list: [] }, writeAgents: () => {}, state: { conversations: [], current: "main" }, selectConversation: () => {},
		renderConversations: () => {}, renderAgentHeader: () => {}, repaintSpeaker: () => {}, renderAgentList: () => {}, refreshTargetRows: () => {},
		agentView, editorSaving: options.saving ?? false, editorUpdateAction: agents.editorUpdateAction, editorState: agents.editorState,
		AGENTS_PATH: agents.AGENTS_PATH, t,
		agentApi: async (request: unknown) => { calls.api.push(request); return options.detail; },
		capabilityPreview: { discard: () => {} }, resetPreview: (fields: unknown) => { calls.previews.push(fields); },
		renderAgentEditor: () => { calls.rendered += 1; reloaded.resolve(); },
		showAgentStatus: (text: string, kind: string) => { calls.status.push([text, kind]); if (kind === "error") reloaded.resolve(); },
	});
	return { fns, calls, agentView, reloaded: reloaded.promise };
}

test("an agent.updated with a new sha reloads the open untouched editor of that agent from the gateway", async () => {
	const detail = { id: "aaaaaaaa", definitionSha: "sha-2", source: "---\nname: 요약가\ncollaboration:\n  targets: []\n---\n본문\n", registry: [], fields: { name: "요약가" } };
	const rig = wire({ kind: "agent", id: "aaaaaaaa", definitionSha: "sha-1", dirty: false }, { detail });
	rig.fns.receiveAgentUpdate({ id: "aaaaaaaa", definitionSha: "sha-2" });
	await rig.reloaded;
	expect(rig.calls.api).toEqual([{ method: "GET", path: "/api/agents/aaaaaaaa" }]);
	expect(rig.agentView.editor).toMatchObject({ kind: "agent", id: "aaaaaaaa", definitionSha: "sha-2", dirty: false });
	expect(rig.calls.rendered).toBe(1);
	expect(rig.calls.previews).toEqual([{ name: "요약가" }]);
	expect(rig.calls.status).toEqual([[t("agents.changedElsewhere.reloaded"), "ok"]]);
});

test("an edited editor keeps its edits and says the definition changed elsewhere; nothing is fetched", () => {
	const editor = { kind: "agent", id: "aaaaaaaa", definitionSha: "sha-1", dirty: true };
	const rig = wire(editor);
	rig.fns.receiveAgentUpdate({ id: "aaaaaaaa", definitionSha: "sha-2" });
	expect(rig.calls.api).toEqual([]);
	expect(rig.agentView.editor).toBe(editor);
	expect(rig.calls.status).toEqual([[t("agents.changedElsewhere"), "error"]]);
});

test("the editor's own save in flight, another agent's update and a closed dialog leave the editor alone", () => {
	for (const [label, rig, data] of [
		["own save", wire({ kind: "agent", id: "aaaaaaaa", definitionSha: "sha-1", dirty: true }, { saving: true }), { id: "aaaaaaaa", definitionSha: "sha-2" }],
		["other agent", wire({ kind: "agent", id: "aaaaaaaa", definitionSha: "sha-1", dirty: false }), { id: "bbbbbbbb", definitionSha: "sha-9" }],
	] as const) {
		rig.fns.receiveAgentUpdate(data);
		expect([label, rig.calls.api, rig.calls.status]).toEqual([label, [], []]);
	}
	const closed = wire({ kind: "agent", id: "aaaaaaaa", definitionSha: "sha-1", dirty: false });
	closed.agentView.open = false;
	closed.fns.receiveAgentUpdate({ id: "aaaaaaaa", definitionSha: "sha-2" });
	expect([closed.calls.api, closed.calls.status]).toEqual([[], []]);
});

test("both dictionaries carry the two editor lines", () => {
	for (const lang of ["en", "ko"] as const) {
		for (const key of ["agents.changedElsewhere", "agents.changedElsewhere.reloaded"]) expect(typeof agentStrings[lang][key as keyof typeof agentStrings.en]).toBe("string");
	}
});
