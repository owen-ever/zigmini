/**
 * Tool-unit permissions live acceptance: real isolated gateway, scripted local model, real Aside CLI.
 *
 * env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i HOME="$HOME" PATH="$PATH" USER="$USER" \
 *   LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 \
 *   bun test/fixtures/agent-tool-permissions-web-qa.ts <evidence-dir>
 *
 * Optional ZGW_OMO_BIN selects a test engine (include it inside env -i); otherwise build the pinned manifest in /tmp.
 * A local fixture page is served on localhost. Fixed product policy blocks loopback tool targets, so the default uses
 * the harmless public Add/Remove Elements demo instead (the click changes only the new tab's DOM).
 * ZGW_QA_PAGE_HOST may explicitly select a permitted local interface for the cookie-free local page.
 * No production gateway, model, DB, user tab contents, picker, or action-card approval is used.
 */
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { connectInboxSocket, startInboxServer } from "./inbox-server.ts";

type Json = Record<string, unknown>;
const HOME = homedir();
const scrub = (text: string) => text.replaceAll(HOME, "~")
	.replace(/\/(?:private\/)?var\/folders\/[^/]+\/[^/]+\/T/g, "$TMPDIR")
	.replace(/http:\/\/(?!localhost[:/])(?:\d{1,3}\.){3}\d{1,3}:\d+/g, "http://<test-host>:<port>");
const save = (path: string, value: unknown) => writeFileSync(path, `${scrub(JSON.stringify(value, null, 2))}\n`);
const record = (value: unknown): Json => {
	if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("expected_json_object");
	return Object.fromEntries(Object.entries(value));
};
const string = (value: unknown): string => {
	if (typeof value !== "string") throw new Error("expected_json_string");
	return value;
};
const array = (value: unknown): unknown[] => {
	if (!Array.isArray(value)) throw new Error("expected_json_array");
	return value;
};
type ChatMessage = { readonly role: string; readonly content?: unknown };
const textOf = (message: ChatMessage | undefined): string => {
	if (typeof message?.content === "string") return message.content;
	if (!Array.isArray(message?.content)) return "";
	return message.content.map(record).filter((part) => part.type === "text").map((part) => string(part.text)).join("\n");
};

