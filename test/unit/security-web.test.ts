import { expect, test } from "bun:test";
import { registerStrings, setLanguage, t } from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import * as Security from "../../web/security-inbox.js";
import type { BaselineState } from "../../web/security-inbox.js";
import { BASELINE_AUTO, GUARDS, allowedValue, baselineTerm, held } from "./security-web.guards.ts";

setLanguage("ko");
registerStrings(mainStrings);

/** The app.js hooks below call t(); the expectations are written in Korean, so every call reads the Korean dictionary. */
function tKo(key: string, params?: Readonly<Record<string, string | number>>): string {
	setLanguage("ko");
	return t(key, params);
}

for (const guard of GUARDS) test(guard.name, () => guard.run(Security), 5_000);

async function hook(name: string) {
	const source = await Bun.file(new URL("../../web/app.js", import.meta.url)).text();
	const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
	const end = source.indexOf("\n}", start) + 2;
	if (start < 0 || end <= start) throw new Error(`missing_hook_${name}`);
	return source.slice(start, end);
}

class Node {
	readonly children: (Node | string)[] = [];
	readonly dataset: Record<string, string> = {};
	readonly attributes = new Map<string, string>();
	readonly classes = new Set<string>();
	readonly classList = {
		toggle: (name: string, force?: boolean) => {
			const on = force ?? !this.classes.has(name);
			if (on) this.classes.add(name); else this.classes.delete(name);
			return on;
		},
	};
	type = "";
	disabled = false;
	isConnected = false;
	hidden = false;
	focused = false;
	value = "";
	textContent: string;
	onclick: (() => void | Promise<void>) | null = null;
	constructor(readonly tag = "", readonly className = "", textContent = "") { this.textContent = textContent; }
	focus() { this.focused = true; }
	append(...nodes: (Node | string)[]) { this.children.push(...nodes); }
	replaceChildren(...nodes: (Node | string)[]) { this.children.splice(0, this.children.length, ...nodes); }
	setAttribute(name: string, value: string) { this.attributes.set(name, value); }
	remove() { this.isConnected = false; }
	replaceWith(_node: Node) {}
	querySelector(_selector: string): Node | null { return null; }
	all(): Node[] { return [this, ...this.children.flatMap((n) => typeof n === "string" ? [] : n.all())]; }
}
const make = (tag: string, className = "", text = "") => new Node(tag, className, text);
async function contents(status = "pending", uncertain = false) {
	const entry = { held: held({ status: status === "pending" ? "pending" : "unconfirmed" }), busy: false, uncertain, draft: undefined, restored: false };
	const clicked: unknown[] = [];
	const context = {
		securityInbox: {
			entries: new Map([["hold-1", entry]]),
			view: () => Security.heldView(entry, true, true),
			decide: (id: string, send: boolean) => { clicked.push({ id, send }); },
			detail: () => {}, hide: () => {},
		},
		make, completeDetail: Security.completeDetail, t: tKo, SECURITY_REASONS: [],
		inbox: { online: true, dismissing: new Set() },
		renderInboxList: () => {}, renderInboxItem: () => new Node(), decisionById: () => null,
	};
	const render = new Function(...Object.keys(context), `${await hook("securityContents")};return securityContents;`)(...Object.values(context));
	const nodes: Node[] = render("hold-1", "chat");
	return { nodes: nodes.flatMap((n) => n.all()), clicked };
}

test("both security choices target the held identity and show full canonical bytes", async () => {
	// Given: the actual app renderer receives a canonical value larger than its raw hit.
	const rendered = await contents();
	const canonical = rendered.nodes.find((n) => n.className === "security-value");
	expect(canonical?.textContent).toBe(held().occurrences?.[0]?.canonicalValue);
	const approve = rendered.nodes.find((n) => n.className.includes("security-approve"));
	const cancel = rendered.nodes.find((n) => n.className.includes("security-cancel"));
	// When: the two surfaces' shared choice callbacks run.
	approve?.onclick?.();
	cancel?.onclick?.();
	// Then: neither callback addresses an original decision endpoint.
	expect(rendered.clicked).toEqual([{ id: "hold-1", send: true }, { id: "hold-1", send: false }]);
});

