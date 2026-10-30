
const WEB = "http://127.0.0.1:58830";
const checks = [];
const check = (name, pass, detail) => { const row = { name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }; checks.push(row); console.log("CHECK " + JSON.stringify(row)); };
const shot = async (name) => { const buf = await page.screenshot(); const bytes = buf instanceof Uint8Array ? buf : (buf?.buffer instanceof Uint8Array ? buf.buffer : Buffer.from(buf)); console.log("SHOT " + name + " " + Buffer.from(bytes).toString("base64")); const api = await page.evaluate("fetch('/api/personas').then(r=>r.json()).then(async rows=>({list:rows,details:await Promise.all(rows.map(p=>fetch('/api/personas/'+p.id).then(r=>r.json())))}))"); console.log("API " + name + " " + JSON.stringify(api)); };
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
	tab = await openTab(WEB);
	let viewport = "unsupported";
	try { await page.setViewportSize({ width: 1280, height: 900 }); viewport = "set"; } catch (error) { viewport = "unsupported: " + (error?.message ?? error); }
	const size = await page.evaluate("[innerWidth, innerHeight]").catch(() => null);
	check("viewport", size && Math.abs(size[0] - 1280) <= 20, { requested: [1280, 900], viewport, size });
	await visible("#composer");

	await visible("#persona-group");
	check("sidebar group above conversation list", (await page.evaluate("document.getElementById('persona-group').compareDocumentPosition(document.getElementById('conv-list')) & Node.DOCUMENT_POSITION_FOLLOWING")) > 0);
	check("empty persona list line", (await text("#persona-list")).includes("아직 페르소나가 없습니다"));
	await shot("01-desktop-sidebar-empty");
	await click("#new-persona");
	await visible("#pe-form");
	check("new editor shows name, description, toggles and body", (await count("#pe-field-name")) === 1 && (await count("#pe-field-description")) === 1 && (await count("#pe-field-tools-web")) === 1 && (await count("#pe-body")) === 1);
	check("forbidden tools are not offered", (await count("#pe-field-tools-bash")) === 0 && (await count("#pe-field-tools-eval")) === 0);
	await fill("#pe-field-name", "면접관");
	await fill("#pe-field-description", "공고 회사의 면접관 역할로 내 이력서 기반 모의 면접을 진행");
	await blur();
	await visible("#pe-field-tools-web");
	await page.locator("#pe-field-tools-web").first().check();
	await visible("#pe-field-skills");
	await fill("#pe-field-skills", "ulw-research");
	await fill("#pe-body", "너는 지원 회사의 면접관이다. 질문 주제에 따라 CTO, 개발팀장 등 역할을 바꾸고, 매 질문 앞에 현재 역할을 적는다.");
	await blur();
	const originTexts = await page.evaluate("[...document.querySelectorAll('.pe-origin')].map((el) => el.textContent)");
	check("origin labels name package defaults and the persona", originTexts.includes("패키지 기본값") && originTexts.includes("페르소나"), originTexts);
	await shot("02-desktop-editor-new");
	await click("#pe-save");
	await visible("#persona-head");
	await visible("#persona-head-name");
	check("header names the persona", (await text("#persona-head-name")) === "면접관" && (await page.evaluate("document.getElementById('persona-head-name').getBoundingClientRect().width")) > 20);
	check("sidebar lists the persona", (await count("#persona-list li[data-conv]")) === 1 && (await text("#persona-list .persona-name")) === "면접관");
	check("conversation list no longer shows the persona", !(await text("#conv-list")).includes("면접관"));
	await shot("03-desktop-persona-conversation");
	await fill("#input", "안녕하세요. 모의 면접을 시작해 주세요.");
	await click("#send");
	await shot("04a-desktop-message-sent"); await until("fake model reply", replies("Hello from the fake model") + " >= 1", 90000);
	check("fake model replied in the persona conversation", true);
	await hidden("#interrupt", 60000);
	await shot("04-desktop-chat-reply");

} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify({ name: error?.name ?? null, message: error?.message ?? String(error), stack: String(error?.stack ?? "").split("\n").slice(0, 4) }));
} finally {
	if (tab) { try { await page.setViewportSize(null); console.log('CHECK ' + JSON.stringify({name:'viewport override cleared',pass:true})); } catch(e) { console.log('CHECK ' + JSON.stringify({name:'viewport override cleared',pass:false,detail:String(e)})); } await closeTab(tab); console.log('CHECK ' + JSON.stringify({name:'owned tab closed',pass:true})); }
}
console.log("CHECKS " + checks.length);
