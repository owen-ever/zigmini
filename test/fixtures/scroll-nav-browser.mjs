import { strictEqual, ok } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { connectInboxSocket } from "./inbox-server.ts";
import { startScrollNavServer } from "./scroll-nav-server.ts";

const output = new URL("../../.omo/evidence/ui-184-185/web-185/", import.meta.url).pathname;

function inspect() {
	const m = document.querySelector("#messages");
	const n = document.querySelector(".scroll-nav").getBoundingClientRect();
	const box = m.getBoundingClientRect();
	const overlaps = [...m.querySelectorAll(".system,.msg-text")].filter(el => {
		const b = el.getBoundingClientRect();
		return b.left < n.right && b.right > n.left && b.top < n.bottom && b.bottom > n.top;
	});
	return {
		width: innerWidth, height: innerHeight, rows: m.children.length,
		messageRight: box.right, navLeft: n.left, overlapCount: overlaps.length,
		overflow: document.documentElement.scrollWidth > innerWidth,
		atBottom: m.scrollHeight - m.scrollTop - m.clientHeight <= 4,
		darkPreference: matchMedia("(prefers-color-scheme: dark)").matches,
		background: getComputedStyle(document.body).backgroundColor,
	};
}

async function scrollAction(page, action, direction) {
	await page.evaluate(direction => {
		const m = document.querySelector("#messages");
		const from = m.scrollTop;
		globalThis.scrollQaEnd = new Promise((resolve, reject) => {
			const end = () => {
				const reached = direction === "previous" ? m.scrollTop < from - 4
					: direction === "next" ? m.scrollTop > from + 4
					: m.scrollHeight - m.scrollTop - m.clientHeight <= 4;
				if (!reached) return;
				clearTimeout(timer);
				m.removeEventListener("scrollend", end);
				resolve(m.scrollTop);
			};
			const timer = setTimeout(() => {
				m.removeEventListener("scrollend", end);
				reject(new Error("scrollend_timeout"));
			}, 5000);
			m.addEventListener("scrollend", end);
		});
	}, direction);
	await action();
	return page.evaluate(() => globalThis.scrollQaEnd);
}

export async function captureMatrix(page, emulate, label) {
	mkdirSync(output, { recursive: true });
	const reports = [];
	for (const [width, height] of [[390, 844], [320, 844], [1440, 900]]) {
		for (const scheme of ["light", "dark"]) {
			await emulate(page, { width, height, deviceScaleFactor: 1, mobile: width < 640, hasTouch: width < 640 });
			await page._sendToTarget("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
			await page.evaluate(() => {
				const m = document.querySelector("#messages");
				m.scrollTop = m.scrollHeight;
				// Redact the isolated session's temporary path in screenshots, not product data or geometry.
				document.querySelector("#conv-thread").textContent = "thread ~/test-fixture/main.jsonl";
			});
			const result = await page.evaluate(inspect);
			ok(result.rows >= 50, "real history must be loaded before geometry assertions");
			ok(result.messageRight <= result.navLeft, "message viewport intersects navigation");
			strictEqual(result.overlapCount, 0);
			strictEqual(result.overflow, false);
			strictEqual(result.atBottom, true);
			strictEqual(result.darkPreference, scheme === "dark");
			const screenshot = `${label}-${width}-${scheme}.png`;
			writeFileSync(join(output, screenshot), await page.screenshot());
			reports.push({ ...result, screenshot });
		}
	}
	return reports;
}

export async function runScrollChecks(page, emulate, url) {
	await emulate(page, { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, hasTouch: true });
	await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
	await page.evaluate(() => { const m = document.querySelector("#messages"); m.scrollTop = m.scrollHeight; });
	// The boundary assertion must fail if the original source rule is restored.
	const original = await page.evaluate(() => {
		const style = document.createElement("style");
		style.id = "qa-original-layout";
		style.textContent = ".messages { margin-right: 0; }";
		document.head.append(style);
		const m = document.querySelector("#messages");
		m.scrollTop = m.scrollHeight;
		return m.getBoundingClientRect().right > document.querySelector(".scroll-nav").getBoundingClientRect().left;
	});
	try {
		strictEqual(original, true, "restoring the original CSS must violate the measured boundary");
	} finally {
		await page.evaluate(() => document.querySelector("#qa-original-layout").remove());
	}
	await page.evaluate(() => { const m = document.querySelector("#messages"); m.scrollTop = m.scrollHeight; });
	const bottom = await page.evaluate(() => document.querySelector("#messages").scrollTop);
	const previous = await scrollAction(page, () => page.locator("#nav-prev").click(), "previous");
	ok(previous < bottom, "previous button must move to an earlier user message");
	const next = await scrollAction(page, () => page.locator("#nav-next").click(), "next");
	ok(next > previous, "next button must move forward");
	await scrollAction(page, () => page.locator("#nav-prev").click(), "previous");
	await page.evaluate(() => {
		const next = document.querySelector("#nav-next");
		globalThis.scrollQaUnread = new Promise((resolve, reject) => {
			const observer = new MutationObserver(() => {
				if (next.classList.contains("unread")) {
					clearTimeout(timer); observer.disconnect(); resolve(true);
				}
			});
			const timer = setTimeout(() => { observer.disconnect(); reject(new Error("unread_timeout")); }, 15000);
			observer.observe(next, { attributes: true, attributeFilter: ["class"] });
		});
	});
	const socketUrl = new URL("/ws", url);
	socketUrl.protocol = "ws:";
	const remote = await connectInboxSocket(socketUrl.href);
	try {
		const ready = remote.wait(event => event.type === "state.snapshot");
		remote.socket.send(JSON.stringify({ type: "hello", data: { client: "scroll-qa", version: "1" } }));
		await ready;
		const final = remote.wait(event => event.type === "turn.completed");
		remote.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: "STATS_TINY 일반 메시지 끝 이동 확인" } }));
		await page.evaluate(() => globalThis.scrollQaUnread);
		await final;
	} finally {
		await remote.close();
	}
	await scrollAction(page, () => page.locator("#nav-next").dblclick(), "bottom");
	const end = await page.evaluate(inspect);
	strictEqual(end.atBottom, true);
	strictEqual(end.overlapCount, 0);
	strictEqual(await page.evaluate(() => document.querySelector("#nav-next").classList.contains("unread")), false);
	await page.locator("#nav-prev").focus();
	strictEqual(await page.evaluate(() => document.activeElement.id), "nav-prev");
	return { originalBoundaryRejected: original, previous, next, final: end, unreadCleared: true, keyboardFocus: true };
}