test("an uncertain renderer never marks success and offers only explicit status recovery", async () => {
	const rendered = await contents("pending", true);
	expect(rendered.nodes.find((n) => n.className.includes("security-approve"))?.disabled).toBe(true);
	expect(rendered.nodes.find((n) => n.className.includes("security-cancel"))?.disabled).toBe(true);
	expect(rendered.nodes.some((n) => n.className.split(" ").includes("confirmed"))).toBe(false);
	expect(rendered.nodes.find((n) => n.className.includes("security-refresh"))?.disabled).toBe(false);
});

test("actual composer recovery preserves newer text images references and another conversation", async () => {
	const input = { value: "", focus: () => {} };
	const context = {
		state: { current: "main" }, els: { input }, attach: { items: [] as string[] },
		refs: { state: { items: [] as number[] } }, sendModes: { render: () => {} },
	};
	const restore = new Function(...Object.keys(context), `${await hook("restoreDraft")};return restoreDraft;`)(...Object.values(context));
	for (const setup of [
		() => { input.value = "new"; },
		() => { context.attach.items.push("image"); },
		() => { context.refs.state.items.push(1); },
		() => { context.state.current = "other"; },
	]) {
		input.value = ""; context.attach.items.length = 0; context.refs.state.items.length = 0; context.state.current = "main";
		setup();
		const before = input.value;
		restore("main", "old");
		expect(input.value).toBe(before);
	}
	input.value = ""; context.attach.items.length = 0; context.refs.state.items.length = 0; context.state.current = "main";
	restore("main", "old");
	expect(input.value).toBe("old");
});

test("a cancelled held answer never rewrites the newer shared answer form", async () => {
	const forms = new Map([["original", { value: "newer answer", comment: "newer comment" }]]);
	const entry = { held: held({ source: "answer", originalDecisionId: "original", status: "cancelled" }), draft: "older answer", busy: false, uncertain: false, restored: false };
	const messages = new Node();
	const card = new Node();
	card.isConnected = true;
	const context = {
		securityInbox: { entries: new Map([["hold-1", entry]]), hidden: new Set() },
		heldCards: new Map([["hold-1", card]]), t: tKo,
		state: { current: "main" }, els: { messages, input: { value: "" } },
		inbox: { state: { items: new Map() }, forms },
		attach: { items: [] }, refs: { state: { items: [] } },
		canRestoreHeld: Security.canRestoreHeld, restoreDraft: () => { throw new Error("answer_must_not_restore_composer"); },
		securityContents: () => [], decisionById: () => null, renderInboxItem: () => {}, make,
	};
	const render = new Function(...Object.keys(context), `${await hook("renderSecuritySurfaces")};return renderSecuritySurfaces;`)(...Object.values(context));
	render();
	expect(forms.get("original")).toEqual({ value: "newer answer", comment: "newer comment" });
	expect(entry.restored).toBe(true);
});

test("an opaque inbox row fetches dedicated detail once and has no native answer form", async () => {
	const detail: string[] = [];
	const state = held({ occurrences: undefined, draft: undefined });
	const context = {
		securityInbox: { entries: new Map(), hidden: new Set(), detail: (id: string) => { detail.push(id); } },
		securityDetailsRequested: new Set(),
		inbox: { nodes: new Map() }, completeDetail: Security.completeDetail,
		make, securityContents: () => [new Node("div", "security-controls")],
	};
	const render = new Function(...Object.keys(context), `${await hook("renderSecurityInboxItem")};return renderSecurityInboxItem;`)(...Object.values(context));
	const row: Node = render({ id: state.id, security: state });
	render({ id: state.id, security: state });
	expect(row.dataset.heldId).toBe(state.id);
	expect(row.children).toHaveLength(1);
	expect(detail).toEqual([state.id]);
});

