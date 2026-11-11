import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as Adapter from "../../host/omo-bridge/agent-aside.ts";
import type * as Targets from "../../src/agent/aside-targets.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards for 294 todo 7 (Aside capabilities). Both modules are parameters so the mutation run can use mutated
// copies of src/ and host/omo-bridge/. The fake CLI decodes the JSON literal of each script and checks that the rest
// is one of the adapter's fixed templates before it simulates the browser.
export interface Modules { readonly targets: typeof Targets; readonly aside: typeof Adapter }

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/aside-targets.ts", anchor: "export function parseAsideRequest(" },
	{ file: "src/agent/aside-targets.ts", anchor: "export function isProtectedUrl(" },
	{ file: "src/agent/aside-targets.ts", anchor: "export function classifyRef(" },
	{ file: "src/agent/aside-targets.ts", anchor: "export function checkObservation(" },
	{ file: "src/agent/aside-targets.ts", anchor: "\tresolve(handle: string" },
	{ file: "src/agent/aside-targets.ts", anchor: "\tconsume(ticket" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tprivate verify(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tasync invoke(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tprivate async act(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tasync cleanup(" },
];

export interface FakeTab { url: string; title: string; text: string; items: { ref: string; tag: string; role: string; name: string }[]; frames: number }

export class FakeAside {
	readonly tabs = new Map<string, FakeTab>();
	readonly touched: string[] = [];
	readonly calls: { bin: string; argv: readonly string[]; body: string; values: Record<string, unknown> }[] = [];
	readonly actions: string[] = [];
	focusChanges = 0;
	viewportChanges = 0;
	next = 100;
	openRedirect: string | null = null;
	/** Runs once after the read and before the second identity check inside one script. */
	midway: (() => void) | null = null;
	stdoutOverride: string | null = null;

	constructor(private readonly m: Modules) {}

	readonly run = async (bin: string, argv: readonly string[]): Promise<Adapter.AsideRun> => {
		strictEqual(argv[0], "repl");
		strictEqual(argv[1], "--account");
		strictEqual(argv.length, 4);
		const script = argv[3] as string;
		const head = script.slice(0, script.indexOf("\n"));
		ok(head.startsWith("const A = ") && head.endsWith(";"));
		const values = JSON.parse(head.slice("const A = ".length, -1)) as Record<string, unknown>;
		const body = (["open_owned", "read", "screenshot", "navigate_owned", "act", "close_owned"] as const).find((name) => this.m.aside.asideScript(name, values) === script);
		if (!body) throw new Error("script is not a fixed template");
		this.calls.push({ bin, argv, body, values });
		if (this.stdoutOverride !== null) return { code: 0, stdout: this.stdoutOverride };
		return { code: 0, stdout: `noise\n${this.m.aside.RESULT_PREFIX}${JSON.stringify(this.exec(body, values))}\n` };
	};

	private observe(id: string) {
		const tab = this.tabs.get(id);
		return tab ? { targetId: id, url: tab.url } : { targetId: null, url: "" };
	}

	private doc(id: string, limit = 0) {
		this.touched.push(id);
		const tab = this.tabs.get(id) as FakeTab;
		return { title: tab.title, text: tab.text.slice(0, limit), textLength: tab.text.length, items: tab.items, frames: tab.frames };
	}

	private exec(body: string, a: Record<string, unknown>): unknown {
		const id = a.targetId as string;
		if (body === "open_owned") {
			const targetId = `T${this.next++}`;
			this.tabs.set(targetId, { url: this.openRedirect ?? (a.url as string), title: "owned", text: "owned page", items: [], frames: 0 });
			return { opened: { targetId, url: this.tabs.get(targetId)?.url } };
		}
		const pre = this.observe(id);
		if (pre.targetId === null) return body === "close_owned" ? { pre, closed: true } : { pre };
		const fire = () => { this.midway?.(); this.midway = null; };
		if (body === "read") {
			const doc = this.doc(id, a.limit as number);
			fire();
			return { pre, doc, post: this.observe(id) };
		}
		if (body === "screenshot") {
			const doc = this.doc(id);
			fire();
			return { pre, doc, image: doc.frames > 0 ? null : "iVBORw0KGgo=", post: this.observe(id) };
		}
		if (body === "navigate_owned") {
			(this.tabs.get(id) as FakeTab).url = a.url as string;
			return { pre, post: this.observe(id) };
		}
		if (body === "act") {
			if (!pre.url.startsWith(`${a.origin as string}/`)) return { pre };
			const doc = this.doc(id);
			if (JSON.stringify(doc.items) !== JSON.stringify(a.expected)) return { pre, stale: true };
			this.actions.push(`${id}:${a.index}:${a.text === null ? "click" : `fill=${a.text}`}`);
			fire();
			return { pre, acted: true, post: this.observe(id) };
		}
		this.tabs.delete(id);
		return { pre, closed: true };
	}
}

export const GATEWAY = "http://127.0.0.1:8700";
const threadsTab = (nonce: string): FakeTab => ({ url: "https://www.threads.com/@test/post/1", title: "Threads", text: `post body ${nonce}`, frames: 0,
	items: [{ ref: "e0", tag: "button", role: "", name: "Reply" }, { ref: "e1", tag: "textarea", role: "", name: "Write a reply" }] });

export function setup(m: Modules, opts: { grants?: Targets.AsidePermission[]; account?: () => string | null; exists?: boolean } = {}) {
	const fake = new FakeAside(m);
	fake.tabs.set("T1", threadsTab("NONCE-A"));
	fake.tabs.set("T2", { ...threadsTab("NONCE-B"), url: "https://www.threads.com/@other/post/2" });
	const registry = new m.targets.AsideTargetRegistry(() => new Date("2026-11-11T00:00:00Z"));
	const tickets = new m.targets.ActionTickets();
	const grants = new Set(opts.grants ?? ["browser.aside.read"]);
	const adapter = new m.aside.AsideAdapter({ registry, tickets, host: "local", gatewayOrigins: [GATEWAY], confirmedAccount: async () => (opts.account ?? (() => "acct-1"))(),
		authorize: (permission) => grants.has(permission), run: fake.run, bin: "~/.local/bin/aside", exists: () => opts.exists ?? true });
	const ctx = { agentId: "a1", incarnation: 3 };
	const designate = (targetId = "T1") => {
		const tab = fake.tabs.get(targetId) as FakeTab;
		const target = registry.designate({ host: "local", account: "acct-1", targetId, url: tab.url, agentId: "a1", incarnation: 3, selectionSeq: 42, gatewayOrigins: [GATEWAY] });
		if ("refused" in target) throw new Error(target.refused);
		return target;
	};
	return { fake, registry, tickets, adapter, ctx, designate, grants };
}

type Res = Adapter.AsideResult & Record<string, unknown>;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "input union refuses code, selector, account, host, evaluate and unknown operations", run: (m) => {
		const bad: unknown[] = [null, [], {}, { operation: "evaluate", targetHandle: "h" }, { operation: "read", targetHandle: "h", code: "x" },
			{ operation: "read", targetHandle: "h", selector: "a" }, { operation: "open_owned", url: "https://a.example", account: "x" },
			{ operation: "click", targetHandle: "h", ref: "e1" }, { operation: "read", targetHandle: "" }, { operation: "fill", targetHandle: "h", snapshotRevision: "r", ref: "e1", text: "x".repeat(4001) }];
		for (const input of bad) deepStrictEqual(m.targets.parseAsideRequest(input), { refused: "invalid_input" });
		deepStrictEqual(m.targets.parseAsideRequest(Object.assign([], { operation: "read", targetHandle: "h" })), { refused: "invalid_input" });
		const url2048 = `https://a.example/${"x".repeat(2048 - 18)}`;
		strictEqual(url2048.length, 2048);
		deepStrictEqual(m.targets.parseAsideRequest({ operation: "open_owned", url: url2048 }), { operation: "open_owned", url: url2048 });
		deepStrictEqual(m.targets.parseAsideRequest({ operation: "open_owned", url: `${url2048}y` }), { refused: "invalid_input" });
		deepStrictEqual(m.targets.parseAsideRequest({ operation: "fill", targetHandle: "h", snapshotRevision: "r", ref: "e1", text: "x".repeat(4000) }), { operation: "fill", targetHandle: "h", snapshotRevision: "r", ref: "e1", text: "x".repeat(4000) });
	} },
	{ name: "protected URLs: gateway origin, loopback, non-http and credential pages", run: (m) => {
		for (const url of [`${GATEWAY}/`, "http://localhost:3000/", "chrome://settings", "file:///etc/hosts", "javascript:alert(1)", "https://x.example/login", "https://host.docker.internal/"])
			strictEqual(m.targets.isProtectedUrl(url, [GATEWAY]), true, url);
		strictEqual(m.targets.isProtectedUrl("https://www.threads.com/@a", [GATEWAY]), false);
		strictEqual(m.targets.isProtectedUrl("https://gw.example.net/app", ["https://gw.example.net"]), true);
		strictEqual(m.targets.isProtectedUrl("https://gw.example.net/app", []), false);
	} },
	{ name: "refs: only host main-document refs; frame refs and others are distinguished", run: (m) => {
		strictEqual(m.targets.classifyRef("e12"), "main");
		strictEqual(m.targets.classifyRef("f1e1"), "frame");
		strictEqual(m.targets.classifyRef("f12345e12345"), "frame");
		for (const ref of ["e", "button", "#id", "e1;", "f1", "e123456", "f123456e1", "f1e123456"]) strictEqual(m.targets.classifyRef(ref), "invalid");
	} },
	{ name: "Q13: a designated tab is read by handle; no other tab is touched and the list is not returned", run: async (m) => {
		const s = setup(m);
		const target = s.designate("T1");
		const res = await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Res;
		strictEqual(res.ok, true);
		ok(String(res.text).includes("NONCE-A"));
		ok(!JSON.stringify(res).includes("NONCE-B") && !JSON.stringify(res).includes("T2"));
		deepStrictEqual(s.fake.touched, ["T1"]);
		strictEqual(s.fake.calls[0]?.argv[2], "acct-1");
		strictEqual(s.fake.calls[0]?.bin, "~/.local/bin/aside");
		strictEqual(target.selectionSeq, 42);
	} },
	{ name: "Q13: another agent or incarnation cannot use the handle", run: async (m) => {
		const s = setup(m);
		const target = s.designate();
		deepStrictEqual(await s.adapter.invoke({ agentId: "a2", incarnation: 3 }, { operation: "read", targetHandle: target.handle }), { ok: false, refused: "unknown_target", targetHandle: target.handle });
		deepStrictEqual(await s.adapter.invoke({ agentId: "a1", incarnation: 4 }, { operation: "read", targetHandle: target.handle }), { ok: false, refused: "unknown_target", targetHandle: target.handle });
		strictEqual(s.fake.calls.length, 0);
	} },
	{ name: "Q14: a tab replaced between check and read returns no content and suspends", run: async (m) => {
		const s = setup(m);
		const target = s.designate();
		s.fake.midway = () => { s.fake.tabs.delete("T1"); };
		const res = await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Res;
		deepStrictEqual(res, { ok: false, refused: "target_changed", targetHandle: target.handle });
		strictEqual(target.state, "suspended");
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }), { ok: false, refused: "target_suspended", targetHandle: target.handle });
	} },
	{ name: "Q14: origin navigation away refuses with origin_changed; same-origin move is allowed", run: async (m) => {
		const s = setup(m);
		const target = s.designate();
		(s.fake.tabs.get("T1") as FakeTab).url = "https://www.threads.com/@test/post/9";
		strictEqual((await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Res).ok, true);
		s.fake.midway = () => { (s.fake.tabs.get("T1") as FakeTab).url = "https://evil.example/"; };
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }), { ok: false, refused: "origin_changed", targetHandle: target.handle });
		strictEqual(target.state, "suspended");
	} },
	{ name: "Q14: account change is refused even when the tab is unchanged", run: async (m) => {
		let account: string | null = "acct-1";
		const s = setup(m, { account: () => account });
		const target = s.designate();
		account = "acct-2";
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }), { ok: false, refused: "account_changed", targetHandle: target.handle });
		strictEqual(s.fake.calls.length, 0);
		strictEqual(target.state, "suspended");
		deepStrictEqual(m.targets.checkObservation(target, { targetId: "T1", url: "https://www.threads.com/x", account: "acct-2" }), "account_changed");
		deepStrictEqual(m.targets.checkObservation(target, { targetId: "T9", url: "https://www.threads.com/x", account: "acct-1" }), "target_changed");
		deepStrictEqual(m.targets.checkObservation(target, { targetId: "T1", url: "https://www.threads.com/x", account: "acct-1" }), "ok");
	} },
	{ name: "Q14: iframes are excluded: main text read, frame count marked, image view_unavailable", run: async (m) => {
		const s = setup(m);
		(s.fake.tabs.get("T1") as FakeTab).frames = 2;
		const target = s.designate();
		const res = await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Res;
		strictEqual(res.ok, true);
		strictEqual(res.excludedFrames, 2);
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "screenshot", targetHandle: target.handle }), { ok: true, targetHandle: target.handle, view: "view_unavailable", excludedFrames: 2 });
		(s.fake.tabs.get("T1") as FakeTab).frames = 0;
		strictEqual((await s.adapter.invoke(s.ctx, { operation: "screenshot", targetHandle: target.handle }) as Res).view, "png_base64");
	} },
	{ name: "Q14: stale revision, unknown ref and frame refs never act", run: async (m) => {
		const s = setup(m, { grants: ["browser.aside.read", "browser.aside.control"] });
		const target = s.designate();
		const read = await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Res;
		const rev = String(read.snapshotRevision);
		const ask = (ref: string, revision: string) => {
			const ticket = s.tickets.issue(m.targets.actionDigest(target.handle, "click", ref, revision, null));
			return s.adapter.invoke({ ...s.ctx, actionTicket: ticket }, { operation: "click", targetHandle: target.handle, snapshotRevision: revision, ref });
		};
		deepStrictEqual(await ask("f1e1", rev), { ok: false, refused: "excluded_frame", targetHandle: target.handle });
		deepStrictEqual(await ask("e0", "old"), { ok: false, refused: "stale_ref", targetHandle: target.handle });
		deepStrictEqual(await ask("e7", rev), { ok: false, refused: "stale_ref", targetHandle: target.handle });
		(s.fake.tabs.get("T1") as FakeTab).items = [{ ref: "e0", tag: "button", role: "", name: "Delete" }];
		deepStrictEqual(await ask("e0", rev), { ok: false, refused: "stale_ref", targetHandle: target.handle });
		deepStrictEqual(s.fake.actions, []);
	} },
	{ name: "Q15: a read grant cannot click, fill or navigate; control needs a one-shot ticket", run: async (m) => {
		const s = setup(m);
		const target = s.designate();
		const rev = String((await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Res).snapshotRevision);
		const fill = { operation: "fill", targetHandle: target.handle, snapshotRevision: rev, ref: "e1", text: "hi" };
		deepStrictEqual(await s.adapter.invoke(s.ctx, fill), { ok: false, refused: "permission_denied", targetHandle: target.handle });
		s.grants.add("browser.aside.control");
		deepStrictEqual(await s.adapter.invoke(s.ctx, fill), { ok: false, refused: "action_ticket_required", targetHandle: target.handle });
		const ticket = s.tickets.issue(m.targets.actionDigest(target.handle, "fill", "e1", rev, "hi"));
		deepStrictEqual(await s.adapter.invoke({ ...s.ctx, actionTicket: ticket }, { ...fill, text: "changed" }), { ok: false, refused: "action_ticket_required", targetHandle: target.handle });
		deepStrictEqual(await s.adapter.invoke({ ...s.ctx, actionTicket: ticket }, fill), { ok: true, targetHandle: target.handle, acted: "fill" });
		deepStrictEqual(s.fake.actions, ["T1:1:fill=hi"]);
		const rev2 = String((await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Res).snapshotRevision);
		deepStrictEqual(await s.adapter.invoke({ ...s.ctx, actionTicket: ticket }, { ...fill, snapshotRevision: rev2 }),
			{ ok: false, refused: "action_ticket_required", targetHandle: target.handle });
		strictEqual(s.fake.actions.length, 1);
	} },
	{ name: "Q15: click acts on the first element; a moved tab, missing output pre or CLI failure never acts", run: async (m) => {
		const s = setup(m, { grants: ["browser.aside.read", "browser.aside.control"] });
		const target = s.designate();
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "evaluate", targetHandle: target.handle }), { ok: false, refused: "invalid_input" });
		const readRev = async () => String((await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Res).snapshotRevision);
		const click = (ref: string, rev: string) => s.adapter.invoke({ ...s.ctx, actionTicket: s.tickets.issue(m.targets.actionDigest(target.handle, "click", ref, rev, null)) },
			{ operation: "click", targetHandle: target.handle, snapshotRevision: rev, ref });
		deepStrictEqual(await click("e0", await readRev()), { ok: true, targetHandle: target.handle, acted: "click" });
		deepStrictEqual(s.fake.actions, ["T1:0:click"]);
		let rev = await readRev();
		s.fake.stdoutOverride = "broken";
		deepStrictEqual(await click("e0", rev), { ok: false, refused: "aside_output_invalid", targetHandle: target.handle });
		s.fake.stdoutOverride = null;
		rev = await readRev();
		s.fake.stdoutOverride = `${m.aside.RESULT_PREFIX}{}`;
		deepStrictEqual(await click("e0", rev), { ok: false, refused: "target_changed", targetHandle: target.handle });
		strictEqual(target.state, "suspended");
		const s2 = setup(m, { grants: ["browser.aside.read", "browser.aside.control"] });
		const t2 = s2.designate();
		const rev2 = String((await s2.adapter.invoke(s2.ctx, { operation: "read", targetHandle: t2.handle }) as Res).snapshotRevision);
		(s2.fake.tabs.get("T1") as FakeTab).url = "https://evil.example/";
		deepStrictEqual(await s2.adapter.invoke({ ...s2.ctx, actionTicket: s2.tickets.issue(m.targets.actionDigest(t2.handle, "click", "e0", rev2, null)) },
			{ operation: "click", targetHandle: t2.handle, snapshotRevision: rev2, ref: "e0" }), { ok: false, refused: "origin_changed", targetHandle: t2.handle });
		deepStrictEqual(s.fake.actions.length + s2.fake.actions.length, 1);
		const s3 = setup(m, { grants: ["browser.aside.read", "browser.aside.control"] });
		const t3 = s3.designate();
		const rev3 = String((await s3.adapter.invoke(s3.ctx, { operation: "read", targetHandle: t3.handle }) as Res).snapshotRevision);
		s3.fake.midway = () => { (s3.fake.tabs.get("T1") as FakeTab).url = "https://evil.example/landing"; };
		deepStrictEqual(await s3.adapter.invoke({ ...s3.ctx, actionTicket: s3.tickets.issue(m.targets.actionDigest(t3.handle, "click", "e0", rev3, null)) },
			{ operation: "click", targetHandle: t3.handle, snapshotRevision: rev3, ref: "e0" }), { ok: false, refused: "origin_changed", targetHandle: t3.handle });
		strictEqual(t3.state, "suspended");
	} },
	{ name: "Q14: a ref that is not a host main-document ref never acts even if the CLI listed it", run: async (m) => {
		const s = setup(m, { grants: ["browser.aside.read", "browser.aside.control"] });
		(s.fake.tabs.get("T1") as FakeTab).items = [{ ref: "zz", tag: "button", role: "", name: "Post" }];
		const target = s.designate();
		const rev = String((await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Res).snapshotRevision);
		deepStrictEqual(await s.adapter.invoke({ ...s.ctx, actionTicket: s.tickets.issue(m.targets.actionDigest(target.handle, "click", "zz", rev, null)) },
			{ operation: "click", targetHandle: target.handle, snapshotRevision: rev, ref: "zz" }), { ok: false, refused: "stale_ref", targetHandle: target.handle });
		deepStrictEqual(s.fake.actions, []);
	} },
	{ name: "Q15: borrowed tabs cannot be navigated or closed; gateway UI is never opened", run: async (m) => {
		const s = setup(m, { grants: ["browser.aside.read", "browser.aside.control"] });
		const target = s.designate();
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "navigate_owned", targetHandle: target.handle, url: "https://a.example/" }), { ok: false, refused: "borrowed_target", targetHandle: target.handle });
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "close_owned", targetHandle: target.handle }), { ok: false, refused: "borrowed_target", targetHandle: target.handle });
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "open_owned", url: `${GATEWAY}/settings` }), { ok: false, refused: "protected_target" });
		deepStrictEqual(s.registry.designate({ host: "local", account: "acct-1", targetId: "T9", url: `${GATEWAY}/`, agentId: "a1", incarnation: 3, selectionSeq: 1, gatewayOrigins: [GATEWAY] }),
			{ refused: "protected_target" });
		deepStrictEqual(s.registry.designate({ host: "local", account: "", targetId: "T1", url: "https://www.threads.com/", agentId: "a1", incarnation: 3, selectionSeq: 1, gatewayOrigins: [GATEWAY] }),
			{ refused: "target_identity_unclear" });
		strictEqual(s.fake.calls.length, 0);
		ok(s.fake.tabs.has("T1"));
	} },
	{ name: "Q16: owned tab open/close, cleanup closes only owned tabs and keeps receipts", run: async (m) => {
		const s = setup(m, { grants: ["browser.aside.read", "browser.aside.control"] });
		const borrowed = s.designate();
		const a = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/a" }) as Res;
		const b = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/b" }) as Res;
		strictEqual(a.ok && b.ok, true);
		strictEqual(a.background, "unverified_cli_default");
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "close_owned", targetHandle: String(a.targetHandle) }), { ok: true, targetHandle: a.targetHandle, closed: true });
		await s.adapter.cleanup("a1", "work_cancelled");
		deepStrictEqual([...s.fake.tabs.keys()].sort(), ["T1", "T2"]);
		deepStrictEqual(s.registry.receipts.map((r) => [r.reason, r.outcome]), [["agent_request", "closed"], ["work_cancelled", "closed"], ["work_cancelled", "kept_borrowed"]]);
		strictEqual(borrowed.state, "active");
		strictEqual(s.fake.focusChanges + s.fake.viewportChanges, 0);
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: String(b.targetHandle) }), { ok: false, refused: "target_closed", targetHandle: b.targetHandle });
	} },
	{ name: "Q16: a failing close keeps the record as close_failed and the tab stays owned", run: async (m) => {
		const s = setup(m, { grants: ["browser.aside.read", "browser.aside.control"] });
		const a = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/a" }) as Res;
		s.fake.stdoutOverride = "broken";
		await s.adapter.cleanup("a1", "exception");
		deepStrictEqual(s.registry.receipts.map((r) => r.outcome), ["close_failed"]);
		strictEqual(s.registry.ownedActive("a1").length, 1);
		s.fake.stdoutOverride = null;
		await s.adapter.cleanup("a1", "restart");
		deepStrictEqual(s.registry.receipts.map((r) => r.outcome), ["close_failed", "closed"]);
		ok(a.ok);
		strictEqual(s.fake.tabs.has(String(s.registry.receipts[1]?.targetId)), false);
	} },
	{ name: "open_owned redirected to another origin is closed and refused", run: async (m) => {
		const s = setup(m, { grants: ["browser.aside.control"] });
		s.fake.openRedirect = "https://other.example/";
		deepStrictEqual((await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/" }) as Res).refused, "origin_changed");
		deepStrictEqual(s.registry.receipts.map((r) => [r.reason, r.outcome]), [["redirected_on_open", "closed"]]);
		strictEqual(s.fake.tabs.size, 2);
	} },
	{ name: "CLI absence and invalid output are typed errors without raw output", run: async (m) => {
		const missing = setup(m, { exists: false });
		const t1 = missing.designate();
		deepStrictEqual(await missing.adapter.invoke(missing.ctx, { operation: "read", targetHandle: t1.handle }), { ok: false, refused: "aside_cli_unavailable", targetHandle: t1.handle });
		const s = setup(m);
		const t2 = s.designate();
		s.fake.stdoutOverride = "secret stack trace";
		const res = await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: t2.handle });
		deepStrictEqual(res, { ok: false, refused: "aside_output_invalid", targetHandle: t2.handle });
	} },
];

export async function load(_src: string, root: string): Promise<Modules> {
	return { targets: await import(join(root, "src/agent/aside-targets.ts")), aside: await import(join(root, "host/omo-bridge/agent-aside.ts")) };
}
