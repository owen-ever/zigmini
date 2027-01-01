// Work 47ca2c5d, lane "login": the browser of the captures in this folder, and the few DevTools calls they need.
// It is a Chrome this script starts itself, because the captures need fixed widths and both colour schemes: headless, without
// sound, with a fresh temporary profile, as a child of the script (a cancelled run ends it), and with every host name but this
// Mac's unresolvable, so a sign-in address that a press opens never leaves the Mac. Nothing here reads or writes the clipboard.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const APP = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const FLAGS = [
	"--headless=new", "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check", "--mute-audio", "--disable-extensions", "--disable-sync",
	"--disable-background-networking", "--disable-component-update", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
	"--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost", "--window-size=1440,900",
];

export interface Paused { readonly method: string; readonly path: string; readonly body: Record<string, unknown> | null }
/** What a held request gets: an answer of the script, "pass" to let it go on to the gateway, "hold" to leave it open, or "lost" for a gateway that is not there. */
export type Answer = { readonly status: number; readonly body: unknown } | "pass" | "hold" | "lost";
export interface View { readonly width: number; readonly height: number; readonly dpr: number; readonly mobile: boolean }

type Result = Record<string, any>;
type Listener = (method: string, params: Result, session: string | undefined) => void;

async function within<T>(what: string, ms: number, probe: () => Promise<T | null | false | undefined>): Promise<T> {
	const end = Date.now() + ms;
	for (;;) {
		const value = await probe();
		if (value) return value;
		if (Date.now() > end) throw new Error(`timeout waiting for ${what}`);
		await Bun.sleep(50);
	}
}

function connect(url: string) {
	const socket = new WebSocket(url);
	const waits = new Map<number, { ok: (value: Result) => void; no: (error: Error) => void }>();
	const listeners = new Set<Listener>();
	let last = 0;
	socket.onmessage = (event) => {
		const message = JSON.parse(String(event.data)) as Result;
		if (message.id === undefined) {
			for (const listener of listeners) listener(message.method, message.params ?? {}, message.sessionId);
			return;
		}
		const wait = waits.get(message.id);
		waits.delete(message.id);
		if (message.error) wait?.no(new Error(`${message.error.message}`));
		else wait?.ok(message.result ?? {});
	};
	const opened = new Promise<void>((ok, no) => {
		socket.onopen = () => ok();
		socket.onerror = () => no(new Error("the browser's DevTools socket failed"));
	});
	// A call the browser never answers (a frame that is not drawn, a page that is gone) fails its own step instead of holding the run.
	const send = (method: string, params: Result = {}, session?: string) => new Promise<Result>((ok, no) => {
		const id = ++last;
		const late = setTimeout(() => { waits.delete(id); no(new Error(`${method}: no answer from the browser in 60 s`)); }, 60_000);
		waits.set(id, { ok: (value) => { clearTimeout(late); ok(value); }, no: (error) => { clearTimeout(late); no(new Error(`${method}: ${error.message}`)); } });
		socket.send(JSON.stringify({ id, method, params, ...(session === undefined ? {} : { sessionId: session }) }));
	});
	return { opened, send, on: (listener: Listener) => { listeners.add(listener); }, close: () => socket.close() };
}

export async function startChrome() {
	const profile = mkdtempSync(join(tmpdir(), "zgw-login47-chrome-"));
	const child = Bun.spawn([APP, ...FLAGS, `--user-data-dir=${profile}`, "about:blank"], { stdin: "ignore", stdout: "ignore", stderr: "ignore" });
	let closed = false;
	const close = async (): Promise<string> => {
		if (closed) return "closed before";
		closed = true;
		if (child.exitCode === null) child.kill("SIGTERM");
		await Promise.race([child.exited, Bun.sleep(5_000)]);
		if (child.exitCode === null) child.kill("SIGKILL");
		await child.exited;
		// The browser's helper processes end a moment after it. They are counted once they are gone, or after 5 s: a count taken at once
		// names helpers that are still leaving (the run of 2027-01-01 printed 2 that way; none was left afterwards).
		const helpers = () => Bun.spawnSync(["pgrep", "-f", `user-data-dir=${profile}`], { stdout: "pipe" }).stdout.toString().trim();
		let left = helpers();
		for (const end = Date.now() + 5_000; left !== "" && Date.now() < end; left = helpers()) await Bun.sleep(100);
		rmSync(profile, { recursive: true, force: true });
		return `browser processes left=${left === "" ? 0 : left.split("\n").length} profile removed=${!existsSync(profile)}`;
	};
	try {
		const port = join(profile, "DevToolsActivePort");
		const url = await within("the browser's DevTools port", 20_000, async () => {
			if (!existsSync(port)) return null;
			const [number, path] = readFileSync(port, "utf8").trim().split("\n");
			return number && path ? `ws://127.0.0.1:${number}${path}` : null;
		});
		const cdp = connect(url);
		await cdp.opened;
		await cdp.send("Target.setDiscoverTargets", { discover: true });
		return { close, open: () => openPage(cdp), version: (await cdp.send("Browser.getVersion")).product as string };
	} catch (error) {
		await close();
		throw error;
	}
}

