/**
 * Work f93e1399: end-to-end acceptance of the agent tool request flow (.omo/evidence/agent-tool-request-f93e1399/e2e-brief.md),
 * driven through the Aside CLI REPL (browser order rank 1) against an isolated gateway whose engine is built from the patch
 * manifest into a temp home and whose model is the scripted local server in this file (no paid model).
 *
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
 *     SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test/fixtures/agent-tool-request-web-qa.ts <evidence-dir>
 *
 * Agents: NEW (managed, zero grants), LEGACY (its agent_permission_epochs row is deleted in the isolated DB while the gateway
 * is stopped, so it is a pre-294 agent) and SEARCH (managed, used for the editor search and the owner add). The brief rows
 * 1-10 are checked with evidence; done-claim.json maps every row to PASS/FAIL. Local acceptance only; not part of test:all.
 *
 * The scripted model keys on the last user message. `ZGW_OPEN <token>` opens `<fixture origin>/tab/<token>`: the fixture
 * page is on a LAN origin (loopback is a protected target), passed out-of-band (env) so the user prompt carries no internal
 * address that the gateway's message security check would hold.
 */
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, networkInterfaces } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

type Json = Record<string, unknown>;
type ChatMessage = { role: string; content?: unknown; tool_call_id?: string };

function messageText(message: ChatMessage | undefined): string {
	if (typeof message?.content === "string") return message.content;
	if (!Array.isArray(message?.content)) return "";
	return message.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n");
}

/** The agent marker each agent's role text carries; the model log names the agent of every request with it. */
const MARKERS = ["QA-AGENT-NEW", "QA-AGENT-LEGACY", "QA-AGENT-SEARCH"] as const;

