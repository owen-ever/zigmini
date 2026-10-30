
const WEB = "http://127.0.0.1:59076";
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

 await visible('#persona-list li[data-conv]'); await click('#persona-list li[data-conv]'); await visible('#persona-head');
 await until('history', replies('Hello from the fake model') + ' >= 1');
 await fill('#input','/compact'); await click('#send');
 await until('compact completion', "[...document.querySelectorAll('.system')].some(el => /대화 요약(?:을 완료|에 실패)/.test(el.textContent))",90000);
 await hidden('#interrupt',90000);
 check('compact completed', await page.evaluate("[...document.querySelectorAll('.system')].some(el => /대화 요약을 완료/.test(el.textContent))")); check('compact has no visible system error', !(await page.evaluate("[...document.querySelectorAll('.system.error')].some(el => /compact|압축|요약/i.test(el.textContent))")));
 await shot('18-desktop-compact');
 await click('#persona-edit'); await visible('#pe-source-file');
 await page.evaluate("(() => { const file = new File(['# Resume - browser QA fixture.'], 'resume.md', {type:'text/markdown'}); const data = new DataTransfer(); data.items.add(file); const input=document.getElementById('pe-source-file'); input.files=data.files; input.dispatchEvent(new Event('change',{bubbles:true})); return {name:input.files[0].name}; })()");
 await click('#pe-source-upload');
 await until('uploaded resume in source tree', "(document.querySelector('#pe-files')?.textContent ?? '').includes('resume.md')");
 check('source upload appears in knowledge tree',(await text('#pe-files')).includes('resume.md'));
 await shot('19-desktop-upload-resume');
 await click('#personas-close');

} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify({ name: error?.name ?? null, message: error?.message ?? String(error), stack: String(error?.stack ?? "").split("\n").slice(0, 4) }));
} finally {
	if (tab) { try { await page.emulate(null); console.log('CHECK ' + JSON.stringify({name:'viewport override cleared',pass:true})); } catch(e) { console.log('CHECK ' + JSON.stringify({name:'viewport override cleared',pass:false,detail:String(e)})); } await closeTab(tab); console.log('CHECK ' + JSON.stringify({name:'owned tab closed',pass:true})); }
}
console.log("CHECKS " + checks.length);
