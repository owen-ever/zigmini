
const tabW = await openTab("http://127.0.0.1:18902/?lang=ko&decisions=0&theme=light");
const sizeW = () => tabW.evaluate(() => [innerWidth, innerHeight]);
const normalW = await sizeW();
await tabW.evaluate(() => { localStorage.setItem("zgw.tour.done", "1"); localStorage.setItem("zgw.clap.enabled", "0"); });
await tabW.setViewportSize({ width: 390, height: 844 });
await tabW.reload();
await tabW.waitForSelector("#toggle-settings");
const resultW = await tabW.evaluate(async () => {
	const frame = () => new Promise((ok) => setTimeout(ok, 60));
	const seen = (id) => { const el = document.querySelector(id); return !!el && el.getClientRects().length > 0; };
	const at = () => ({ page: document.querySelector(".app").dataset.page, list: seen("#settings-nav"), pane: seen("#settings-body") ? document.getElementById("settings").dataset.pane : null });
	const rows = [];
	const chat = () => document.querySelector("#conv-list button");
	for (const pane of [...document.querySelectorAll("#settings-nav [data-show-pane]")].map((b) => b.dataset.showPane)) for (const [name, tab] of [["chat", chat], ["inbox", () => document.getElementById("toggle-inbox")], ["work", () => document.getElementById("toggle-status")]]) {
		document.getElementById("toggle-settings").click(); await frame();
		document.querySelector('#settings-nav [data-show-pane="' + pane + '"]').click(); await frame();
		const opened = at();
		tab().click(); await frame();
		const away = at();
		document.getElementById("toggle-settings").click(); await frame();
		const back = at();
		rows.push({ pane, name, ok: opened.pane === pane && !opened.list && away.page === name && back.page === "settings" && back.list && back.pane === null, opened, away, back });
	}
	// More pressed again while a pane is open, and a pane that a button elsewhere opens.
	document.querySelector('#settings-nav [data-show-pane="accounts"]').click(); await frame();
	document.getElementById("toggle-settings").click(); await frame();
	const again = at();
	chat().click(); await frame();
	return { width: innerWidth, phone: matchMedia("(max-width: 640px)").matches, tried: rows.length, wrong: rows.filter((r) => !r.ok), sample: rows[0], again };
});
console.log("WEB " + JSON.stringify(resultW));