if (import.meta.main) {
	const fixture = process.argv[2] === "--server" ? await startScrollNavServer() : null;
	const url = new URL(fixture ? fixture.webUrl : process.argv[2]);
	if (url.hostname !== "127.0.0.1") throw new Error("requires_owned_loopback_gateway");
	const modulePath = process.env.ZGW_BROWSER_MODULE;
	if (!modulePath) throw new Error("requires_explicit_browser_module");
	const { loadOmowright } = await import(pathToFileURL(modulePath).href);
	const { omowright } = await loadOmowright();
	const profile = mkdtempSync(join(tmpdir(), "zgw-ui185-chrome-"));
	let browser;
	try {
		browser = await omowright.connectPipe({
			browserPath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
			browserArgs: ["--headless=new", "--no-first-run", "--no-default-browser-check",
				"--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--user-data-dir=${profile}`],
			storageRoot: profile,
		});
		const page = await browser.newTab(url.href);
		await page.evaluate(() => new Promise((resolve, reject) => {
			const m = document.querySelector("#messages");
			if (m.children.length >= 50) { resolve(true); return; }
			const observer = new MutationObserver(() => {
				if (m.children.length >= 50) { clearTimeout(timer); observer.disconnect(); resolve(true); }
			});
			const timer = setTimeout(() => { observer.disconnect(); reject(new Error("history_not_ready")); }, 15000);
			observer.observe(m, { childList: true });
		}));
		const notices = process.argv[3] === "--resume-interactions"
			? { reused: "first-browser-failure.md", screenshots: [390, 320, 1440].flatMap(width => ["light", "dark"].map(scheme => `notice-${width}-${scheme}.png`)) }
			: await captureMatrix(page, omowright.emulate, "notice");
		console.log(process.argv[3] === "--resume-interactions" ? "SCROLL_QA_NOTICE_MATRIX_REUSED" : "SCROLL_QA_NOTICE_MATRIX_PASS");
		const interaction = await runScrollChecks(page, omowright.emulate, url.href);
		console.log("SCROLL_QA_INTERACTIONS_PASS");
		const messages = await captureMatrix(page, omowright.emulate, "message");
		writeFileSync(join(output, "browser-report.json"), `${JSON.stringify({
			browser: "owned headless Chrome, fake media devices",
			data: "synthetic history and local synthetic model; no real provider",
			notices, interaction, messages,
		}, null, 2)}\n`);
		console.log("SCROLL_QA_PASS captures=12");
	} finally {
		if (browser) await browser.close();
		rmSync(profile, { recursive: true, force: true });
		if (fixture) await fixture.stop();
		console.log("SCROLL_QA_BROWSER_CLEANED");
	}
}
