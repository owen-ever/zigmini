import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setLanguage, t } from "../../web/i18n.js";
import * as collaboration from "../../web/collaboration.js";
import { GUARDS, MUTATION_REGIONS } from "./agent-isolation-t27.guards.ts";
import { appFunctions } from "./settings-i18n-web.guards.ts";

// Todo 27 (GAP-9): the collaboration card's state follows one request revision fence for live status events, the owner
// listing and the cancel receipt. The guards are the mutation watchers of web/collaboration.js; the harness cases run
// the real app.js collaboration functions with held fetch answers, so a late listing or cancel answer lands after a newer
// live event exactly as it does in the browser.
setLanguage("ko");

const ROOT = join(import.meta.dir, "../..");
const app = readFileSync(join(ROOT, "web/app.js"), "utf8");

class El {
	readonly dataset: Record<string, string> = {};
	readonly attrs = new Map<string, string>();
	readonly classes: Set<string>;
	children: El[] = [];
	disabled = false;
	title = "";
	textContent: string;
	constructor(readonly tag: string, cls = "", text = "") {
		this.classes = new Set(cls.split(" ").filter(Boolean));
		this.textContent = text;
	}
	get classList() {
		return { toggle: (name: string, on: boolean) => { if (on) this.classes.add(name); else this.classes.delete(name); } };
	}
	setAttribute(name: string, value: unknown) { this.attrs.set(name, String(value)); }
	append(...nodes: unknown[]) { this.children.push(...nodes.filter((node): node is El => node instanceof El)); }
	replaceChildren(...nodes: El[]) { this.children = nodes; }
	find(match: (node: El) => boolean): El | null {
		for (const child of this.children) {
			if (match(child)) return child;
			const deep = child.find(match);
			if (deep) return deep;
		}
		return null;
	}
}

type Answer = { status: number; body: unknown };
type Held = { readonly promise: Promise<Answer>; resolve(answer: Answer): void };
interface Fns {
	resetCollaboration(conv: string): void;
	renderCollaborationEvent(event: unknown, fromHistory: boolean): void;
	loadCollaborationListing(conv: string, requestId?: string | null): Promise<void>;
	cancelCollaboration(requestId: string, button: El): Promise<void>;
}

function harness() {
	const dom = new Map<string, El>();
	const calls: { request: collaboration.ApiRequest; answer: Held }[] = [];
	const collab = { conv: null as string | null, cards: collaboration.emptyCards(), lines: new Map<string, { text: string; error: boolean }>(), listing: 0 };
	const context: Record<string, unknown> = {
		...collaboration, t, collab, state: { current: "c1" }, agentState: { list: [] }, agentName: "지그",
		currentConversation: () => ({ agentId: null }), timeLabel: (ts: string) => ts, systemLine: () => {},
		make: (tag: string, cls?: string, text?: string) => new El(tag, cls, text),
		peButton: (label: string, _a: unknown, _b: unknown, cls?: string) => new El("button", cls, label),
		collaborationCardEl: (id: string) => dom.get(id) ?? null,
		out: (el: El) => { dom.set(el.dataset.requestId!, el); },
		collaborationFetch: (request: collaboration.ApiRequest) => {
			const answer = Promise.withResolvers<Answer>();
			calls.push({ request, answer });
			return answer.promise.then((given) => ({ ...given, res: null }));
		},
		console: { warn: () => {} },
	};
	const fns = appFunctions<Fns>(app, ["resetCollaboration", "collaborationContext", "renderCollaborationEvent", "buildCollaborationCard", "collaborationFileList",
		"fillCollaborationCard", "setCollaborationLine", "loadCollaborationListing", "cancelCollaboration"], context);
	fns.resetCollaboration("c1");
	const shown = (id: string) => {
		const el = dom.get(id);
		const cancel = el?.find((node) => node.dataset.action === "collaboration-cancel") ?? null;
		return { state: el?.dataset.state ?? null, cancel: cancel === null ? "none" : cancel.disabled ? "disabled" : "enabled",
			line: el?.find((node) => node.classes.has("collab-line"))?.textContent ?? null, revision: collab.cards.get(id)?.revision ?? null };
	};
	const request = (requestId: string, seq: number) => fns.renderCollaborationEvent({ type: "message.collaboration", seq, ts: "2026-12-05T01:02:03.000Z", conv: "c1",
		data: { requestId, rootId: requestId, direction: "request", text: "요약해 주세요", files: [], actor: { kind: "main", id: null }, outgoing: true } }, true);
	const live = (requestId: string, state: string, revision: number, fromHistory = false) =>
		fns.renderCollaborationEvent({ type: "agent.collaboration.status", seq: 100 + revision, conv: "c1", data: { requestId, state, revision } }, fromHistory);
	return { dom, calls, collab, fns, shown, request, live };
}
const row = (requestId: string, state: string, revision: number) => ({ requestId, rootId: requestId, parentId: null, kind: "task", targetAgent: null, state, revision, resultId: null, text: "요약해 주세요", files: [] });
const listing = (...rows: ReturnType<typeof row>[]) => ({ status: 200, body: { requests: rows, nextCursor: null } });

