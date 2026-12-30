import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setLanguage, t } from "../../web/i18n.js";
import agentStrings from "../../web/i18n/agents.js";
import * as agents from "../../web/agents.js";
import * as collaboration from "../../web/collaboration.js";
import { registryMetadata } from "../../src/agent/fields.ts";
import { parseAgentDefinition } from "../../src/agent/definition.ts";
import { dictionaryProblems } from "./i18n-dictionaries.ts";
import { cssDeclared, PHONE } from "../fixtures/web-page.ts";
import { GUARDS } from "./agent-collaboration-web.guards.ts";
import { cssRules } from "./sendmode-web.guards.ts";
import { appFunction } from "./settings-i18n-web.guards.ts";

// Web side of agent collaboration (agent-collaboration-292 task 11, C-10). The guard cases are the mutation watchers of
// web/collaboration.js (test/mutation/agent-collaboration-web.test.ts runs them against mutated copies); the cases below
// check the editor row, the file rows, the dictionaries and the app.js / style.css contract the browser QA selects on.
setLanguage("ko");

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const modules = { collaboration };
const REGISTRY = registryMetadata();

test("C-10 editor: the gateway's hidden collaboration rows are drawn as a group and a directional targets check list, and the value is saved as ids", () => {
	const fields = agents.editorFields(REGISTRY);
	expect(fields.find((f) => f.name === "collaboration")).toMatchObject({ widget: "group", hidden: false, label: "협업" });
	expect(fields.find((f) => f.name === "collaboration.targets")).toMatchObject({ widget: "targets", hidden: false, label: "요청을 보낼 수 있는 에이전트" });
	const detail = { id: "aaaaaaaa", name: "요약가", source: "---\nname: 요약가\ndescription: d\ncollaboration:\n  targets:\n    - bbbbbbbb\n---\nbody\n", registry: REGISTRY,
		fields: { name: "요약가", description: "d", collaboration: { targets: ["bbbbbbbb"] } }, origins: { name: "agent", description: "agent", collaboration: "agent", "collaboration.targets": "agent" } };
	const state = agents.editorState(detail, "agent");
	const rows = agents.editorRows(state);
	expect(rows.map((r) => r.name)).toContain("collaboration");
	const targets = rows.find((r) => r.kind === "field" && r.name === "collaboration.targets");
	expect(targets).toMatchObject({ kind: "field", widget: "targets", value: ["bbbbbbbb"], own: true, origin: "agent", clearable: true });
	expect(targets && targets.kind === "field" ? agents.widgetValue(targets, ["cccccccc", "bbbbbbbb", "cccccccc"]) : null).toEqual({ value: ["cccccccc", "bbbbbbbb"] });
	expect(targets && targets.kind === "field" ? agents.widgetValue(targets, []) : null).toEqual({ value: [] });
	const saved = agents.composeSource(agents.setField(state, "collaboration.targets", ["cccccccc"]));
	expect(parseAgentDefinition(saved).fields).toEqual({ name: "요약가", description: "d", collaboration: { targets: ["cccccccc"] } });
	expect(saved).not.toContain("bbbbbbbb");
	expect(agents.composeSource(agents.clearField(state, "collaboration.targets"))).toBe("---\nname: 요약가\ndescription: d\n---\nbody\n");
	// A new agent starts with the package default (no targets) and the row is still offered.
	const fresh = agents.editorRows(agents.editorState({ registry: REGISTRY }, "new"));
	expect(fresh.find((r) => r.name === "collaboration.targets")).toMatchObject({ kind: "field", widget: "targets", value: [], own: false, origin: "package" });
});

test("C-10 files: the gateway's origin rides on the file rows and app.js draws it as a tag with the copy delete text", () => {
	const rows = agents.fileRows([
		{ path: "source", type: "directory", size: 0, area: "source", modifiedAt: null },
		{ path: "source/a.md", type: "file", size: 3, area: "source", modifiedAt: null, origin: "user-upload" },
		{ path: "source/b.md", type: "file", size: 3, area: "source", modifiedAt: null, origin: "collaboration-copy" },
		{ path: "source/c.md", type: "file", size: 3, area: "source", modifiedAt: null, origin: "other" },
		{ path: "outputs/r.md", type: "file", size: 3, area: "outputs", modifiedAt: null },
	]);
	expect(rows.map((row) => [row.path, row.origin])).toEqual([["outputs/r.md", null], ["source", null], ["source/a.md", "user-upload"], ["source/b.md", "collaboration-copy"], ["source/c.md", null]]);
	const app = read("web/app.js");
	const area = appFunction(app, "renderFileArea");
	expect(area).toContain("const originTag = fileOriginLabel(file);");
	expect(area).toContain("peSpan(`pe-file-origin ${originTag.origin}`, originTag.text)");
	expect(appFunction(app, "renderFileConfirm")).toContain("text.textContent = fileDeleteText(file);");
	const origin = (property: string) => cssDeclared(read("web/style.css"), ".pe-file-origin.collaboration-copy", property);
	expect([origin("color"), origin("border-color")]).toEqual(["var(--accent-ink)", "var(--accent-ink)"]);
});

