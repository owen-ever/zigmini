import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { startInboxServer } from "./inbox-server.ts";

/**
 * Browser QA of the agent screens (agent-sessions todo 10) against an isolated gateway with the fake model, driven
 * through the Aside CLI REPL (first in the browser order): each step is one `aside repl` call that opens its own tab,
 * acts, prints `CHECK <json>` and `SHOT <name> <base64 png>` lines and closes the tab. Run it inside the heavy test slot:
 *   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/agent-web-qa.ts [evidence-dir]
 */
const evidenceDir = resolve(process.argv[2] ?? ".omo/evidence/agent-sessions/task-10");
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

// Inside the REPL only basic Playwright calls are relied on (openTab, locator click/fill/check, screenshot, evaluate);
// reading and waiting go through page.evaluate so the step does not depend on locator options Aside may not offer.
const common = (webUrl: string, width: number, height: number) => `
const WEB = ${JSON.stringify(webUrl)};
const checks = [];
const check = (name, pass, detail) => { const row = { name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }; checks.push(row); console.log("CHECK " + JSON.stringify(row)); };
const shot = async (name) => { const buf = await page.screenshot(); const bytes = buf instanceof Uint8Array ? buf : (buf?.buffer instanceof Uint8Array ? buf.buffer : Buffer.from(buf)); console.log("SHOT " + name + " " + Buffer.from(bytes).toString("base64")); };
const q = (selector) => JSON.stringify(selector);
const text = async (selector) => page.evaluate("(document.querySelector(" + q(selector) + ")?.textContent ?? '')");
const count = async (selector) => page.evaluate("document.querySelectorAll(" + q(selector) + ").length");
const disabled = async (selector) => page.evaluate("Boolean(document.querySelector(" + q(selector) + ")?.disabled)");
const shown = (selector) => "(() => { const el = document.querySelector(" + q(selector) + "); return Boolean(el) && !el.hidden && el.getClientRects().length > 0; })()";
const isHidden = async (selector) => !(await page.evaluate(shown(selector)));
const until = async (name, expr, timeout = 20000) => { await page.evaluate("new Promise((resolve, reject) => { const ready = () => Boolean(" + expr + "); if (ready()) return resolve(true); const observer = new MutationObserver(() => { if (ready()) { observer.disconnect(); clearTimeout(timer); resolve(true); } }); observer.observe(document.documentElement, {subtree:true, childList:true, attributes:true, characterData:true}); const timer = setTimeout(() => { observer.disconnect(); reject(new Error(" + JSON.stringify("timeout waiting for " + name) + ")); }, " + timeout + "); })") };
const visible = (selector, timeout) => until("visible " + selector, shown(selector), timeout);
const hidden = (selector, timeout) => until("hidden " + selector, "!" + shown(selector), timeout);
const replies = (needle) => "[...document.querySelectorAll('.msg-text')].filter((el) => el.textContent.includes(" + q(needle) + ")).length";
const click = async (selector) => page.locator(selector).first().click();
const fill = async (selector, value) => page.locator(selector).first().fill(value);
const blur = async () => page.evaluate("(() => { document.activeElement?.blur(); return true; })()");
let tab = null;
try {
	tab = await openTab(WEB + "/api/health");
	await page.evaluate("localStorage.setItem('zgw.tour.done', '1')");
	await page.goto(WEB);
	let viewport = "unsupported";
	try { await page.setViewportSize({ width: ${width}, height: ${height} }); viewport = "set"; } catch (error) { viewport = "unsupported: " + (error?.message ?? error); }
	const size = await page.evaluate("[innerWidth, innerHeight]").catch(() => null);
	check("viewport", size && Math.abs(size[0] - ${width}) <= 20, { requested: [${width}, ${height}], viewport, size });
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

const desktopCreateAndChat = (webUrl: string) => `${common(webUrl, 1280, 900)}
	await visible("#agent-group");
	check("main row above the agent group", (await page.evaluate("document.getElementById('conv-list').compareDocumentPosition(document.getElementById('agent-group')) & Node.DOCUMENT_POSITION_FOLLOWING")) > 0);
	check("empty agent list line", (await text("#agent-list")).includes("아직 에이전트가 없습니다"));
	await shot("01-desktop-sidebar-empty");
	await click("#agent-manage");
	await visible("#pe-new");
	check("sidebar has no add button and header has no edit button", (await count("#new-agent")) === 0 && (await count("#agent-edit")) === 0);
	await click("#pe-new");
	await visible("#pe-form");
	check("new editor shows name, description, toggles and body", (await count("#pe-field-name")) === 1 && (await count("#pe-field-description")) === 1 && (await count("#pe-field-tools-web")) === 1 && (await count("#pe-body")) === 1);
	// agent-ux todo 8: the prohibited tools are read-only switch rows with a visible reason; the schema row is not drawn.
	const forbiddenRows = await page.evaluate("['pe-field-tools-bash', 'pe-field-tools-eval'].map((id) => { const el = document.getElementById(id); const help = el && document.getElementById(el.getAttribute('aria-describedby') ?? ''); return el ? { count: document.querySelectorAll('#' + id).length, role: el.getAttribute('role'), checked: el.getAttribute('aria-checked'), ariaDisabled: el.getAttribute('aria-disabled'), disabled: el.disabled, helpShown: Boolean(help) && help.getClientRects().length > 0 && help.textContent.includes('금지 이유') } : null; })");
	check("forbidden tools are offered as one read-only switch each that cannot be turned on, with the visible reason", forbiddenRows.every((row) => row && row.count === 1 && row.role === "switch" && row.checked === "false" && row.ariaDisabled === "true" && row.disabled && row.helpShown), forbiddenRows);
	check("schema row is not drawn", (await count("#pe-field-schema")) === 0 && (await count("[data-field='schema']")) === 0);
	await fill("#pe-field-name", "면접관");
	await fill("#pe-field-description", "공고 회사의 면접관 역할로 내 이력서 기반 모의 면접을 진행");
	await blur();
	await visible("#pe-field-tools-web");
	await click("#pe-field-tools-web");
	check("web research switch turns on (role=switch, aria-checked)", (await page.evaluate("(() => { const el = document.getElementById('pe-field-tools-web'); return el.getAttribute('role') + ':' + el.getAttribute('aria-checked'); })()")) === "switch:true");
	// agent-ux todo 10: the allowed skills are a check list of the installed skills (one checkbox per skill, no text input).
	await visible("#pe-field-skills .pe-skill input[value='ulw-research']:not(:disabled)", 60000);
	await page.locator("#pe-field-skills .pe-skill input[value='ulw-research']").first().check();
	await fill("#pe-body", "너는 지원 회사의 면접관이다. 질문 주제에 따라 CTO, 개발팀장 등 역할을 바꾸고, 매 질문 앞에 현재 역할을 적는다.");
	await blur();
	const originTexts = await page.evaluate("[...document.querySelectorAll('.pe-origin')].map((el) => el.textContent)");
	check("origin labels name package defaults and the agent", originTexts.includes("패키지 기본값") && originTexts.includes("에이전트"), originTexts);
	await shot("02-desktop-editor-new");
	await click("#pe-save");
	await visible("#agent-head");
	await visible("#agent-head-name");
	check("header names the agent", (await text("#agent-head-name")) === "면접관" && (await page.evaluate("document.getElementById('agent-head-name').getBoundingClientRect().width")) > 20);
	const savedSource = await page.evaluate("fetch('/api/agents').then((res) => res.json()).then((list) => fetch('/api/agents/' + encodeURIComponent(list[0].id)).then((res) => res.json())).then((detail) => detail.source)");
	check("saved source carries the web switch and no bash or eval value", typeof savedSource === "string" && savedSource.includes("web: true") && !/\\b(bash|eval)\\b/.test(savedSource), savedSource);
	check("sidebar lists the agent", (await count("#agent-list li[data-conv]")) === 1 && (await text("#agent-list .agent-conv-name")) === "면접관");
	check("conversation list no longer shows the agent", !(await text("#conv-list")).includes("면접관"));
	await shot("03-desktop-agent-conversation");
	await fill("#input", "안녕하세요. 모의 면접을 시작해 주세요.");
	await click("#send");
	await until("fake model reply", replies("Hello from the fake model") + " >= 1", 90000);
	check("fake model replied in the agent conversation", true);
	await hidden("#interrupt", 60000);
	await shot("04-desktop-chat-reply");
