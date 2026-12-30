// Work 52664c6d, opening and closing: what the three checks of this folder share. A headless Chrome of their own with a
// temporary profile and no sound, and the preview page of a copy of this branch (a folder with web/ and test/preview/).
// Nothing here waits for a time: a file that has to appear is watched, and the page tells when it is ready.
import { existsSync, mkdtempSync, rmSync, watch } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
// A browser without a window on a screen counts as covered, and a covered page gets few frames. These keep its frames coming
// as for a page that is looked at. MOTION_CHROME_FLAGS replaces them (a single "-" for none), to compare.
const AWAKE = ["--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--disable-features=CalculateNativeWinOcclusion"];
const FLAGS = process.env.MOTION_CHROME_FLAGS === undefined ? AWAKE : process.env.MOTION_CHROME_FLAGS.split(" ").filter((flag) => flag.startsWith("--"));

const free = () => { const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() }); const port = probe.port!; void probe.stop(true); return port; };

/** The preview server of one copy of the page; it prints one line when it listens. */
export async function preview(copy: string) {
	const port = free();
	const child = Bun.spawn(["bun", join(copy, "test/preview/pages-server.ts"), String(port)], { stdout: "pipe", stderr: "inherit" });
	await child.stdout.getReader().read();
	return { port, child };
}

/** Resolves when [file] exists in [dir]. */
function appears(dir: string, file: string): Promise<void> {
	return new Promise((ok) => {
		const watcher = watch(dir, () => { if (existsSync(join(dir, file))) { watcher.close(); ok(); } });
		if (existsSync(join(dir, file))) { watcher.close(); ok(); }
	});
}

export interface Browser {
	/** The process ids of this browser alone: the one that was started and every process under it. */
	readonly pids: () => Promise<number[]>;
	readonly page: (method: string, params?: object) => Promise<any>;
	/** Runs an expression in the page and gives its value; a promise is awaited. */
	readonly run: (expression: string) => Promise<any>;
	readonly on: (method: string, listener: (params: any) => void) => void;
	readonly size: (width: number, height: number, scale?: number) => Promise<void>;
	readonly close: () => Promise<void>;
}

export async function browser(): Promise<Browser> {
	const profile = mkdtempSync(join(tmpdir(), "zgw-motion-"));
	const child = Bun.spawn([CHROME, "--headless=new", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions", ...FLAGS, "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdout: "ignore", stderr: "ignore" });
	await appears(profile, "DevToolsActivePort");
	const [port, path] = (await Bun.file(join(profile, "DevToolsActivePort")).text()).trim().split("\n");
	const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
	await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
	let id = 0;
	const waiting = new Map<number, (message: any) => void>();
	const listeners = new Map<string, ((params: any) => void)[]>();
	socket.onmessage = (event) => {
		const message = JSON.parse(String(event.data));
		if (message.id === undefined) { for (const listener of listeners.get(message.method) ?? []) listener(message.params); return; }
		waiting.get(message.id)?.(message);
		waiting.delete(message.id);
	};
	const call = (method: string, params: object = {}, sessionId?: string) => new Promise<any>((ok, no) => { waiting.set(++id, (m) => (m.error ? no(new Error(`${method}: ${m.error.message}`)) : ok(m.result))); socket.send(JSON.stringify({ id, method, params, sessionId })); });
	const { targetId } = await call("Target.createTarget", { url: "about:blank" });
	const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
	const page = (method: string, params: object = {}) => call(method, params, sessionId);
	await page("Page.enable");
	await page("Runtime.enable");
	return {
		page,
		async pids() {
			const table = (await new Response(Bun.spawn(["ps", "-axo", "pid=,ppid="], { stdout: "pipe" }).stdout).text()).trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number));
			const mine = new Set([child.pid]);
			for (let grew = true; grew;) { grew = false; for (const [pid, parent] of table) if (mine.has(parent!) && !mine.has(pid!)) { mine.add(pid!); grew = true; } }
			return [...mine];
		},
		async run(expression) {
			const answer = await page("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
			if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
			return answer.result.value;
		},
		on(method, listener) { listeners.set(method, [...(listeners.get(method) ?? []), listener]); },
		async size(width, height, scale = 1) { await page("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false }); },
		async close() {
			socket.close();
			child.kill();
			await child.exited;
			rmSync(profile, { recursive: true, force: true });
		},
	};
}

/**
 * What a check needs in the page (window.mv). A move is a CSS transition, which the Web Animations API can hold and set:
 * `hold` stops every move of the page where it is, `at` puts the held moves at a share of their way, `go` lets them end and
 * tells when the last one is over.
 */
export const TOOLS = `window.mv = (() => {
	const moves = (root) => document.getAnimations().filter((a) => a instanceof CSSTransition && (!root || root === a.effect.target || root.contains(a.effect.target) || a.effect.target.contains?.(root)));
	const of = (el) => document.getAnimations().filter((a) => a instanceof CSSTransition && a.effect.target === el);
	return {
		moves, of,
		/** The moves of one element as numbers: which property, how long, how it slows down. */
		said: (el, pseudo) => document.getAnimations().filter((a) => a instanceof CSSTransition && a.effect.target === el && (pseudo === undefined ? !a.effect.pseudoElement : a.effect.pseudoElement === pseudo)).map((a) => ({ property: a.transitionProperty, ms: a.effect.getComputedTiming().duration, ease: a.effect.getTiming().easing, pseudo: a.effect.pseudoElement })).sort((a, b) => a.property.localeCompare(b.property)),
		hold: (root) => { const list = moves(root); for (const a of list) a.pause(); return list.length; },
		at: (share, root) => { for (const a of moves(root)) a.currentTime = a.effect.getComputedTiming().duration * share; },
		go: async (root) => { const list = moves(root); for (const a of list) a.play(); await Promise.allSettled(list.map((a) => a.finished)); },
		end: async (root) => { const list = moves(root); for (const a of list) a.finish(); await Promise.allSettled(list.map((a) => a.finished)); },
		/** What moves by itself and may: the logo, the send buttons, the work status drawing. Everything else that still runs is told. */
		left: () => document.getAnimations().filter((a) => !a.effect.target.closest?.(".logo, .send-modes, .work-status")).map((a) => (a.transitionProperty ?? a.animationName) + " of " + (a.effect.target.id || a.effect.target.className)),
		look: (el, pseudo) => { const s = getComputedStyle(el, pseudo); const b = el.getBoundingClientRect(); return { display: s.display, opacity: Number(s.opacity), transform: s.transform, visibility: s.visibility, skipped: s.contentVisibility, press: s.pointerEvents, reach: s.interactivity, will: s.willChange, left: Math.round(b.left * 100) / 100, top: Math.round(b.top * 100) / 100, width: Math.round(b.width * 100) / 100, height: Math.round(b.height * 100) / 100 }; },
		frames: (count) => new Promise((ok) => { const next = () => (count-- > 0 ? requestAnimationFrame(next) : ok()); next(); }),
		/** Lets the moves that run now go at a share of their pace, for a film that is joined faster by the same share. */
		slow: (rate) => { for (const a of moves()) a.playbackRate = rate; },
		/** The page stands for this long by its own clock, read at its own frames. */
		rest: (ms) => new Promise((ok) => { const until = performance.now() + ms; const tick = () => (performance.now() >= until ? ok() : requestAnimationFrame(tick)); tick(); }),
		/** The element a press at the middle of [el] would land on. */
		under: (el) => { const b = el.getBoundingClientRect(); return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); },
	};
})();`;