function scriptedModelServer(): void {
	let calls = 0;
	const chunk = (delta: Json, finish: string | null) => `data: ${JSON.stringify({
		id: "fixture", object: "chat.completion.chunk", created: 0, model: "fake-1",
		choices: [{ index: 0, delta, finish_reason: finish }],
	})}\n\n`;
	const sse = (body: string) => new Response(`${body}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
	const say = (content: string) => sse(chunk({ role: "assistant", content }, null) + chunk({}, "stop"));
	const call = (args: Json) => sse(chunk({ role: "assistant", tool_calls: [{
		index: 0, id: `call_aside_${++calls}`, type: "function",
		function: { name: "zgw_aside", arguments: JSON.stringify(args) },
	}] }, null) + chunk({}, "tool_calls"));
	Bun.serve({
		hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT),
		async fetch(request) {
			if (new URL(request.url).pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
			const body = record(await request.json());
			const messages: ChatMessage[] = array(body.messages ?? []).map((value) => {
				const message = record(value);
				return { role: string(message.role), content: message.content };
			});
			const last = messages.at(-1);
			const lastText = textOf(last);
			const conversation = messages.map(textOf).join("\n");
			let kind = "other";
			let resultText: string | undefined;
			if (last?.role === "tool") resultText = lastText;
			if (last?.role === "user" && lastText.startsWith("[agent_tool_permission]")) {
				const payload = record(JSON.parse(lastText.slice(lastText.indexOf("{"))));
				const value = payload.result;
				resultText = typeof value === "string" ? value : JSON.stringify(value);
				if (value !== null && typeof value === "object" && "content" in value) {
					resultText = array(value.content).map(record).filter((p) => p.type === "text").map((p) => string(p.text)).join("\n");
				}
			}
			let response: Response;
			if (body.tool_choice === "none") {
				kind = "summary"; response = say("<summary>Continue fixture.</summary>");
			} else if (resultText !== undefined) {
				const result = record(JSON.parse(resultText));
				kind = "result";
				if (result?.state === "permission_pending") {
					kind = "held"; response = say("ASIDE_HELD");
				} else if (result.ok && result.acted === "click" && typeof result.targetHandle === "string") {
					kind = "reread"; response = call({ operation: "read", targetHandle: result.targetHandle });
				} else if (result.ok && typeof result.targetHandle === "string" && typeof result.snapshotRevision === "string" && Array.isArray(result.elements)) {
					const button = result.elements.map(record).find((element) => element.tag === "button" && element.name === process.env.ZGW_QA_BUTTON);
					if (conversation.includes("ZGW_TEST_ASIDE_CLICK") && !String(result.text).includes(process.env.ZGW_QA_CLICK_MARKER ?? "QA_CLICKED") && button) {
						kind = "click"; response = call({ operation: "click", targetHandle: result.targetHandle, snapshotRevision: result.snapshotRevision, ref: button.ref });
					} else {
						kind = "answer"; response = say(`ASIDE_RESULT ${result.text ?? ""}`);
					}
				} else if (result.ok && typeof result.targetHandle === "string" && result.text === undefined && result.acted === undefined) {
					kind = "read"; response = call({ operation: "read", targetHandle: result.targetHandle });
				} else {
					response = say(`ASIDE_RESULT ${resultText}`);
				}
			} else if (last?.role === "user" && lastText.includes("ZGW_TEST_ASIDE_OPEN")) {
				kind = "open"; response = call({ operation: "open_owned", url: process.env.ZGW_QA_ASIDE_URL });
			} else if (last?.role === "user" && lastText.includes("ZGW_TEST_ASIDE_CLICK")) {
				const handle = [...conversation.matchAll(/targetHandle\\?":\\?"(ash_[A-Za-z0-9_-]+)/g)].at(-1)?.[1];
				kind = "read"; response = handle ? call({ operation: "read", targetHandle: handle }) : say("ASIDE_NO_HANDLE");
			} else {
				response = say("Local scripted model ready.");
			}
			const log = process.env.ZGW_QA_MODEL_LOG;
			if (log) appendFileSync(log, `${scrub(JSON.stringify({
				at: new Date().toISOString(), kind, result: resultText ?? null,
			}))}\n`);
			return response;
		},
	});
	console.log("fake model listening");
}

type Tab = { readonly targetId: string; readonly active: boolean; readonly own: boolean };
type Decision = { readonly id: string; readonly revision: number; readonly status: string; readonly payload: Json };

async function runQa(): Promise<void> {
	const evidenceDir = resolve(process.argv[2] ?? ".omo/evidence/tool-unit-permissions-72f919fe/live-qa");
	mkdirSync(evidenceDir, { recursive: true });
	const checks: { name: string; pass: boolean; detail: unknown }[] = [];
	const report: Json = { browser: "Aside official CLI (aside repl), rank 1", model: "scripted localhost fake/fake-1" };
	const cleanup: Json = {};
	const check = (name: string, pass: boolean, detail: unknown = null) => {
		checks.push({ name, pass, detail });
		console.log(`CHECK ${pass ? "PASS" : "FAIL"} ${name}`);
		if (!pass) throw new Error(`check_failed:${name}`);
	};
	// Names only: never open any production-home file or follow symlinks.
	const productionFiles = () => {
		const files: string[] = [];
		const walk = (dir: string, prefix: string) => {
			if (!existsSync(dir)) return;
			for (const entry of readdirSync(dir, { withFileTypes: true })) {
				const rel = prefix + entry.name;
				if (rel === "heavy-slots") continue;
				files.push(rel);
				if (entry.isDirectory()) walk(join(dir, entry.name), `${rel}/`);
			}
		};
		walk(join(HOME, ".zigmini"), "");
		return files.sort();
	};
	const before = productionFiles();
	const trashReceipts: Json[] = [];
	const trash = async (path: string) => {
		if (!path.startsWith("/tmp/zgw") && !/\/T\/zgw/.test(path)) throw new Error("not_owned_temp_root");
		const destination = join(HOME, ".Trash", `${basename(path)}-${crypto.randomUUID()}`);
		console.log(`TRASH ${scrub(path)} -> ${scrub(destination)}`);
		renameSync(path, destination);
		trashReceipts.push({ source: scrub(path), destination: scrub(destination) });
	};
	const ASIDE = join(HOME, ".local/bin/aside");
	const aside = async (args: readonly string[]) => {
		const proc = Bun.spawn(["perl", "-e", "alarm shift; exec @ARGV", "70", ASIDE, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const [stdout, stderr, exit] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
		if (exit !== 0) throw new Error(scrub(`aside_exit:${exit}:${stderr}`));
		return stdout;
	};
	let server: Awaited<ReturnType<typeof startInboxServer>> | undefined;
	let socket: Awaited<ReturnType<typeof connectInboxSocket>> | undefined;
	let pages: ReturnType<typeof Bun.serve> | undefined;
	let engineRoot: string | undefined;
	let account: string | undefined;
	let origin = "";
	let targetUrl = "";
	let baseline: Tab[] = [];
	const tabs = async () => {
		if (!account) throw new Error("no_aside_account");
		const output = await aside(["repl", "--account", account,
			`console.log("TABS " + JSON.stringify((await listBrowserTabs()).map(t => ({targetId:String(t.targetId),active:Boolean(t.active),own:String(t.url)===${JSON.stringify(targetUrl)}&&!${JSON.stringify(baseline.map((t) => t.targetId))}.includes(String(t.targetId))}))));`]);
		const line = output.split("\n").find((row) => row.startsWith("TABS "));
		if (!line) throw new Error("missing_aside_tabs");
		return array(JSON.parse(line.slice(5))).map((value): Tab => {
			const tab = record(value);
			return { targetId: string(tab.targetId), active: tab.active === true, own: tab.own === true };
		});
	};
	let interrupted = false;
	const onSignal = () => {
		interrupted = true;
		// Closing the owned socket rejects event waits; teardown still runs in the single finally below.
		socket?.socket.close();
	};
	process.once("SIGINT", onSignal);
	process.once("SIGTERM", onSignal);
	try {
		await (async () => {
			const disk = Bun.spawn(["df", "-g", HOME], { stdout: "pipe" });
			const diskText = await new Response(disk.stdout).text();
			await disk.exited;
			if (Number(/\s(\d+)\s+\d+%/.exec(diskText.split("\n")[1] ?? "")?.[1] ?? 0) < 15) throw new Error("disk_below_15GiB");
			await aside(["guide", "repl"]);
			account = /^\*\s+(u\d+)\s/m.exec(await aside(["account", "status"]))?.[1];
			if (!account) throw new Error("aside_account_unavailable");
			const nonce = `QA-${randomBytes(6).toString("hex")}`;
			const pageEvents: Json[] = [];
			pages = Bun.serve({
				hostname: process.env.ZGW_QA_PAGE_HOST ?? "localhost", port: 0,
				async fetch(request) {
					if (request.method === "POST" && new URL(request.url).pathname === "/events") {
						pageEvents.push({ at: new Date().toISOString(), event: await request.text() });
						return new Response(null, { status: 204 });
					}
					return new Response(`<!doctype html><html><head><title>Aside permission QA</title></head><body>
<p>${nonce}</p><button aria-label="QA click" onclick="document.getElementById('state').textContent='QA_CLICKED';fetch('/events',{method:'POST',body:'QA_CLICKED'})">QA click</button>
<p id="state">QA_UNCLICKED</p></body></html>`, { headers: { "content-type": "text/html" } });
				},
			});
			origin = `http://${process.env.ZGW_QA_PAGE_HOST ?? "localhost"}:${pages.port}`;
			const publicFallback = !process.env.ZGW_QA_PAGE_HOST;
			targetUrl = publicFallback ? `https://the-internet.herokuapp.com/add_remove_elements/#${nonce}` : `${origin}/tab/${nonce}`;
			const initialMarker = publicFallback ? "Add/Remove Elements" : nonce;
			const clickMarker = publicFallback ? "Delete" : "QA_CLICKED";
			report.target = { url: targetUrl, publicFallback, reason: publicFallback ? "src/agent/aside-targets.ts:90-100 blocks all localhost tool targets; authorized harmless public-page fallback" : "explicit local fixture interface" };
			baseline = await tabs();
			let omoBin = process.env.ZGW_OMO_BIN;
			if (!omoBin) {
				const { buildPatched, candidateExecutable, installStock } = await import("../../src/engine/install.ts");
				engineRoot = mkdtempSync("/tmp/zgw-tool-unit-engine-");
				const omoDir = join(engineRoot, "omo");
				mkdirSync(omoDir, { recursive: true });
				await installStock("5.1.51", omoDir);
				omoBin = candidateExecutable(join(omoDir, buildPatched("5.1.51", omoDir)));
			}
			report.engine = { path: scrub(omoBin), supplied: Boolean(process.env.ZGW_OMO_BIN) };
			if (interrupted) throw new Error("fixture_interrupted");
			process.env.ZGW_QA_MODEL_LOG = join(evidenceDir, "model.jsonl");
			process.env.ZGW_QA_ASIDE_URL = targetUrl;
			process.env.ZGW_QA_BUTTON = publicFallback ? "Add Element" : "QA click";
			process.env.ZGW_QA_CLICK_MARKER = clickMarker;
			server = await startInboxServer({
				omoBin, modelFixture: import.meta.path, cleanupRoot: trash,
				prepare(harness) {
					const bridgeHome = join(dirname(harness.home), "home");
					mkdirSync(join(bridgeHome, ".local/bin"), { recursive: true });
					symlinkSync(ASIDE, join(bridgeHome, ".local/bin/aside"));
				},
			});
			if (interrupted) throw new Error("fixture_interrupted");
			const web = server.webUrl.replace("127.0.0.1", "localhost");
			if (new URL(web).port === "8700") throw new Error("production_port_forbidden");
			report.isolation = { gateway: web, home: scrub(server.harness.home), data: scrub(server.dataDir), page: scrub(origin), productionHomeRead: "directory entry names only" };
			const api = async (path: string, init: RequestInit = {}) => {
				const response = await fetch(web + path, { ...init, headers: { "content-type": "application/json", ...init.headers }, signal: AbortSignal.timeout(15000) });
				if (!response.ok) throw new Error(`api_error:${response.status}:${path}:${scrub(await response.text())}`);
				return response.json();
			};
			const decisions = async (): Promise<Decision[]> => array(record(await api("/api/decisions?limit=200")).decisions).map((value) => {
				const decision = record(value);
				if (typeof decision.revision !== "number") throw new Error("missing_decision_revision");
				return { id: string(decision.id), revision: decision.revision, status: string(decision.status), payload: record(decision.payload ?? {}) };
			});
			socket = await connectInboxSocket(web.replace("http:", "ws:") + "/ws");
			const sock = socket;
			const ready = sock.wait((e) => e.type === "state.snapshot", sock.events.length);
			sock.socket.send(JSON.stringify({ type: "hello", data: { client: "web-dev", visible: true } }));
			await ready;
			const send = (conv: string, text: string) => sock.socket.send(JSON.stringify({ type: "input.text", conv, data: { text, submissionId: crypto.randomUUID() } }));
			const waitFinal = (conv: string, marker: string, after: number) => sock.wait((e) => e.type === "message.final" && e.conv === conv && JSON.stringify(e).includes(marker), after, 90000);
			// Given: a registered fresh agent has no tool grant.
			const created = record(await api("/api/agents", { method: "POST", body: JSON.stringify({
				source: "---\nname: Aside QA agent\ndescription: Local scripted Aside permission acceptance\n---\nOpen only the requested fixture page and read its marker.\n",
			}) }));
			const agentId = string(created.id);
			const detail = record(await api(`/api/agents/${agentId}`));
			const conv = string(detail.convId);
			const initial = await decisions();
			const initialMark = sock.events.length;
			// When: its first zgw_aside call opens its own fixture tab.
			const held = waitFinal(conv, "ASIDE_HELD", initialMark);
			send(conv, "ZGW_TEST_ASIDE_OPEN");
			await held;
			const pending = await decisions();
			const newCards = pending.filter((card) => !initial.some((old) => old.id === card.id));
			save(join(evidenceDir, "first-call-decisions.json"), { before: initial, after: pending, newCards });
			// Then: exactly one whole-tool grant card; no action card.
			check("fresh agent gets exactly one tool card", newCards.length === 1 && newCards[0]?.payload?.purpose === "agent_tool_grant" && newCards[0]?.payload?.agentId === created.id, { newCards: newCards.length });
			const card = newCards[0];
			if (!card || typeof card.payload.proposalDigest !== "string") throw new Error("missing_proposal_digest");
			// Read only this run's background web tab. Do not attach to, focus, or record any user's tab.
			const cardOutput = await aside(["repl", "--account", account, `
let qaTab;
try {
  qaTab = await openTab(${JSON.stringify(web)});
  const qaPage = page;
  console.log("SNAPSHOT " + (await snapshot(qaPage, { interactive: true })).tree);
  await qaPage.locator("#toggle-inbox").click();
  const qaAllow = qaPage.locator(${JSON.stringify(`li.inbox-item-tool[data-id="${card.id}"] button[data-choice="allow"]`)});
  console.log("CARD " + JSON.stringify({ allow: await qaAllow.textContent() }));
} finally { if (qaTab) await closeTab(qaTab); }
`]);
			const cardLine = cardOutput.split("\n").find((line) => line.startsWith("CARD "));
			const cardCopy = cardLine ? record(JSON.parse(cardLine.slice(5))) : null;
			save(join(evidenceDir, "tool-card-copy.json"), cardCopy);
			check("inbox offers Allow this tool without operation picker", cardCopy?.allow === "이 도구 허용" || cardCopy?.allow === "Allow this tool", cardCopy);
			const issued = await fetch(web + "/api/agent-tool-client", { method: "POST", headers: { origin: web, "x-zigmini-agent-tool-client": "1" } });
			const owner = record(await issued.json());
			const headers = { origin: web, cookie: (issued.headers.get("set-cookie") ?? "").split(";")[0] ?? "",
				"x-zigmini-agent-tool-client": "1", "x-zigmini-page-nonce": string(owner.pageNonce), "x-zigmini-features": "agent-tool-permissions-v1" };
			const allowMark = sock.events.length;
			const readBack = waitFinal(conv, initialMarker, allowMark);
			await api(`/api/decisions/${card.id}/answer`, { method: "POST", headers, body: JSON.stringify({
				expectedRevision: card.revision, submissionId: crypto.randomUUID(), mode: "answer",
				response: { toolGrant: { choice: "allow", proposalDigest: card.payload.proposalDigest } },
			}) });
			const readFrame = await readBack;
			const granted = record(await api(`/api/agents/${agentId}/tool-permissions`, { headers }));
			const grants = array(granted.items).map(record);
			const asideGrant = grants.find((grant) => record(grant.toolKey).originalName === "zgw_aside" && grant.state === "active");
			check("registered agent holds the whole Aside tool after one allow", grants.length === 1 && asideGrant !== undefined &&
				JSON.stringify(array(asideGrant.operations).slice().sort()) === JSON.stringify(["click", "close", "fill", "list", "navigate", "open_owned", "read", "view"]),
			{ grants });
			const afterAllow = await decisions();
			save(join(evidenceDir, "after-allow.json"), { grants: granted, decisions: afterAllow, readFrame });
			check("allowed tool opens and reads without another card", !afterAllow.some((d) => !initial.some((i) => i.id === d.id) && d.id !== card.id), { readFrame });
			// Given: this registered agent now holds zgw_aside and its self-opened tab.
			const beforeClick = await decisions();
			const mark = sock.events.length;
			// When: a later turn reads fresh refs, clicks, and reads the changed page.
			const clicked = waitFinal(conv, clickMarker, mark);
			send(conv, "ZGW_TEST_ASIDE_CLICK");
			const clickFrame = await clicked;
			const afterClick = await decisions();
			const cardEvents = sock.events.slice(mark).filter((e) => e.type === "decision.updated");
			const agentCards = sock.events.slice(initialMark).filter((e) => e.type === "decision.updated").flatMap((event) => {
				const data = record(event.data);
				const decision = record(data.decision);
				return record(decision.payload ?? {}).agentId === agentId ? [decision] : [];
			});
			const agentCardIds = new Set(agentCards.map((decision) => string(decision.id)));
			const modelLog = readFileSync(join(evidenceDir, "model.jsonl"), "utf8");
			save(join(evidenceDir, "click-decisions.json"), { before: beforeClick, after: afterClick, decisionEvents: cardEvents, clickFrame });
			save(join(evidenceDir, "page-events.json"), pageEvents);
			check("permitted click creates no inbox card or action card", !afterClick.some((d) => !beforeClick.some((old) => old.id === d.id)) && !JSON.stringify(cardEvents).includes("agent_tool_action") && !modelLog.includes("action_confirmation_pending"), { decisionEvents: cardEvents.length });
			check("real Aside click changes page marker and reads it back", (publicFallback || pageEvents.length === 1) &&
				!JSON.stringify(readFrame).includes(clickMarker) && JSON.stringify(clickFrame).includes(clickMarker) &&
				/acted\\?":\\?"click/.test(modelLog), { pageEvents, clickMarker, clickFrame });
			save(join(evidenceDir, "agent-decision-events.json"), agentCards);
			check("whole run has exactly one grant and zero action requests", agentCardIds.size === 1 && agentCardIds.has(card.id) &&
				!JSON.stringify(agentCards).includes("agent_tool_action") &&
				(await decisions()).filter((d) => !initial.some((old) => old.id === d.id) && d.id !== card.id).length === 0,
			{ distinctAgentCards: agentCardIds.size });
			const currentTabs = await tabs();
			report.tabs = { baselineCount: baseline.length, ownedOpen: currentTabs.filter((t) => t.own).length, activeUnchanged: currentTabs.find((t) => t.active)?.targetId === baseline.find((t) => t.active)?.targetId };
		})();
	} catch (error) { // no-excuse-ok: catch -- CLI boundary records failure and always cleans owned resources.
		report.error = scrub(String(error instanceof Error ? error.stack : error));
		console.log(`QA_ERROR ${scrub(String(error))}`);
	} finally {
		process.removeListener("SIGINT", onSignal);
		process.removeListener("SIGTERM", onSignal);
		if (server) save(join(evidenceDir, "gateway.log.json"), { log: server.log() });
		try {
			await socket?.close();
		} catch (error) { cleanup.socketError = scrub(String(error)); }
		try {
			await server?.stop();
			cleanup.processes = "isolated gateway, bridge, OMO and scripted model stopped by harness";
		} catch (error) { cleanup.stopError = scrub(String(error)); }
		if (account && origin) {
			try {
				const remaining = (await tabs()).filter((tab) => tab.own);
				for (const tab of remaining) {
					await aside(["repl", "--account", account, `const t=await attachBrowserTab(${JSON.stringify(tab.targetId)});await closeTab(t);if((await listBrowserTabs()).some(t=>t.targetId===${JSON.stringify(tab.targetId)}))await t.evaluate("window.close()");console.log("CLOSED");`]);
				}
				const after = await tabs();
				cleanup.tabs = { ownedRemaining: after.filter((t) => t.own).length, beforeCount: baseline.length, afterCount: after.length,
					activeUnchanged: baseline.find((t) => t.active)?.targetId === after.find((t) => t.active)?.targetId };
			} catch (error) { cleanup.tabError = scrub(String(error)); }
		}
		pages?.stop(true);
		if (engineRoot && existsSync(engineRoot)) {
			try { await trash(engineRoot); } catch (error) { cleanup.trashError = scrub(String(error)); }
		}
		const after = productionFiles();
		const added = after.filter((path) => !before.includes(path));
		cleanup.productionHome = { beforeEntries: before.length, afterEntries: after.length, added: added.map(scrub), heavySlotsExcluded: true, method: "recursive directory names; no file contents read" };
		cleanup.trash = trashReceipts;
		const tabResult = cleanup.tabs ? record(cleanup.tabs) : null;
		const clean = !cleanup.stopError && !cleanup.socketError && !cleanup.tabError && !cleanup.trashError && tabResult?.ownedRemaining === 0 && tabResult.activeUnchanged === true && added.length === 0;
		checks.push({ name: "owned processes and tabs cleaned; no production-home additions", pass: clean, detail: cleanup });
		save(join(evidenceDir, "cleanup.json"), cleanup);
		save(join(evidenceDir, "checks.json"), { ...report, checks, pass: !report.error && checks.every((c) => c.pass), at: new Date().toISOString() });
		console.log(`QA_RESULT ${!report.error && checks.every((c) => c.pass) ? "PASS" : "FAIL"} ${scrub(evidenceDir)}`);
		process.exitCode = !report.error && checks.every((c) => c.pass) ? 0 : 1;
	}
}

if (process.env.FAKE_MODEL_PORT) scriptedModelServer();
else await runQa();