test("terminal original-question cleanup retains a held answer's newer draft", async () => {
	const form = { value: "newer answer", comment: "newer comment" };
	const forms = new Map([["original", form]]);
	const notes = new Map([["original", { text: "retained", error: false }]]);
	const context = {
		inbox: {
			state: { nextCursor: null }, heldAnswers: new Set(["original"]), forms, notes, reviewed: new Map(),
			nodes: new Map([["original", new Node()]]), dismissing: new Set(),
			list: { querySelector: () => new Node(), append: () => {}, children: [], insertBefore: () => {} },
			foot: { hidden: false },
		},
		sortedDecisions: () => [], decisionById: () => ({ status: "delivered" }), isUnresolved: () => false,
		cardForDecision: () => null, make, renderInboxItem: () => {}, renderSide: () => {}, t: tKo,
	};
	const render = new Function(...Object.keys(context), `${await hook("renderInboxList")};return renderInboxList;`)(...Object.values(context));
	render();
	expect(forms.get("original")).toBe(form);
	expect(notes.has("original")).toBe(true);
});

test("an inbox HTTP page from the previous connection cannot merge security state", async () => {
	const response = Promise.withResolvers<unknown>();
	const applied: unknown[] = [];
	const context = {
		decisionGeneration: 1,
		inbox: { loading: false, resync: false, state: { counterEpoch: 0 }, error: null },
		beginPageReset: () => 0, renderInboxStatus: () => {}, renderInboxBadge: () => {},
		fetchDecisions: () => response.promise,
		applyPage: (...args: unknown[]) => { applied.push(args); },
	};
	const functions = new Function(...Object.keys(context), `${await hook("syncInbox")};return {
		syncInbox, generation: (value) => { decisionGeneration = value; }
	};`)(...Object.values(context));
	const done = functions.syncInbox({ reset: true });
	functions.generation(2);
	response.resolve({ decisions: [{ security: held() }] });
	await done;
	expect(applied).toEqual([]);
	expect(context.inbox.loading).toBe(false);
});

test("local terminal removal immediately hides the cached inbox row and chat copy", async () => {
	const row = new Node();
	const card = new Node();
	card.isConnected = true;
	const context = {
		securityInbox: {
			entries: new Map([["hold-1", { held: held({ status: "failed" }) }]]),
			hidden: new Set(["hold-1"]),
		},
		heldCards: new Map([["hold-1", card]]),
		inbox: { nodes: new Map([["hold-1", row]]) }, t: tKo,
	};
	const render = new Function(...Object.keys(context), `${await hook("renderSecuritySurfaces")};return renderSecuritySurfaces;`)(...Object.values(context));
	render();
	expect(row.hidden).toBe(true);
	expect(card.isConnected).toBe(false);
});

test("enabled-only settings leave support discovery to the actual allowed-values endpoint", async () => {
	const support: boolean[] = [];
	const context = {
		security: { enabled: true },
		securityInbox: { supported: (value: boolean) => { support.push(value); } },
		allowedValues: { state: { online: true, ready: false } },
		renderAllowedValues: () => {}, renderSecurityToggle: () => {}, landFirst: () => {}, securityButton: {},
	};
	const functions = new Function(...Object.keys(context), `${await hook("applySecurityBody")}
		${await hook("onAllowedValuesChanged")};return {applySecurityBody,onAllowedValuesChanged};`)(...Object.values(context));
	functions.applySecurityBody({ enabled: false });
	expect(context.security.enabled).toBe(false);
	expect(support).toEqual([]);
	functions.onAllowedValuesChanged();
	context.allowedValues.state.ready = true;
	functions.onAllowedValuesChanged();
	context.allowedValues.state.online = false;
	functions.onAllowedValuesChanged();
	expect(support).toEqual([false, true, false]);
});