test("C-10 dictionaries: every collaboration key exists in English and Korean, the Korean is polite speech and the English carries no Korean", () => {
	expect(dictionaryProblems(agentStrings)).toEqual([]);
	const en = agentStrings.en as Record<string, string>, ko = agentStrings.ko as Record<string, string>;
	const keys = Object.keys(en).filter((key) => key.startsWith("collab.") || key.startsWith("agents.targets.") || key.startsWith("agents.field.collaboration") || key.startsWith("agents.file.origin") || key === "agents.file.delete.copy");
	expect(keys.length).toBeGreaterThanOrEqual(60);
	for (const key of keys) {
		expect(ko[key], key).toBeTruthy();
		expect(en[key], key).not.toMatch(/[\u3131-\uD79D]/);
		// Sentences end politely (-니다/-세요, a closing bracket or placeholder may follow); labels and short words carry no ending.
		if (/[.!]$/.test(ko[key]!)) expect(ko[key], key).toMatch(/(니다|세요)[^가-힣]*$/);
	}
	for (const state of collaboration.REQUEST_STATES) expect(ko[`collab.state.${state}`], state).toBeTruthy();
	setLanguage("en");
	expect(collaboration.stateLabel("unresolved_delivery")).toBe("Delivery unconfirmed");
	expect(collaboration.cardView(collaboration.applyCollaborationEvent(collaboration.emptyCards(), { type: "message.collaboration", seq: 1, data: { requestId: "r", direction: "request", outgoing: true } }).cards.get("r")!, { agents: [], agentId: null, mainName: "Zig" }).title).toBe("Collaboration request sent");
	setLanguage("ko");
});

test("C-10 app.js: one card per request with the QA selectors, actions through the owner routes, the listing after the first page and on reconnect, and a reset per conversation", () => {
	const app = read("web/app.js");
	expect(app).toContain('import { applyCollaborationEvent, applyRequestReceipt, artifactPath, cancelOutcome, cancelRequest, cardView, downloadOutcome, emptyCards, fileDeleteText, fileOriginLabel, isCollaborationFallback, listingOutcome, listingRequest, mergeRequestListing, targetOptions } from "./collaboration.js";');
	const render = appFunction(app, "renderEvent");
	for (const type of ["message.collaboration", "agent.collaboration.status", "agent.collaboration.blocked", "agent.collaboration.waiting_owner", "agent.collaboration.delivery_unknown"]) expect(render).toContain(`case "${type}":`);
	expect(render).toContain("renderCollaborationEvent(e, fromHistory);");
	const build = appFunction(app, "buildCollaborationCard");
	expect(build).toContain('make("div", "collaboration-card")');
	expect(build).toContain("el.dataset.requestId = card.requestId;");
	const fill = appFunction(app, "fillCollaborationCard");
	expect(fill).toContain('cancel.dataset.action = "collaboration-cancel";');
	expect(fill).toContain('recheck.dataset.action = "collaboration-recheck";');
	expect(fill).toContain("cancel.disabled = cancelRequest(card) === null;");
	expect(fill).toContain("if (view.cancellable) {");
	expect(fill).toContain("el.replaceChildren(...children);");
	const files = appFunction(app, "collaborationFileList");
	expect(files).toContain("li.dataset.artifactId = file.artifactId;");
	expect(files).toContain('download.dataset.action = "collaboration-download";');
	// A later event updates the drawn card in place; only the first event of a request draws a card (no duplicates on replay).
	const onEvent = appFunction(app, "renderCollaborationEvent");
	expect(onEvent).toContain("if (!outcome.requestId || !outcome.change) return;");
	expect(onEvent).toContain("if (existing) fillCollaborationCard(existing, card);");
	expect(onEvent).toContain('else if (outcome.change === "created") out(buildCollaborationCard(card));');
	expect(appFunction(app, "collaborationCardEl")).toContain("sink?.querySelector(selector) ?? els.messages.querySelector(selector)");
	// The owner actions: a refusal becomes the card's status line, a receipt moves the state, a download is checked against both digests.
	const cancel = appFunction(app, "cancelCollaboration");
	expect(cancel).toContain("const outcome = cancelOutcome(status, body, requestId);");
	expect(cancel).toContain("if (outcome.ok) collab.cards = applyRequestReceipt(collab.cards, requestId, body).cards;");
	expect(cancel).toContain("setCollaborationLine(requestId, outcome.line, !outcome.ok);");
	const download = appFunction(app, "downloadCollaborationFile");
	expect(download).toContain('header: res.headers.get("x-zgw-artifact-sha256")');
	expect(download).toContain("if (outcome.ok && blob) saveBlob(blob, name);");
	expect(appFunction(app, "sha256Hex")).toContain("if (!globalThis.crypto?.subtle) return null;");
	expect(appFunction(app, "loadCollaborationListing")).toContain("const merged = mergeRequestListing(collab.cards, body);");
	expect(appFunction(app, "applyHistoryPage")).toContain('if (page.mode !== "before" && collab.cards.size > 0) void loadCollaborationListing(state.current);');
	expect(appFunction(app, "clearMessages")).toContain("resetCollaboration(conv);");
	expect(app).toContain("case \"collaboration-cancel\": void cancelCollaboration(requestId, button); break;");
	expect(app).toContain("case \"collaboration-recheck\": void loadCollaborationListing(collab.conv, requestId); break;");
	expect(app).toContain("case \"collaboration-download\": void downloadCollaborationFile(requestId, button.closest(\"[data-artifact-id]\"), button); break;");
	// The targets row and its refresh when the agent list changes; names on cards follow the agent list too.
	expect(appFunction(app, "renderEditorRow")).toContain('} else if (row.widget === "targets") {');
	const control = appFunction(app, "renderTargetsControl");
	expect(control).toContain('const selfId = agentView.editor?.kind === "agent" ? agentView.editor.id : null;');
	expect(control).toContain("targetOptions(agentState.loaded ? agentState.list : null, selfId, row.value)");
	expect(control).toContain('item.className = `pe-skill pe-target${option.missing ? " missing" : ""}`;');
	expect(appFunction(app, "loadAgents")).toContain("refreshTargetRows();");
	expect(appFunction(app, "receiveAgentUpdate")).toContain("refreshTargetRows();");
	expect(appFunction(app, "repaintSpeaker")).toContain("refreshCollaborationCards();");
});