${finish}`;

const desktopEditStaleRotate = (webUrl: string) => `${common(webUrl, 1280, 900)}
	await visible("#agent-list li[data-conv]");
	await click("#agent-list li[data-conv]");
	await visible("#agent-head");
	await until("history", replies("Hello from the fake model") + " >= 1", 30000);
	check("agent conversation reopens with its history", true);
	await click("#agent-manage");
	await visible("#pe-agent-list [data-act=edit]");
	await click("#pe-agent-list [data-act=edit]");
	await visible("#pe-form");
	check("editor of the existing agent shows the knowledge files and the delete button", (await count("#pe-files")) === 1 && (await count("#pe-delete-open")) === 1);
	check("knowledge tree lists MEMORY.md and source", (await text("#pe-files")).includes("MEMORY.md") && (await text("#pe-files")).includes("source/"));
	await page.locator("#pe-field-notify").first().check();
	await visible("#pe-save");
	await click("#pe-save");
	await visible("#agents-status.ok");
	// agent-ux todo 13: the save line says the open session keeps the previous definition (this agent has an open session).
	check("save reports that the open session keeps the previous definition", (await text("#agents-status")).includes("열린 세션은 이전 정의를"));
	await shot("05-desktop-editor-saved");
	await click("#agents-close");
	await visible("#agent-stale");
	// agent-ux todo 20 (bug 283): the notice is a status text (not a button) with an explanation visible without a mouse;
	// the new-session button is highlighted, says it applies the change, and asks before rotating.
	const notice = await page.evaluate("(() => { const el = document.getElementById('agent-stale'); const hint = document.querySelector('.agent-stale-hint:not(.short)'); const button = document.getElementById('rotate-session'); return { tag: el.tagName, role: el.getAttribute('role'), text: document.getElementById('agent-stale-text').textContent, hintShown: Boolean(hint) && hint.getClientRects().length > 0, hint: hint?.textContent ?? '', attention: button.classList.contains('attention'), label: button.textContent, ariaLabel: button.getAttribute('aria-label') }; })()");
	check("definition status after editing an agent with an open session: a status text, its visible explanation and the highlighted new-session button",
		notice.tag === "SPAN" && notice.role === "status" && notice.text === "정의가 바뀌었습니다" && notice.hintShown && notice.hint === "새 세션 버튼을 누르면 바뀐 정의가 적용됩니다" && notice.attention && notice.label === "새 세션으로 적용" && notice.ariaLabel === "새 세션으로 적용", notice);
	await shot("06-desktop-stale-status");
	const threadBefore = await text("#conv-thread");
	// The button asks first; the step answers yes and keeps the question it was asked.
	await page.evaluate("(() => { window.__zgwConfirm = null; window.confirm = (message) => { window.__zgwConfirm = message; return true; }; return true; })()");
	await click("#rotate-session");
	const confirmText = await page.evaluate("window.__zgwConfirm");
	check("new-session button asks to apply the changed definition", confirmText === "새 세션을 열어 바뀐 정의를 적용할까요? 화면 기록은 남습니다.", confirmText);
	await hidden("#session-transition", 60000);
	// The button sends conversation.rotate. Plan todo 7 (same wave) teaches the agent-role extension zgw.continuity_readiness;
	// on a tree without it the gateway refuses the rotation and says so in the chat. Either outcome proves the request
	// reached the gateway; only a successful rotation can go on to the new session and the cleared badge.
	const refusal = "[...document.querySelectorAll('.system.error')].some((el) => el.textContent.includes('zgw.continuity_readiness'))";
	await until("rotation outcome", "(document.querySelector('#conv-thread')?.textContent ?? '') !== " + q(threadBefore) + " || " + refusal, 30000);
	const rotated = (await text("#conv-thread")) !== threadBefore;
	const refused = await page.evaluate(refusal);
	check("새 세션으로 적용 sent conversation.rotate to the gateway", rotated || refused, { rotated, refused });
	if (rotated) {
		await fill("#input", "새 세션 확인");
		await click("#send");
		await until("second fake model reply", replies("Hello from the fake model") + " >= 2", 90000);
		await hidden("#interrupt", 60000);
		await hidden("#agent-stale", 20000);
	}
	const serverView = await page.evaluate("fetch('/api/agents').then((res) => res.json()).then((rows) => rows.map((row) => ({ name: row.name, stale: row.stale, sha: String(row.definitionSha).slice(0, 12) })))");
	const badgeHidden = await isHidden("#agent-stale");
	const buttonNormal = await page.evaluate("(() => { const button = document.getElementById('rotate-session'); return !button.classList.contains('attention') && button.textContent === '새 세션'; })()");
	check("server, status and new-session button agree on stale after the rotation attempt", Array.isArray(serverView) && serverView.length === 1 && serverView[0].stale === !rotated && badgeHidden === rotated && buttonNormal === rotated,
		{ serverView, badgeHidden, buttonNormal, rotated, refused, note: rotated ? "the new session applied the edited definition; the status cleared and the button is plain again" : "rotation refused on this tree: the agent-role readiness RPC arrives with plan todo 7" });
	await shot(rotated ? "07-desktop-stale-cleared" : "07-desktop-rotate-refused-before-todo7");
	// Manual compaction needs history outside the default keepRecentTokens suffix. The fake model's short
	// replies alone never reach that boundary. Send real turns; do not inject a compaction event or edit the session.
	if (rotated) {
		const before = await page.evaluate(replies("Hello from the fake model"));
		await fill("#input", "Public compaction fixture context. ".repeat(3500));
		await click("#send");
		await until("compaction source reply", replies("Hello from the fake model") + " >= " + (before + 1), 90000);
		await hidden("#interrupt", 60000);
		await fill("#input", "앞선 대화 내용을 유지해 주세요.");
		await click("#send");
		await until("compaction retained reply", replies("Hello from the fake model") + " >= " + (before + 2), 90000);
		await hidden("#interrupt", 60000);
		await fill("#input", "/compact");
		await click("#send");
		await until("manual compaction completed", "[...document.querySelectorAll('.system')].some(el => /대화 요약을 완료|Finished summarizing the conversation/.test(el.textContent))", 90000);
		check("manual compaction completed", !(await page.evaluate("[...document.querySelectorAll('.system.error')].some(el => /요약/.test(el.textContent))")));
		await shot("18-desktop-compact");
	}
