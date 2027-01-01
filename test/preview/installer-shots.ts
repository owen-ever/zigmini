// Pictures of every state of the installer page with its guide (web/setup-guide.js), through the page's real server
// (test/preview/installer-server.ts): Korean at 1440 and 390 px in the light and the dark look, English at 390 px in both.
// Each picture comes with checks read from the page: the guide shows where the list says, the bubble is on the screen and covers
// neither what it shines on, nor what the list keeps clear, nor a control of the page. What else it lies over is written down beside
// the checks, and sheets show a look's pictures side by side. Browser: a headless Chrome of its own with a fresh temporary
// profile and no sound, because the pictures need fixed widths and both looks. Nothing here reads or writes the clipboard.
// Run in a heavy slot: bun run heavy test --clean-env -- bun test/preview/installer-shots.ts <folder for the pictures>
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import words from "../../web/i18n/setup-guide.js";
import { guideEntry, guideLines } from "../../web/setup-guide.js";
import { STATES } from "./installer-server.ts";

const out = resolve(process.argv[2] ?? ".omo/evidence/installer-guide");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const ROOT = join(import.meta.dir, "../..");
type Lang = "en" | "ko";
interface Shot { readonly name: string; readonly from: (typeof STATES)[number]; readonly id: string; readonly press?: string; readonly slow?: boolean; readonly closed?: boolean }

/** In the order they are taken: a state that a press ends (declined, closed) comes right after the state it starts from. */
const SHOTS: readonly Shot[] = STATES.flatMap((state): Shot[] => [
	{ name: state, from: state, id: state },
	...(state === "consent" ? [{ name: "end.declined", from: state, id: "end.declined", press: "#consent-decline" }] : []),
	...(state === "license" ? [{ name: "end.license", from: state, id: "end.license", press: "#license-decline" }] : []),
	...(guideEntry("installer", state)?.slow === undefined ? [] : [{ name: `${state}.slow`, from: state, id: state, slow: true }]),
	...(state === "install.download" ? [{ name: `${state}.closed`, from: state, id: state, press: ".guide-close", closed: true }] : []),
]);
const LOOKS: readonly { readonly lang: Lang; readonly width: number; readonly height: number; readonly scheme: "light" | "dark" }[] = [
	{ lang: "ko", width: 1440, height: 900, scheme: "light" }, { lang: "ko", width: 1440, height: 900, scheme: "dark" },
	{ lang: "ko", width: 390, height: 844, scheme: "light" }, { lang: "ko", width: 390, height: 844, scheme: "dark" },
	{ lang: "en", width: 390, height: 844, scheme: "light" }, { lang: "en", width: 390, height: 844, scheme: "dark" },
];
/** A wait of a minute or more ends at once and the clock jumps by it, so a picture of "longer than usual" does not take minutes. */
const FAST_CLOCK = "(() => { const real = Date.now.bind(Date); let skew = 0; Date.now = () => real() + skew; const wait = window.setTimeout.bind(window);"
	+ " window.setTimeout = (run, ms, ...rest) => wait(() => { if (ms >= 60000) skew += ms; run(...rest); }, ms >= 60000 ? 200 : ms); })();";

/** A wait that takes long counts its seconds on the page too: the line that counts them, where the page shows it, has read the clock again. */
const SECONDS_SHOWN = "(document.getElementById('install-wait').hidden || Number(/\\d+/.exec(document.getElementById('install-wait').textContent)?.[0] ?? 0) >= 60)";
const until = (condition: string, ms = 20_000) => `new Promise((resolve, reject) => { const ok = () => { try { return Boolean(${condition}); } catch { return false; } };
	if (ok()) return resolve(true);
	const observer = new MutationObserver(() => { if (ok()) { observer.disconnect(); clearTimeout(timer); resolve(true); } });
	observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
	const timer = setTimeout(() => { observer.disconnect(); reject(new Error(${JSON.stringify(`timeout: ${condition}`)})); }, ${ms}); })`;