test("C-10 style.css: states are a dot plus a word, and phone widths keep 44px targets without a side stripe", () => {
	const css = read("web/style.css");
	expect(css).toContain(".collab-state::before { content: \"\"; width: 8px; height: 8px; border-radius: 50%; background: currentColor; flex: none; }");
	for (const tone of ["ok", "busy", "warn", "danger"]) expect(css).toContain(`.collab-state.${tone} { color:`);
	for (const button of [".collab-actions .text-btn", ".collab-file .text-btn"]) {
		expect([cssDeclared(css, button, "min-height", PHONE), cssDeclared(css, button, "min-width", PHONE)], button).toEqual(["44px", "44px"]);
	}
	const card = cssRules(css).filter((rule) => /\.collab(?:-|oration-card)/.test(rule.selector));
	expect(card.some((rule) => rule.selector.includes(".collaboration-card") && rule.body.includes("padding"))).toBe(true);
	for (const rule of card) expect(rule.body, rule.selector).not.toMatch(/border-(left|right|top|bottom): [2-9]px/);
	expect(css).toContain(".pe-target-name { flex: none; font-size: 13px; }");
});

test("C-10 style.css: the card aligns with message text, also at phone width", () => {
	const css = read("web/style.css");
	for (const at of ["", PHONE]) {
		const text = cssDeclared(css, ".msg:not(.mine) .msg-body > :not(.msg-head)", "margin-left", at);
		const card = at === "" ? cssDeclared(css, ".collaboration-card", "margin").split(" ").at(-1) : cssDeclared(css, ".collaboration-card", "margin-left", at);
		expect([Number.parseFloat(text) > 0, card], at).toEqual([true, text]);
	}
});

for (const guard of GUARDS) test(`agent collaboration web guard: ${guard.name}`, async () => await guard.run(modules));

test("the guards cover every exported decision of web/collaboration.js (the mutation run samples these regions)", async () => {
	const { MUTATION_REGIONS } = await import("./agent-collaboration-web.guards.ts");
	// Todo 27's request revision fence (applyRequestReceipt) is watched by its own spec, test/mutation/agent-isolation-t27.test.ts.
	const { MUTATION_REGIONS: FENCE_REGIONS } = await import("./agent-isolation-t27.guards.ts");
	const source = read("web/collaboration.js");
	const exported = [...source.matchAll(/^export function (\w+)/gm)].map((match) => match[1]);
	for (const name of exported) expect([...MUTATION_REGIONS, ...FENCE_REGIONS].some((region) => region.anchor === `export function ${name}`), name).toBe(true);
	for (const region of MUTATION_REGIONS) expect(source, region.anchor).toContain(region.anchor);
	expect(GUARDS.length).toBeGreaterThanOrEqual(12);
	expect(t("collab.cancel")).toBe("요청 취소");
});
