import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { omoAi } from "../../src/engine/omo-ai.ts";
import { installedVersions, omoUnderTest } from "../contract/harness.ts";
import { inspectHolds, seedHolds, type HoldSeed } from "./agent-collaboration-hold-web-seed.ts";
import { startInboxServer } from "./inbox-server.ts";

/**
 * Browser QA of the artifact review hold card (agent-collaboration-292 owner gap, hold UI) against an isolated gateway
 * with the fake model, driven through the Aside CLI REPL (first in the browser order): each step opens its own tab, acts,
 * prints `CHECK <json>` and `SHOT <name> <base64 png>` lines and closes the tab. Three holds are seeded through the real
 * Store path before the gateway opens the database (agent-collaboration-hold-web-seed.ts). The owner actions are the real
 * page's: web/app.js takes the HttpOnly client cookie and the page nonce from POST /api/agent-tool-client itself and sends
 * them with POST /api/agent-collaboration/holds/:id; this fixture only observes the page's fetches and, for the outcome
 * step, makes the issue call fail, drops one hold call on the floor and rewrites one expectedRevision, so the gateway's
 * own 403, the network failure and the gateway's own 409 reach the real card. The store is read only while the gateway
 * is stopped (restart) and never while it runs.
 * Run it inside the heavy test slot:
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/agent-collaboration-hold-web-qa.ts [evidence-dir]
 */
const RUNTIME_SLOT_ENV = ["ZGW_RUNTIME_SLOT", "ZGW_RUNTIME_ENGINE"] as const;
const scrubbedEnv = RUNTIME_SLOT_ENV.filter((key) => process.env[key] !== undefined);
for (const key of scrubbedEnv) delete process.env[key];

const evidenceDir = resolve(process.argv[2] ?? ".omo/evidence/agent-collaboration-292/takeover-56c69b17/gaps/hold-ui");
mkdirSync(evidenceDir, { recursive: true });

/** The Korean lines the card shows (web/i18n/decisions.js); the UI language is set to ko before the steps. */
const TEXT = {
	title: "파일 읽기 검토",
	allowedQueued: "허용했습니다. 에이전트가 읽기를 이어서 진행하고 있습니다.",
	allowedWaiting: "허용했습니다. 에이전트의 현재 차례가 끝나면 읽기를 이어서 진행합니다.",
	denied: "허용하지 않았습니다. 파일 내용은 전달하지 않았습니다.",
	ownerRequired: "게이트웨이가 이 브라우저를 소유자로 인정하지 않아 처리하지 않았습니다.",
	network: "게이트웨이에 연결하지 못했습니다. 처리 여부를 알 수 없으니 최신 상태를 확인해 주세요.",
	conflict: "그사이 보류 상태가 바뀌었습니다. 최신 상태를 다시 불러왔으니 확인한 뒤 다시 답해 주세요.",
	unscanned1: "1쪽은 글자 층이 없어 자동으로 검사하지 못했습니다. 허용하기 전에 직접 확인해 주세요.",
	findingsAllow: "토큰·API 키 1건, 이메일 주소 1건",
	findingsOutcomes: "홈 폴더 경로 1건",
	findingsNone: "검출된 값 없음",
	chipAllowed: "허용함",
	chipDenied: "허용 안 함",
	mainConversation: "(메인 대화)",
};
const CLIENT_PATH = "/api/agent-tool-client";
const HOLDS_PATH = "/api/agent-collaboration/holds/";

interface StepResult { readonly name: string; readonly ok: boolean; readonly checks: Record<string, unknown>[]; readonly shots: string[]; readonly error: string | null; readonly ms: number }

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
		} else if (line.startsWith("STEP_ERROR ")) error = tilde(line.slice(11));
	}
	if (!error && /\[error/.test(stdout)) error = tilde(stdout.split("\n").filter((line) => /error/i.test(line)).join(" | ").slice(0, 500));
	const ok = error === null && checks.length > 0 && checks.every((check) => check.pass !== false);
	console.log(`QA_STEP ${name} ok=${ok} shots=${shots.length} checks=${checks.length}${error ? ` error=${error}` : ""}`);
	for (const check of checks) console.log(`QA_CHECK ${name} ${JSON.stringify(check)}`);
	return { name, ok, checks, shots, error, ms: Math.round(performance.now() - started) };
}