const SETTLED = "document.fonts.ready.then(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))";
/** What a person can press or fill in, and the words of the page: what the bubble may lie over is counted among these. */
const CONTROLS = "button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary";
const WORDS = "main h2, main p, main pre, main li, main label, .setup-brand, .setup-group-name, .setup-list li";
/** What the page shows of the guide, as plain numbers and words. */
const LOOK_AT = `(() => {
	const one = (selector) => { const list = [...document.querySelectorAll(selector)].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
		return list.length === 0 ? null : { left: Math.min(...list.map((r) => r.left)), top: Math.min(...list.map((r) => r.top)), right: Math.max(...list.map((r) => r.right)), bottom: Math.max(...list.map((r) => r.bottom)) }; };
	const guide = document.getElementById("zgw-guide");
	const text = (selector) => { const el = guide?.querySelector(selector); return el && !el.hidden ? el.textContent : null; };
	const bubble = one("#zgw-guide .guide-bubble");
	const under = (selector) => bubble === null ? [] : [...document.querySelectorAll(selector)].filter((el) => { const r = el.getBoundingClientRect();
		return !guide.contains(el) && r.width > 2 && r.height > 2 && r.left < bubble.right && r.right > bubble.left && r.top < bubble.bottom && r.bottom > bubble.top; })
		.map((el) => el.id ? "#" + el.id : el.tagName.toLowerCase() + (el.classList[0] ? "." + el.classList[0] : ""));
	const rgb = (value) => (value.match(/[\\d.]+/g) ?? []).map(Number);
	const light = (c) => { const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
	const ratio = (selector) => { const el = guide?.querySelector(selector), box = guide?.querySelector(".guide-bubble"); if (!el || !box || el.hidden) return null;
		const back = rgb(getComputedStyle(box).backgroundColor), ink = rgb(getComputedStyle(el).color), a = ink[3] ?? 1;
		const [hi, lo] = [light(ink.slice(0, 3).map((v, i) => v * a + back[i] * (1 - a))), light(back)].sort((x, y) => y - x);
		return Math.round((hi + 0.05) / (lo + 0.05) * 100) / 100; };
	const contrast = (() => { try { return [".guide-label", ".guide-text", ".guide-hint", ".guide-mark", ".guide-close"].map(ratio); } catch { return null; } })();
	return { state: document.documentElement.dataset.guide ?? null, shown: Boolean(guide) && !guide.hidden, kind: guide?.dataset.kind ?? null, slow: guide?.hasAttribute("data-slow") ?? false,
		lines: [text(".guide-label"), text(".guide-text"), text(".guide-hint")], live: document.querySelector(".guide-live")?.textContent ?? null,
		ring: one("#zgw-guide .guide-ring"), bubble, contrast, close: one("#zgw-guide .guide-close"), controls: under(${JSON.stringify(CONTROLS)}), words: under(${JSON.stringify(WORDS)}), view: [innerWidth, innerHeight], wide: document.documentElement.scrollWidth,
		turning: guide ? getComputedStyle(guide.querySelector(".guide-mark")).animationName : null, done: document.querySelectorAll("#steps li.done").length,
		sections: [...document.querySelectorAll("section.step")].filter((s) => !s.hidden).map((s) => s.id) };
})()`;
const boxOf = (selector: string) => `(() => { const list = [...document.querySelectorAll(${JSON.stringify(selector)})].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
	return { count: list.length, boxes: list.map((r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })), box: list.length === 0 ? null : { left: Math.min(...list.map((r) => r.left)), top: Math.min(...list.map((r) => r.top)), right: Math.max(...list.map((r) => r.right)), bottom: Math.max(...list.map((r) => r.bottom)) } }; })()`;

type Box = { left: number; top: number; right: number; bottom: number };
type Found = { count: number; boxes: Box[]; box: Box | null };
const apart = (a: Box, b: Box) => a.left >= b.right || a.right <= b.left || a.top >= b.bottom || a.bottom <= b.top;

const children: { kill(): void }[] = [];
const profile = mkdtempSync(join(tmpdir(), "zgw-installer-shots-"));
let ended = false;
function cleanup(): void {
	if (ended) return;
	ended = true;
	for (const child of children) child.kill();
	rmSync(profile, { recursive: true, force: true });
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => { cleanup(); process.exit(1); });

/** The first line of a process's output that matches. The output is read to its end, so the process never waits for a reader. */
function lineOf(stream: ReadableStream<Uint8Array>, wanted: RegExp): Promise<string> {
	return new Promise((resolve, reject) => {
		void (async () => {
			const decoder = new TextDecoder();
			let rest = "";
			for await (const chunk of stream) {
				const parts = (rest + decoder.decode(chunk, { stream: true })).split("\n");
				rest = parts.pop()!;
				const found = parts.find((line) => wanted.test(line));
				if (found !== undefined) resolve(found);
			}
			reject(new Error(`ended before ${wanted}`));
		})();
	});
}

