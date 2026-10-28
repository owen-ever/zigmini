import { expect, test } from "bun:test";
import * as Security from "../../web/security-inbox.js";
import { GUARDS, held } from "./security-web.guards.ts";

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
	type = "";
	disabled = false;
	isConnected = false;
	hidden = false;
	onclick: (() => void | Promise<void>) | null = null;
	constructor(readonly tag = "", readonly className = "", readonly textContent = "") {}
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
		make, completeDetail: Security.completeDetail,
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
		refs: { state: { items: [] as number[] } },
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
		heldCards: new Map([["hold-1", card]]),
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
			state: { nextCursor: null }, heldAnswers: new Set(["original"]), forms, notes,
			nodes: new Map([["original", new Node()]]), dismissing: new Set(),
			list: { querySelector: () => new Node(), append: () => {}, children: [], insertBefore: () => {} },
			foot: { hidden: false },
		},
		sortedDecisions: () => [], decisionById: () => ({ status: "delivered" }), isUnresolved: () => false,
		cardForDecision: () => null, make, renderInboxItem: () => {},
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
		inbox: { nodes: new Map([["hold-1", row]]) },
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
		renderAllowedValues: () => {}, renderSecurityToggle: () => {},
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
