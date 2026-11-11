import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { omoAi } from "../../src/engine/omo-ai.ts";
import { installedVersions, omoUnderTest } from "../contract/harness.ts";
import { seed, type Seed } from "./agent-collaboration-web-seed.ts";
import { startInboxServer } from "./inbox-server.ts";

/**
 * Browser QA of the agent collaboration web surface (agent-collaboration-292 task 11, C-10) against an isolated gateway
 * with the fake model, driven through the Aside CLI REPL (first in the browser order): each step opens its own tab, acts,
 * prints `CHECK <json>` and `SHOT <name> <base64 png>` lines and closes the tab. The requests are seeded through the real
 * Store admission path (acceptAgentRequest, claim, consume, settle, commitAgentResult, owner cancel) before the gateway
 * opens the database, so the cards read the same stored events and owner listing the engine path produces; the engine
 * path itself is task 12's proof. Run it inside the heavy test slot:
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

const evidenceDir = resolve(process.argv[2] ?? ".omo/evidence/agent-collaboration-292/task-11");
mkdirSync(evidenceDir, { recursive: true });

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

const helpers = (webUrl: string) => `
const WEB = ${JSON.stringify(webUrl)};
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
const sizeOf = () => page.evaluate("({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio, dark: matchMedia('(prefers-color-scheme: dark)').matches })");
const cardOf = (id) => ".collaboration-card[data-request-id=" + JSON.stringify(id) + "]";
const cardFacts = () => page.evaluate(${JSON.stringify(`[...document.querySelectorAll('.collaboration-card')].map((el) => { const r = el.getBoundingClientRect(); return { id: el.dataset.requestId, state: el.querySelector('.collab-state')?.textContent ?? '', stateKey: el.dataset.state, kind: el.querySelector('.collab-kind')?.textContent ?? '', title: el.querySelector('.collab-title')?.textContent ?? '', parties: el.querySelector('.collab-parties')?.textContent ?? '', cancel: el.querySelectorAll('[data-action=collaboration-cancel]').length, recheck: el.querySelectorAll('[data-action=collaboration-recheck]').length, files: [...el.querySelectorAll('[data-artifact-id]')].map((li) => li.dataset.artifactId), downloads: el.querySelectorAll('[data-action=collaboration-download]').length, result: el.querySelector('.collab-result .collab-text')?.textContent ?? '', notes: [...el.querySelectorAll('.collab-note')].map((n) => n.textContent), line: el.querySelector('.collab-line')?.textContent ?? '', textLength: el.textContent.trim().length, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), overflow: el.scrollWidth > el.clientWidth + 1, viewport: innerWidth }; })`)});
const uniqueCards = (facts) => new Set(facts.map((f) => f.id)).size === facts.length;
const pageOverflow = () => page.evaluate("document.documentElement.scrollWidth > innerWidth + 1 || document.getElementById('messages').scrollWidth > document.getElementById('messages').clientWidth + 1");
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

const mainConversation = (webUrl: string, seed: Seed, width: number, height: number, colorScheme: "light" | "dark", actions: boolean) => `${helpers(webUrl)}${open(width, height, colorScheme)}
	await until("four cards in main", "document.querySelectorAll('.collaboration-card').length >= 4", 30000);
	await until("kinds from the owner listing", "document.querySelectorAll('.collaboration-card .collab-kind').length >= 4", 30000);
	let facts = await cardFacts();
	const byId = Object.fromEntries(facts.map((f) => [f.id, f]));
	const R = ${JSON.stringify(seed.requests)};
	check("one card per seeded request, none duplicated or blank", facts.length === 4 && uniqueCards(facts) && facts.every((f) => f.textLength > 40) && [R.completed, R.failed, R.running, R.unresolved].every((id) => byId[id]), facts.map((f) => [f.id, f.textLength]));
	check("state words: completed, failed, running, delivery unconfirmed; nothing uncertain reads as done", byId[R.completed]?.state === "완료" && byId[R.failed]?.state === "실패" && byId[R.running]?.state === "진행 중" && byId[R.unresolved]?.state === "전달 미확인" && facts.filter((f) => f.state === "완료").length === 1, facts.map((f) => [f.id, f.state, f.stateKey]));
	check("kind tags from the listing: task, task, task, question", byId[R.completed]?.kind === "작업" && byId[R.failed]?.kind === "작업" && byId[R.running]?.kind === "작업" && byId[R.unresolved]?.kind === "질문", facts.map((f) => f.kind));
	check("main's cards are sent requests naming the sender and the other side", facts.every((f) => f.title === "보낸 협업 요청" && f.parties.includes("보낸 쪽") && f.parties.includes("받는 쪽") && f.parties.includes("다른 에이전트")), facts.map((f) => f.parties));
	check("cancel only on the two requests that can still move; recheck on every card", byId[R.running]?.cancel === 1 && byId[R.unresolved]?.cancel === 1 && byId[R.completed]?.cancel === 0 && byId[R.failed]?.cancel === 0 && facts.every((f) => f.recheck === 1), facts.map((f) => [f.id, f.cancel, f.recheck]));
	check("the completed card carries the result text and its file with a download action", byId[R.completed]?.result.includes("요약:") && byId[R.completed]?.files.length === 1 && byId[R.completed]?.files[0] === ${JSON.stringify(seed.artifact.id)} && byId[R.completed]?.downloads === 1, byId[R.completed]);
	check("the failed card carries the failure text", byId[R.failed]?.result.includes("요약하지 못했습니다"), byId[R.failed]?.result);
	check("the unconfirmed card explains itself", byId[R.unresolved]?.notes.some((n) => n.includes("확인하지 못했습니다")), byId[R.unresolved]?.notes);
	check("no card clips or overflows at this width", facts.every((f) => f.left >= 0 && f.right <= f.viewport && !f.overflow) && !(await pageOverflow()), facts.map((f) => [f.left, f.right, f.viewport, f.overflow]));
	await shot(${JSON.stringify(`${width >= 1000 ? "desktop" : "mobile"}-${colorScheme}`)});
	if (${actions}) {
		await click(cardOf(R.running) + " [data-action=collaboration-cancel]");
		await until("cancel answer", "(document.querySelector(" + q(cardOf(R.running) + " .collab-line") + ")?.textContent ?? '').length > 0", 20000);
		facts = await cardFacts();
		const running = facts.find((f) => f.id === R.running);
		check("cancel without the owner helper: the card says so and keeps its state", running?.line.includes("소유자 확인 도우미") && running?.line.includes("취소되지 않았습니다") && running?.state === "진행 중" && running?.cancel === 1, running);
		await click(cardOf(R.completed) + " [data-action=collaboration-download]");
		await until("download answer", "(document.querySelector(" + q(cardOf(R.completed) + " .collab-line") + ")?.textContent ?? '').length > 0", 20000);
		facts = await cardFacts();
		const completed = facts.find((f) => f.id === R.completed);
		check("download without the owner helper: the card says so, nothing pretends to be saved", completed?.line.includes("소유자 확인 도우미") && !completed?.line.includes("저장했습니다"), completed?.line);
		await click(cardOf(R.unresolved) + " [data-action=collaboration-recheck]");
		await until("recheck answer", "(document.querySelector(" + q(cardOf(R.unresolved) + " .collab-line") + ")?.textContent ?? '').length > 0", 20000);
		facts = await cardFacts();
		const unresolved = facts.find((f) => f.id === R.unresolved);
		check("recheck reads the listing again and the unconfirmed state stays unconfirmed", unresolved?.line === "상태를 다시 읽었습니다." && unresolved?.state === "전달 미확인", unresolved);
		await shot("desktop-${colorScheme}-after-actions");
		await page.goto(WEB);
		await visible("#composer");
		await until("cards after reload", "document.querySelectorAll('.collaboration-card').length >= 4", 30000);
		await until("kinds after reload", "document.querySelectorAll('.collaboration-card .collab-kind').length >= 4", 30000);
		facts = await cardFacts();
		check("a reload replays the same events once: still four cards, none duplicated, same states", facts.length === 4 && uniqueCards(facts) && facts.find((f) => f.id === R.running)?.state === "진행 중" && facts.find((f) => f.id === R.completed)?.state === "완료", facts.map((f) => [f.id, f.state]));
	}
${finish}`;

const agentConversations = (webUrl: string, seed: Seed) => `${helpers(webUrl)}${open(1440, 900, "dark")}
	const R = ${JSON.stringify(seed.requests)};
	await visible("#agent-list li[data-conv]");
	const openAgent = async (name) => { await page.evaluate("(() => { const row = [...document.querySelectorAll('#agent-list li[data-conv]')].find((li) => li.textContent.includes(" + q(name) + ")); row.click(); return true; })()"); await visible("#agent-head"); };
	await openAgent("요약가");
	await until("cards in 요약가", "document.querySelectorAll('.collaboration-card').length >= 4", 30000);
	await until("kinds in 요약가", "document.querySelectorAll('.collaboration-card .collab-kind').length >= 4", 30000);
	let facts = await cardFacts();
	let byId = Object.fromEntries(facts.map((f) => [f.id, f]));
	check("요약가 shows three received requests and the one it sent, none duplicated", facts.length === 4 && uniqueCards(facts) && [R.completed, R.failed, R.unresolved].every((id) => byId[id]?.title === "받은 협업 요청") && byId[R.cancelRequested]?.title === "보낸 협업 요청", facts.map((f) => [f.id, f.title]));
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
	check("검토자 shows the question from 요약가 (cancel requested) and the running task from main, none from other conversations", facts.length === 2 && uniqueCards(facts) && byId[R.cancelRequested]?.parties.includes("보낸 쪽 요약가") && byId[R.cancelRequested]?.state === "취소 요청됨" && byId[R.running]?.state === "진행 중" && byId[R.running]?.cancel === 1 && !byId[R.completed], facts.map((f) => [f.id, f.state, f.parties]));
	await shot("desktop-dark-agent-b");
	await click("#agent-manage");
	await visible("#pe-agent-list [data-act=edit]");
	await page.evaluate("(() => { const li = [...document.querySelectorAll('#pe-agent-list li')].find((row) => row.textContent.includes('요약가')); li.querySelector('[data-act=edit]').click(); return true; })()");
	await visible("#pe-form");
	await visible("#pe-field-collaboration-targets");
	await page.evaluate("(() => { document.getElementById('pe-field-collaboration-targets').scrollIntoView({ block: 'center' }); return true; })()");
	await shot("desktop-dark-editor-targets");
	const targets = await page.evaluate("[...document.querySelectorAll('#pe-field-collaboration-targets .pe-target')].map((el) => ({ id: el.dataset.agentId, name: el.querySelector('.pe-target-name')?.textContent, checked: el.querySelector('input').checked, missing: el.classList.contains('missing'), tag: el.querySelector('.pe-skill-missing')?.textContent ?? null }))");
	check("the targets row lists 검토자 checked, the deleted id as missing, and never 요약가 itself", targets.length === 2 && targets.some((t) => t.id === ${JSON.stringify(seed.agentB)} && t.name === "검토자" && t.checked && !t.missing) && targets.some((t) => t.id === "deadbeef" && t.missing && t.checked && t.tag === "없음") && !targets.some((t) => t.id === ${JSON.stringify(seed.agentA)}), targets);
	const labels = await page.evaluate("(() => { const row = document.querySelector('#pe-form .pe-row[data-field=\\"collaboration.targets\\"]'); const group = document.querySelector('#pe-form .pe-row[data-field=\\"collaboration\\"], #pe-form [data-field=\\"collaboration\\"]'); return { label: row?.querySelector('.pe-label')?.childNodes[0]?.textContent ?? '', help: row?.querySelector('.pe-label small')?.textContent ?? '', group: document.body.textContent.includes('협업') }; })()");
	check("the row is labelled in Korean with its one-way explanation", labels.label === "요청을 보낼 수 있는 에이전트" && labels.help.includes("한 방향") && labels.group, labels);
	await page.locator("#pe-field-collaboration-targets input[value=" + JSON.stringify(${JSON.stringify(seed.agentB)}) + "]").first().uncheck();
	const afterUncheck = await page.evaluate("[...document.querySelectorAll('#pe-field-collaboration-targets input')].map((el) => [el.value, el.checked])");
	await page.locator("#pe-field-collaboration-targets input[value=" + JSON.stringify(${JSON.stringify(seed.agentB)}) + "]").first().check();
	const afterCheck = await page.evaluate("[...document.querySelectorAll('#pe-field-collaboration-targets input')].map((el) => [el.value, el.checked])");
	check("unchecking and checking a target round-trips without touching the other entry", afterUncheck.some((r) => r[0] === ${JSON.stringify(seed.agentB)} && r[1] === false) && afterUncheck.some((r) => r[0] === "deadbeef" && r[1] === true) && afterCheck.every((r) => r[1] === true), { afterUncheck, afterCheck });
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
	check("the targets row fits the phone width with both entries", rects.targets === 2 && rects.right <= rects.viewport && rects.inputsRight.every((x) => x <= rects.viewport) && !rects.formOverflow && !rects.docOverflow, rects);
	await shot("mobile-dark-editor-targets");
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

const environment = { scrubbed: scrubbedEnv, engine: engineUnderTest() };
const seedBox: { value: Seed | null } = { value: null };
const server = await startInboxServer({ prepare: (harness, dataDir) => { seedBox.value = seed(harness.home, dataDir, join(harness.sessionDir, "zgw-main.jsonl"), harness.sessionDir); } });
if (!seedBox.value) throw new Error("seed_missing");
const seeded: Seed = seedBox.value;
// The checks compare the Korean texts; since improvement 251 a fresh home comes up in English, so the UI language is set first.
const language = await fetch(`${server.webUrl}/api/settings/language`, { method: "PUT", body: JSON.stringify({ language: "ko" }), headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(10_000) });
const listing = await fetch(`${server.webUrl}/api/agent-collaboration/requests?conv=main`, { signal: AbortSignal.timeout(10_000) }).then((res) => res.json()).catch((error) => ({ error: String(error) }));
console.log(`COLLAB_QA_READY ${JSON.stringify({ webUrl: server.webUrl, language: language.status, environment, seed: seeded, listing })}`);
const results: StepResult[] = [];
let cleanup: Record<string, unknown> = {};
try {
	results.push(await runStep("reference-viewport", reference(server.webUrl, "reference viewport before any override")));
	results.push(await runStep("desktop-1440-dark-main", mainConversation(server.webUrl, seeded, 1440, 900, "dark", true)));
	results.push(await runStep("desktop-1440-light-main", mainConversation(server.webUrl, seeded, 1440, 900, "light", false)));
	results.push(await runStep("desktop-1440-dark-agents-editor", agentConversations(server.webUrl, seeded)));
	results.push(await runStep("mobile-390-dark-main", mainConversation(server.webUrl, seeded, 390, 844, "dark", false)));
	results.push(await runStep("mobile-390-light-main", mainConversation(server.webUrl, seeded, 390, 844, "light", false)));
	results.push(await runStep("mobile-390-dark-editor", mobileEditor(server.webUrl, seeded)));
	results.push(await runStep("viewport-reset", reference(server.webUrl, "fresh tab after every override was released")));
	const before = results[0]?.checks[0]?.detail as { width: number; height: number } | undefined;
	const after = results.at(-1)?.checks[0]?.detail as { width: number; height: number } | undefined;
	const reset = Boolean(before && after && before.width === after.width && before.height === after.height);
	console.log(`QA_VIEWPORT_RESET pass=${reset} ${JSON.stringify({ before, after })}`);
	const listingAfter = await fetch(`${server.webUrl}/api/agent-collaboration/requests?conv=main`, { signal: AbortSignal.timeout(10_000) }).then((res) => res.json()).catch((error) => ({ error: String(error) }));
	const pass = results.every((step) => step.ok) && reset;
	const report = {
		task: "agent-collaboration-292 task 11 browser QA (C-10 cards, targets editor, origin labels)", engine: "Aside CLI repl (browser order 1); own tabs only, each closed in its step",
		widths: { desktop: [1440, 900], mobile: [390, 844] }, colorSchemes: ["dark", "light"], palette: "the web UI ships one dark palette; light is the prefers-color-scheme emulation of the same page",
		seed: { path: "Store admission methods before the gateway opened the database (acceptAgentRequest, claim, consume, settle, prepare/commit result, owner cancel); engine path is task 12", requests: seeded.requests, artifact: seeded.artifact },
		environment, pass, viewportReset: { pass: reset, before, after }, steps: results, listing: { before: listing, after: listingAfter }, at: new Date().toISOString(),
	};
	writeFileSync(join(evidenceDir, "checks.json"), `${tilde(JSON.stringify(report, null, 2))}\n`);
	console.log(`COLLAB_QA_RESULT pass=${pass} steps=${results.map((step) => `${step.name}:${step.ok}`).join(",")}`);
} finally {
	const pid = server.gatewayPid;
	let stopError: string | null = null;
	try { await server.stop(); } catch (error) { stopError = tilde(error instanceof Error ? error.message : String(error)); }
	cleanup = { gatewayPid: pid, gatewayStopped: stopError === null, stopError, tabs: "each step closed its own tab in finally", overrides: "viewport and colour scheme are per tab and end with it; a fresh tab was measured against the reference", at: new Date().toISOString() };
	writeFileSync(join(evidenceDir, "cleanup.json"), `${JSON.stringify(cleanup, null, 2)}\n`);
	console.log(`COLLAB_QA_STOPPED ${JSON.stringify(cleanup)}`);
}
process.exit(results.length === 8 && results.every((step) => step.ok) ? 0 : 1);
