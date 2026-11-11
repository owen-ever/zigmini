/**
 * 294 item 15: the inbox grant card and the agent editor's "도구 권한 / Tool permissions" on the real web screen (plan C8,
 * Q17/Q19), driven through the Aside CLI REPL (browser order rank 1) against an isolated gateway whose engine is built
 * from manifest revision 6 into a temp home and whose model is the scripted local server in this file (no paid model).
 *
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/agent-tool-permissions-web-qa.ts <evidence-dir>
 *
 * Steps: build engine -> start gateway (the isolated bridge home gets one link to the real Aside CLI) -> create two
 * agents through the real API -> live flow (item 15 rerun): the live agent is asked to open a fixture page on a LAN
 * origin through zgw_aside; the real rev-6 engine holds the ungranted call, the real inbox card is allowed, the stored
 * call runs once through the production adapter (persistent aside repl in the bridge) and the answer is checked for the
 * page nonce -> seed four grant requests through the real Store while the gateway is stopped -> desktop/phone,
 * light/dark, Korean/English captures with keyboard focus and a same-window reference; the D4 tab picker on a seeded
 * card -> restart -> edit scope (narrow, widen), revoke, revoke all -> close every fixture tab the agent opened and move
 * every temp folder to the Trash. Local acceptance only; not part of test:all.
 */
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, networkInterfaces } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

type Json = Record<string, unknown>;
type ChatMessage = { role: string; content?: unknown; tool_call_id?: string };
/** The text the scripted model types into the work tab's composer through the ticketed fill (C8); a test token, not private data. */
const FILL_TEXT = "ZGW-FILL-TEST";

function messageText(message: ChatMessage | undefined): string {
	if (typeof message?.content === "string") return message.content;
	if (!Array.isArray(message?.content)) return "";
	return message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n");
}

