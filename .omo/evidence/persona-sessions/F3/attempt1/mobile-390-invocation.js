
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
	try { await page.setViewportSize({ width: 390, height: 844 }); viewport = "set"; } catch (error) { viewport = "unsupported: " + (error?.message ?? error); }
	const size = await page.evaluate("[innerWidth, innerHeight]").catch(() => null);
	check("viewport", size && Math.abs(size[0] - 390) <= 20, { requested: [390, 844], viewport, size });
	await visible("#composer");

	check("sidebar hidden on the phone width", await isHidden(".sidebar"));
	await visible("#toggle-personas");
	await shot("13-mobile-chat");
	await click("#toggle-personas");
	await visible("#pe-persona-list");
	check("phone list shows the persona with open and edit", (await text("#pe-persona-list")).includes("면접관") && (await count("#pe-persona-list [data-act='open']")) === 1 && (await count("#pe-persona-list [data-act='edit']")) === 1);
	await shot("14-mobile-persona-list");
	await click("#pe-persona-list [data-act='edit']");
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
	await click("#personas-nav-list");
	await visible("#pe-persona-list [data-act='open']");
	await click("#pe-persona-list [data-act='open']");
	await visible("#persona-head");
	check("phone header names the persona", (await text("#persona-head-name")) === "면접관");
	const headRects = await page.evaluate("(() => { const head = document.getElementById('persona-head').getBoundingClientRect(); const actions = document.querySelector('.chat-actions').getBoundingClientRect(); const badge = document.getElementById('persona-stale').getBoundingClientRect(); return { nameWidth: document.getElementById('persona-head-name').getBoundingClientRect().width, headBottom: head.bottom, actionsTop: actions.top, badgeRight: badge.right, viewport: innerWidth }; })()");
	check("phone header shows the name and keeps the persona block above the action buttons", headRects.nameWidth > 20 && headRects.headBottom <= headRects.actionsTop + 1 && headRects.badgeRight <= headRects.viewport, headRects);
	await shot("17-mobile-persona-conversation");

} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify({ name: error?.name ?? null, message: error?.message ?? String(error), stack: String(error?.stack ?? "").split("\n").slice(0, 4) }));
} finally {
	if (tab) { try { await page.setViewportSize(null); console.log('CHECK ' + JSON.stringify({name:'viewport override cleared',pass:true})); } catch(e) { console.log('CHECK ' + JSON.stringify({name:'viewport override cleared',pass:false,detail:String(e)})); } await closeTab(tab); console.log('CHECK ' + JSON.stringify({name:'owned tab closed',pass:true})); }
}
console.log("CHECKS " + checks.length);
