// Work 52664c6d, opening and closing: short films of the parts that glide, for the operator to look at.
//   bun motion-video.ts <copy of the page> <folder for the films> [a pattern of the films to make] [folder for single pictures]
// Chrome hands over each picture it draws (Page.startScreencast) with the moment it drew it, and ffmpeg joins them with those
// moments. A headless Chrome may get only a few frames a second (12 in the session these films were made in), too few to
// show a move of 240ms. So every move runs at a fifth of its pace while it is filmed, and the film is joined five times
// faster: a move has its true length and about sixty pictures a second. What moves by itself (the logo, the work status
// drawing) is therefore five times slower in a film than on the page.
// With a folder for single pictures every fourth picture of a film is kept there as well, to look at a move one picture at a time.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { browser, preview, TOOLS } from "./cdp.ts";

const [copy, out, pattern, stills = process.env.FILM_STILLS] = process.argv.slice(2);
if (!copy || !out) throw new Error("usage: bun motion-video.ts <copy of the page> <folder for the films> [pattern] [folder for single pictures]");
mkdirSync(out, { recursive: true });
if (stills) mkdirSync(stills, { recursive: true });
const FFMPEG = "/opt/homebrew/bin/ffmpeg";
const SLOW = 5;
const id = (name: string) => `document.getElementById(${JSON.stringify(name)})`;
/** Something is pressed, and the moves it starts go at the film's pace. */
const act = (what: string) => `${what}; mv.slow(${1 / SLOW});`;
const press = (name: string) => act(`${id(name)}.click()`);
/** The page stands for this long in the film, after the moves that still run have ended. */
const stand = (ms = 1000) => `await Promise.allSettled(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished)); await mv.rest(${ms * SLOW});`;
const type = (text: string) => act(`{ const box = ${id("input")}; box.value = ${JSON.stringify(text)}; box.dispatchEvent(new Event("input", { bubbles: true })); }`);
const FOLD = act(`document.querySelector(".usage-fold").click()`), UNFOLD = act(`document.querySelector(".strip-unfold").click()`);
const CARD = act(`document.querySelector("#work-slot .ws-opens").dispatchEvent(new MouseEvent("click", { bubbles: true }))`), BACK = act(`document.querySelector(".work-detail-close").click()`);

interface Film { readonly name: string; readonly width: number; readonly height: number; readonly theme?: "dark"; readonly more?: string; readonly before?: string; readonly steps: string }
const FILMS: Film[] = [
	{ name: "side-column-light-1440", width: 1440, height: 900, steps: `${stand(500)} ${FOLD} ${stand()} ${UNFOLD} ${stand()} ${FOLD} ${stand()} ${UNFOLD} ${stand()}` },
	{ name: "side-column-dark-1440", width: 1440, height: 900, theme: "dark", steps: `${stand(500)} ${FOLD} ${stand()} ${UNFOLD} ${stand()} ${FOLD} ${stand()} ${UNFOLD} ${stand()}` },
	{ name: "side-column-over-chat-900", width: 900, height: 800, steps: `${stand(500)} ${UNFOLD} ${stand()} ${FOLD} ${stand()} ${UNFOLD} ${stand()} ${FOLD} ${stand()}` },
	{ name: "menus-1440", width: 1440, height: 900, steps: `${stand(400)} ${press("head-more")} ${stand(600)} ${press("head-more")} ${stand(400)} ${press("attach-open")} ${stand(600)} ${press("attach-open")} ${stand(400)} ${type("/")} ${stand(600)} ${type("")} ${stand(400)} ${press("toggle-dev")} ${stand(600)} ${press("toggle-dev")} ${stand(500)}` },
	{ name: "memo-1440", width: 1440, height: 900, steps: `${stand(500)} ${press("toggle-memo")} ${stand()} ${press("toggle-memo")} ${stand()} ${press("toggle-memo")} ${stand()} ${press("toggle-memo")} ${stand()}` },
	{ name: "settings-fold-outs-1440", width: 1440, height: 900, before: `${id("toggle-settings")}.click(); document.querySelector('[data-show-pane="update"]').click();`, steps: `${stand(500)} ${press("gc-audit")} ${stand()} ${press("gc-audit")} ${stand()} ${press("manual-open")} ${stand()} ${press("manual-close")} ${stand()}` },
	{ name: "menus-390", width: 390, height: 844, steps: `${stand(500)} ${press("head-more")} ${stand(700)} ${press("head-more")} ${stand(500)} ${press("attach-open")} ${stand(700)} ${press("attach-open")} ${stand(500)} ${type("/")} ${stand(700)} ${type("")} ${stand(600)}` },
	{ name: "work-detail-390", width: 390, height: 844, more: "&work=trouble", before: `${id("toggle-status")}.click();`, steps: `${stand(500)} ${CARD} ${stand(1000)} ${BACK} ${stand()} ${CARD} ${stand(1000)} ${BACK} ${stand()}` },
];

