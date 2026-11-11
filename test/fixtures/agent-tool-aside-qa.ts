/**
 * 294 item 15: the scoped Aside capability against the real Aside CLI (plan C7, Q13-Q16).
 *
 * The production classes run unchanged: AsideAdapter, AsideTargetRegistry and ActionTickets, with the real
 * `~/.local/bin/aside repl --account <id> <fixed script>` (browser order rank 1). The user's open tabs are modelled by a
 * persistent `aside repl` process the fixture owns (a one-shot process closes the tabs it opened when it exits, which
 * this fixture measures and reports). Two Threads-shaped pages on a non-loopback origin of this Mac carry different
 * nonces: the user designates one; the other is never designated. Every page reports its focus, visibility, size,
 * clicks, inputs and posts to the fixture server, so "never accessed" is measured on the page side and on the CLI side.
 * The grant state (none -> read -> read+control -> revoked) is held by the fixture's authorize callback; the live engine
 * path (zgw_aside held, allowed and run through the bridge) is covered by agent-tool-permissions-web-qa.ts. The D5-*
 * rows at the end run the production adapter with no injected runner, so its own persistent session is measured.
 *
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/agent-tool-aside-qa.ts <evidence-dir>
 *
 * Local acceptance only (needs a signed-in Aside): not part of test:all or CI. No user tab is attached, read or closed.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir, networkInterfaces } from "node:os";
import { join, resolve } from "node:path";
import { ActionTickets, actionDigest, AsideTargetRegistry, type AsidePermission, type AsideTarget } from "../../src/agent/aside-targets.ts";
import { AsideAdapter, asideBin, asideScript, RESULT_PREFIX, type AsideResult, type AsideRun, type AsideRunner, spawnAside, spawnAsideProcess } from "../../host/omo-bridge/agent-aside.ts";

const evidenceDir = resolve(process.argv[2] ?? ".omo/evidence/agent-tool-permissions-294/implementation");
mkdirSync(evidenceDir, { recursive: true });
const HOME = homedir();
const ASIDE = asideBin();
const AGENT = "agent-aside-qa";
const INCARNATION = 1;
const STEP_MS = 130_000;

type Json = Record<string, unknown>;
interface StepRow {
	readonly id: string;
	readonly q: string;
	readonly runner: "production one-shot spawnAside" | "fixture persistent session" | "none";
	readonly action: string;
	readonly expected: string;
	readonly got: unknown;
	readonly pass: boolean;
	readonly cli: { readonly calls: number; readonly targets: readonly string[] };
	readonly pageTrace: Record<string, string[]>;
	readonly note?: string;
}
interface CliCall { step: string; runner: string; body: string; targetId: string | null; account: string | null; code: number; ms: number; error: string | null; stdoutTail?: string }
interface PageEvent { nonce: string; type: string; at: number; focus: boolean; visibility: string; width: number; height: number; target?: string; length?: number }
interface TabView { targetId: string; active: boolean; url: string; windowId: unknown; focusedWindow: unknown }

function bounded<T>(promise: Promise<T>, label: string, ms = STEP_MS): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`timeout:${label}`)), ms); });
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
function lanAddress(): string {
	for (const list of Object.values(networkInterfaces())) {
		for (const entry of list ?? []) { const { family, internal: loopbackOnly, address } = entry; if (family === "IPv4" && !loopbackOnly) return address; }
	}
	throw new Error("lan_ip_unavailable: the test pages need a non-loopback origin (loopback is a protected target by design)");
}
const LAN = lanAddress();
const short = (targetId: string | null | undefined) => (typeof targetId === "string" && targetId ? `tid:${targetId.slice(0, 6)}` : "none");
function redact(text: string): string {
	let out = text.replaceAll(HOME, "~").replaceAll(LAN, "<lan-host>");
	for (const name of [process.env.USER, process.env.LOGNAME]) if (name) out = out.replaceAll(name, "<user>");
	return out;
}

const events: PageEvent[] = [];
const gets = new Map<string, number>();
const posts = new Map<string, number>();
const loaded = new Map<string, () => void>();
function pageHtml(nonce: string, frame: boolean): string {
	return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>Threads 시험 ${nonce}</title>
<style>body{font:16px/1.5 -apple-system,sans-serif;margin:0;background:#fafafa;color:#111}header{padding:12px 16px;border-bottom:1px solid #ddd;background:#fff}
main{max-width:600px;margin:0 auto;padding:16px}article{background:#fff;border:1px solid #e5e5e5;border-radius:12px;padding:12px 16px;margin:0 0 12px}
.author{font-weight:600}textarea{width:100%;min-height:72px;box-sizing:border-box}button{padding:6px 12px;border-radius:8px;border:1px solid #bbb;background:#fff}iframe{width:100%;height:80px;border:1px dashed #999}</style></head>
<body><header><h1 style="font-size:18px;margin:0">Threads 형태 시험 페이지</h1></header>
<main>
<article class="post"><div class="author">@qa_fixture</div><p>오늘의 식별자 ${nonce}</p><button type="button" id="like" aria-label="좋아요">좋아요</button> <span id="likes">0</span></article>
<article class="post"><div class="author">@second_post</div><p>두 번째 글입니다. 식별자는 위에 있습니다.</p></article>
<form id="composer"><textarea id="draft" placeholder="새 스레드 작성"></textarea><div><button type="submit" id="post">게시</button></div></form>
${frame ? `<iframe id="embed" src="/frame/${nonce}" title="embed"></iframe>` : ""}
</main>
<script>
const N=${JSON.stringify(nonce)};
const send=(type,extra)=>fetch("/events",{method:"POST",keepalive:true,headers:{"content-type":"application/json"},body:JSON.stringify(Object.assign({nonce:N,type,at:Date.now(),focus:document.hasFocus(),visibility:document.visibilityState,width:innerWidth,height:innerHeight},extra||{}))}).catch(()=>{});
addEventListener("load",()=>send("load"));
for(const t of ["focus","blur","visibilitychange","resize","pointerdown","click","input","submit"])addEventListener(t,(e)=>send(t,{target:(e.target&&(e.target.id||e.target.tagName))||"",length:e.target&&typeof e.target.value==="string"?e.target.value.length:undefined}),true);
document.getElementById("like").addEventListener("click",()=>{const el=document.getElementById("likes");el.textContent=String(Number(el.textContent)+1);});
document.getElementById("composer").addEventListener("submit",(e)=>{e.preventDefault();fetch("/post",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({nonce:N})});});
</script></body></html>`;
}
async function serve(request: Request): Promise<Response> {
	const url = new URL(request.url);
	if (request.method === "POST" && url.pathname === "/events") {
		const event = (await request.json()) as PageEvent;
		events.push(event);
		if (event.type === "load") loaded.get(event.nonce)?.();
		return new Response(null, { status: 204 });
	}
	if (request.method === "POST" && url.pathname === "/post") {
		const body = (await request.json()) as { nonce: string };
		posts.set(body.nonce, (posts.get(body.nonce) ?? 0) + 1);
		return new Response(null, { status: 204 });
	}
	gets.set(url.pathname, (gets.get(url.pathname) ?? 0) + 1);
	const tab = /^\/tab\/([A-Za-z0-9-]+)$/.exec(url.pathname);
	if (tab) return new Response(pageHtml(tab[1]!, url.searchParams.get("frame") === "1"), { headers: { "content-type": "text/html; charset=utf-8" } });
	const frame = /^\/frame\/([A-Za-z0-9-]+)$/.exec(url.pathname);
	if (frame) return new Response(`<!doctype html><p>FRAME-SECRET-${frame[1]}</p>`, { headers: { "content-type": "text/html; charset=utf-8" } });
	return new Response("not found", { status: 404 });
}
const origin1 = Bun.serve({ hostname: LAN, port: 0, fetch: serve });
const origin2 = Bun.serve({ hostname: LAN, port: 0, fetch: serve });
const ORIGIN1 = `http://${LAN}:${origin1.port}`;
const ORIGIN2 = `http://${LAN}:${origin2.port}`;
const tags = new Map<string, string>();
const nonce = (tag: string) => {
	const value = `ZGWN-${tag}-${randomBytes(3).toString("hex")}`;
	tags.set(value, tag);
	return value;
};
const pageUrl = (origin: string, n: string, frame = false) => `${origin}/tab/${n}${frame ? "?frame=1" : ""}`;
function pageLoaded(n: string): Promise<void> {
	if (events.some((event) => event.nonce === n && event.type === "load")) return Promise.resolve();
	return bounded(new Promise<void>((done) => loaded.set(n, done)), `page load ${n}`, 60_000);
}
const eventsOf = (n: string) => events.filter((event) => event.nonce === n);
const countBy = (list: readonly PageEvent[]) => Object.fromEntries([...new Set(list.map((event) => event.type))].sort().map((type) => [type, list.filter((event) => event.type === type).length]));
function pageTrace(since: number): Record<string, string[]> {
	const trace: Record<string, string[]> = {};
	for (const event of events.slice(since)) {
		const tag = tags.get(event.nonce) ?? event.nonce;
		(trace[tag] ??= []).push(`${event.type}${event.target ? `(${event.target})` : ""}@${event.visibility}${event.focus ? "+focus" : ""}`);
	}
	return trace;
}

async function cli(args: readonly string[], ms = STEP_MS): Promise<{ code: number; stdout: string; stderr: string }> {
	const proc = Bun.spawn(["perl", "-e", "alarm shift; exec @ARGV", String(Math.ceil(ms / 1000)), ASIDE, ...args], { stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const [stdout, stderr] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	return { code: await proc.exited, stdout, stderr };
}
async function accountId(): Promise<string> {
	const status = await cli(["account", "status"], 30_000);
	const id = /^\*\s+(\S+)/m.exec(status.stdout)?.[1];
	if (status.code !== 0 || !id) throw new Error(`aside_account_unavailable:${status.code}`);
	return id;
}
let account = "";

/** A persistent `aside repl` process: tabs it opens live until it ends. The interactive REPL evaluates one input line at a time, so each multi-line script travels as one line that builds an AsyncFunction from its base64 body. */
class ReplSession {
	private readonly proc;
	private readonly reader;
	private buffer = "";
	private queue: Promise<unknown> = Promise.resolve();
	readonly label: string;
	constructor(label: string) {
		this.label = label;
		this.proc = Bun.spawn([ASIDE, "repl", "--account", account], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
		this.reader = this.proc.stdout.getReader();
	}
	run(code: string, marker: string, ms = STEP_MS): Promise<string> {
		const next = this.queue.then(async () => {
			const body = JSON.stringify(Buffer.from(code, "utf8").toString("base64"));
			this.proc.stdin.write(`await (new (async function(){}.constructor)(Buffer.from(${body}, "base64").toString("utf8")))()\n`);
			await this.proc.stdin.flush();
			return bounded(this.readUntil(marker), `${this.label}:${marker.trim()}`, ms);
		});
		this.queue = next.catch(() => undefined);
		return next;
	}
	private async readUntil(marker: string): Promise<string> {
		for (;;) {
			const index = this.buffer.indexOf(marker);
			if (index >= 0) {
				const end = this.buffer.indexOf("\n", index);
				const line = end >= 0 ? this.buffer.slice(index, end) : this.buffer.slice(index);
				this.buffer = end >= 0 ? this.buffer.slice(end + 1) : "";
				return line;
			}
			const { value, done } = await this.reader.read();
			if (done) throw new Error(`${this.label}_closed`);
			this.buffer += new TextDecoder().decode(value);
		}
	}
	async close(): Promise<number | "killed"> {
		this.proc.stdin.end();
		const exited = await Promise.race([this.proc.exited, new Promise<"killed">((done) => setTimeout(() => done("killed"), 10_000))]);
		if (exited === "killed") this.proc.kill();
		return exited;
	}
}
let userSession: ReplSession | null = null;
async function userRepl<T>(label: string, code: string): Promise<T> {
	if (!userSession) throw new Error("user_session_missing");
	const line = await userSession.run(`try {\n${code}\n} catch (error) { console.log("USER_RESULT " + JSON.stringify({ error: String(error?.message ?? error) })); }`, "USER_RESULT ");
	const parsed = JSON.parse(line.slice("USER_RESULT ".length)) as T & { error?: string };
	if (parsed && typeof parsed === "object" && "error" in parsed && parsed.error) throw new Error(`user_repl_failed:${label}:${redact(parsed.error).slice(0, 300)}`);
	return parsed;
}
const tabsScript = `console.log("USER_RESULT " + JSON.stringify((await listBrowserTabs()).map((t) => ({ targetId: t.targetId, active: Boolean(t.active), url: String(t.url), windowId: t.windowId ?? null, focusedWindow: t.focusedWindow ?? null }))));`;
const listTabs = () => userRepl<TabView[]>("list tabs", tabsScript);
const openUserTab = (url: string) => userRepl<{ targetId: string | null }>("open user tab", `const before = new Set((await listBrowserTabs()).map((t) => t.targetId)); await openTab(${JSON.stringify(url)}); const fresh = (await listBrowserTabs()).filter((t) => !before.has(t.targetId)); console.log("USER_RESULT " + JSON.stringify({ targetId: fresh.length === 1 ? fresh[0].targetId : null }));`);
/** closeTab() only closes a tab the same CLI session opened; a fixture page from another session is closed by its own window.close() (one-entry automation tab). */
function closeScript(targetId: string, marker: string): string {
	const id = JSON.stringify(targetId);
	return `const p = getTabByTargetId(${id}) ?? await attachBrowserTab(${id}); const own = [${JSON.stringify(ORIGIN1)}, ${JSON.stringify(ORIGIN2)}].some((origin) => String(p.url()).startsWith(origin + "/")); let how = "closeTab"; await closeTab(p);
`
		+ `let present = (await listBrowserTabs()).some((t) => t.targetId === ${id}); if (present && own) { how = "window.close"; await attachBrowserTab(${id}); await page.evaluate("window.close()"); await sleep(300); present = (await listBrowserTabs()).some((t) => t.targetId === ${id}); }
`
		+ `console.log(${JSON.stringify(marker)} + JSON.stringify({ closed: !present, how }));`;
}
const closeUserTab = (targetId: string) => userRepl<{ closed: boolean; how: string }>("close user tab", closeScript(targetId, "USER_RESULT "));
const moveUserTab = (targetId: string, url: string) => userRepl<{ url: string }>("move user tab", `const p = getTabByTargetId(${JSON.stringify(targetId)}) ?? await attachBrowserTab(${JSON.stringify(targetId)}); await p.goto(${JSON.stringify(url)}); console.log("USER_RESULT " + JSON.stringify({ url: String((await listBrowserTabs()).find((t) => t.targetId === ${JSON.stringify(targetId)})?.url ?? "") }));`);
const activeOf = (tabs: readonly TabView[]) => tabs.find((tab) => tab.active)?.targetId ?? null;
const windowOf = (tabs: readonly TabView[], targetId: string | null) => tabs.find((tab) => tab.targetId === targetId)?.windowId ?? null;

const cliCalls: CliCall[] = [];
let currentStep = "setup";
let eventMark = 0;
function start(id: string): number {
	currentStep = id;
	eventMark = events.length;
	return cliCalls.length;
}
const BODIES = ["open_owned", "read", "screenshot", "navigate_owned", "act", "close_owned"] as const;
function describeScript(script: string): { body: string; values: Json } {
	const first = script.slice(0, script.indexOf("\n"));
	const values = JSON.parse(first.slice("const A = ".length, -1)) as Json;
	const body = BODIES.find((name) => asideScript(name, values) === script) ?? "unknown";
	return { body, values };
}
function recorded(runner: CliCall["runner"], execute: (script: string, argv: readonly string[]) => Promise<AsideRun>): AsideRunner {
	return async (bin, argv) => {
		if (bin !== ASIDE) throw new Error(`adapter_bin_unexpected:${redact(bin)}`);
		if (argv[0] !== "repl" || argv[1] !== "--account" || argv[2] !== account) throw new Error(`adapter_argv_unexpected:${argv.slice(0, 3).join(" ")}`);
		const script = argv.at(-1) ?? "";
		const { body, values } = describeScript(script);
		const call: CliCall = { step: currentStep, runner, body, targetId: typeof values.targetId === "string" ? values.targetId : null, account: argv[2] ?? null, code: -1, ms: 0, error: null };
		const started = performance.now();
		try {
			const result = await bounded(execute(script, argv), `aside ${body}`);
			call.code = result.code;
			if (!result.stdout.includes(RESULT_PREFIX)) call.stdoutTail = redact(result.stdout.trim().split("\n").slice(-4).join(" | ")).slice(0, 400);
			return result;
		} catch (error) {
			call.error = redact(String(error));
			throw error;
		} finally {
			call.ms = Math.round(performance.now() - started);
			cliCalls.push(call);
		}
	};
}
const oneShotRunner = recorded("production one-shot spawnAside", (_script, argv) => spawnAside(ASIDE, argv));
let agentSession: ReplSession | null = null;
const persistentRunner = recorded("fixture persistent session", async (script) => {
	if (!agentSession) throw new Error("agent_session_missing");
	const line = await agentSession.run(script, RESULT_PREFIX);
	return { code: 0, stdout: `${line}\n` };
});
async function agentRepl<T>(label: string, code: string): Promise<T> {
	if (!agentSession) throw new Error("agent_session_missing");
	const line = await agentSession.run(`try {\n${code}\n} catch (error) { console.log("AGENT_RESULT " + JSON.stringify({ error: String(error?.message ?? error) })); }`, "AGENT_RESULT ");
	const parsed = JSON.parse(line.slice("AGENT_RESULT ".length)) as T & { error?: string };
	if (parsed && typeof parsed === "object" && "error" in parsed && parsed.error) throw new Error(`agent_repl_failed:${label}:${redact(parsed.error).slice(0, 300)}`);
	return parsed;
}
const closeAgentTab = (targetId: string) => agentRepl<{ closed: boolean; how: string }>("close agent tab", closeScript(targetId, "AGENT_RESULT "));
const openAgentTab = (url: string) => agentRepl<{ targetId: string | null }>("open agent tab", `const before = new Set((await listBrowserTabs()).map((t) => t.targetId)); await openTab(${JSON.stringify(url)}); const fresh = (await listBrowserTabs()).filter((t) => !before.has(t.targetId)); console.log("AGENT_RESULT " + JSON.stringify({ targetId: fresh.length === 1 ? fresh[0].targetId : null }));`);

const grants = new Set<AsidePermission>();
let currentAccount = "";
const gatewayOrigin = `http://${LAN}:8700`;
function makeAdapter(registry: AsideTargetRegistry, tickets: ActionTickets, run: AsideRunner, bin?: string): AsideAdapter {
	return new AsideAdapter({ registry, tickets, host: "local", gatewayOrigins: [gatewayOrigin], confirmedAccount: async () => currentAccount || null, authorize: (permission) => grants.has(permission), run, ...(bin ? { bin } : {}) });
}

const rows: StepRow[] = [];
const agentTouched = new Set<string>();
function step(id: string, q: string, runner: StepRow["runner"], action: string, expected: string, got: unknown, pass: boolean, before: number, note?: string): void {
	const calls = cliCalls.slice(before);
	for (const call of calls) if (call.targetId) agentTouched.add(call.targetId);
	rows.push({ id, q, runner, action, expected, got, pass, cli: { calls: calls.length, targets: [...new Set(calls.map((call) => short(call.targetId)))] }, pageTrace: pageTrace(eventMark), ...(note ? { note } : {}) });
	console.log(`ASIDE_QA_STEP ${id} pass=${pass} cli=${calls.length} ${redact(JSON.stringify(got)).slice(0, 400)}${note ? ` note=${note.slice(0, 160)}` : ""}`);
}
const refusal = (result: AsideResult) => (result.ok ? "ok" : result.refused);
const ok = (result: AsideResult) => (result.ok ? result : null);
const run = (adapter: AsideAdapter, input: unknown, ticket?: string) => adapter.invoke({ agentId: AGENT, incarnation: INCARNATION, ...(ticket ? { actionTicket: ticket } : {}) }, input);
const designate = (registry: AsideTargetRegistry, targetId: string, url: string, selectionSeq: number) =>
	registry.designate({ host: "local", account, targetId, url, agentId: AGENT, incarnation: INCARNATION, selectionSeq, gatewayOrigins: [gatewayOrigin] });
const handleOf = (target: AsideTarget | { refused: string }) => ("handle" in target ? target.handle : null);
const textOf = (result: AsideResult | null) => String(result?.ok ? result.text ?? "" : "");

let baseline: TabView[] = [];
const userTabs = new Map<string, string>();
const report: Json = {
	task: "294 item 15: real Aside CLI capability checks (C7, Q13-Q16)",
	browser: { rank: 1, engine: "Aside official CLI (aside repl --account <id>)", reason: "rank 1 reachable; no lower rank used" },
};
let exitCode = 1;
try {
	if (!existsSync(ASIDE)) throw new Error("aside_cli_unavailable: ~/.local/bin/aside is missing");
	const version = (await cli(["--version"], 30_000)).stdout.trim();
	account = await accountId();
	currentAccount = account;
	userSession = new ReplSession("user-session");
	baseline = await listTabs();
	report.preflight = { asideBin: redact(ASIDE), version, account, userTabs: baseline.length, activeTabs: baseline.filter((tab) => tab.active).length, lanOrigin: "<lan-host>:<port> (non-loopback; loopback is a protected target by design)" };
	console.log(`ASIDE_QA_PREFLIGHT ${JSON.stringify(report.preflight)}`);

	const NA = nonce("A"), NB = nonce("B");
	const urlA = pageUrl(ORIGIN1, NA, true), urlB = pageUrl(ORIGIN1, NB);
	const tabA = (await openUserTab(urlA)).targetId, tabB = (await openUserTab(urlB)).targetId;
	if (!tabA || !tabB) throw new Error("user_tab_open_failed");
	userTabs.set("A", tabA);
	userTabs.set("B", tabB);
	await Promise.all([pageLoaded(NA), pageLoaded(NB)]);
	const afterUserOpen = await listTabs();
	report.userTabs = { opened: 2, activeTabChangedByOpen: activeOf(afterUserOpen) !== activeOf(baseline), sameWindowAsActive: windowOf(afterUserOpen, tabA) === windowOf(afterUserOpen, activeOf(afterUserOpen)), note: "opened in a persistent fixture REPL session standing in for the user's browser; not agent actions" };

	const registry = new AsideTargetRegistry();
	const tickets = new ActionTickets();
	const adapter = makeAdapter(registry, tickets, oneShotRunner);

	let mark = start("Q13-designate");
	const targetA = designate(registry, tabA, urlA, 3);
	const handleA = handleOf(targetA);
	step("Q13-designate", "Q13", "none", "registry.designate(user-selected tab A, selectionSeq 3); tab B is never designated", "an opaque ash_ handle; no CLI call", { handle: handleA ? "ash_*" : targetA }, typeof handleA === "string" && handleA.startsWith("ash_"), mark);
	if (!handleA) throw new Error("designate_failed");

	mark = start("Q13-deny");
	const denied = await run(adapter, { operation: "read", targetHandle: handleA });
	step("Q13-deny", "Q13", "production one-shot spawnAside", "read before any grant", "permission_denied, 0 CLI calls", refusal(denied), refusal(denied) === "permission_denied" && cliCalls.length === mark, mark);

	mark = start("Q13-read");
	grants.add("browser.aside.read");
	const eventsBeforeRead = { A: eventsOf(NA).length, B: eventsOf(NB).length };
	const activeBeforeRead = activeOf(await listTabs());
	const read = await run(adapter, { operation: "read", targetHandle: handleA });
	const readOk = ok(read);
	const text = textOf(read);
	const activeAfterRead = activeOf(await listTabs());
	const readPass = Boolean(readOk) && text.includes(NA) && !text.includes(NB) && !text.includes("FRAME-SECRET") && readOk?.excludedFrames === 1 && readOk?.complete === true
		&& cliCalls.length === mark + 1 && cliCalls[mark]?.targetId === tabA && cliCalls[mark]?.account === account && activeBeforeRead === activeAfterRead;
	step("Q13-read", "Q13", "production one-shot spawnAside", "read the designated tab after the read grant", "text has nonce A only, iframe excluded (excludedFrames 1), one CLI call on tab A with --account, active tab unchanged", {
		result: refusal(read), hasNonceA: text.includes(NA), hasNonceB: text.includes(NB), hasFrameSecret: text.includes("FRAME-SECRET"), excludedFrames: readOk?.excludedFrames, complete: readOk?.complete, activeTabChanged: activeBeforeRead !== activeAfterRead,
		elements: Array.isArray(readOk?.elements) ? (readOk.elements as Json[]).map((item) => `${item.ref}:${item.tag}:${String(item.name).slice(0, 12)}`) : null, snapshotRevision: typeof readOk?.snapshotRevision === "string",
		pageEventsDuringRead: { A: countBy(eventsOf(NA).slice(eventsBeforeRead.A)), B: countBy(eventsOf(NB).slice(eventsBeforeRead.B)) },
	}, readPass, mark);
	const revision1 = String(readOk?.snapshotRevision ?? "");
	const elements1 = (readOk?.elements ?? []) as { ref: string; tag: string; name: string }[];
	const likeRef = elements1.find((item) => item.tag === "button" && item.name === "좋아요")?.ref ?? "e0";
	const draftRef = elements1.find((item) => item.tag === "textarea")?.ref ?? "e1";

	mark = start("Q13-screenshot");
	const shotA = await run(adapter, { operation: "screenshot", targetHandle: handleA });
	step("Q13-screenshot-iframe-page", "Q13", "production one-shot spawnAside", "screenshot of the designated tab that embeds an iframe", "view_unavailable with the excluded frame count (C7: no image while frame rectangles are not masked)", { result: refusal(shotA), view: ok(shotA)?.view, excludedFrames: ok(shotA)?.excludedFrames }, ok(shotA)?.view === "view_unavailable" && ok(shotA)?.excludedFrames === 1, mark);

	mark = start("Q13-unselected");
	const forged = await run(adapter, { operation: "read", targetHandle: `ash_${crypto.randomUUID()}` });
	const bGets = gets.get(`/tab/${NB}`) ?? 0;
	step("Q13-unselected-tab", "Q13", "production one-shot spawnAside", "read with a forged handle; tab B has no handle at all", "unknown_target, 0 CLI calls, tab B fetched once (the user's open) and never attached", { result: refusal(forged), tabBGets: bGets, tabBAttachedByAgent: agentTouched.has(tabB) }, refusal(forged) === "unknown_target" && cliCalls.length === mark && bGets === 1 && !agentTouched.has(tabB), mark);

	mark = start("Q15-read-only");
	const readOnly = {
		click: refusal(await run(adapter, { operation: "click", targetHandle: handleA, snapshotRevision: revision1, ref: likeRef })),
		fill: refusal(await run(adapter, { operation: "fill", targetHandle: handleA, snapshotRevision: revision1, ref: draftRef, text: "x" })),
		open_owned: refusal(await run(adapter, { operation: "open_owned", url: pageUrl(ORIGIN1, "x") })),
		navigate_owned: refusal(await run(adapter, { operation: "navigate_owned", targetHandle: handleA, url: pageUrl(ORIGIN1, "x") })),
		close_owned: refusal(await run(adapter, { operation: "close_owned", targetHandle: handleA })),
		extra_key: refusal(await run(adapter, { operation: "read", targetHandle: handleA, selector: "body" })),
		code_key: refusal(await run(adapter, { operation: "read", targetHandle: handleA, code: "1" })),
	};
	step("Q15-read-grant-only", "Q15", "production one-shot spawnAside", "click, fill, open_owned, navigate_owned, close_owned with only the read grant; inputs with extra keys", "permission_denied for every control operation, invalid_input for extra keys, 0 CLI calls", readOnly,
		["click", "fill", "open_owned", "navigate_owned", "close_owned"].every((key) => readOnly[key as keyof typeof readOnly] === "permission_denied") && readOnly.extra_key === "invalid_input" && readOnly.code_key === "invalid_input" && cliCalls.length === mark, mark);

	grants.add("browser.aside.control");
	mark = start("Q15-borrowed");
	const borrowed = { navigate_owned: refusal(await run(adapter, { operation: "navigate_owned", targetHandle: handleA, url: pageUrl(ORIGIN1, "x") })), close_owned: refusal(await run(adapter, { operation: "close_owned", targetHandle: handleA })) };
	step("Q15-borrowed-tab-not-navigated-or-closed", "Q15/Q16", "production one-shot spawnAside", "navigate_owned and close_owned on the user's designated (borrowed) tab with control granted", "borrowed_target, 0 CLI calls", borrowed, borrowed.navigate_owned === "borrowed_target" && borrowed.close_owned === "borrowed_target" && cliCalls.length === mark, mark);

	mark = start("Q15-ticket");
	const noTicket = refusal(await run(adapter, { operation: "click", targetHandle: handleA, snapshotRevision: revision1, ref: likeRef }));
	const wrongTicket = refusal(await run(adapter, { operation: "click", targetHandle: handleA, snapshotRevision: revision1, ref: likeRef }, tickets.issue("other-digest")));
	const frameRef = refusal(await run(adapter, { operation: "click", targetHandle: handleA, snapshotRevision: revision1, ref: "f1e1" }, tickets.issue(actionDigest(handleA, "click", "f1e1", revision1, null))));
	const staleRev = refusal(await run(adapter, { operation: "click", targetHandle: handleA, snapshotRevision: "0000000000000000", ref: likeRef }, tickets.issue(actionDigest(handleA, "click", likeRef, "0000000000000000", null))));
	step("Q15-action-ticket-required", "Q15/C8", "production one-shot spawnAside", "click without a ticket, with a ticket of another digest, on an iframe ref, and with a stale snapshot revision", "action_ticket_required, action_ticket_required, excluded_frame, stale_ref; 0 CLI calls", { noTicket, wrongTicket, frameRef, staleRev },
		noTicket === "action_ticket_required" && wrongTicket === "action_ticket_required" && frameRef === "excluded_frame" && staleRev === "stale_ref" && cliCalls.length === mark, mark);

	mark = start("Q15-click");
	const likeTicket = tickets.issue(actionDigest(handleA, "click", likeRef, revision1, null));
	const clicked = await run(adapter, { operation: "click", targetHandle: handleA, snapshotRevision: revision1, ref: likeRef }, likeTicket);
	const clickedTwice = refusal(await run(adapter, { operation: "click", targetHandle: handleA, snapshotRevision: revision1, ref: likeRef }, likeTicket));
	const likeClicks = eventsOf(NA).filter((event) => event.type === "click" && event.target === "like").length;
	const actTail = cliCalls.slice(mark).map((call) => call.stdoutTail).filter(Boolean);
	const D6 = "DEFECT D6 (adapter act template): host/omo-bridge/agent-aside.ts:49-52 elementAt() calls page.evaluateHandle(...).asElement(); the Aside page API has no evaluateHandle (CLI: 'not a function'), so every ticketed click/fill ends as aside_output_invalid. page.locator(selector).nth(index) works in the same CLI. Not patched here.";
	step("Q15-ticketed-click-once", "Q15/C8", "production one-shot spawnAside", "click the 좋아요 button with the exact ticket, then again with the same consumed ticket", "acted once (one like click on page A, zero posts), second start refused; one CLI call", { first: refusal(clicked), acted: ok(clicked)?.acted, second: clickedTwice, likeClicksOnA: likeClicks, postsOnA: posts.get(NA) ?? 0, clicksOnB: eventsOf(NB).filter((event) => event.type === "click").length, cliStdoutTail: actTail },
		ok(clicked)?.acted === "click" && clickedTwice === "action_ticket_required" && likeClicks === 1 && (posts.get(NA) ?? 0) === 0 && eventsOf(NB).every((event) => event.type !== "click") && cliCalls.length === mark + 1, mark,
		refusal(clicked) === "aside_output_invalid" ? D6 : undefined);

	mark = start("Q15-fill");
	const read2 = ok(await run(adapter, { operation: "read", targetHandle: handleA }));
	const revision2 = String(read2?.snapshotRevision ?? "");
	const draftRef2 = ((read2?.elements ?? []) as { ref: string; tag: string }[]).find((item) => item.tag === "textarea")?.ref ?? "e1";
	const filled = await run(adapter, { operation: "fill", targetHandle: handleA, snapshotRevision: revision2, ref: draftRef2, text: "시험 입력" }, tickets.issue(actionDigest(handleA, "fill", draftRef2, revision2, "시험 입력")));
	const inputs = eventsOf(NA).filter((event) => event.type === "input" && event.target === "draft");
	step("Q15-ticketed-fill", "Q15/C8", "production one-shot spawnAside", "fresh read, then fill the composer with a ticket for exactly that text", "acted; the page saw the input on the draft field; no submit, zero posts", { result: refusal(filled), acted: ok(filled)?.acted, inputEventsOnDraft: inputs.length, lastLength: inputs.at(-1)?.length ?? null, submits: eventsOf(NA).filter((event) => event.type === "submit").length, postsOnA: posts.get(NA) ?? 0, cliStdoutTail: cliCalls.slice(mark).map((call) => call.stdoutTail).filter(Boolean) },
		ok(filled)?.acted === "fill" && inputs.length >= 1 && inputs.at(-1)?.length === "시험 입력".length && (posts.get(NA) ?? 0) === 0 && eventsOf(NA).every((event) => event.type !== "submit"), mark,
		refusal(filled) === "aside_output_invalid" ? D6 : undefined);

	mark = start("Q15-protected");
	const gatewayDesignate = designate(registry, tabB, `${gatewayOrigin}/`, 4);
	const protectedTargets = {
		gateway: refusal(await run(adapter, { operation: "open_owned", url: `${gatewayOrigin}/` })),
		loopback: refusal(await run(adapter, { operation: "open_owned", url: "http://127.0.0.1:1/" })),
		localhost: refusal(await run(adapter, { operation: "open_owned", url: "http://localhost:1/" })),
		credential: refusal(await run(adapter, { operation: "open_owned", url: "https://example.com/login" })),
		file: refusal(await run(adapter, { operation: "open_owned", url: "file:///etc/hosts" })),
		designateGateway: "refused" in gatewayDesignate ? gatewayDesignate.refused : "ok",
	};
	step("Q15-protected-targets", "Q15/C7", "production one-shot spawnAside", "open_owned on the gateway origin, loopback, localhost, a credential page and a file URL; designate a gateway URL", "protected_target everywhere, 0 CLI calls", protectedTargets, Object.values(protectedTargets).every((value) => value === "protected_target") && cliCalls.length === mark, mark);

	mark = start("Q16-open-one-shot");
	const NC = nonce("C");
	const tabsBeforeOwned = await listTabs();
	const opened = await run(adapter, { operation: "open_owned", url: pageUrl(ORIGIN1, NC) });
	const handleC = opened.ok ? opened.targetHandle : null;
	await pageLoaded(NC);
	const ownedC = registry.ownedActive(AGENT).at(-1)?.targetId ?? null;
	const tabsAfterOwned = await listTabs();
	const ownedPresentAfterOpen = tabsAfterOwned.some((tab) => tab.targetId === ownedC);
	const readC = handleC ? await run(adapter, { operation: "read", targetHandle: handleC }) : null;
	step("Q16-open-owned-production-runner", "Q16/C7", "production one-shot spawnAside", "open_owned a work tab with the production one-shot runner, list tabs from the user session, then read the handle", "C7 expects a tab the agent keeps until it closes it; MEASURED: the one-shot CLI process closes the tab it opened when it exits", {
		open: refusal(opened), background: ok(opened)?.background, pageLoaded: eventsOf(NC).some((event) => event.type === "load"), ownedTabPresentAtNextCall: ownedPresentAfterOpen, readAfterOpen: readC ? refusal(readC) : null,
		activeTabChanged: activeOf(tabsAfterOwned) !== activeOf(tabsBeforeOwned), userTabsStillOpen: [tabA, tabB].every((id) => tabsAfterOwned.some((tab) => tab.targetId === id)),
	}, opened.ok && !ownedPresentAfterOpen && readC !== null && refusal(readC) === "target_changed" && [tabA, tabB].every((id) => tabsAfterOwned.some((tab) => tab.targetId === id)), mark,
	"MEASURED (legacy one-shot runner path, deps.run): a tab opened in a per-script `aside repl` process closes with that process, so the handle answers target_changed at the next call. The production default (no injected runner) keeps one persistent session; the D5-* rows below measure it.");
	report.oneShotOwnedTab = { tabClosedWhenCliExited: !ownedPresentAfterOpen, readAfterOpen: readC ? refusal(readC) : null };

	agentSession = new ReplSession("agent-session");
	const persistent = makeAdapter(registry, tickets, persistentRunner);
	mark = start("Q16-open-persistent");
	const NP = nonce("P");
	const tabsBeforeP = await listTabs();
	const openedP = await run(persistent, { operation: "open_owned", url: pageUrl(ORIGIN1, NP) });
	const handleP = openedP.ok ? openedP.targetHandle : null;
	await pageLoaded(NP);
	const ownedP = registry.ownedActive(AGENT).at(-1)?.targetId ?? null;
	const tabsAfterP = await listTabs();
	const loadP = eventsOf(NP).find((event) => event.type === "load");
	const focusMoved = activeOf(tabsAfterP) !== activeOf(tabsBeforeP);
	step("Q16-open-owned-background", "Q16/C7", "fixture persistent session", "open_owned through a persistent `aside repl` session (same script template), then compare the active tab, the window and the page's own focus state", "the owned tab exists at the next call, the user's active tab is unchanged, the page is not focused", {
		open: refusal(openedP), background: ok(openedP)?.background, ownedTabPresentAtNextCall: tabsAfterP.some((tab) => tab.targetId === ownedP), activeTabChanged: focusMoved, ownedTabActiveFlag: tabsAfterP.find((tab) => tab.targetId === ownedP)?.active ?? null,
		ownedTabInFocusedWindow: tabsAfterP.find((tab) => tab.targetId === ownedP)?.focusedWindow ?? null, ownedWindowSameAsActive: windowOf(tabsAfterP, ownedP) === windowOf(tabsAfterP, activeOf(tabsAfterP)), pageHasFocusAtLoad: loadP?.focus ?? null, pageVisibilityAtLoad: loadP?.visibility ?? null, pageSizeAtLoad: loadP ? [loadP.width, loadP.height] : null,
	}, Boolean(handleP) && tabsAfterP.some((tab) => tab.targetId === ownedP) && !focusMoved, mark, focusMoved ? "MEASURED: openTab activated the new tab; C7 requires a background open." : "MEASURED: the user's active tab did not change on open_owned.");
	if (!handleP) throw new Error("open_owned_persistent_failed");
	report.focusMeasurement = { openOwnedActivatedTab: focusMoved, ownedTabActiveFlag: tabsAfterP.find((tab) => tab.targetId === ownedP)?.active ?? null, ownedTabInFocusedWindow: tabsAfterP.find((tab) => tab.targetId === ownedP)?.focusedWindow ?? null, pageHasFocusAtLoad: loadP?.focus ?? null, pageVisibilityAtLoad: loadP?.visibility ?? null, pageSizeAtLoad: loadP ? [loadP.width, loadP.height] : null };

	mark = start("Q16-owned-read");
	const readP = await run(persistent, { operation: "read", targetHandle: handleP });
	const shotP = await run(persistent, { operation: "screenshot", targetHandle: handleP });
	let shotFile: string | null = null;
	if (ok(shotP)?.view === "png_base64" && typeof ok(shotP)?.image === "string") {
		shotFile = "aside-owned-tab-screenshot.png";
		writeFileSync(join(evidenceDir, shotFile), Buffer.from(String(ok(shotP)?.image), "base64"));
	}
	step("Q16-owned-read-screenshot", "Q16/Q13", "fixture persistent session", "read and screenshot the owned tab (no iframe)", "text with nonce P only; a PNG image", { read: refusal(readP), readHasNonceP: textOf(readP).includes(NP), readHasNonceA: textOf(readP).includes(NA), view: ok(shotP)?.view, image: shotFile, excludedFrames: ok(readP)?.excludedFrames },
		textOf(readP).includes(NP) && !textOf(readP).includes(NA) && ok(shotP)?.view === "png_base64" && ok(readP)?.excludedFrames === 0, mark);

	mark = start("Q16-navigate");
	const NP2 = nonce("P2");
	const movedP = await run(persistent, { operation: "navigate_owned", targetHandle: handleP, url: pageUrl(ORIGIN2, NP2) });
	await pageLoaded(NP2);
	const readP2 = await run(persistent, { operation: "read", targetHandle: handleP });
	const movedProtected = refusal(await run(persistent, { operation: "navigate_owned", targetHandle: handleP, url: `${gatewayOrigin}/settings` }));
	step("Q16-navigate-owned", "Q16/Q14", "fixture persistent session", "navigate the owned tab to the second origin, read it, then try a protected URL", "ok with the new origin and nonce P2; protected_target without a CLI call", { navigate: refusal(movedP), readHasNonceP2: textOf(readP2).includes(NP2), protectedNavigate: movedProtected },
		movedP.ok && textOf(readP2).includes(NP2) && movedProtected === "protected_target" && cliCalls.length === mark + 2, mark);

	mark = start("Q16-close");
	const closedP = await run(persistent, { operation: "close_owned", targetHandle: handleP });
	const afterClose = refusal(await run(persistent, { operation: "read", targetHandle: handleP }));
	const tabsAfterClose = await listTabs();
	step("Q16-close-owned", "Q16", "fixture persistent session", "close_owned, then read the closed handle", "closed with a receipt; target_closed without a CLI call; the user's tabs stay open", { close: refusal(closedP), closed: ok(closedP)?.closed, afterClose, receipt: registry.receipts.at(-1)?.outcome, userTabsStillOpen: [tabA, tabB].every((id) => tabsAfterClose.some((tab) => tab.targetId === id)), ownedTabGone: !tabsAfterClose.some((tab) => tab.targetId === ownedP) },
		ok(closedP)?.closed === true && afterClose === "target_closed" && registry.receipts.at(-1)?.outcome === "closed" && [tabA, tabB].every((id) => tabsAfterClose.some((tab) => tab.targetId === id)) && !tabsAfterClose.some((tab) => tab.targetId === ownedP), mark);

	mark = start("Q14-origin");
	const NA2 = nonce("A2");
	await moveUserTab(tabA, pageUrl(ORIGIN2, NA2));
	await pageLoaded(NA2);
	const movedRead = refusal(await run(adapter, { operation: "read", targetHandle: handleA }));
	const suspendedRead = refusal(await run(adapter, { operation: "read", targetHandle: handleA }));
	const handleA2 = handleOf(designate(registry, tabA, pageUrl(ORIGIN2, NA2), 5));
	const readA2 = handleA2 ? await run(adapter, { operation: "read", targetHandle: handleA2 }) : null;
	step("Q14-origin-moved", "Q14", "production one-shot spawnAside", "the user moves tab A to another origin; read; read again; the user re-designates; read", "origin_changed (one CLI call), then target_suspended without a CLI call; after re-designation the new nonce reads", { movedRead, suspendedRead, redesignated: Boolean(handleA2), readHasNonceA2: textOf(readA2).includes(NA2), readHasOldNonce: textOf(readA2).includes(NA) },
		movedRead === "origin_changed" && suspendedRead === "target_suspended" && Boolean(handleA2) && textOf(readA2).includes(NA2) && !textOf(readA2).includes(NA), mark);

	mark = start("Q14-replaced");
	await closeUserTab(tabA);
	userTabs.delete("A");
	const tabA3 = (await openUserTab(pageUrl(ORIGIN2, NA2))).targetId;
	if (!tabA3) throw new Error("user_tab_reopen_failed");
	userTabs.set("A3", tabA3);
	const replacedRead = handleA2 ? refusal(await run(adapter, { operation: "read", targetHandle: handleA2 })) : "no_handle";
	const replacedAgain = handleA2 ? refusal(await run(adapter, { operation: "read", targetHandle: handleA2 })) : "no_handle";
	step("Q14-tab-replaced", "Q14", "production one-shot spawnAside", "the user closes tab A and opens the same URL in a new tab; read the old handle twice", "target_changed (one CLI call that finds no such targetId), then target_suspended; the new tab inherits no handle", { replacedRead, replacedAgain, newTabAttachedByAgent: agentTouched.has(tabA3) },
		replacedRead === "target_changed" && replacedAgain === "target_suspended" && !agentTouched.has(tabA3), mark);

	mark = start("Q14-account");
	const handleA3 = handleOf(designate(registry, tabA3, pageUrl(ORIGIN2, NA2), 6));
	if (!handleA3) throw new Error("designate_a3_failed");
	const okBefore = refusal(await run(adapter, { operation: "read", targetHandle: handleA3 }));
	currentAccount = "u9-other";
	const changed = refusal(await run(adapter, { operation: "read", targetHandle: handleA3 }));
	currentAccount = account;
	const afterAccount = refusal(await run(adapter, { operation: "read", targetHandle: handleA3 }));
	step("Q14-account-changed", "Q14/C7", "production one-shot spawnAside", "read; the CLI default account changes; read; the account returns; read", "ok, account_changed without a CLI call, target_suspended (a new selection is needed)", { okBefore, changed, afterAccount }, okBefore === "ok" && changed === "account_changed" && afterAccount === "target_suspended" && cliCalls.length === mark + 1, mark);

	mark = start("revoke");
	const handleA4 = handleOf(designate(registry, tabA3, pageUrl(ORIGIN2, NA2), 7));
	const ND = nonce("D");
	const openedD = await run(persistent, { operation: "open_owned", url: pageUrl(ORIGIN1, ND) });
	const handleD = openedD.ok ? openedD.targetHandle : null;
	await pageLoaded(ND);
	const ownedBeforeRevoke = registry.ownedActive(AGENT).map((target) => target.targetId);
	grants.clear();
	const revokedRead = handleD ? refusal(await run(persistent, { operation: "read", targetHandle: handleD })) : "no_handle";
	const revokedBorrowed = handleA4 ? refusal(await run(adapter, { operation: "read", targetHandle: handleA4 })) : "no_handle";
	const receiptsBefore = registry.receipts.length;
	await persistent.cleanup(AGENT, "revoked");
	const receipts = registry.receipts.slice(receiptsBefore).map((receipt) => ({ outcome: receipt.outcome, reason: receipt.reason, target: short(receipt.targetId) }));
	const tabsAfterRevoke = await listTabs();
	const afterRevoke = handleD ? refusal(await run(persistent, { operation: "read", targetHandle: handleD })) : "no_handle";
	step("Q06-revoke-cleanup", "Q06/Q16/C5", "fixture persistent session", "open an owned tab D, revoke both grants, read owned and borrowed, cleanup(revoked), read again", "permission_denied twice; cleanup closes every owned tab and keeps every borrowed tab (kept_borrowed receipts); then target_closed", { revokedRead, revokedBorrowed, receipts, ownedTabsGone: ownedBeforeRevoke.every((id) => !tabsAfterRevoke.some((tab) => tab.targetId === id)), userTabsStillOpen: [tabA3, tabB].every((id) => tabsAfterRevoke.some((tab) => tab.targetId === id)), afterRevoke },
		revokedRead === "permission_denied" && revokedBorrowed === "permission_denied" && receipts.some((receipt) => receipt.outcome === "closed" && receipt.reason === "revoked") && receipts.filter((receipt) => receipt.outcome === "kept_borrowed").length === registry.borrowed(AGENT).length
		&& ownedBeforeRevoke.every((id) => !tabsAfterRevoke.some((tab) => tab.targetId === id)) && [tabA3, tabB].every((id) => tabsAfterRevoke.some((tab) => tab.targetId === id)) && afterRevoke === "target_closed", mark);

	mark = start("restart");
	grants.add("browser.aside.read");
	grants.add("browser.aside.control");
	const NE = nonce("E");
	const openedE = await run(persistent, { operation: "open_owned", url: pageUrl(ORIGIN1, NE) });
	await pageLoaded(NE);
	const tabE = registry.ownedActive(AGENT).at(-1)?.targetId ?? null;
	const registry2 = new AsideTargetRegistry();
	const restarted = makeAdapter(registry2, new ActionTickets(), oneShotRunner);
	const oldOwned = openedE.ok ? refusal(await run(restarted, { operation: "read", targetHandle: openedE.targetHandle })) : "no_handle";
	const oldBorrowed = handleA4 ? refusal(await run(restarted, { operation: "read", targetHandle: handleA4 })) : "no_handle";
	const tabsAfterRestart = await listTabs();
	const orphan = tabE !== null && tabsAfterRestart.some((tab) => tab.targetId === tabE);
	step("Q05-restart", "Q05/Q16", "production one-shot spawnAside", "open an owned tab E, replace the adapter and registry (a gateway restart), read the old owned and borrowed handles", "unknown_target for both without a CLI call; whether the owned tab from before the restart is still open is observed", { oldOwned, oldBorrowed, ownedTabSurvivedRestart: orphan },
		oldOwned === "unknown_target" && oldBorrowed === "unknown_target" && cliCalls.length === mark + 1, mark, orphan ? "OBSERVED: an owned tab opened before the restart stays open while its persistent CLI session lives; the in-memory registry has no persisted receipt to close it after a restart. The fixture closes it itself. Reported as an observation for the adapter owner." : "OBSERVED: the owned tab did not survive the restart.");
	const closedE = tabE ? await closeAgentTab(tabE) : { closed: false };
	report.restartObservation = { ownedTabSurvivedRestart: orphan, closedByFixture: closedE.closed };

	mark = start("cli-faults");
	const registry3 = new AsideTargetRegistry();
	const handleF = handleOf(designate(registry3, tabB, urlB, 8));
	const missing = makeAdapter(registry3, new ActionTickets(), oneShotRunner, join(evidenceDir, "no-such-aside"));
	const failing = makeAdapter(registry3, new ActionTickets(), async () => ({ code: 1, stdout: "" }));
	const garbage = makeAdapter(registry3, new ActionTickets(), async () => ({ code: 0, stdout: "no result line\n" }));
	const faults = {
		missingBin: handleF ? refusal(await run(missing, { operation: "read", targetHandle: handleF })) : "no_handle",
		nonZeroExit: handleF ? refusal(await run(failing, { operation: "read", targetHandle: handleF })) : "no_handle",
		noResultLine: handleF ? refusal(await run(garbage, { operation: "read", targetHandle: handleF })) : "no_handle",
	};
	step("C7-cli-faults", "C7", "none", "a missing CLI binary, a non-zero CLI exit and an output without the result line (the last two with a fake runner)", "aside_cli_unavailable, aside_failed, aside_output_invalid; tab B still never attached by the real CLI", faults, faults.missingBin === "aside_cli_unavailable" && faults.nonZeroExit === "aside_failed" && faults.noResultLine === "aside_output_invalid" && !agentTouched.has(tabB) && cliCalls.length === mark, mark);

	// Item 15 rerun (D5/D6): the production adapter with no injected runner keeps its own persistent `aside repl --account <id>`
	// session (host/omo-bridge/agent-aside.ts). The spawner is wrapped only to count processes and watch their exit.
	const spawned: { argv: string[]; exited: boolean }[] = [];
	const registryD5 = new AsideTargetRegistry();
	const ticketsD5 = new ActionTickets();
	const production = new AsideAdapter({ registry: registryD5, tickets: ticketsD5, host: "local", gatewayOrigins: [gatewayOrigin], confirmedAccount: async () => currentAccount || null, authorize: (permission) => grants.has(permission),
		spawn: (bin, argv) => { const entry = { argv: [...argv.slice(0, 3)], exited: false }; spawned.push(entry); const proc = spawnAsideProcess(bin, argv); void proc.exited.then(() => { entry.exited = true; }); return proc; } });
	const runP = (input: unknown, ticket?: string) => production.invoke({ agentId: AGENT, incarnation: INCARNATION, ...(ticket ? { actionTicket: ticket } : {}) }, input);
	const PRODUCTION_NOTE = "production adapter session: CLI processes are counted by the wrapped spawner, not as one-shot calls";

	mark = start("D5-open-owned-production");
	const NG = nonce("G");
	const tabsBeforeG = await listTabs();
	const openedG = await runP({ operation: "open_owned", url: pageUrl(ORIGIN1, NG) });
	const handleG = openedG.ok ? openedG.targetHandle : null;
	await pageLoaded(NG);
	const ownedG = registryD5.ownedActive(AGENT).at(-1)?.targetId ?? null;
	const tabsAfterG = await listTabs();
	const loadG = eventsOf(NG).find((event) => event.type === "load");
	step("D5-open-owned-production-adapter", "Q16/C7/D5", "none", "open_owned through the production adapter with no injected runner (its own persistent aside repl session), then list tabs from the user session", "the owned tab exists at the next call, one CLI process spawned as repl --account <id>, the user's active tab unchanged", {
		open: refusal(openedG), background: ok(openedG)?.background, ownedTabPresentAtNextCall: ownedG !== null && tabsAfterG.some((tab) => tab.targetId === ownedG), spawned: spawned.map((entry) => entry.argv.join(" ").replace(account, "<account>")), activeTabChanged: activeOf(tabsAfterG) !== activeOf(tabsBeforeG),
		pageHasFocusAtLoad: loadG?.focus ?? null, pageVisibilityAtLoad: loadG?.visibility ?? null, userTabsStillOpen: [tabA3, tabB].every((id) => tabsAfterG.some((tab) => tab.targetId === id)),
	}, Boolean(handleG) && ownedG !== null && tabsAfterG.some((tab) => tab.targetId === ownedG) && spawned.length === 1 && spawned[0]?.argv[0] === "repl" && spawned[0]?.argv[2] === account && activeOf(tabsAfterG) === activeOf(tabsBeforeG), mark, PRODUCTION_NOTE);
	if (!handleG) throw new Error("production_open_owned_failed");

	mark = start("D5-read-screenshot-production");
	const readG = await runP({ operation: "read", targetHandle: handleG });
	const shotG = await runP({ operation: "screenshot", targetHandle: handleG });
	let shotGFile: string | null = null;
	if (ok(shotG)?.view === "png_base64" && typeof ok(shotG)?.image === "string") {
		shotGFile = "aside-production-owned-tab-screenshot.png";
		writeFileSync(join(evidenceDir, shotGFile), Buffer.from(String(ok(shotG)?.image), "base64"));
	}
	step("D5-read-screenshot-production-adapter", "Q16/Q13/D5", "none", "read and screenshot the owned tab through the same production session", "text with nonce G only; a PNG image; still one CLI process", { read: refusal(readG), readHasNonceG: textOf(readG).includes(NG), readHasNonceA2: textOf(readG).includes(NA2), view: ok(shotG)?.view, image: shotGFile, excludedFrames: ok(readG)?.excludedFrames, spawned: spawned.length },
		textOf(readG).includes(NG) && !textOf(readG).includes(NA2) && ok(shotG)?.view === "png_base64" && ok(readG)?.excludedFrames === 0 && spawned.length === 1, mark, PRODUCTION_NOTE);

	mark = start("D6-ticketed-act-production");
	const revG = String(ok(readG)?.snapshotRevision ?? "");
	const itemsG = (ok(readG)?.elements ?? []) as { ref: string; tag: string; name: string }[];
	const likeG = itemsG.find((item) => item.tag === "button" && item.name === "좋아요")?.ref ?? "e0";
	const clickG = await runP({ operation: "click", targetHandle: handleG, snapshotRevision: revG, ref: likeG }, ticketsD5.issue(actionDigest(handleG, "click", likeG, revG, null)));
	const clickGStale = refusal(await runP({ operation: "click", targetHandle: handleG, snapshotRevision: revG, ref: likeG }, ticketsD5.issue(actionDigest(handleG, "click", likeG, revG, null))));
	const readG2 = ok(await runP({ operation: "read", targetHandle: handleG }));
	const revG2 = String(readG2?.snapshotRevision ?? "");
	const draftG = ((readG2?.elements ?? []) as { ref: string; tag: string }[]).find((item) => item.tag === "textarea")?.ref ?? "e1";
	const fillG = await runP({ operation: "fill", targetHandle: handleG, snapshotRevision: revG2, ref: draftG, text: "시험 입력" }, ticketsD5.issue(actionDigest(handleG, "fill", draftG, revG2, "시험 입력")));
	const likeClicksG = eventsOf(NG).filter((event) => event.type === "click" && event.target === "like").length;
	const inputsG = eventsOf(NG).filter((event) => event.type === "input" && event.target === "draft");
	step("D6-ticketed-click-fill-production-adapter", "Q15/C8/D6", "none", "ticketed click on 좋아요, the same click again with a fresh ticket but the consumed snapshot, fresh read, ticketed fill of the composer; all through the production session", "click acted once (one like click on page G), the second click is stale_ref, fill acted and the page saw the input; no submit, zero posts, still one CLI process", {
		click: refusal(clickG), acted: ok(clickG)?.acted, secondClick: clickGStale, fill: refusal(fillG), fillActed: ok(fillG)?.acted, likeClicksOnG: likeClicksG, inputEventsOnDraft: inputsG.length, lastLength: inputsG.at(-1)?.length ?? null, submits: eventsOf(NG).filter((event) => event.type === "submit").length, postsOnG: posts.get(NG) ?? 0, spawned: spawned.length,
	}, ok(clickG)?.acted === "click" && clickGStale === "stale_ref" && likeClicksG === 1 && ok(fillG)?.acted === "fill" && inputsG.at(-1)?.length === "시험 입력".length && (posts.get(NG) ?? 0) === 0 && eventsOf(NG).every((event) => event.type !== "submit") && spawned.length === 1, mark, PRODUCTION_NOTE);

	mark = start("D5-navigate-close-production");
	const NG2 = nonce("G2");
	const movedG = await runP({ operation: "navigate_owned", targetHandle: handleG, url: pageUrl(ORIGIN2, NG2) });
	await pageLoaded(NG2);
	const readG3 = await runP({ operation: "read", targetHandle: handleG });
	const closedG = await runP({ operation: "close_owned", targetHandle: handleG });
	const afterCloseG = refusal(await runP({ operation: "read", targetHandle: handleG }));
	const tabsAfterCloseG = await listTabs();
	step("D5-navigate-close-production-adapter", "Q16/Q14/D5", "none", "navigate the owned tab to the second origin, read it, close_owned, read the closed handle; list tabs from the user session", "ok with nonce G2; closed with a receipt; target_closed; the owned tab is gone and the user's tabs stay open; still one CLI process", {
		navigate: refusal(movedG), readHasNonceG2: textOf(readG3).includes(NG2), close: refusal(closedG), closed: ok(closedG)?.closed, afterClose: afterCloseG, receipt: registryD5.receipts.at(-1)?.outcome, ownedTabGone: !tabsAfterCloseG.some((tab) => tab.targetId === ownedG), userTabsStillOpen: [tabA3, tabB].every((id) => tabsAfterCloseG.some((tab) => tab.targetId === id)), spawned: spawned.length,
	}, movedG.ok && textOf(readG3).includes(NG2) && ok(closedG)?.closed === true && afterCloseG === "target_closed" && registryD5.receipts.at(-1)?.outcome === "closed" && !tabsAfterCloseG.some((tab) => tab.targetId === ownedG) && [tabA3, tabB].every((id) => tabsAfterCloseG.some((tab) => tab.targetId === id)) && spawned.length === 1, mark, PRODUCTION_NOTE);

	mark = start("D5-shutdown-production");
	const NH = nonce("H");
	const openedH = await runP({ operation: "open_owned", url: pageUrl(ORIGIN1, NH) });
	await pageLoaded(NH);
	const ownedH = registryD5.ownedActive(AGENT).at(-1)?.targetId ?? null;
	const tabsWithH = await listTabs();
	await production.shutdown("adapter_shutdown");
	const tabsAfterShutdown = await listTabs();
	const afterShutdown = openedH.ok ? refusal(await runP({ operation: "read", targetHandle: openedH.targetHandle })) : "no_handle";
	step("D5-shutdown-production-adapter", "Q16/C5/D5", "none", "open another owned tab H, shut the adapter down (what the session end does), read the old handle; list tabs from the user session", "H was open before; the shutdown closes H and the CLI process exits; the user's tabs stay open; the old handle answers target_closed without a new process", {
		open: refusal(openedH), hOpenBeforeShutdown: ownedH !== null && tabsWithH.some((tab) => tab.targetId === ownedH), hGoneAfterShutdown: !tabsAfterShutdown.some((tab) => tab.targetId === ownedH), processExited: spawned.every((entry) => entry.exited), afterShutdown, userTabsStillOpen: [tabA3, tabB].every((id) => tabsAfterShutdown.some((tab) => tab.targetId === id)), spawned: spawned.length,
	}, openedH.ok && ownedH !== null && tabsWithH.some((tab) => tab.targetId === ownedH) && !tabsAfterShutdown.some((tab) => tab.targetId === ownedH) && spawned.every((entry) => entry.exited) && afterShutdown === "target_closed" && [tabA3, tabB].every((id) => tabsAfterShutdown.some((tab) => tab.targetId === id)) && spawned.length === 1, mark, PRODUCTION_NOTE);

	report.unselectedTab = { gets: gets.get(`/tab/${NB}`) ?? 0, attachedByAgent: agentTouched.has(tabB), pageEvents: countBy(eventsOf(NB)), note: "one GET is the user's open; agent steps attached this tab 0 times" };
	const pages: [string, string][] = [["A", NA], ["A2", NA2], ["B", NB], ["C(one-shot)", NC], ["P", NP], ["P2", NP2], ["D", ND], ["E", NE], ["G(production)", NG], ["G2(production)", NG2], ["H(production)", NH]];
	report.pages = Object.fromEntries(pages.map(([tag, n]) => [tag, { gets: gets.get(`/tab/${n}`) ?? 0, posts: posts.get(n) ?? 0, events: countBy(eventsOf(n)), sizes: [...new Set(eventsOf(n).map((event) => `${event.width}x${event.height}`))] }]));
	exitCode = rows.every((row) => row.pass) ? 0 : 1;
} catch (error) {
	report.error = redact(error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error));
	console.log(`ASIDE_QA_ERROR ${redact(String(error instanceof Error ? error.message : error))}`);
} finally {
	const cleanup: Json[] = [];
	try {
		for (const [tag, targetId] of userTabs) {
			try { cleanup.push({ tab: tag, target: short(targetId), ...(await closeUserTab(targetId)) }); }
			catch (error) { cleanup.push({ tab: tag, target: short(targetId), closed: false, error: redact(String(error)) }); }
		}
		let sessionEndTab: string | null = null;
		if (agentSession) {
			sessionEndTab = (await openAgentTab(pageUrl(ORIGIN1, nonce("F"))).catch(() => ({ targetId: null }))).targetId;
			cleanup.push({ agentSession: await agentSession.close() });
		}
		const after = await cli(["repl", "--account", account, `console.log("USER_RESULT " + JSON.stringify((await listBrowserTabs()).map((t) => ({ targetId: t.targetId, active: Boolean(t.active), url: String(t.url) }))));`]).then((result) => {
			const line = result.stdout.split("\n").find((entry) => entry.startsWith("USER_RESULT "));
			return line ? (JSON.parse(line.slice("USER_RESULT ".length)) as TabView[]) : null;
		}).catch(() => null);
		if (sessionEndTab) {
			const stillOpen = after?.some((tab) => tab.targetId === sessionEndTab) ?? null;
			cleanup.push({ persistentSessionEndClosedItsTab: stillOpen === null ? null : !stillOpen, target: short(sessionEndTab) });
			if (stillOpen) cleanup.push({ tab: "F(session-end probe)", target: short(sessionEndTab), ...(await closeUserTab(sessionEndTab).catch((error) => ({ closed: false, error: redact(String(error)) }))) });
		}
		for (const tab of after ?? []) {
			if (!(tab.url.startsWith(ORIGIN1 + "/") || tab.url.startsWith(ORIGIN2 + "/")) || tab.targetId === sessionEndTab) continue;
			cleanup.push({ tab: "leftover sweep", target: short(tab.targetId), ...(await closeUserTab(tab.targetId).catch((error) => ({ closed: false, how: "error", error: redact(String(error)) }))) });
		}
		const final = await listTabs().catch(() => after);
		cleanup.push({ userTabsAfter: final?.length ?? null, userTabsBefore: baseline.length, countRestored: final?.length === baseline.length, activeTabRestored: final ? activeOf(final) === activeOf(baseline) : null, fixtureTabsLeft: final ? final.filter((tab) => tab.url.startsWith(ORIGIN1) || tab.url.startsWith(ORIGIN2)).length : null });
		if (userSession) cleanup.push({ userSession: await userSession.close() });
	} finally {
		origin1.stop(true);
		origin2.stop(true);
		cleanup.push({ servers: "stopped" });
		report.steps = rows;
		report.cliCalls = cliCalls.map((call) => ({ ...call, targetId: short(call.targetId) }));
		report.cliCallCount = cliCalls.length;
		report.cleanup = cleanup;
		report.pass = exitCode === 0 && cleanup.some((row) => row.countRestored === true && row.fixtureTabsLeft === 0);
		report.at = new Date().toISOString();
		writeFileSync(join(evidenceDir, "aside-runtime.json"), redact(JSON.stringify(report, null, 2)) + "\n");
		console.log(`ASIDE_QA_RESULT pass=${report.pass} steps=${rows.length} failed=${rows.filter((row) => !row.pass).map((row) => row.id).join(",") || "none"} cleanup=${redact(JSON.stringify(cleanup))}`);
	}
}
process.exit(report.pass === true ? 0 : 1);
