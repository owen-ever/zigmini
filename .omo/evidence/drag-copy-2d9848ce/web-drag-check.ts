// Evidence tool of work 2d9848ce: words dragged over with a real mouse, on every screen of the web, at a wide and a phone width, on
// this computer's own address and on a plain http one, and on the page of the first installation.
// On the http address the page of today stops as it opens (bug 857: no crypto.randomUUID there), so this tool gives it that one function.
// It copies for real, so the Mac's clipboard is kept out, as in work 050525fe: this headless Chrome may not reach it (sandbox-exec),
// it must read its own copy back, and the run stops if the Mac's counter of changes moved. The clipboard's content is never read.
// Run: bun <this file> <folder for the pictures> <repository to look at> pages|installation   (each part ends within its 90 seconds)
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const out = resolve(process.argv[2]!);
mkdirSync(out, { recursive: true });
const root = resolve(process.argv[3]!), part = process.argv[4];
if (part !== "pages" && part !== "installation") throw new Error("part_missing");
const PORT = 5971, INSTALLER = 5980;
const changesOfMac = async () => Number(await new Response(Bun.spawn(["osascript", "-l", "JavaScript", "-e", 'ObjC.import("AppKit"); $.NSPasteboard.generalPasteboard.changeCount'], { stdout: "pipe" }).stdout).text());
const before = await changesOfMac();
if (!Number.isSafeInteger(before)) throw new Error("change_count_unreadable");
const NO_PASTEBOARD = '(version 1)(allow default)(deny mach-lookup (global-name "com.apple.pasteboard.1"))';
const profile = mkdtempSync(join(tmpdir(), "drag-copy-chrome-"));
const preview = Bun.spawn(["bun", "test/preview/pages-server.ts", String(PORT)], { cwd: root, stdout: "pipe", stderr: "inherit" });
const installer = Bun.spawn(["bun", "test/preview/installer-server.ts", String(INSTALLER)], { cwd: root, stdout: "pipe", stderr: "inherit" });
// Chrome's own sandbox cannot start inside this one, and the pages are the previews of this repository.
const chrome = Bun.spawn(["/usr/bin/sandbox-exec", "-p", NO_PASTEBOARD, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--no-sandbox", "--headless=new", "--mute-audio", "--no-first-run", "--no-default-browser-check",
	"--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--host-resolver-rules=MAP drag.test 127.0.0.1", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"],
{ stdout: "ignore", stderr: "pipe" });

async function firstMatch(stream: ReadableStream<Uint8Array>, pattern: RegExp): Promise<string> {
	let text = "";
	const decoder = new TextDecoder();
	for await (const part of stream) {
		text += decoder.decode(part);
		const match = pattern.exec(text);
		if (match) return match[1]!;
	}
	throw new Error(`ended_without:${pattern}`);
}

const results: { name: string; ok: boolean; got: unknown; want?: unknown }[] = [];
const check = (name: string, got: unknown, want: unknown) => {
	const ok = Bun.deepEquals(got, want);
	results.push(ok ? { name, ok, got } : { name, ok, got, want });
	console.log(`${ok ? "OK  " : "FAIL"} ${name} ${JSON.stringify(got)}${ok ? "" : ` want ${JSON.stringify(want)}`}`);
};
const KEPT = "words that were copied before";

async function run() {
	await firstMatch(preview.stdout, /pages preview: (\S+)/);
	await firstMatch(installer.stdout, /(start): http/);
	const socket = new WebSocket(await firstMatch(chrome.stderr, /DevTools listening on (\S+)/));
	await new Promise((ok) => { socket.onopen = ok; });
	let id = 0;
	const waiting = new Map<number, { ok: (value: any) => void; fail: (error: Error) => void }>();
	socket.onmessage = ({ data }) => {
		const message = JSON.parse(String(data));
		const one = waiting.get(message.id);
		if (!one) return;
		waiting.delete(message.id);
		if (message.error) one.fail(new Error(message.error.message)); else one.ok(message.result);
	};
	const send = (method: string, params: object = {}, sessionId?: string) => new Promise<any>((ok, fail) => { waiting.set(++id, { ok, fail }); socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });

	async function page(url: string, width: number, height: number, ready: string) {
		const { targetId } = await send("Target.createTarget", { url: "about:blank" });
		const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
		const tell = (method: string, params: object = {}) => send(method, params, sessionId);
		const ask = async (expression: string, userGesture = false) => {
			const { result, exceptionDetails } = await tell("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture });
			if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
			return result.value;
		};
		/** Waits for a state of the page, never for a time. */
		const until = async (what: string, expression: string) => {
			const seen = await ask(`new Promise((ok) => { const end = performance.now() + 8000; const look = () => { let value = null; try { value = ${expression}; } catch {} if (value || performance.now() > end) ok(value || null); else setTimeout(look, 30); }; look(); })`);
			if (seen === null) throw new Error(`never seen: ${what}; ${JSON.stringify(await ask(`({ at: location.href, state: document.readyState, errors: window.__errors, memo: typeof document.querySelector("#toggle-memo")?.onclick, page: document.querySelector(".app")?.dataset.page, rows: [...document.querySelectorAll("#messages > *")].slice(0, 4).map((e) => e.className), text: document.body.innerText.slice(0, 200) })`))}`);
			return seen;
		};
		await tell("Page.enable");
		await tell("Page.addScriptToEvaluateOnNewDocument", { source: 'crypto.randomUUID ??= () => "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(c) / 4)))).toString(16)); try { localStorage.setItem("zgw.tour.done", "1"); localStorage.setItem("zgw.clap.enabled", "0"); } catch {} window.__errors = []; for (const type of ["error", "unhandledrejection"]) addEventListener(type, (ev) => window.__errors.push(String(ev.reason?.stack ?? ev.message)));' });
		await tell("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
		await tell("Page.navigate", { url });
		await until(`the page ${url}`, ready);
		await tell("Page.bringToFront");
		const mouse = (type: string, x: number, y: number, more: object = {}) => tell("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...more });
		const drag = async ([x0, y0, x1, y1]: readonly number[]) => {
			await tell("Input.dispatchMouseEvent", { type: "mouseMoved", x: x0, y: y0, button: "none", buttons: 0 });
			await mouse("mousePressed", x0!, y0!);
			for (const part of [0.3, 0.7, 1]) await mouse("mouseMoved", x0! + (x1! - x0!) * part, y0! + (y1! - y0!) * part);
			await mouse("mouseReleased", x1!, y1!);
		};
		const middle = (selector: string) => until(`${selector} at rest`, `(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.checkVisibility({ visibilityProperty: true })); const b = e.getBoundingClientRect(), now = JSON.stringify([b.left, b.top, b.width]), still = window.__at === now && b.width > 0; window.__at = now; return still ? [b.left + b.width / 2, b.top + b.height / 2] : null; })()`);
		const press = async (selector: string, clickCount = 1) => {
			const [x, y] = await middle(selector);
			for (let count = 1; count <= clickCount; count++) for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, x, y, { clickCount: count });
		};
		const key = async (name: string, code: string, modifiers: number, commands: string[] = []) => { for (const type of ["keyDown", "keyUp"]) await tell("Input.dispatchKeyEvent", { type, key: name, code, modifiers, ...(type === "keyDown" ? { commands } : {}) }); };
		/** Puts words on this browser's clipboard, and reads what is there, through a field of its own that leaves again. */
		const put = (words: string) => ask(`(() => { const t = document.createElement("textarea"); t.value = ${JSON.stringify(words)}; document.body.append(t); t.select(); const ok = document.execCommand("copy"); t.remove(); return ok; })()`, true);
		const paste = async (): Promise<string> => {
			await ask(`(() => { const t = document.createElement("textarea"); t.id = "qa-paste"; (document.querySelector("dialog[open]") ?? document.body).append(t); t.focus(); })()`);
			await key("v", "KeyV", 4, ["paste"]);
			return await ask(`(() => { const t = document.querySelector("#qa-paste"); const value = t.value; t.remove(); return value; })()`);
		};
		/** From the first to the last letter of the first words that [selector] shows on one line. */
		const wordsAt = (selector: string) => until(`words at rest in ${selector}`, `(() => { const look = () => {
			for (const el of document.querySelectorAll(${JSON.stringify(selector)})) {
				if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
				const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
				for (let node; (node = walk.nextNode());) {
					const start = node.data.search(/\\S[^\\n]{3}/), range = document.createRange();
					if (start < 0 || node.parentElement.closest("button, summary, a")) continue;
					range.setStart(node, start); range.setEnd(node, start + 1);
					const first = range.getBoundingClientRect();
					let last = first;
					for (let at = start + 1; at < Math.min(node.data.length, start + 14); at++) { range.setStart(node, at); range.setEnd(node, at + 1); const b = range.getBoundingClientRect(); if (Math.abs(b.top - first.top) > 2) break; if (b.width > 0) last = b; }
					const y = first.top + first.height / 2, x = (first.left + last.right) / 2;
					if (first.width === 0 || last === first || y < 0 || y > innerHeight || x < 0 || x > innerWidth) continue;
					const hit = document.elementFromPoint(first.left + 2, y);
					if (!hit || !(el.contains(hit) || hit.contains(node.parentElement))) continue;
					return [first.left + 0.5, y, last.right - 0.5, y];
				}
			}
			return null; };
			// A window that glides in stands still for ten looks before its words are pressed.
			const now = JSON.stringify(look()), before = window.__words; window.__words = { now, same: before?.now === now ? before.same + 1 : 0 };
			return window.__words.same >= 10 ? JSON.parse(now) : null; })()`);
		/**
		 * The notice: its words, whether it lies on top of everything, and whether it is in the window. Under a modal dialog the browser
		 * finds no part of the page at a point, also not one that lies over the dialog; there the top layer says it, and the picture.
		 */
		const notice = () => ask(`(() => { const t = [...document.querySelectorAll(".copy-toast")].find((one) => one.checkVisibility()); if (!t) return null;
			const b = t.getBoundingClientRect(); t.style.pointerEvents = "auto"; const top = document.querySelector("dialog:modal") ? t.matches(":popover-open") : document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2) === t; t.style.pointerEvents = "";
			return { words: t.textContent, top, inside: b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight }; })()`);
		const picture = async (name: string) => writeFileSync(join(out, `${name}.png`), Buffer.from((await tell("Page.captureScreenshot")).data, "base64"));
		return { tell, ask, until, mouse, drag, press, middle, key, put, paste, wordsAt, notice, picture, close: () => send("Target.closeTarget", { targetId }) };
	}
	type Tab = Awaited<ReturnType<typeof page>>;
	const COPIED = (words: string) => ({ words, top: true, inside: true });

	/** The notice of the copy before stays for 1.5 seconds, and must not be taken for the next one. */
	const quiet = (tab: Tab) => tab.until("no notice", `![...document.querySelectorAll(".copy-toast")].some((one) => one.checkVisibility())`);
	/** Drags over the words of [selector] and compares the clipboard with what the browser says is selected. */
	async function words(tab: Tab, name: string, selector: string, said: string, shot = false) {
		await quiet(tab);
		await tab.put(KEPT);
		await tab.drag(await tab.wordsAt(selector));
		const selected: string = await tab.ask("String(getSelection())");
		const seen = await tab.until("a notice", `[...document.querySelectorAll(".copy-toast")].some((one) => one.checkVisibility())`).then(() => tab.notice(), () => null);
		if (shot) await tab.picture(name.replaceAll(/[^\w]+/g, "-"));
		check(`${name}: some words are selected`, selected.trim().length >= 3, true);
		check(`${name}: the clipboard has them`, await tab.paste(), selected);
		check(`${name}: the notice`, seen, COPIED(said));
	}
	/** Types into a field, drags in it and compares the clipboard with the part of its text that is selected. */
	async function inField(tab: Tab, name: string, selector: string, text: string, said: string, hidden = false) {
		await quiet(tab);
		await tab.press(selector);
		await tab.tell("Input.insertText", { text });
		await tab.put(KEPT);
		const [x0, y0, x1] = await tab.until("the field", `(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.checkVisibility()), b = e.getBoundingClientRect(), s = getComputedStyle(e);
			const x = b.left + parseFloat(s.paddingLeft) + 1, y = b.top + parseFloat(s.paddingTop) + parseFloat(s.lineHeight || "20") / 2; return [x, e.tagName === "TEXTAREA" && Number.isFinite(y) ? y : b.top + b.height / 2, x + 60]; })()`);
		await tab.drag([x0, y0, x1, y0]);
		const selected: string = await tab.ask(`(() => { const e = document.activeElement; return e.value.slice(e.selectionStart, e.selectionEnd); })()`);
		check(`${name}: some words are selected`, selected.length >= 3 && text.startsWith(selected) ? true : await tab.ask(`(() => { const e = document.activeElement; return { active: e.id || e.tagName, value: e.value, from: e.selectionStart, to: e.selectionEnd, at: ${JSON.stringify([x0, y0, x1])} }; })()`), true);
		if (selected === "") await tab.picture(`failed-${name.replaceAll(/[^\w]+/g, "-")}`);
		const seen = hidden ? await tab.notice() : await tab.until("a notice", `[...document.querySelectorAll(".copy-toast")].some((one) => one.checkVisibility())`).then(() => tab.notice(), () => null);
		check(`${name}: the clipboard`, await tab.paste(), hidden ? KEPT : selected);
		check(`${name}: the notice`, seen, hidden ? null : COPIED(said));
	}
	const READY = `typeof document.querySelector("#toggle-memo")?.onclick === "function" && document.querySelector("#messages .msg-text") !== null`;

	const probe = await page(`http://drag.test:${PORT}/?lang=ko&theme=light`, 1280, 860, READY);
	check("probe: the page copies", await probe.put("probe of work 2d9848ce"), true);
	check("probe: it reads its own copy back", await probe.paste(), "probe of work 2d9848ce");
	if (await changesOfMac() !== before) throw new Error("the_clipboard_of_the_mac_changed");
	await probe.close();

	for (const [at, host, lang, width, height, secure] of [
		["http wide", "drag.test", "ko", 1280, 860, false], ["http phone", "drag.test", "ko", 390, 844, false],
		["own address wide", "127.0.0.1", "en", 1280, 860, true],
	] as const) {
		if (part !== "pages") break;
		const said = lang === "ko" ? "복사했습니다" : "Copied", phone = width < 640;
		const tab = await page(`http://${host}:${PORT}/?lang=${lang}&theme=${phone ? "dark" : "light"}`, width, height, READY);
		check(`${at}: the Clipboard API is there`, await tab.ask("navigator.clipboard !== undefined"), secure);
		/** One screen. What stops it is told, and the next one is still looked at. */
		const scene = async (name: string, look: () => Promise<void>) => { try { await look(); } catch (error) { check(`${at}: ${name}: it was looked at to its end`, error instanceof Error ? error.message : String(error), ""); } };
		await scene("chat", () => words(tab, `${at}: chat`, "#messages .msg-text", said));
		await scene("memo", async () => {
			await tab.press("#toggle-memo");
			const memo = "alpha beta gamma delta\nepsilon zeta";
			await inField(tab, `${at}: memo`, "#memo-text", memo, said);
			await tab.picture(`${at.replaceAll(" ", "-")}-memo`);
			await quiet(tab);
			await tab.put(KEPT);
			await tab.press("#memo-text");
			await tab.key("a", "KeyA", 4, ["selectAll"]);
			check(`${at}: memo: Cmd+A selects all`, await tab.ask(`(() => { const e = document.querySelector("#memo-text"); return e.value.slice(e.selectionStart, e.selectionEnd); })()`), memo);
			await tab.press("#memo-image-count");
			await tab.ask(`document.querySelector("#memo-text").focus(); document.querySelector("#memo-text").setSelectionRange(0, 0)`);
			await tab.key("ArrowRight", "ArrowRight", 8, ["moveRightAndModifySelection"]);
			check(`${at}: memo: Shift and an arrow select a letter`, await tab.ask(`document.querySelector("#memo-text").selectionEnd`), 1);
			const [x, y] = await tab.ask(`(() => { const b = document.querySelector("#memo-text").getBoundingClientRect(); return [b.left + 30, b.top + 20]; })()`);
			for (const clickCount of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await tab.mouse(type, x, y, { clickCount });
			check(`${at}: memo: a double click selects a word`, await tab.ask(`(() => { const e = document.querySelector("#memo-text"); return e.value.slice(e.selectionStart, e.selectionEnd); })()`), "alpha");
			const wide = () => tab.ask(`Math.round(document.querySelector("#memo").getBoundingClientRect().width)`), from = await wide(), [rx, ry] = await tab.middle("#memo-resize");
			await tab.drag([rx, ry, rx - 60, ry + 40]);
			check(`${at}: the memo is still dragged to another size`, (await wide()) < from, true);
			check(`${at}: none of the four copied`, [await tab.paste(), await tab.notice()], [KEPT, null]);
		});
		await tab.ask(`if (!document.querySelector("#memo").hidden) document.querySelector("#toggle-memo").click()`);
		await scene("settings", async () => {
			await tab.press("#toggle-settings");
			if (phone) await tab.press('[data-show-pane="display"]');
			await words(tab, `${at}: settings`, "#settings .switch-summary", said, true);
			const theme = () => tab.ask(`document.querySelector("#theme-choice [aria-checked=true]").dataset.choice`), was = await theme();
			await tab.put(KEPT);
			await tab.press(`#theme-choice [data-choice="${was === "dark" ? "light" : "dark"}"]`);
			check(`${at}: a button of the settings is still pressed, and copies nothing`, [(await theme()) !== was, await tab.paste()], [true, KEPT]);
		});
		await scene("manual", async () => {
			// The preview has no manual to give, so this page answers its own request for one.
			await tab.ask(`(() => { const real = window.fetch; window.fetch = (url, ...rest) => /manual/.test(String(url)) ? Promise.resolve(new Response("# The manual\\n\\nA line of the manual to drag over.")) : real(url, ...rest); document.querySelector("#manual-settings-open").click(); })()`);
			await tab.until("the manual", `document.querySelector("#manual-body p") !== null`);
			await words(tab, `${at}: manual, a window over the page`, "#manual-body p", said, true);
		});
		await tab.ask(`document.querySelector("#manual-close").click()`);
		await scene("a hidden key", async () => {
			await tab.ask(`document.querySelector('[data-show-pane="accounts"]').click()`);
			await tab.until("the accounts", `document.querySelector('#accounts [data-action="key"]') !== null`);
			await tab.ask(`(() => { const d = document.querySelector("#accounts .accounts-other"); if (d) d.open = true; const b = document.querySelector('#accounts [data-action="key"]'); b.scrollIntoView({ block: "center" }); b.click(); })()`);
			await quiet(tab);
			await inField(tab, `${at}: a hidden key`, "#accounts input[type=password]", "an-invented-key-value", said, true);
		});
		await scene("inbox", async () => {
			await tab.ask(`document.querySelector("#toggle-inbox").click()`);
			await words(tab, `${at}: inbox`, "#inbox .approval-qtext, #inbox .msg-text, #inbox .approval-detail", said, true);
			await inField(tab, `${at}: the answer in the inbox`, "#inbox textarea", "an answer that is typed", said);
		});
		await scene("work status", async () => {
			await tab.ask(`document.querySelector("#toggle-status").click()`);
			await words(tab, `${at}: work status`, "#work-page", said, true);
		});
		await scene("a work", async () => {
			await tab.ask(`(() => { const card = document.querySelector('#work-page g.ws-node[data-key="work:w1"]'); card.dispatchEvent(new MouseEvent("click", { bubbles: true })); })()`);
			await words(tab, `${at}: the conversation of a work or its details`, "#work-detail, .wc-scroll, .wc-title", said, true);
		});
		await scene("events", async () => {
			await tab.ask(`document.querySelector("#toggle-dev").click()`);
			await tab.ask(`(() => { const row = document.querySelector("#dev-log details"); row.open = true; row.dispatchEvent(new Event("toggle")); })()`);
			await words(tab, `${at}: events`, "#dev-log pre", said);
			await tab.ask(`document.querySelector("#toggle-dev").click()`);
		});
		await scene("a dialog", async () => {
			await tab.ask(`document.querySelector("#force-title").textContent = "The words of a dialog"; document.querySelector("#force-dialog").showModal()`);
			await words(tab, `${at}: a dialog`, "#force-title", said, true);
		});
		await tab.close();
	}

	if (part === "pages") {
		const chat = await page(`http://drag.test:${PORT}/?lang=ko&theme=light&days=1`, 1280, 500, READY);
		const top = () => chat.ask(`Math.round(document.querySelector("#messages").scrollTop)`), [mx, my] = await chat.middle("#messages"), start = await top();
		await chat.tell("Input.dispatchMouseEvent", { type: "mouseWheel", x: mx, y: my, deltaX: 0, deltaY: -300 });
		check("the wheel still scrolls the chat", (await chat.until("a scroll", `Math.round(document.querySelector("#messages").scrollTop) !== ${start}`)), true);
		await chat.close();
	}

	for (const [at, width, height] of [["wide", 1280, 860], ["phone", 390, 844]] as const) {
		if (part !== "installation") break;
		const tab = await page(`http://127.0.0.1:${INSTALLER + 1}/`, width, height, `document.querySelector("#notice")?.textContent && document.querySelector(".setup-brand svg, .setup-brand canvas")`);
		await words(tab, `first installation ${at}`, "#notice", "복사했습니다", true);
		await inField(tab, `first installation ${at}: the answer`, "#consent-answer", "동의합니다 네", "복사했습니다");
		await tab.close();
	}
	check("the Mac's clipboard did not change", await changesOfMac(), before);
	socket.close();
}

const limit = Promise.withResolvers<never>();
const deadline = setTimeout(() => limit.reject(new Error("time_limit")), 90_000);
try {
	await Promise.race([run(), limit.promise]);
} catch (error) {
	check("the run came to its end", error instanceof Error ? error.message : String(error), "");
} finally {
	clearTimeout(deadline);
	for (const child of [chrome, preview, installer]) { child.kill(); await child.exited; }
	rmSync(profile, { recursive: true, force: true });
	const failed = results.filter((one) => !one.ok).length;
	writeFileSync(join(out, `${part}.json`), `${JSON.stringify({ passed: results.length - failed, failed, results }, null, "\t")}\n`);
	console.log(`DRAG_DONE passed=${results.length - failed} failed=${failed}`);
	process.exit(failed === 0 ? 0 : 1);
}
