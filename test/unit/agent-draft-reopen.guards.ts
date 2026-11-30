import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as Agents from "../../web/agents.js";
import { t } from "../../web/i18n.js";
import { appFunctions } from "./settings-i18n-web.guards.ts";
import { BASE, fixture, load as loadApi } from "./agent-api.guards.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export interface Modules {
	readonly agents: typeof Agents;
	readonly app: string;
}

const ROOT = join(import.meta.dir, "../..");

async function rejectedReopen(m: Modules, outcome: "pending-reject" | "settled-reject" | "timeout"): Promise<void> {
	await fixture(await loadApi(join(ROOT, "src")), async ({ api }) => {
		// Given a real stored older draft and a newer editor state whose PUT has not reached storage.
		const id = "aaaaaaaaaaaa";
		const held = Promise.withResolvers<void>();
		const started = Promise.withResolvers<void>();
		let hold = false;
		let gets = 0;
		const request = async (req: Agents.ApiRequest) => {
			if (req.method === "GET" && req.path === `${m.agents.DRAFTS_PATH}/${id}`) gets += 1;
			if (hold && req.method === "PUT") {
				started.resolve();
				await held.promise;
			}
			const response = await api.handle(new Request(`http://fixture.invalid${req.path}`, {
				method: req.method, headers: req.headers, body: req.body,
			}), true);
			const body = await response.json();
			if (!response.ok) throw Object.assign(new Error("draft request refused"), { status: response.status, code: body.error });
			return body;
		};
		await request({ method: "PUT", path: `${m.agents.DRAFTS_PATH}/${id}`, headers: { "content-type": "application/json" },
			body: JSON.stringify({ source: BASE, kind: "new", files: [{ name: "old.txt", size: 3 }] }) });
		const view: {
			open: boolean; view: string; editor: Agents.EditorState | null; load: number;
			preview: { status: string; fields: unknown; seq: number; pending: boolean };
		} = { open: true, view: "editor", editor: null, load: 0, preview: { status: "loading", fields: null, seq: 0, pending: false } };
		const status = { text: "", kind: "" };
		const draftStatus = { textContent: "", className: "", setAttribute() {} };
		const noop = () => {};
		const button = { setAttribute: noop, focus: noop };
		const els = { el: { hidden: false }, body: { replaceChildren: noop }, toggle: button, manage: button, nav: {}, title: button };
		const timers = new Map<unknown, () => void>();
		const deadlines = new Map<unknown, () => void>();
		let handle = 0;
		const autosave: Agents.DraftSaver = m.agents.createDraftSaver<Agents.EditorState>((state) => fns.saveDraft(state), {
			setTimer: (fn) => { const id = ++handle; timers.set(id, fn); return id; },
			clearTimer: (id) => { timers.delete(id); },
		});
		const fns = appFunctions<{
			openDraft(id: string): Promise<void>;
			saveDraft(state: Agents.EditorState): Promise<unknown>;
			closeAgents(): void;
			openAgents(): void;
			commitEditor(state: Agents.EditorState): void;
			queueNewAgentFiles(files: File[]): void;
		}>(m.app, ["openDraft", "saveDraft", "setDraftStatus", "closeAgents", "openAgents", "showAgentView", "commitEditor", "queueNewAgentFiles", "resetPreview"], {
			...m.agents, agentView: view, agentApi: request, agentEls: els, draftAutosave: autosave, t,
			HTMLElement: class {}, document: { body: {}, activeElement: null, contains: () => false, getElementById: () => draftStatus },
			uiLocale: () => "en", capabilityPreview: { discard: noop, touch: noop, flush: noop },
			setTimeout: (fn: () => void) => { const id = ++handle; deadlines.set(id, fn); return id; },
			clearTimeout: (id: unknown) => { deadlines.delete(id); },
			renderAgentEditor: noop, renderAgentList: noop, refreshDrafts: noop, redrawUploadRows: noop,
			showAgentStatus: (text: string, kind = "") => { status.text = text; status.kind = kind; },
		});
		const editor = (): Agents.EditorState => {
			if (!view.editor) throw new Error("expected open draft editor");
			return view.editor;
		};
		try {
			await fns.openDraft(id);
			hold = true;
			fns.queueNewAgentFiles([new File(["12345678"], "new.txt")]);
			fns.commitEditor(m.agents.setBody(editor(), "UNSAVED IMPORTANT TEXT\n"));
			autosave.flush();
			await started.promise;
			strictEqual(autosave.latest(id)?.body, "UNSAVED IMPORTANT TEXT\n");
			fns.closeAgents();
			fns.openAgents();
			if (outcome === "settled-reject") {
				held.reject(new Error("network disconnected"));
				await autosave.settle(id);
			}
			// When reopening encounters the rejected pending save (or its already settled failure).
			const reopening = fns.openDraft(id);
			if (outcome === "pending-reject") held.reject(new Error("network disconnected"));
			if (outcome === "timeout") {
				strictEqual(deadlines.size, 1);
				for (const deadline of deadlines.values()) deadline();
			}
			await reopening;
			// Then local data is visible, not replaced by GET; the next real edit persists that data.
			strictEqual(editor().body, "UNSAVED IMPORTANT TEXT\n");
			deepStrictEqual(editor().draftFiles, [{ name: "new.txt", size: 8 }]);
			strictEqual(gets, 1);
			if (outcome === "timeout") {
				strictEqual(status.kind, "warn");
				strictEqual(status.text, t("agents.draft.unsettled"));
				strictEqual(draftStatus.className, "pe-draft-status");
			} else {
				strictEqual(draftStatus.className, "pe-draft-status warn");
				ok(draftStatus.textContent.length > 0);
			}
			hold = false;
			held.resolve();
			await autosave.settle(id);
			fns.commitEditor(m.agents.setBody(editor(), `${editor().body}NEXT EDIT\n`));
			await autosave.settle(id);
			const persisted = await request(m.agents.draftLoadRequest(id));
			strictEqual(persisted.source, "---\nname: Interviewer\ndescription: Practice\n---\nUNSAVED IMPORTANT TEXT\nNEXT EDIT\n");
			deepStrictEqual(persisted.files, [{ name: "new.txt", size: 8 }]);
			strictEqual(draftStatus.className, "pe-draft-status ok");
			strictEqual(timers.size, 0);
			const priorGets = gets;
			draftStatus.textContent = "";
			draftStatus.className = "";
			fns.closeAgents();
			fns.openAgents();
			await fns.openDraft(id);
			strictEqual(gets, priorGets + 1);
			strictEqual(editor().body, "UNSAVED IMPORTANT TEXT\nNEXT EDIT\n");
			strictEqual(draftStatus.className, "");
		} finally {
			hold = false;
			held.resolve();
			await autosave.settle(id);
		}
	});
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "bug 295: rejected pending reopen preserves text and file metadata through the next real save", run: (m) => rejectedReopen(m, "pending-reject") },
	{ name: "bug 295: reopening after a save already failed preserves local data through the next real save", run: (m) => rejectedReopen(m, "settled-reject") },
	{ name: "bug 295: a delayed save retains local data without being reported as a failed save", run: (m) => rejectedReopen(m, "timeout") },
	{ name: "bug 295: saver distinguishes rejected and successful writes without poisoning later writes", async run({ agents }) {
		const held = Promise.withResolvers<void>();
		let result: void | boolean | Promise<void> = held.promise;
		const saver = agents.createDraftSaver<{ draftId: string }>(() => result, { setTimer: () => 1, clearTimer: () => {} });
		saver.touch({ draftId: "aaaaaaaaaaaa" });
		const settling = saver.settle("aaaaaaaaaaaa");
		held.reject(new Error("network disconnected"));
		strictEqual(await settling, false);
		strictEqual(await saver.settle("bbbbbbbbbbbb"), true);
		result = false;
		saver.touch({ draftId: "aaaaaaaaaaaa" });
		strictEqual(await saver.settle("aaaaaaaaaaaa"), false);
		result = undefined;
		saver.touch({ draftId: "aaaaaaaaaaaa" });
		strictEqual(await saver.settle("aaaaaaaaaaaa"), true);
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/app.js", anchor: "const local = saved === false", lines: 1 },
	{ file: "web/app.js", anchor: 'if (local && saved === false) setDraftStatus', lines: 1 },
	{ file: "web/agents.js", anchor: "lane.saved = result !== false;", lines: 1 },
	{ file: "web/agents.js", anchor: "lane.inflight = Promise.resolve(result).then((saved)", lines: 1 },
	{ file: "web/agents.js", anchor: "return lane.saved !== false;", lines: 1 },
];

export async function load(_src: string, root: string): Promise<Modules> {
	const agents = await import(join(root, "web/agents.js"));
	return { agents, app: readFileSync(join(root, "web/app.js"), "utf8") };
}