const BASELINE_IDS = [
	"security-baseline-list", "security-baseline-status", "security-baseline-refresh", "security-baseline-add", "security-baseline-export",
	"security-baseline-confirm", "security-baseline-remove", "security-baseline-keep", "security-baseline-input",
];
const TERM = baselineTerm("term-1", "synthetic", "term", "one");
async function renderBaseline(state: Partial<BaselineState>) {
	const nodes = new Map(BASELINE_IDS.map((id) => [id, new Node("div")]));
	const model: BaselineState = {
		revision: -1, terms: [], auto: null, exportedAt: null, exportError: null,
		online: false, busy: false, loading: false, error: "", notice: "", ready: false, ...state,
	};
	const context = {
		securityBaseline: { state: model }, $: (id: string) => nodes.get(id), make,
		dateTimeLabel: (value: string) => `at ${value}`, baselineRemoval: undefined, t: tKo,
	};
	const render = new Function(...Object.keys(context), `${await hook("renderSecurityBaseline")};return renderSecurityBaseline;`)(...Object.values(context));
	render();
	const node = (id: string) => nodes.get(id)!;
	const rows = () => node("security-baseline-list").children.filter((n): n is Node => n instanceof Node);
	const buttons = () => rows().flatMap((row) => row.children.filter((n): n is Node => n instanceof Node && n.tag === "button"));
	return { model, node, rows, buttons, render };
}

test("the baseline block shows automatic items read-only, terms with delete, and the exported file's state", async () => {
	// Given: a connected list with one term and both automatic items.
	const ui = await renderBaseline({
		online: true, ready: true, revision: 5, terms: [TERM], auto: BASELINE_AUTO, exportedAt: "2026-10-31T01:02:03.000Z",
	});
	const rows = ui.rows();
	expect(rows).toHaveLength(3);
	for (const [index, value] of [BASELINE_AUTO.home, BASELINE_AUTO.user].entries()) {
		const row = rows[index]!;
		expect(row.className).toContain("security-baseline-auto");
		expect(row.children.find((n): n is Node => n instanceof Node && n.className === "security-value")?.textContent).toBe(value);
		expect(row.children.find((n): n is Node => n instanceof Node && n.className === "inbox-note")?.textContent).toContain("읽기 전용");
		expect(row.children.some((n) => n instanceof Node && n.tag === "button")).toBe(false);
	}
	const termRow = rows[2]!;
	expect(termRow.dataset.termId).toBe(TERM.id);
	expect(termRow.children.find((n): n is Node => n instanceof Node && n.className === "security-value")?.textContent).toBe(TERM.value);
	expect(ui.buttons()).toHaveLength(1);
	expect(ui.buttons()[0]?.disabled).toBe(false);
	expect(ui.node("security-baseline-export").textContent).toBe("기준 파일: 개정 5 · 마지막 기록 at 2026-10-31T01:02:03.000Z");
	expect(ui.node("security-baseline-export").classes.has("error")).toBe(false);
	expect(ui.node("security-baseline-status").textContent).toBe("");
	expect(ui.node("security-baseline-add").disabled).toBe(false);
	expect(ui.node("security-baseline-refresh").disabled).toBe(false);
	expect(ui.node("security-baseline-confirm").hidden).toBe(true);
	// When: the term's delete button is pressed.
	await ui.buttons()[0]?.onclick?.();
	// Then: the inline confirmation opens with focus on keeping the term.
	expect(ui.node("security-baseline-confirm").hidden).toBe(false);
	expect(ui.node("security-baseline-keep").focused).toBe(true);
	expect(ui.node("security-baseline-remove").disabled).toBe(false);
	// And: an export failure and a never-written file are both visible.
	const failed = await renderBaseline({ online: true, ready: true, revision: 6, exportedAt: "2026-10-31T01:02:03.000Z", exportError: "write_failed" });
	expect(failed.node("security-baseline-export").textContent).toBe("기준 파일: 개정 6 · 기록 실패 (write_failed)");
	expect(failed.node("security-baseline-export").classes.has("error")).toBe(true);
	const unwritten = await renderBaseline({ online: true, ready: true, revision: 0 });
	expect(unwritten.node("security-baseline-export").textContent).toBe("기준 파일: 개정 0 · 아직 기록하지 않았습니다");
	expect(unwritten.node("security-baseline-status").textContent).toBe("추가한 용어가 없습니다.");
});