${finish}`;

const desktopDeleteAndRestore = (webUrl: string) => `${common(webUrl, 1280, 900)}
	await visible("#agent-list li[data-conv]");
	await click("#agent-list li[data-conv]");
	await visible("#agent-head");
	await click("#agent-manage");
	await visible("#pe-agent-list [data-act=edit]");
	await click("#pe-agent-list [data-act=edit]");
	await visible("#pe-delete-open");
	check("delete confirmation stays hidden until 삭제 is pressed", await isHidden("#pe-delete"));
	await click("#pe-delete-open");
	await visible("#pe-delete");
	check("delete button starts disabled", await disabled("#pe-delete-confirm"));
	await fill("#pe-delete-name", "면접");
	check("delete button stays disabled on a mismatched name", await disabled("#pe-delete-confirm"));
	await shot("08-desktop-delete-wrong-name");
	await fill("#pe-delete-name", "면접관");
	check("delete button enables on the exact name", !(await disabled("#pe-delete-confirm")));
	await shot("09-desktop-delete-right-name");
	await click("#pe-delete-confirm");
	await visible("#agents-status.ok");
	check("delete reports the 30-day trash", (await text("#agents-status")).includes("보관함"));
	await visible("#pe-agent-list");
	check("list is empty after the delete", (await text("#pe-agent-list")).includes("아직 에이전트가 없습니다"));
	check("sidebar group is empty after the delete", (await count("#agent-list li[data-conv]")) === 0);
	check("chat returned to main", await isHidden("#agent-head"));
	await shot("10-desktop-after-delete");
	await click("#agents-nav-trash");
	await visible("#pe-trash-list li[data-entry]");
	check("trash lists the deleted agent", (await text("#pe-trash-list")).includes("면접관"));
	await shot("11-desktop-trash");
	await click("#pe-trash-list [data-act='restore']");
	await visible("#agents-status.ok");
	await click("#agents-close");
	await visible("#agent-head");
	check("restored agent conversation is open again", (await text("#agent-head-name")) === "면접관" && (await count("#agent-list li[data-conv]")) === 1);
	await until("restored history", replies("Hello from the fake model") + " >= 1", 30000);
	check("restored conversation keeps its history", true);
	await shot("12-desktop-restored");