const server = await preview(copy);
const chrome = await browser();
const work = mkdtempSync(join(tmpdir(), "zgw-film-"));
try {
	const { run, page } = chrome;
	let frames: { at: number; data: string }[] = [];
	chrome.on("Page.screencastFrame", (frame) => { frames.push({ at: frame.metadata.timestamp, data: frame.data }); void page("Page.screencastFrameAck", { sessionId: frame.sessionId }); });
	for (const film of FILMS) {
		if (pattern && !new RegExp(pattern).test(film.name)) continue;
		await chrome.size(film.width, film.height);
		await page("Page.navigate", { url: `http://127.0.0.1:${server.port}/?lang=ko&theme=${film.theme ?? "light"}${film.more ?? ""}` });
		await run(`new Promise((ok) => { const look = () => { if (document.querySelectorAll("#messages .msg").length > 1 && document.querySelector("#usage button")) { watch.disconnect(); ok(); } }; const watch = new MutationObserver(look); watch.observe(document, { subtree: true, childList: true }); look(); })`);
		await run(TOOLS);
		if (film.before) await run(`(async () => { ${film.before} await mv.frames(6); })()`);
		frames = [];
		await page("Page.startScreencast", { format: "jpeg", quality: 85, everyNthFrame: 1 });
		await run(`(async () => { ${film.steps} })()`);
		await page("Page.stopScreencast");
		const dir = join(work, film.name);
		mkdirSync(dir);
		const taken = frames;
		const list: string[] = [];
		for (const [index, frame] of taken.entries()) {
			const file = join(dir, `${String(index).padStart(5, "0")}.jpg`);
			await Bun.write(file, Buffer.from(frame.data, "base64"));
			if (stills && index % 4 === 0) await Bun.write(join(stills, `${film.name}-${String(index).padStart(4, "0")}.jpg`), Buffer.from(frame.data, "base64"));
			const next = taken[index + 1];
			list.push(`file '${file}'`, `duration ${(next ? Math.max(0.001, (next.at - frame.at) / SLOW) : 0.4).toFixed(4)}`);
		}
		list.push(`file '${join(dir, `${String(taken.length - 1).padStart(5, "0")}.jpg`)}'`);
		await Bun.write(join(dir, "list.txt"), `${list.join("\n")}\n`);
		const target = join(out, `${film.name}.mp4`);
		const made = Bun.spawn([FFMPEG, "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(dir, "list.txt"), "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-fps_mode", "vfr", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", "20", target], { stdout: "inherit", stderr: "inherit" });
		const code = await made.exited;
		const seconds = taken.length > 1 ? (taken.at(-1)!.at - taken[0]!.at) / SLOW + 0.4 : 0;
		console.log(`FILM ${film.name} pictures=${taken.length} seconds=${seconds.toFixed(1)} a-second=${(taken.length / Math.max(seconds, 0.1)).toFixed(0)} ffmpeg=${code} errors=${JSON.stringify(await run("window.__errors ?? []"))}`);
	}
	console.log("FILM_DONE");
} finally {
	await chrome.close();
	server.child.kill();
	await server.child.exited;
	rmSync(work, { recursive: true, force: true });
	console.log("FILM_CLEANED");
}