test("the baseline block locks its controls and shows one status line per state", async () => {
	const cases: [Partial<BaselineState>, string, { add: boolean; refresh: boolean; remove: boolean }][] = [
		[{ terms: [TERM] }, "연결이 끊겼습니다.", { add: true, refresh: true, remove: true }],
		[{ online: true, ready: true, loading: true, terms: [TERM] }, "불러오는 중…", { add: true, refresh: true, remove: true }],
		[{ online: true, ready: true, busy: true, terms: [TERM] }, "처리 중…", { add: true, refresh: true, remove: true }],
		[{ online: true, ready: true, error: "read failed", notice: "ignored", terms: [TERM] }, "read failed", { add: true, refresh: false, remove: true }],
		[{ online: true, ready: true, notice: "server said no", terms: [TERM] }, "server said no", { add: false, refresh: false, remove: false }],
		[{ online: true, terms: [TERM] }, "", { add: true, refresh: false, remove: true }],
	];
	for (const [state, status, disabled] of cases) {
		const ui = await renderBaseline(state);
		expect(ui.node("security-baseline-status").textContent).toBe(status);
		expect(ui.node("security-baseline-add").disabled).toBe(disabled.add);
		expect(ui.node("security-baseline-refresh").disabled).toBe(disabled.refresh);
		expect(ui.buttons().map((b) => b.disabled)).toEqual([disabled.remove]);
		expect(ui.node("security-baseline-remove").disabled).toBe(disabled.remove);
		expect(ui.node("security-baseline-export").textContent).toBe(state.ready ? `기준 파일: 개정 -1 · 아직 기록하지 않았습니다` : "");
	}
});

test("submitting a term clears the input only when the server applied it", async () => {
	const input = new Node("input");
	const calls: string[] = [];
	let prevented = 0;
	let outcome = false;
	const context = {
		securityBaseline: { add: async (value: string) => { calls.push(value); return outcome; } },
		$: () => input,
	};
	const submit = new Function(...Object.keys(context), `${await hook("submitSecurityBaseline")};return submitSecurityBaseline;`)(...Object.values(context));
	const event = { preventDefault: () => { prevented++; } };
	input.value = `  ${TERM.value}  `;
	await submit(event);
	expect(calls).toEqual([`  ${TERM.value}  `]);
	expect(input.value).toBe(`  ${TERM.value}  `);
	outcome = true;
	await submit(event);
	expect(calls).toHaveLength(2);
	expect(input.value).toBe("");
	expect(prevented).toBe(2);
});

test("confirming a delete removes the armed term once and re-renders", async () => {
	const removed: string[] = [];
	let renders = 0;
	const context = {
		baselineRemoval: TERM.id,
		securityBaseline: { remove: async (id: string) => { removed.push(id); return true; } },
		renderSecurityBaseline: () => { renders++; },
	};
	const remove = new Function(...Object.keys(context), `${await hook("removeSecurityBaselineTerm")};return removeSecurityBaselineTerm;`)(...Object.values(context));
	await remove();
	await remove();
	expect(removed).toEqual([TERM.id]);
	expect(renders).toBe(1);
});

const ALLOWED_IDS = [
	"security-allowed-list", "security-allowed-status", "security-allowed-refresh", "security-allowed-clear",
	"security-allowed-confirm", "security-allowed-remove", "security-allowed-keep",
];
type AllowedModel = ReturnType<typeof Security.createAllowedValues>["state"];
async function renderAllowed(state: Partial<AllowedModel>, auto: BaselineState["auto"] = BASELINE_AUTO) {
	const nodes = new Map(ALLOWED_IDS.map((id) => [id, new Node("div")]));
	const model: AllowedModel = { revision: -1, values: [], online: false, busy: false, loading: false, error: "", notice: "", ready: false, ...state };
	const calls: [string, boolean][] = [];
	const context = {
		allowedValues: { state: model, setScope: async (id: string, repo: boolean) => { calls.push([id, repo]); return true; } },
		securityBaseline: { state: { auto } }, $: (id: string) => nodes.get(id), make,
		dateTimeLabel: (value: string) => `at ${value}`, allowedRemoval: undefined, t: tKo,
		repoAllowed: Security.repoAllowed, repoScopeBlock: Security.repoScopeBlock,
	};
	const render = new Function(...Object.keys(context), `${await hook("renderAllowedValues")};return renderAllowedValues;`)(...Object.values(context));
	render();
	const node = (id: string) => nodes.get(id)!;
	const rows = () => node("security-allowed-list").children.filter((n): n is Node => n instanceof Node);
	const notes = (row: Node) => row.all().filter((n) => n.className === "inbox-note");
	const toggle = (row: Node) => row.all().find((n) => n.className.includes("security-scope"))!;
	return { model, node, rows, notes, toggle, calls };
}

