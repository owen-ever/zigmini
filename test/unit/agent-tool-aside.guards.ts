import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as Adapter from "../../host/omo-bridge/agent-aside.ts";
import type * as Targets from "../../src/agent/aside-targets.ts";
import { asidePermits } from "../../host/omo-bridge/agent-aside-tool.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guards for 294 todo 7 (Aside capabilities). Both modules are parameters so the mutation run can use mutated
// copies of src/ and host/omo-bridge/. The fake CLI is one persistent `aside repl` process per spawn, driven by stdin
// lines (294 item 15 D5): it checks the fixed session wrapper, decodes the JSON literal of each script, checks that the
// rest is one of the adapter's fixed templates, and models what the real CLI measured: a tab belongs to the process
// that opened it, closeTab() from another process is a silent no-op, and the page API has locator() but no
// evaluateHandle()/asElement() (D6).
export interface Modules { readonly targets: typeof Targets; readonly aside: typeof Adapter }

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/agent/aside-targets.ts", anchor: "export function parseAsideRequest(" },
	{ file: "src/agent/aside-targets.ts", anchor: "export function isProtectedUrl(" },
	{ file: "src/agent/aside-targets.ts", anchor: "export function classifyRef(" },
	{ file: "src/agent/aside-targets.ts", anchor: "export function checkObservation(" },
	{ file: "src/agent/aside-targets.ts", anchor: "\tresolve(handle: string" },
	{ file: "src/agent/aside-targets.ts", anchor: "\tfind(input:" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tprivate verify(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tasync invoke(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tprivate async act(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tprivate async listTabs(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tasync cleanup(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tprivate sessionFor(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tprivate sessionEnded(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tprivate async execWith(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tasync shutdown(reason" },
];

export interface FakeTab { url: string; title: string; text: string; items: { ref: string; tag: string; role: string; name: string }[]; frames: number; owner?: number }

const LINE = /^await \(new \(async function\(\)\{\}\.constructor\)\(Buffer\.from\("([A-Za-z0-9+/=]+)", "base64"\)\.toString\("utf8"\)\)\)\(\)$/;

/** One fake `aside repl` process: stdin lines in, stdout text out, an exit code once it ends. */
export class FakeProcess implements Adapter.AsideProcess {
	readonly stdout: ReadableStream<Uint8Array>;
	readonly exited: Promise<number>;
	alive = true;
	/** The process ignores end() (a CLI slow to stop) until kill() or crash(). */
	holdExit = false;
	exitCode: number | null = null;
	private controller: ReadableStreamDefaultController<Uint8Array> | null = null;
	private resolveExit: (code: number) => void = () => {};

	constructor(readonly id: number, readonly argv: readonly string[], private readonly onLine: (proc: FakeProcess, line: string) => string | null) {
		this.stdout = new ReadableStream<Uint8Array>({ start: (controller) => { this.controller = controller; } });
		this.exited = new Promise<number>((resolve) => { this.resolveExit = resolve; });
	}

	write(text: string): void {
		if (!this.alive) throw new Error("EPIPE");
		for (const line of text.split("\n").filter(Boolean)) {
			const out = this.onLine(this, line);
			if (out !== null) this.controller?.enqueue(new TextEncoder().encode(out));
		}
	}

	end(): void { if (!this.holdExit) this.exit(0); }
	kill(): void { this.exit(137); }
	/** The process ends on its own (a CLI crash). */
	crash(): void { this.exit(1); }

	private exit(code: number): void {
		if (!this.alive) return;
		this.alive = false;
		this.exitCode = code;
		this.controller?.close();
		this.resolveExit(code);
	}
}

export class FakeAside {
	readonly tabs = new Map<string, FakeTab>();
	readonly touched: string[] = [];
	readonly calls: { bin: string; argv: readonly string[]; body: string; values: Record<string, unknown>; session: number }[] = [];
	readonly processes: FakeProcess[] = [];
	readonly actions: string[] = [];
	focusChanges = 0;
	viewportChanges = 0;
	/** Processes started while this is set ignore end() until they are killed or crash. */
	holdExit = false;
	next = 100;
	openRedirect: string | null = null;
	/** Runs once after the read and before the second identity check inside one script. */
	midway: (() => void) | null = null;
	stdoutOverride: string | null = null;
	/** The process reads the script and never answers. */
	hang = false;

	constructor(private readonly m: Modules) {}

	readonly spawn = (bin: string, argv: readonly string[]): FakeProcess => {
		strictEqual(argv[0], "repl");
		strictEqual(argv[1], "--account");
		strictEqual(argv.length, 3);
		const proc = new FakeProcess(this.processes.length + 1, argv, (p, line) => this.line(bin, p, line));
		proc.holdExit = this.holdExit;
		this.processes.push(proc);
		return proc;
	};

	get live(): FakeProcess | undefined {
		return this.processes.filter((proc) => proc.alive).at(-1);
	}

	private line(bin: string, proc: FakeProcess, line: string): string | null {
		const wire = LINE.exec(line);
		if (!wire) throw new Error("stdin line is not the fixed session wrapper");
		const code = Buffer.from(wire[1] as string, "base64").toString("utf8");
		const seq = Number(/ \+ (\d+)\); \}$/.exec(code)?.[1]);
		const script = code.slice("try {\n".length, code.lastIndexOf("\n} catch (error)"));
		strictEqual(this.m.aside.sessionLine(script, seq), `${line}\n`);
		const head = script.slice(0, script.indexOf("\n"));
		ok(head.startsWith("const A = ") && head.endsWith(";"));
		const values = JSON.parse(head.slice("const A = ".length, -1)) as Record<string, unknown>;
		const body = (["list_tabs", "open_owned", "read", "screenshot", "navigate_owned", "act", "close_owned"] as const).find((name) => this.m.aside.asideScript(name, values) === script);
		if (!body) throw new Error("script is not a fixed template");
		this.calls.push({ bin, argv: proc.argv, body, values, session: proc.id });
		if (this.hang) return null;
		const end = `${this.m.aside.END_PREFIX}${seq}\n`;
		// The real page API has no evaluateHandle()/asElement(); act calls elementAt(), which must use locator().nth().
		if (body === "act" && (/\.evaluateHandle\(|\.asElement\(/.test(script) || !script.includes("p.locator(SEL).nth("))) {
			return `ZGW_ASIDE_ERROR p.evaluateHandle is not a function. Aside's Playwright API has no evaluateHandle().\n${end}`;
		}
		if (this.stdoutOverride !== null) return `${this.stdoutOverride}\n${end}`;
		return `noise\n> ${this.m.aside.RESULT_PREFIX}${JSON.stringify(this.exec(body, values, proc.id))}\n${end}`;
	}

	private observe(id: string) {
		const tab = this.tabs.get(id);
		return tab ? { targetId: id, url: tab.url } : { targetId: null, url: "" };
	}

	private doc(id: string, limit = 0) {
		this.touched.push(id);
		const tab = this.tabs.get(id) as FakeTab;
		return { title: tab.title, text: tab.text.slice(0, limit), textLength: tab.text.length, items: tab.items, frames: tab.frames };
	}

	private exec(body: string, a: Record<string, unknown>, session: number): unknown {
		if (body === "list_tabs") return { tabs: [...this.tabs].map(([targetId, tab]) => ({ targetId, url: tab.url, title: tab.title })) };
		const id = a.targetId as string;
		if (body === "open_owned") {
			const targetId = `T${this.next++}`;
			this.tabs.set(targetId, { url: this.openRedirect ?? (a.url as string), title: "owned", text: "owned page", items: [], frames: 0, owner: session });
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
		const owner = (this.tabs.get(id) as FakeTab).owner;
		if (owner !== undefined && owner !== session) return { pre, closed: false };
		this.tabs.delete(id);
		return { pre, closed: true };
	}
}

export const GATEWAY = "http://127.0.0.1:8700";
const threadsTab = (nonce: string): FakeTab => ({ url: "https://www.threads.com/@test/post/1", title: "Threads", text: `post body ${nonce}`, frames: 0,
	items: [{ ref: "e0", tag: "button", role: "", name: "Reply" }, { ref: "e1", tag: "textarea", role: "", name: "Write a reply" }] });

export function setup(m: Modules, opts: { grants?: Targets.AsidePermission[]; account?: () => string | null; exists?: boolean; timeoutMs?: number } = {}) {
	const fake = new FakeAside(m);
	fake.tabs.set("T1", threadsTab("NONCE-A"));
	fake.tabs.set("T2", { ...threadsTab("NONCE-B"), url: "https://www.threads.com/@other/post/2" });
	const registry = new m.targets.AsideTargetRegistry(() => new Date("2026-11-11T00:00:00Z"));
	const grants = new Set(opts.grants ?? ["browser.aside.read"]);
	const adapter = new m.aside.AsideAdapter({ registry, host: "local", gatewayOrigins: [GATEWAY], confirmedAccount: async () => (opts.account ?? (() => "acct-1"))(),
		authorize: (permission) => asidePermits([...grants], permission), spawn: fake.spawn, bin: "~/.local/bin/aside", exists: () => opts.exists ?? true, ...(opts.timeoutMs ? { timeoutMs: opts.timeoutMs } : {}) });
	const ctx = { agentId: "a1", incarnation: 3 };
	const designate = (targetId = "T1") => {
		const tab = fake.tabs.get(targetId) as FakeTab;
		const target = registry.designate({ host: "local", account: "acct-1", targetId, url: tab.url, agentId: "a1", incarnation: 3, gatewayOrigins: [GATEWAY] });
		if ("refused" in target) throw new Error(target.refused);
		return target;
	};
	return { fake, registry, adapter, ctx, designate, grants };
}

type Res = Adapter.AsideResult & Record<string, unknown>;

async function listed(s: ReturnType<typeof setup>, ctx = s.ctx): Promise<readonly Adapter.AsideListedTab[]> {
	const result = await s.adapter.invoke(ctx, { operation: "list_tabs" });
	ok(result.ok);
	ok(Array.isArray(result.tabs));
	return result.tabs as Adapter.AsideListedTab[];
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "list_tabs accepts no fields and uses the fixed read-authorized account script", run: async (m) => {
		deepStrictEqual(m.targets.parseAsideRequest({ operation: "list_tabs" }), { operation: "list_tabs" });
		for (const extra of [{ targetHandle: "h" }, { url: "https://a.example/" }, { account: "other" }, { code: "x" }])
			deepStrictEqual(m.targets.parseAsideRequest({ operation: "list_tabs", ...extra }), { refused: "invalid_input" });
		strictEqual(m.targets.permissionFor("list_tabs"), "browser.aside.read");
		const s = setup(m);
		const tabs = await listed(s);
		strictEqual(tabs.length, 2);
		deepStrictEqual(s.fake.calls.map(({ body, values, argv }) => ({ body, values, argv })), [
			{ body: "list_tabs", values: {}, argv: ["repl", "--account", "acct-1"] },
		]);
		deepStrictEqual(s.fake.touched, []);
		ok(m.aside.asideScript("list_tabs", {}).includes("await listBrowserTabs()"));
	} },
	{ name: "list_tabs skips gateway, loopback, internal, credential and non-web tabs", run: async (m) => {
		const s = setup(m);
		s.fake.tabs.clear();
		const blocked = [`${GATEWAY}/settings`, "http://localhost:3000/", "http://127.0.0.1/", "http://[::1]/", "http://0.0.0.0/",
			["https://device", ".local/"].join(""), ["https://host", ".internal/"].join(""), "https://a.example/login", "https://a.example/oauth/authorize",
			"chrome://settings", "about:blank", "file:///etc/hosts", "data:text/html,x", "javascript:void(0)", "aside://tabs", "not a URL"];
		for (const [i, url] of blocked.entries()) s.fake.tabs.set(`B${i}`, { ...threadsTab(""), url });
		s.fake.tabs.set("safe", { ...threadsTab(""), url: "http://public.example/article" });
		const tabs = await listed(s);
		strictEqual(tabs.length, 1);
		deepStrictEqual(tabs.map(({ kind, title, url }) => ({ kind, title, url })), [
			{ kind: "borrowed", title: "Threads", url: "http://public.example/article" },
		]);
		for (const [i] of blocked.entries()) strictEqual(s.registry.find({ account: "acct-1", targetId: `B${i}`, ...s.ctx }), null);
	} },
	{ name: "list_tabs keeps known handles on the same origin and lists owned tabs as owned", run: async (m) => {
		const s = setup(m);
		const known = s.designate();
		const opened = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://owned.example/a" });
		ok(opened.ok);
		const first = await listed(s);
		strictEqual(first[0]?.targetHandle, known.handle);
		strictEqual(first[2]?.targetHandle, opened.targetHandle);
		strictEqual(first[2]?.kind, "owned");
		(s.fake.tabs.get("T1") as FakeTab).url = "https://www.threads.com/changed?q=private#secret";
		const second = await listed(s);
		deepStrictEqual(second.map((tab) => tab.targetHandle), first.map((tab) => tab.targetHandle));
		strictEqual(second[0]?.url, "https://www.threads.com/changed");
		strictEqual(known.state, "active");
	} },
	{ name: "list_tabs suspends a known tab after an origin change and binds a new handle", run: async (m) => {
		const s = setup(m);
		const known = s.designate();
		await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: known.handle });
		(s.fake.tabs.get("T1") as FakeTab).url = "https://new.example/page?q=private#secret";
		const tabs = await listed(s);
		strictEqual(known.state, "suspended");
		strictEqual(known.snapshotRevision, null);
		ok(tabs[0]?.targetHandle !== known.handle);
		strictEqual(tabs[0]?.url, "https://new.example/page");
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: known.handle }),
			{ ok: false, refused: "target_suspended", targetHandle: known.handle });
		strictEqual(s.registry.find({ account: "acct-1", targetId: "T1", ...s.ctx })?.handle, tabs[0]?.targetHandle);
	} },
	{ name: "list_tabs trims titles, falls back to hostname and limits titles to 200 characters", run: async (m) => {
		const s = setup(m);
		s.fake.tabs.clear();
		for (const [id, title, url] of [
			["trim", " \t A title \n ", "https://trim.example/a?query=secret#fragment"],
			["empty", " \n\t ", "https://fallback.example:8443/?secret=x"],
			["long", `  ${"x".repeat(201)}  `, "https://long.example/"],
			["exact", "y".repeat(200), "https://exact.example/"],
		]) s.fake.tabs.set(id as string, { ...threadsTab(""), title: title as string, url: url as string });
		const tabs = await listed(s);
		deepStrictEqual(tabs.map(({ title, url }) => ({ title, url })), [
			{ title: "A title", url: "https://trim.example/a" },
			{ title: "fallback.example", url: "https://fallback.example:8443/" },
			{ title: "x".repeat(200), url: "https://long.example/" },
			{ title: "y".repeat(200), url: "https://exact.example/" },
		]);
	} },
	{ name: "list_tabs skips malformed entries and falls back for missing or non-string titles", run: async (m) => {
		const s = setup(m);
		s.fake.stdoutOverride = `${m.aside.RESULT_PREFIX}${JSON.stringify({ tabs: [null, {}, { targetId: 1, url: "https://a.example/" },
			{ targetId: "", url: "https://a.example/" }, { targetId: "no-url", url: null },
			{ targetId: "valid", url: "https://valid.example/path?secret=x#f" },
			{ targetId: "numeric-title", url: "https://other.example/", title: 123 }] })}`;
		const tabs = await listed(s);
		deepStrictEqual(tabs.map(({ title, url }) => ({ title, url })), [
			{ title: "valid.example", url: "https://valid.example/path" }, { title: "other.example", url: "https://other.example/" },
		]);
	} },
	{ name: "list_tabs never asks the registry about an entry with an empty or non-string target id", run: async (m) => {
		const s = setup(m);
		const asked: string[] = [];
		const find = s.registry.find.bind(s.registry);
		const designate = s.registry.designate.bind(s.registry);
		s.registry.find = (input) => { asked.push(input.targetId); return find(input); };
		s.registry.designate = (input) => { asked.push(input.targetId); return designate(input); };
		s.fake.stdoutOverride = `${m.aside.RESULT_PREFIX}${JSON.stringify({ tabs: [{ targetId: "", url: "https://a.example/" },
			{ targetId: 7, url: "https://b.example/" }, { targetId: "ok", url: "https://c.example/" }] })}`;
		deepStrictEqual((await listed(s)).map(({ url }) => url), ["https://c.example/"]);
		deepStrictEqual(asked.filter((id) => id !== "ok"), [], "invalid tab IDs must not reach the registry");
	} },
	{ name: "list_tabs denies missing permission before account lookup and refuses an unconfirmed account before CLI", run: async (m) => {
		let checks = 0;
		const denied = setup(m, { grants: [], account: () => { checks++; return null; } });
		deepStrictEqual(await denied.adapter.invoke(denied.ctx, { operation: "list_tabs" }), { ok: false, refused: "permission_denied" });
		strictEqual(checks, 0);
		strictEqual(denied.fake.calls.length, 0);
		denied.grants.add("browser.aside.read");
		deepStrictEqual(await denied.adapter.invoke(denied.ctx, { operation: "list_tabs" }), { ok: false, refused: "target_identity_unclear" });
		strictEqual(checks, 1);
		strictEqual(denied.fake.calls.length, 0);
		const permissions: { permission: Targets.AsidePermission; target: Targets.AsideTarget | null }[] = [];
		const adapter = new m.aside.AsideAdapter({ registry: denied.registry, host: "local", gatewayOrigins: [], confirmedAccount: async () => "acct-1",
			authorize: (permission, target) => { permissions.push({ permission, target }); return false; } });
		deepStrictEqual(await adapter.invoke(denied.ctx, { operation: "list_tabs" }), { ok: false, refused: "permission_denied" });
		deepStrictEqual(permissions, [{ permission: "browser.aside.read", target: null }]);
	} },
	{ name: "list_tabs rejects non-array output and preserves CLI error refusals", run: async (m) => {
		const s = setup(m);
		for (const tabs of [undefined, null, {}, "tabs", 1]) {
			s.fake.stdoutOverride = `${m.aside.RESULT_PREFIX}${JSON.stringify({ tabs })}`;
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "list_tabs" }), { ok: false, refused: "aside_output_invalid" });
		}
		s.fake.stdoutOverride = `${m.aside.RESULT_PREFIX}{"tabs":[]}`;
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "list_tabs" }), { ok: true, tabs: [] });
		s.fake.stdoutOverride = "garbage";
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "list_tabs" }), { ok: false, refused: "aside_output_invalid" });
		const missing = setup(m, { exists: false });
		deepStrictEqual(await missing.adapter.invoke(missing.ctx, { operation: "list_tabs" }), { ok: false, refused: "aside_cli_unavailable" });
		const failed = new m.aside.AsideAdapter({ registry: s.registry, host: "local", gatewayOrigins: [], confirmedAccount: async () => "acct-1",
			authorize: () => true, exists: () => true, run: async () => ({ code: 1, stdout: "" }) });
		deepStrictEqual(await failed.invoke(s.ctx, { operation: "list_tabs" }), { ok: false, refused: "aside_failed" });
	} },
	{ name: "list_tabs registry lookup separates account, agent, incarnation, target and inactive handles", run: async (m) => {
		const s = setup(m);
		const known = s.designate();
		const bound = { account: "acct-1", targetId: "T1", ...s.ctx };
		strictEqual(s.registry.find(bound), known);
		for (const delta of [{ account: "other" }, { targetId: "other" }, { agentId: "other" }, { incarnation: 4 }])
			strictEqual(s.registry.find({ ...bound, ...delta }), null);
		const other = await listed(s, { agentId: "a2", incarnation: 3 });
		ok(other[0]?.targetHandle !== known.handle);
		s.registry.suspend(known);
		strictEqual(s.registry.find(bound), null);
		const active = (await listed(s))[0];
		ok(active?.targetHandle !== known.handle);
		const target = s.registry.find(bound);
		ok(target);
		s.registry.recordClose(target, "test", "closed");
		strictEqual(s.registry.find(bound), null);
	} },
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
		strictEqual(s.registry.find({ account: "acct-1", targetId: "T1", ...s.ctx }), target);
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
		const ask = (ref: string, revision: string) => s.adapter.invoke(s.ctx, { operation: "click", targetHandle: target.handle, snapshotRevision: revision, ref });
		deepStrictEqual(await ask("f1e1", rev), { ok: false, refused: "excluded_frame", targetHandle: target.handle });
		deepStrictEqual(await ask("e0", "old"), { ok: false, refused: "stale_ref", targetHandle: target.handle });
		deepStrictEqual(await ask("e7", rev), { ok: false, refused: "stale_ref", targetHandle: target.handle });
		(s.fake.tabs.get("T1") as FakeTab).items = [{ ref: "e0", tag: "button", role: "", name: "Delete" }];
		deepStrictEqual(await ask("e0", rev), { ok: false, refused: "stale_ref", targetHandle: target.handle });
		deepStrictEqual(s.fake.actions, []);
	} },
	{ name: "Q15: any held tool operation permits click and fill without tickets; no grant denies control", run: async (m) => {
		const s = setup(m);
		const target = s.designate();
		const rev = String((await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Res).snapshotRevision);
		const fill = { operation: "fill", targetHandle: target.handle, snapshotRevision: rev, ref: "e1", text: "hi" };
		s.grants.clear();
		deepStrictEqual(await s.adapter.invoke(s.ctx, fill), { ok: false, refused: "permission_denied", targetHandle: target.handle });
		strictEqual(s.fake.calls.length, 1);
		s.grants.add("browser.aside.read");
		deepStrictEqual(await s.adapter.invoke(s.ctx, fill), { ok: true, targetHandle: target.handle, acted: "fill" });
		deepStrictEqual(s.fake.actions, ["T1:1:fill=hi"]);
		strictEqual(target.snapshotRevision, null);
		deepStrictEqual(await s.adapter.invoke(s.ctx, fill), { ok: false, refused: "stale_ref", targetHandle: target.handle });
		const rev2 = String((await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Res).snapshotRevision);
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "click", targetHandle: target.handle, snapshotRevision: rev2, ref: "e0" }),
			{ ok: true, targetHandle: target.handle, acted: "click" });
		deepStrictEqual(s.fake.actions, ["T1:1:fill=hi", "T1:0:click"]);
	} },
	{ name: "Q15: click acts on the first element; a moved tab, missing output pre or CLI failure never acts", run: async (m) => {
		const s = setup(m, { grants: ["browser.aside.read", "browser.aside.control"] });
		const target = s.designate();
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "evaluate", targetHandle: target.handle }), { ok: false, refused: "invalid_input" });
		const readRev = async () => String((await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Res).snapshotRevision);
		const click = (ref: string, rev: string) => s.adapter.invoke(s.ctx,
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
		deepStrictEqual(await s2.adapter.invoke(s2.ctx,
			{ operation: "click", targetHandle: t2.handle, snapshotRevision: rev2, ref: "e0" }), { ok: false, refused: "origin_changed", targetHandle: t2.handle });
		deepStrictEqual(s.fake.actions.length + s2.fake.actions.length, 1);
		const s3 = setup(m, { grants: ["browser.aside.read", "browser.aside.control"] });
		const t3 = s3.designate();
		const rev3 = String((await s3.adapter.invoke(s3.ctx, { operation: "read", targetHandle: t3.handle }) as Res).snapshotRevision);
		s3.fake.midway = () => { (s3.fake.tabs.get("T1") as FakeTab).url = "https://evil.example/landing"; };
		deepStrictEqual(await s3.adapter.invoke(s3.ctx,
			{ operation: "click", targetHandle: t3.handle, snapshotRevision: rev3, ref: "e0" }), { ok: false, refused: "origin_changed", targetHandle: t3.handle });
		strictEqual(t3.state, "suspended");
	} },
	{ name: "Q14: a ref that is not a host main-document ref never acts even if the CLI listed it", run: async (m) => {
		const s = setup(m, { grants: ["browser.aside.read", "browser.aside.control"] });
		(s.fake.tabs.get("T1") as FakeTab).items = [{ ref: "zz", tag: "button", role: "", name: "Post" }];
		const target = s.designate();
		const rev = String((await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Res).snapshotRevision);
		deepStrictEqual(await s.adapter.invoke(s.ctx,
			{ operation: "click", targetHandle: target.handle, snapshotRevision: rev, ref: "zz" }), { ok: false, refused: "stale_ref", targetHandle: target.handle });
		deepStrictEqual(s.fake.actions, []);
	} },
	{ name: "Q15: borrowed tabs cannot be navigated or closed; gateway UI is never opened", run: async (m) => {
		const s = setup(m, { grants: ["browser.aside.read", "browser.aside.control"] });
		const target = s.designate();
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "navigate_owned", targetHandle: target.handle, url: "https://a.example/" }), { ok: false, refused: "borrowed_target", targetHandle: target.handle });
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "close_owned", targetHandle: target.handle }), { ok: false, refused: "borrowed_target", targetHandle: target.handle });
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "open_owned", url: `${GATEWAY}/settings` }), { ok: false, refused: "protected_target" });
		deepStrictEqual(s.registry.designate({ host: "local", account: "acct-1", targetId: "T9", url: `${GATEWAY}/`, agentId: "a1", incarnation: 3, gatewayOrigins: [GATEWAY] }),
			{ refused: "protected_target" });
		deepStrictEqual(s.registry.designate({ host: "local", account: "", targetId: "T1", url: "https://www.threads.com/", agentId: "a1", incarnation: 3, gatewayOrigins: [GATEWAY] }),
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
		for (const value of ["null", "[]", "5", "{"]) {
			s.fake.stdoutOverride = `${m.aside.RESULT_PREFIX}${value}`;
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: t2.handle }), { ok: false, refused: "aside_output_invalid", targetHandle: t2.handle }, value);
		}
		strictEqual(t2.state, "active");
	} },
	{ name: "D5: one persistent session serves every operation; the owned tab lives until the agent closes it", run: async (m) => {
		const s = setup(m, { grants: ["browser.aside.read", "browser.aside.control"] });
		const borrowed = s.designate();
		const a = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/a" }) as Res;
		strictEqual(a.ok, true);
		strictEqual((await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: String(a.targetHandle) }) as Res).text, "owned page");
		strictEqual((await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: borrowed.handle }) as Res).ok, true);
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "close_owned", targetHandle: String(a.targetHandle) }), { ok: true, targetHandle: a.targetHandle, closed: true });
		strictEqual(s.fake.processes.length, 1);
		deepStrictEqual(s.fake.processes[0]?.argv, ["repl", "--account", "acct-1"]);
		deepStrictEqual(s.fake.calls.map((call) => call.body), ["open_owned", "read", "read", "close_owned"]);
		strictEqual(s.fake.tabs.size, 2);
	} },
	{ name: "D5: a session that exits marks its owned tabs target_changed; the next operation starts a new session", run: async (m) => {
		const s = setup(m, { grants: ["browser.aside.read", "browser.aside.control"] });
		const borrowed = s.designate();
		const a = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/a" }) as Res;
		s.fake.live?.crash();
		await s.fake.processes[0]?.exited;
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: String(a.targetHandle) }), { ok: false, refused: "target_changed", targetHandle: a.targetHandle });
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: String(a.targetHandle) }), { ok: false, refused: "target_suspended", targetHandle: a.targetHandle });
		strictEqual(s.fake.processes.length, 1);
		strictEqual((await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: borrowed.handle }) as Res).ok, true);
		const b = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/b" }) as Res;
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "close_owned", targetHandle: String(b.targetHandle) }), { ok: true, targetHandle: b.targetHandle, closed: true });
		strictEqual(s.fake.processes.length, 2);
		deepStrictEqual(s.fake.calls.map((call) => call.session), [1, 2, 2, 2]);
	} },
	{ name: "D5: an operation past its time limit fails, ends the session, and the adapter recovers", run: async (m) => {
		const s = setup(m, { timeoutMs: 20 });
		const target = s.designate();
		s.fake.hang = true;
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }), { ok: false, refused: "aside_failed", targetHandle: target.handle });
		strictEqual(s.fake.processes[0]?.exitCode, 137);
		s.fake.hang = false;
		strictEqual((await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Res).ok, true);
		strictEqual(s.fake.processes.length, 2);
		strictEqual(target.state, "active");
	} },
	{ name: "D5: shutdown closes the owned tabs through the live session, ends it, and starts no new one", run: async (m) => {
		const s = setup(m, { grants: ["browser.aside.read", "browser.aside.control"] });
		const borrowed = s.designate();
		const a = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/a" }) as Res;
		const b = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/b" }) as Res;
		strictEqual(a.ok && b.ok, true);
		await s.adapter.shutdown();
		deepStrictEqual([...s.fake.tabs.keys()].sort(), ["T1", "T2"]);
		deepStrictEqual(s.registry.receipts.map((r) => [r.reason, r.outcome]), [["adapter_shutdown", "closed"], ["adapter_shutdown", "closed"]]);
		strictEqual(s.fake.processes[0]?.exitCode, 0);
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: borrowed.handle }), { ok: false, refused: "aside_failed", targetHandle: borrowed.handle });
		strictEqual(s.fake.processes.length, 1);
	} },
	{ name: "D5: a new confirmed account gets its own session; the old one ends and later sessions own their tabs", run: async (m) => {
		let account = "acct-1";
		const s = setup(m, { grants: ["browser.aside.read", "browser.aside.control"], account: () => account });
		const a = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/a" }) as Res;
		account = "acct-2";
		const b = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/b" }) as Res;
		await s.fake.processes[0]?.exited;
		deepStrictEqual(s.fake.processes.map((proc) => [proc.argv[2], proc.alive]), [["acct-1", false], ["acct-2", true]]);
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "close_owned", targetHandle: String(b.targetHandle) }), { ok: true, targetHandle: b.targetHandle, closed: true });
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: String(a.targetHandle) }), { ok: false, refused: "account_changed", targetHandle: a.targetHandle });
		strictEqual(s.fake.processes.length, 2);
	} },
	{ name: "D5: an account change marks the old session's owned tabs target_changed while its process is still stopping", run: async (m) => {
		let account = "acct-1";
		const s = setup(m, { grants: ["browser.aside.read", "browser.aside.control"], account: () => account });
		s.fake.holdExit = true;
		const a = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/a" }) as Res;
		s.fake.holdExit = false;
		account = "acct-2";
		strictEqual((await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/b" }) as Res).ok, true);
		const old = s.fake.processes[0] as FakeProcess;
		strictEqual(old.alive, true);
		account = "acct-1";
		deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: String(a.targetHandle) }), { ok: false, refused: "target_changed", targetHandle: a.targetHandle });
		old.crash();
		await old.exited;
	} },
];

export async function load(_src: string, root: string): Promise<Modules> {
	return { targets: await import(join(root, "src/agent/aside-targets.ts")), aside: await import(join(root, "host/omo-bridge/agent-aside.ts")) };
}
