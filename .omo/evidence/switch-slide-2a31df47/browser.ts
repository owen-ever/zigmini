// Work 2a31df47, the switches that slide: what the films and the measurements share. Every step is one `aside repl` call: it
// opens a tab of its own in the background, loads the page of the isolated gateway (QA_WEB_URL of qa-host.ts), acts, and closes
// the tab. Aside is the first browser of the order; its REPL gives a page, pictures and scripts in the page, and no more.
//
// A move of 240ms is too short to be caught as it runs, so the page's time is held (window.qa): every move of the page is
// stopped where it is, a new one at its start, and a step goes on by 1/60 of a second for each picture. A film is these
// pictures at 60 a second, which is the true pace; a slow film goes on by a quarter of that for each picture.
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const WEB = process.env.QA_WEB_URL ?? "";
export const CONTROL = process.env.QA_CONTROL ?? "";
if (!WEB || !CONTROL) throw new Error("run as a step of qa-host.ts: QA_WEB_URL and QA_CONTROL are missing");
const ASIDE = Bun.which("aside") ?? join(homedir(), ".local", "bin", "aside");
const FFMPEG = "/opt/homebrew/bin/ffmpeg";

export interface Ran { readonly ok: boolean; readonly lines: string[]; readonly data: { name: string; value: unknown }[]; readonly shots: number; readonly error: string | null; readonly ms: number }

/**
 * Runs `code` in Aside's REPL. A line `SHOT <name> <base64>` becomes the picture <pictures>/<name>.png (.jpg when Aside gives a
 * JPEG), a line `DATA <json>` is collected, and the ids of the tabs the step opened go to tabs.log of the control folder, so a
 * tab that is left can be closed.
 */