const helpers = (webUrl: string, seed: HoldSeed, pendingBefore: number) => `
const WEB = ${JSON.stringify(webUrl)};
const TEXT = ${JSON.stringify(TEXT)};
const HOLDS = ${JSON.stringify({ allow: seed.holds.allow.id, deny: seed.holds.deny.id, outcomes: seed.holds.outcomes.id })};
const PENDING_BEFORE = ${pendingBefore};
const badgeText = (n) => (n > 0 ? String(n) : "");
const checks = [];
const check = (name, pass, detail) => { const row = { name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }; checks.push(row); console.log("CHECK " + JSON.stringify(row)); };
const shot = async (name) => { const buf = await page.screenshot(); const bytes = buf instanceof Uint8Array ? buf : (buf?.buffer instanceof Uint8Array ? buf.buffer : Buffer.from(buf)); console.log("SHOT " + name + " " + Buffer.from(bytes).toString("base64")); };
const q = (selector) => JSON.stringify(selector);
const shown = (selector) => "(() => { const el = document.querySelector(" + q(selector) + "); return Boolean(el) && !el.hidden && el.getClientRects().length > 0; })()";
const until = async (name, expr, timeout = 20000) => { await page.evaluate("new Promise((resolve, reject) => { const ready = () => Boolean(" + expr + "); if (ready()) return resolve(true); const observer = new MutationObserver(() => { if (ready()) { observer.disconnect(); clearTimeout(timer); resolve(true); } }); observer.observe(document.documentElement, {subtree:true, childList:true, attributes:true, characterData:true}); const timer = setTimeout(() => { observer.disconnect(); reject(new Error(" + JSON.stringify("timeout waiting for " + name) + ")); }, " + timeout + "); })") };
const visible = (selector, timeout) => until("visible " + selector, shown(selector), timeout);
const click = async (selector) => page.locator(selector).first().click();
const sizeOf = () => page.evaluate("({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio, dark: matchMedia('(prefers-color-scheme: dark)').matches, secure: isSecureContext, host: location.host })");
const cardOf = (holdId) => ".inbox-item.kind-artifact-review[data-hold-id=" + JSON.stringify(holdId) + "]";
const cardFacts = () => page.evaluate(${JSON.stringify(`[...document.querySelectorAll('.inbox-item.kind-artifact-review')].map((el) => { const r = el.getBoundingClientRect(); const rows = Object.fromEntries([...el.querySelectorAll('dd[data-row]')].map((dd) => [dd.dataset.row, dd.textContent])); const buttons = [...el.querySelectorAll('[data-choice]')].map((b) => ({ choice: b.dataset.choice, label: b.textContent, disabled: b.disabled, height: Math.round(b.getBoundingClientRect().height), width: Math.round(b.getBoundingClientRect().width) })); return { id: el.dataset.id, holdId: el.dataset.holdId, state: el.dataset.reviewState, chip: el.querySelector('.inbox-chip')?.textContent ?? '', conv: el.querySelector('.inbox-work')?.textContent ?? '', title: el.querySelector('.inbox-question')?.textContent ?? '', rows, warning: el.querySelector('.inbox-review-unscanned')?.textContent ?? null, question: el.querySelector('.inbox-tool-restriction')?.textContent ?? null, outcome: el.querySelector('.inbox-review-outcome')?.textContent ?? null, line: el.querySelector('.inbox-review-line')?.textContent ?? '', buttons, hide: el.querySelectorAll('.inbox-review-hide').length, left: Math.round(r.left), right: Math.round(r.right), viewport: innerWidth, overflow: el.scrollWidth > el.clientWidth + 1, text: el.textContent }; })`)});
const badge = () => page.evaluate("(document.getElementById('inbox-badge')?.textContent ?? '').trim()");
const pageOverflow = () => page.evaluate("document.documentElement.scrollWidth > innerWidth + 1 || (document.getElementById('inbox-list')?.scrollWidth ?? 0) > (document.getElementById('inbox-list')?.clientWidth ?? 0) + 1");
const openInbox = async (holdIds) => { await visible("#toggle-inbox"); await click("#toggle-inbox"); await visible("#inbox-list"); for (const holdId of holdIds) await visible(cardOf(holdId), 15000); };
// Observation only: the page's own fetches (url, method, status, error code). The controls make the issue call fail as if
// the owner helper were unreachable (block), drop the next call to one hold before it leaves the page (offline), or send
// expectedRevision 0 on the next call to one hold (stale), so the real gateway answers 403, nothing, or 409.
const instrument = () => page.evaluate("(() => { if (window.__qa) return 'already'; const qa = window.__qa = { log: [], block: false, offline: null, stale: null }; const realFetch = window.fetch.bind(window); window.fetch = async (input, init) => { const url = typeof input === 'string' ? input : (input?.url ?? String(input)); const method = (init?.method ?? 'GET').toUpperCase(); if (qa.block && url === " + q(${JSON.stringify(CLIENT_PATH)}) + ") { qa.log.push({ url, method, status: 0, code: 'qa_helper_blocked' }); throw new TypeError('QA: owner helper unreachable'); } if (method === 'POST' && qa.offline && url.endsWith(" + q(${JSON.stringify(HOLDS_PATH)}) + " + qa.offline)) { qa.offline = null; qa.log.push({ url, method, status: 0, code: 'qa_offline' }); throw new TypeError('QA: network down'); } if (method === 'POST' && qa.stale && url.endsWith(" + q(${JSON.stringify(HOLDS_PATH)}) + " + qa.stale)) { qa.stale = null; const body = JSON.parse(init.body); body.expectedRevision = 0; init = { ...init, body: JSON.stringify(body) }; qa.log.push({ url, method, status: -1, code: 'qa_stale_revision' }); } try { const res = await realFetch(input, init); let code = null; if (!res.ok) { try { code = (await res.clone().json())?.error ?? null; } catch {} } qa.log.push({ url, method, status: res.status, code }); return res; } catch (error) { qa.log.push({ url, method, status: 0, code: String(error?.message ?? error) }); throw error; } }; return 'installed'; })()");
const setQa = (patch) => page.evaluate("(() => { Object.assign(window.__qa, " + JSON.stringify(patch) + "); return window.__qa.block; })()");
const fetchLog = () => page.evaluate("window.__qa.log");
const holdCalls = (log, holdId) => log.filter((c) => c.method === "POST" && c.url.endsWith(${JSON.stringify(HOLDS_PATH)} + holdId) && c.status !== -1);
const issueCalls = (log) => log.filter((c) => c.method === "POST" && c.url === ${JSON.stringify(CLIENT_PATH)});
const refusedOwner = (c) => c.status === 403 && (c.code === "agent_tool_client_required" || c.code === "page_nonce_invalid");
const detailCalls = (log, holdId) => log.filter((c) => c.method === "GET" && c.url.endsWith("/api/decisions/" + holdId));
const decision = (holdId) => page.evaluate("fetch('/api/decisions/' + " + q(holdId) + ", { cache: 'no-store' }).then((res) => res.json()).then((body) => ({ status: body.status, allowedActions: body.allowedActions, review: body.artifactReview }))");
const answered = async (holdId) => until("outcome of " + holdId, "(document.querySelector(" + q(cardOf(holdId) + " .inbox-review-outcome") + ")?.textContent ?? '').length > 0", 20000);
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

const reference = (webUrl: string, seed: HoldSeed, pendingBefore: number, name: string) => `${helpers(webUrl, seed, pendingBefore)}
try {
	tab = await openTab(WEB + "/api/health");
	const size = await sizeOf();
	check(${JSON.stringify(name)}, size.width > 0 && size.height > 0, size);
${finish}`;

/** The three pending cards at one viewport and colour scheme: rows, warning, buttons, no leaked values, no overflow. */
const cards = (webUrl: string, seed: HoldSeed, pendingBefore: number, width: number, height: number, colorScheme: "light" | "dark") => `${helpers(webUrl, seed, pendingBefore)}${open(width, height, colorScheme)}
	await openInbox([HOLDS.allow, HOLDS.deny, HOLDS.outcomes]);
	const facts = await cardFacts();
	const byHold = Object.fromEntries(facts.map((f) => [f.holdId, f]));
	const allow = byHold[HOLDS.allow], deny = byHold[HOLDS.deny], outcomes = byHold[HOLDS.outcomes];
	check("three pending review cards, one per seeded hold, titled as a file read review", facts.length === 3 && allow && deny && outcomes && facts.every((f) => f.title === TEXT.title && f.state === "pending" && f.chip === "확인 필요"), facts.map((f) => [f.holdId, f.title, f.state, f.chip]));
	check("main's page hold names main as the reader, the report file, page 2 and the findings as kinds and counts", allow?.rows.agent.endsWith(TEXT.mainConversation) && allow?.rows.file === "report.pdf" && allow?.rows.part === "2쪽" && allow?.rows.findings === TEXT.findingsAllow && allow?.conv === "메인 대화" && allow?.warning === null, allow);
	check("요약가's raster hold names the agent, the scan file, page 1, no finding and the unscanned warning", deny?.rows.agent === "요약가" && deny?.rows.file === "scan.pdf" && deny?.rows.part === "1쪽" && deny?.rows.findings === TEXT.findingsNone && deny?.warning === TEXT.unscanned1 && deny?.conv === "요약가", deny);
	check("main's text hold names the text part and the home path finding", outcomes?.rows.agent.endsWith(TEXT.mainConversation) && outcomes?.rows.file === "report.pdf" && outcomes?.rows.part === "텍스트" && outcomes?.rows.findings === TEXT.findingsOutcomes, outcomes);
	check("every card offers exactly Allow and Deny, enabled, and no flagged value, digest or id text", facts.every((f) => f.buttons.map((b) => b.choice + ":" + b.label + ":" + b.disabled).join(",") === "allow:이 읽기 허용:false,deny:허용하지 않음:false" && f.outcome === null && f.hide === 0 && f.question && !/[0-9a-f]{32}/.test(f.text) && !f.text.includes("scopeDigest")), facts.map((f) => [f.buttons, f.question]));
	check("no card clips or overflows at this width and the buttons keep their targets", facts.every((f) => f.left >= 0 && f.right <= f.viewport && !f.overflow && f.buttons.every((b) => b.height >= ${width <= 640 ? 44 : 24})) && !(await pageOverflow()), facts.map((f) => [f.left, f.right, f.viewport, f.overflow, f.buttons.map((b) => b.height)]));
	check("the inbox badge counts the three pending holds with the inbox fixture's own pending decisions", (await badge()) === badgeText(PENDING_BEFORE) && PENDING_BEFORE >= 3, { badge: await badge(), pendingBefore: PENDING_BEFORE });
	await shot(${JSON.stringify(`${width >= 1000 ? "desktop" : "mobile"}-${colorScheme}-cards`)});
${finish}`;

/** Allow on main's page hold and Deny on 요약가's raster hold through the page's own owner client; the outcome stays on the card. */
const actions = (webUrl: string, seed: HoldSeed, pendingBefore: number) => `${helpers(webUrl, seed, pendingBefore)}${open(1440, 900, "dark")}
	await openInbox([HOLDS.allow, HOLDS.deny, HOLDS.outcomes]);
	check("the observation hooks are installed", (await instrument()) === "installed");
	await click(cardOf(HOLDS.allow) + " [data-choice=allow]");
	await answered(HOLDS.allow);
	let facts = await cardFacts();
	let allow = facts.find((f) => f.holdId === HOLDS.allow);
	let log = await fetchLog();
	const issuedAt = log.findIndex((c) => c.method === "POST" && c.url === ${JSON.stringify(CLIENT_PATH)} && c.status === 200);
	const allowAt = log.findIndex((c) => c.method === "POST" && c.url.endsWith(${JSON.stringify(HOLDS_PATH)} + HOLDS.allow));
	check("Allow: the page took its client (POST /api/agent-tool-client 200) before one hold call the gateway accepted (200); the card says once that the read continues and keeps the outcome with a delete button and no answer buttons", issuedAt >= 0 && allowAt > issuedAt && holdCalls(log, HOLDS.allow).length === 1 && holdCalls(log, HOLDS.allow)[0].status === 200 && allow?.outcome === TEXT.allowedQueued && allow?.line === "" && allow?.state === "allowed" && allow?.chip === TEXT.chipAllowed && allow?.buttons.length === 0 && allow?.hide === 1, { line: allow?.line, state: allow?.state, chip: allow?.chip, outcome: allow?.outcome, buttons: allow?.buttons, hide: allow?.hide, calls: log.filter((c) => c.method === "POST") });
	const allowed = await decision(HOLDS.allow);
	check("the gateway's decision of the allowed hold is delivered with no action left and the resume queued or dispatched", allowed.status === "delivered" && allowed.allowedActions.length === 0 && allowed.review?.state === "allowed" && ["queued", "dispatched"].includes(allowed.review?.resumeState), allowed);
	await click(cardOf(HOLDS.deny) + " [data-choice=deny]");
	await answered(HOLDS.deny);
	facts = await cardFacts();
	const deny = facts.find((f) => f.holdId === HOLDS.deny);
	log = await fetchLog();
	check("Deny: one hold call accepted (200) with the client reused (no second issue call); the card says once that nothing was sent", holdCalls(log, HOLDS.deny).length === 1 && holdCalls(log, HOLDS.deny)[0].status === 200 && issueCalls(log).length === 1 && deny?.outcome === TEXT.denied && deny?.line === "" && deny?.state === "denied" && deny?.chip === TEXT.chipDenied && deny?.buttons.length === 0 && deny?.hide === 1, { line: deny?.line, outcome: deny?.outcome, state: deny?.state, chip: deny?.chip, issues: issueCalls(log).length, calls: holdCalls(log, HOLDS.deny) });
	const denied = await decision(HOLDS.deny);
	check("the gateway's decision of the denied hold is closed, denied, never resumed", denied.status === "closed" && denied.allowedActions.length === 0 && denied.review?.state === "denied" && denied.review?.resumeState === "unrequested", denied);
	check("the badge dropped by the two reviewed holds", (await badge()) === badgeText(PENDING_BEFORE - 2), { badge: await badge(), expected: badgeText(PENDING_BEFORE - 2) });
	await shot("desktop-dark-after-allow-deny");
	await click(cardOf(HOLDS.allow) + " .inbox-review-hide");
	await until("allowed card hidden", "!document.querySelector(" + q(cardOf(HOLDS.allow)) + ")", 10000);
	facts = await cardFacts();
	check("delete removes the reviewed card from this screen only; the pending card and the denied outcome stay", !facts.some((f) => f.holdId === HOLDS.allow) && facts.some((f) => f.holdId === HOLDS.deny) && facts.some((f) => f.holdId === HOLDS.outcomes && f.state === "pending"), facts.map((f) => [f.holdId, f.state]));
${finish}`;

/** The honest refusals on main's text hold in one tab: owner not accepted, network, conflict (the gateway's 409 on a stale revision), then the allow. */
const outcomes = (webUrl: string, seed: HoldSeed, pendingBefore: number) => `${helpers(webUrl, seed, pendingBefore)}${open(1440, 900, "dark")}
	await openInbox([HOLDS.outcomes]);
	check("the observation hooks are installed", (await instrument()) === "installed");
	await setQa({ block: true });
	await click(cardOf(HOLDS.outcomes) + " [data-choice=allow]");
	await until("owner line", "(document.querySelector(" + q(cardOf(HOLDS.outcomes) + " .inbox-review-line") + ")?.textContent ?? '') === " + q(TEXT.ownerRequired), 20000);
	let facts = await cardFacts();
	let card = facts.find((f) => f.holdId === HOLDS.outcomes);
	let log = await fetchLog();
	check("owner not accepted: the issue call failed, every hold call was refused 403 by the gateway (no client, or a cookie without this page's nonce), the card says the browser was not accepted and keeps both buttons", issueCalls(log).length >= 1 && issueCalls(log).every((c) => c.status === 0) && holdCalls(log, HOLDS.outcomes).length >= 1 && holdCalls(log, HOLDS.outcomes).every(refusedOwner) && card?.line === TEXT.ownerRequired && card?.state === "pending" && card?.buttons.length === 2, { line: card?.line, state: card?.state, buttons: card?.buttons.length, calls: log.filter((c) => c.method === "POST") });
	await shot("desktop-dark-outcome-owner-refused");
	const before = log.length;
	await setQa({ block: false, offline: HOLDS.outcomes });
	await click(cardOf(HOLDS.outcomes) + " [data-choice=allow]");
	await until("network line", "(document.querySelector(" + q(cardOf(HOLDS.outcomes) + " .inbox-review-line") + ")?.textContent ?? '') === " + q(TEXT.network), 20000);
	facts = await cardFacts();
	card = facts.find((f) => f.holdId === HOLDS.outcomes);
	log = (await fetchLog()).slice(before);
	check("network: the hold call never reached the gateway, the card says the result is unknown, reloads the decision and keeps both buttons", holdCalls(log, HOLDS.outcomes).length === 1 && holdCalls(log, HOLDS.outcomes)[0].code === "qa_offline" && detailCalls(log, HOLDS.outcomes).length >= 1 && card?.line === TEXT.network && card?.state === "pending" && card?.buttons.length === 2, { line: card?.line, calls: log });
	await shot("desktop-dark-outcome-network");
	const beforeStale = (await fetchLog()).length;
	await setQa({ stale: HOLDS.outcomes });
	await click(cardOf(HOLDS.outcomes) + " [data-choice=allow]");
	await until("conflict line", "(document.querySelector(" + q(cardOf(HOLDS.outcomes) + " .inbox-review-line") + ")?.textContent ?? '') === " + q(TEXT.conflict), 20000);
	facts = await cardFacts();
	card = facts.find((f) => f.holdId === HOLDS.outcomes);
	log = (await fetchLog()).slice(beforeStale);
	check("conflict: a stale revision got the gateway's 409 artifact_review_conflict, the card says so, reloads the decision and keeps both buttons", holdCalls(log, HOLDS.outcomes).length === 1 && holdCalls(log, HOLDS.outcomes)[0].status === 409 && holdCalls(log, HOLDS.outcomes)[0].code === "artifact_review_conflict" && detailCalls(log, HOLDS.outcomes).length >= 1 && card?.line === TEXT.conflict && card?.state === "pending" && card?.buttons.length === 2, { line: card?.line, calls: log });
	await shot("desktop-dark-outcome-conflict");
	const beforeAllow = (await fetchLog()).length;
	await click(cardOf(HOLDS.outcomes) + " [data-choice=allow]");
	await until("allowed outcome", "(document.querySelector(" + q(cardOf(HOLDS.outcomes) + " .inbox-review-outcome") + ")?.textContent ?? '') === " + q(TEXT.allowedQueued), 20000);
	facts = await cardFacts();
	card = facts.find((f) => f.holdId === HOLDS.outcomes);
	log = (await fetchLog()).slice(beforeAllow);
	const final = await decision(HOLDS.outcomes);
	check("allowed after the refusals: one accepted hold call with the current revision, the card reads allowed once (the earlier refusal line is gone), the gateway's decision is delivered with the resume queued or dispatched", holdCalls(log, HOLDS.outcomes).length === 1 && holdCalls(log, HOLDS.outcomes)[0].status === 200 && card?.state === "allowed" && card?.chip === TEXT.chipAllowed && card?.outcome === TEXT.allowedQueued && card?.line === "" && card?.buttons.length === 0 && final.status === "delivered" && final.review?.state === "allowed" && ["queued", "dispatched"].includes(final.review?.resumeState), { line: card?.line, outcome: card?.outcome, state: card?.state, final, calls: log });
	check("the badge dropped by all three reviewed holds", (await badge()) === badgeText(PENDING_BEFORE - 3), { badge: await badge(), expected: badgeText(PENDING_BEFORE - 3) });
	await shot("desktop-dark-outcome-allowed");
${finish}`;

/** After the gateway restart: a fresh tab lists no review card, and each hold's decision keeps its reviewed state. */
const afterRestart = (webUrl: string, seed: HoldSeed, pendingBefore: number) => `${helpers(webUrl, seed, pendingBefore)}${open(1440, 900, "dark")}
	await visible("#toggle-inbox"); await click("#toggle-inbox"); await visible("#inbox-list");
	await until("inbox loaded", "document.querySelector('#inbox-list .inbox-empty, #inbox-list .inbox-item') !== null", 30000);
	const facts = await cardFacts();
	const states = { allow: await decision(HOLDS.allow), deny: await decision(HOLDS.deny), outcomes: await decision(HOLDS.outcomes) };
	check("after the restart no review card is pending and the three decisions keep allowed / denied / allowed with no action left", facts.length === 0 && states.allow.review?.state === "allowed" && states.deny.review?.state === "denied" && states.outcomes.review?.state === "allowed" && Object.values(states).every((s) => s.allowedActions.length === 0), { cards: facts.length, states });
	await shot("desktop-dark-after-restart");
${finish}`;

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

const environment = { scrubbed: scrubbedEnv, engine: engineUnderTest() };
const seedBox: { value: HoldSeed | null } = { value: null };
const server = await startInboxServer({ agentsOpen: true, prepare: (harness, dataDir) => { seedBox.value = seedHolds(harness.home, dataDir, join(harness.sessionDir, "zgw-main.jsonl"), harness.sessionDir); } });
if (!seedBox.value) throw new Error("seed_missing");
const seeded: HoldSeed = seedBox.value;
// The browser opens the page on localhost: the agent-tool client cookie is host-scoped, and the operator's own gateway at
// 127.0.0.1:8700 keeps a cookie of the same name in the same browser.
const browserUrl = server.webUrl.replace("127.0.0.1", "localhost");
const language = await fetch(`${server.webUrl}/api/settings/language`, { method: "PUT", body: JSON.stringify({ language: "ko" }), headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(10_000) });
const decisionsBefore = await fetch(`${server.webUrl}/api/decisions`, { signal: AbortSignal.timeout(10_000) }).then((res) => res.json()).catch((error) => ({ error: String(error) })) as { decisions?: { id: string; allowedActions: string[]; artifactReview?: unknown }[]; counters?: { pending: number; needsReview: number } };
const pendingBefore = (decisionsBefore.counters?.pending ?? 0) + (decisionsBefore.counters?.needsReview ?? 0);
console.log(`HOLD_QA_READY ${JSON.stringify({ webUrl: server.webUrl, browserUrl, language: language.status, environment, seed: seeded, pendingBefore,
	pending: decisionsBefore.decisions?.filter((d) => d.artifactReview).map((d) => [d.id, d.allowedActions]) ?? decisionsBefore })}`);
const results: StepResult[] = [];
let cleanup: Record<string, unknown> = {};
let storeFacts: Record<string, unknown> | null = null;
let restart: Record<string, unknown> | null = null;
try {
	results.push(await runStep("reference-viewport", reference(browserUrl, seeded, pendingBefore, "reference viewport before any override")));
	results.push(await runStep("desktop-1440-dark-cards", cards(browserUrl, seeded, pendingBefore, 1440, 900, "dark")));
	results.push(await runStep("desktop-1440-light-cards", cards(browserUrl, seeded, pendingBefore, 1440, 900, "light")));
	results.push(await runStep("mobile-390-dark-cards", cards(browserUrl, seeded, pendingBefore, 390, 844, "dark")));
	results.push(await runStep("mobile-390-light-cards", cards(browserUrl, seeded, pendingBefore, 390, 844, "light")));
	results.push(await runStep("desktop-1440-dark-allow-deny", actions(browserUrl, seeded, pendingBefore)));
	results.push(await runStep("desktop-1440-dark-outcomes", outcomes(browserUrl, seeded, pendingBefore)));
	const started = performance.now();
	try {
		await server.restart(async () => { storeFacts = inspectHolds(server.dataDir, seeded); });
		restart = { ok: true, ms: Math.round(performance.now() - started), gatewayPid: server.gatewayPid };
	} catch (error) {
		restart = { ok: false, error: tilde(error instanceof Error ? error.message : String(error)), ms: Math.round(performance.now() - started) };
	}
	results.push(await runStep("desktop-1440-dark-after-restart", afterRestart(browserUrl, seeded, pendingBefore)));
	results.push(await runStep("viewport-reset", reference(browserUrl, seeded, pendingBefore, "fresh tab after every override was released")));
	const before = results[0]?.checks[0]?.detail as { width: number; height: number } | undefined;
	const after = results.at(-1)?.checks[0]?.detail as { width: number; height: number } | undefined;
	const reset = Boolean(before && after && before.width === after.width && before.height === after.height);
	console.log(`QA_VIEWPORT_RESET pass=${reset} ${JSON.stringify({ before, after })}`);
	const facts = (storeFacts ?? {}) as Record<string, { state?: string; answered?: boolean; resumeInputs?: number; dispatches?: number; released?: boolean; resumeState?: string; decisionStatus?: string } | number>;
	const held = (name: string) => facts[name] as { state?: string; answered?: boolean; resumeInputs?: number; dispatches?: number; released?: boolean; resumeState?: string; decisionStatus?: string } | undefined;
	const storePass = Boolean(storeFacts) && held("allow")?.state === "allowed" && held("allow")?.answered === true && held("allow")?.resumeInputs === 1 && (held("allow")?.dispatches ?? 0) <= 1 && held("allow")?.released === false &&
		held("outcomes")?.state === "allowed" && held("outcomes")?.resumeInputs === 1 && (held("outcomes")?.dispatches ?? 0) <= 1 && held("outcomes")?.released === false &&
		held("deny")?.state === "denied" && held("deny")?.resumeInputs === 0 && held("deny")?.dispatches === 0 && held("deny")?.released === false && held("deny")?.resumeState === "unrequested" && facts.releases === 0;
	console.log(`QA_STORE pass=${storePass} ${JSON.stringify(storeFacts)}`);
	const pass = results.length === 9 && results.every((step) => step.ok) && reset && storePass && restart?.ok === true;
	const report = {
		task: "agent-collaboration-292 owner gap hold UI (takeover 56c69b17): the artifact review hold card in the web inbox, Allow resumes the read once through the owner route, Deny releases nothing, honest refusals (owner, network, conflict)",
		engine: "Aside CLI repl (browser order 1); own tabs only, each closed in its step; the outcome step blocks the issue call, drops one hold call and rewrites one expectedRevision inside the page so the gateway's own 403 and 409 reach the real card",
		browser: { url: browserUrl, host: "localhost", why: "the agent-tool client cookie is host-scoped; 127.0.0.1 would share it with the operator's gateway at 127.0.0.1:8700 in the same browser" },
		widths: { desktop: [1440, 900], mobile: [390, 844] }, colorSchemes: ["dark", "light"], palette: "the web UI ships one dark palette; light is the prefers-color-scheme emulation of the same page",
		seed: { path: "Store methods before the gateway opened the database (acceptAgentRequest, claim, consume, prepare/commit result, beginAgentArtifactRead, createArtifactSecurityHold, settleAgentActivation, settleArtifactRead); the summaries are seeded, the scan itself is proved by the read guards", holds: seeded.holds, agents: { a: seeded.agentA, b: seeded.agentB } },
		ownerProof: "web/app.js collaborationFetch: POST /api/agent-tool-client (HttpOnly SameSite=Strict cookie + page nonce) before the first owner call, one renewal after a 403; every click sends the revision on screen and a fresh submissionId",
		resumeProof: "read while the gateway was stopped: one agent.collaboration.input (origin collaboration_artifact_read) per allowed hold, at most one dispatch, no release event anywhere. The seed's bindings carry a synthetic session identity, so the gateway's dispatch of the queued continuation is refused (chat notice artifact_review_stale) and the hold stays queued; the engine-side dispatch and files.read continuation with a real session are test/contract/agent-collaboration-read-engine.contract.test.ts (F3)",
		environment, pass, viewportReset: { pass: reset, before, after }, store: { pass: storePass, facts: storeFacts }, restart, steps: results,
		pendingBefore: { badge: pendingBefore, holds: decisionsBefore.decisions?.filter((d) => d.artifactReview).map((d) => d.id) ?? null }, at: new Date().toISOString(),
	};
	writeFileSync(join(evidenceDir, "checks.json"), `${tilde(JSON.stringify(report, null, 2))}\n`);
	console.log(`HOLD_QA_RESULT pass=${pass} steps=${results.map((step) => `${step.name}:${step.ok}`).join(",")}`);
} finally {
	const pid = server.gatewayPid;
	let stopError: string | null = null;
	try { await server.stop(); } catch (error) { stopError = tilde(error instanceof Error ? error.message : String(error)); }
	cleanup = { gatewayPid: pid, gatewayStopped: stopError === null, stopError, restarts: restart ? 1 : 0, tabs: "each step closed its own tab in finally",
		overrides: "viewport and colour scheme are per tab and end with it; a fresh tab was measured against the reference", tempRoot: "the inbox server removed its own temp root on stop", at: new Date().toISOString() };
	writeFileSync(join(evidenceDir, "cleanup.json"), `${JSON.stringify(cleanup, null, 2)}\n`);
	console.log(`HOLD_QA_STOPPED ${JSON.stringify(cleanup)}`);
}
process.exit(results.length === 9 && results.every((step) => step.ok) ? 0 : 1);