const chrome = Bun.spawn([CHROME, "--headless=new", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"],
	{ stdin: "ignore", stdout: "ignore", stderr: "pipe" });
children.push(chrome);
const socket = new WebSocket(/ws:\/\/\S+/.exec(await lineOf(chrome.stderr, /DevTools listening on ws:/))![0]);
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
const replies = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
const events = new Map<string, () => void>();
let sent = 0;
socket.onmessage = (message) => {
	const data = JSON.parse(String(message.data)) as { id?: number; method?: string; result?: unknown; error?: { message: string } };
	if (data.id === undefined) return void events.get(data.method ?? "")?.();
	const reply = replies.get(data.id)!;
	replies.delete(data.id);
	if (data.error) reply.reject(new Error(data.error.message));
	else reply.resolve(data.result);
};
const call = <T = Record<string, never>>(method: string, params: object = {}, sessionId?: string) => new Promise<T>((resolve, reject) => {
	replies.set(++sent, { resolve: resolve as (value: unknown) => void, reject });
	socket.send(JSON.stringify({ id: sent, method, params, ...(sessionId === undefined ? {} : { sessionId }) }));
});
const { targetId } = await call<{ targetId: string }>("Target.createTarget", { url: "about:blank" });
const { sessionId } = await call<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
const page = <T = Record<string, never>>(method: string, params: object = {}) => call<T>(method, params, sessionId);
await page("Page.enable");
async function read<T>(expression: string): Promise<T> {
	const answer = await page<{ result: { value: T }; exceptionDetails?: { exception?: { description?: string } } }>("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
	if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? "page_error");
	return answer.result.value;
}
async function open(url: string): Promise<void> {
	const loaded = new Promise<void>((resolve) => events.set("Page.loadEventFired", resolve));
	await page("Page.navigate", { url });
	await loaded;
}

/** The close button by the keyboard: Tab reaches it and it shows its line. A picture of it and what the page says of it, for the report. */
async function focusByTab(name: string): Promise<string> {
	try {
		for (let presses = 0; presses < 12; presses += 1) {
			if (await read<boolean>("document.activeElement?.classList.contains('guide-close') === true")) break;
			for (const type of ["keyDown", "keyUp"]) await page("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 });
		}
		const seen = await read<object>(`(() => { const el = document.activeElement, style = getComputedStyle(el);
			return { onTheCloseButton: el.classList.contains("guide-close"), focusVisible: el.matches(":focus-visible"), line: style.outlineStyle + " " + style.outlineWidth + " " + style.outlineColor }; })()`);
		writeFileSync(join(out, `${name}-focus.png`), Buffer.from((await page<{ data: string }>("Page.captureScreenshot", { format: "png" })).data, "base64"));
		return `- ${name}: the keyboard on the close button ${JSON.stringify(seen)}`;
	} catch (error) {
		return `- ${name}: the keyboard on the close button was not measured: ${String(error)}`;
	}
}

/** Sheets of a look's pictures side by side at a smaller size, for one look at all of them. */
async function sheets(tag: string, grid: { readonly columns: number; readonly rows: number; readonly cell: number }): Promise<void> {
	const per = grid.columns * grid.rows;
	for (let at = 0; at * per < SHOTS.length; at += 1) {
		const file = join(profile, `sheet-${tag}-${at + 1}.html`);
		writeFileSync(file, `<!doctype html><meta charset="utf-8"><style>body { margin: 0; padding: 6px; display: grid; grid-template-columns: repeat(${grid.columns}, ${grid.cell}px); gap: 6px; width: max-content; background: #777; font: 12px/16px sans-serif; } figure { margin: 0; background: #fff; } img { display: block; width: ${grid.cell}px; }</style>`
			+ SHOTS.slice(at * per, (at + 1) * per).map((shot) => `<figure><img src="${pathToFileURL(join(out, `${tag}-${shot.name}.png`)).href}"><figcaption>${shot.name}</figcaption></figure>`).join(""));
		await page("Emulation.setDeviceMetricsOverride", { width: grid.columns * (grid.cell + 6) + 6, height: 600, deviceScaleFactor: 1, mobile: false });
		await open(pathToFileURL(file).href);
		const { cssContentSize: size } = await page<{ cssContentSize: { width: number; height: number } }>("Page.getLayoutMetrics");
		const sheet = await page<{ data: string }>("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: size.width, height: size.height, scale: 1 } });
		writeFileSync(join(out, `sheet-${tag}-${at + 1}.png`), Buffer.from(sheet.data, "base64"));
	}
}

mkdirSync(out, { recursive: true });
const checks: string[] = [];
const notes: string[] = [];
const measures: string[] = [];
const check = (name: string, pass: boolean, detail: unknown) => {
	checks.push(`- [${pass ? "pass" : "FAIL"}] ${name}${pass ? "" : ` ${JSON.stringify(detail)}`}`);
	if (!pass) console.log(`SHOT_CHECK_FAILED ${name} ${JSON.stringify(detail)}`);
};
type Seen = { state: string | null; shown: boolean; kind: string | null; slow: boolean; lines: (string | null)[]; live: string | null; ring: Box | null; bubble: Box | null; contrast: (number | null)[] | null; close: Box | null; controls: string[]; words: string[]; view: [number, number]; wide: number; turning: string | null; done: number; sections: string[] };

try {
	for (const [at, look] of LOOKS.entries()) {
		const first = 21_000 + (process.pid % 500) * 20 + at * 20;
		const preview = Bun.spawn([process.execPath, join(ROOT, "test/preview/installer-server.ts"), String(first), look.lang], { cwd: ROOT, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
		children.push(preview);
		await lineOf(preview.stdout, new RegExp(`^${STATES.at(-1)!.replaceAll(".", "\\.")}: `));
		await page("Emulation.setDeviceMetricsOverride", { width: look.width, height: look.height, deviceScaleFactor: 1, mobile: look.width < 640 });
		await page("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: look.scheme }] });
		const tag = `${look.lang}-${look.width}-${look.scheme}`;
		const measured: { readonly words: (number | null)[]; readonly marks: (number | null)[]; readonly close: Box | null }[] = [];
		const take = async (shot: Shot): Promise<void> => {
			const entry = guideEntry("installer", shot.id)!;
			const wanted = entry.kind !== "none" && !shot.closed;
			const clock = shot.slow ? (await page<{ identifier: string }>("Page.addScriptToEvaluateOnNewDocument", { source: FAST_CLOCK })).identifier : null;
			if (shot.press === undefined) await open(`http://127.0.0.1:${first + STATES.indexOf(shot.from)}/`);
			else await read(`document.querySelector(${JSON.stringify(shot.press)}).click()`);
			const guide = "document.getElementById('zgw-guide')";
			try {
				await read(until(`document.documentElement.dataset.guide === ${JSON.stringify(shot.id)} && ${wanted ? `${guide} && !${guide}.hidden${shot.slow ? ` && ${guide}.hasAttribute('data-slow') && ${SECONDS_SHOWN}` : ""}` : `(!${guide} || ${guide}.hidden)`}`));
				await read(SETTLED);
			} finally {
				if (clock !== null) await page("Page.removeScriptToEvaluateOnNewDocument", { identifier: clock });
			}
			const seen = await read<Seen>(LOOK_AT);
			const name = `${tag}-${shot.name}`;
			const lines = guideLines("installer", entry, shot.slow === true);
			check(`${name}: the page names the state and the guide ${wanted ? "shows" : "stays away"}`, seen.state === shot.id && seen.shown === wanted, seen);
			check(`${name}: the page is not wider than the window`, seen.wide <= seen.view[0], seen);
			if (wanted) {
				const said = [lines.label, lines.text, lines.hint].map((key) => (key === null ? null : words[look.lang]![key]!));
				const target = await read<Found>(boxOf(entry.target!));
				const clear = entry.clear === undefined ? [] : (await read<Found>(boxOf(entry.clear))).boxes;
				check(`${name}: the bubble says the lines of the list, and the screen reader's line says them in that order`, JSON.stringify(seen.lines) === JSON.stringify(said) && seen.live === said.filter((line) => line !== null).join(" "), { seen: seen.lines, said });
				check(`${name}: the bubble is on the screen and off what the guide shines on`, seen.bubble !== null && seen.ring !== null && seen.bubble.left >= 0 && seen.bubble.top >= 0 && seen.bubble.right <= seen.view[0] && seen.bubble.bottom <= seen.view[1] && apart(seen.bubble, seen.ring), seen);
				check(`${name}: the ring is on its place`, seen.ring !== null && target.box !== null && !apart(seen.ring, target.box), { ring: seen.ring, target });
				if (entry.kind === "press") check(`${name}: the guide shines on one control`, target.count === 1, target);
				if (clear.length > 0) check(`${name}: the bubble is on none of what the list keeps clear`, seen.bubble !== null && clear.every((other) => apart(seen.bubble!, other)), { bubble: seen.bubble, clear });
				check(`${name}: the bubble is on no control of the page`, seen.controls.length === 0, seen.controls);
				if (seen.words.length > 0) notes.push(`- ${name}: ${seen.words.join(", ")}`);
				if (seen.contrast !== null) measured.push({ words: seen.contrast.slice(0, 3), marks: seen.contrast.slice(3), close: seen.close });
				check(`${name}: only the mark of a wait turns`, seen.turning === (entry.kind === "wait" ? "guide-turn" : "none"), seen.turning);
			}
			if (shot.name === "install.check") check(`${name}: a page opened in the middle shows the present step alone, with the steps before it as done`, seen.sections.join() === "step-install" && seen.done === 3, seen);
			writeFileSync(join(out, `${name}.png`), Buffer.from((await page<{ data: string }>("Page.captureScreenshot", { format: "png" })).data, "base64"));
			if (shot.closed) {
				await open(`http://127.0.0.1:${first + STATES.indexOf(shot.from)}/`);
				await read(until(`document.documentElement.dataset.guide === ${JSON.stringify(shot.id)} && ${guide}`));
				await read(SETTLED);
				check(`${name}: a closed guide stays away after the page is loaded again`, (await read<Seen>(LOOK_AT)).shown === false, null);
			}
			if (shot.name === "install.download" && at === 0) {
				await page("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: look.scheme }, { name: "prefers-reduced-motion", value: "reduce" }] });
				check(`${name}: with less motion asked for, nothing turns`, (await read<Seen>(LOOK_AT)).turning === "none", null);
				await page("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: look.scheme }] });
			}
			if (shot.name === "install.download") measures.push(await focusByTab(name));
		};
		// A picture that cannot be taken is a failed check, and the others are taken all the same.
		for (const shot of SHOTS) await take(shot).catch((error: unknown) => check(`${tag}-${shot.name}: the picture was taken`, false, String(error).slice(0, 300)));
		const lowest = (values: (number | null)[]) => Math.min(...values.filter((value): value is number => value !== null));
		const button = measured.find((one) => one.close !== null)?.close ?? null;
		measures.push(`- ${tag}: the lowest contrast of the bubble's words against the bubble is ${lowest(measured.flatMap((one) => one.words))}:1, of its mark and its close button ${lowest(measured.flatMap((one) => one.marks))}:1`
			+ (button === null ? "" : `; the close button is ${Math.round(button.right - button.left)} by ${Math.round(button.bottom - button.top)} px`));
		preview.kill();
		await preview.exited;
		await sheets(tag, look.width > 640 ? { columns: 2, rows: 3, cell: 720 } : { columns: 6, rows: 2, cell: 256 }).catch((error: unknown) => check(`${tag}: the sheets were made`, false, String(error).slice(0, 300)));
		console.log(`SHOTS_LOOK ${tag} pictures=${SHOTS.length}`);
	}
} finally {
	const failed = checks.filter((line) => line.startsWith("- [FAIL]")).length;
	writeFileSync(join(out, "shots.txt"), [
		"# pictures of the installer page with its guide",
		"# browser: a headless Chrome started by test/preview/installer-shots.ts with a fresh temporary profile and --mute-audio, because the pictures need fixed widths and both looks",
		"# page: the real setup page server (src/cli/onboarding-server.ts) with a fake engine install, through test/preview/installer-server.ts",
		`# result: checks=${checks.length} failed=${failed} pictures=${SHOTS.length} for each of ${LOOKS.length} looks, at ${new Date().toISOString()}`,
		"", ...checks, "",
		"# the words of the page that the bubble lies over (no check: the list says what the bubble keeps clear, and it keeps off every control)", ...notes, "",
		"# measured for the accessibility table of the report (no check here: the report says what passes)", ...measures, "",
	].join("\n"));
	console.log(`SHOTS_RESULT checks=${checks.length} failed=${failed}`);
	socket.close();
	cleanup();
	await chrome.exited;
	console.log("SHOTS_CLEANED");
}
process.exit(checks.some((line) => line.startsWith("- [FAIL]")) || checks.length === 0 ? 1 : 0);