export async function repl(code: string, pictures?: string): Promise<Ran> {
	const started = performance.now();
	if (pictures) {
		rmSync(pictures, { recursive: true, force: true });
		mkdirSync(pictures, { recursive: true });
	}
	const child = Bun.spawn([ASIDE, "repl", code], { cwd: CONTROL, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const said = new Response(child.stderr).text();
	const lines: string[] = [], data: Ran["data"] = [];
	let shots = 0, error: string | null = null, rest = "", left: string | null = null;
	const take = (line: string) => {
		if (line.startsWith("SHOT ")) {
			const [, name, picture] = line.split(" ", 3);
			if (pictures && name && picture) writeFileSync(join(pictures, `${name}.${picture.startsWith("iVBOR") ? "png" : "jpg"}`), Buffer.from(picture, "base64"));
			shots++;
		} else if (line.startsWith("DATA ")) data.push(JSON.parse(line.slice(5)));
		else if (line.startsWith("TAB ")) appendFileSync(join(CONTROL, "tabs.log"), `${line.slice(4)}\n`);
		else if (line.startsWith("TAB_LEFT ")) left = line.slice(9);
		else if (line.startsWith("STEP_ERROR ")) error = line.slice(11);
		else if (line.trim()) lines.push(line.slice(0, 400));
	};
	const decoder = new TextDecoder();
	for await (const chunk of child.stdout) {
		const parts = (rest + decoder.decode(chunk, { stream: true })).split("\n");
		rest = parts.pop() ?? "";
		for (const line of parts) take(line);
	}
	if (rest) take(rest);
	const exit = await child.exited;
	if (exit !== 0 && error === null) error = `aside exit ${exit}: ${(await said).trim().split("\n").at(-1) ?? ""}`;
	if (left !== "0" && error === null) error = `the tab of the step is still open: ${left}`;
	return { ok: error === null, lines, data, shots, error, ms: Math.round(performance.now() - started) };
}

/** What a step needs in the page (window.qa): the held time, the place of a knob or a mark, and a press. */
const TOOLS = `(() => { window.qa = (() => {
	/** Every held move, with the time it stood at when the last press came. */
	const held = new Map();
	const ends = (move) => Number.isFinite(move.effect.getComputedTiming().endTime);
	/**
	 * Holds every move that is not held yet: one that ends is new and stands at its start, one that turns for ever stands where it
	 * is. A move that the page took away is let go (a press on the way puts a new move in the place of the old one): to set the
	 * time of the old one again would play it once more, over the new one.
	 */
	const take = () => {
		let fresh = 0;
		const now = document.getAnimations();
		for (const move of [...held.keys()]) if (move.playState === "idle") held.delete(move);
		for (const move of now) { if (held.has(move)) continue; move.pause(); if (ends(move)) move.currentTime = 0; held.set(move, 0); fresh++; }
		return fresh;
	};
	/** The last press is now: a move that is on its way counts from where it stands. */
	const since = () => { for (const move of held.keys()) held.set(move, move.currentTime ?? 0); };
	new MutationObserver(take).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
	take();
	const tick = (ms) => { take(); for (const move of [...held.keys()]) { const end = move.effect.getComputedTiming().endTime, at = (move.currentTime ?? 0) + ms; if (at >= end) { move.finish(); held.delete(move); } else move.currentTime = at; } };
	/** Puts every move at [ms] after the last press. */
	const at = (ms) => { take(); for (const [move, from] of held) if (ends(move)) move.currentTime = Math.min(from + ms, move.effect.getComputedTiming().endTime); };
	const end = () => { for (const move of [...held.keys()]) if (ends(move)) { move.finish(); held.delete(move); } };
	const moves = () => [...held.keys()].filter(ends).map((move) => ({ what: move.transitionProperty ?? "mark", ms: move.effect.getComputedTiming().duration, ease: move.effect.getTiming().easing,
		of: (move.effect.target.id || move.effect.target.className || move.effect.target.tagName) + (move.effect.pseudoElement ?? "") }));
	const round = (value) => Math.round(value * 100) / 100;
	const knob = (el) => { const style = getComputedStyle(el), dot = getComputedStyle(el, "::before"); return { checked: el.getAttribute("aria-checked"), on: Math.round(Number(style.getPropertyValue("--on")) * 1000) / 1000, x: round(new DOMMatrixReadOnly(dot.transform).m41), track: style.backgroundColor, disabled: el.disabled, shown: el.getClientRects().length > 0 }; };
	const mark = (group) => {
		const seg = group.querySelector('[aria-checked="true"], [aria-selected="true"]');
		if (!seg) return null;
		const box = seg.getBoundingClientRect(), own = group.getBoundingClientRect(), dot = getComputedStyle(seg, "::before");
		const left = box.left + parseFloat(dot.left), right = box.right - parseFloat(dot.right);
		return { chosen: seg.textContent.trim(), left: round(left - own.left), right: round(own.right - right), width: round(right - left), height: round(box.height), track: round(own.width), inset: [round(parseFloat(dot.left)), round(parseFloat(dot.right))],
			radius: dot.borderTopLeftRadius, shadow: dot.boxShadow, ground: dot.backgroundColor, ink: [...group.children].map((each) => getComputedStyle(each).color), icons: [...group.querySelectorAll(".i")].map((each) => getComputedStyle(each).color) };
	};
	/** The red ring of a film shows where a press lands. It is the film's own and no part of the page. */
	const ring = document.createElement("div");
	ring.style.cssText = "position:fixed;z-index:2147483647;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;background:rgb(255 72 72 / 0.28);box-shadow:0 0 0 2px rgb(255 72 72 / 0.85);pointer-events:none;display:none";
	document.body.append(ring);
	const point = (el) => { const box = el.getBoundingClientRect(); ring.style.left = (box.left + box.width / 2) + "px"; ring.style.top = (box.top + box.height / 2) + "px"; ring.style.display = "block"; };
	const unpoint = () => { ring.style.display = "none"; };
	const press = (el) => { since(); el.click(); return take(); };
	/** Resolves when the attribute of [el] has another value, with the moves that began then held at their start. */
	const changed = (el, name = "aria-checked") => new Promise((ok, no) => {
		const was = el.getAttribute(name);
		const timer = setTimeout(() => { watch.disconnect(); no(new Error("no change of " + name + " of " + (el.id || el.className))); }, 8000);
		const watch = new MutationObserver(() => { if (el.getAttribute(name) === was) return; watch.disconnect(); clearTimeout(timer); take(); ok(el.getAttribute(name)); });
		watch.observe(el, { attributes: true, attributeFilter: [name] });
	});
	/** A press on a switch that moves when the gateway has answered: what it showed right after the press, and after the answer. */
	const go = (el, name = "aria-checked") => { since(); const told = changed(el, name); el.click(); const atPress = el.getAttribute(name); return told.then((after) => ({ atPress, after })); };
	/** A switch pressed and held at its start, at half of [ms] and at its end, all in one turn of the page: a row that a later answer takes away is still there. */
	const turn = (el, by, ms) => {
		const before = knob(el);
		const sample = (told) => { const out = { before, told, moves: moves(), at: {} }; for (const [name, time] of [["start", 0], ["half", ms / 2], ["end", ms]]) { at(time); out.at[name] = knob(el); } out.same = el.isConnected; return out; };
		return by === "go" ? go(el).then(sample) : sample(press(el));
	};
	/** The same for a choice switch: [to] pressed, and the mark of [group] at the three moments. */
	const choose = (group, to, ms) => {
		const out = { before: mark(group), fresh: press(to), moves: moves(), at: {} };
		for (const [name, time] of [["start", 0], ["half", ms / 2], ["end", ms]]) { at(time); out.at[name] = mark(group); }
		out.same = group.isConnected && to.isConnected;
		return out;
	};
	window.__errors = [];
	addEventListener("error", (event) => window.__errors.push(String(event.message)));
	addEventListener("unhandledrejection", (event) => window.__errors.push(String(event.reason?.message ?? event.reason)));
	return { take, tick, at, end, moves, knob, mark, point, unpoint, press, changed, go, turn, choose };
})(); return true; })()`;

/** The page of a step: its size, its theme, the low-spec switch, and for a slow film how many pictures stand for one of the true pace. */
export interface Look { readonly width: number; readonly height: number; readonly theme: "light" | "dark" | "system"; readonly lite?: boolean; readonly slow?: number }

/** The code that opens a pane of the settings and lets what opens come to rest. */
export const settings = (pane: string) => `
	await run("(() => { document.querySelector('#toggle-settings').click(); document.querySelector('[data-show-pane=${pane}]').click(); return true; })()");
	await pass(40);`;

/** The code that brings a control to the middle of what scrolls. */
export const show = (selector: string) => `
	await run(sel(${JSON.stringify(selector)}) + ".scrollIntoView({ block: 'center' })");
	await pass(2);`;

/**
 * The code of one step: a tab of its own, the page in `look` with its time held, `body`, and the tab closed again. The helpers of
 * `body`: run (a script in the page), sel, data, shot, frames (go on and take a picture each time), pass (go on without pictures),
 * until, press and go (the red ring shows before them and goes with the press), key (a key on the element that has the focus),
 * and TOOLS (window.qa again, after the page was loaded anew).
 */
export function step(look: Look, body: string): string {
	return `
const WEB = ${JSON.stringify(WEB)}, W = ${look.width}, H = ${look.height}, TOOLS = ${JSON.stringify(TOOLS)};
let tab = null, shotNo = 0, mine = [];
const q = (value) => JSON.stringify(value);
const sel = (selector) => "document.querySelector(" + q(selector) + ")";
const run = (expression) => page.evaluate(expression);
const data = (name, value) => console.log("DATA " + JSON.stringify({ name, value }));
const shot = async () => { const buf = await page.screenshot({ type: "png" }); console.log("SHOT " + String(shotNo++).padStart(5, "0") + " " + Buffer.from(buf).toString("base64")); };
const until = (what, expression, timeout = 20000) => run("new Promise((ok, no) => { const seen = () => { try { return Boolean(" + expression + "); } catch { return false; } }; if (seen()) return ok(true); const watch = new MutationObserver(() => { if (seen()) { watch.disconnect(); clearTimeout(timer); ok(true); } }); watch.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); const timer = setTimeout(() => { watch.disconnect(); no(new Error('never seen: ' + " + q(what) + ")); }, " + timeout + "); })");
const K = ${look.slow ?? 1};
const frames = async (count) => { for (let i = 0; i < count * K; i++) { await run("qa.tick(" + (1000 / 60 / K) + ")"); await shot(); } };
const pass = (count) => run("(() => { for (let i = 0; i < " + count + "; i++) qa.tick(1000 / 60); return true; })()");
const press = async (selector, lead = 6) => { await run("qa.point(" + sel(selector) + ")"); await frames(lead); return run("(() => { qa.unpoint(); return qa.press(" + sel(selector) + "); })()"); };
const go = async (selector, lead = 6, name) => { await run("qa.point(" + sel(selector) + ")"); await frames(lead); return run("(() => { qa.unpoint(); return qa.go(" + sel(selector) + (name ? ", " + q(name) : "") + "); })()"); };
const key = (name) => run("(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: " + q(name) + ", bubbles: true, cancelable: true })); return qa.take(); })()");
try {
	// The tab of this step is the new one at the address of the checks' own gateway: other works open tabs in the same browser at the same time.
	const others = new Set((await listBrowserTabs()).map((each) => each.targetId));
	tab = await openTab(WEB + "/api/health");
	mine = (await listBrowserTabs()).filter((each) => !others.has(each.targetId) && each.url.startsWith(WEB)).map((each) => each.targetId);
	console.log("TAB " + JSON.stringify(mine));
	const natural = await run("[innerWidth, innerHeight]");
	await run("(() => { localStorage.setItem('zgw.tour.done', '1'); localStorage.setItem('zgw.clap.enabled', '0'); localStorage.setItem('zgw.theme', '${look.theme}'); localStorage.setItem('zgw.lite', '${look.lite ? "1" : "0"}'); return true; })()");
	const sized = natural[0] !== W || natural[1] !== H;
	if (sized) await page.setViewportSize({ width: W, height: H });
	await page.goto(WEB + "/");
	await until("the connected page", 'document.readyState === "complete" && document.querySelector("#input") && document.querySelector("#conn")?.dataset.state === "connected"');
	await run(TOOLS);
	data("page", await run("({ size: [innerWidth, innerHeight], theme: document.documentElement.dataset.theme ?? 'system', lite: document.documentElement.hasAttribute('data-lite'), hidden: document.hidden, agent: navigator.userAgent.match(/Chrome\\\\/[\\\\d.]+/)?.[0], pace: getComputedStyle(document.documentElement).getPropertyValue('--move-open') })"));
${body}
	data("errors of the page", await run("window.__errors"));
	if (sized) {
		// The tab gets the size it had before it is closed.
		await page.setViewportSize({ width: natural[0], height: natural[1] });
		const back = await run("[innerWidth, innerHeight]");
		data("the tab's own size is back", { natural, back, same: back[0] === natural[0] && back[1] === natural[1] });
	}
} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify(String(error?.message ?? error) + " | " + String(error?.stack ?? "").split("\\n").slice(0, 5).join(" | ")));
} finally {
	if (tab) await closeTab(tab).catch(() => {});
	// The browser may list a tab for a moment after it is closed.
	let left = mine.length;
	for (let turn = 0; turn < 30 && left > 0; turn++) {
		left = (await listBrowserTabs()).filter((each) => mine.includes(each.targetId)).length;
		if (left > 0) await sleep(100);
	}
	console.log("TAB_LEFT " + left);
}
`;
}

/**
 * Joins the pictures of a folder to a film: H.264, yuv420p, `fps` pictures a second. Aside gives JPEG pictures, which hold the
 * full range of values, and a film of them as they are is "yuvj420p": so their values are brought to the range and the matrix of
 * a film, and the film says that its colours are the screen's (sRGB).
 */
export async function film(pictures: string, target: string, fps = 60): Promise<number> {
	const kind = existsSync(join(pictures, "00000.png")) ? "png" : "jpg";
	const made = Bun.spawn([FFMPEG, "-y", "-loglevel", "error", "-framerate", String(fps), "-i", join(pictures, `%05d.${kind}`),
		"-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2:in_range=full:out_range=limited:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p,setparams=color_primaries=bt709:color_trc=iec61966-2-1",
		"-c:v", "libx264", "-crf", "16", "-movflags", "+faststart", target], { stdout: "inherit", stderr: "inherit" });
	return made.exited;
}