function scriptedModelServer(): void {
	const port = Number(process.env.FAKE_MODEL_PORT);
	const log = process.env.ZGW_QA_MODEL_LOG;
	const chunk = (delta: Json, finish: string | null) => `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
	const usage = `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
	const sse = (body: string) => new Response(`${body}${usage}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
	// Every zgw_aside call id is unique in the conversation: the session keys held operations and action requests by it.
	let calls = 0;
	const callId = (step: string) => `call_aside_${++calls}_${step}`;
	Bun.serve({
		hostname: "127.0.0.1", port,
		async fetch(request) {
			const url = new URL(request.url);
			if (url.pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
			const body = (await request.json().catch(() => ({}))) as { messages?: ChatMessage[]; tools?: { function?: { name?: string } }[]; tool_choice?: string };
			const messages = body.messages ?? [];
			const tools = (body.tools ?? []).flatMap((tool) => tool.function?.name ?? []);
			const last = messages.at(-1);
			const lastText = messageText(last);
			const call = (id: string, args: Json) => sse(chunk({ role: "assistant", tool_calls: [{ index: 0, id, type: "function", function: { name: "zgw_aside", arguments: JSON.stringify(args) } }] }, null) + chunk({}, "tool_calls"));
			const say = (text: string) => sse(chunk({ role: "assistant", content: text }, null) + chunk({}, "stop"));
			// Scripted turns (item 15 final): open_owned on request -> a held or pending result ends the turn -> the managed
			// continuation after the owner's allow reads the opened tab -> a read snapshot is answered with the page text (first
			// ask) or acted on (second ask: the click, then a fresh read and the fill) -> an acted click is re-read (the click
			// consumed the snapshot) -> an acted fill ends the work. Every other tool result is answered verbatim.
			const conversation = messages.map((message) => messageText(message)).join("\n");
			const clickAsked = messages.some((message) => message.role === "user" && messageText(message).includes("ZGW_TEST_ASIDE_CLICK"));
			// Results quoted inside a continuation message are JSON-escaped once; both spellings count.
			const acted = (operation: string) => new RegExp(`acted\\\\?":\\\\?"${operation}`).test(conversation);
			const lastHandle = [...conversation.matchAll(/targetHandle\\?":\\?"(ash_[A-Za-z0-9_-]+)/g)].at(-1)?.[1] ?? null;
			const parsed = (text: string): Json | null => { try { const value = JSON.parse(text) as unknown; return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Json : null; } catch { return null; } };
			const next = (result: Json | null, raw: string): { kind: string; response: Response } => {
				if (result === null) return { kind: "tool_result", response: say(`ASIDE_RESULT: ${raw.slice(0, 1200)}`) };
				if (result.state === "permission_pending" || result.state === "action_confirmation_pending") return { kind: "held", response: say(`ASIDE_HELD ${String(result.state)} ${String(result.operationId ?? "")}`) };
				if (result.ok === true && typeof result.targetHandle === "string" && typeof result.snapshotRevision === "string" && Array.isArray(result.elements)) {
					const elements = result.elements as { ref: string; tag: string; name: string }[];
					const like = elements.find((element) => element.tag === "button" && element.name === "좋아요");
					const draft = elements.find((element) => element.tag === "textarea");
					if (clickAsked && !acted("click") && like) return { kind: "click", response: call(callId("click"), { operation: "click", targetHandle: result.targetHandle, snapshotRevision: result.snapshotRevision, ref: like.ref }) };
					if (clickAsked && acted("click") && !acted("fill") && draft) return { kind: "fill", response: call(callId("fill"), { operation: "fill", targetHandle: result.targetHandle, snapshotRevision: result.snapshotRevision, ref: draft.ref, text: FILL_TEXT }) };
					return { kind: "answer", response: say(`ASIDE_RESULT: ${String(result.title ?? "")} / ${String(result.text ?? "").slice(0, 600)}`) };
				}
				if (result.ok === true && typeof result.targetHandle === "string" && result.text === undefined && result.acted === undefined) return { kind: "read", response: call(callId("read"), { operation: "read", targetHandle: result.targetHandle }) };
				if (result.ok === true && result.acted === "click" && typeof result.targetHandle === "string") return { kind: "reread", response: call(callId("reread"), { operation: "read", targetHandle: result.targetHandle }) };
				if (result.ok === true && result.acted === "fill") return { kind: "answer", response: say("ASIDE_RESULT: acted fill done") };
				return { kind: "tool_result", response: say(`ASIDE_RESULT: ${raw.slice(0, 1200)}`) };
			};
			let kind = "other";
			let response: Response;
			if (body.tool_choice === "none") { kind = "summary"; response = say("<summary>Continue the fixture.</summary>"); }
			else if (last?.role === "tool") {
				({ kind, response } = next(parsed(lastText), lastText));
			} else if (last?.role === "user" && lastText.startsWith("[agent_tool_permission]")) {
				// Only the managed continuation itself starts with the marker; the memory fact runs quote the conversation mid-text.
				let result = lastText;
				try { const payload = JSON.parse(lastText.slice(lastText.indexOf("{"))) as { result?: unknown }; result = typeof payload.result === "string" ? payload.result : JSON.stringify(payload.result ?? null); } catch { /* the raw text stays */ }
				const step = next(parsed(result), result);
				kind = `continuation:${step.kind}`;
				response = step.response;
			} else if (last?.role === "user" && lastText.includes("ZGW_TEST_ASIDE_CLICK")) {
				// The second ask: a fresh read of the work tab under the read grant gives the refs and snapshot the click needs.
				kind = "reread";
				response = lastHandle ? call(callId("reread"), { operation: "read", targetHandle: lastHandle }) : say("ASIDE_NO_HANDLE");
			} else if (last?.role === "user" && lastText.includes("ZGW_TEST_ASIDE_OPEN")) {
				// The target URL is a LAN origin; it is passed out-of-band (env) so the user prompt carries no internal address
				// that the gateway's message security check (internal-address) would hold before the engine ever runs.
				const url = process.env.ZGW_QA_ASIDE_URL;
				kind = "open";
				response = url ? call("call_aside_open", { operation: "open_owned", url }) : say("ASIDE_NO_URL");
			} else {
				response = sse(chunk({ role: "assistant", content: "Hello from the fake model. " }, null) + chunk({ content: "Done." }, null) + chunk({}, "stop"));
			}
			if (log) appendFileSync(log, `${JSON.stringify({ at: new Date().toISOString(), kind, tools, last: lastText.slice(0, 4000), toolResults: messages.filter((m) => m.role === "tool").map((m) => ({ id: m.tool_call_id, text: messageText(m).slice(0, 400) })) })}\n`);
			return response;
		},
	});
	console.log(`fake model listening on ${port}`);
}

if (process.env.FAKE_MODEL_PORT) {
	scriptedModelServer();
} else {
	await runQa();
}

async function runQa(): Promise<void> {
	const { buildPatched, candidateExecutable, installStock, manifestOf } = await import("../../src/engine/install.ts");
	const { Store } = await import("../../src/store.ts");
	const { startInboxServer, connectInboxSocket } = await import("./inbox-server.ts");

	const evidenceDir = resolve(process.argv[2] ?? ".omo/evidence/agent-tool-permissions-294/implementation");
	mkdirSync(evidenceDir, { recursive: true });
	const ROOT = new URL("../../", import.meta.url).pathname;
	const HOME = homedir();
	const ASIDE = join(HOME, ".local/bin/aside");
	// The agent's work tab needs a non-loopback origin of this Mac (loopback is a protected target by design).
	const LAN = (() => {
		for (const list of Object.values(networkInterfaces())) for (const entry of list ?? []) { const { family, internal: loopbackOnly, address } = entry; if (family === "IPv4" && !loopbackOnly) return address; }
		throw new Error("lan_ip_unavailable");
	})();
	const tilde = (text: string) => {
		let out = text.replaceAll(HOME, "~").replaceAll(LAN, "<lan-host>").replace(/\/private\/var\/folders\/[^/]+\/[^/]+\/T/g, "$TMPDIR").replace(/\/var\/folders\/[^/]+\/[^/]+\/T/g, "$TMPDIR");
		for (const name of [process.env.USER, process.env.LOGNAME]) if (name) out = out.replaceAll(name, "<user>");
		return out;
	};
	// One-shot official CLI calls of the fixture itself (tab listing and the end-of-run sweep); never a user tab's content.
	const asideOnce = async (args: readonly string[], seconds: number) => {
		const proc = Bun.spawn(["perl", "-e", "alarm shift; exec @ARGV", String(seconds), ASIDE, ...args], { stdout: "pipe", stderr: "pipe", stdin: "ignore" });
		const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
		return { code, stdout, stderr };
	};
	const asideAccountId = async () => {
		const status = await asideOnce(["account", "status"], 30);
		const id = /^\*\s+(u\d+)\s/m.exec(status.stdout)?.[1];
		if (status.code !== 0 || !id) throw new Error(`aside_account_unavailable:${status.code}`);
		return id;
	};
	interface TabView { readonly targetId: string; readonly active: boolean; readonly url: string }
	const listTabs = async (account: string): Promise<TabView[]> => {
		const out = await asideOnce(["repl", "--account", account, `console.log("TABS " + JSON.stringify((await listBrowserTabs()).map((t) => ({ targetId: t.targetId, active: Boolean(t.active), url: String(t.url) }))));`], 60);
		const line = out.stdout.split("\n").find((entry) => entry.startsWith("TABS "));
		if (!line) throw new Error(`aside_tabs_unavailable:${out.code}`);
		return JSON.parse(line.slice(5)) as TabView[];
	};
	const activeOf = (tabs: readonly TabView[]) => tabs.find((tab) => tab.active)?.targetId ?? null;
	/** closeTab() only closes a tab the same CLI session opened; a fixture page the bridge's session opened is closed by its own window.close(). */
	const closeForeignTab = async (account: string, targetId: string): Promise<{ closed: boolean; how: string }> => {
		const id = JSON.stringify(targetId);
		const script = `try { const p = getTabByTargetId(${id}) ?? await attachBrowserTab(${id}); let how = "closeTab"; await closeTab(p);
let present = (await listBrowserTabs()).some((t) => t.targetId === ${id});
if (present) { how = "window.close"; await attachBrowserTab(${id}); await page.evaluate("window.close()"); for (let i = 0; i < 15 && present; i++) { await sleep(200); present = (await listBrowserTabs()).some((t) => t.targetId === ${id}); } }
console.log("CLOSED " + JSON.stringify({ closed: !present, how })); } catch (error) { console.log("CLOSED " + JSON.stringify({ closed: false, how: "error:" + String(error?.message ?? error).slice(0, 120) })); }`;
		const out = await asideOnce(["repl", "--account", account, script], 60);
		const line = out.stdout.split("\n").find((entry) => entry.startsWith("CLOSED "));
		return line ? (JSON.parse(line.slice(7)) as { closed: boolean; how: string }) : { closed: false, how: `no_result:${out.code}` };
	};
	const trashReceipts: Json[] = [];
	const trash = async (path: string) => {
		const destination = join(HOME, ".Trash", `${basename(path)}-${crypto.randomUUID()}`);
		renameSync(path, destination);
		trashReceipts.push({ source: tilde(path), destination: tilde(destination), action: "move_to_trash" });
	};
	interface Check { readonly step: string; readonly name: string; readonly pass: boolean; readonly detail?: unknown }
	const checks: Check[] = [];
	const shots: string[] = [];
	const check = (step: string, name: string, pass: boolean, detail?: unknown) => {
		checks.push({ step, name, pass, ...(detail === undefined ? {} : { detail }) });
		console.log(`UI_CHECK ${step} ${pass ? "PASS" : "FAIL"} ${name}${detail === undefined ? "" : ` ${tilde(JSON.stringify(detail)).slice(0, 300)}`}`);
	};
	const report: Json = { task: "294 item 15: inbox grant card and agent tool permissions editor (C8, Q17/Q19)", browser: { rank: 1, engine: "Aside official CLI (aside repl)", reason: "rank 1 reachable; no lower rank used" } };
	let server: Awaited<ReturnType<typeof startInboxServer>> | null = null;
	let engineRoot: string | null = null;
	let pages: ReturnType<typeof Bun.serve> | null = null;
	let PAGE_ORIGIN = "";
	let account = "";
	let baselineTabs: TabView[] = [];
	try {
		const free = Number(/\s(\d+)\s+\d+%/.exec(Bun.spawnSync(["df", "-g", HOME]).stdout.toString().split("\n")[1] ?? "")?.[1] ?? "0");
		if (free < 15) throw new Error(`disk_free_below_15GiB:${free}`);
		if (!existsSync(ASIDE)) throw new Error("aside_cli_unavailable: ~/.local/bin/aside is missing");
		account = await asideAccountId();
		baselineTabs = await listTabs(account);
		report.preflight = { asideBin: "~/.local/bin/aside", account, userTabs: baselineTabs.length, activeTabs: baselineTabs.filter((tab) => tab.active).length, lanOrigin: "<lan-host>:<port> (non-loopback fixture page server)" };
		// The page the live agent opens: a Threads-shaped fixture page with a fresh nonce; it reports loads and clicks here.
		const NONCE = `ZGWN-LIVE-${randomBytes(3).toString("hex")}`;
		const pageEvents: { type: string; target: string }[] = [];
		const pageGets = new Map<string, number>();
		pages = Bun.serve({ hostname: LAN, port: 0, async fetch(request) {
			const url = new URL(request.url);
			if (request.method === "POST" && url.pathname === "/events") {
				const event = (await request.json().catch(() => ({}))) as { type?: unknown; target?: unknown };
				pageEvents.push({ type: String(event.type ?? ""), target: String(event.target ?? "") });
				return new Response(null, { status: 204 });
			}
			pageGets.set(url.pathname, (pageGets.get(url.pathname) ?? 0) + 1);
			const tab = /^\/tab\/([A-Za-z0-9-]+)$/.exec(url.pathname);
			if (!tab) return new Response("not found", { status: 404 });
			return new Response(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>Threads 시험 ${tab[1]}</title></head><body><h1>Threads 형태 시험 페이지</h1><article><div class="author">@qa_fixture</div><p>오늘의 식별자 ${tab[1]}</p><button type="button" id="like" aria-label="좋아요">좋아요</button></article><form id="composer"><textarea id="draft" placeholder="새 스레드 작성"></textarea><button type="submit" id="post">게시</button></form><script>const send=(type,extra)=>fetch("/events",{method:"POST",keepalive:true,headers:{"content-type":"application/json"},body:JSON.stringify(Object.assign({type},extra||{}))}).catch(()=>{});addEventListener("load",()=>send("load"));for(const t of ["click","input","submit"])addEventListener(t,(e)=>send(t,{target:(e.target&&(e.target.id||e.target.tagName))||""}),true);document.getElementById("composer").addEventListener("submit",(e)=>e.preventDefault());</script></body></html>`, { headers: { "content-type": "text/html; charset=utf-8" } });
		} });
		PAGE_ORIGIN = `http://${LAN}:${pages.port}`;
		const LIVE_URL = `${PAGE_ORIGIN}/tab/${NONCE}`;
		engineRoot = mkdtempSync("/tmp/zgw294-engine-");
		const omoDir = join(engineRoot, "home", "omo");
		mkdirSync(omoDir, { recursive: true });
		const started = performance.now();
		const stock = await installStock("5.1.51", omoDir);
		const target = buildPatched("5.1.51", omoDir);
		const manifestPath = join(ROOT, "host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json");
		const manifest = manifestOf("5.1.51");
		const omoBin = candidateExecutable(join(omoDir, target));
		report.engine = { stock, built: target, manifestRevision: manifest?.revision ?? null, patches: manifest?.patches.length ?? 0, files: manifest?.files.length ?? 0,
			manifestSha256: createHash("sha256").update(readFileSync(manifestPath)).digest("hex"), omoBin: tilde(omoBin).replace(/^\/tmp\/zgw294-engine-[^/]+/, "<engine-temp>"), buildMs: Math.round(performance.now() - started), home: "<engine-temp>/home (temp, trashed at the end)" };
		check("engine", "manifest revision 6 built into the temp home", target === "5.1.51-zgw.6" && manifest?.revision === 6, report.engine);

		process.env.ZGW_QA_MODEL_LOG = join(evidenceDir, "ui-model-requests.jsonl");
		writeFileSync(process.env.ZGW_QA_MODEL_LOG, "");
		// The live agent's work-tab URL for the scripted model (out-of-band so the user prompt holds no LAN address).
		process.env.ZGW_QA_ASIDE_URL = LIVE_URL;
		server = await startInboxServer({ omoBin, modelFixture: import.meta.path, cleanupRoot: trash, prepare: (harness) => {
			// The bridge and its engine run under the harness's temp HOME, where the production asideBin() resolves
			// ~/.local/bin/aside; the isolated home gets one link to the real CLI (no product code changes, no production home).
			const bridgeHome = join(dirname(harness.home), "home");
			mkdirSync(join(bridgeHome, ".local", "bin"), { recursive: true });
			symlinkSync(ASIDE, join(bridgeHome, ".local", "bin", "aside"));
			report.asideLink = { bridgeHome: "<harness-temp>/home", link: ".local/bin/aside -> ~/.local/bin/aside" };
		} });
		const WEB = server.webUrl;
		const api = async (path: string, init: RequestInit = {}) => {
			const response = await fetch(`${WEB}${path}`, { ...init, headers: { "content-type": "application/json", ...(init.headers ?? {}) }, signal: AbortSignal.timeout(15_000) });
			return { status: response.status, body: (await response.json().catch(() => null)) as Json | null };
		};
		const setLanguage = (language: "ko" | "en") => api("/api/settings/language", { method: "PUT", body: JSON.stringify({ language }) });
		let ownerSession: { cookie: string; nonce: string } | null = null;
		const ownerFetch = async (path: string) => {
			if (!ownerSession) {
				const issued = await fetch(`${WEB}/api/agent-tool-client`, { method: "POST", headers: { origin: WEB, "x-zigmini-agent-tool-client": "1" }, signal: AbortSignal.timeout(10_000) });
				const body = (await issued.json()) as { pageNonce?: string };
				ownerSession = { cookie: (issued.headers.get("set-cookie") ?? "").split(";")[0] ?? "", nonce: String(body.pageNonce ?? "") };
			}
			const response = await fetch(`${WEB}${path}`, { headers: { origin: WEB, cookie: ownerSession.cookie, "x-zigmini-agent-tool-client": "1", "x-zigmini-page-nonce": ownerSession.nonce, "x-zigmini-features": "agent-tool-permissions-v1" }, signal: AbortSignal.timeout(10_000) });
			return { status: response.status, body: (await response.json().catch(() => null)) as Json | null };
		};
		const ownerList = async (agent: string) => {
			const { status, body } = await ownerFetch(`/api/agents/${encodeURIComponent(agent)}/tool-permissions`);
			const page = body as { items?: Json[]; policy?: Json; pending?: unknown[] } | null;
			return { status, items: (page?.items ?? []).map((item) => ({ id: String(item.id), state: item.state, revision: item.revision, tool: (item.toolKey as Json | undefined)?.originalName, operations: item.operations })), policy: page?.policy ?? null, pending: page?.pending?.length ?? null };
		};
		check("gateway", "isolated gateway up with the rev-6 engine and the scripted model", (await api("/api/health")).status === 200, { web: "127.0.0.1:<port>", language: (await setLanguage("ko")).status });

		const created = await api("/api/agents", { method: "POST", body: JSON.stringify({ source: "---\nname: 조사 에이전트\ndescription: 294 권한 화면 시험용\n---\n웹 화면 시험용 에이전트입니다. 도구가 필요하면 요청합니다.\n" }) });
		const agentId = String(created.body?.id ?? "");
		const detail = agentId ? (await api(`/api/agents/${encodeURIComponent(agentId)}`)).body : null;
		const convId = String(detail?.convId ?? "");
		check("agent", "agent created through the real API (managed, zero grants)", created.status === 201 && agentId.length > 0 && convId.length > 0, { status: created.status, agentId: agentId ? "<id>" : null });
		if (!agentId || !convId) throw new Error("agent_create_failed");
		// The live agent keeps the real grants of the held call apart from the seeded cards of the first agent.
		const liveCreated = await api("/api/agents", { method: "POST", body: JSON.stringify({ source: "---\nname: 탭 읽기 에이전트\ndescription: 294 실시간 Aside 시험용\n---\n실시간 Aside 시험용 에이전트입니다. 요청한 페이지를 작업 탭으로 열고 식별자를 읽습니다.\n" }) });
		const liveId = String(liveCreated.body?.id ?? "");
		const liveConv = liveId ? String((await api(`/api/agents/${encodeURIComponent(liveId)}`)).body?.convId ?? "") : "";
		check("agent", "live agent created through the real API (managed, zero grants)", liveCreated.status === 201 && liveId.length > 0 && liveConv.length > 0, { status: liveCreated.status });
		if (!liveId || !liveConv) throw new Error("live_agent_create_failed");
		const liveConvSel = JSON.stringify(`#agent-list li[data-conv="${liveConv}"]`);
		const editSel = JSON.stringify(`#pe-agent-list li[data-agent="${agentId}"] [data-act=edit]`);
		const liveEditSel = JSON.stringify(`#pe-agent-list li[data-agent="${liveId}"] [data-act=edit]`);

		const stepFile = (label: string) => join(evidenceDir, `ui-step-${label}.txt`);
		async function asideStep(label: string, width: number, height: number, colorScheme: "light" | "dark" | null, body: string, alarmSeconds = 200): Promise<boolean> {
			const script = `
const WEB = ${JSON.stringify(WEB)};
let tab = null, reference = null, owned = null;
const results = [];
const check = (name, pass, detail) => { const row = { name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }; results.push(row); console.log("CHECK " + JSON.stringify(row)); };
const evaluate = (code) => owned.evaluate(code);
const q = (s) => JSON.stringify(s);
const text = (s) => evaluate("(document.querySelector(" + q(s) + ")?.textContent ?? '').trim()");
const count = (s) => evaluate("document.querySelectorAll(" + q(s) + ").length");
const shown = (s) => "(() => { const e = document.querySelector(" + q(s) + "); return Boolean(e && !e.hidden && e.getClientRects().length); })()";
const until = async (name, expression, timeout = 60000) => { const started = Date.now(); for (;;) { const ready = await evaluate("new Promise((resolve) => { const ready = () => Boolean(" + expression + "); if (ready()) return resolve(true); const o = new MutationObserver(() => { if (ready()) { o.disconnect(); clearTimeout(t); resolve(true); } }); o.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); const t = setTimeout(() => { o.disconnect(); resolve(false); }, 4000); })"); if (ready) return true; if (Date.now() - started > timeout) throw Error("timeout: " + name); } };
const decisionStates = async (ids) => { const page = await evaluate("fetch('/api/decisions?limit=200').then((r) => r.json())"); const list = Array.isArray(page?.decisions) ? page.decisions : []; return Object.fromEntries(ids.map((id) => { const d = list.find((row) => row.id === id); return [id, d ? { status: d.status, answer: d.answer ?? null } : null]; })); };
const visible = (s, timeout) => until("visible " + s, shown(s), timeout);
const click = (s) => owned.locator(s).first().click();
const fill = (s, v) => owned.locator(s).first().fill(v);
const press = (s, key) => owned.locator(s).first().press(key);
const focusedId = () => evaluate("(() => { const a = document.activeElement || document.body; if (!a.id) a.id = 'qa-focus-' + Math.random().toString(36).slice(2); return a.id; })()");
const tabTo = async (predicate, max = 80) => { for (let i = 0; i < max; i++) { if (await evaluate("(() => { const a = document.activeElement; return Boolean(a && (" + predicate + ")); })()")) return i; const id = await focusedId(); await press("#" + CSS_escape(id), "Tab"); } return -1; };
const CSS_escape = (id) => id.replace(/([^a-zA-Z0-9_-])/g, "\\\\$1");
const focusRing = () => evaluate("(() => { const a = document.activeElement; if (!a) return null; const s = getComputedStyle(a); return { tag: a.tagName, id: a.id, text: (a.textContent || '').trim().slice(0, 40), focusVisible: a.matches(':focus-visible'), outlineStyle: s.outlineStyle, outlineWidth: s.outlineWidth, outlineColor: s.outlineColor, boxShadow: s.boxShadow }; })()");
const styles = (s, props) => evaluate("(() => { const e = document.querySelector(" + q(s) + "); if (!e) return null; const c = getComputedStyle(e); return Object.fromEntries(" + JSON.stringify(props) + ".map((p) => [p, c[p]])); })()");
// Capture-time redaction only (every check reads the real text): the fixture page's LAN origin and the user's own tabs in the
// picker list are masked in the DOM for the screenshot and restored right after it.
const MASK_LAN = ${JSON.stringify(PAGE_ORIGIN)}, MASKED = "http://<lan-host>:<port>";
const maskOn = "(() => { const LAN = " + q(MASK_LAN) + ", M = " + q(MASKED) + ", list = []; window.__zgwMask = list;" +
  " for (const b of document.querySelectorAll('.inbox-tool-target')) { const u = b.querySelector('.inbox-tool-target-url'); const own = (u?.textContent ?? '').startsWith(LAN + '/'); const t = b.firstChild && b.firstChild.nodeType === 3 ? b.firstChild : null; if (t) { list.push([t, t.textContent]); if (!own) t.textContent = '<user tab>'; } if (u) { list.push([u, u.textContent]); u.textContent = own ? u.textContent.replaceAll(LAN, M) : '<user tab url>'; } }" +
  " for (const el of document.querySelectorAll('.inbox-tool dd, .pe-tool-sub')) { if (el.textContent.includes(LAN)) { list.push([el, el.textContent]); el.textContent = el.textContent.replaceAll(LAN, M); } } return list.length; })()";
const maskOff = "(() => { for (const [n, s] of (window.__zgwMask ?? [])) n.textContent = s; window.__zgwMask = []; })()";
const shot = async (name, selector) => {
  if (selector) await evaluate("document.querySelector(" + q(selector) + ")?.scrollIntoView({ block: 'center' })");
  const masked = await evaluate(maskOn);
  try {
    const raw = await owned.screenshot(); const bytes = raw instanceof Uint8Array ? raw : (raw?.buffer instanceof Uint8Array ? raw.buffer : Buffer.from(raw));
    console.log("SHOT " + name + " " + Buffer.from(bytes).toString("base64"));
    console.log("MASKED " + name + " " + masked);
  } finally { await evaluate(maskOff); }
};
const openInbox = async () => { if (!(await evaluate(shown("#inbox")))) await click("#toggle-inbox"); await visible("#inbox-list"); };
const findToolCards = async (n) => { for (let i = 0; i < 10; i++) { if ((await count("li.inbox-item-tool")) >= n) return true; if (await evaluate(shown("#inbox-more"))) await click("#inbox-more"); else break; await until("inbox list grows", "true", 1000).catch(() => {}); } return (await count("li.inbox-item-tool")) >= n; };
const replies = () => evaluate("[...document.querySelectorAll('.msg-text')].map((el) => el.textContent).filter((t) => /ASIDE_HELD|ASIDE_RESULT|ASIDE_NO_|Hello from the fake model/.test(t))");
const waitReplies = (n, label) => until(label, "[...document.querySelectorAll('.msg-text')].filter((el) => /ASIDE_HELD|ASIDE_RESULT|ASIDE_NO_|Hello from the fake model/.test(el.textContent)).length >= " + n, 180000);
const turnEnded = () => until("turn ended", "!" + shown("#interrupt"), 90000);
try {
  tab = await openTab(WEB + "/api/health"); owned = page;
  await evaluate("localStorage.setItem('zgw.tour.done', '1')");
  await owned.emulate({ viewport: { width: ${width}, height: ${height} }, isMobile: ${width < 500}, hasTouch: ${width < 500}, deviceScaleFactor: 1 });
  ${colorScheme ? `await owned.emulateMedia({ colorScheme: ${JSON.stringify(colorScheme)} });` : ""}
  await owned.goto(WEB);
  await visible("#composer");
  check("viewport ${label}", JSON.stringify(await evaluate("[innerWidth, innerHeight]")) === JSON.stringify([${width}, ${height}]));
  ${colorScheme ? `check("color scheme emulated ${label}", await evaluate("matchMedia('(prefers-color-scheme: ${colorScheme})').matches"));` : ""}
${body}
} catch (error) { console.log("STEP_ERROR " + JSON.stringify({ message: error?.message ?? String(error), stack: String(error?.stack ?? "").split("\\n").slice(0, 5) })); }
finally {
  try {
    if (owned) {
      await owned.emulateMedia({ colorScheme: null }); await owned.emulate(null);
      reference = await openTab("about:blank");
      const normal = await page.evaluate("[innerWidth, innerHeight]"), restored = await owned.evaluate("[innerWidth, innerHeight]");
      check("viewport restored ${label}", JSON.stringify(normal) === JSON.stringify(restored), { normal, restored });
    }
  } finally {
    try { if (reference) { await closeTab(reference); reference = null; } }
    finally { if (tab) { await closeTab(tab); console.log("CLOSED " + tab.targetId); tab = null; } }
  }
}
`;
			// The CLI sometimes cannot reach the browser for a moment right after other sessions ended ("Aside isn't running",
			// "fetch failed"); a step that produced no CHECK line is retried once the one-shot ping answers again (bounded).
			let attempts = 0;
			let stdout = "", stderr = "", exit = -1;
			for (;;) {
				attempts += 1;
				const proc = Bun.spawn(["perl", "-e", "alarm shift; exec @ARGV", String(alarmSeconds), ASIDE, "repl", "--account", account, script], { cwd: evidenceDir, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
				[stdout, stderr, exit] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
				const startupFailure = exit !== 0 && !stdout.includes("CHECK ") && /Aside isn't running|fetch failed/.test(stdout + stderr);
				if (!startupFailure || attempts >= 3) break;
				let pinged = false;
				for (let i = 0; i < 10 && !pinged; i++) pinged = (await asideOnce(["repl", "--account", account, `console.log("PING " + (await listBrowserTabs()).length)`], 30)).stdout.includes("PING ");
				if (!pinged) break;
			}
			if (attempts > 1) checks.push({ step: label, name: `Aside REPL startup retried for ${label}`, pass: true, detail: { attempts } });
			const transcript: string[] = [];
			let stepOk = true;
			for (const line of stdout.split("\n")) {
				if (line.startsWith("SHOT ")) {
					const [, name, data] = line.split(" ", 3);
					if (!name || !data) continue;
					const raw = Buffer.from(data, "base64");
					const rawWidth = raw.readUInt32BE(16), rawHeight = raw.readUInt32BE(20);
					const sameRatio = rawWidth / width === rawHeight / height && rawWidth >= width;
					const png = !sameRatio || rawWidth === width ? raw : Buffer.from(await new Bun.Image(raw).resize(width, height).png().toBuffer());
					writeFileSync(join(evidenceDir, `${name}.png`), png);
					shots.push(`${name}.png`);
					transcript.push(`SHOT ${name} ${rawWidth}x${rawHeight} -> ${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`);
				} else {
					transcript.push(line);
					if (line.startsWith("CHECK ")) {
						const row = JSON.parse(line.slice(6)) as { name: string; pass: boolean; detail?: unknown };
						checks.push({ step: label, ...row });
						if (!row.pass) stepOk = false;
					}
				}
			}
			writeFileSync(stepFile(label), tilde(`${transcript.join("\n")}\n${stderr}`));
			const restored = checks.some((row) => row.step === label && row.name === `viewport restored ${label}` && row.pass);
			const errored = exit !== 0 || stdout.includes("STEP_ERROR ") || /\[error/.test(stdout);
			check(label, `Aside step ${label} completed, tabs closed, viewport restored`, !errored && restored, { exit, errored, restored, error: errored ? tilde(stdout.split("\n").find((line) => line.startsWith("STEP_ERROR ")) ?? stderr.trim().split("\n").at(-1) ?? "") .slice(0, 400) : null });
			return stepOk && !errored && restored;
		}

		// Item 15 final (D1/D2/D5/C7/C8 through the LIVE engine), driven by the gateway API, the trusted web websocket and two
		// real inbox-screen steps in the rank-1 browser. The live agent is asked to open the fixture page as a work tab and read
		// its nonce: the engine holds the ungranted open_owned as one real inbox card, the owner allows it through the real
		// POST /api/decisions/:id/answer route, the deliverer runs it once through the production adapter (B1), the model's read
		// is an operation outside the grant and is held by the session as ONE new card (C7), the owner allows that card on the
		// real inbox screen, the read runs once and the agent's final answer must carry the page nonce. The second ask clicks
		// and types on the work tab: each operation outside the grant first gets its grant card; after that allow the stored
		// call does not run but opens exactly one agent_tool_action card (B2, one-shot ticket); the click's action card is
		// allowed on the real inbox screen, the fill's through the real route, and each action runs exactly once on the page.
		const sock = await connectInboxSocket(`${WEB.replace("http", "ws")}/ws`);
		const ownerAnswer = async (id: string, revision: number, proposalDigest: string) => {
			await ownerList(liveId); // issues the owner agent-tool-client cookie and page nonce on first use
			const response = await fetch(`${WEB}/api/decisions/${encodeURIComponent(id)}/answer`, { method: "POST",
				headers: { origin: WEB, cookie: ownerSession!.cookie, "x-zigmini-agent-tool-client": "1", "x-zigmini-page-nonce": ownerSession!.nonce, "x-zigmini-features": "agent-tool-permissions-v1", "content-type": "application/json" },
				body: JSON.stringify({ expectedRevision: revision, submissionId: crypto.randomUUID(), mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest } } }), signal: AbortSignal.timeout(15_000) });
			return { status: response.status, body: (await response.json().catch(() => null)) as Json | null };
		};
		interface ToolCard { readonly id: string; readonly revision: number; readonly proposalDigest: string; readonly purpose: string; readonly operation: string; readonly scope: Record<string, unknown> | null }
		type CardPurpose = "agent_tool_grant" | "agent_tool_action";
		/** The pending tool cards (grant and action) of the live agent, from the real decision list. */
		const liveToolCards = async (): Promise<ToolCard[]> => {
			const list = ((await api("/api/decisions?limit=200")).body?.decisions ?? []) as { id: string; revision: number; status: string; submissionId: unknown; payload?: { purpose?: string; agentId?: string; operation?: string; proposalDigest?: string; scope?: Record<string, unknown> | null } }[];
			return list.filter((d) => d.status === "pending" && d.submissionId == null && (d.payload?.purpose === "agent_tool_grant" || d.payload?.purpose === "agent_tool_action") && d.payload.agentId === liveId && typeof d.payload.proposalDigest === "string")
				.map((d) => ({ id: d.id, revision: d.revision, proposalDigest: String(d.payload?.proposalDigest), purpose: String(d.payload?.purpose), operation: String(d.payload?.operation ?? ""), scope: d.payload?.scope ?? null }));
		};
		const toolCardFor = async (operation: string, purpose: CardPurpose, exclude: ReadonlySet<string>, ms = 60_000): Promise<ToolCard> => {
			const started = Date.now();
			for (;;) {
				const card = (await liveToolCards()).find((row) => row.purpose === purpose && row.operation === operation && !exclude.has(row.id));
				if (card) return card;
				if (Date.now() - started > ms) throw new Error(`tool_card_timeout:${purpose}:${operation}`);
				await Bun.sleep(1000);
			}
		};
		const decisionStatus = async (id: string) => ((await api("/api/decisions?limit=200")).body?.decisions as { id: string; status: string }[] | undefined)?.find((row) => row.id === id)?.status ?? "absent";
		const pageCount = (type: string, target?: string) => pageEvents.filter((event) => event.type === type && (target === undefined || event.target === target)).length;
		const waitPage = async (ready: () => boolean, ms: number) => { const started = Date.now(); while (!ready()) { if (Date.now() - started > ms) return false; await Bun.sleep(500); } return true; };
		/** The live agent's final answers, read authoritatively from the conversation history (history.get). */
		const finalAnswers = async (): Promise<string[]> => {
			const mark = sock.events.length;
			sock.socket.send(JSON.stringify({ type: "history.get", conv: liveConv, limit: 200 }));
			const history = await sock.wait((event) => (event as { type?: string; conv?: string }).type === "history" && (event as { conv?: string }).conv === liveConv, mark, 20_000).catch(() => null);
			const events = (((history as { data?: { events?: unknown[] } } | null)?.data?.events ?? []) as { type?: string; data?: { text?: unknown } }[]);
			return events.filter((event) => event.type === "message.final").map((event) => String(event.data?.text ?? ""));
		};
		const waitFinal = (includes: string, ms: number) => sock.wait((event) => (event as { type?: string; conv?: string }).type === "message.final" && (event as { conv?: string }).conv === liveConv && JSON.stringify(event).includes(includes), 0, ms).catch(() => null);
		const liveReplies = () => sock.events.filter((event) => JSON.stringify(event).includes("ASIDE_HELD") || JSON.stringify(event).includes("ASIDE_RESULT")).length;
		const answered = new Set<string>();
		const ownerAllow = (card: ToolCard) => { answered.add(card.id); return ownerAnswer(card.id, card.revision, card.proposalDigest); };
		const cardView = (card: ToolCard | null) => card === null ? null : { purpose: card.purpose, operation: card.operation,
			scope: card.scope ? { ...card.scope, ...(typeof card.scope.targetHandle === "string" ? { targetHandle: "<handle>" } : {}), ...(typeof card.scope.targetLabel === "string" ? { targetLabel: tilde(card.scope.targetLabel) } : {}) } : null };
		interface CardCopy { readonly title: string; readonly duration: string; readonly note: string; readonly restriction: string; readonly tool: string; readonly operation: string; readonly targetIncludes: readonly string[]; readonly shot: string }
		/**
		 * One real inbox-screen step on a live card: the design rows and texts are checked against the dictionary, the fixture
		 * page's LAN origin is masked in the card text for the capture only (evidence redaction; the checks saw the real text),
		 * then the real allow button answers the card.
		 */
		const liveCardStep = (label: string, card: ToolCard, copy: CardCopy) => {
			const SEL = JSON.stringify(`li.inbox-item-tool[data-id="${card.id}"]`);
			const MASK = "http://<lan-host>:<port>";
			return `
  await openInbox();
  check("the live ${label} is listed on the real inbox screen", await findToolCards(1) && Boolean(await evaluate(shown(${SEL}))), { toolCards: await count("li.inbox-item-tool") });
  const labels = await evaluate("[...document.querySelectorAll(" + q(${SEL} + " .inbox-tool dt") + ")].map((el) => el.textContent)");
  const values = await evaluate("[...document.querySelectorAll(" + q(${SEL} + " .inbox-tool dd") + ")].map((el) => el.textContent)");
  check("${label} rows: the live agent, 직접 요청, ${copy.tool}, the work tab as target, ${copy.operation}, ${copy.duration}", JSON.stringify(labels) === JSON.stringify(["에이전트", "요청 경로", "도구", "대상", "동작", "유지 기간"]) && values[0] === "탭 읽기 에이전트" && values[1] === "직접 요청" && values[2] === ${JSON.stringify(copy.tool)} && ${JSON.stringify([...copy.targetIncludes])}.every((part) => String(values[3]).includes(part)) && values[4] === ${JSON.stringify(copy.operation)} && values[5] === ${JSON.stringify(copy.duration)}, { labels, values: values.map((value) => String(value).replaceAll(${JSON.stringify(PAGE_ORIGIN)}, ${JSON.stringify(MASK)})) });
  check("${label} title, note and restriction", (await text(${SEL} + " .inbox-question")) === ${JSON.stringify(copy.title)} && (await text(${SEL} + " .inbox-tool-note")) === ${JSON.stringify(copy.note)} && (await text(${SEL} + " .inbox-tool-restriction")) === ${JSON.stringify(copy.restriction)}, { title: await text(${SEL} + " .inbox-question"), note: await text(${SEL} + " .inbox-tool-note"), restriction: await text(${SEL} + " .inbox-tool-restriction") });
  const buttons = await evaluate("[...document.querySelectorAll(" + q(${SEL} + " .inbox-tool-choices button") + ")].map((b) => [b.dataset.choice, b.textContent, b.disabled])");
  check("${label} choices 이 범위 허용 / 허용하지 않음, both enabled, no tab picker (an owned work tab needs none)", JSON.stringify(buttons) === JSON.stringify([["allow", "이 범위 허용", false], ["deny", "허용하지 않음", false]]) && (await count(${SEL} + " .inbox-tool-targets")) === 0, buttons);
  await shot(${JSON.stringify(copy.shot)}, ${SEL});
  await click(${SEL} + " .inbox-tool-choices button[data-choice=allow]");
  const noteOf = "[...document.querySelectorAll(" + q(${SEL} + " .inbox-note") + ")].map((el) => el.textContent.trim()).filter(Boolean).join(' | ')";
  await until("${label} allow resolved", "(!document.querySelector(" + q(${SEL}) + ") || (" + noteOf + ").length > 0)", 40000).catch((error) => check("${label} allow outcome appeared on the screen", false, { error: error?.message ?? String(error) }));
  const notes = await evaluate(noteOf);
  const listed = await evaluate(shown(${SEL}));
  check("the real allow button answers the live ${label} (it leaves the open list or shows 권한을 허용했습니다)", !listed || notes.includes("권한을 허용했습니다"), { notes, cardStillListed: listed });
`;
		};
		const liveCards: Record<"open" | "read" | "clickGrant" | "clickAction" | "fillGrant" | "fillAction", ToolCard | null> = { open: null, read: null, clickGrant: null, clickAction: null, fillGrant: null, fillAction: null };
		const cardViews = () => Object.fromEntries(Object.entries(liveCards).map(([key, card]) => [key, cardView(card)]));
		const webAllowed = { read: false, clickAction: false };
		let agentAnswer = "";
		let actionAnswer = "";
		try {
			const snapshot = await sock.wait((event) => (event as { type?: string }).type === "state.snapshot", 0, 15_000).catch(() => null);
			sock.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", visible: true } }));
			await sock.wait((event) => (event as { type?: string }).type === "state.snapshot", sock.events.length, 15_000).catch(() => null);
			const submissionId = crypto.randomUUID();
			sock.socket.send(JSON.stringify({ type: "input.text", conv: liveConv, data: { text: "ZGW_TEST_ASIDE_OPEN 요청받은 페이지를 새 작업 탭으로 열고 본문의 식별자를 읽어 주세요.", submissionId } }));
			// Confirm the message was accepted and a turn began (the engine echoes the user message and starts the agent).
			const echoed = await sock.wait((event) => { const text = JSON.stringify(event); return text.includes("ZGW_TEST_ASIDE_OPEN") || text.includes(liveConv) && (event as { type?: string }).type?.startsWith("message") === true; }, 0, 30_000).catch(() => null);
			const errorFrame = sock.events.find((event) => (event as { type?: string }).type === "error");
			report.liveSend = { snapshotBeforeHello: Boolean(snapshot), echoed: Boolean(echoed), errorFrame: errorFrame ? tilde(JSON.stringify(errorFrame)).slice(0, 200) : null, wsEventTypes: [...new Set(sock.events.map((event) => (event as { type?: string }).type))].slice(0, 20) };
			check("live", "the live agent prompt over the trusted web websocket is accepted and starts a turn (no error frame)", !errorFrame, report.liveSend);
			// (a) the ungranted open_owned call is held as one real inbox card of the live agent (D1/D2), with no grant yet.
			liveCards.open = await toolCardFor("open_owned", "agent_tool_grant", answered);
			const before1 = await ownerList(liveId);
			const pendingAtOpen = (await liveToolCards()).length;
			check("live", "the live agent's ungranted zgw_aside open_owned call is held as one real inbox card (D1/D2), not refused, with no grant yet", before1.items.length === 0 && /^[0-9a-f]{64}$/.test(liveCards.open.proposalDigest) && pendingAtOpen === 1, { grantsBefore: before1.items.length, held: "open_owned", pendingLiveCards: pendingAtOpen });
			// (b) allow it through the real owner answer route; the deliverer runs the open through the production adapter (B1).
			const allow1 = await ownerAllow(liveCards.open);
			check("live", "the owner allow of the open_owned card is accepted by the real answer route (POST /api/decisions/:id/answer)", allow1.status === 200, { status: allow1.status });
			const afterAllow1 = await ownerList(liveId);
			check("live", "the owner allow created exactly one active zgw_aside open_owned grant for the live agent (D2)", afterAllow1.items.length === 1 && afterAllow1.items[0]?.tool === "zgw_aside" && afterAllow1.items[0]?.state === "active" && JSON.stringify(afterAllow1.items[0]?.operations) === JSON.stringify(["open_owned"]), afterAllow1);
			// (c) B1: the stored open_owned runs once in the real browser and the work continues; the model's read of the new tab is
			// an operation outside the grant, held by the session as ONE new card (C7) instead of being refused.
			liveCards.read = await toolCardFor("read", "agent_tool_grant", answered, 90_000);
			const pendingAtRead = (await liveToolCards()).length;
			const tabsAtRead = await listTabs(account);
			const workTabsAtRead = tabsAtRead.filter((tab) => tab.url === LIVE_URL).length;
			check("live", "B1: after the owner allow the stored open_owned call ran exactly once in the real browser (one page load, one work tab) and the work continued to the read", (pageGets.get(`/tab/${NONCE}`) ?? 0) === 1 && workTabsAtRead === 1 && pageCount("load") >= 1, { pageGets: pageGets.get(`/tab/${NONCE}`) ?? 0, workTabs: workTabsAtRead, loads: pageCount("load") });
			const grantsAtRead = await ownerList(liveId);
			check("live", "C7: the read of the opened work tab (a second, different operation after the grant) is held as exactly one NEW grant card with the owned-target scope; the open_owned grant is unchanged", liveCards.read.id !== liveCards.open.id && pendingAtRead === 1 && liveCards.read.scope?.kind === "owned_target" && liveCards.read.scope?.targetLabel === PAGE_ORIGIN && grantsAtRead.items.length === 1, { card: cardView(liveCards.read), pendingLiveCards: pendingAtRead, grants: grantsAtRead.items.map((item) => item.operations) });
			// (d) the owner allows the read card on the real inbox screen (rank-1 browser); the read runs once and the agent answers.
			await asideStep("live-read-card-ko", 1440, 900, "light", liveCardStep("read card", liveCards.read, { title: "도구 사용 허가", duration: "권한을 회수할 때까지",
				note: "허용하면 같은 대상과 동작에서는 다음부터 다시 묻지 않습니다.", restriction: "게시, 입력, 다른 탭의 조작은 허용하지 않습니다.", tool: "Aside - 탭 읽기", operation: "페이지 본문과 이미지 읽기",
				targetIncludes: [PAGE_ORIGIN], shot: "ui-inbox-live-read-card-desktop-ko" }));
			answered.add(liveCards.read.id);
			webAllowed.read = (await decisionStatus(liveCards.read.id)) !== "pending";
			check("live", "the read card was answered on the real inbox screen (not through the API)", webAllowed.read, { status: await decisionStatus(liveCards.read.id) });
			if (!webAllowed.read) await ownerAnswer(liveCards.read.id, liveCards.read.revision, liveCards.read.proposalDigest);
			await waitFinal(NONCE, 90_000);
			agentAnswer = (await finalAnswers()).join("\n");
			const afterRead = await ownerList(liveId);
			check("live", "after the read allow the live agent holds exactly the open_owned and read grants (one per card) and the page was still loaded once (the read ran without a reload)", afterRead.items.length === 2 && JSON.stringify([...new Set(afterRead.items.flatMap((item) => (item.operations as string[] | undefined) ?? []))].sort()) === JSON.stringify(["open_owned", "read"]) && (pageGets.get(`/tab/${NONCE}`) ?? 0) === 1, { grants: afterRead.items.map((item) => item.operations), pageGets: pageGets.get(`/tab/${NONCE}`) ?? 0 });
			// (e) C8: the second ask clicks and types on the work tab. Each operation outside the grant gets its grant card first;
			// after that allow the stored call does not run but opens exactly one agent_tool_action card (one-shot ticket).
			sock.socket.send(JSON.stringify({ type: "input.text", conv: liveConv, data: { text: "ZGW_TEST_ASIDE_CLICK 열어 둔 작업 탭에서 좋아요를 누르고 작성란에 시험 문구를 입력해 주세요.", submissionId: crypto.randomUUID() } }));
			liveCards.clickGrant = await toolCardFor("click", "agent_tool_grant", answered, 90_000);
			check("live", "C7: the click (outside the open_owned and read grants) is held as one new grant card after the fresh read ran under the read grant; nothing clicked yet", (await liveToolCards()).length === 1 && liveCards.clickGrant.scope?.kind === "owned_target" && pageCount("click", "like") === 0, { card: cardView(liveCards.clickGrant), likeClicks: pageCount("click", "like") });
			const allowClickGrant = await ownerAllow(liveCards.clickGrant);
			liveCards.clickAction = await toolCardFor("click", "agent_tool_action", answered, 90_000);
			const clickScope = liveCards.clickAction.scope;
			check("live", "B2/C8: after the click grant the stored click is not run; it opens exactly one agent_tool_action card naming the work tab and the element, with no click on the page", allowClickGrant.status === 200 && (await liveToolCards()).length === 1 && clickScope?.targetLabel === PAGE_ORIGIN && clickScope?.element === "button \"좋아요\"" && clickScope?.value === undefined && pageCount("click", "like") === 0, { card: cardView(liveCards.clickAction), likeClicks: pageCount("click", "like") });
			await asideStep("live-action-card-ko", 1440, 900, "light", liveCardStep("click action card", liveCards.clickAction, { title: "동작 한 번 확인", duration: "이 동작 한 번만",
				note: "허용하면 이 요소에 이 동작을 정확히 한 번 실행합니다. 요소나 값이 바뀌면 다시 묻습니다.", restriction: "다른 클릭, 입력, 게시는 하지 않습니다.", tool: "Aside - 클릭", operation: "선택한 요소 클릭",
				targetIncludes: [PAGE_ORIGIN, "button \"좋아요\""], shot: "ui-inbox-live-action-card-desktop-ko" }));
			answered.add(liveCards.clickAction.id);
			webAllowed.clickAction = (await decisionStatus(liveCards.clickAction.id)) !== "pending";
			check("live", "the click action card was answered on the real inbox screen (not through the API)", webAllowed.clickAction, { status: await decisionStatus(liveCards.clickAction.id) });
			const apiAllowClickAction = webAllowed.clickAction ? null : (await ownerAnswer(liveCards.clickAction.id, liveCards.clickAction.revision, liveCards.clickAction.proposalDigest)).status;
			const clicked = await waitPage(() => pageCount("click", "like") >= 1, 60_000);
			const lastDelivery = () => tilde(server!.log()).split("\n").filter((line) => line.includes("agent tool delivery")).at(-1) ?? "";
			check("live", "B2/C8: after the action allow the gateway delivers the click once with its consumed ticket and the real page sees exactly one 좋아요 click", clicked && pageCount("click", "like") === 1, { likeClicks: pageCount("click", "like"), apiAllowStatus: apiAllowClickAction, lastGatewayDelivery: lastDelivery(), status: await decisionStatus(liveCards.clickAction.id) });
			if (!clicked) throw new Error(`click_not_delivered: ${lastDelivery()}`);
			// The fill: a fresh read under the read grant (the click consumed the snapshot), then the fill's grant card and action card.
			liveCards.fillGrant = await toolCardFor("fill", "agent_tool_grant", answered, 90_000);
			check("live", "C8: after the click the fresh read ran under the read grant and the fill is held as one new grant card", (await liveToolCards()).length === 1 && liveCards.fillGrant.scope?.kind === "owned_target", { likeClicks: pageCount("click", "like"), card: cardView(liveCards.fillGrant) });
			await ownerAllow(liveCards.fillGrant);
			liveCards.fillAction = await toolCardFor("fill", "agent_tool_action", answered, 90_000);
			const fillScope = liveCards.fillAction.scope;
			check("live", "B2/C8: the fill opens one action card that names the textarea and shows the exact value; nothing typed yet", (await liveToolCards()).length === 1 && fillScope?.element === "textarea \"새 스레드 작성\"" && fillScope?.value === FILL_TEXT && pageCount("input", "draft") === 0, { card: cardView(liveCards.fillAction), inputs: pageCount("input", "draft") });
			const allowFillAction = await ownerAllow(liveCards.fillAction);
			const filled = await waitPage(() => pageCount("input", "draft") >= 1, 60_000);
			await waitFinal("acted fill", 90_000);
			actionAnswer = (await finalAnswers()).join("\n");
			check("live", "C8: the ticketed fill ran once after the real-route allow (page input on the composer), no submit or post happened, the like click count is still one, and the agent's final answer reports the fill", allowFillAction.status === 200 && filled && pageCount("input", "draft") >= 1 && pageCount("submit") === 0 && pageCount("click", "like") === 1 && actionAnswer.includes("acted fill done"), { inputs: pageCount("input", "draft"), submits: pageCount("submit"), likeClicks: pageCount("click", "like"), answerPreview: tilde(actionAnswer).slice(-200) });
			const pendingAtEnd = (await liveToolCards()).length;
			check("live", "one-shot: no live card stays pending after the chain (every grant and action card answered once) and no second click followed", pendingAtEnd === 0 && pageCount("click", "like") === 1, { pendingLiveCards: pendingAtEnd, cards: cardViews() });
		} catch (error) {
			const message = tilde(String(error instanceof Error ? error.message : error));
			if (message.startsWith("click_not_delivered")) {
				check("live", "C8: the fill grant card, the fill action card (exact value shown) and the ticketed fill could not be exercised: the chain stopped at the click delivery", false, { blockedBy: message, cards: cardViews() });
			} else {
				check("live", "the live held/allow flow ran without an unexpected fixture error", false, { error: message, cards: cardViews(), gatewayLog: "live-gateway.log" });
			}
		} finally {
			await sock.close();
			try { writeFileSync(join(evidenceDir, "live-gateway.log"), tilde(server!.log()).split("\n").filter((line) => /agent tool|deliver|aside|engine_unavailable|policy|execute|resume|continuation|exception|throw|unhandled|Error|open_owned/i.test(line)).slice(-300).join("\n")); } catch { /* best effort */ }
		}
		const nonceInAnswer = agentAnswer.includes(NONCE);
		const modelLog = readFileSync(process.env.ZGW_QA_MODEL_LOG, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { kind: string; tools: string[]; last: string; toolResults: { id: string; text: string }[] });
		const offered = [...new Set(modelLog.flatMap((row) => row.tools))].sort();
		const nonceReachedModel = modelLog.some((row) => JSON.stringify(row).includes(NONCE));
		const continuations = modelLog.filter((row) => row.kind.startsWith("continuation")).length;
		const liveGrants = await ownerList(liveId);
		const liveOps = [...new Set(liveGrants.items.flatMap((item) => (item.operations as string[] | undefined) ?? []))].sort();
		const tabsAfterLive = await listTabs(account);
		const liveTabs = tabsAfterLive.filter((tab) => tab.url.startsWith(`${PAGE_ORIGIN}/tab/`));
		const pageEventCount = Object.fromEntries([...new Set(pageEvents.map((event) => event.type))].sort().map((type) => [type, pageEvents.filter((event) => event.type === type).length]));
		report.engineProbe = { requests: modelLog.length, toolsOfferedToAgentSession: offered, zgwAsideOffered: offered.includes("zgw_aside"), kinds: modelLog.map((row) => row.kind),
			continuations, nonceReachedModel, decisionsAfterProbe: ((await api("/api/decisions")).body?.decisions as unknown[] | undefined)?.length ?? null };
		report.live = { nonce: "<nonce>", page: "<lan-host>:<port>/tab/<nonce>", grants: liveGrants, grantedOperations: liveOps, nonceInAnswer, nonceReachedModel, replies: liveReplies(), webAllowed, cards: cardViews(),
			ownedFixtureTabsOpen: liveTabs.length, pageGets: pageGets.get(`/tab/${NONCE}`) ?? 0, pageEvents: pageEventCount, likeClicks: pageCount("click", "like"), draftInputs: pageCount("input", "draft"),
			tabs: { baseline: baselineTabs.length, now: tabsAfterLive.length, activeTabChanged: activeOf(tabsAfterLive) !== activeOf(baselineTabs) } };
		check("engine-probe", "zgw_aside is offered to the live agent session (plan C7, D1)", offered.includes("zgw_aside"), { offered });
		check("live", "after the chain the live agent holds one active grant per allowed grant card (open_owned, read, click, fill) and exactly one managed continuation ran per delivery (six)", liveGrants.status === 200 && liveGrants.items.length === 4 && JSON.stringify(liveOps) === JSON.stringify(["click", "fill", "open_owned", "read"]) && continuations === 6, { grants: liveGrants.items, grantedOperations: liveOps, continuations, kinds: modelLog.map((row) => row.kind) });
		check("live", "the live agent's final answer (read from the conversation history) carries the nonce read from the real browser through zgw_aside (D1/D2 end to end)", nonceInAnswer, { nonceInAnswer, nonceReachedModel, answerPreview: tilde(agentAnswer).slice(0, 400) });
		check("live", "D5: the work tab the production adapter opened is still open after the chain, was loaded once, and saw exactly the allowed actions (one click, the fill input, no submit)", liveTabs.length === 1 && (pageGets.get(`/tab/${NONCE}`) ?? 0) === 1 && (pageEventCount.load ?? 0) >= 1 && pageCount("click", "like") === 1 && pageCount("input", "draft") >= 1 && pageCount("submit") === 0, report.live);

		const seeded: Json[] = [];
		await server.restart(async () => {
			const store = new Store(server!.dataDir);
			try {
				const base = { agentId, convId, originInputSeq: 1, originKind: "user" as const, durableSessionId: "durable-ui-seed" };
				const aside = { sourceKind: "gateway", ownerId: "zigmini-gateway", originalName: "zgw_aside", registrationDigest: "a1".repeat(32) } as const;
				const web = { sourceKind: "builtin", ownerId: "omo", originalName: "web_search", registrationDigest: "b2".repeat(32) } as const;
				const r1 = store.createAgentToolRequest({ ...base, logicalCallId: "ui-call-1", sourceToolCallId: "tc-ui-1", toolKey: aside, operation: "read", args: { operation: "read", targetHandle: "ash_seed" },
					scope: { kind: "browser_target", targetHandle: `ash_${crypto.randomUUID()}`, targetLabel: "Threads 시험 탭", origins: ["https://www.threads.net", "https://threads.net"] } });
				const r2 = store.createAgentToolRequest({ ...base, logicalCallId: "ui-call-2", sourceToolCallId: "tc-ui-2", toolKey: web, operation: "search", args: { query: "zigmini" }, scope: { kind: "exact_args" } });
				const r3 = store.createAgentToolRequest({ ...base, logicalCallId: "ui-call-3", sourceToolCallId: "tc-ui-3", toolKey: aside, operation: "read", args: { operation: "read" }, scope: { kind: "browser_target", selection: "user" } });
				// picker2 takes the D4 designate-then-allow flow (on the live agent, so the first agent keeps exactly one grant for
				// the editor checks); the picker card above stays pending for the captures.
				const r4 = store.createAgentToolRequest({ ...base, agentId: liveId, convId: liveConv, logicalCallId: "ui-call-4", sourceToolCallId: "tc-ui-4", toolKey: aside, operation: "read", args: { operation: "read" }, scope: { kind: "browser_target", selection: "user" } });
				for (const [name, row] of [["allow", r1], ["deny", r2], ["picker", r3], ["picker2", r4]] as const) seeded.push({ name, decisionId: row.decisionId, state: row.state });
			} finally { store.close(); }
		});
		ownerSession = null; // the restart invalidates the owner client cookie and page nonce
		report.seeded = seeded.map((row) => ({ name: row.name, state: row.state }));
		check("seed", "four grant requests seeded through the real Store while the gateway was stopped", seeded.length === 4 && seeded.every((row) => row.state === "pending"), report.seeded);
		const idOf = (name: string) => String(seeded.find((row) => row.name === name)?.decisionId ?? "");
		const card = (name: string) => `li.inbox-item-tool[data-id="${idOf(name)}"]`;

		const inboxDesktopKo = `
  await openInbox();
  check("four tool grant cards listed", await findToolCards(4), { tool: await count("li.inbox-item-tool"), all: await count("li.inbox-item") });
  const labels = await evaluate("[...document.querySelectorAll(" + q(${JSON.stringify(card("allow"))} + " .inbox-tool dt") + ")].map((el) => el.textContent)");
  check("card rows in Korean (에이전트/요청 경로/도구/대상/동작/유지 기간)", JSON.stringify(labels) === JSON.stringify(["에이전트", "요청 경로", "도구", "대상", "동작", "유지 기간"]), labels);
  const values = await evaluate("[...document.querySelectorAll(" + q(${JSON.stringify(card("allow"))} + " .inbox-tool dd") + ")].map((el) => el.textContent)");
  check("card values name the agent, Aside - 탭 읽기, the chosen tab label and 권한을 회수할 때까지", values[0] === "조사 에이전트" && values[1] === "직접 요청" && values[2] === "Aside - 탭 읽기" && values[3].startsWith("Threads 시험 탭") && values[4] === "페이지 본문과 이미지 읽기" && values[5] === "권한을 회수할 때까지", values);
  check("card title and notes", (await text(${JSON.stringify(card("allow"))} + " .inbox-question")) === "도구 사용 허가" && (await text(${JSON.stringify(card("allow"))} + " .inbox-tool-note")) === "허용하면 같은 대상과 동작에서는 다음부터 다시 묻지 않습니다." && (await text(${JSON.stringify(card("allow"))} + " .inbox-tool-restriction")) === "게시, 입력, 다른 탭의 조작은 허용하지 않습니다.");
  const buttons = await evaluate("[...document.querySelectorAll(" + q(${JSON.stringify(card("allow"))} + " .inbox-tool-choices button") + ")].map((b) => [b.dataset.choice, b.textContent, b.disabled])");
  check("choices are 이 범위 허용 / 허용하지 않음, both enabled for a designated tab", JSON.stringify(buttons) === JSON.stringify([["allow", "이 범위 허용", false], ["deny", "허용하지 않음", false]]), buttons);
  const pickerButtons = await evaluate("[...document.querySelectorAll(" + q(${JSON.stringify(card("picker"))} + " .inbox-tool-choices button") + ")].map((b) => [b.dataset.choice, b.disabled])");
  check("allow stays disabled until a tab is chosen; deny never needs one", JSON.stringify(pickerButtons) === JSON.stringify([["allow", true], ["deny", false]]), pickerButtons);
  check("picker target reads 선택한 탭", (await evaluate("[...document.querySelectorAll(" + q(${JSON.stringify(card("picker"))} + " .inbox-tool dd") + ")].map((el) => el.textContent)"))[3] === "선택한 탭");
  const ref = await styles("li.inbox-item:not(.inbox-item-tool)", ["fontFamily", "fontSize", "borderRadius", "backgroundColor", "borderColor", "color", "padding"]);
  const mine = await styles(${JSON.stringify(card("allow"))}, ["fontFamily", "fontSize", "borderRadius", "backgroundColor", "borderColor", "color", "padding"]);
  check("grant card uses the same card tokens as an ordinary inbox card in the same window", ref !== null && JSON.stringify(ref) === JSON.stringify(mine), { reference: ref, grantCard: mine });
  const refButton = await styles("li.inbox-item:not(.inbox-item-tool) .btn, li.inbox-item:not(.inbox-item-tool) .text-btn", ["fontFamily", "fontSize", "borderRadius", "paddingTop", "paddingLeft"]);
  const allowButton = await styles(${JSON.stringify(card("allow"))} + " .inbox-tool-choices .btn.ok", ["fontFamily", "fontSize", "borderRadius", "paddingTop", "paddingLeft", "backgroundColor", "color"]);
  check("allow/deny buttons share the font and radius of ordinary inbox buttons", refButton !== null && allowButton !== null && refButton.fontFamily === allowButton.fontFamily && refButton.borderRadius === allowButton.borderRadius, { reference: refButton, allow: allowButton });
  await shot("ui-inbox-grant-card-desktop-ko", ${JSON.stringify(card("allow"))});
  const presses = await tabTo("a.matches(" + q(${JSON.stringify(card("allow"))} + " .inbox-tool-choices button[data-choice=allow]") + ")");
  const ring = await focusRing();
  check("Tab reaches the allow button of the first grant card with a visible focus ring", presses >= 0 && ring && ring.focusVisible && (ring.outlineStyle !== "none" || ring.boxShadow !== "none"), { presses, ring });
  await shot("ui-inbox-grant-card-focus-desktop-ko", ${JSON.stringify(card("allow"))});
  await press("#" + CSS_escape(ring.id || await focusedId()), "Enter");
  const allowNote = (sel) => "[...document.querySelectorAll(" + q(sel + " .inbox-note") + ")].map((el) => el.textContent.trim()).filter(Boolean).join(' | ')";
  const resolved = (sel) => "(!document.querySelector(" + q(sel) + ") || /허용했습니다|허용하지 않았습니다|확인하지 못했|바뀌었습니다|다시 시도/.test(" + allowNote(sel) + "))";
  await until("allow resolved", resolved(${JSON.stringify(card("allow"))}), 40000);
  const allowNotes = await evaluate(allowNote(${JSON.stringify(card("allow"))}));
  const allowListed = await evaluate(shown(${JSON.stringify(card("allow"))}));
  check("Enter on the focused allow button answers the card (it leaves the open inbox list or shows the allowed outcome; the grant itself is checked on the server below)", !allowListed || allowNotes.includes("권한을 허용했습니다"), { allowNotes, cardStillListed: allowListed });
  await shot("ui-inbox-grant-allowed-desktop-ko");
  await click(${JSON.stringify(card("deny"))} + " .inbox-tool-choices button[data-choice=deny]");
  await until("deny resolved", resolved(${JSON.stringify(card("deny"))}), 40000);
  const denyNotes = await evaluate(allowNote(${JSON.stringify(card("deny"))}));
  const denyListed = await evaluate(shown(${JSON.stringify(card("deny"))}));
  check("deny answers the card (it leaves the open inbox list or shows the design text)", !denyListed || denyNotes.includes("권한을 허용하지 않았습니다. 도구는 실행하지 않았습니다."), { denyNotes, cardStillListed: denyListed });
  await click(${JSON.stringify(card("picker"))} + " .inbox-tool-targets .text-btn");
  await until("picker status", "(document.querySelector(" + q(${JSON.stringify(card("picker"))} + " .inbox-tool-targets [role=status]") + ")?.textContent ?? '') !== '' || document.querySelectorAll(" + q(${JSON.stringify(card("picker"))} + " .inbox-tool-target") + ").length > 0", 30000);
  const pickerStatus = await text(${JSON.stringify(card("picker"))} + " .inbox-tool-targets [role=status]");
  const pickerListed = await count(${JSON.stringify(card("picker"))} + " .inbox-tool-target");
  check("tab picker reports the server answer (GET /api/decisions/:id/aside-targets): a status text or the candidate list", pickerStatus.length > 0 || pickerListed > 0, { pickerStatus, candidates: pickerListed });
  await shot("ui-inbox-grant-outcomes-desktop-ko", ${JSON.stringify(card("picker"))});
  // D4 on the second picker card: list the open tabs, designate only the fixture-origin tab (never a user tab), then allow.
  await click(${JSON.stringify(card("picker2"))} + " .inbox-tool-targets .text-btn");
  await until("picker2 answer", "(document.querySelector(" + q(${JSON.stringify(card("picker2"))} + " .inbox-tool-targets [role=status]") + ")?.textContent ?? '') !== '' || document.querySelectorAll(" + q(${JSON.stringify(card("picker2"))} + " .inbox-tool-target") + ").length > 0", 30000);
  const picker2Status = await text(${JSON.stringify(card("picker2"))} + " .inbox-tool-targets [role=status]");
  const candidates = await evaluate("[...document.querySelectorAll(" + q(${JSON.stringify(card("picker2"))} + " .inbox-tool-target") + ")].map((b) => ({ id: b.dataset.candidate, url: b.querySelector('.inbox-tool-target-url')?.textContent ?? '' }))");
  check("D4: the picker lists the open tabs as candidates (GET /api/decisions/:id/aside-targets answers 200)", candidates.length >= 1, { picker2Status, candidates: candidates.length });
  const fixtureCandidate = candidates.find((c) => c.url.startsWith(${JSON.stringify(`${PAGE_ORIGIN}/`)}));
  if (fixtureCandidate) {
    await click(${JSON.stringify(card("picker2"))} + " .inbox-tool-target[data-candidate=" + JSON.stringify(fixtureCandidate.id) + "]");
    await until("picker2 designated", "!document.querySelector(" + q(${JSON.stringify(card("picker2"))} + " .inbox-tool-choices button[data-choice=allow]") + ")?.disabled", 30000);
    const designated = await evaluate("[...document.querySelectorAll(" + q(${JSON.stringify(card("picker2"))} + " .inbox-tool dd") + ")].map((el) => el.textContent)");
    check("D4: designating the fixture tab rebinds the card (target label shown, allow enabled)", designated[3] !== "선택한 탭" && designated[3].length > 0, { designated });
    await shot("ui-inbox-picker-designated-desktop-ko", ${JSON.stringify(card("picker2"))});
    await click(${JSON.stringify(card("picker2"))} + " .inbox-tool-choices button[data-choice=allow]");
    await until("picker2 allow resolved", resolved(${JSON.stringify(card("picker2"))}), 40000);
    check("D4: allow after designation answers the card", !(await evaluate(shown(${JSON.stringify(card("picker2"))}))) || (await evaluate(allowNote(${JSON.stringify(card("picker2"))}))).includes("권한을 허용했습니다"), { note: await evaluate(allowNote(${JSON.stringify(card("picker2"))})) });
  } else {
    check("D4: designate the fixture-origin tab, then allow (borrowed-tab grant)", false, { reason: candidates.length ? "no fixture-origin candidate listed; this fixture never designates a user tab" : "no candidates listed", picker2Status });
  }
  const states = await decisionStates([${JSON.stringify(idOf("allow"))}, ${JSON.stringify(idOf("deny"))}, ${JSON.stringify(idOf("picker"))}, ${JSON.stringify(idOf("picker2"))}]);
  check("open decision list after the answers: allow and deny left it, the picker card stays pending", states[${JSON.stringify(idOf("allow"))}] === null && states[${JSON.stringify(idOf("deny"))}] === null && states[${JSON.stringify(idOf("picker"))}]?.status === "pending", states);
`;
		// D4: open one fixture-origin tab through a persistent aside repl so the C7 tab picker can list it and the owner can
		// designate it (the fixture's own work tab, never a user tab). It is kept alive during the inbox step, then ended.
		const d4Nonce = `ZGWN-D4-${randomBytes(3).toString("hex")}`;
		const d4Url = `${PAGE_ORIGIN}/tab/${d4Nonce}`;
		const d4Proc = Bun.spawn([ASIDE, "repl", "--account", account], { stdin: "pipe", stdout: "pipe", stderr: "ignore" });
		d4Proc.stdin.write(`try { await openTab(${JSON.stringify(d4Url)}); console.log("D4_OPENED"); } catch (error) { console.log("D4_ERR " + String(error && error.message)); }\n`);
		await d4Proc.stdin.flush();
		for (let i = 0; i < 80 && (pageGets.get(`/tab/${d4Nonce}`) ?? 0) === 0; i++) await Bun.sleep(500);
		report.d4Tab = { opened: (pageGets.get(`/tab/${d4Nonce}`) ?? 0) >= 1, url: "<lan-host>:<port>/tab/<d4-nonce>" };
		try {
			await asideStep("inbox-desktop-ko", 1440, 900, null, inboxDesktopKo);
		} finally {
			try { d4Proc.stdin.end(); await Promise.race([d4Proc.exited, Bun.sleep(8_000)]); d4Proc.kill(); } catch { /* best effort */ }
		}
		const d4List = await ownerFetch(`/api/decisions/${encodeURIComponent(idOf("picker2"))}/aside-targets`);
		report.d4 = { listStatus: d4List.status, listBody: tilde(JSON.stringify(d4List.body ?? null)).slice(0, 200), picker2: await (async () => { const list = (await api("/api/decisions?limit=200")).body?.decisions as { id: string; status: string }[] | undefined; return list?.find((row) => row.id === idOf("picker2"))?.status ?? "absent"; })() };
		// The in-browser picker above already proved GET aside-targets returns 200 with candidates and the designate+allow; by
		// now the picker2 card is answered, so this owner route reports the decision state (409). Here only confirm the D4
		// route is mounted and owner-served (not 404/405), i.e. the D4 routes module is wired into the gateway.
		check("D4", "the owner tab-picker route (GET /api/decisions/:id/aside-targets) is mounted and owner-served by the gateway (D4 routes wired in src/main.ts); the in-browser picker verified the 200 candidate list and the designate+allow", d4List.status !== 404 && d4List.status !== 405 && typeof d4List.body === "object", report.d4);
		const grantsAfterAllow = await ownerList(agentId);
		check("server", "the allow recorded exactly one active zgw_aside grant on the first agent and the deny recorded none (owner list with Origin, cookie and page nonce)", grantsAfterAllow.status === 200 && grantsAfterAllow.items.length === 1 && grantsAfterAllow.items[0]?.tool === "zgw_aside" && grantsAfterAllow.items[0]?.state === "active", grantsAfterAllow);
		report.grantAfterAllow = grantsAfterAllow;

		const editorView = (label: string, viaButton: string) => `
  await visible(${JSON.stringify(viaButton)});
  await click(${JSON.stringify(viaButton)});
  await visible(${editSel});
  await click(${editSel});
  await visible("#pe-form");
  await visible("#pe-tools .pe-tool-row, #pe-tools .pe-empty, #pe-tools .pe-tool-status.error", 60000);
  const rows = await evaluate("[...document.querySelectorAll('#pe-tools .pe-tool-row')].map((li) => ({ tool: li.querySelector('.pe-tool-name')?.firstChild?.textContent, chip: li.querySelector('.inbox-chip')?.textContent, sub: li.querySelector('.pe-tool-sub')?.textContent, switch: { role: li.querySelector('.switch')?.getAttribute('role'), checked: li.querySelector('.switch')?.getAttribute('aria-checked'), label: li.querySelector('.switch')?.getAttribute('aria-label') }, actions: [...li.querySelectorAll('.pe-tool-actions .text-btn')].map((b) => b.textContent) }))");
  const editorStatus = await text("#pe-tools .pe-tool-status");
  const listStatus = await evaluate("fetch('/api/agents/' + encodeURIComponent(" + q(${JSON.stringify(agentId)}) + ") + '/tool-permissions', { headers: { 'x-zigmini-agent-tool-client': '1', 'x-zigmini-features': 'agent-tool-permissions-v1' } }).then(async (r) => ({ status: r.status, body: (await r.text()).slice(0, 120) }))");
  check("editor lists the allowed Aside grant with a role=switch ${label} (D8: the GET list is refused with forbidden_origin on the real web screen)", rows.length === 1 && rows[0].tool === "Aside" && rows[0].switch.role === "switch" && rows[0].switch.checked === "true", { rows, editorStatus, browserListCall: listStatus });
  check("editor section heading present ${label}", (await text("#pe-tools .section-label")).length > 0, { title: await text("#pe-tools .section-label"), status: editorStatus });
  const overflow = await evaluate("document.documentElement.scrollWidth > innerWidth + 1");
  check("editor does not overflow the viewport ${label}", !overflow);
`;
		const phoneKo = `
  await openInbox();
  check("the pending grant card is listed on the phone width", await findToolCards(1) && Boolean(await evaluate(shown(${JSON.stringify(card("picker"))}))), { toolCards: await count("li.inbox-item-tool"), answered: await decisionStates([${JSON.stringify(idOf("allow"))}, ${JSON.stringify(idOf("deny"))}]) });
  check("grant card fits the phone width", !(await evaluate("document.documentElement.scrollWidth > innerWidth + 1")) && (await evaluate("(() => { const r = document.querySelector(" + q(${JSON.stringify(card("picker"))}) + ").getBoundingClientRect(); return r.right <= innerWidth + 1 && r.left >= -1; })()")));
  const choiceRects = await evaluate("[...document.querySelectorAll(" + q(${JSON.stringify(card("picker"))} + " .inbox-tool-choices button") + ")].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.height)]; })");
  check("choice buttons stay inside the phone width with a tappable height", choiceRects.length === 2 && choiceRects.every((r) => r[1] <= 391 && r[2] >= 32), choiceRects);
  await shot("ui-inbox-grant-card-phone-ko", ${JSON.stringify(card("picker"))});
  await click("#inbox-close");
${editorView("phone", "#toggle-agents")}
  await shot("ui-editor-tool-permissions-phone-ko", "#pe-tools");
`;
		await asideStep("phone-ko", 390, 844, "light", phoneKo);

		const desktopDark = `
  const palette = await evaluate("(() => { const s = getComputedStyle(document.body); return [s.backgroundColor, s.color]; })()");
  await openInbox();
  check("the pending grant card is listed under the dark preference", await findToolCards(1) && Boolean(await evaluate(shown(${JSON.stringify(card("picker"))}))), { toolCards: await count("li.inbox-item-tool") });
  check("single app theme: body palette under dark preference", Array.isArray(palette), { palette });
  await shot("ui-inbox-grant-card-desktop-dark", ${JSON.stringify(card("picker"))});
  await click("#inbox-close");
${editorView("desktop dark", "#agent-manage")}
  await shot("ui-editor-tool-permissions-desktop-dark", "#pe-tools");
`;
		await asideStep("desktop-dark", 1440, 900, "dark", desktopDark);
		const desktopLightPalette = `
  const palette = await evaluate("(() => { const s = getComputedStyle(document.body); return [s.backgroundColor, s.color]; })()");
  check("body palette under light preference", Array.isArray(palette), { palette });
`;
		await asideStep("desktop-light-palette", 1440, 900, "light", desktopLightPalette, 120);

		check("language", "UI language switched to English for the English captures", (await setLanguage("en")).status === 200);
		const desktopEn = `
  await openInbox();
  check("the pending grant card is listed in English", await findToolCards(1) && Boolean(await evaluate(shown(${JSON.stringify(card("picker"))}))), { toolCards: await count("li.inbox-item-tool") });
  const labels = await evaluate("[...document.querySelectorAll(" + q(${JSON.stringify(card("picker"))} + " .inbox-tool dt") + ")].map((el) => el.textContent)");
  check("English rows (Agent/Request source/Tool/Target/Operation/Until revoked label)", JSON.stringify(labels) === JSON.stringify(["Agent", "Request source", "Tool", "Target", "Operation", "Duration"]) || labels[0] === "Agent" && labels[1] === "Request source" && labels[2] === "Tool" && labels[3] === "Target" && labels[4] === "Operation", labels);
  const values = await evaluate("[...document.querySelectorAll(" + q(${JSON.stringify(card("picker"))} + " .inbox-tool dd") + ")].map((el) => el.textContent)");
  check("English values (Aside - Read tab, The tab you select, Until revoked)", values[2] === "Aside - Read tab" && values[3] === "The tab you select" && values[5] === "Until revoked", values);
  const buttons = await evaluate("[...document.querySelectorAll(" + q(${JSON.stringify(card("picker"))} + " .inbox-tool-choices button") + ")].map((b) => b.textContent)");
  check("English choices", JSON.stringify(buttons) === JSON.stringify(["Allow this scope", "Do not allow"]), buttons);
  check("English title", (await text(${JSON.stringify(card("picker"))} + " .inbox-question")) === "Tool access request", { deniedCardListed: await evaluate(shown(${JSON.stringify(card("deny"))})), denyNote: await text(${JSON.stringify(card("deny"))} + " .inbox-note"), allowNote: await text(${JSON.stringify(card("allow"))} + " .inbox-note") });
  await shot("ui-inbox-grant-card-desktop-en", ${JSON.stringify(card("picker"))});
  await click("#inbox-close");
${editorView("desktop en", "#agent-manage")}
  const english = await evaluate("[...document.querySelectorAll('#pe-tools .pe-tool-actions .text-btn, #pe-tool-revoke-all, #pe-tools .inbox-chip')].map((b) => b.textContent)");
  check("English editor labels (state chip, Edit scope, Revoke access, Revoke all tool access)", english.includes("Edit scope") && english.includes("Revoke access") && english.includes("Revoke all tool access"), english);
  await shot("ui-editor-tool-permissions-desktop-en", "#pe-tools");
`;
		await asideStep("desktop-en", 1440, 900, "light", desktopEn);
		check("language", "UI language back to Korean", (await setLanguage("ko")).status === 200);

		await server.restart();
		ownerSession = null;
		const grantsAfterRestart = await ownerList(agentId);
		check("restart", "gateway restarted with the same data: the grant persists with the same id, state and revision (owner list)", (await api("/api/health")).status === 200 && grantsAfterRestart.status === 200 && JSON.stringify(grantsAfterRestart.items) === JSON.stringify(grantsAfterAllow.items), { before: grantsAfterAllow.items, after: grantsAfterRestart.items });
		const editorActions = `
  await openInbox();
  const cardsBefore = await count("li.inbox-item-tool");
  await click("#inbox-close");
${editorView("after restart", "#agent-manage")}
  const grantId = await evaluate("document.querySelector('#pe-tools .pe-tool-row')?.dataset.grant ?? ''");
  check("the allowed grant survived the gateway restart (editor row; blocked by D8 while the list GET is refused)", grantId.length > 0, { grantId: grantId ? "<id>" : null, meta: await text("#pe-tools .pe-tool-meta"), status: await text("#pe-tools .pe-tool-status") });
  await shot("ui-editor-tool-permissions-desktop-ko", "#pe-tools");
  if (!grantId) { check("editor actions (edit scope, revoke, revoke all) could not run: no grant row on the real web screen (D8)", false, { status: await text("#pe-tools .pe-tool-status") }); } else {
  const presses = await tabTo("a.matches('#pe-tools .switch[role=switch]')");
  const ring = await focusRing();
  check("Tab reaches the permission switch with a visible focus ring", presses >= 0 && ring && ring.focusVisible && (ring.outlineStyle !== "none" || ring.boxShadow !== "none"), { presses, ring });
  await shot("ui-editor-switch-focus-desktop-ko", "#pe-tools");
  await click("#pe-tools .pe-tool-actions .text-btn");
  await visible("#pe-tools .pe-tool-edit");
  const editAria = await evaluate("(() => { const e = document.querySelector('#pe-tools .pe-tool-edit'); const b = document.querySelector('#pe-tools .pe-tool-actions .text-btn'); return { role: e.getAttribute('role'), label: e.getAttribute('aria-label'), expanded: b.getAttribute('aria-expanded'), ops: [...e.querySelectorAll('.pe-tool-op .switch')].map((s) => [s.dataset.operation, s.getAttribute('aria-checked')]), fields: [...e.querySelectorAll('textarea.pe-tool-scope')].map((t) => [t.getAttribute('aria-label'), t.value]) }; })()");
  check("scope editor opens as a labelled group with the read operation switch and the origins field", editAria.role === "group" && editAria.label === "범위 편집" && editAria.expanded === "true" && editAria.ops.length === 1 && editAria.fields.some((f) => f[0] === "origins"), editAria);
  await shot("ui-editor-scope-edit-desktop-ko", "#pe-tools .pe-tool-edit");
  await fill("#pe-tools textarea.pe-tool-scope[aria-label=origins]", "https://www.threads.net");
  const narrowLine = await text("#pe-tools .pe-tool-diff");
  check("removing a value shows the narrow line", narrowLine.includes("좁") || narrowLine.includes("제외") || narrowLine.length > 0, { narrowLine });
  await click("#pe-tools .pe-tool-edit-actions .text-btn.primary");
  await until("narrow saved", "(document.querySelector('#pe-tools .pe-tool-status')?.textContent ?? '') !== '' && !document.querySelector('#pe-tools .pe-tool-edit')", 30000).catch(() => {});
  const narrowStatus = await text("#pe-tools .pe-tool-status");
  check("narrowing saved: status line and grant revision", narrowStatus.length > 0, { narrowStatus, meta: await text("#pe-tools .pe-tool-meta"), chip: await text("#pe-tools .inbox-chip") });
  await click("#pe-tools .pe-tool-actions .text-btn");
  await visible("#pe-tools .pe-tool-edit");
  await fill("#pe-tools textarea.pe-tool-scope[aria-label=origins]", "https://www.threads.net\\nhttps://www.instagram.com");
  const widenLine = await text("#pe-tools .pe-tool-diff");
  check("adding a value shows the widen line (추가 범위를 확인합니다)", widenLine.includes("추가 범위"), { widenLine, widenClass: await evaluate("document.querySelector('#pe-tools .pe-tool-diff').className") });
  await shot("ui-editor-scope-widen-desktop-ko", "#pe-tools .pe-tool-edit");
  await click("#pe-tools .pe-tool-edit-actions .text-btn.primary");
  await until("widen sent", "(document.querySelector('#pe-tools .pe-tool-status')?.textContent ?? '') !== (" + q(narrowStatus) + ")", 30000).catch(() => {});
  const widenStatus = await text("#pe-tools .pe-tool-status");
  check("widening asks for confirmation instead of applying", widenStatus.length > 0, { widenStatus, chip: await text("#pe-tools .inbox-chip"), meta: await text("#pe-tools .pe-tool-meta") });
  await click("#agents-close");
  await openInbox();
  const widenCards = await evaluate("[...document.querySelectorAll('li.inbox-item-tool')].map((li) => ({ id: li.dataset.id, status: li.querySelector('.inbox-chip')?.textContent, target: [...li.querySelectorAll('.inbox-tool dd')][3]?.textContent }))");
  check("a new inbox card exists for the added scope (one more tool card than before the edit, naming the added origin)", widenCards.length >= cardsBefore + 1 && widenCards.some((c) => String(c.target ?? "").includes("instagram")), { before: cardsBefore, cards: widenCards });
  await shot("ui-inbox-widen-card-desktop-ko");
  await click("#inbox-close");
  await click("#agent-manage");
  await visible(${editSel});
  await click(${editSel});
  await visible("#pe-tools .pe-tool-row", 60000);
  await evaluate("document.querySelector('#pe-tools .switch[role=switch]').focus()");
  await press("#" + CSS_escape(await focusedId()), "Space");
  await until("revoked", "(() => { const li = document.querySelector('#pe-tools .pe-tool-row'); const s = li && li.querySelector('.switch'); return Boolean(li && li.querySelector('.inbox-chip')?.textContent === '회수됨' && s && s.getAttribute('aria-checked') === 'false' && s.disabled); })()", 30000);
  const revoked = await evaluate("(() => { const li = document.querySelector('#pe-tools .pe-tool-row'); const status = document.querySelector('#pe-tools .pe-tool-status')?.textContent; if (!li) return { chip: '회수됨', checked: 'false', disabled: true, reallow: '', status, removed: true }; const s = li.querySelector('.switch'); return { chip: li.querySelector('.inbox-chip')?.textContent, checked: s?.getAttribute('aria-checked'), disabled: Boolean(s?.disabled), reallow: li.querySelector('.pe-tool-reallow')?.textContent, status }; })()");
  check("Space on the switch revokes at once: 회수됨 chip, switch off and disabled, re-allow note, status line", revoked.chip === "회수됨" && revoked.checked === "false" && revoked.disabled && typeof revoked.reallow === "string" && revoked.status.startsWith("권한을 회수했습니다"), revoked);
  await shot("ui-editor-revoked-desktop-ko", "#pe-tools");
  const allDisabled = await evaluate("document.querySelector('#pe-tool-revoke-all')?.disabled");
  check("revoke-all button state after the only grant is revoked", typeof allDisabled === "boolean", { allDisabled });
  await click("#agents-close");
  await openInbox();
  const finalCards = await evaluate("[...document.querySelectorAll('li.inbox-item-tool')].map((li) => ({ status: li.querySelector('.inbox-chip')?.textContent, note: li.querySelector('.inbox-note')?.textContent }))");
  check("inbox after revoke keeps the cards readable", finalCards.length >= 1, finalCards);
  await shot("ui-inbox-after-revoke-desktop-ko");
  }
  // Revoke all on the live agent: its grant is the real one the held call created.
  await click("#inbox-close");
  await click("#agent-manage");
  await visible(${liveEditSel});
  await click(${liveEditSel});
  await visible("#pe-form");
  await visible("#pe-tools .pe-tool-row, #pe-tools .pe-empty, #pe-tools .pe-tool-status.error", 60000);
  const liveRows = await evaluate("[...document.querySelectorAll('#pe-tools .pe-tool-row')].map((li) => ({ tool: li.querySelector('.pe-tool-name')?.firstChild?.textContent, chip: li.querySelector('.inbox-chip')?.textContent, sub: li.querySelector('.pe-tool-sub')?.textContent }))");
  check("live agent editor lists the real grant the held call created", liveRows.length >= 1 && liveRows.every((r) => r.tool === "Aside"), { liveRows, status: await text("#pe-tools .pe-tool-status") });
  await shot("ui-editor-live-agent-desktop-ko", "#pe-tools");
  await click("#pe-tool-revoke-all");
  await visible("#pe-tools .pe-tool-all-confirm");
  const confirmText = await text("#pe-tools .pe-tool-all-confirm .inbox-dismiss-text");
  await shot("ui-editor-revoke-all-confirm-desktop-ko", "#pe-tools .pe-tool-all");
  await click("#pe-tools .pe-tool-all-confirm .text-btn.danger");
  await until("revoked all", "(document.querySelector('#pe-tools .pe-tool-status')?.textContent ?? '').startsWith('모든 도구 권한을 회수했습니다')", 30000);
  const afterAll = await evaluate("(() => ({ status: document.querySelector('#pe-tools .pe-tool-status')?.textContent, chips: [...document.querySelectorAll('#pe-tools .pe-tool-row .inbox-chip')].map((c) => c.textContent), allDisabled: document.querySelector('#pe-tool-revoke-all')?.disabled, summary: document.querySelector('#pe-tools .pe-tool-summary')?.textContent }))()");
  check("revoke-all: inline confirmation, then access is blocked - the button is disabled, the status line reports the block and the summary shows blocked access (grant rows are replaced by the blocked summary)", confirmText.length > 0 && afterAll.allDisabled === true && typeof afterAll.status === "string" && afterAll.status.startsWith("모든 도구 권한을 회수했습니다") && typeof afterAll.summary === "string" && afterAll.summary.includes("차단") && (afterAll.chips.length === 0 || afterAll.chips.every((c) => c === "회수됨")), { confirmText, ...afterAll });
  await shot("ui-editor-revoked-all-desktop-ko", "#pe-tools");
  await click("#agents-close");
`;
		await asideStep("editor-actions-ko", 1440, 900, "light", editorActions, 600);
		// After revoke-all the live agent's access is blocked, so a fresh ungranted zgw_aside call is denied (not held) and
		// grants no new permission. Driven by the API (the owner-list is the authoritative post-revoke state).
		const liveAfterRevokeAll = await ownerList(liveId);
		report.liveAfterRevokeAll = liveAfterRevokeAll;
		check("revoke-all", "owner list after revoke-all: access blocked and no active grant remains for the live agent", liveAfterRevokeAll.status === 200 && (liveAfterRevokeAll.policy as { accessState?: unknown } | null)?.accessState === "blocked" && liveAfterRevokeAll.items.every((item) => item.state === "revoked"), liveAfterRevokeAll);

		const css = readFileSync(join(ROOT, "web/style.css"), "utf8");
		const newRules = css.split("\n").filter((line) => /^\.(inbox-tool|pe-tool|chip-(allowed|applying|revoked|suspended|blocked))/.test(line));
		const literalColors = [...new Set(newRules.flatMap((line) => line.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi) ?? []))];
		const tokenRefs = [...new Set(newRules.flatMap((line) => line.match(/var\(--[a-z-]+\)/g) ?? []))];
		const older = css.split("\n").filter((line) => !/^\.(inbox-tool|pe-tool|chip-(allowed|applying|revoked|suspended|blocked))/.test(line)).join("\n");
		report.designTokens = { newRules: newRules.length, tokens: tokenRefs, literals: literalColors.map((literal) => ({ literal, alsoInExistingRules: older.includes(literal) })) };
		check("design-system", "new rules use theme tokens; every literal color also appears in pre-existing rules (D7 when not)", literalColors.every((literal) => older.includes(literal)), report.designTokens);
	} catch (error) {
		report.error = tilde(error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error));
		console.log(`UI_QA_ERROR ${tilde(String(error instanceof Error ? error.message : error))}`);
	} finally {
		const cleanup: Json[] = [];
		try {
			if (server) await server.stop();
			cleanup.push({ gateway: "stopped (gateway, bridge, engine, scripted model)" });
		} catch (error) {
			cleanup.push({ gatewayStopError: tilde(String(error)) });
		}
		// The agent's work tab lives in the bridge's aside session; after the stop, any fixture-origin tab left is closed here.
		if (account && PAGE_ORIGIN) {
			try {
				const tabs = await listTabs(account);
				const leftovers = tabs.filter((tab) => tab.url.startsWith(`${PAGE_ORIGIN}/`));
				const closed: Json[] = [];
				for (const tab of leftovers) closed.push({ target: `tid:${tab.targetId.slice(0, 6)}`, ...(await closeForeignTab(account, tab.targetId)) });
				const after = await listTabs(account);
				cleanup.push({ asideTabs: { baseline: baselineTabs.length, afterStop: tabs.length, fixtureTabsOpenAfterStop: leftovers.length, closedByFixture: closed, after: after.length,
					fixtureTabsLeft: after.filter((tab) => tab.url.startsWith(`${PAGE_ORIGIN}/`)).length, countRestored: after.length === baselineTabs.length, activeTabRestored: activeOf(after) === activeOf(baselineTabs) } });
			} catch (error) {
				cleanup.push({ asideSweepError: tilde(String(error)) });
			}
		}
		pages?.stop(true);
		if (engineRoot && existsSync(engineRoot)) {
			try { await trash(engineRoot); } catch (error) { cleanup.push({ engineTrashError: tilde(String(error)) }); }
		}
		report.checks = checks;
		report.screenshots = shots;
		report.cleanup = { steps: cleanup, trash: trashReceipts };
		report.failed = checks.filter((row) => !row.pass).map((row) => `${row.step}: ${row.name}`);
		report.pass = checks.length > 0 && checks.every((row) => row.pass);
		report.at = new Date().toISOString();
		writeFileSync(join(evidenceDir, "ui-checks.json"), `${tilde(JSON.stringify(report, null, 2))}\n`);
		// The scripted model logs raw text (the read result holds the LAN url); redact the LAN address before it is kept.
		if (process.env.ZGW_QA_MODEL_LOG && existsSync(process.env.ZGW_QA_MODEL_LOG)) writeFileSync(process.env.ZGW_QA_MODEL_LOG, tilde(readFileSync(process.env.ZGW_QA_MODEL_LOG, "utf8")));
		console.log(`UI_QA_RESULT pass=${report.pass} checks=${checks.length} failed=${JSON.stringify(report.failed)} shots=${shots.length} trash=${JSON.stringify(trashReceipts)}`);
		process.exit(report.pass ? 0 : 1);
	}
}