${finish}`;

const mobile = (webUrl: string) => `${common(webUrl, 390, 844)}
	check("sidebar hidden on the phone width", await isHidden(".sidebar"));
	await visible("#toggle-agents");
	await shot("13-mobile-chat");
	await click("#toggle-agents");
	await visible("#pe-agent-list");
	check("phone list shows the agent with open and edit", (await text("#pe-agent-list")).includes("면접관") && (await count("#pe-agent-list [data-act='open']")) === 1 && (await count("#pe-agent-list [data-act='edit']")) === 1);
	await shot("14-mobile-agent-list");
	await click("#pe-agent-list [data-act='edit']");
	await visible("#pe-form");
	const overflow = await page.evaluate("document.documentElement.scrollWidth > innerWidth + 1");
	check("editor does not overflow the phone width", !overflow);
	await shot("15-mobile-editor");
	await click("#pe-delete-open");
	await visible("#pe-delete");
	await fill("#pe-delete-name", "면접관X");
	check("phone delete button disabled on a wrong name", await disabled("#pe-delete-confirm"));
	await shot("16-mobile-delete-wrong-name");
	await click("#pe-delete-keep");
	await click("#agents-nav-list");
	await visible("#pe-agent-list [data-act='open']");
	await click("#pe-agent-list [data-act='open']");
	await visible("#agent-head");
	check("phone header names the agent", (await text("#agent-head-name")) === "면접관");
	const headRects = await page.evaluate("(() => { const head = document.getElementById('agent-head').getBoundingClientRect(); const actions = document.querySelector('.chat-actions').getBoundingClientRect(); const badge = document.getElementById('agent-stale').getBoundingClientRect(); return { nameWidth: document.getElementById('agent-head-name').getBoundingClientRect().width, headBottom: head.bottom, actionsTop: actions.top, badgeRight: badge.right, viewport: innerWidth }; })()");
	check("phone header shows the name and keeps the agent block above the action buttons", headRects.nameWidth > 20 && headRects.headBottom <= headRects.actionsTop + 1 && headRects.badgeRight <= headRects.viewport, headRects);
	await shot("17-mobile-agent-conversation");