test("t27 H: listing, live progress and completion move one card forward, and the finished card offers no cancel", async () => {
	const h = harness();
	h.request("req-1", 5);
	const load = h.fns.loadCollaborationListing("c1");
	h.calls[0]!.answer.resolve(listing(row("req-1", "queued", 1)));
	await load;
	expect(h.shown("req-1")).toMatchObject({ state: "queued", cancel: "enabled", revision: 1 });
	h.live("req-1", "running", 2);
	expect(h.shown("req-1")).toMatchObject({ state: "running", cancel: "enabled", revision: 2 });
	h.live("req-1", "completed", 3);
	expect(h.shown("req-1")).toMatchObject({ state: "completed", cancel: "none", revision: 3 });
});

test("t27 F: a listing held across a live completion (rev 5) and answered with rev 4 leaves the card completed with no cancel", async () => {
	const h = harness();
	h.request("req-1", 5);
	h.live("req-1", "running", 3, true);
	const load = h.fns.loadCollaborationListing("c1");
	h.live("req-1", "completed", 5);
	h.calls[0]!.answer.resolve(listing(row("req-1", "running", 4)));
	await load;
	expect(h.shown("req-1")).toMatchObject({ state: "completed", cancel: "none", revision: 5 });
});

test("t27 F: a cancel receipt held across a live completion (rev 5) and answered with rev 4 leaves the card completed with no cancel", async () => {
	const h = harness();
	h.request("req-1", 5);
	h.live("req-1", "running", 3, true);
	const button = h.dom.get("req-1")!.find((node) => node.dataset.action === "collaboration-cancel")!;
	const cancel = h.fns.cancelCollaboration("req-1", button);
	expect(JSON.parse(String(h.calls[0]!.request.body))).toEqual({ expectedRevision: 3 });
	h.live("req-1", "completed", 5);
	h.calls[0]!.answer.resolve({ status: 200, body: { requestId: "req-1", state: "cancel_requested", revision: 4, children: [] } });
	await cancel;
	expect(h.shown("req-1")).toMatchObject({ state: "completed", cancel: "none", revision: 5 });
});

test("t27 A: a cancel receipt naming another request changes neither card and is shown as a refusal on the card it was sent for", async () => {
	const h = harness();
	h.request("req-1", 5);
	h.request("req-2", 6);
	h.live("req-1", "running", 3, true);
	h.live("req-2", "running", 7, true);
	const cancel = h.fns.cancelCollaboration("req-1", h.dom.get("req-1")!.find((node) => node.dataset.action === "collaboration-cancel")!);
	h.calls[0]!.answer.resolve({ status: 200, body: { requestId: "req-2", state: "cancelled", revision: 9, children: [] } });
	await cancel;
	expect(h.shown("req-1")).toMatchObject({ state: "running", cancel: "enabled", revision: 3, line: t("collab.cancel.failed", { reason: "request_mismatch" }) });
	expect(h.shown("req-2")).toMatchObject({ state: "running", cancel: "enabled", revision: 7, line: "" });
});

