import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type * as Adapter from "../../host/omo-bridge/agent-aside.ts";
import type * as Targets from "../../src/agent/aside-targets.ts";
import { asidePermits } from "../../host/omo-bridge/agent-aside-tool.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { AsideBrowserSim, type SimBody, type SimHooks, type SimTab } from "../fixtures/aside-browser-sim.ts";

// Mutation guards for 294 todo 7 (Aside capabilities). Both modules are parameters so the mutation run can use mutated
// copies of src/ and host/omo-bridge/. The fake CLI is one persistent `aside repl` process per spawn, driven by stdin
// lines (294 item 15 D5): it checks the fixed session wrapper, decodes the JSON literal of each script, checks that the
// rest is one of the adapter's fixed templates, and runs that script on a simulated browser (agent isolation todo 20,
// test/fixtures/aside-browser-sim.ts) that keeps what the real CLI measured: a tab belongs to the process that opened it,
// closeTab() from another process is a silent no-op, and the page API has locator() but no evaluateHandle()/asElement() (D6).
export interface Modules { readonly targets: typeof Targets; readonly aside: typeof Adapter }

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "export function asideBin(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "export function asideSearchPath(" },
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
	// Agent isolation todo 20: the protected-page rule, the click destination check, the dispatch-time Stop and the publication checks.
	{ file: "src/agent/aside-targets.ts", anchor: "export function credentialPath(" },
	{ file: "src/agent/aside-targets.ts", anchor: "function loopbackHost(" },
	{ file: "src/agent/aside-targets.ts", anchor: "const bareHost = ", lines: 1 },
	{ file: "src/agent/aside-targets.ts", anchor: "export const anyPortOrigin = ", lines: 1 },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "if (post === \"protected_target\" && target.kind === \"owned\") await", lines: 2 },
	{ file: "src/agent/aside-targets.ts", anchor: "const portOf = ", lines: 1 },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "function clickRefusal(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\trun(script: string, ms: number, stopped" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tprivate async stillConfirmed(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tprivate async openOwned(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tprivate async read(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tprivate async screenshot(" },
	{ file: "host/omo-bridge/agent-aside.ts", anchor: "\tprivate async navigate(" },
];

export type FakeTab = SimTab;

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

	constructor(readonly id: number, readonly argv: readonly string[], private readonly onLine: (proc: FakeProcess, line: string) => Promise<string | null>) {
		this.stdout = new ReadableStream<Uint8Array>({ start: (controller) => { this.controller = controller; } });
		this.exited = new Promise<number>((resolve) => { this.resolveExit = resolve; });
	}

	write(text: string): void {
		if (!this.alive) throw new Error("EPIPE");
		for (const line of text.split("\n").filter(Boolean)) {
			void this.onLine(this, line).then((out) => { if (out !== null && this.alive) this.controller?.enqueue(new TextEncoder().encode(out)); });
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
	readonly sim = new AsideBrowserSim(this.tabs);
	readonly calls: { bin: string; argv: readonly string[]; body: string; values: Record<string, unknown>; session: number }[] = [];
	readonly processes: FakeProcess[] = [];
	focusChanges = 0;
	viewportChanges = 0;
	/** Processes started while this is set ignore end() until they are killed or crash. */
	holdExit = false;
	/** Runs once inside one script: after its first page read, or for act after the click or fill, before the second identity check. */
	midway: (() => void) | null = null;
	/** Agent isolation todo 20: changes the browser at an exact point of the next scripts (before a script, inside openTab, before a click). */
	inject: Pick<SimHooks, "beforeScript" | "duringOpen" | "beforeAction"> = {};
	stdoutOverride: string | null = null;
	/** The process reads the script and never answers. */
	hang = false;
	/** The next script that reaches the CLI calls `entered`, then its answer waits for `until` (the gate is then cleared). */
	gate: { readonly entered: () => void; readonly until: Promise<void> } | null = null;

	constructor(private readonly m: Modules) {}

	/** Page-side DOM evaluations by target id, and the clicks and fills that reached a page. */
	get touched(): readonly string[] { return this.sim.events.dom; }
	get actions(): readonly string[] { return this.sim.events.actions; }
	set openRedirect(url: string | null) { this.sim.openRedirect = url; }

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

	private async line(bin: string, proc: FakeProcess, line: string): Promise<string | null> {
		const wire = LINE.exec(line);
		if (!wire) throw new Error("stdin line is not the fixed session wrapper");
		const code = Buffer.from(wire[1] as string, "base64").toString("utf8");
		const seq = Number(/ \+ (\d+)\); \}$/.exec(code)?.[1]);
		const script = code.slice("try {\n".length, code.lastIndexOf("\n} catch (error)"));
		strictEqual(this.m.aside.sessionLine(script, seq), `${line}\n`);
		const head = script.slice(0, script.indexOf("\n"));
		ok(head.startsWith("const A = ") && head.endsWith(";"));
		const values = JSON.parse(head.slice("const A = ".length, -1)) as Record<string, unknown>;
		const body: SimBody | undefined = (["list_tabs", "open_owned", "read", "screenshot", "navigate_owned", "act", "close_owned"] as const).find((name) => this.m.aside.asideScript(name, values) === script);
		if (!body) throw new Error("script is not a fixed template");
		this.calls.push({ bin, argv: proc.argv, body, values, session: proc.id });
		if (this.hang) return null;
		const gate = this.gate;
		this.gate = null;
		if (gate) {
			gate.entered();
			await gate.until;
		}
		const end = `${this.m.aside.END_PREFIX}${seq}\n`;
		// The real page API has no evaluateHandle()/asElement(); act calls elementAt(), which must use locator().nth().
		if (body === "act" && (/\.evaluateHandle\(|\.asElement\(/.test(script) || !script.includes("p.locator(SEL).nth("))) {
			return `ZGW_ASIDE_ERROR p.evaluateHandle is not a function. Aside's Playwright API has no evaluateHandle().\n${end}`;
		}
		if (this.stdoutOverride !== null) return `${this.stdoutOverride}\n${end}`;
		const fire = () => { this.midway?.(); this.midway = null; };
		this.sim.hooks = { ...this.inject, afterEvaluate: (_id, at) => { if (at !== "act") fire(); }, afterAction: fire };
		const printed = await this.sim.run(script, body, values, proc.id);
		return `noise\n${printed.map((out) => (out.startsWith(this.m.aside.RESULT_PREFIX) ? `> ${out}` : out)).join("\n")}\n${end}`;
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
		const blocked = [`${GATEWAY}/settings`, "http://localhost:8700/", "http://127.0.0.1:8700/", "http://[::1]:8700/", "http://0.0.0.0:8700/",
			["http://device", ".local:8700/"].join(""), ["http://host", ".internal:8700/"].join(""), "https://a.example/login", "https://a.example/oauth/authorize",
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
		for (const url of [`${GATEWAY}/`, "http://localhost:8700/", "chrome://settings", "file:///etc/hosts", "javascript:alert(1)", "https://x.example/login", "http://host.docker.internal:8700/"])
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
	{ name: "the CLI path follows the official installer of each platform", run: async (m) => {
		// Variable names ignore case on Windows, and an empty value counts as unset.
		strictEqual(m.aside.asideBin("C:\\h", { LocalAppData: "D:\\data" }, "win32"), "D:\\data\\Aside\\CLI\\current\\aside.exe");
		for (const env of [{}, { LOCALAPPDATA: "" }]) {
			strictEqual(m.aside.asideBin("C:\\h", env, "win32"), "C:\\h\\AppData\\Local\\Aside\\CLI\\current\\aside.exe");
		}
		strictEqual(m.aside.asideBin("/h", { LOCALAPPDATA: "/data" }, "darwin"), "/h/.local/bin/aside");
	} },
	{ name: "improvement 1075: on Windows the engine's PATH ends with the folder of the CLI, whatever setup saved, and a Mac's stays as it is", run: async (m) => {
		const saved = "C:\\Bun;C:\\Windows\\System32";
		strictEqual(m.aside.asideSearchPath(saved, "C:\\h", { LOCALAPPDATA: "D:\\data" }, "win32"), `${saved};D:\\data\\Aside\\CLI\\current`);
		strictEqual(m.aside.asideSearchPath(saved, "C:\\h", {}, "win32"), `${saved};C:\\h\\AppData\\Local\\Aside\\CLI\\current`);
		// Without a PATH the engine inherits one (engineSearchPath); a PATH of this folder alone would take the system's away.
		strictEqual(m.aside.asideSearchPath(undefined, "C:\\h", {}, "win32"), undefined);
		strictEqual(m.aside.asideSearchPath("/usr/bin", "/h", { LOCALAPPDATA: "/data" }, "darwin"), "/usr/bin");
	} },
	...T20_GUARDS(),
];

const CONTROL: Targets.AsidePermission[] = ["browser.aside.read", "browser.aside.control"];
const linkTab = (items: FakeTab["items"]): FakeTab => ({ url: "https://site.example/post/1", title: "Site", text: "site body", frames: 0, items });

/** Agent isolation todo 20 (QA-T20-F/A, plan-crosswalk runtime-browser B03-B06): the page boundary at the real page access. */
function T20_GUARDS(): Guard<Modules>[] {
	const readRev = async (s: ReturnType<typeof setup>, handle: string) => {
		const read = await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: handle }) as Res;
		ok(read.ok, JSON.stringify(read));
		return String(read.snapshotRevision);
	};
	const withTab = (m: Modules, tab: FakeTab) => {
		const s = setup(m, { grants: CONTROL });
		s.fake.tabs.set("T1", tab);
		return { s, target: s.designate("T1") };
	};
	return [
		{ name: "T20-F: a same-origin move to a credential page after the host check: no page read, no content, the handle suspends", run: async (m) => {
			const { s, target } = withTab(m, linkTab([{ tag: "button", name: "Go" }]));
			s.fake.inject = { beforeScript: (body) => { if (body === "read") (s.fake.tabs.get("T1") as FakeTab).url = "https://site.example/login?next=/post/1"; } };
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }), { ok: false, refused: "protected_target", targetHandle: target.handle });
			deepStrictEqual(s.fake.touched, []);
			strictEqual(target.state, "suspended");
		} },
		{ name: "T20-F: a same-origin move to a credential page before a click: no page read and no click", run: async (m) => {
			const { s, target } = withTab(m, linkTab([{ tag: "button", name: "Go" }]));
			const rev = await readRev(s, target.handle);
			s.fake.inject = { beforeScript: (body) => { if (body === "act") (s.fake.tabs.get("T1") as FakeTab).url = "https://site.example/account/password"; } };
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "click", targetHandle: target.handle, snapshotRevision: rev, ref: "e0" }),
				{ ok: false, refused: "protected_target", targetHandle: target.handle });
			deepStrictEqual([s.fake.touched, s.fake.actions], [["T1"], []]);
		} },
		{ name: "T20-F: a link whose href changed after the read (same tag, role and name) is a stale ref: no click", run: async (m) => {
			const { s, target } = withTab(m, linkTab([{ tag: "a", name: "Next", href: "/post/2" }]));
			const rev = await readRev(s, target.handle);
			s.fake.inject = { beforeScript: (body) => { if (body === "act") (s.fake.tabs.get("T1") as FakeTab).items = [{ tag: "a", name: "Next", href: "https://elsewhere.example/x" }]; } };
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "click", targetHandle: target.handle, snapshotRevision: rev, ref: "e0" }),
				{ ok: false, refused: "stale_ref", targetHandle: target.handle });
			deepStrictEqual(s.fake.actions, []);
			strictEqual((s.fake.tabs.get("T1") as FakeTab).url, "https://site.example/post/1");
		} },
		{ name: "T20-F: a form action or a control's formaction changed after the read is a stale ref; a reloaded document too", run: async (m) => {
			const items = (action: string, formAction?: string): FakeTab["items"] => [{ tag: "button", name: "Send", form: { action }, ...(formAction ? { formAction } : {}) }];
			for (const change of [(tab: FakeTab) => { tab.items = items("https://elsewhere.example/collect"); }, (tab: FakeTab) => { tab.items = items("/submit", "https://elsewhere.example/x"); },
				(tab: FakeTab) => { tab.doc = (tab.doc ?? 0) + 1000; }]) {
				const { s, target } = withTab(m, linkTab(items("/submit")));
				const rev = await readRev(s, target.handle);
				s.fake.inject = { beforeScript: (body) => { if (body === "act") change(s.fake.tabs.get("T1") as FakeTab); } };
				deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "click", targetHandle: target.handle, snapshotRevision: rev, ref: "e0" }),
					{ ok: false, refused: "stale_ref", targetHandle: target.handle });
				deepStrictEqual(s.fake.actions, []);
			}
			const { s, target } = withTab(m, linkTab(items("/submit")));
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "click", targetHandle: target.handle, snapshotRevision: await readRev(s, target.handle), ref: "e0" }),
				{ ok: true, targetHandle: target.handle, acted: "click" });
			deepStrictEqual(s.fake.actions, ["T1:0:click"]);
		} },
		{ name: "T20-A: a click whose link or form leads to a protected page, or opens another tab or frame, is refused before any script", run: async (m) => {
			const cases: [FakeTab["items"][number], string][] = [
				[{ tag: "a", name: "Gateway", href: `${GATEWAY}/settings` }, "protected_target"],
				[{ tag: "a", name: "Sign in", href: "/%6Cogin" }, "protected_target"],
				[{ tag: "a", name: "Local", href: "http://127.0.0.2:8700/" }, "protected_target"],
				[{ tag: "button", name: "Send", form: { action: "http://localhost.:8700/admin" } }, "protected_target"],
				[{ tag: "button", name: "Send", form: { action: "/submit" }, formAction: "/oauth/authorize" }, "protected_target"],
				[{ tag: "a", name: "Popup", href: "/post/3", target: "_blank" }, "target_identity_unclear"],
				[{ tag: "a", name: "Frame", href: "/post/3", target: "inner" }, "target_identity_unclear"],
				[{ tag: "button", name: "Send", form: { action: "/submit", target: "_blank" } }, "target_identity_unclear"],
			];
			for (const [item, refused] of cases) {
				const { s, target } = withTab(m, linkTab([item]));
				const rev = await readRev(s, target.handle);
				deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "click", targetHandle: target.handle, snapshotRevision: rev, ref: "e0" }),
					{ ok: false, refused, targetHandle: target.handle }, JSON.stringify(item));
				deepStrictEqual([s.fake.actions, s.fake.calls.map((call) => call.body)], [[], ["read"]], JSON.stringify(item));
				strictEqual(s.fake.tabs.size, 2);
			}
			const { s, target } = withTab(m, linkTab([{ tag: "a", name: "Same", href: "/post/2", target: "_self" }, { tag: "a", name: "Script", href: "javascript:void(0)" }]));
			for (const ref of ["e0", "e1"]) {
				strictEqual((await s.adapter.invoke(s.ctx, { operation: "click", targetHandle: target.handle, snapshotRevision: await readRev(s, target.handle), ref }) as Res).ok, true, ref);
			}
			deepStrictEqual(s.fake.actions, ["T1:0:click", "T1:1:click"]);
			const filled = withTab(m, linkTab([{ tag: "input", name: "Search", form: { action: "/oauth/authorize" } }]));
			strictEqual((await filled.s.adapter.invoke(filled.s.ctx, { operation: "fill", targetHandle: filled.target.handle,
				snapshotRevision: await readRev(filled.s, filled.target.handle), ref: "e0", text: "x" }) as Res).ok, true);
		} },
		{ name: "T20-F: navigate of an owned tab that moved to a protected page before the script never calls goto", run: async (m) => {
			const s = setup(m, { grants: CONTROL });
			const opened = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/a" }) as Res;
			ok(opened.ok);
			const id = [...s.fake.tabs.keys()].at(-1) as string;
			s.fake.inject = { beforeScript: (body) => { if (body === "navigate_owned") (s.fake.tabs.get(id) as FakeTab).url = "https://example.com/signin"; } };
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "navigate_owned", targetHandle: String(opened.targetHandle), url: "https://example.com/b" }),
				{ ok: false, refused: "protected_target", targetHandle: opened.targetHandle });
			deepStrictEqual([s.fake.sim.events.navigations, s.fake.touched], [[], []]);
			strictEqual((s.fake.tabs.get(id) as FakeTab).url, "https://example.com/signin");
		} },
		{ name: "T20-F: an ambiguous open closes only the tab this session opened; a foreign tab at another address never confuses it", run: async (m) => {
			const s = setup(m, { grants: CONTROL });
			s.fake.inject = { duringOpen: () => { s.fake.tabs.set("U1", { ...threadsTab(""), url: "https://example.com/a" }); } };
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/a" }), { ok: false, refused: "target_identity_unclear" });
			deepStrictEqual([s.fake.sim.events.opened, s.fake.sim.events.closed], [["T100"], ["T100"]]);
			deepStrictEqual([...s.fake.tabs.keys()].sort(), ["T1", "T2", "U1"]);
			deepStrictEqual(s.registry.ownedActive("a1"), []);
			s.fake.inject = { duringOpen: () => { s.fake.tabs.set("U2", { ...threadsTab(""), url: "https://other.example/" }); } };
			const opened = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/b" }) as Res;
			strictEqual(opened.ok, true);
			strictEqual(s.registry.ownedActive("a1")[0]?.targetId, "T101");
			await s.adapter.cleanup("a1", "user_stop");
			deepStrictEqual([...s.fake.tabs.keys()].sort(), ["T1", "T2", "U1", "U2"]);
		} },
		{ name: "T20-F: an open that lands on a credential page of the same site is closed and refused", run: async (m) => {
			const s = setup(m, { grants: CONTROL });
			s.fake.openRedirect = "https://example.com/login";
			deepStrictEqual((await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/a" }) as Res).refused, "protected_target");
			deepStrictEqual(s.registry.receipts.map((r) => [r.reason, r.outcome]), [["redirected_on_open", "closed"]]);
			deepStrictEqual(s.fake.touched, []);
		} },
		{ name: "T20-F: an account change while the script runs publishes nothing and suspends the handle", run: async (m) => {
			let account = "acct-1";
			const s = setup(m, { account: () => account });
			const target = s.designate();
			s.fake.inject = { beforeScript: (body) => { if (body === "read") account = "acct-2"; } };
			const res = await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle });
			deepStrictEqual(res, { ok: false, refused: "account_changed", targetHandle: target.handle });
			strictEqual(target.state, "suspended");
			s.fake.inject = {};
			account = "acct-1";
			const shot = s.designate("T2");
			s.fake.inject = { beforeScript: (body) => { if (body === "screenshot") account = "acct-2"; } };
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "screenshot", targetHandle: shot.handle }), { ok: false, refused: "account_changed", targetHandle: shot.handle });
		} },
		{ name: "T20-F: a Stop (the call's abort signal) after the checks and before dispatch: no script, no click; queued calls too", run: async (m) => {
			const stop = new AbortController();
			const s = setup(m, { grants: CONTROL, account: () => { stop.abort(); return "acct-1"; } });
			const target = s.designate();
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }, stop.signal),
				{ ok: false, refused: "stopped", targetHandle: target.handle });
			deepStrictEqual([s.fake.calls.length, s.fake.touched], [0, []]);
			const q = setup(m, { grants: CONTROL });
			const t = q.designate();
			const rev = await readRev(q, t.handle);
			const later = new AbortController();
			q.fake.inject = { beforeScript: (body) => { if (body === "read") later.abort(); } };
			const first = q.adapter.invoke(q.ctx, { operation: "read", targetHandle: t.handle });
			const second = q.adapter.invoke(q.ctx, { operation: "click", targetHandle: t.handle, snapshotRevision: rev, ref: "e0" }, later.signal);
			strictEqual((await first as Res).ok, true);
			deepStrictEqual(await second, { ok: false, refused: "stopped", targetHandle: t.handle });
			deepStrictEqual(q.fake.actions, []);
			deepStrictEqual(q.fake.calls.map((call) => call.body), ["read", "read"]);
			const open = new AbortController();
			open.abort();
			deepStrictEqual(await q.adapter.invoke(q.ctx, { operation: "open_owned", url: "https://example.com/a" }, open.signal), { ok: false, refused: "stopped" });
			strictEqual(q.fake.sim.events.opened.length, 0);
		} },
		{ name: "T20-A: encoded credential paths and every loopback spelling are protected; ordinary sites are not", run: async (m) => {
			for (const url of ["https://a.example/%6Cogin", "https://a.example/%256Cogin/x", "https://a.example/%2Flogin", "https://a.example/x/SIGN-IN", "http://127.0.0.2:8700/",
				"http://127.255.255.254:8700/", "http://[::ffff:127.0.0.1]:8700/", "http://[::ffff:7f00:2]:8700/", "http://[::]:8700/", "http://localhost.:8700/", "http://app.localhost:8700/",
				["http://", "LOCAL", "HOST:8700/"].join(""), "http://0x7f.1:8700/", "http://2130706433:8700/", "http://127.1:8700/"]) strictEqual(m.targets.isProtectedUrl(url, [GATEWAY]), true, url);
			strictEqual(m.targets.isProtectedUrl("https://gw.example.net.:8443/app", ["https://gw.example.net:8443"]), true);
			for (const url of ["https://a.example/logins", "https://a.example/blog/security-news", "https://127-0-0-1.example/", "https://localhost.example/", "http://192.0.2.1/",
				"https://a.example/%zz"]) strictEqual(m.targets.isProtectedUrl(url, [GATEWAY]), false, url);
			const s = setup(m, { grants: CONTROL });
			for (const url of ["https://a.example/%6Cogin", "http://127.0.0.2:8700/", "http://[::ffff:127.0.0.1]:8700/", "http://localhost.:8700/"])
				deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "open_owned", url }), { ok: false, refused: "protected_target" }, url);
			s.fake.tabs.set("L1", { ...threadsTab(""), url: "http://127.0.0.2:8700/admin" });
			s.fake.tabs.set("L2", { ...threadsTab(""), url: "https://www.threads.com/%6Cogin" });
			deepStrictEqual((await listed(s)).map((tab) => tab.url), ["https://www.threads.com/@test/post/1", "https://www.threads.com/@other/post/2"]);
			strictEqual(s.fake.calls.filter((call) => call.body === "open_owned").length, 0);
			// IPv4-mapped spellings of 0.0.0.0 and 127/8 are protected, other mapped addresses are not; decoding stops after three rounds.
			for (const url of ["http://[::ffff:0.0.0.0]:8700/", "http://[::ffff:127.0.0.0]:8700/", "https://a.example/%25256Cogin"]) strictEqual(m.targets.isProtectedUrl(url, [GATEWAY]), true, url);
			for (const url of ["http://[::ffff:1:0]:8700/", "https://a.example/%2525256Cogin"]) strictEqual(m.targets.isProtectedUrl(url, [GATEWAY]), false, url);
		} },
		{ name: "T20-M: navigate answers the new address; a redirect elsewhere or to a protected page, a vanished or replaced tab is origin_changed and suspends", run: async (m) => {
			const owned = async () => {
				const s = setup(m, { grants: CONTROL });
				const opened = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/a" }) as Res;
				const target = s.registry.ownedActive("a1")[0];
				ok(target);
				return { s, handle: String(opened.targetHandle), target };
			};
			const moved = await owned();
			deepStrictEqual(await moved.s.adapter.invoke(moved.s.ctx, { operation: "navigate_owned", targetHandle: moved.handle, url: "https://example.com/b" }),
				{ ok: true, targetHandle: moved.handle, url: "https://example.com/b" });
			for (const post of [{ url: "https://other.example/" }, null, { targetId: "T999", url: "https://example.com/b" }]) {
				const o = await owned();
				const pre = { targetId: o.target.targetId, url: "https://example.com/a" };
				o.s.fake.stdoutOverride = `${m.aside.RESULT_PREFIX}${JSON.stringify({ pre, ...(post ? { post: { targetId: o.target.targetId, ...post } } : {}) })}`;
				deepStrictEqual(await o.s.adapter.invoke(o.s.ctx, { operation: "navigate_owned", targetHandle: o.handle, url: "https://example.com/b" }),
					{ ok: false, refused: "origin_changed", targetHandle: o.handle }, JSON.stringify(post));
				strictEqual(o.target.state, "suspended", JSON.stringify(post));
			}
			const p = await owned();
			deepStrictEqual(await p.s.adapter.invoke(p.s.ctx, { operation: "navigate_owned", targetHandle: p.handle, url: "https://example.com/oauth/authorize" }),
				{ ok: false, refused: "protected_target", targetHandle: p.handle });
			deepStrictEqual(p.s.fake.calls.map((call) => call.body), ["open_owned"]);
		} },
		{ name: "T20-V1: loopback and local names are protected only on a gateway port; a local development server is listed, opened and read", run: async (m) => {
			const gateways = [GATEWAY, "http://127.0.0.1:8701", "http://192.0.2.10:8701"];
			for (const url of ["http://127.0.0.1:8700/", "http://localhost:8701/x", "http://[::1]:8700/", "http://192.0.2.10:8701/", "http://127.0.0.1:3000/login", "http://127.0.0.2:8701/"])
				strictEqual(m.targets.isProtectedUrl(url, gateways), true, url);
			for (const url of ["http://127.0.0.1:3000/", "http://localhost:5173/app", "http://[::1]:8080/", ["http://printer", ".local/"].join(""), "http://192.0.2.10:3000/", "http://127.0.0.1/"])
				strictEqual(m.targets.isProtectedUrl(url, gateways), false, url);
			strictEqual(m.targets.isProtectedUrl("https://127.0.0.1/", ["https://127.0.0.1:443"]), true);
			strictEqual(m.targets.isProtectedUrl("http://127.0.0.1/", ["https://127.0.0.1:443"]), false);
			// Default ports count as the scheme's own: https 443 and http 80 match an explicit 443 or 80 of the other scheme.
			strictEqual(m.targets.isProtectedUrl("https://127.0.0.1/", ["http://192.0.2.10:443"]), true);
			strictEqual(m.targets.isProtectedUrl("http://127.0.0.1/", ["https://192.0.2.10:80"]), true);
			strictEqual(m.targets.isProtectedUrl("http://127.0.0.1/", ["http://192.0.2.10:443"]), false);
			// A host that is neither loopback nor a gateway name is a target on a gateway port too.
			for (const url of ["https://a.example:8700/", "http://192.0.2.99:8701/", "http://printer.example:8700/"]) strictEqual(m.targets.isProtectedUrl(url, gateways), false, url);
			const s = setup(m, { grants: CONTROL });
			s.fake.tabs.set("D1", { ...threadsTab("DEV"), url: "http://localhost:3000/app" });
			s.fake.tabs.set("G1", { ...threadsTab("GW"), url: "http://localhost:8700/" });
			const tabs = await listed(s);
			deepStrictEqual(tabs.map((tab) => tab.url).filter((url) => url.includes("localhost")), ["http://localhost:3000/app"]);
			const dev = tabs.find((tab) => tab.url === "http://localhost:3000/app");
			ok(dev);
			ok(String((await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: dev.targetHandle }) as Res).text).includes("DEV"));
			strictEqual((await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "http://127.0.0.1:3000/next" }) as Res).ok, true);
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "http://127.0.0.1:8700/" }), { ok: false, refused: "protected_target" });
		} },
		{ name: "V2-2: a label for a submit control and every submitter bind to the submitter's formaction, formtarget and formmethod, else the form's; a protected one is refused", run: async (m) => {
			const click = async (items: FakeTab["items"], change?: (t: FakeTab) => void) => {
				const { s, target } = withTab(m, linkTab(items));
				const rev = await readRev(s, target.handle);
				if (change) s.fake.inject = { beforeScript: (body) => { if (body === "act") change(s.fake.tabs.get("T1") as FakeTab); } };
				const res = await s.adapter.invoke(s.ctx, { operation: "click", targetHandle: target.handle, snapshotRevision: rev, ref: "e0" }) as Res;
				return { res: res.ok ? `ok:${String(res.acted)}` : res.refused, actions: [...s.fake.actions], url: (s.fake.tabs.get("T1") as FakeTab).url };
			};
			const submit = (formAction: string, formAction2 = "/post/3", extra: Record<string, string> = {}) =>
				({ tag: "button", name: "x", type: "submit", form: { action: formAction2 }, formAction, ...extra }) as FakeTab["items"][number];
			const label = (control: FakeTab["items"][number]): FakeTab["items"] => [{ tag: "label", role: "button", name: "Go", control }, control];
			const still = "https://site.example/post/1";
			deepStrictEqual(await click(label(submit("/login"))), { res: "protected_target", actions: [], url: still });
			deepStrictEqual(await click(label(submit(`${GATEWAY}/admin`))), { res: "protected_target", actions: [], url: still });
			deepStrictEqual(await click(label(submit("/post/2", "/login"))), { res: "ok:click", actions: ["T1:0:click"], url: "https://site.example/post/2" });
			deepStrictEqual(await click(label(submit("/post/2", "/post/3", { formTarget: "_blank" }))), { res: "target_identity_unclear", actions: [], url: still });
			deepStrictEqual(await click([submit("/post/2", "/post/3", { formMethod: "post" })], (t) => { t.items = [submit("/post/2", "/post/3", { formMethod: "get" })]; }),
				{ res: "stale_ref", actions: [], url: still });
		} },
		{ name: "V2-6: a click in a work tab that lands on a credential page (a redirect) closes the tab with a receipt and answers protected_target", run: async (m) => {
			const s = setup(m, { grants: CONTROL });
			s.fake.sim.openPage = { title: "A", text: "a", items: [{ tag: "a", name: "Go", href: "/go" }] };
			const opened = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/a" }) as Res;
			const target = s.registry.ownedActive("a1")[0];
			ok(target);
			s.fake.sim.redirects.set("https://example.com/go", { to: "https://example.com/login" });
			const rev = await readRev(s, String(opened.targetHandle));
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "click", targetHandle: String(opened.targetHandle), snapshotRevision: rev, ref: "e0" }),
				{ ok: false, refused: "protected_target", targetHandle: opened.targetHandle });
			strictEqual(target.state, "closed");
			deepStrictEqual(s.registry.receipts.map((r) => [r.reason, r.outcome]), [["clicked_to_protected", "closed"]]);
			strictEqual(s.fake.tabs.has(target.targetId), false);
			// A work tab a click moves to another site is suspended, not closed; a borrowed tab is never closed.
			const other = setup(m, { grants: CONTROL });
			other.fake.sim.openPage = { title: "A", text: "a", items: [{ tag: "a", name: "Go", href: "/go" }] };
			const second = await other.adapter.invoke(other.ctx, { operation: "open_owned", url: "https://example.com/a" }) as Res;
			other.fake.sim.redirects.set("https://example.com/go", { to: "https://elsewhere.example/x" });
			deepStrictEqual(await other.adapter.invoke(other.ctx, { operation: "click", targetHandle: String(second.targetHandle), snapshotRevision: await readRev(other, String(second.targetHandle)), ref: "e0" }),
				{ ok: false, refused: "origin_changed", targetHandle: second.targetHandle });
			deepStrictEqual(other.registry.receipts, []);
			const { s: borrowed, target: user } = withTab(m, linkTab([{ tag: "a", name: "Go", href: "/go" }]));
			borrowed.fake.sim.redirects.set("https://site.example/go", { to: "https://site.example/login" });
			deepStrictEqual(await borrowed.adapter.invoke(borrowed.ctx, { operation: "click", targetHandle: user.handle, snapshotRevision: await readRev(borrowed, user.handle), ref: "e0" }),
				{ ok: false, refused: "protected_target", targetHandle: user.handle });
			deepStrictEqual(borrowed.registry.receipts, []);
			strictEqual(borrowed.fake.tabs.has("T1"), true);
		} },
		{ name: "T20-V3: a navigation that lands on a credential page (a redirect; goto times out there) closes the work tab and answers protected_target", run: async (m) => {
			const s = setup(m, { grants: CONTROL });
			const opened = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/a" }) as Res;
			const target = s.registry.ownedActive("a1")[0];
			ok(target);
			s.fake.sim.redirects.set("https://example.com/next", { to: "https://example.com/login", timeout: true });
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "navigate_owned", targetHandle: String(opened.targetHandle), url: "https://example.com/next" }),
				{ ok: false, refused: "protected_target", targetHandle: opened.targetHandle });
			strictEqual(target.state, "closed");
			deepStrictEqual(s.registry.receipts.map((r) => [r.reason, r.outcome]), [["navigated_to_protected", "closed"]]);
			strictEqual(s.fake.tabs.has(target.targetId), false);
			deepStrictEqual(s.registry.ownedActive("a1"), []);
		} },
		{ name: "T20-V2: XHTML and SVG links bind by localName and href or xlink:href; a protected one is refused, a benign one clicks, a changed one is stale", run: async (m) => {
			const click = async (tab: FakeTab, ref = "e0", change?: (t: FakeTab) => void) => {
				const { s, target } = withTab(m, tab);
				const rev = await readRev(s, target.handle);
				if (change) s.fake.inject = { beforeScript: (body) => { if (body === "act") change(s.fake.tabs.get("T1") as FakeTab); } };
				const res = await s.adapter.invoke(s.ctx, { operation: "click", targetHandle: target.handle, snapshotRevision: rev, ref }) as Res;
				return { res: res.ok ? `ok:${String(res.acted)}` : res.refused, actions: [...s.fake.actions], url: (s.fake.tabs.get("T1") as FakeTab).url };
			};
			const xhtml = (items: FakeTab["items"]): FakeTab => ({ ...linkTab(items), xhtml: true });
			deepStrictEqual(await click(xhtml([{ tag: "a", name: "Sign in", href: "/login" }])), { res: "protected_target", actions: [], url: "https://site.example/post/1" });
			deepStrictEqual(await click(xhtml([{ tag: "button", name: "Send", form: { action: "/oauth/authorize" } }])), { res: "protected_target", actions: [], url: "https://site.example/post/1" });
			deepStrictEqual(await click(xhtml([{ tag: "a", name: "Next", href: "/post/2" }])), { res: "ok:click", actions: ["T1:0:click"], url: "https://site.example/post/2" });
			deepStrictEqual(await click(xhtml([{ tag: "a", name: "Next", href: "/post/2" }]), "e0", (t) => { t.items = [{ tag: "a", name: "Next", href: "https://elsewhere.example/x" }]; }),
				{ res: "stale_ref", actions: [], url: "https://site.example/post/1" });
			for (const svg of [{ tag: "a", ns: "svg", name: "", href: "/login" }, { tag: "a", ns: "svg", xlink: true, name: "", href: "/login" }] as FakeTab["items"])
				deepStrictEqual(await click(linkTab([svg])), { res: "protected_target", actions: [], url: "https://site.example/post/1" }, JSON.stringify(svg));
			deepStrictEqual(await click(linkTab([{ tag: "a", ns: "svg", name: "", href: "/post/2" }])), { res: "ok:click", actions: ["T1:0:click"], url: "https://site.example/post/2" });
			// A prefixed SVG link in an XHTML page: tagName is `svg:a`, the element is still a link by its localName.
			deepStrictEqual(await click(xhtml([{ tag: "a", ns: "svg", prefix: "svg", name: "", href: "/login" }])), { res: "protected_target", actions: [], url: "https://site.example/post/1" });
		} },
		{ name: "T20-V2: a click follows the link around an element; an element holding a link or submit control, or an unresolvable link, is unbound", run: async (m) => {
			const decide = async (items: FakeTab["items"], ref: string) => {
				const { s, target } = withTab(m, linkTab(items));
				const rev = await readRev(s, target.handle);
				const res = await s.adapter.invoke(s.ctx, { operation: "click", targetHandle: target.handle, snapshotRevision: rev, ref }) as Res;
				return [res.ok ? "ok" : res.refused, s.fake.actions.length, (s.fake.tabs.get("T1") as FakeTab).url];
			};
			const wrapped = [{ tag: "div", role: "button", name: "inner", children: [{ tag: "a", name: "inner", href: "/post/2" }] }, { tag: "a", name: "inner", href: "/post/2" }];
			deepStrictEqual(await decide(wrapped, "e0"), ["target_identity_unclear", 0, "https://site.example/post/1"]);
			deepStrictEqual(await decide(wrapped, "e1"), ["ok", 1, "https://site.example/post/2"]);
			deepStrictEqual(await decide([{ tag: "div", role: "button", name: "pay", children: [{ tag: "button", name: "pay", form: { action: "/pay" } }] }], "e0"),
				["target_identity_unclear", 0, "https://site.example/post/1"]);
			deepStrictEqual(await decide([{ tag: "button", name: "Go", parent: { tag: "a", name: "", href: "/login" } }], "e0"), ["protected_target", 0, "https://site.example/post/1"]);
			deepStrictEqual(await decide([{ tag: "button", name: "Go", parent: { tag: "a", name: "", href: "/post/3" } }], "e0"), ["ok", 1, "https://site.example/post/3"]);
			deepStrictEqual(await decide([{ tag: "a", name: "Broken", href: "http://[" }], "e0"), ["target_identity_unclear", 0, "https://site.example/post/1"]);
		} },
		{ name: "T20-V2: <base target> is the effective target of links and forms without their own; an own target wins", run: async (m) => {
			const decide = async (items: FakeTab["items"]) => {
				const { s, target } = withTab(m, { ...linkTab(items), baseTarget: "_blank" });
				const rev = await readRev(s, target.handle);
				const res = await s.adapter.invoke(s.ctx, { operation: "click", targetHandle: target.handle, snapshotRevision: rev, ref: "e0" }) as Res;
				return [res.ok ? "ok" : res.refused, s.fake.sim.events.opened.length, s.fake.actions.length];
			};
			deepStrictEqual(await decide([{ tag: "a", name: "Next", href: "/post/2" }]), ["target_identity_unclear", 0, 0]);
			deepStrictEqual(await decide([{ tag: "button", name: "Send", form: { action: "/submit" } }]), ["target_identity_unclear", 0, 0]);
			deepStrictEqual(await decide([{ tag: "a", name: "Next", href: "/post/2", target: "_self" }]), ["ok", 0, 1]);
		} },
		{ name: "T20-V4: page files, path parameters and hash routes of a login page are credential pages, in the rule and in the in-page gate", run: async (m) => {
			for (const url of ["https://a.example/login.html", "https://a.example/account/login.php", "https://a.example/signin.aspx", "https://a.example/login;jsessionid=1",
				"https://a.example/app#/login", "https://a.example/app/#/oauth/authorize?x=1", "https://a.example/%6Cogin.html"]) strictEqual(m.targets.isProtectedUrl(url, []), true, url);
			for (const url of ["https://a.example/login-help", "https://a.example/logins.html", "https://a.example/.well-known/security.txt", "https://a.example/blog#login",
				"https://a.example/login.png"]) strictEqual(m.targets.isProtectedUrl(url, []), false, url);
			const { s, target } = withTab(m, linkTab([{ tag: "button", name: "Go" }]));
			s.fake.inject = { beforeScript: (body) => { if (body === "read") (s.fake.tabs.get("T1") as FakeTab).url = "https://site.example/post/1#/login"; } };
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }), { ok: false, refused: "protected_target", targetHandle: target.handle });
			deepStrictEqual(s.fake.touched, []);
		} },
		{ name: "T20-M: a short page is read whole; a screenshot of exactly the size limit is a PNG and one more character is not", run: async (m) => {
			const s = setup(m);
			const target = s.designate();
			const length = (s.fake.tabs.get("T1") as FakeTab).text.length;
			const read = await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Res;
			deepStrictEqual([read.complete, read.range], [true, { start: 0, end: length, total: length }]);
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "screenshot", targetHandle: target.handle }),
				{ ok: true, targetHandle: target.handle, view: "png_base64", image: Buffer.from("png").toString("base64") });
			const seen = { targetId: "T1", url: (s.fake.tabs.get("T1") as FakeTab).url };
			for (const [size, view] of [[4_000_000, "png_base64"], [4_000_001, "view_unavailable"]] as const) {
				s.fake.stdoutOverride = `${m.aside.RESULT_PREFIX}${JSON.stringify({ pre: seen, doc: { frames: 0 }, image: "x".repeat(size), post: seen })}`;
				strictEqual((await s.adapter.invoke(s.ctx, { operation: "screenshot", targetHandle: target.handle }) as Res).view, view, String(size));
			}
		} },
		{ name: "T20-M: unparseable CLI output, a read that does not say where each element leads, and a fill of an unknown ref never act", run: async (m) => {
			const s = setup(m, { grants: CONTROL });
			const target = s.designate();
			s.fake.stdoutOverride = `${m.aside.RESULT_PREFIX}{broken`;
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }), { ok: false, refused: "aside_output_invalid", targetHandle: target.handle });
			const seen = { targetId: "T1", url: (s.fake.tabs.get("T1") as FakeTab).url };
			s.fake.stdoutOverride = `${m.aside.RESULT_PREFIX}${JSON.stringify({ pre: seen, post: seen, doc: { title: "t", text: "x", textLength: 1, frames: 0,
				items: [{ ref: "e0", tag: "button", role: "", name: "Go" }], bind: [], identity: { url: seen.url, timeOrigin: 0 } } })}`;
			const bare = await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle }) as Res;
			s.fake.stdoutOverride = null;
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "click", targetHandle: target.handle, snapshotRevision: String(bare.snapshotRevision), ref: "e0" }),
				{ ok: false, refused: "stale_ref", targetHandle: target.handle });
			const rev = await readRev(s, target.handle);
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "fill", targetHandle: target.handle, snapshotRevision: rev, ref: "e7", text: "x" }),
				{ ok: false, refused: "stale_ref", targetHandle: target.handle });
			deepStrictEqual([s.fake.calls.map((call) => call.body), s.fake.actions], [["read", "read", "read"], []]);
			const denied = setup(m, { grants: [] });
			deepStrictEqual(await denied.adapter.invoke(denied.ctx, { operation: "open_owned", url: "https://example.com/a" }), { ok: false, refused: "permission_denied" });
			strictEqual(denied.fake.calls.length, 0);
			// An opened tab the CLI reports without an id is never bound, so no later listing can match an empty id.
			const blank = setup(m, { grants: CONTROL });
			blank.fake.stdoutOverride = `${m.aside.RESULT_PREFIX}${JSON.stringify({ opened: { targetId: "", url: "https://example.com/a" } })}`;
			deepStrictEqual(await blank.adapter.invoke(blank.ctx, { operation: "open_owned", url: "https://example.com/a" }), { ok: false, refused: "target_identity_unclear" });
			deepStrictEqual(blank.registry.ownedActive("a1"), []);
		} },
		{ name: "T20-M: a Stop drops the script waiting in the queue (stopped) and answers its receipt; the script already at the CLI runs to its end", run: async (m) => {
			const s = setup(m);
			const target = s.designate();
			let release!: () => void;
			const entered = new Promise<void>((resolve) => { s.fake.gate = { entered: resolve, until: new Promise<void>((done) => { release = done; }) }; });
			const running = s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle });
			await entered;
			const queued = s.adapter.invoke(s.ctx, { operation: "read", targetHandle: target.handle });
			for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
			deepStrictEqual(await s.adapter.cleanup("a1", "user_stop"), { stopped: [], failed: [] });
			release();
			strictEqual((await running).ok, true);
			deepStrictEqual(await queued, { ok: false, refused: "stopped", targetHandle: target.handle });
			deepStrictEqual(s.fake.calls.map((call) => call.body), ["read"]);
		} },
		{ name: "T20-M: a known tab that moved to a credential page of its origin is no longer listed (bug 394)", run: async (m) => {
			const s = setup(m);
			const known = s.designate();
			(s.fake.tabs.get("T1") as FakeTab).url = "https://www.threads.com/login";
			const tabs = await listed(s);
			deepStrictEqual(tabs.map((tab) => tab.url), ["https://www.threads.com/@other/post/2"]);
			ok(!tabs.some((tab) => tab.targetHandle === known.handle));
		} },
		{ name: "T20-M: after an account switch the old session's owned tabs are lost at once, even while that process has not exited (bug 340)", run: async (m) => {
			let account = "acct-1";
			const s = setup(m, { grants: CONTROL, account: () => account });
			s.fake.holdExit = true;
			try {
				const first = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/a" }) as Res;
				account = "acct-2";
				ok((await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/b" }) as Res).ok);
				account = "acct-1";
				deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "read", targetHandle: String(first.targetHandle) }),
					{ ok: false, refused: "target_changed", targetHandle: first.targetHandle });
				strictEqual(s.fake.processes[0]?.alive, true);
				deepStrictEqual(s.fake.calls.map((call) => call.body), ["open_owned", "open_owned"]);
			} finally {
				for (const proc of s.fake.processes) proc.kill();
			}
		} },
		// Work 63902443 (bug 607 sweep): screenshot, navigate and open repeat the checks of read, act and list_tabs line by line.
		{ name: "T20-F: a screenshot of a tab that moved to a credential page reads no page; a move during it or a CLI failure publishes no image", run: async (m) => {
			const { s, target } = withTab(m, linkTab([{ tag: "button", name: "Go" }]));
			s.fake.inject = { beforeScript: (body) => { if (body === "screenshot") (s.fake.tabs.get("T1") as FakeTab).url = "https://site.example/login"; } };
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "screenshot", targetHandle: target.handle }), { ok: false, refused: "protected_target", targetHandle: target.handle });
			deepStrictEqual([s.fake.touched, target.state], [[], "suspended"]);
			const moved = withTab(m, linkTab([{ tag: "button", name: "Go" }]));
			moved.s.fake.midway = () => { (moved.s.fake.tabs.get("T1") as FakeTab).url = "https://evil.example/"; };
			deepStrictEqual(await moved.s.adapter.invoke(moved.s.ctx, { operation: "screenshot", targetHandle: moved.target.handle }),
				{ ok: false, refused: "origin_changed", targetHandle: moved.target.handle });
			const broken = withTab(m, linkTab([{ tag: "button", name: "Go" }]));
			broken.s.fake.stdoutOverride = "secret stack trace";
			deepStrictEqual(await broken.s.adapter.invoke(broken.s.ctx, { operation: "screenshot", targetHandle: broken.target.handle }),
				{ ok: false, refused: "aside_output_invalid", targetHandle: broken.target.handle });
			strictEqual(broken.target.state, "active");
		} },
		{ name: "T20-M: a navigate CLI failure keeps the tab; a landing on a protected page suspends it even when the close fails; a navigation makes old refs stale", run: async (m) => {
			const owned = async () => {
				const s = setup(m, { grants: CONTROL });
				const opened = await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/a" }) as Res;
				const target = s.registry.ownedActive("a1")[0];
				ok(target);
				return { s, handle: String(opened.targetHandle), target };
			};
			const failed = await owned();
			failed.s.fake.stdoutOverride = "secret stack trace";
			deepStrictEqual(await failed.s.adapter.invoke(failed.s.ctx, { operation: "navigate_owned", targetHandle: failed.handle, url: "https://example.com/b" }),
				{ ok: false, refused: "aside_output_invalid", targetHandle: failed.handle });
			strictEqual(failed.target.state, "active");
			const landed = await owned();
			const pre = { targetId: landed.target.targetId, url: "https://example.com/a" };
			landed.s.fake.stdoutOverride = `${m.aside.RESULT_PREFIX}${JSON.stringify({ pre, post: { targetId: landed.target.targetId, url: "https://example.com/login" } })}`;
			deepStrictEqual(await landed.s.adapter.invoke(landed.s.ctx, { operation: "navigate_owned", targetHandle: landed.handle, url: "https://example.com/b" }),
				{ ok: false, refused: "protected_target", targetHandle: landed.handle });
			deepStrictEqual([landed.target.state, landed.s.registry.receipts.map((r) => [r.reason, r.outcome])], ["suspended", [["navigated_to_protected", "close_failed"]]]);
			const stale = await owned();
			(stale.s.fake.tabs.get(stale.target.targetId) as FakeTab).items = [{ ref: "e0", tag: "button", role: "", name: "Go" }];
			const rev = await readRev(stale.s, stale.handle);
			ok((await stale.s.adapter.invoke(stale.s.ctx, { operation: "navigate_owned", targetHandle: stale.handle, url: "https://example.com/b" }) as Res).ok);
			deepStrictEqual(await stale.s.adapter.invoke(stale.s.ctx, { operation: "click", targetHandle: stale.handle, snapshotRevision: rev, ref: "e0" }),
				{ ok: false, refused: "stale_ref", targetHandle: stale.handle });
			deepStrictEqual([stale.s.fake.actions, stale.s.fake.calls.map((call) => call.body)], [[], ["open_owned", "read", "navigate_owned"]]);
		} },
		{ name: "T20-F: open_owned without a confirmed account is refused before any script", run: async (m) => {
			const s = setup(m, { grants: CONTROL, account: () => null });
			deepStrictEqual(await s.adapter.invoke(s.ctx, { operation: "open_owned", url: "https://example.com/a" }), { ok: false, refused: "target_identity_unclear" });
			deepStrictEqual([s.fake.calls.length, s.fake.processes.length], [0, 0]);
		} },
	];
}

export async function load(_src: string, root: string): Promise<Modules> {
	return { targets: await import(join(root, "src/agent/aside-targets.ts")), aside: await import(join(root, "host/omo-bridge/agent-aside.ts")) };
}
