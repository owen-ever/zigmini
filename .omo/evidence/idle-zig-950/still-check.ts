// Bug 950 (work 52664c6d): how often the real page asks for a picture while Zig sleeps in the work status drawing, with the dots of WebGL.
//   bun still-check.ts <copy of the page: web/ and test/preview/> <folder for pictures>
// A tab in the background draws nothing at all, so this opens an owned headless Chrome of its own (motion/cdp.ts) and closes it.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KEEP_SOCKET, serve } from "../ui-renewal-52664c6d/cpu/parts.ts";
import { browser } from "../ui-renewal-52664c6d/motion/cdp.ts";

const [copy, out] = process.argv.slice(2);
if (!copy || !out) throw new Error("usage: bun still-check.ts <copy> <folder for pictures>");
mkdirSync(out, { recursive: true });
const COUNT = "{ window.__asked = window.__drawn = window.__changed = 0; const draw = WebGL2RenderingContext.prototype; for (const name of ['drawArrays', 'drawElements']) { const own = draw[name]; draw[name] = function (...all) { window.__drawn++; return own.apply(this, all); }; } document.addEventListener('DOMContentLoaded', () => new MutationObserver((all) => { window.__changed += all.length; }).observe(document.querySelector('.ws-graph') ?? document.body, { subtree: true, childList: true, attributes: true })); const own = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (run) => { window.__asked++; return own(run); }; }";
/** The gateway tells a new board: how many works run, and whether main answers. */
let rev = 1_000_000;
const board = (works: number, main: "idle" | "running") => `{ const at = new Date().toISOString(), works = Array.from({ length: ${works} }, (_, i) => ({ kind: "work", id: "w" + i, conv: "main", title: "Sort the photos " + (i + 1), state: "running", updatedAt: at, reported: 0 }));
	window.__socket.dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ v: 1, id: "n${++rev}", ts: at, conv: "main", type: "work.status", data: { rev: ${rev}, queued: 0, slots: [...works, ...Array(6 - works.length).fill(null)],
		items: [{ kind: "session", id: "main", conv: "main", title: "main", state: "${main}", updatedAt: at }, ...works] } }) })); }`;
const choose = (spec: string) => `document.querySelector('#spec-choice [data-choice="${spec}"]').click()`;
const [page] = await serve([copy]), chrome = await browser();
const rows: { theme: string; scene: string; framesASecond: number; drawnInFourSeconds: number; changesInFourSeconds: number }[] = [];
try {
	await chrome.size(1440, 900, 1);
	await chrome.page("Page.addScriptToEvaluateOnNewDocument", { source: KEEP_SOCKET + COUNT });
	for (const theme of ["light", "dark"]) {
		await chrome.page("Page.navigate", { url: `http://127.0.0.1:${page!.port}/?lang=ko&decisions=0&work=empty&theme=${theme}&lite=1` });
		await chrome.run('new Promise((ok) => { const see = () => (document.querySelector(".ws-graph.ws-gl canvas") ? ok(true) : setTimeout(see, 50)); see(); })');
		const shot = async (name: string) => {
			const { x, y, width, height } = await chrome.run("(({ x, y, width, height }) => ({ x, y, width, height }))(document.querySelector('.ws-graph').getBoundingClientRect())");
			const { data } = await chrome.page("Page.captureScreenshot", { format: "png", clip: { x, y, width, height, scale: 1 } });
			writeFileSync(join(out, `${theme}-${name}.png`), Buffer.from(data, "base64"));
		};
		// The dots gather and a pose settles before anything is counted.
		const look = async (scene: string, js?: string) => {
			if (js) await chrome.run(`${js}; true`);
			await Bun.sleep(js ? 4000 : 6500);
			await shot(scene.replaceAll(" ", "-"));
			const counted = () => chrome.run("[window.__asked, window.__drawn, window.__changed]") as Promise<number[]>;
			const from = await counted();
			await Bun.sleep(4000);
			const [asked, drawn, changed] = (await counted()).map((value, i) => value - from[i]!);
			rows.push({ theme, scene, framesASecond: Math.round(asked! / 4 * 10) / 10, drawnInFourSeconds: drawn!, changesInFourSeconds: changed! });
		};
		await look("asleep");
		await look("a work runs", board(2, "idle"));
		await look("asleep again", board(0, "idle"));
		await look("main answers", board(0, "running"));
		await look("standard effects", `${board(0, "idle")}; ${choose("basic")}`);
		await look("low-spec again", choose("low"));
	}
	const errors = await chrome.run("window.__errors ?? []");
	writeFileSync(join(out, "result.json"), `${JSON.stringify({ rows, errors }, null, 1)}\n`);
	for (const row of rows) console.log(`STILL ${JSON.stringify(row)}`);
	// Zeros count for nothing if the counters see nothing: in every copy the cards of works change the drawing, and an answer of main draws the dots.
	const blind = rows.filter((row) => (row.scene === "a work runs" && row.changesInFourSeconds === 0) || (row.scene === "main answers" && row.drawnInFourSeconds === 0));
	if (blind.length > 0) throw new Error(`the counters see nothing: ${JSON.stringify(blind)}`);
} finally { await chrome.close(); page!.server.kill(); }
process.exit(0);
