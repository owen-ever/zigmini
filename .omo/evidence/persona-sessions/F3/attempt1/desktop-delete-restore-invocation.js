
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

	await visible("#persona-list li[data-conv]");
	await click("#persona-list li[data-conv]");
	await visible("#persona-head");
	await click("#persona-edit");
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
	await visible("#personas-status.ok");
	check("delete reports the 30-day trash", (await text("#personas-status")).includes("보관함"));
	await visible("#pe-persona-list");
	check("list is empty after the delete", (await text("#pe-persona-list")).includes("아직 페르소나가 없습니다"));
	check("sidebar group is empty after the delete", (await count("#persona-list li[data-conv]")) === 0);
	check("chat returned to main", await isHidden("#persona-head"));
	await shot("10-desktop-after-delete");
	await click("#personas-nav-trash");
	await visible("#pe-trash-list li[data-entry]");
	check("trash lists the deleted persona", (await text("#pe-trash-list")).includes("면접관"));
	await shot("11-desktop-trash");
	await click("#pe-trash-list [data-act='restore']");
	await visible("#personas-status.ok");
	await click("#personas-close");
	await visible("#persona-head");
	check("restored persona conversation is open again", (await text("#persona-head-name")) === "면접관" && (await count("#persona-list li[data-conv]")) === 1);
	await until("restored history", replies("Hello from the fake model") + " >= 1", 30000);
	check("restored conversation keeps its history", true);
	await shot("12-desktop-restored");

} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify({ name: error?.name ?? null, message: error?.message ?? String(error), stack: String(error?.stack ?? "").split("\n").slice(0, 4) }));
} finally {
	if (tab) { try { await page.setViewportSize(null); console.log('CHECK ' + JSON.stringify({name:'viewport override cleared',pass:true})); } catch(e) { console.log('CHECK ' + JSON.stringify({name:'viewport override cleared',pass:false,detail:String(e)})); } await closeTab(tab); console.log('CHECK ' + JSON.stringify({name:'owned tab closed',pass:true})); }
}
console.log("CHECKS " + checks.length);
