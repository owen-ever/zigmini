
const WEB = "http://127.0.0.1:61512";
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
	await until("history", replies("Hello from the fake model") + " >= 1", 30000);
	check("persona conversation reopens with its history", true);
	await click("#persona-edit");
	await visible("#pe-form");
	check("editor of the existing persona shows the knowledge files and the delete button", (await count("#pe-files")) === 1 && (await count("#pe-delete-open")) === 1);
	check("knowledge tree lists MEMORY.md and source", (await text("#pe-files")).includes("MEMORY.md") && (await text("#pe-files")).includes("source/"));
	await page.locator("#pe-field-notify").first().check(); await shot("05a-desktop-definition-edited");
	await visible("#pe-save");
	await click("#pe-save");
	await visible("#personas-status.ok");
	check("save reports the next-session rule", (await text("#personas-status")).includes("새 세션부터"));
	await shot("05-desktop-editor-saved");
	await click("#personas-close");
	await visible("#persona-stale");
	check("stale badge after editing a persona with an open session", (await text("#persona-stale")).includes("새 세션부터 적용"));
	await shot("06-desktop-stale-badge");
	const threadBefore = await text("#conv-thread");
	await click("#persona-stale");
	await hidden("#session-transition", 60000);
	// The badge sends conversation.rotate. Plan todo 7 (same wave) teaches the persona-role extension zgw.continuity_readiness;
	// on a tree without it the gateway refuses the rotation and says so in the chat. Either outcome proves the request
	// reached the gateway; only a successful rotation can go on to the new session and the cleared badge.
	const refusal = "[...document.querySelectorAll('.system.error')].some((el) => el.textContent.includes('zgw.continuity_readiness'))";
	await until("rotation outcome", "(document.querySelector('#conv-thread')?.textContent ?? '') !== " + q(threadBefore) + " || " + refusal, 30000);
	const rotated = (await text("#conv-thread")) !== threadBefore;
	const refused = await page.evaluate(refusal);
	check("새 세션 badge successfully rotates", rotated && !refused, { rotated, refused });
	if (rotated) { await shot("07a-desktop-new-session");
		await fill("#input", "새 세션 확인");
		await click("#send");
		await until("second fake model reply", replies("Hello from the fake model") + " >= 2", 90000);
		await hidden("#interrupt", 60000);
		await hidden("#persona-stale", 20000);
	}
	const serverView = await page.evaluate("fetch('/api/personas').then((res) => res.json()).then((rows) => rows.map((row) => ({ name: row.name, stale: row.stale, sha: String(row.definitionSha).slice(0, 12) })))");
	const badgeHidden = await isHidden("#persona-stale");
	check("server and badge agree on stale after the rotation attempt", Array.isArray(serverView) && serverView.length === 1 && serverView[0].stale === !rotated && badgeHidden === rotated,
		{ serverView, badgeHidden, rotated, refused, note: rotated ? "the new session applied the edited definition and the badge cleared" : "rotation refused on this tree: the persona-role readiness RPC arrives with plan todo 7" });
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
		await until("manual compaction completed", "[...document.querySelectorAll('.system')].some(el => /대화 요약을 완료/.test(el.textContent))", 90000);
		check("manual compaction completed", !(await page.evaluate("[...document.querySelectorAll('.system.error')].some(el => /요약/.test(el.textContent))")));
		await shot("18-desktop-compact");
	}

} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify({ name: error?.name ?? null, message: error?.message ?? String(error), stack: String(error?.stack ?? "").split("\n").slice(0, 4) }));
} finally {
	if (tab) { try { await page.emulate(null); console.log('CHECK ' + JSON.stringify({name:'viewport override cleared',pass:true})); } catch(e) { console.log('CHECK ' + JSON.stringify({name:'viewport override cleared',pass:false,detail:String(e)})); } await closeTab(tab); console.log('CHECK ' + JSON.stringify({name:'owned tab closed',pass:true})); }
}
console.log("CHECKS " + checks.length);