test("each remembered value's repository toggle targets its own id with the opposite scope, and an automatic value's toggle stays disabled with the reason", async () => {
	// Given: a connected list with a transport-only value, a repository-allowed value and a value equal to the account name.
	const plain = allowedValue("allowed-1", ["synthetic", "token"].join("-"));
	const repo = allowedValue("allowed-2", ["synthetic", "other"].join("-"), ["transport", "repo"]);
	const user = allowedValue("allowed-3", BASELINE_AUTO.user.toUpperCase());
	const ui = await renderAllowed({ online: true, ready: true, revision: 4, values: [plain, repo, user] });
	const [first, second, third] = ui.rows().map(ui.toggle);
	expect(first!.attributes.get("aria-pressed")).toBe("false");
	expect(first!.classes.has("on")).toBe(false);
	expect(first!.disabled).toBe(false);
	expect(second!.attributes.get("aria-pressed")).toBe("true");
	expect(second!.classes.has("on")).toBe(true);
	expect(second!.disabled).toBe(false);
	expect(third!.attributes.get("aria-pressed")).toBe("false");
	expect(third!.disabled).toBe(true);
	expect(ui.notes(ui.rows()[0]!)).toHaveLength(1);
	expect(ui.notes(ui.rows()[2]!)).toHaveLength(2);
	expect(ui.notes(ui.rows()[2]!).at(-1)?.textContent).toBe(Security.repoScopeBlock(user.value, BASELINE_AUTO));
	expect(ui.rows().map((row) => row.dataset.allowedId)).toEqual([plain.id, repo.id, user.id]);
	expect(ui.node("security-allowed-status").textContent).toBe("");
	// When: the two enabled toggles are pressed.
	await first!.onclick?.();
	await second!.onclick?.();
	// Then: each sends its own id with the opposite scope.
	expect(ui.calls).toEqual([[plain.id, true], [repo.id, false]]);
	// And: unread automatic items disable every toggle with a reason, a busy list disables them without one, and a notice reaches the status line.
	const unread = await renderAllowed({ online: true, ready: true, revision: 4, values: [plain] }, null);
	expect(unread.toggle(unread.rows()[0]!).disabled).toBe(true);
	expect(unread.notes(unread.rows()[0]!).at(-1)?.textContent).toBe(Security.repoScopeBlock(plain.value, null));
	const busy = await renderAllowed({ online: true, ready: true, busy: true, revision: 4, values: [plain] });
	expect(busy.toggle(busy.rows()[0]!).disabled).toBe(true);
	expect(busy.notes(busy.rows()[0]!)).toHaveLength(1);
	const noticed = await renderAllowed({ online: true, ready: true, revision: 4, values: [plain], notice: "synthetic notice" });
	expect(noticed.node("security-allowed-status").textContent).toBe("synthetic notice");
	expect(noticed.toggle(noticed.rows()[0]!).disabled).toBe(false);
});

test("a baseline change re-renders the remembered values so their toggles follow the automatic items", async () => {
	const renders: string[] = [];
	const context = { renderSecurityBaseline: () => { renders.push("baseline"); }, renderAllowedValues: () => { renders.push("allowed"); } };
	const changed = new Function(...Object.keys(context), `${await hook("onSecurityBaselineChanged")};return onSecurityBaselineChanged;`)(...Object.values(context));
	changed();
	expect(renders).toEqual(["baseline", "allowed"]);
});
