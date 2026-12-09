import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { omoAi } from "../../src/engine/omo-ai.ts";
import { installedVersions, omoUnderTest } from "../contract/harness.ts";
import { seed, settleLiveRequest, type Seed } from "./agent-collaboration-web-seed.ts";
import { startInboxServer } from "./inbox-server.ts";

/**
 * Browser QA of the agent collaboration web surface (agent-collaboration-292 task 11, C-10; owner gap Q-11/Q-17 after the
 * 294 caller helper) against an isolated gateway with the fake model, driven through the Aside CLI REPL (first in the
 * browser order): each step opens its own tab, acts, prints `CHECK <json>`, `SHOT <name> <base64 png>` and
 * `BYTES <name> <base64>` lines and closes the tab. The requests are seeded through the real Store admission path
 * (acceptAgentRequest, claim, consume, settle, commitAgentResult, owner cancel) before the gateway opens the database, so
 * the cards read the same stored events and owner listing the engine path produces; the engine path itself is task 12's
 * proof. The owner actions (cancel, download) are the real page's: web/app.js takes the HttpOnly client cookie and the page
 * nonce from POST /api/agent-tool-client itself and sends them with the owner call; this fixture only observes the page's
 * fetches, the Blob it hands to the browser's save path, and the gateway's answers. One step blocks that issue call to show
 * the honest refusal; one step restarts the gateway (the live request settles while it is stopped) to show the reconnect,
 * the cancel_requested -> cancelled transition and the renewal of a client the restart invalidated.
 * Run it inside the heavy test slot:
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/agent-collaboration-web-qa.ts [evidence-dir]
 */
/**
 * An agent session served by the production slot bridge inherits the slot identity: src/cli/launchd.ts sets
 * ZGW_RUNTIME_SLOT/ZGW_RUNTIME_ENGINE for the slot bridge and host/omo-bridge/bridge.ts hands its whole environment to the
 * OMO child. The harness strips only RPC_* control variables, so an isolated bridge started from such a session enters slot
 * mode in its fresh home, finds no active slot in run/runtime-slots.json and exits 0 before "omo bridge: ws://" (the
 * symptom of dev bug 309). This fixture owns its process: the slot identity goes before the gateway and the bridge inherit it.
 */
const RUNTIME_SLOT_ENV = ["ZGW_RUNTIME_SLOT", "ZGW_RUNTIME_ENGINE"] as const;
const scrubbedEnv = RUNTIME_SLOT_ENV.filter((key) => process.env[key] !== undefined);
for (const key of scrubbedEnv) delete process.env[key];

const evidenceDir = resolve(process.argv[2] ?? ".omo/evidence/agent-collaboration-292/takeover-56c69b17/gaps/owner");
mkdirSync(join(evidenceDir, "downloads"), { recursive: true });

/** The Korean lines the cards show (web/i18n/agents.js); the UI language is set to ko before the steps. */
const TEXT = {
	cancelRequested: "취소를 요청했습니다. 에이전트가 멈추면 상태가 확정됩니다.",
	cancelOwnerRequired: "게이트웨이가 이 브라우저를 소유자로 인정하지 않아 요청을 취소하지 못했습니다.",
	downloadDone: (name: string) => `${name}을(를) 저장했습니다. 검증값이 일치합니다.`,
	downloadOwnerRequired: (name: string) => `${name}을(를) 내려받지 못했습니다: 이 브라우저가 소유자로 인정되지 않았습니다`,
};
const CLIENT_PATH = "/api/agent-tool-client";

interface SavedFile { readonly name: string; readonly file: string; readonly bytes: number; readonly sha256: string }
interface StepResult { readonly name: string; readonly ok: boolean; readonly checks: Record<string, unknown>[]; readonly shots: string[]; readonly files: SavedFile[]; readonly error: string | null; readonly ms: number }

function tilde(text: string): string {
	const home = process.env.HOME;
	return home ? text.replaceAll(home, "~") : text;
}

