// Work 2818469f, for "aside repl": the web page with the system font it had before and with Pretendard. The caller puts URL_WEB, LANGUAGE and SIZE in front.
// Prints one RESULT line per panel: texts that are cut or buttons that grew only with Pretendard.
const tab = (await openTab(URL_WEB)) ?? page;
try {
	const shown = () => tab.evaluate(() => new Promise((done) => {
		const look = () => document.body?.innerText.includes("The last line") && (done(true), true);
		if (!look()) new MutationObserver((_, observer) => { if (look()) observer.disconnect(); }).observe(document, { childList: true, subtree: true, characterData: true });
	}));
	const survey = () => tab.evaluate(async () => {
		const read = () => {
			const cut = [], tall = {};
			for (const node of document.querySelectorAll("body *")) {
				const text = [...node.childNodes].filter((child) => child.nodeType === 3).map((child) => child.data.trim()).join("");
				if (!text || !node.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
				const name = `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ""}.${[...node.classList].join(".")} "${text.slice(0, 40)}"`;
				const style = getComputedStyle(node);
				if (style.overflowX !== "visible" && node.scrollWidth > node.clientWidth + 1) cut.push(name);
				const box = node.getBoundingClientRect();
				if (box.right > innerWidth + 1 && box.left < innerWidth) cut.push(`${name} leaves the page`);
				if (node.tagName === "BUTTON" || node.tagName === "LABEL") tall[name] = Math.round(box.height);
			}
			return { cut, tall };
		};
		const root = document.documentElement;
		root.style.setProperty("--font-ui", '"Noto Sans KR", system-ui, sans-serif');
		await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
		const before = read();
		root.style.removeProperty("--font-ui");
		await document.fonts.ready;
		await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
		const after = read();
		return {
			cutBefore: before.cut.length, cutAfter: after.cut.length, newlyCut: after.cut.filter((name) => !before.cut.includes(name)),
			grown: Object.entries(after.tall).filter(([name, height]) => height > (before.tall[name] ?? height) + 3).map(([name, height]) => `${name}: ${before.tall[name]} to ${height}`),
			font: getComputedStyle(document.body).fontFamily.slice(0, 24),
		};
	});
	const shoot = async (name) => console.log("SHOT", name, "x", "{}", `B64${Buffer.from(await tab.screenshot({ type: "jpeg", quality: 78 })).toString("base64")}END`);
	const [width, height] = SIZE;
	await tab.setViewportSize({ width, height });
	await shown();
	// The guided tour and the first-run settings open by themselves on a new installation.
	for (let i = 0; i < 3; i++) await tab.keyboard.press("Escape");
	for (const [panel, opener] of [["chat", null], ["settings", "toggle-settings"], ["inbox", "toggle-inbox"]]) {
		if (opener && !(await tab.evaluate((id) => { const button = document.getElementById(id); button?.click(); return button !== null; }, opener))) { console.log("NO_BUTTON", opener); continue; }
		console.log("RESULT", LANGUAGE, width, panel, JSON.stringify(await survey()));
		await shoot(`${LANGUAGE}-${width}-${panel}`);
		if (opener) await tab.keyboard.press("Escape");
	}
	await tab.evaluate(() => localStorage.clear());
} finally {
	await closeTab(tab);
	console.log("CLOSED");
}