test("t27 A: a listing row with the card's revision and other content does not replace the live terminal state", async () => {
	const h = harness();
	h.request("req-1", 5);
	h.live("req-1", "completed", 5, true);
	const load = h.fns.loadCollaborationListing("c1");
	h.calls[0]!.answer.resolve(listing(row("req-1", "running", 5)));
	await load;
	expect(h.shown("req-1")).toMatchObject({ state: "completed", cancel: "none", revision: 5 });
});

test("t27 A: after a reconnect replay, the pre-reset listing is dropped by its stamp and a stale new listing by the revision", async () => {
	const h = harness();
	h.request("req-1", 5);
	h.live("req-1", "running", 3, true);
	const before = h.fns.loadCollaborationListing("c1");
	h.dom.clear();
	h.fns.resetCollaboration("c1");
	h.request("req-1", 5);
	h.live("req-1", "running", 3, true);
	h.live("req-1", "completed", 5, true);
	h.calls[0]!.answer.resolve(listing(row("req-1", "running", 6)));
	await before;
	expect(h.shown("req-1")).toMatchObject({ state: "completed", revision: 5 });
	const after = h.fns.loadCollaborationListing("c1");
	h.calls[1]!.answer.resolve(listing(row("req-1", "running", 4)));
	await after;
	expect(h.shown("req-1")).toMatchObject({ state: "completed", cancel: "none", revision: 5 });
});

test("t27 A: a refusal and a recheck stay on their own request's line and state", async () => {
	const h = harness();
	h.request("req-1", 5);
	h.request("req-2", 6);
	h.live("req-1", "running", 3, true);
	h.live("req-2", "running", 7, true);
	const cancel = h.fns.cancelCollaboration("req-1", h.dom.get("req-1")!.find((node) => node.dataset.action === "collaboration-cancel")!);
	h.calls[0]!.answer.resolve({ status: 409, body: { error: "request_revision_conflict" } });
	await cancel;
	const recheck = h.fns.loadCollaborationListing("c1", "req-2");
	h.calls[1]!.answer.resolve(listing(row("req-1", "running", 3), row("req-2", "completed", 8)));
	await recheck;
	expect(h.shown("req-1")).toMatchObject({ state: "running", revision: 3, line: t("collab.cancel.conflict") });
	expect(h.shown("req-2")).toMatchObject({ state: "completed", revision: 8, line: t("collab.recheck.done") });
});

test("t27: the listing stamp counts loads and resets in network order, apart from the request revision", async () => {
	const h = harness();
	h.request("req-1", 5);
	h.live("req-1", "running", 3, true);
	const first = h.fns.loadCollaborationListing("c1");
	const second = h.fns.loadCollaborationListing("c1");
	expect(h.collab.listing).toBe(3);
	h.calls[1]!.answer.resolve(listing(row("req-1", "result_preparing", 4)));
	await second;
	h.calls[0]!.answer.resolve(listing(row("req-1", "result_preparing", 4)));
	await first;
	expect(h.shown("req-1")).toMatchObject({ state: "result_preparing", revision: 4 });
	expect(h.collab.listing).toBe(3);
});

for (const guard of GUARDS) test(`todo 27 guard: ${guard.name}`, async () => await guard.run({ collaboration }));

test("todo 27 mutation regions exist in web/collaboration.js", () => {
	const source = readFileSync(join(ROOT, "web/collaboration.js"), "utf8");
	for (const region of MUTATION_REGIONS) expect(source, region.anchor).toContain(region.anchor);
});