async function runStep(name: string, code: string): Promise<StepResult> {
	const started = performance.now();
	const child = Bun.spawn(["aside", "repl", code], { cwd: evidenceDir, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	const exit = await child.exited;
	const checks: Record<string, unknown>[] = [];
	const shots: string[] = [];
	const files: SavedFile[] = [];
	let error: string | null = exit === 0 ? null : `exit ${exit}: ${tilde(stderr.trim().split("\n").at(-1) ?? "")}`;
	for (const line of stdout.split("\n")) {
		if (line.startsWith("CHECK ")) {
			try { checks.push(JSON.parse(line.slice(6))); } catch { checks.push({ raw: line.slice(6, 300) }); }
		} else if (line.startsWith("SHOT ")) {
			const [, shot, data] = line.split(" ", 3);
			if (shot && data) {
				writeFileSync(join(evidenceDir, `${shot}.png`), Buffer.from(data, "base64"));
				shots.push(`${shot}.png`);
			}
		} else if (line.startsWith("BYTES ")) {
			// The Blob the page handed to the browser's save path (URL.createObjectURL + <a download>): hashed here with node's
			// sha256, independently of the page's own crypto.subtle digest.
			const [, fileName, data] = line.split(" ", 3);
			if (fileName && data) {
				const bytes = Buffer.from(data, "base64");
				const file = join("downloads", `${name}-${fileName}`);
				writeFileSync(join(evidenceDir, file), bytes);
				files.push({ name: fileName, file, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
			}
		} else if (line.startsWith("STEP_ERROR ")) error = tilde(line.slice(11));
	}
	if (!error && /\[error/.test(stdout)) error = tilde(stdout.split("\n").filter((line) => /error/i.test(line)).join(" | ").slice(0, 500));
	const ok = error === null && checks.length > 0 && checks.every((check) => check.pass !== false);
	console.log(`QA_STEP ${name} ok=${ok} shots=${shots.length} checks=${checks.length} files=${files.length}${error ? ` error=${error}` : ""}`);
	for (const check of checks) console.log(`QA_CHECK ${name} ${JSON.stringify(check)}`);
	return { name, ok, checks, shots, files, error, ms: Math.round(performance.now() - started) };
}

const helpers = (webUrl: string) => `
const WEB = ${JSON.stringify(webUrl)};
const TEXT = ${JSON.stringify({ cancelRequested: TEXT.cancelRequested, cancelOwnerRequired: TEXT.cancelOwnerRequired })};
const checks = [];
const check = (name, pass, detail) => { const row = { name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }; checks.push(row); console.log("CHECK " + JSON.stringify(row)); };
const shot = async (name) => { const buf = await page.screenshot(); const bytes = buf instanceof Uint8Array ? buf : (buf?.buffer instanceof Uint8Array ? buf.buffer : Buffer.from(buf)); console.log("SHOT " + name + " " + Buffer.from(bytes).toString("base64")); };
const q = (selector) => JSON.stringify(selector);
const text = async (selector) => page.evaluate("(document.querySelector(" + q(selector) + ")?.textContent ?? '')");
const count = async (selector) => page.evaluate("document.querySelectorAll(" + q(selector) + ").length");
const shown = (selector) => "(() => { const el = document.querySelector(" + q(selector) + "); return Boolean(el) && !el.hidden && el.getClientRects().length > 0; })()";
const until = async (name, expr, timeout = 20000) => { await page.evaluate("new Promise((resolve, reject) => { const ready = () => Boolean(" + expr + "); if (ready()) return resolve(true); const observer = new MutationObserver(() => { if (ready()) { observer.disconnect(); clearTimeout(timer); resolve(true); } }); observer.observe(document.documentElement, {subtree:true, childList:true, attributes:true, characterData:true}); const timer = setTimeout(() => { observer.disconnect(); reject(new Error(" + JSON.stringify("timeout waiting for " + name) + ")); }, " + timeout + "); })") };
const visible = (selector, timeout) => until("visible " + selector, shown(selector), timeout);
const click = async (selector) => page.locator(selector).first().click();
const sizeOf = () => page.evaluate("({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio, dark: matchMedia('(prefers-color-scheme: dark)').matches, secure: isSecureContext, host: location.host })");
const cardOf = (id) => ".collaboration-card[data-request-id=" + JSON.stringify(id) + "]";
const cardFacts = () => page.evaluate(${JSON.stringify(`[...document.querySelectorAll('.collaboration-card')].map((el) => { const r = el.getBoundingClientRect(); return { id: el.dataset.requestId, state: el.querySelector('.collab-state')?.textContent ?? '', stateKey: el.dataset.state, kind: el.querySelector('.collab-kind')?.textContent ?? '', title: el.querySelector('.collab-title')?.textContent ?? '', parties: el.querySelector('.collab-parties')?.textContent ?? '', cancel: el.querySelectorAll('[data-action=collaboration-cancel]').length, recheck: el.querySelectorAll('[data-action=collaboration-recheck]').length, files: [...el.querySelectorAll('[data-artifact-id]')].map((li) => li.dataset.artifactId), fileDigests: [...el.querySelectorAll('[data-artifact-id]')].map((li) => ({ id: li.dataset.artifactId, name: li.dataset.name ?? null, sha256: li.dataset.sha256 ?? null })), downloads: el.querySelectorAll('[data-action=collaboration-download]').length, result: el.querySelector('.collab-result .collab-text')?.textContent ?? '', notes: [...el.querySelectorAll('.collab-note')].map((n) => n.textContent), line: el.querySelector('.collab-line')?.textContent ?? '', textLength: el.textContent.trim().length, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), overflow: el.scrollWidth > el.clientWidth + 1, viewport: innerWidth }; })`)});
const uniqueCards = (facts) => new Set(facts.map((f) => f.id)).size === facts.length;
const pageOverflow = () => page.evaluate("document.documentElement.scrollWidth > innerWidth + 1 || document.getElementById('messages').scrollWidth > document.getElementById('messages').clientWidth + 1");
// Observation only: the page's own fetches (url, method, status, error code), the Blob it hands to URL.createObjectURL, the
// <a download> click, and the connection state. With block=true the issue call POST /api/agent-tool-client fails as if the
// owner helper were unreachable, so the page cannot obtain a client; every other call reaches the gateway unchanged.
const instrument = (block) => page.evaluate("(() => { if (window.__qa) return 'already'; const qa = window.__qa = { log: [], blobs: [], saves: [], conn: [], block: " + JSON.stringify(Boolean(block)) + " }; const realFetch = window.fetch.bind(window); window.fetch = async (input, init) => { const url = typeof input === 'string' ? input : (input?.url ?? String(input)); const method = (init?.method ?? 'GET').toUpperCase(); if (qa.block && url === " + q(${JSON.stringify(CLIENT_PATH)}) + ") { qa.log.push({ url, method, status: 0, code: 'qa_helper_blocked' }); throw new TypeError('QA: owner helper unreachable'); } try { const res = await realFetch(input, init); let code = null; if (!res.ok) { try { code = (await res.clone().json())?.error ?? null; } catch {} } qa.log.push({ url, method, status: res.status, code }); return res; } catch (error) { qa.log.push({ url, method, status: 0, code: String(error?.message ?? error) }); throw error; } }; const realObjectUrl = URL.createObjectURL.bind(URL); URL.createObjectURL = (blob) => { qa.blobs.push(blob); return realObjectUrl(blob); }; const realClick = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) qa.saves.push({ download: this.download, scheme: this.href.split(':')[0] }); return realClick.call(this); }; const avatar = document.getElementById('head-avatar'); const live = () => avatar.classList.contains('live'); qa.conn.push(live()); new MutationObserver(() => { if (qa.conn.at(-1) !== live()) qa.conn.push(live()); }).observe(avatar, { attributes: true, attributeFilter: ['class'] }); return 'installed'; })()");
const fetchLog = () => page.evaluate("window.__qa.log");
const saves = () => page.evaluate("window.__qa.saves");
const connLog = () => page.evaluate("window.__qa.conn");
const issueCalls = (log) => log.filter((c) => c.method === "POST" && c.url === ${JSON.stringify(CLIENT_PATH)});
const cancelCalls = (log) => log.filter((c) => c.method === "POST" && c.url.endsWith("/cancel"));
const downloadCalls = (log) => log.filter((c) => c.method === "POST" && c.url.includes("/api/agent-collaboration/artifacts/"));
const refusedOwner = (c) => c.status === 403 && (c.code === "agent_tool_client_required" || c.code === "page_nonce_invalid");
const capturedBlob = () => page.evaluate("(async () => { const blob = window.__qa.blobs.at(-1); if (!blob) return null; const buf = await blob.arrayBuffer(); const digest = await crypto.subtle.digest('SHA-256', buf); const bytes = new Uint8Array(buf); let bin = ''; for (const b of bytes) bin += String.fromCharCode(b); return { size: bytes.length, type: blob.type, sha256: [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join(''), b64: btoa(bin), secure: isSecureContext }; })()");
const sansBytes = (blob) => blob ? { size: blob.size, type: blob.type, sha256: blob.sha256, secure: blob.secure } : null;
let tab = null;
let scheme = "not requested";
const emulate = async (colorScheme) => { try { await page.emulateMedia({ colorScheme }); scheme = colorScheme + ":set"; } catch (error) { scheme = colorScheme + ":unsupported: " + (error?.message ?? error); } };
`;

const open = (width: number, height: number, colorScheme: "light" | "dark") => `
try {
	tab = await openTab(WEB + "/api/health");
	await page.evaluate("localStorage.setItem('zgw.tour.done', '1')");
	let viewport = "set";
	try { await page.setViewportSize({ width: ${width}, height: ${height} }); } catch (error) { viewport = "unsupported: " + (error?.message ?? error); }
	await emulate(${JSON.stringify(colorScheme)});
	await page.goto(WEB);
	const size = await sizeOf();
	check("viewport ${width}x${height} ${colorScheme}", size.width === ${width} && size.height === ${height}, { requested: [${width}, ${height}], viewport, size, scheme });
	await visible("#composer");
`;

const finish = `
} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify({ name: error?.name ?? null, message: error?.message ?? String(error), stack: String(error?.stack ?? "").split("\\n").slice(0, 4) }));
} finally {
	if (tab) await closeTab(tab).catch(() => {});
}
console.log("CHECKS " + checks.length);
`;

const reference = (webUrl: string, name: string) => `${helpers(webUrl)}
try {
	tab = await openTab(WEB + "/api/health");
	const size = await sizeOf();
	check(${JSON.stringify(name)}, size.width > 0 && size.height > 0, size);
${finish}`;

/** Main's five cards are read; the owner-cancelled live request reads running before the owner acts, cancelled after the restart. */
const mainCards = `
	await until("five cards in main", "document.querySelectorAll('.collaboration-card').length >= 5", 30000);
	await until("kinds from the owner listing", "document.querySelectorAll('.collaboration-card .collab-kind').length >= 5", 30000);
`;

const mainConversation = (webUrl: string, seed: Seed, width: number, height: number, colorScheme: "light" | "dark", phase: "before" | "after") => `${helpers(webUrl)}${open(width, height, colorScheme)}${mainCards}
	const facts = await cardFacts();
	const byId = Object.fromEntries(facts.map((f) => [f.id, f]));
	const R = ${JSON.stringify(seed.requests)};
	const liveState = ${JSON.stringify(phase === "before" ? "진행 중" : "취소됨")};
	check("one card per seeded request, none duplicated or blank", facts.length === 5 && uniqueCards(facts) && facts.every((f) => f.textLength > 40) && [R.completed, R.failed, R.running, R.unresolved, R.live].every((id) => byId[id]), facts.map((f) => [f.id, f.textLength]));
	check("state words: completed, failed, running, delivery unconfirmed, live " + liveState + "; nothing uncertain reads as done", byId[R.completed]?.state === "완료" && byId[R.failed]?.state === "실패" && byId[R.running]?.state === "진행 중" && byId[R.unresolved]?.state === "전달 미확인" && byId[R.live]?.state === liveState && facts.filter((f) => f.state === "완료").length === 1, facts.map((f) => [f.id, f.state, f.stateKey]));
	check("kind tags from the listing: task, task, task, question, task", byId[R.completed]?.kind === "작업" && byId[R.failed]?.kind === "작업" && byId[R.running]?.kind === "작업" && byId[R.unresolved]?.kind === "질문" && byId[R.live]?.kind === "작업", facts.map((f) => f.kind));
	// The owner listing names each request's targetAgent, so a sent card names its recipient (web/collaboration.js cardView); the
	// generic 다른 에이전트 is only for a row without one and 삭제된 에이전트 for a target that is gone. Each seeded request has a live recipient.
	const recipients = { [R.completed]: "요약가", [R.failed]: "요약가", [R.unresolved]: "요약가", [R.running]: "검토자", [R.live]: "기록자" };
	check("main's cards are sent requests naming the sender and their own recipient", facts.length === 5 && facts.every((f) => f.title === "보낸 협업 요청" && f.parties.includes("보낸 쪽 ") && f.parties.endsWith("받는 쪽 " + recipients[f.id]) && !f.parties.includes("다른 에이전트") && !f.parties.includes("삭제된 에이전트")), facts.map((f) => [f.id, f.parties]));
	check("cancel only on the requests that can still move; recheck on every card", byId[R.running]?.cancel === 1 && byId[R.unresolved]?.cancel === 1 && byId[R.live]?.cancel === ${phase === "before" ? 1 : 0} && byId[R.completed]?.cancel === 0 && byId[R.failed]?.cancel === 0 && facts.every((f) => f.recheck === 1), facts.map((f) => [f.id, f.cancel, f.recheck]));
	check("the completed card carries the result text and its file (manifest digest) with a download action", byId[R.completed]?.result.includes("요약:") && byId[R.completed]?.files.length === 1 && byId[R.completed]?.files[0] === ${JSON.stringify(seed.artifact.id)} && byId[R.completed]?.fileDigests[0]?.sha256 === ${JSON.stringify(seed.artifact.sha256)} && byId[R.completed]?.fileDigests[0]?.name === ${JSON.stringify(seed.artifact.name)} && byId[R.completed]?.downloads === 1, byId[R.completed]);
	check("the failed card carries the failure text", byId[R.failed]?.result.includes("요약하지 못했습니다"), byId[R.failed]?.result);
	check("the unconfirmed card explains itself", byId[R.unresolved]?.notes.some((n) => n.includes("확인하지 못했습니다")), byId[R.unresolved]?.notes);
	check("no card clips or overflows at this width", facts.every((f) => f.left >= 0 && f.right <= f.viewport && !f.overflow) && !(await pageOverflow()), facts.map((f) => [f.left, f.right, f.viewport, f.overflow]));
	await shot(${JSON.stringify(`${width >= 1000 ? "desktop" : "mobile"}-${colorScheme}${phase === "after" ? "-after" : ""}`)});
${finish}`;

const openAgent = `
	const openAgent = async (name) => { await page.evaluate("(() => { const row = [...document.querySelectorAll('#agent-list li[data-conv]')].find((li) => li.textContent.includes(" + q(name) + ")); row.click(); return true; })()"); await visible("#agent-head"); };
	const openMain = async () => { await page.evaluate("(() => { document.querySelector('#conv-list li').click(); return true; })()"); };
`;

const agentConversations = (webUrl: string, seed: Seed) => `${helpers(webUrl)}${open(1440, 900, "dark")}
	const R = ${JSON.stringify(seed.requests)};
	await visible("#agent-list li[data-conv]");${openAgent}
	await openAgent("요약가");
	await until("cards in 요약가", "document.querySelectorAll('.collaboration-card').length >= 4", 30000);
	await until("kinds in 요약가", "document.querySelectorAll('.collaboration-card .collab-kind').length >= 4", 30000);
	let facts = await cardFacts();
	let byId = Object.fromEntries(facts.map((f) => [f.id, f]));
	check("요약가 shows three received requests and the one it sent, none duplicated, nothing from the other conversations", facts.length === 4 && uniqueCards(facts) && [R.completed, R.failed, R.unresolved].every((id) => byId[id]?.title === "받은 협업 요청") && byId[R.cancelRequested]?.title === "보낸 협업 요청" && !byId[R.running] && !byId[R.live], facts.map((f) => [f.id, f.title]));
	check("received cards name main as the sender and 요약가 as the recipient", [R.completed, R.failed, R.unresolved].every((id) => byId[id]?.parties.includes("받는 쪽 요약가")) && byId[R.cancelRequested]?.parties.includes("보낸 쪽 요약가"), facts.map((f) => f.parties));
	check("the answered requests read as replied and the cancelled one as cancel requested with its cancel still offered", byId[R.completed]?.notes.includes("회신 보냄") && byId[R.failed]?.notes.includes("회신 보냄") && byId[R.cancelRequested]?.state === "취소 요청됨" && byId[R.cancelRequested]?.cancel === 1 && byId[R.cancelRequested]?.kind === "질문", facts.map((f) => [f.id, f.state, f.notes, f.cancel]));
	check("the delivery the gateway could not confirm is marked on the receiving side too", byId[R.unresolved]?.state === "전달 미확인" && byId[R.unresolved]?.notes.length >= 1, byId[R.unresolved]);
	check("no card clips in the agent conversation", facts.every((f) => f.left >= 0 && f.right <= f.viewport && !f.overflow) && !(await pageOverflow()), facts.map((f) => [f.left, f.right, f.overflow]));
	await shot("desktop-dark-agent-a");
	await openAgent("검토자");
	await until("cards in 검토자", "document.querySelectorAll('.collaboration-card').length >= 2", 30000);
	await until("kinds in 검토자", "document.querySelectorAll('.collaboration-card .collab-kind').length >= 2", 30000);
	facts = await cardFacts();
	byId = Object.fromEntries(facts.map((f) => [f.id, f]));
	check("검토자 shows the question from 요약가 (cancel requested) and the running task from main, none from other conversations", facts.length === 2 && uniqueCards(facts) && byId[R.cancelRequested]?.parties.includes("보낸 쪽 요약가") && byId[R.cancelRequested]?.state === "취소 요청됨" && byId[R.running]?.state === "진행 중" && byId[R.running]?.cancel === 1 && !byId[R.completed] && !byId[R.live], facts.map((f) => [f.id, f.state, f.parties]));
	await shot("desktop-dark-agent-b");
	await openAgent("기록자");
	await until("cards in 기록자", "document.querySelectorAll('.collaboration-card').length >= 1", 30000);
	await until("kinds in 기록자", "document.querySelectorAll('.collaboration-card .collab-kind').length >= 1", 30000);
	facts = await cardFacts();
	byId = Object.fromEntries(facts.map((f) => [f.id, f]));
	check("기록자 shows only the live task it received from main, running with its cancel offered", facts.length === 1 && byId[R.live]?.title === "받은 협업 요청" && byId[R.live]?.parties.includes("받는 쪽 기록자") && byId[R.live]?.state === "진행 중" && byId[R.live]?.cancel === 1 && byId[R.live]?.kind === "작업", facts.map((f) => [f.id, f.title, f.state, f.parties]));
	await shot("desktop-dark-agent-c");
	await click("#agent-manage");
	await visible("#pe-agent-list [data-act=edit]");
	await page.evaluate("(() => { const li = [...document.querySelectorAll('#pe-agent-list li')].find((row) => row.textContent.includes('요약가')); li.querySelector('[data-act=edit]').click(); return true; })()");
	await visible("#pe-form");
	await visible("#pe-field-collaboration-targets");
	await page.evaluate("(() => { document.getElementById('pe-field-collaboration-targets').scrollIntoView({ block: 'center' }); return true; })()");
	await shot("desktop-dark-editor-targets");
	const targets = await page.evaluate("[...document.querySelectorAll('#pe-field-collaboration-targets .pe-target')].map((el) => ({ id: el.dataset.agentId, name: el.querySelector('.pe-target-name')?.textContent, checked: el.querySelector('input').checked, missing: el.classList.contains('missing'), tag: el.querySelector('.pe-skill-missing')?.textContent ?? null }))");
	check("the targets row lists 검토자 checked, 기록자 unchecked, the deleted id as missing, and never 요약가 itself", targets.length === 3 && targets.some((t) => t.id === ${JSON.stringify(seed.agentB)} && t.name === "검토자" && t.checked && !t.missing) && targets.some((t) => t.id === ${JSON.stringify(seed.agentC)} && t.name === "기록자" && !t.checked && !t.missing) && targets.some((t) => t.id === "deadbeef" && t.missing && t.checked && t.tag === "없음") && !targets.some((t) => t.id === ${JSON.stringify(seed.agentA)}), targets);
	const labels = await page.evaluate("(() => { const row = document.querySelector('#pe-form .pe-row[data-field=\\"collaboration.targets\\"]'); const group = document.querySelector('#pe-form .pe-row[data-field=\\"collaboration\\"], #pe-form [data-field=\\"collaboration\\"]'); return { label: row?.querySelector('.pe-label')?.childNodes[0]?.textContent ?? '', help: row?.querySelector('.pe-label small')?.textContent ?? '', group: document.body.textContent.includes('협업') }; })()");
	check("the row is labelled in Korean with its one-way explanation", labels.label === "요청을 보낼 수 있는 에이전트" && labels.help.includes("한 방향") && labels.group, labels);
	await page.locator("#pe-field-collaboration-targets input[value=" + JSON.stringify(${JSON.stringify(seed.agentB)}) + "]").first().uncheck();
	const afterUncheck = await page.evaluate("[...document.querySelectorAll('#pe-field-collaboration-targets input')].map((el) => [el.value, el.checked])");
	await page.locator("#pe-field-collaboration-targets input[value=" + JSON.stringify(${JSON.stringify(seed.agentB)}) + "]").first().check();
	const afterCheck = await page.evaluate("[...document.querySelectorAll('#pe-field-collaboration-targets input')].map((el) => [el.value, el.checked])");
	const entry = (rows, id) => rows.find((r) => r[0] === id)?.[1] ?? null;
	check("unchecking and checking a target round-trips without touching the other entries", entry(afterUncheck, ${JSON.stringify(seed.agentB)}) === false && entry(afterUncheck, "deadbeef") === true && entry(afterUncheck, ${JSON.stringify(seed.agentC)}) === false && entry(afterCheck, ${JSON.stringify(seed.agentB)}) === true && entry(afterCheck, "deadbeef") === true && entry(afterCheck, ${JSON.stringify(seed.agentC)}) === false, { afterUncheck, afterCheck });
	const origins = await page.evaluate("[...document.querySelectorAll('#pe-files-source .pe-file')].map((li) => ({ path: li.dataset.path, origin: li.querySelector('.pe-file-origin')?.textContent ?? null }))");
	check("source files carry their origin: the upload and the collaboration copy", origins.some((f) => f.path === "source/my-notes.md" && f.origin === "직접 올림") && origins.some((f) => f.path === "source/received-brief.txt" && f.origin === "협업 사본"), origins);
	await page.evaluate("(() => { document.querySelector('.pe-file[data-path=\\"source/received-brief.txt\\"] .pe-file-delete').click(); return true; })()");
	await visible(".pe-file-confirm");
	const confirmText = await text(".pe-file-confirm .inbox-dismiss-text");
	check("deleting a collaboration copy explains that only this copy goes, not the sender's original", confirmText.includes("협업 사본") && confirmText.includes("원본"), confirmText);
	await click(".pe-file-confirm [data-act=keep-file]");
	const editorOverflow = await page.evaluate("document.getElementById('pe-form').scrollWidth > document.getElementById('pe-form').clientWidth + 1");
	check("the editor does not overflow with the new row", !editorOverflow);
	await shot("desktop-dark-editor-files");
${finish}`;

const mobileEditor = (webUrl: string, seed: Seed) => `${helpers(webUrl)}${open(390, 844, "dark")}
	await visible("#toggle-agents");
	await click("#toggle-agents");
	await visible("#pe-agent-list [data-act=edit]");
	await page.evaluate("(() => { const li = [...document.querySelectorAll('#pe-agent-list li')].find((row) => row.textContent.includes('요약가')); li.querySelector('[data-act=edit]').click(); return true; })()");
	await visible("#pe-form");
	await visible("#pe-field-collaboration-targets");
	await page.evaluate("(() => { document.getElementById('pe-field-collaboration-targets').scrollIntoView({ block: 'center' }); return true; })()");
	const rects = await page.evaluate("(() => { const row = document.querySelector('#pe-form .pe-row[data-field=\\"collaboration.targets\\"]'); const r = row.getBoundingClientRect(); const inputs = [...row.querySelectorAll('input')].map((el) => el.getBoundingClientRect().right); return { left: Math.round(r.left), right: Math.round(r.right), viewport: innerWidth, inputsRight: inputs.map(Math.round), formOverflow: document.getElementById('pe-form').scrollWidth > document.getElementById('pe-form').clientWidth + 1, docOverflow: document.documentElement.scrollWidth > innerWidth + 1, targets: row.querySelectorAll('.pe-target').length }; })()");
	check("the targets row fits the phone width with all three entries", rects.targets === 3 && rects.right <= rects.viewport && rects.inputsRight.every((x) => x <= rects.viewport) && !rects.formOverflow && !rects.docOverflow, rects);
	await shot("mobile-dark-editor-targets");
${finish}`;

/** Q-11 (web): the page cannot obtain a client (the issue call fails), so the gateway refuses the owner actions and the cards say so. */
const ownerRefused = (webUrl: string, seed: Seed) => `${helpers(webUrl)}${open(1440, 900, "dark")}${mainCards}
	const R = ${JSON.stringify(seed.requests)};
	check("the observation hooks are installed with the issue call blocked", (await instrument(true)) === "installed");
	await click(cardOf(R.live) + " [data-action=collaboration-cancel]");
	await until("cancel answer", "(document.querySelector(" + q(cardOf(R.live) + " .collab-line") + ")?.textContent ?? '').length > 0", 20000);
	let facts = await cardFacts();
	const live = facts.find((f) => f.id === R.live);
	let log = await fetchLog();
	check("cancel without the owner client: the page tried the issue call (blocked), the gateway answered 403 to every cancel, the card says the browser was not accepted and keeps its state", live?.line === TEXT.cancelOwnerRequired && live?.state === "진행 중" && live?.cancel === 1 && issueCalls(log).length >= 1 && issueCalls(log).every((c) => c.status === 0) && cancelCalls(log).length >= 1 && cancelCalls(log).every(refusedOwner), { line: live?.line, state: live?.state, cancel: live?.cancel, issue: issueCalls(log), cancels: cancelCalls(log) });
	await click(cardOf(R.completed) + " [data-action=collaboration-download]");
	await until("download answer", "(document.querySelector(" + q(cardOf(R.completed) + " .collab-line") + ")?.textContent ?? '').length > 0", 20000);
	facts = await cardFacts();
	const completed = facts.find((f) => f.id === R.completed);
	log = await fetchLog();
	const blobs = await page.evaluate("window.__qa.blobs.length");
	check("download without the owner client: the gateway answered 403, nothing was handed to the browser's save path, the card says why", completed?.line === ${JSON.stringify(TEXT.downloadOwnerRequired(seed.artifact.name))} && downloadCalls(log).length >= 1 && downloadCalls(log).every(refusedOwner) && blobs === 0 && (await saves()).length === 0, { line: completed?.line, downloads: downloadCalls(log), blobs });
	await shot("desktop-dark-owner-refused");
${finish}`;

/** Q-11 owner cancel (running -> cancel_requested) and Q-17 download (bytes == result digest) with the page's own client, then a reload. */
const ownerActions = (webUrl: string, seed: Seed) => `${helpers(webUrl)}${open(1440, 900, "dark")}${mainCards}
	const R = ${JSON.stringify(seed.requests)};
	const NAME = ${JSON.stringify(seed.artifact.name)};
	const SHA = ${JSON.stringify(seed.artifact.sha256)};
	check("the observation hooks are installed", (await instrument(false)) === "installed");
	await click(cardOf(R.live) + " [data-action=collaboration-cancel]");
	await until("cancel answer", "(document.querySelector(" + q(cardOf(R.live) + " .collab-line") + ")?.textContent ?? '').length > 0", 20000);
	let facts = await cardFacts();
	const live = facts.find((f) => f.id === R.live);
	let log = await fetchLog();
	const issuedBeforeCancel = log.findIndex((c) => c.method === "POST" && c.url === ${JSON.stringify(CLIENT_PATH)} && c.status === 200);
	const cancelAt = log.findIndex((c) => c.method === "POST" && c.url.endsWith("/cancel"));
	check("owner cancel of the running request: the page took its client from POST /api/agent-tool-client (200) before the cancel, the gateway accepted it (200) and the card reads cancel requested with the cancel still offered", live?.state === "취소 요청됨" && live?.stateKey === "cancel_requested" && live?.line === TEXT.cancelRequested && live?.cancel === 1 && issuedBeforeCancel >= 0 && cancelAt > issuedBeforeCancel && cancelCalls(log).length === 1 && cancelCalls(log)[0].status === 200, { state: live?.state, stateKey: live?.stateKey, line: live?.line, cancel: live?.cancel, calls: log.filter((c) => c.method === "POST") });
	const issuesAfterCancel = issueCalls(log).length;
	await click(cardOf(R.completed) + " [data-action=collaboration-download]");
	await until("download answer", "(document.querySelector(" + q(cardOf(R.completed) + " .collab-line") + ")?.textContent ?? '').length > 0", 20000);
	facts = await cardFacts();
	const completed = facts.find((f) => f.id === R.completed);
	log = await fetchLog();
	const blob = await capturedBlob();
	const saved = await saves();
	check("download of the sealed result file: the gateway served it to the proven owner (200), the page verified header, manifest and its own digest, and the bytes it handed to the browser's save path hash to the result digest", completed?.line === ${JSON.stringify(TEXT.downloadDone(seed.artifact.name))} && downloadCalls(log).length === 1 && downloadCalls(log)[0].status === 200 && blob !== null && blob.secure === true && blob.sha256 === SHA && completed?.fileDigests[0]?.sha256 === SHA && saved.length === 1 && saved[0].download === NAME && saved[0].scheme === "blob", { line: completed?.line, downloads: downloadCalls(log), blob: sansBytes(blob), saved, manifest: completed?.fileDigests });
	check("the download reused the client the cancel obtained: no second issue call", issueCalls(log).length === issuesAfterCancel, { issues: issueCalls(log).length });
	if (blob) console.log("BYTES " + NAME + " " + blob.b64);
	await shot("desktop-dark-owner-actions");
	await page.goto(WEB);
	await visible("#composer");${mainCards}
	facts = await cardFacts();
	const byId = Object.fromEntries(facts.map((f) => [f.id, f]));
	check("a reload replays the same events once: five cards, none duplicated; the cancelled request reads cancel requested, the others keep their states", facts.length === 5 && uniqueCards(facts) && byId[R.live]?.state === "취소 요청됨" && byId[R.live]?.cancel === 1 && byId[R.completed]?.state === "완료" && byId[R.running]?.state === "진행 중" && byId[R.failed]?.state === "실패" && byId[R.unresolved]?.state === "전달 미확인", facts.map((f) => [f.id, f.state]));
	await shot("desktop-dark-owner-actions-reload");
${finish}`;

/** Reconnect: the gateway restarts under the open page (the live request settles while it is stopped); the resumed screen shows the cards once, cancel_requested -> cancelled, and an owner action renews the client the restart dropped. */
const reconnect = (webUrl: string, seed: Seed, controlUrl: string) => `${helpers(webUrl)}${open(1440, 900, "dark")}${mainCards}
	const R = ${JSON.stringify(seed.requests)};
	const NAME = ${JSON.stringify(seed.artifact.name)};
	const SHA = ${JSON.stringify(seed.artifact.sha256)};
	const CONTROL = ${JSON.stringify(controlUrl)};
	check("the observation hooks are installed", (await instrument(false)) === "installed");
	await click(cardOf(R.completed) + " [data-action=collaboration-download]");
	await until("first download", "window.__qa.saves.length >= 1", 20000);
	let facts = await cardFacts();
	let blob = await capturedBlob();
	let log = await fetchLog();
	check("before the restart: the page obtains a client and the download verifies", facts.find((f) => f.id === R.completed)?.line === ${JSON.stringify(TEXT.downloadDone(seed.artifact.name))} && blob?.sha256 === SHA && issueCalls(log).length >= 1 && downloadCalls(log).every((c) => c.status === 200), { blob: sansBytes(blob), calls: log.filter((c) => c.method === "POST") });
	const callsBeforeRestart = log.length;
	let restart = null;
	try { restart = await (await fetch(CONTROL + "/restart")).json(); } catch (error) { restart = await page.evaluate("fetch(" + q(CONTROL + "/restart") + ").then((res) => res.json())"); }
	check("the gateway restarted; while it was stopped the live request's execution settled and the store finalized it: cancel_requested -> cancelled", restart?.ok === true && restart?.settled?.before === "cancel_requested" && restart?.settled?.after === "cancelled", restart);
	await until("the page lost and regained its connection", "window.__qa.conn.includes(false) && document.getElementById('head-avatar').classList.contains('live')", 60000);
	await until("cancelled after settle", "(document.querySelector(" + q(cardOf(R.live) + " .collab-state") + ")?.textContent ?? '') === '취소됨'", 30000);
	facts = await cardFacts();
	let byId = Object.fromEntries(facts.map((f) => [f.id, f]));
	const conn = await connLog();
	check("after the reconnect the same screen shows each card once; the cancelled request reads cancelled (no cancel offered), the others keep their states", facts.length === 5 && uniqueCards(facts) && byId[R.live]?.state === "취소됨" && byId[R.live]?.stateKey === "cancelled" && byId[R.live]?.cancel === 0 && byId[R.completed]?.state === "완료" && byId[R.running]?.state === "진행 중" && byId[R.failed]?.state === "실패" && byId[R.unresolved]?.state === "전달 미확인" && conn.includes(false) && conn.at(-1) === true, { states: facts.map((f) => [f.id, f.state]), conn });
	await shot("desktop-dark-reconnect");
	await click(cardOf(R.completed) + " [data-action=collaboration-download]");
	await until("download after the restart", "window.__qa.saves.length >= 2", 20000);
	facts = await cardFacts();
	blob = await capturedBlob();
	log = await fetchLog();
	const after = log.slice(callsBeforeRestart);
	const refusedAt = after.findIndex((c) => c.method === "POST" && c.url.includes("/api/agent-collaboration/artifacts/") && c.status === 403 && c.code === "agent_tool_client_required");
	const renewedAt = after.findIndex((c, i) => i > refusedAt && c.method === "POST" && c.url === ${JSON.stringify(CLIENT_PATH)} && c.status === 200);
	const servedAt = after.findIndex((c, i) => i > renewedAt && c.method === "POST" && c.url.includes("/api/agent-collaboration/artifacts/") && c.status === 200);
	check("after the restart the old client is refused once (403 agent_tool_client_required), the page renews it (POST /api/agent-tool-client 200) and the download succeeds with the same digest", refusedAt >= 0 && renewedAt > refusedAt && servedAt > renewedAt && facts.find((f) => f.id === R.completed)?.line === ${JSON.stringify(TEXT.downloadDone(seed.artifact.name))} && blob?.sha256 === SHA, { after: after.filter((c) => c.method === "POST"), blob: sansBytes(blob) });
	if (blob) console.log("BYTES " + NAME + " " + blob.b64);
${finish}`;

/** After the restart: switching conversations in a fresh tab shows each card once in its own conversation with the final states. */
const afterRestartAgents = (webUrl: string, seed: Seed) => `${helpers(webUrl)}${open(1440, 900, "dark")}${mainCards}
	const R = ${JSON.stringify(seed.requests)};
	await visible("#agent-list li[data-conv]");${openAgent}
	await openAgent("기록자");
	await until("cards in 기록자", "document.querySelectorAll('.collaboration-card').length >= 1", 30000);
	await until("kinds in 기록자", "document.querySelectorAll('.collaboration-card .collab-kind').length >= 1", 30000);
	let facts = await cardFacts();
	let byId = Object.fromEntries(facts.map((f) => [f.id, f]));
	check("기록자 shows the task it received from main as cancelled, once, with no cancel offered and nothing from other conversations", facts.length === 1 && byId[R.live]?.title === "받은 협업 요청" && byId[R.live]?.parties.includes("받는 쪽 기록자") && byId[R.live]?.state === "취소됨" && byId[R.live]?.cancel === 0, facts.map((f) => [f.id, f.title, f.state, f.parties]));
	await shot("desktop-dark-after-agent-c");
	await openAgent("검토자");
	await until("cards in 검토자", "document.querySelectorAll('.collaboration-card').length >= 2", 30000);
	await until("kinds in 검토자", "document.querySelectorAll('.collaboration-card .collab-kind').length >= 2", 30000);
	facts = await cardFacts();
	byId = Object.fromEntries(facts.map((f) => [f.id, f]));
	check("검토자 still shows its two requests with unchanged states and nothing of the cancelled task", facts.length === 2 && uniqueCards(facts) && byId[R.cancelRequested]?.state === "취소 요청됨" && byId[R.running]?.state === "진행 중" && !byId[R.live], facts.map((f) => [f.id, f.state]));
	await openAgent("요약가");
	await until("cards in 요약가", "document.querySelectorAll('.collaboration-card').length >= 4", 30000);
	await until("kinds in 요약가", "document.querySelectorAll('.collaboration-card .collab-kind').length >= 4", 30000);
	facts = await cardFacts();
	byId = Object.fromEntries(facts.map((f) => [f.id, f]));
	check("요약가 still shows its four requests once and nothing of the cancelled task", facts.length === 4 && uniqueCards(facts) && byId[R.completed]?.state === "완료" && !byId[R.live], facts.map((f) => [f.id, f.state]));
	await openMain();
	await until("main again", "!document.getElementById('agent-head') || document.getElementById('agent-head').hidden || document.getElementById('agent-head').getClientRects().length === 0", 20000);${mainCards}
	facts = await cardFacts();
	byId = Object.fromEntries(facts.map((f) => [f.id, f]));
	check("back in main after the switches: five cards once, the cancelled task reads cancelled", facts.length === 5 && uniqueCards(facts) && byId[R.live]?.state === "취소됨" && byId[R.completed]?.state === "완료", facts.map((f) => [f.id, f.state]));
	await shot("desktop-dark-after-main");
${finish}`;

/** The engine the harness hands the isolated bridge (ZGW_OMO_BIN, else the pinned omo) against the package's compat pin. */
function engineUnderTest(): Record<string, unknown> {
	const bin = tilde(omoUnderTest());
	const pin = omoAi.pinnedVersion();
	try {
		const versions = installedVersions();
		return { bin, omo: versions.omo, senpi: versions.senpi, pin, pinned: versions.omo === pin || versions.omo.startsWith(`${pin}-`) };
	} catch (error) {
		return { bin, pin, pinned: false, error: tilde(error instanceof Error ? error.message : String(error)) };
	}
}

interface ApiCheck { readonly name: string; readonly pass: boolean; readonly detail: Record<string, unknown> }

/** Set-Cookie attributes without the value: the name and the flags the browser enforces. */
function cookieShape(header: string | null): Record<string, unknown> | null {
	if (!header) return null;
	const [pair, ...attrs] = header.split(";").map((part) => part.trim());
	return { name: pair?.split("=")[0] ?? null, valueLength: pair?.split("=")[1]?.length ?? 0, attrs };
}

/**
 * The gateway's answers over HTTP, beside the browser: owner calls without a client or without the custom header are
 * refused with their codes; a client issued the way the page issues it proves the owner; the sealed file arrives with
 * the digest header and bytes that hash to the result digest. No cancel is sent with a valid client here: the browser
 * does the owner cancel.
 */
async function apiChecks(webUrl: string, seeded: Seed): Promise<{ readonly checks: ApiCheck[]; readonly pass: boolean; readonly download: { readonly header: string | null; readonly bodySha256: string | null; readonly bytes: number | null } }> {
	const checks: ApiCheck[] = [];
	const check = (name: string, pass: boolean, detail: Record<string, unknown>) => { checks.push({ name, pass, detail }); console.log(`QA_API ${JSON.stringify({ name, pass, detail })}`); };
	const origin = webUrl;
	const cancelPath = `/api/agent-collaboration/requests/${encodeURIComponent(seeded.requests.live!)}/cancel`;
	const artifactPath = `/api/agent-collaboration/artifacts/${encodeURIComponent(seeded.artifact.id)}`;
	const post = (path: string, headers: Record<string, string>, body: string | null = "{\"expectedRevision\":0}") =>
		fetch(webUrl + path, { method: "POST", headers: { origin, ...headers }, body, signal: AbortSignal.timeout(10_000) });
	const json = async (res: Response) => res.clone().json().catch(() => null) as Promise<{ error?: string } | null>;
	let download = { header: null as string | null, bodySha256: null as string | null, bytes: null as number | null };
	try {
		const noHeader = await post(cancelPath, { "content-type": "application/json" });
		check("cancel without the custom header is refused: 403 custom_header_required", noHeader.status === 403 && (await json(noHeader))?.error === "custom_header_required", { status: noHeader.status, body: await json(noHeader) });
		const noClient = await post(cancelPath, { "content-type": "application/json", "x-zigmini-agent-tool-client": "1" });
		check("cancel without the client cookie is refused: 403 agent_tool_client_required", noClient.status === 403 && (await json(noClient))?.error === "agent_tool_client_required", { status: noClient.status, body: await json(noClient) });
		const issued = await post(CLIENT_PATH, { "x-zigmini-agent-tool-client": "1" }, null);
		const issuedBody = await issued.clone().json().catch(() => null) as { client?: string; pageNonce?: string; generation?: string } | null;
		const setCookie = issued.headers.get("set-cookie");
		const cookie = setCookie?.split(";")[0] ?? null;
		const shape = cookieShape(setCookie);
		check("POST /api/agent-tool-client with the same origin issues the web client: HttpOnly SameSite=Strict cookie and a page nonce", issued.status === 200 && issuedBody?.client === "web" && typeof issuedBody.pageNonce === "string" && issuedBody.pageNonce.length > 0 && shape?.name === "zigmini_agent_tool" && Array.isArray(shape.attrs) && shape.attrs.includes("HttpOnly") && shape.attrs.includes("SameSite=Strict"), { status: issued.status, client: issuedBody?.client, nonceLength: issuedBody?.pageNonce?.length ?? 0, cookie: shape });
		if (cookie && issuedBody?.pageNonce) {
			const cookieOnly = await post(cancelPath, { "content-type": "application/json", "x-zigmini-agent-tool-client": "1", cookie });
			check("cancel with the cookie but no page nonce is refused: 403 page_nonce_invalid", cookieOnly.status === 403 && (await json(cookieOnly))?.error === "page_nonce_invalid", { status: cookieOnly.status, body: await json(cookieOnly) });
			const proven = { "x-zigmini-agent-tool-client": "1", "x-zigmini-page-nonce": issuedBody.pageNonce, cookie };
			const served = await post(artifactPath, proven, null);
			const bytes = Buffer.from(await served.arrayBuffer());
			const bodySha256 = createHash("sha256").update(bytes).digest("hex");
			download = { header: served.headers.get("x-zgw-artifact-sha256"), bodySha256, bytes: bytes.length };
			check("the sealed result file is served to the proven owner with the digest header; its bytes hash to the result digest", served.status === 200 && download.header === seeded.artifact.sha256 && bodySha256 === seeded.artifact.sha256 && (served.headers.get("content-disposition") ?? "").includes(encodeURIComponent(seeded.artifact.name)), { status: served.status, header: download.header, bodySha256, bytes: bytes.length, disposition: served.headers.get("content-disposition"), type: served.headers.get("content-type") });
			writeFileSync(join(evidenceDir, "downloads", `api-${seeded.artifact.name}`), bytes);
			const listing = await fetch(`${webUrl}/api/agent-collaboration/requests?conv=main`, { signal: AbortSignal.timeout(10_000) }).then((res) => res.json() as Promise<{ requests?: { requestId: string; state: string }[] }>);
			const live = listing.requests?.find((row) => row.requestId === seeded.requests.live);
			check("the refusals changed nothing: the live request is still running", live?.state === "running", { live });
		}
	} catch (error) {
		check("api checks ran without a transport error", false, { error: tilde(error instanceof Error ? error.message : String(error)) });
	}
	return { checks, pass: checks.length >= 6 && checks.every((row) => row.pass), download };
}

function newDownloads(since: number): number {
	try {
		return readdirSync(join(homedir(), "Downloads")).filter((name) => { try { return statSync(join(homedir(), "Downloads", name)).mtimeMs >= since; } catch { return false; } }).length;
	} catch { return -1; }
}

interface BrowserSavedFile { readonly name: string; readonly bytes: number; readonly sha256: string; readonly mtime: string; readonly ours: boolean }

/**
 * The files the browser itself saved under ~/Downloads for the page's <a download> clicks (Aside saves them there and
 * numbers repeats "name (n).ext"): the saved bytes are the strongest Q-17 evidence, so each one newer than the run with
 * the result file's name is hashed. A file whose bytes equal the result digest is this run's; nothing else is touched.
 */
function browserSavedFiles(since: number, name: string, sha256: string): { readonly files: BrowserSavedFile[]; readonly paths: string[] } {
	const dir = join(homedir(), "Downloads");
	const dot = name.lastIndexOf(".");
	const base = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : "";
	const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	const pattern = new RegExp(`^${escape(base)}( \\(\\d+\\))?${escape(ext)}$`);
	const files: BrowserSavedFile[] = [];
	const paths: string[] = [];
	let entries: string[] = [];
	try { entries = readdirSync(dir); } catch { return { files, paths }; }
	for (const entry of entries) {
		if (!pattern.test(entry)) continue;
		const path = join(dir, entry);
		let stat;
		try { stat = statSync(path); } catch { continue; }
		if (!stat.isFile() || stat.mtimeMs < since) continue;
		const bytes = readFileSync(path);
		const digest = createHash("sha256").update(bytes).digest("hex");
		const ours = digest === sha256;
		files.push({ name: entry, bytes: bytes.length, sha256: digest, mtime: new Date(stat.mtimeMs).toISOString(), ours });
		if (ours) paths.push(path);
	}
	return { files, paths };
}

/** This run's saved files go to the evidence folder, then to the macOS Trash (never rm); the exit code is the receipt. */
async function collectBrowserSavedFiles(since: number, seeded: Seed): Promise<{ readonly files: BrowserSavedFile[]; readonly copied: string[]; readonly trashed: string[]; readonly trashExit: number | null; readonly pass: boolean }> {
	const { files, paths } = browserSavedFiles(since, seeded.artifact.name, seeded.artifact.sha256);
	const copied: string[] = [];
	for (const path of paths) {
		const target = join("downloads", `saved-${path.split("/").at(-1)!.replaceAll(" ", "_")}`);
		copyFileSync(path, join(evidenceDir, target));
		copied.push(target);
	}
	let trashExit: number | null = null;
	if (paths.length) {
		const trash = Bun.spawn(["/usr/bin/trash", ...paths], { stdout: "ignore", stderr: "pipe" });
		const [exit, stderr] = await Promise.all([trash.exited, new Response(trash.stderr).text()]);
		trashExit = exit;
		if (exit !== 0) console.log(`QA_TRASH_ERROR ${tilde(stderr.trim())}`);
	}
	const trashed = trashExit === 0 ? paths.map((path) => tilde(path)) : [];
	const pass = files.every((file) => file.ours) && (paths.length === 0 || trashExit === 0);
	console.log(`QA_BROWSER_SAVED pass=${pass} ${JSON.stringify({ files, copied, trashed, trashExit })}`);
	return { files, copied, trashed, trashExit, pass };
}

const startedAt = Date.now();
const environment = { scrubbed: scrubbedEnv, engine: engineUnderTest() };
const seedBox: { value: Seed | null } = { value: null };
const server = await startInboxServer({ agentsOpen: true, prepare: (harness, dataDir) => { seedBox.value = seed(harness.home, dataDir, join(harness.sessionDir, "zgw-main.jsonl"), harness.sessionDir); } });
if (!seedBox.value) throw new Error("seed_missing");
const seeded: Seed = seedBox.value;
// The browser opens the page on localhost: the agent-tool client cookie is host-scoped (not port-scoped), and the operator's
// own gateway at 127.0.0.1:8700 keeps a cookie of the same name in the same browser. The gateway accepts both origins.
const browserUrl = server.webUrl.replace("127.0.0.1", "localhost");
// The checks compare the Korean texts; since improvement 251 a fresh home comes up in English, so the UI language is set first.
const language = await fetch(`${server.webUrl}/api/settings/language`, { method: "PUT", body: JSON.stringify({ language: "ko" }), headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(10_000) });
const listing = await fetch(`${server.webUrl}/api/agent-collaboration/requests?conv=main`, { signal: AbortSignal.timeout(10_000) }).then((res) => res.json()).catch((error) => ({ error: String(error) }));
// The restart the reconnect step asks for: the gateway stops, the live request's execution settles in the store, the gateway starts again.
const restarts: Record<string, unknown>[] = [];
let restarting: Promise<{ status: number; body: Record<string, unknown> }> | null = null;
const restartOnce = () => {
	restarting ??= (async () => {
		const started = performance.now();
		try {
			let settled: ReturnType<typeof settleLiveRequest> | null = null;
			await server.restart(async () => { settled = settleLiveRequest(server.dataDir, seeded.requests.live!); });
			const body = { ok: true, settled, ms: Math.round(performance.now() - started), gatewayPid: server.gatewayPid, at: new Date().toISOString() };
			restarts.push(body);
			return { status: 200, body };
		} catch (error) {
			const body = { ok: false, error: tilde(error instanceof Error ? error.message : String(error)), ms: Math.round(performance.now() - started) };
			restarts.push(body);
			return { status: 500, body };
		}
	})();
	return restarting;
};
const control = Bun.serve({
	hostname: "127.0.0.1", port: 0,
	async fetch(req) {
		const headers = { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "no-store" };
		if (new URL(req.url).pathname !== "/restart") return new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers });
		const { status, body } = await restartOnce();
		return new Response(JSON.stringify(body), { status, headers });
	},
});
const controlUrl = `http://127.0.0.1:${control.port}`;
console.log(`COLLAB_QA_READY ${JSON.stringify({ webUrl: server.webUrl, browserUrl, controlUrl, language: language.status, environment, seed: seeded, listing })}`);
const results: StepResult[] = [];
let cleanup: Record<string, unknown> = {};
let trashedDownloads: string[] = [];
try {
	const api = await apiChecks(browserUrl, seeded);
	results.push(await runStep("reference-viewport", reference(browserUrl, "reference viewport before any override")));
	results.push(await runStep("desktop-1440-dark-main", mainConversation(browserUrl, seeded, 1440, 900, "dark", "before")));
	results.push(await runStep("desktop-1440-light-main", mainConversation(browserUrl, seeded, 1440, 900, "light", "before")));
	results.push(await runStep("desktop-1440-dark-agents-editor", agentConversations(browserUrl, seeded)));
	results.push(await runStep("mobile-390-dark-main", mainConversation(browserUrl, seeded, 390, 844, "dark", "before")));
	results.push(await runStep("mobile-390-light-main", mainConversation(browserUrl, seeded, 390, 844, "light", "before")));
	results.push(await runStep("mobile-390-dark-editor", mobileEditor(browserUrl, seeded)));
	results.push(await runStep("desktop-1440-dark-owner-refused", ownerRefused(browserUrl, seeded)));
	results.push(await runStep("desktop-1440-dark-owner-actions", ownerActions(browserUrl, seeded)));
	results.push(await runStep("desktop-1440-dark-reconnect", reconnect(browserUrl, seeded, controlUrl)));
	results.push(await runStep("desktop-1440-dark-after-restart-agents", afterRestartAgents(browserUrl, seeded)));
	results.push(await runStep("mobile-390-dark-main-after", mainConversation(browserUrl, seeded, 390, 844, "dark", "after")));
	results.push(await runStep("desktop-1440-light-main-after", mainConversation(browserUrl, seeded, 1440, 900, "light", "after")));
	results.push(await runStep("viewport-reset", reference(browserUrl, "fresh tab after every override was released")));
	const before = results[0]?.checks[0]?.detail as { width: number; height: number } | undefined;
	const after = results.at(-1)?.checks[0]?.detail as { width: number; height: number } | undefined;
	const reset = Boolean(before && after && before.width === after.width && before.height === after.height);
	console.log(`QA_VIEWPORT_RESET pass=${reset} ${JSON.stringify({ before, after })}`);
	const listingAfter = await fetch(`${server.webUrl}/api/agent-collaboration/requests?conv=main`, { signal: AbortSignal.timeout(10_000) }).then((res) => res.json()).catch((error) => ({ error: String(error) }));
	// Byte digest evidence: every file the page handed to the browser's save path, hashed here, against the result digest.
	const saved = results.flatMap((step) => step.files.map((file) => ({ step: step.name, ...file })));
	const browserSaved = await collectBrowserSavedFiles(startedAt, seeded);
	trashedDownloads = browserSaved.trashed;
	const digest = { result: seeded.artifact.sha256, apiHeader: api.download.header, apiBody: api.download.bodySha256, apiBytes: api.download.bytes, browserBlobs: saved, browserSavedFiles: browserSaved,
		pass: saved.length >= 2 && saved.every((file) => file.sha256 === seeded.artifact.sha256 && file.bytes === api.download.bytes) && api.download.header === seeded.artifact.sha256 && api.download.bodySha256 === seeded.artifact.sha256 && browserSaved.pass };
	console.log(`QA_DIGEST pass=${digest.pass} ${JSON.stringify(digest)}`);
	const pass = results.length === 14 && results.every((step) => step.ok) && reset && api.pass && digest.pass && restarts.length === 1 && restarts[0]?.ok === true;
	const report = {
		task: "agent-collaboration-292 owner gap (takeover 56c69b17): Q-17 sealed download digest + cards once across switch/reload/reconnect; Q-11 web owner cancel cancel_requested -> cancelled and honest refusal without the owner client",
		engine: "Aside CLI repl (browser order 1); own tabs only, each closed in its step; no page.route in Aside, so the refusal step blocks the issue call inside the page and every step logs the page's own fetches",
		browser: { url: browserUrl, host: "localhost", why: "the agent-tool client cookie is host-scoped; 127.0.0.1 would share it with the operator's gateway at 127.0.0.1:8700 in the same browser" },
		widths: { desktop: [1440, 900], mobile: [390, 844] }, colorSchemes: ["dark", "light"], palette: "the web UI ships one dark palette; light is the prefers-color-scheme emulation of the same page",
		seed: { path: "Store admission methods before the gateway opened the database (acceptAgentRequest, claim, consume, settle, prepare/commit result, owner cancel); the live request settles during the restart (settleLiveRequest); engine path is task 12", requests: seeded.requests, artifact: seeded.artifact, agents: { a: seeded.agentA, b: seeded.agentB, c: seeded.agentC } },
		ownerProof: "web/app.js collaborationOwnerHeaders/collaborationFetch: POST /api/agent-tool-client (HttpOnly SameSite=Strict cookie + page nonce) before the first owner call, one renewal after a 403 agent_tool_client_required/page_nonce_invalid",
		environment, pass, viewportReset: { pass: reset, before, after }, api, digest, restarts, steps: results, listing: { before: listing, after: listingAfter }, at: new Date().toISOString(),
	};
	writeFileSync(join(evidenceDir, "checks.json"), `${tilde(JSON.stringify(report, null, 2))}\n`);
	console.log(`COLLAB_QA_RESULT pass=${pass} steps=${results.map((step) => `${step.name}:${step.ok}`).join(",")}`);
} finally {
	const pid = server.gatewayPid;
	let stopError: string | null = null;
	try { await server.stop(); } catch (error) { stopError = tilde(error instanceof Error ? error.message : String(error)); }
	control.stop(true);
	cleanup = { gatewayPid: pid, gatewayStopped: stopError === null, stopError, controlStopped: true, restarts: restarts.length, tabs: "each step closed its own tab in finally",
		overrides: "viewport and colour scheme are per tab and end with it; a fresh tab was measured against the reference",
		downloadsFolder: { checked: "~/Downloads", browserSavedFilesTrashed: trashedDownloads, newFilesSinceStartAfterTrash: newDownloads(startedAt) }, at: new Date().toISOString() };
	writeFileSync(join(evidenceDir, "cleanup.json"), `${JSON.stringify(cleanup, null, 2)}\n`);
	console.log(`COLLAB_QA_STOPPED ${JSON.stringify(cleanup)}`);
}
process.exit(results.length === 14 && results.every((step) => step.ok) ? 0 : 1);