function scriptedModelServer(): void {
	const port = Number(process.env.FAKE_MODEL_PORT);
	const log = process.env.ZGW_QA_MODEL_LOG;
	const origin = process.env.ZGW_QA_PAGE_ORIGIN ?? "";
	const chunk = (delta: Json, finish: string | null) => `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
	const usage = `data: ${JSON.stringify({ id: "fake", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\n`;
	const sse = (body: string) => new Response(`${body}${usage}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
	let calls = 0;
	Bun.serve({
		hostname: "127.0.0.1", port,
		async fetch(request) {
			const url = new URL(request.url);
			if (url.pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
			const body = (await request.json().catch(() => ({}))) as { messages?: ChatMessage[]; tools?: { function?: { name?: string } }[]; tool_choice?: string };
			const messages = body.messages ?? [];
			const tools = (body.tools ?? []).flatMap((tool) => tool.function?.name ?? []);
			// The agent prompt arrives as a system or developer message depending on the provider adapter.
			const system = messages.filter((m) => m.role === "system" || m.role === "developer").map(messageText).join("\n");
			const agent = MARKERS.find((marker) => system.includes(marker)) ?? null;
			const last = messages.at(-1);
			const lastText = messageText(last);
			const call = (name: string, args: Json) => sse(chunk({ role: "assistant", tool_calls: [{ index: 0, id: `call_${name}_${++calls}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }, null) + chunk({}, "tool_calls"));
			const say = (text: string) => sse(chunk({ role: "assistant", content: text }, null) + chunk({}, "stop"));
			const pending = (text: string) => /permission_pending|action_confirmation_pending/.test(text);
			let kind = "other";
			let response: Response;
			if (body.tool_choice === "none") { kind = "summary"; response = say("<summary>Continue the fixture.</summary>"); }
			else if (last?.role === "tool") {
				kind = pending(lastText) ? "tool_result:held" : "tool_result";
				response = say(pending(lastText) ? `HELD ${lastText.slice(0, 200)}` : `DONE ${lastText.slice(0, 300)}`);
			} else if (last?.role === "user" && lastText.startsWith("[agent_tool_permission]")) {
				// The managed continuation after an allow: its payload carries the result of the stored call.
				let result = lastText;
				try {
					const payload = JSON.parse(lastText.slice(lastText.indexOf("{"))) as { result?: unknown };
					const value = payload.result as { content?: { type?: string; text?: string }[] } | string | undefined;
					result = typeof value === "string" ? value
						: Array.isArray(value?.content) ? value.content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n")
						: JSON.stringify(value ?? null);
				} catch { /* the raw text stays */ }
				kind = pending(result) ? "continuation:held" : "continuation";
				response = say(pending(result) ? `HELD ${result.slice(0, 200)}` : `DONE ${result.slice(0, 300)}`);
			} else if (last?.role === "user" && /ZGW_OPEN\s+([A-Za-z0-9-]+)/.test(lastText) && tools.includes("zgw_aside")) {
				const token = /ZGW_OPEN\s+([A-Za-z0-9-]+)/.exec(lastText)![1];
				kind = "open";
				response = call("zgw_aside", { operation: "open_owned", url: `${origin}/tab/${token}` });
			} else if (last?.role === "user" && /ZGW_REQUEST\s+web_search\s+search/.test(lastText) && tools.includes("zgw_tool_request")) {
				kind = "request";
				response = call("zgw_tool_request", { tool: "web_search", operation: "search" });
			} else if (last?.role === "user" && lastText.includes("ZGW_READ") && tools.includes("read")) {
				kind = "read";
				response = call("read", { path: "notes/qa-read.md" });
			} else {
				response = say("OK from the fake model.");
			}
			if (log) appendFileSync(log, `${JSON.stringify({ at: new Date().toISOString(), agent, kind, tools, last: lastText.slice(0, 600) })}\n`);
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
	const { Database } = await import("bun:sqlite");
	const { startInboxServer, connectInboxSocket } = await import("./inbox-server.ts");

	const evidenceDir = resolve(process.argv[2] ?? ".omo/evidence/agent-tool-request-f93e1399/e2e");
	mkdirSync(evidenceDir, { recursive: true });
	const ROOT = new URL("../../", import.meta.url).pathname;
	const HOME = homedir();
	const ASIDE = join(HOME, ".local/bin/aside");
	const LAN = (() => {
		for (const list of Object.values(networkInterfaces())) for (const entry of list ?? []) { const { family, internal: loopbackOnly, address } = entry; if (family === "IPv4" && !loopbackOnly) return address; }
		throw new Error("lan_ip_unavailable");
	})();
	const tilde = (text: string) => {
		let out = text.replaceAll(HOME, "~").replaceAll(LAN, "<lan-host>").replace(/\/private\/var\/folders\/[^/]+\/[^/]+\/T/g, "$TMPDIR").replace(/\/var\/folders\/[^/]+\/[^/]+\/T/g, "$TMPDIR");
		for (const name of [process.env.USER, process.env.LOGNAME]) if (name) out = out.replaceAll(name, "<user>");
		return out;
	};
	/** ~/.zigmini to depth 2 (heavy-slots excepted): the run must add nothing there. */
	const zigminiListing = (): string[] => {
		const base = join(HOME, ".zigmini");
		const out: string[] = [];
		const walk = (dir: string, rel: string, depth: number) => {
			let entries: string[] = [];
			try { entries = readdirSync(dir); } catch { return; }
			for (const name of entries) {
				if (depth === 0 && name === "heavy-slots") continue;
				const path = rel ? `${rel}/${name}` : name;
				out.push(path);
				if (depth < 1) walk(join(dir, name), path, depth + 1);
			}
		};
		walk(base, "", 0);
		return out.sort();
	};
	const zigminiBefore = zigminiListing();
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
	const report: Json = { task: "f93e1399: agent tool request flow, end-to-end acceptance (e2e-brief.md rows 1-10)", browser: { rank: 1, engine: "Aside official CLI (aside repl)", reason: "rank 1 reachable; no lower rank used" } };
	let server: Awaited<ReturnType<typeof startInboxServer>> | null = null;
	// The isolated gateway home (ZIGMINI_HOME of the test gateway); the LEGACY read file is written under its agents/.
	let gatewayHome = "";
	let engineRoot: string | null = null;
	let pages: ReturnType<typeof Bun.serve> | null = null;
	let PAGE_ORIGIN = "";
	let account = "";
	let baselineTabs: TabView[] = [];
	const modelLogPath = join(evidenceDir, "model-requests.jsonl");
	try {
		const free = Number(/\s(\d+)\s+\d+%/.exec(Bun.spawnSync(["df", "-g", HOME]).stdout.toString().split("\n")[1] ?? "")?.[1] ?? "0");
		if (free < 15) throw new Error(`disk_free_below_15GiB:${free}`);
		if (!existsSync(ASIDE)) throw new Error("aside_cli_unavailable: ~/.local/bin/aside is missing");
		account = await asideAccountId();
		baselineTabs = await listTabs(account);
		report.preflight = { asideBin: "~/.local/bin/aside", account: "<account>", userTabs: baselineTabs.length, lanOrigin: "<lan-host>:<port> (non-loopback fixture page server)" };
		const NONCE = randomBytes(3).toString("hex");
		const tokens = { n: `n-${NONCE}`, l: `l-${NONCE}`, s: `s-${NONCE}` };
		const pageGets = new Map<string, number>();
		pages = Bun.serve({ hostname: LAN, port: 0, fetch(request) {
			const url = new URL(request.url);
			const tab = /^\/tab\/([A-Za-z0-9-]+)$/.exec(url.pathname);
			if (!tab) return new Response("not found", { status: 404 });
			pageGets.set(tab[1]!, (pageGets.get(tab[1]!) ?? 0) + 1);
			return new Response(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>요청 흐름 시험 ${tab[1]}</title></head><body><h1>요청 흐름 시험 페이지</h1><p>식별자 ${tab[1]}</p></body></html>`, { headers: { "content-type": "text/html; charset=utf-8" } });
		} });
		PAGE_ORIGIN = `http://${LAN}:${pages.port}`;
		const gets = (token: string) => pageGets.get(token) ?? 0;

		engineRoot = mkdtempSync("/tmp/zgw-f93-engine-");
		const omoDir = join(engineRoot, "home", "omo");
		mkdirSync(omoDir, { recursive: true });
		const started = performance.now();
		const stock = await installStock("5.1.51", omoDir);
		const target = buildPatched("5.1.51", omoDir);
		const manifestPath = join(ROOT, "host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json");
		const manifest = manifestOf("5.1.51");
		const omoBin = candidateExecutable(join(omoDir, target));
		report.engine = { stock, built: target, manifestRevision: manifest?.revision ?? null, patches: manifest?.patches.length ?? 0,
			manifestSha256: createHash("sha256").update(readFileSync(manifestPath)).digest("hex"), buildMs: Math.round(performance.now() - started), home: "<engine-temp>/home (temp, trashed at the end)" };
		check("setup", "engine built from the patch manifest into a temp home", target.startsWith("5.1.51-zgw.") && typeof manifest?.revision === "number", report.engine);

		process.env.ZGW_QA_MODEL_LOG = modelLogPath;
		writeFileSync(modelLogPath, "");
		process.env.ZGW_QA_PAGE_ORIGIN = PAGE_ORIGIN;
		// The production preset: `zigmini setup` writes full-access (docs/operator.md), so a legacy session runs like the operator's.
		server = await startInboxServer({ omoBin, modelFixture: import.meta.path, cleanupRoot: trash, env: { ZGW_OMO_PERMISSION_PRESET: "full-access" }, prepare: (harness) => {
			gatewayHome = harness.home;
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
		const ownerHeaders = async () => {
			if (!ownerSession) {
				const issued = await fetch(`${WEB}/api/agent-tool-client`, { method: "POST", headers: { origin: WEB, "x-zigmini-agent-tool-client": "1" }, signal: AbortSignal.timeout(10_000) });
				const body = (await issued.json()) as { pageNonce?: string };
				ownerSession = { cookie: (issued.headers.get("set-cookie") ?? "").split(";")[0] ?? "", nonce: String(body.pageNonce ?? "") };
			}
			return { origin: WEB, cookie: ownerSession.cookie, "x-zigmini-agent-tool-client": "1", "x-zigmini-page-nonce": ownerSession.nonce, "x-zigmini-features": "agent-tool-permissions-v1" };
		};
		const ownerFetch = async (path: string, init: { method?: string; body?: unknown } = {}) => {
			const response = await fetch(`${WEB}${path}`, { method: init.method ?? "GET", headers: { ...(await ownerHeaders()), ...(init.body === undefined ? {} : { "content-type": "application/json" }) },
				...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }), signal: AbortSignal.timeout(15_000) });
			return { status: response.status, body: (await response.json().catch(() => null)) as Json | null };
		};
		const ownerList = async (agent: string) => {
			const { status, body } = await ownerFetch(`/api/agents/${encodeURIComponent(agent)}/tool-permissions`);
			const page = body as { items?: Json[]; policy?: Json } | null;
			return { status, items: (page?.items ?? []).map((item) => ({ id: String(item.id), state: item.state, tool: (item.toolKey as Json | undefined)?.originalName, operations: item.operations })), policy: page?.policy ?? null };
		};
		const catalogMode = async (agent: string) => { const r = await ownerFetch(`/api/agents/${encodeURIComponent(agent)}/tool-permissions/catalog`); return { status: r.status, mode: r.body?.mode ?? null }; };
		check("setup", "isolated gateway up with the built engine and the scripted model", (await api("/api/health")).status === 200, { web: "127.0.0.1:<port>", language: (await setLanguage("ko")).status });

		const createAgent = async (name: string, marker: string) => {
			const created = await api("/api/agents", { method: "POST", body: JSON.stringify({ source: `---\nname: ${name}\ndescription: f93e1399 요청 흐름 시험용\n---\n${marker} 요청 흐름 시험용 에이전트입니다.\n` }) });
			const id = String(created.body?.id ?? "");
			const conv = id ? String((await api(`/api/agents/${encodeURIComponent(id)}`)).body?.convId ?? "") : "";
			if (created.status !== 201 || !id || !conv) throw new Error(`agent_create_failed:${name}:${created.status}`);
			return { id, conv, name };
		};
		const NEW = await createAgent("새 요청 에이전트", "QA-AGENT-NEW");
		const LEGACY = await createAgent("기존 요청 에이전트", "QA-AGENT-LEGACY");
		const SEARCH = await createAgent("검색 추가 에이전트", "QA-AGENT-SEARCH");
		check("setup", "three agents created through POST /api/agents", true, { agents: 3 });
		// LEGACY: delete its epochs row in the ISOLATED test DB while the gateway is stopped, so it is a pre-294 agent.
		let deleted = -1;
		await server.restart(async () => {
			const db = new Database(join(server!.dataDir, "gateway.sqlite"));
			try { deleted = db.query("DELETE FROM agent_permission_epochs WHERE agent_id = ?").run(LEGACY.id).changes; } finally { db.close(); }
		});
		ownerSession = null;
		const modes = { NEW: await catalogMode(NEW.id), LEGACY: await catalogMode(LEGACY.id), SEARCH: await catalogMode(SEARCH.id) };
		check("setup", "NEW and SEARCH are managed; LEGACY is legacy after its epochs row was deleted in the isolated DB", deleted === 1 && modes.NEW.mode === "managed" && modes.SEARCH.mode === "managed" && modes.LEGACY.mode === "legacy", { deleted, modes });

		// ---- live helpers ----
		let sock = await connectInboxSocket(`${WEB.replace("http", "ws")}/ws`);
		const hello = async () => {
			await sock.wait((event) => (event as { type?: string }).type === "state.snapshot", 0, 15_000).catch(() => null);
			sock.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", visible: true } }));
			await sock.wait((event) => (event as { type?: string }).type === "state.snapshot", sock.events.length, 15_000).catch(() => null);
		};
		await hello();
		const send = (conv: string, text: string) => sock.socket.send(JSON.stringify({ type: "input.text", conv, data: { text, submissionId: crypto.randomUUID() } }));
		const finals = (conv: string, after = 0) => sock.events.slice(after).filter((event) => (event as { type?: string }).type === "message.final" && (event as { conv?: string }).conv === conv)
			.map((event) => String(((event as { data?: { text?: unknown } }).data?.text) ?? ""));
		const waitFinal = async (conv: string, after: number, re: RegExp, ms: number) => {
			const event = await sock.wait((e) => (e as { type?: string }).type === "message.final" && (e as { conv?: string }).conv === conv && re.test(String(((e as { data?: { text?: unknown } }).data?.text) ?? "")), after, ms).catch(() => null);
			return event ? String(((event as { data?: { text?: unknown } }).data?.text) ?? "") : null;
		};
		interface Card { readonly id: string; readonly revision: number; readonly purpose: string; readonly agentId: string; readonly operation: string; readonly tool: string; readonly proposalDigest: string }
		const openCards = async (): Promise<Card[]> => {
			const list = ((await api("/api/decisions?limit=200")).body?.decisions ?? []) as { id: string; revision: number; status: string; payload?: Json }[];
			return list.filter((d) => d.status === "pending" && typeof d.payload?.purpose === "string" && String(d.payload.purpose).startsWith("agent_tool_"))
				.map((d) => ({ id: d.id, revision: d.revision, purpose: String(d.payload!.purpose), agentId: String(d.payload!.agentId ?? ""), operation: String(d.payload!.operation ?? ""),
					tool: String((d.payload!.toolKey as Json | undefined)?.originalName ?? ""), proposalDigest: String(d.payload!.proposalDigest ?? "") }));
		};
		const grantCards = async (agentId: string) => (await openCards()).filter((card) => card.purpose === "agent_tool_grant" && card.agentId === agentId);
		const waitCard = async (predicate: (card: Card) => boolean, ms: number): Promise<Card | null> => {
			const startedAt = Date.now();
			for (;;) {
				const card = (await openCards()).find(predicate);
				if (card) return card;
				if (Date.now() - startedAt > ms) return null;
				await Bun.sleep(1000);
			}
		};
		const ownerAllow = async (card: Card) => {
			const response = await fetch(`${WEB}/api/decisions/${encodeURIComponent(card.id)}/answer`, { method: "POST", headers: { ...(await ownerHeaders()), "content-type": "application/json" },
				body: JSON.stringify({ expectedRevision: card.revision, submissionId: crypto.randomUUID(), mode: "answer", response: { toolGrant: { choice: "allow", proposalDigest: card.proposalDigest } } }), signal: AbortSignal.timeout(15_000) });
			return response.status;
		};
		const modelLog = () => readFileSync(modelLogPath, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as { agent: string | null; kind: string; tools: string[]; last: string });
		const continuations = (marker: string) => modelLog().filter((row) => row.agent === marker && row.kind.startsWith("continuation")).length;
		const settle = (ms: number) => Bun.sleep(ms);

		// ---- Aside REPL step (rank 1) ----
		const stepFile = (label: string) => join(evidenceDir, `step-${label}.txt`);
		async function asideStep(label: string, width: number, height: number, body: string, alarmSeconds = 240): Promise<boolean> {
			const script = `
const WEB = ${JSON.stringify(WEB)};
let tab = null, reference = null, owned = null;
const check = (name, pass, detail) => { const row = { name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }; console.log("CHECK " + JSON.stringify(row)); };
const evaluate = (code) => owned.evaluate(code);
const q = (s) => JSON.stringify(s);
const text = (s) => evaluate("(document.querySelector(" + q(s) + ")?.textContent ?? '').trim()");
const count = (s) => evaluate("document.querySelectorAll(" + q(s) + ").length");
const shown = (s) => "(() => { const e = document.querySelector(" + q(s) + "); return Boolean(e && !e.hidden && e.getClientRects().length); })()";
const until = async (name, expression, timeout = 60000) => { const started = Date.now(); for (;;) { const ready = await evaluate("new Promise((resolve) => { const ready = () => Boolean(" + expression + "); if (ready()) return resolve(true); const o = new MutationObserver(() => { if (ready()) { o.disconnect(); clearTimeout(t); resolve(true); } }); o.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); const t = setTimeout(() => { o.disconnect(); resolve(false); }, 4000); })"); if (ready) return true; if (Date.now() - started > timeout) throw Error("timeout: " + name); } };
const visible = (s, timeout) => until("visible " + s, shown(s), timeout);
const click = (s) => owned.locator(s).first().click();
const fill = (s, v) => owned.locator(s).first().fill(v);
const MASK_LAN = ${JSON.stringify(PAGE_ORIGIN)}, MASKED = "http://<lan-host>:<port>";
const maskOn = "(() => { const LAN = " + q(MASK_LAN) + ", M = " + q(MASKED) + ", list = []; window.__zgwMask = list;" +
  " for (const b of document.querySelectorAll('.inbox-tool-target')) { const u = b.querySelector('.inbox-tool-target-url'); const own = (u?.textContent ?? '').startsWith(LAN + '/'); const t = b.firstChild && b.firstChild.nodeType === 3 ? b.firstChild : null; if (t) { list.push([t, t.textContent]); if (!own) t.textContent = '<user tab>'; } if (u) { list.push([u, u.textContent]); u.textContent = own ? u.textContent.replaceAll(LAN, M) : '<user tab url>'; } }" +
  " for (const el of document.querySelectorAll('.inbox-tool dd, .pe-tool-sub, .msg-text, .approval-detail, .inbox-note')) { if (el.textContent.includes(LAN)) { list.push([el, el.innerHTML]); el.textContent = el.textContent.replaceAll(LAN, M); } } return list.length; })()";
const maskOff = "(() => { for (const [n, s] of (window.__zgwMask ?? [])) { if (n.nodeType === 3) n.textContent = s; else n.innerHTML = s; } window.__zgwMask = []; })()";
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
const findCard = async (sel) => { for (let i = 0; i < 10; i++) { if (await evaluate(shown(sel))) return true; if (await evaluate(shown("#inbox-more"))) await click("#inbox-more"); else break; await until("inbox list grows", "true", 1000).catch(() => {}); } return Boolean(await evaluate(shown(sel))); };
const openEditor = async (agentId, opener) => { await visible(opener); await click(opener); const sel = '#pe-agent-list li[data-agent="' + agentId + '"] [data-act=edit]'; await visible(sel); await click(sel); await visible("#pe-form"); await visible("#pe-tools .pe-tool-row, #pe-tools .pe-empty, #pe-tools .pe-tool-status.error, #pe-tool-search", 60000); };
const searchRows = () => evaluate("[...document.querySelectorAll('#pe-tool-search-results li.pe-tool-result')].map((li) => ({ tool: li.dataset.tool, operation: li.dataset.operation, name: li.querySelector('.pe-tool-name')?.firstChild?.textContent ?? '', sub: li.querySelector('.pe-tool-sub')?.textContent ?? '', allowed: li.querySelector('.chip-allowed')?.textContent ?? null, add: li.querySelector('.pe-tool-add')?.textContent ?? null }))");
const typeSearch = async (value) => { await fill("#pe-tool-search", value); await until("search results for " + value, "document.querySelectorAll('#pe-tool-search-results li.pe-tool-result').length > 0 || document.querySelector('#pe-tool-search-results .pe-tool-search-empty') || document.querySelector('#pe-tool-search-results .pe-tool-status.error')", 30000); return searchRows(); };
try {
  tab = await openTab(WEB + "/api/health"); owned = page;
  await evaluate("localStorage.setItem('zgw.tour.done', '1')");
  await owned.emulate({ viewport: { width: ${width}, height: ${height} }, isMobile: ${width < 500}, hasTouch: ${width < 500}, deviceScaleFactor: 1 });
  await owned.goto(WEB);
  await visible("#composer");
  check("viewport ${label}", JSON.stringify(await evaluate("[innerWidth, innerHeight]")) === JSON.stringify([${width}, ${height}]));
${body}
} catch (error) { console.log("STEP_ERROR " + JSON.stringify({ message: error?.message ?? String(error), stack: String(error?.stack ?? "").split("\\n").slice(0, 5) })); }
finally {
  try {
    if (owned) {
      await owned.emulate(null);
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
			const transcript: string[] = [];
			let stepOk = true;
			const [, rowOf] = /^(row\d+)/.exec(label) ?? [null, "ui"];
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
						checks.push({ step: rowOf!, ...row, name: `[${label}] ${row.name}` });
						if (!row.pass) stepOk = false;
					}
				}
			}
			writeFileSync(stepFile(label), tilde(`attempts=${attempts}\n${transcript.join("\n")}\n${stderr}`));
			const restored = checks.some((row) => row.name === `[${label}] viewport restored ${label}` && row.pass);
			const errored = exit !== 0 || stdout.includes("STEP_ERROR ");
			check(rowOf!, `Aside step ${label} completed, its tab closed, viewport restored`, !errored && restored, { exit, attempts, error: errored ? tilde(stdout.split("\n").find((line) => line.startsWith("STEP_ERROR ")) ?? stderr.trim().split("\n").at(-1) ?? "").slice(0, 400) : null });
			return stepOk && !errored && restored;
		}
		const cardSel = (id: string) => `li.inbox-item-tool[data-id="${id}"]`;
		const cardValues = (sel: string) => `await evaluate("[...document.querySelectorAll(" + q(${JSON.stringify(`${sel} .inbox-tool:not(.inbox-tool-migration-facts) > dd`)}) + ")].map((el) => el.textContent)")`;

		// ---- Row 1 + 2 + 3: NEW agent, first ZGW_OPEN ----
		const firstOf = (marker: string) => modelLog().find((row) => row.agent === marker && row.kind !== "summary") ?? null;
		let mark = sock.events.length;
		send(NEW.conv, `ZGW_OPEN ${tokens.n} 작업 탭으로 시험 페이지를 열어 주세요.`);
		const newCard = await waitCard((card) => card.purpose === "agent_tool_grant" && card.agentId === NEW.id && card.tool === "zgw_aside" && card.operation === "open_owned", 120_000);
		await waitFinal(NEW.conv, mark, /HELD/, 60_000);
		const firstNew = firstOf("QA-AGENT-NEW");
		check("row1", "NEW: the first model request lists zgw_aside and zgw_tool_request", Boolean(firstNew && firstNew.tools.includes("zgw_aside") && firstNew.tools.includes("zgw_tool_request")), { tools: firstNew?.tools ?? null });
		const newPending = await grantCards(NEW.id);
		check("row2", "ZGW_OPEN on NEW makes exactly one pending agent_tool_grant card (zgw_aside open_owned) and the page is not fetched yet", newCard !== null && newPending.length === 1 && gets(tokens.n) === 0, { pending: newPending.map((c) => ({ tool: c.tool, operation: c.operation })), pageGets: gets(tokens.n) });
		if (!newCard) throw new Error("new_card_missing");
		const continuationsBefore = continuations("QA-AGENT-NEW");
		mark = sock.events.length;
		const NSEL = cardSel(newCard.id);
		await asideStep("row2-new-card-ko", 1440, 900, `
  await openInbox();
  check("the NEW agent's grant card is on the real inbox screen", await findCard(${JSON.stringify(NSEL)}));
  const values = ${cardValues(NSEL)};
  check("the card names the tool readably: Aside 브라우저 제어 and 작업 탭 열기 (agent 새 요청 에이전트)", String(values[0]) === "새 요청 에이전트" && String(values[2]).includes("Aside 브라우저 제어") && String(values[2]).includes("작업 탭 열기"), { values: values.map((v) => String(v).replaceAll(MASK_LAN, MASKED)) });
  await shot("new-agent-grant-card-desktop-ko", ${JSON.stringify(NSEL)});
  await click(${JSON.stringify(NSEL)} + " .inbox-tool-choices button[data-choice=allow]");
  await until("allow resolved", "!document.querySelector(" + q(${JSON.stringify(NSEL)}) + ") || /허용했습니다/.test(document.querySelector(" + q(${JSON.stringify(NSEL)}) + ")?.textContent ?? '')", 40000);
  check("the real allow button answered the card", true);
`);
		const done1 = await waitFinal(NEW.conv, mark, /DONE/, 120_000);
		await settle(3000);
		check("row3", "after the screen allow the page was fetched exactly once, one continuation ran and the answer contains DONE", gets(tokens.n) === 1 && continuations("QA-AGENT-NEW") - continuationsBefore === 1 && done1 !== null, { pageGets: gets(tokens.n), continuations: continuations("QA-AGENT-NEW") - continuationsBefore, answer: done1 ? tilde(done1).slice(0, 160) : null });
		const newGrants = await ownerList(NEW.id);
		check("row3", "the allow created one active zgw_aside grant with open_owned", newGrants.items.filter((i) => i.state === "active").length === 1 && newGrants.items[0]?.tool === "zgw_aside", newGrants.items);

		// ---- Row 4: second ZGW_OPEN runs without a new card ----
		mark = sock.events.length;
		send(NEW.conv, `ZGW_OPEN ${tokens.n} 같은 페이지를 한 번 더 열어 주세요.`);
		const done2 = await waitFinal(NEW.conv, mark, /DONE|HELD/, 120_000);
		await settle(3000);
		const afterSecond = await grantCards(NEW.id);
		check("row4", "a second ZGW_OPEN makes no new card and the page is fetched again once (count 2)", afterSecond.length === 0 && gets(tokens.n) === 2 && done2 !== null && done2.startsWith("DONE"), { pending: afterSecond.length, pageGets: gets(tokens.n), answer: done2 ? tilde(done2).slice(0, 120) : null });

		// ---- Row 5: editor row with the readable name; revoke on the real screen; a third ZGW_OPEN makes one new card ----
		await asideStep("row5-editor-ko", 1440, 900, `
  await openEditor(${JSON.stringify(NEW.id)}, "#agent-manage");
  await visible("#pe-tools .pe-tool-row", 60000);
  const rows = await evaluate("[...document.querySelectorAll('#pe-tools .pe-tool-row')].map((li) => ({ tool: li.querySelector('.pe-tool-name')?.firstChild?.textContent, internal: li.querySelector('.pe-tool-name .tool-internal-name')?.textContent ?? '', sub: li.querySelector('.pe-tool-sub')?.textContent, chip: li.querySelector('.inbox-chip')?.textContent, switch: li.querySelector('.switch')?.getAttribute('aria-checked') }))");
  check("Tool permissions lists the grant row with the readable name Aside 브라우저 제어 (switch on)", rows.length === 1 && rows[0].tool === "Aside 브라우저 제어" && rows[0].switch === "true", rows);
  await shot("editor-tool-permissions-desktop-ko", "#pe-tools");
  await evaluate("document.querySelector('#pe-tools .pe-tool-row .switch[role=switch]').click()");
  await until("revoked", "(() => { const li = document.querySelector('#pe-tools .pe-tool-row'); return !li || li.querySelector('.inbox-chip')?.textContent === '회수됨'; })()", 30000);
  check("the switch revoked the grant on the real screen (회수됨)", true, { status: await text("#pe-tools .pe-tool-status") });
  await shot("editor-tool-permissions-revoked-desktop-ko", "#pe-tools");
  await click("#agents-close");
`);
		const revoked = await ownerList(NEW.id);
		check("row5", "after the screen revoke the NEW agent has no active grant", revoked.items.every((item) => item.state !== "active"), revoked.items);
		await settle(2000);
		mark = sock.events.length;
		send(NEW.conv, `ZGW_OPEN ${tokens.n} 회수 뒤 다시 열어 주세요.`);
		const thirdCard = await waitCard((card) => card.purpose === "agent_tool_grant" && card.agentId === NEW.id && card.operation === "open_owned" && card.id !== newCard.id, 120_000);
		await waitFinal(NEW.conv, mark, /HELD|DONE/, 60_000);
		await settle(2000);
		const afterThird = await grantCards(NEW.id);
		check("row5", "after the revoke a third ZGW_OPEN makes exactly one new card and the page is not fetched (count stays 2)", thirdCard !== null && afterThird.length === 1 && gets(tokens.n) === 2, { pending: afterThird.length, pageGets: gets(tokens.n) });

		// ---- Row 7 (card part): ZGW_REQUEST web_search search ----
		mark = sock.events.length;
		const markRequest = mark;
		send(NEW.conv, "ZGW_REQUEST web_search search 웹 검색 권한을 요청해 주세요.");
		const webCard = await waitCard((card) => card.purpose === "agent_tool_grant" && card.agentId === NEW.id && card.tool === "web_search", 120_000);
		await waitFinal(NEW.conv, markRequest, /HELD|DONE/, 60_000);
		const webCards = (await grantCards(NEW.id)).filter((card) => card.tool === "web_search");
		check("row7", "zgw_tool_request makes exactly one agent_tool_grant card for web_search search", webCard !== null && webCards.length === 1 && webCard.operation === "search", webCards.map((c) => ({ tool: c.tool, operation: c.operation })));

		// ---- Row 1 (LEGACY) + Row 6: LEGACY ZGW_OPEN, allow, ZGW_READ without a card ----
		mark = sock.events.length;
		send(LEGACY.conv, `ZGW_OPEN ${tokens.l} 작업 탭으로 시험 페이지를 열어 주세요.`);
		const legacyCard = await waitCard((card) => card.purpose === "agent_tool_grant" && card.agentId === LEGACY.id && card.tool === "zgw_aside" && card.operation === "open_owned", 120_000);
		await waitFinal(LEGACY.conv, mark, /HELD|DONE/, 60_000);
		const firstLegacy = firstOf("QA-AGENT-LEGACY");
		check("row1", "LEGACY: the first model request lists zgw_aside and zgw_tool_request", Boolean(firstLegacy && firstLegacy.tools.includes("zgw_aside") && firstLegacy.tools.includes("zgw_tool_request")), { tools: firstLegacy?.tools ?? null });
		if (!legacyCard) throw new Error("legacy_card_missing");
		mark = sock.events.length;
		const legacyAllow = await ownerAllow(legacyCard);
		const doneLegacy = await waitFinal(LEGACY.conv, mark, /DONE/, 120_000);
		await settle(2000);
		check("row6", "LEGACY: the zgw_aside open_owned card is allowed (owner route) and the work tab opens once", legacyAllow === 200 && doneLegacy !== null && gets(tokens.l) === 1, { status: legacyAllow, pageGets: gets(tokens.l), answer: doneLegacy ? tilde(doneLegacy).slice(0, 120) : null });
		const legacyCardsBeforeRead = (await openCards()).filter((card) => card.agentId === LEGACY.id && card.purpose !== "agent_tool_migration").map((card) => card.id);
		mark = sock.events.length;
		const readNonce = `QA-READ-${randomBytes(6).toString("hex")}`;
		const readFile = join(gatewayHome, "agents", LEGACY.id, "knowledge", "notes", "qa-read.md");
		mkdirSync(dirname(readFile), { recursive: true });
		writeFileSync(readFile, `${readNonce}\n`);
		send(LEGACY.conv, "ZGW_READ notes/qa-read.md 를 읽어 주세요.");
		const doneRead = await waitFinal(LEGACY.conv, mark, /DONE|HELD/, 120_000);
		await settle(2000);
		const legacyCardsAfterRead = (await openCards()).filter((card) => card.agentId === LEGACY.id && card.purpose !== "agent_tool_migration").map((card) => card.id);
		const readResult = modelLog().filter((row) => row.agent === "QA-AGENT-LEGACY" && row.kind.startsWith("tool_result")).at(-1) ?? null;
		const legacyMode = await catalogMode(LEGACY.id);
		check("row6", "LEGACY: ZGW_READ runs read with no card (the result reaches the model and is not held)", doneRead !== null && doneRead.startsWith("DONE") && JSON.stringify(legacyCardsAfterRead) === JSON.stringify(legacyCardsBeforeRead) && readResult?.kind === "tool_result" && readResult.last.includes(readNonce),
			{ answer: doneRead ? tilde(doneRead).slice(0, 160) : null, newCards: legacyCardsAfterRead.length - legacyCardsBeforeRead.length, readResultKind: readResult?.kind ?? null });
		check("row6", "LEGACY: the agent's mode stays legacy after the allow (GET .../tool-permissions/catalog mode)", legacyMode.status === 200 && legacyMode.mode === "legacy", legacyMode);

		// ---- Row 9 + row 7 screen: the migration card with its items and the 웹 검색 card ----
		const migration = await waitCard((card) => card.purpose === "agent_tool_migration" && card.agentId === LEGACY.id, 60_000);
		check("row9", "the LEGACY session open made one pending agent_tool_migration card", migration !== null, { found: Boolean(migration) });
		if (!migration) throw new Error("migration_card_missing");
		const MSEL = cardSel(migration.id);
		const WSEL = webCard ? cardSel(webCard.id) : "li.none";
		await asideStep("row9-migration-card-ko", 1440, 900, `
  await openInbox();
  check("the migration card is on the real inbox screen", await findCard(${JSON.stringify(MSEL)}));
  const items = await evaluate("[...document.querySelectorAll(" + q(${JSON.stringify(MSEL)} + " li.inbox-tool-migration-item") + ")].map((li) => ({ id: li.dataset.item, label: li.querySelector('.inbox-tool-migration-label')?.textContent, choices: [...li.querySelectorAll('.inbox-tool-migration-choice')].map((b) => [b.dataset.choice, b.textContent]) }))");
  check("each migration item shows its readable label with its own allow/deny (지식 폴더 읽기 first)", items.length >= 1 && items.some((i) => i.label === "지식 폴더 읽기") && items.every((i) => typeof i.label === "string" && i.label !== i.id && JSON.stringify(i.choices) === JSON.stringify([["allow", "허용"], ["deny", "허용하지 않음"]])), items);
  check("the migration card title is 기존 도구 권한 확인", (await text(${JSON.stringify(MSEL)} + " .inbox-question")) === "기존 도구 권한 확인");
  await shot("legacy-migration-card-desktop-ko", ${JSON.stringify(MSEL)});
  check("the 웹 검색 request card of the NEW agent is listed", await findCard(${JSON.stringify(WSEL)}));
  const web = ${cardValues(WSEL)};
  check("the zgw_tool_request card names 웹 검색", String(web[2]).includes("웹 검색"), { values: web });
  await shot("new-agent-web-search-card-desktop-ko", ${JSON.stringify(WSEL)});
`);
		// Row 7 continuation: allow the web_search card; the zgw_tool_status continuation reports the new grant.
		if (webCard) {
			mark = sock.events.length;
			const webAllow = await ownerAllow(webCard);
			const doneWeb = await waitFinal(NEW.conv, mark, /DONE/, 120_000);
			check("row7", "after the allow the continuation text contains \"granted\":[\"search\"]", webAllow === 200 && doneWeb !== null && doneWeb.includes('"granted":["search"]'), { status: webAllow, answer: doneWeb ? tilde(doneWeb).slice(0, 300) : null });
		}

		// ---- Legacy migration card: dismiss, restart, a NEW card, dismiss again ----
		const dismiss = async (card: Card) => (await api(`/api/decisions/${encodeURIComponent(card.id)}/dismiss`, { method: "POST", body: JSON.stringify({ expectedRevision: card.revision }) })).status;
		const dismissed1 = await dismiss(migration);
		const stillOpen1 = (await openCards()).some((card) => card.id === migration.id);
		check("row9", "the migration card is deleted through POST /api/decisions/:id/dismiss", dismissed1 === 200 && !stillOpen1, { status: dismissed1, stillOpen: stillOpen1 });
		await sock.close();
		await server.restart();
		ownerSession = null;
		sock = await connectInboxSocket(`${WEB.replace("http", "ws")}/ws`);
		await hello();
		let migration2 = await waitCard((card) => card.purpose === "agent_tool_migration" && card.agentId === LEGACY.id, 15_000);
		let reopenedBy = "gateway start";
		if (!migration2) {
			reopenedBy = "a plain message to LEGACY (session open)";
			mark = sock.events.length;
			send(LEGACY.conv, "재시작 뒤 인사입니다.");
			migration2 = await waitCard((card) => card.purpose === "agent_tool_migration" && card.agentId === LEGACY.id, 120_000);
			await waitFinal(LEGACY.conv, mark, /OK|DONE|HELD/, 60_000);
		}
		check("row9", "after the dismiss and a gateway restart a NEW migration card exists (different decision id)", migration2 !== null && migration2.id !== migration.id, { reopenedBy, differentId: migration2 ? migration2.id !== migration.id : null });
		if (migration2) {
			const dismissed2 = await dismiss(migration2);
			check("row9", "the new migration card is dismissed again (cancelled state, like the operator's agent)", dismissed2 === 200 && !(await openCards()).some((card) => card.id === migration2!.id), { status: dismissed2 });
		}
		check("row6", "LEGACY stays legacy after the dismissals and the restart", (await catalogMode(LEGACY.id)).mode === "legacy");

		// ---- Row 8: editor search and the owner add on SEARCH ----
		const searchBody = (suffix: string, words: readonly [string, string][], add: boolean, opener: string) => `
  await openEditor(${JSON.stringify(SEARCH.id)}, ${JSON.stringify(opener)});
  await visible("#pe-tool-search");
  check("an empty search box shows no results", (await count("#pe-tool-search-results li.pe-tool-result")) === 0 && (await count("#pe-tool-search-results > *")) === 0);
  const expect = { "브라우저": ["zgw_aside"], "웹": ["web_search", "webfetch"], "파일": ["edit", "read", "write"], "browser": ["zgw_aside"] };
  for (const [word, shotName] of ${JSON.stringify(words)}) {
    const rows = await typeSearch(word);
    const tools = [...new Set(rows.map((r) => r.tool))].sort();
    check("search " + word + " lists " + expect[word].join(", "), JSON.stringify(tools) === JSON.stringify(expect[word]) && rows.every((r) => r.name && r.name !== r.tool), { rows: rows.map((r) => [r.tool, r.operation, r.name, r.sub, r.allowed ?? r.add]) });
    await shot(shotName, ".pe-tool-search");
  }
  ${add ? `
  await typeSearch("브라우저");
  const addSel = "#pe-tool-search-results li.pe-tool-result[data-tool=zgw_aside][data-operation=open_owned]";
  check("작업 탭 열기 shows 추가 before the add", (await text(addSel + " .pe-tool-add")) === "추가" && (await text(addSel + " .pe-tool-sub")).includes("작업 탭 열기"), { sub: await text(addSel + " .pe-tool-sub") });
  await click(addSel + " .pe-tool-add");
  await until("added", "(document.querySelector(" + q(addSel + " .chip-allowed") + ")?.textContent ?? '') === '허용됨'", 30000);
  check("after 추가 the row shows 허용됨", (await text(addSel + " .chip-allowed")) === "허용됨", { status: await text("#pe-tools .pe-tool-status") });
  await shot("editor-search-added-desktop-ko", ".pe-tool-search");` : ""}
  await click("#agents-close");
`;
		await asideStep("row8-search-desktop-ko", 1440, 900, searchBody("desktop-ko", [["브라우저", "editor-search-browser-desktop-ko"], ["웹", "editor-search-web-desktop-ko"], ["파일", "editor-search-file-desktop-ko"]], true, "#agent-manage"), 300);
		const searchGrants = await ownerList(SEARCH.id);
		check("row8", "the owner add created an active zgw_aside open_owned grant without an inbox card", searchGrants.items.some((item) => item.state === "active" && item.tool === "zgw_aside" && JSON.stringify(item.operations) === JSON.stringify(["open_owned"])) && (await grantCards(SEARCH.id)).length === 0, searchGrants.items);
		mark = sock.events.length;
		send(SEARCH.conv, `ZGW_OPEN ${tokens.s} 추가한 권한으로 열어 주세요.`);
		const doneSearch = await waitFinal(SEARCH.conv, mark, /DONE|HELD/, 120_000);
		await settle(2000);
		check("row8", "after the add a ZGW_OPEN runs with no card (page fetched once, answer DONE)", doneSearch !== null && doneSearch.startsWith("DONE") && gets(tokens.s) === 1 && (await grantCards(SEARCH.id)).length === 0, { pageGets: gets(tokens.s), answer: doneSearch ? tilde(doneSearch).slice(0, 120) : null });
		await asideStep("row8-search-phone-ko", 390, 844, searchBody("phone-ko", [["브라우저", "editor-search-browser-phone-ko"], ["웹", "editor-search-web-phone-ko"], ["파일", "editor-search-file-phone-ko"]], false, "#toggle-agents"), 300);

		// ---- English: a card and the search ----
		check("row8", "UI language switched to English", (await setLanguage("en")).status === 200);
		const TSEL = thirdCard ? cardSel(thirdCard.id) : "li.none";
		await asideStep("row8-english-desktop-en", 1440, 900, `
  await openInbox();
  check("the pending grant card is listed in English", await findCard(${JSON.stringify(TSEL)}));
  const values = ${cardValues(TSEL)};
  check("English card: Aside browser control - Open a work tab", String(values[2]).includes("Aside browser control") && String(values[2]).includes("Open a work tab"), { values: values.map((v) => String(v).replaceAll(MASK_LAN, MASKED)) });
  await shot("grant-card-desktop-en", ${JSON.stringify(TSEL)});
  await click("#inbox-close");
${searchBody("desktop-en", [["browser", "editor-search-browser-desktop-en"]], false, "#agent-manage")}
`);
		check("row8", "UI language back to Korean", (await setLanguage("ko")).status === 200);
		await sock.close();
	} catch (error) {
		report.error = tilde(error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error));
		console.log(`UI_QA_ERROR ${tilde(String(error instanceof Error ? error.message : error))}`);
		check("fixture", "the fixture ran without an unexpected error", false, { error: tilde(String(error instanceof Error ? error.message : error)) });
	} finally {
		const cleanup: Json = {};
		try { if (server) writeFileSync(join(evidenceDir, "gateway-excerpt.log"), tilde(server.log()).split("\n").filter((line) => /agent tool|policy|migration|deliver|aside|error|exception|unhandled/i.test(line)).slice(-400).join("\n")); } catch { /* best effort */ }
		try {
			if (server) await server.stop();
			cleanup.gateway = "stopped (gateway, bridge, engine, scripted model)";
		} catch (error) {
			cleanup.gatewayStopError = tilde(String(error));
		}
		if (account && PAGE_ORIGIN) {
			try {
				const tabs = await listTabs(account);
				const leftovers = tabs.filter((tab) => tab.url.startsWith(`${PAGE_ORIGIN}/`));
				const closed: Json[] = [];
				for (const tab of leftovers) closed.push({ target: `tid:${tab.targetId.slice(0, 6)}`, ...(await closeForeignTab(account, tab.targetId)) });
				const after = await listTabs(account);
				cleanup.asideTabs = { baseline: baselineTabs.length, afterStop: tabs.length, fixtureTabsOpenAfterStop: leftovers.length, closedByFixture: closed, after: after.length,
					fixtureTabsLeft: after.filter((tab) => tab.url.startsWith(`${PAGE_ORIGIN}/`)).length, countRestored: after.length === baselineTabs.length, activeTabRestored: activeOf(after) === activeOf(baselineTabs) };
			} catch (error) {
				cleanup.asideSweepError = tilde(String(error));
			}
		}
		pages?.stop(true);
		if (engineRoot && existsSync(engineRoot)) {
			try { await trash(engineRoot); } catch (error) { cleanup.engineTrashError = tilde(String(error)); }
		}
		const zigminiAfter = zigminiListing();
		const added = zigminiAfter.filter((entry) => !zigminiBefore.includes(entry));
		cleanup.zigmini = { depth: 2, excluded: "heavy-slots", before: zigminiBefore.length, after: zigminiAfter.length, added: added.map(tilde) };
		cleanup.trash = trashReceipts;
		const tabsOk = (cleanup.asideTabs as { fixtureTabsLeft?: number; countRestored?: boolean } | undefined);
		check("row10", "gateway, bridge and engine children stopped", typeof cleanup.gateway === "string", { gateway: cleanup.gateway ?? cleanup.gatewayStopError });
		check("row10", "every fixture tab closed and the tab count restored", tabsOk?.fixtureTabsLeft === 0 && tabsOk?.countRestored === true, cleanup.asideTabs ?? cleanup.asideSweepError);
		check("row10", "temp folders (engine home and harness root) moved to the Trash", trashReceipts.length >= 2 && !(engineRoot && existsSync(engineRoot)), { receipts: trashReceipts.length });
		check("row10", "no new entry under ~/.zigmini (depth 2, heavy-slots excepted)", added.length === 0, cleanup.zigmini);
		if (existsSync(modelLogPath)) writeFileSync(modelLogPath, tilde(readFileSync(modelLogPath, "utf8")));
		const ROWS: Record<string, string> = {
			row1: "NEW and LEGACY: the first model request lists zgw_aside and zgw_tool_request",
			row2: "ZGW_OPEN -> exactly one pending agent_tool_grant card; the inbox card shows Aside 브라우저 제어 / 작업 탭 열기",
			row3: "Allow on the real screen -> page fetched once, one continuation, answer contains DONE",
			row4: "A second ZGW_OPEN -> no new card; page fetched again once (count 2)",
			row5: "Editor Tool permissions shows the readable grant row; revoke on the real screen -> a third ZGW_OPEN makes one new card",
			row6: "LEGACY: after its zgw_aside allow, ZGW_READ runs with no card; mode stays legacy",
			row7: "ZGW_REQUEST web_search search -> one card naming 웹 검색; allow -> continuation contains \"granted\":[\"search\"]",
			row8: "Editor search (empty, 브라우저, 웹, 파일), Add 작업 탭 열기 -> 허용됨, then ZGW_OPEN with no card; desktop/phone ko and en",
			row9: "Migration card shows each item with its own allow/deny; dismiss, restart, new card, dismissed again",
			row10: "Cleanup: children stopped, fixture tabs closed, temp folders in the Trash, nothing new under ~/.zigmini",
		};
		const shotRows: Record<string, string[]> = { row2: ["new-agent-grant-card-desktop-ko.png"], row5: ["editor-tool-permissions-desktop-ko.png", "editor-tool-permissions-revoked-desktop-ko.png"],
			row7: ["new-agent-web-search-card-desktop-ko.png"], row9: ["legacy-migration-card-desktop-ko.png"],
			row8: shots.filter((name) => name.startsWith("editor-search") || name === "grant-card-desktop-en.png") };
		const rows = Object.entries(ROWS).map(([row, claim]) => {
			const own = checks.filter((entry) => entry.step === row);
			return { row, claim, status: own.length > 0 && own.every((entry) => entry.pass) ? "PASS" : "FAIL",
				evidence: { checks: own.map((entry) => ({ name: entry.name, pass: entry.pass })), captures: (shotRows[row] ?? []).filter((name) => shots.includes(name)), files: row === "row1" ? ["model-requests.jsonl"] : row === "row10" ? ["ui-checks.json#cleanup"] : ["ui-checks.json"] } };
		});
		report.checks = checks;
		report.screenshots = shots;
		report.cleanup = cleanup;
		report.failed = checks.filter((row) => !row.pass).map((row) => `${row.step}: ${row.name}`);
		report.pass = checks.length > 0 && checks.every((row) => row.pass);
		report.at = new Date().toISOString();
		writeFileSync(join(evidenceDir, "ui-checks.json"), `${tilde(JSON.stringify(report, null, 2))}\n`);
		writeFileSync(join(evidenceDir, "done-claim.json"), `${tilde(JSON.stringify({ work: "f93e1399", brief: "../e2e-brief.md", at: report.at, browser: report.browser, pass: rows.every((row) => row.status === "PASS"), rows }, null, 2))}\n`);
		console.log(`UI_QA_RESULT pass=${report.pass} checks=${checks.length} failed=${tilde(JSON.stringify(report.failed))} shots=${shots.length}`);
		process.exit(report.pass ? 0 : 1);
	}
}