async function openPage(cdp: ReturnType<typeof connect>) {
	const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
	const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
	const call = (method: string, params: Result = {}) => cdp.send(method, params, sessionId);
	let route: (request: Paused) => Answer = () => "pass";
	const look = { scheme: "light", motion: "no-preference" };
	cdp.on((method, params, session) => {
		if (method !== "Fetch.requestPaused" || session !== sessionId) return;
		const request = params.request as { url: string; method: string; postData?: string };
		const url = new URL(request.url);
		let body: Record<string, unknown> | null = null;
		try { body = request.postData ? JSON.parse(request.postData) as Record<string, unknown> : null; } catch { body = null; }
		const answer = route({ method: request.method, path: `${url.pathname}${url.search}`, body });
		if (answer === "hold") return;
		if (answer === "lost") void call("Fetch.failRequest", { requestId: params.requestId, errorReason: "ConnectionRefused" });
		else if (answer === "pass") void call("Fetch.continueRequest", { requestId: params.requestId });
		else void call("Fetch.fulfillRequest", {
			requestId: params.requestId, responseCode: answer.status,
			responseHeaders: [{ name: "content-type", value: "application/json" }, { name: "cache-control", value: "no-store" }],
			body: Buffer.from(JSON.stringify(answer.body)).toString("base64"),
		});
	});
	await call("Page.enable");
	await call("Runtime.enable");
	const js = async <T>(expression: string): Promise<T> => {
		const reply = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
		if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
		return reply.result.value as T;
	};
	const until = (what: string, expression: string, ms = 20_000) => within(what, ms, () => js<boolean>(`Boolean(${expression})`).catch(() => false));
	const media = () => call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: look.scheme }, { name: "prefers-reduced-motion", value: look.motion }] });
	/** The pages of this browser other than this one: what a press on a link with target=_blank opened. */
	const others = async () => ((await cdp.send("Target.getTargets")).targetInfos as { targetId: string; type: string; url: string }[]).filter((info) => info.type === "page" && info.targetId !== targetId);
	return {
		js, until,
		/** Holds the requests whose path starts with one of `prefixes`; every other request goes to the gateway untouched. */
		async hold(prefixes: readonly string[], handler: (request: Paused) => Answer): Promise<void> {
			route = handler;
			await call("Fetch.enable", { patterns: prefixes.map((prefix) => ({ urlPattern: `*${prefix}*`, requestStage: "Request" })) });
		},
		/** Runs in every page before its own scripts. */
		async before(source: string): Promise<void> { await call("Page.addScriptToEvaluateOnNewDocument", { source }); },
		async release(): Promise<void> {
			route = () => "pass";
			await call("Fetch.disable");
		},
		async goto(url: string): Promise<void> {
			await call("Page.navigate", { url });
			await until(`${url} to load`, "document.readyState === 'complete' && location.href !== 'about:blank'", 30_000);
		},
		/** Leaves the page, as closing its tab would: what it had in flight is dropped. */
		async leave(): Promise<void> {
			await call("Page.navigate", { url: "about:blank" });
			await until("the page to be left", "location.href === 'about:blank' && document.readyState === 'complete'");
		},
		async view(view: View): Promise<void> {
			await call("Emulation.setDeviceMetricsOverride", { width: view.width, height: view.height, deviceScaleFactor: view.dpr, mobile: view.mobile });
			await call("Emulation.setTouchEmulationEnabled", { enabled: view.mobile });
		},
		async scheme(scheme: "light" | "dark"): Promise<void> { look.scheme = scheme; await media(); },
		async reducedMotion(on: boolean): Promise<void> { look.motion = on ? "reduce" : "no-preference"; await media(); },
		/** A real pointer press in the middle of the element, as a user's press: the browser itself follows a link. */
		async press(selector: string): Promise<void> {
			const at = await js<{ x: number; y: number } | null>(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; el.scrollIntoView({ block: "center" }); const r = el.getClientRects()[0] ?? el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
			if (at === null) throw new Error(`nothing to press at ${selector}`);
			for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await call("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
		},
		async type(text: string): Promise<void> { await call("Input.insertText", { text }); },
		async key(key: "Tab" | "Enter" | "Escape"): Promise<void> {
			const code = { Tab: 9, Enter: 13, Escape: 27 }[key];
			for (const type of ["keyDown", "keyUp"]) await call("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code, ...(key === "Enter" && type === "keyDown" ? { text: "\r" } : {}) });
		},
		/** The addresses of the pages a press opened, which are closed here. */
		async opened(ms = 5_000): Promise<string[]> {
			const pages = await within("the page a press opens", ms, async () => { const found = await others(); return found.length > 0 && found.every((info) => info.url !== "" && info.url !== "about:blank") ? found : null; }).catch(() => others());
			for (const info of pages) await cdp.send("Target.closeTarget", { targetId: info.targetId });
			// The opened page took the front; a page behind another draws no frame, and a capture waits for one.
			await call("Page.bringToFront");
			return pages.map((info) => info.url);
		},
		/** A picture of the page at rest: the fonts are there, and what moves once (a fold, a colour) has ended; a mark that turns for as long as its state lasts is pictured as it is. */
		async shot(file: string): Promise<void> {
			await js("document.fonts.ready.then(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null)))).then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))))");
			writeFileSync(file, Buffer.from((await call("Page.captureScreenshot", { format: "png" })).data as string, "base64"));
		},
	};
}

export type Page = Awaited<ReturnType<typeof openPage>>;
