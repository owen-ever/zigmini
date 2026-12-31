// Evidence tool of work 050525fe (improvement 955): the copy button of the memo in a real browser, on a plain http address and on
// this computer's own address. It copies for real, so the Mac's clipboard is kept out in three ways: headless Chrome has a clipboard
// of its own (chrome_browser_main_extra_parts_headless.cc), this Chrome may not reach the Mac's (sandbox-exec), and the run stops
// after its first copy if the Mac's counter of changes moved. The counter is a number; the clipboard's content is never read.
// Run: bun .omo/evidence/memo-copy-050525fe/web-copy-check.ts <folder for the pictures>   (starts and ends the preview and Chrome)
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const out = process.argv[2]!;
mkdirSync(out, { recursive: true });
const root = join(import.meta.dir, "../../..");
const PORT = 5956;
const changesOfMac = async () => Number(await new Response(Bun.spawn(["osascript", "-l", "JavaScript", "-e", 'ObjC.import("AppKit"); $.NSPasteboard.generalPasteboard.changeCount'], { stdout: "pipe" }).stdout).text());
const before = await changesOfMac();
if (!Number.isSafeInteger(before)) throw new Error("change_count_unreadable");
const NO_PASTEBOARD = '(version 1)(allow default)(deny mach-lookup (global-name "com.apple.pasteboard.1"))';
const profile = mkdtempSync(join(tmpdir(), "memo-copy-chrome-"));
const preview = Bun.spawn(["bun", "test/preview/pages-server.ts", String(PORT)], { cwd: root, stdout: "pipe", stderr: "inherit" });
// Chrome's own sandbox cannot start inside this one, and the page is the preview of this repository.
const chrome = Bun.spawn(["/usr/bin/sandbox-exec", "-p", NO_PASTEBOARD, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--no-sandbox", "--headless=new", "--mute-audio", "--no-first-run", "--no-default-browser-check",
	"--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--host-resolver-rules=MAP memo.test 127.0.0.1", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"],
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

const results: Record<string, unknown> = {};
let failed = 0;
const check = (name: string, got: unknown, want: unknown) => {
	const ok = Bun.deepEquals(got, want);
	if (!ok) failed++;
	results[name] = ok ? { ok, got } : { ok, got, want };
	console.log(`${ok ? "OK  " : "FAIL"} ${name} ${JSON.stringify(got)}`);
};

async function run() {
	await firstMatch(preview.stdout, /pages preview: (\S+)/);
	const socket = new WebSocket(await firstMatch(chrome.stderr, /DevTools listening on (\S+)/));
	await new Promise((resolve) => { socket.onopen = resolve; });
	let id = 0;
	const waiting = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
	const heard: { method: string; sessionId?: string; done: (params?: any) => void }[] = [];
	socket.onmessage = ({ data }) => {
		const message = JSON.parse(String(data));
		if (message.id !== undefined) {
			const { resolve, reject } = waiting.get(message.id)!;
			waiting.delete(message.id);
			if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
		} else for (const one of heard.splice(0)) if (one.method === message.method && one.sessionId === message.sessionId) one.done(message.params); else heard.push(one);
	};
	const send = (method: string, params: object = {}, sessionId?: string) => new Promise<any>((resolve, reject) => {
		waiting.set(++id, { resolve, reject });
		socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
	});

	/** [shipped]: the page as it is, which bug 857 stops on a plain http address. Else it gets the one function that is missing there. */
	async function page(url: string, phone: boolean, shipped = false) {
		const { targetId } = await send("Target.createTarget", { url: "about:blank" });
		const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
		const tell = (method: string, params: object = {}) => send(method, params, sessionId);
		const ask = async (expression: string, userGesture = false) => {
			const { result, exceptionDetails } = await tell("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture });
			if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
			return result.value;
		};
		await tell("Page.enable");
		await tell("Emulation.setFocusEmulationEnabled", { enabled: true });
		await tell("Emulation.setDeviceMetricsOverride", { width: phone ? 390 : 1280, height: phone ? 844 : 860, deviceScaleFactor: 1, mobile: phone });
		if (phone) await tell("Emulation.setTouchEmulationEnabled", { enabled: true });
		await tell("Runtime.enable");
		if (!shipped) await tell("Page.addScriptToEvaluateOnNewDocument", { source: `if (!crypto.randomUUID) Object.defineProperty(crypto, "randomUUID", { value: () => "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)) });` });
		const threw = new Promise<string>((done) => heard.push({ method: "Runtime.exceptionThrown", sessionId, done: (params) => done(String(params.exceptionDetails.exception?.description).split("\n")[0]!) }));
		const loaded = new Promise<void>((done) => heard.push({ method: "Page.loadEventFired", sessionId, done }));
		await tell("Page.navigate", { url });
		await loaded;
		await tell("Page.bringToFront");
		// web/boot.js loads the page's code after the load event. A page that nobody sees draws no frames, so nothing here waits for one.
		if (!shipped) await ask(`new Promise((resolve) => { const look = () => document.querySelector("#toggle-memo").onclick ? resolve() : setTimeout(look, 20); look(); })`);
		console.log(`ready ${url} ${phone ? "phone" : "wide"}`);
		const press = async (selector: string) => {
			const [x, y] = await ask(`(() => { const b = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
			if (phone) {
				await tell("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
				await tell("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
			} else for (const type of ["mousePressed", "mouseReleased"]) await tell("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
		};
		/** The words of the button once they are [words], or what they are after two seconds. */
		const says = (words: string) => ask(`new Promise((resolve) => { const button = document.querySelector("#memo-copy"); const done = () => { watch.disconnect(); clearTimeout(end); resolve(button.textContent); }; const watch = new MutationObserver(() => { if (button.textContent === ${JSON.stringify(words)}) done(); }); watch.observe(button, { childList: true, characterData: true, subtree: true }); const end = setTimeout(done, 2000); if (button.textContent === ${JSON.stringify(words)}) done(); })`);
		const memo = () => ask(`(() => { const text = document.querySelector("#memo-text"); return { open: !document.querySelector("#memo").hidden, focus: document.activeElement.id, cursor: [text.selectionStart, text.selectionEnd], scroll: text.scrollTop }; })()`);
		const picture = async (name: string) => writeFileSync(join(out, `${name}.png`), Buffer.from((await tell("Page.captureScreenshot")).data, "base64"));
		const paste = async () => {
			await ask(`document.querySelector("#input").value = ""; document.querySelector("#input").focus()`);
			for (const type of ["keyDown", "keyUp"]) await tell("Input.dispatchKeyEvent", { type, key: "v", code: "KeyV", modifiers: 4, ...(type === "keyDown" ? { commands: ["paste"] } : {}) });
			return await ask(`document.querySelector("#input").value`);
		};
		return { tell, ask, press, says, memo, picture, paste, threw: () => Promise.race([threw, Bun.sleep(5_000).then(() => "nothing in 5 seconds")]), close: () => send("Target.closeTarget", { targetId }) };
	}

	const shipped = await page(`http://memo.test:${PORT}/?lang=ko&theme=light`, false, true);
	check("http as shipped: the page does not start (bug 857, older than this button)", await shipped.threw(), "TypeError: crypto.randomUUID is not a function");
	await shipped.close();

	const probe = await page(`http://memo.test:${PORT}/?lang=ko&theme=light`, false);
	await probe.ask(`document.querySelector("#input").value = "probe of work 050525fe"; document.querySelector("#input").select()`);
	check("probe: the page copies", await probe.ask(`document.execCommand("copy")`, true), true);
	check("probe: it reads its own copy back", await probe.paste(), "probe of work 050525fe");
	if (await changesOfMac() !== before) throw new Error("the_clipboard_of_the_mac_changed");
	check("probe: the Mac's clipboard did not change", true, true);
	await probe.close();

	const LINES = Array.from({ length: 40 }, (_, at) => `${at + 1}. 자주 쓰는 말 <b>&amp; "따옴표"`).join("\n");
	for (const [name, url, phone, secure] of [
		["http-wide", `http://memo.test:${PORT}/?lang=ko&theme=light`, false, false],
		["http-phone", `http://memo.test:${PORT}/?lang=ko&theme=dark`, true, false],
		["own-address-wide", `http://127.0.0.1:${PORT}/?lang=en&theme=light`, false, true],
	] as const) {
		const tab = await page(url, phone);
		const [copy, copied] = secure ? ["Copy", "Copied"] : ["복사", "복사됨"];
		check(`${name}: secure page, clipboard API`, await tab.ask("[isSecureContext, navigator.clipboard !== undefined]"), [secure, secure]);
		await tab.press("#toggle-memo");
		check(`${name}: an empty memo cannot be copied`, await tab.ask(`document.querySelector("#memo-copy").disabled`), true);
		await tab.tell("Input.insertText", { text: LINES });
		await tab.ask(`document.querySelector("#memo-text").setSelectionRange(3, 5); document.querySelector("#memo-text").scrollTop = 120`);
		const place = await tab.memo();
		check(`${name}: the memo is open with the cursor in its text`, [place.open, place.focus, place.cursor], [true, "memo-text", [3, 5]]);
		await tab.press("#memo-copy");
		check(`${name}: the button says it copied`, await tab.says(copied), copied);
		check(`${name}: the memo, the cursor and the scroll stay`, await tab.memo(), place);
		await tab.picture(`${name}-copied`);
		const began = performance.now();
		check(`${name}: the button's word comes back`, await tab.says(copy), copy);
		results[`${name}: ms until then, after the picture`] = Math.round(performance.now() - began);
		check(`${name}: the clipboard holds the memo's words`, await tab.paste() === LINES, true);

		await tab.ask(`document.execCommand = () => false; if (navigator.clipboard) navigator.clipboard.writeText = async () => { throw new Error("refused"); }; document.querySelector("#memo-text").focus(); void 0`);
		await tab.press("#memo-copy");
		const toast = await tab.ask(`new Promise((resolve) => { const read = () => { const one = [...document.querySelectorAll(".copy-toast")].find((el) => !el.hidden); if (one) resolve([one.textContent, one.classList.contains("error")]); else setTimeout(read, 20); }; read(); })`);
		check(`${name}: a refused copy gives the notice`, toast, [secure ? "Could not copy" : "복사하지 못했습니다", true]);
		check(`${name}: and never says it copied`, await tab.ask(`document.querySelector("#memo-copy").textContent`), copy);
		check(`${name}: the memo stays open`, (await tab.memo()).open, true);
		await tab.picture(`${name}-refused`);
		await tab.close();
	}
	socket.close();
}

const limit = Promise.withResolvers<never>();
const deadline = setTimeout(() => limit.reject(new Error("time_limit")), 60_000);
try {
	await Promise.race([run(), limit.promise]);
} finally {
	clearTimeout(deadline);
	chrome.kill();
	preview.kill();
	await Promise.all([chrome.exited, preview.exited]);
	rmSync(profile, { recursive: true, force: true });
}
check("the Mac's clipboard did not change in the whole run", await changesOfMac() - before, 0);
writeFileSync(join(import.meta.dir, "web-copy-check.json"), `${JSON.stringify(results, null, "\t")}\n`);
console.log(failed === 0 ? "ALL OK" : `${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
