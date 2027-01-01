// Screens of the thinking level beside the model (bun capture.mjs after). Its own gateway, fake model, headless Chrome and temporary profile.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { startInboxServer } from "../../../../test/fixtures/inbox-server.ts";
import { Store } from "../../../../src/store.ts";
const { loadOmowright } = await import(join(homedir(), ".zigmini/omo/0.0.7-beta/node_modules/omo-ai/plugin/skills/browser/scripts/omowright.mjs"));
const { omowright } = await loadOmowright();
const stage = process.argv[2] ?? "after";
const profile = mkdtempSync(join(tmpdir(), "thinking-qa-"));
const problems = [];
let browser, server;
try {
	server = await startInboxServer({
		secondModelThinkingLevelMap: { high: null },
		env: { BUN_INSTALL: join(profile, "bun"), ZIGMINI_LAUNCHD_PREFIX: "test.main.thinking" },
		prepare(_, dir) {
			const store = new Store(dir);
			try { store.setSetting("omo.model", JSON.stringify({ provider: "fake", modelId: "fake-1" })); }
			finally { store.close(); }
		},
	});
	browser = await omowright.connectPipe({
		browserPath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
		browserArgs: ["--headless", "--mute-audio", "--no-first-run", "--disable-background-networking"], storageRoot: profile,
	});
	const page = await browser.newTab(server.webUrl + "/api/model");
	await page.evaluate(() => localStorage.setItem("zgw.tour.done", "1"));
	await page.goto(server.webUrl);
	const ready = () => page.waitForFunction(() => !document.querySelector("#model-select").disabled && !document.querySelector("#thinking-select").disabled
		&& document.querySelector("#conn").dataset.state === "connected", undefined, { timeout: 15000 });
	const pick = async (id, value) => {
		await page.evaluate(([id, value]) => {
			const select = document.querySelector(id);
			select.value = value;
			if (select.value !== value) throw Error(`not offered: ${value}`);
			select.dispatchEvent(new Event("change"));
		}, [id, value]);
		await ready();
	};
	/** One screen in both schemes, with the boxes of the head. Two that meet, or one outside the page, are a problem. */
	const shoot = async (name, width, save = true) => {
		await page.setViewportSize({ width, height: width >= 1000 ? 900 : 844 });
		for (const colorScheme of ["light", "dark"]) {
			await page.emulateMedia({ colorScheme });
			const head = await page.evaluate(async () => {
				await document.fonts.ready;
				const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
				await frame();
				await Promise.allSettled(document.getAnimations().filter(a => Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a => a.finished));
				await frame();
				const boxes = [...document.querySelectorAll("#model-select,#thinking-select,#model-pending,#rotate-session,#conn,#head-more,#messages")]
					.map(el => [el.id, el.getBoundingClientRect()]).filter(([, r]) => r.width > 0)
					.map(([id, r]) => [id, Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]);
				const bad = [];
				for (const [i, a] of boxes.entries()) {
					if (a[1] < 0 || a[3] > innerWidth) bad.push(`${a[0]} outside`);
					for (const b of boxes.slice(i + 1)) if (a[1] < b[3] && b[1] < a[3] && a[2] < b[4] && b[2] < a[4]) bad.push(`${a[0]} meets ${b[0]}`);
				}
				const size = id => boxes.find(([name]) => name === id);
				const model = size("model-select"), notice = size("model-pending");
				if (model[3] - model[1] < 54) bad.push(`model name ${model[3] - model[1]}px`);
				if (notice && notice[4] - notice[2] > 40) bad.push("notice squeezed");
				if (document.documentElement.scrollWidth > innerWidth) bad.push("sideways scroll");
				return { boxes, bad };
			});
			console.log(name, width, colorScheme, JSON.stringify(head));
			problems.push(...head.bad.map(text => `${name} ${width} ${colorScheme}: ${text}`));
			if (save) writeFileSync(join(import.meta.dir, `${name}-${width}-${colorScheme}-${stage}.png`), await page.screenshot({ type: "png" }));
		}
	};
	await ready();
	await pick("#thinking-select", "high");
	console.log("LIVE", JSON.stringify(await page.evaluate(async () => {
		const select = document.querySelector("#thinking-select"), info = await (await fetch("/api/model")).json();
		if (select.value !== "high" || info.thinkingLevel !== "high") throw Error("selection mismatch");
		return { value: select.value, offered: info.thinkingLevels, labels: [...select.options].map(o => o.textContent), spoken: select.getAttribute("aria-label") };
	})));
	for (const width of [1440, 390, 360]) await shoot("main", width);
	// The engine has no "high" for the second model: it chooses another level and the page says so.
	await pick("#model-select", "fake/fake-2");
	console.log("CHANGED", await page.evaluate(() => document.querySelector("#model-pending").textContent));
	for (const width of [1440, 390, 360]) await shoot("changed", width);
	for (const width of [1024, 901, 900, 768, 641, 320]) await shoot("changed", width, false);
	await pick("#model-select", "fake/fake-1");
	// The names of real models and levels are longer than those of the fixture: only the drawn words are replaced here.
	for (const level of ["Very high", "매우 높음"]) {
		await page.evaluate(level => {
			document.querySelector("#model-select option:checked").textContent = "Claude Opus 5.6";
			document.querySelector("#thinking-select option:checked").textContent = level;
		}, level);
		for (const width of [1100, 1024, 901, 900, 768, 701, 700, 641, 640, 480, 320]) await shoot("long", width, false);
		for (const width of [360, 390]) await shoot(level === "Very high" ? "long" : "long-ko", width, level === "Very high");
	}
	if (problems.length) throw Error(problems.join("\n"));
	console.log("LAYOUT_OK");
} finally {
	try { await browser?.close(); }
	finally { try { await server?.stop(); } finally { rmSync(profile, { recursive: true, force: true }); } }
}