${finish}`;

const server = await startInboxServer({ agentsOpen: true });
// The checks compare the Korean texts; since improvement 251 a fresh home comes up in English, so the UI language is set first.
const language = await fetch(`${server.webUrl}/api/settings/language`, { method: "PUT", body: JSON.stringify({ language: "ko" }), headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(10_000) });
console.log(`AGENT_QA_READY ${JSON.stringify({ webUrl: server.webUrl, language: language.status })}`);
const results: StepResult[] = [];
try {
	results.push(await runStep("desktop-create-chat", desktopCreateAndChat(server.webUrl)));
	results.push(await runStep("desktop-edit-stale-rotate", desktopEditStaleRotate(server.webUrl)));
	results.push(await runStep("desktop-delete-restore", desktopDeleteAndRestore(server.webUrl)));
	results.push(await runStep("mobile-390", mobile(server.webUrl)));
	const agentsAfter = await fetch(`${server.webUrl}/api/agents`, { signal: AbortSignal.timeout(10_000) }).then((res) => res.json()).catch((error) => ({ error: String(error) }));
	const trashAfter = await fetch(`${server.webUrl}/api/agents/trash`, { signal: AbortSignal.timeout(10_000) }).then((res) => res.json()).catch((error) => ({ error: String(error) }));
	const pass = results.every((step) => step.ok);
	const report = {
		task: "agent-sessions todo 10 browser QA", engine: "Aside CLI repl (browser order 1)", widths: { desktop: 1280, mobile: 390 },
		pass, steps: results, api: { agentsAfter, trashAfter }, at: new Date().toISOString(),
	};
	writeFileSync(join(evidenceDir, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
	console.log(`AGENT_QA_RESULT pass=${pass} steps=${results.map((step) => `${step.name}:${step.ok}`).join(",")}`);
} finally {
	await server.stop();
	console.log("AGENT_QA_STOPPED");
}
process.exit(results.length === 4 && results.every((step) => step.ok) ? 0 : 1);
