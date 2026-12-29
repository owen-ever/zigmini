// Work 52664c6d, opening and closing: what the side column costs while it opens and closes, and what the page costs at rest.
//   bun motion-measure.ts <copy before the change> <copy with the change> [board: empty (the default) or normal]
// A copy is a folder with web/ and test/preview/ of this branch. Chrome is this script's own, 1440x900 at 2x, with a long chat.
// The board of works is empty by default, so the work status drawing rests and what is measured is the column alone; with a
// board of running works the drawing moves all the time and sets the pace of every frame, before the change as after it.
// Three pages are measured the same way: the page before the change (the column changes at once), the page with the change
// (the chat has its final width at once and the column glides on a transform), and the page before the change with a
// stylesheet that glides the width of the column instead, so the chat is laid out again on every frame.
// Counted over ten openings and ten closings: the frames the page missed (a frame that came later than one and a half
// 60ths of a second counts as the frames it replaced), its longest frame, how often and how long the page was laid out, the
// work of the page's own thread, and the processor time of all processes of this browser. Then the processor time of ten
// seconds after the last move, with the column open, and of ten more with the column folded, where the drawing in it has
// to rest. Those seconds are what is measured; nothing else here waits for a time.
// A headless Chrome may get only a few frames a second (12 in the session of this work), so the frames it missed and its
// longest frame say little about the page; how often and how long the page was laid out does.
import { browser, preview, TOOLS } from "./cdp.ts";

const [before, after, board = "empty"] = process.argv.slice(2);
if (!before || !after) throw new Error("usage: bun motion-measure.ts <copy before> <copy with the change>");

const WIDTH = `.app { transition: grid-template-columns 240ms cubic-bezier(0, 0, 0.58, 1); } .app.insight-folded { transition-duration: 180ms; }`;
const PAGES = [
	{ name: "before: at once", copy: before, css: "" },
	{ name: "new: final width at once, the column glides on a transform", copy: after, css: "" },
	{ name: "compared: the width of the column glides", copy: before, css: WIDTH },
];
const ROUNDS = 10;

/** The processor time of these processes so far, in seconds (ps tells minutes:seconds.hundredths). */
async function cpuOf(pids: number[]): Promise<number> {
	const out = await new Response(Bun.spawn(["ps", "-o", "cputime=", "-p", pids.join(",")], { stdout: "pipe" }).stdout).text();
	return out.trim().split("\n").filter(Boolean).reduce((sum, line) => {
		const [seconds = "0", minutes = "0", hours = "0"] = line.trim().split(":").reverse();
		return sum + Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
	}, 0);
}

const results: object[] = [];
for (const kind of PAGES) {
	const server = await preview(kind.copy);
	const chrome = await browser();
	try {
		const { run, page } = chrome;
		await chrome.size(1440, 900, 2);
		await page("Performance.enable");
		await page("Page.addScriptToEvaluateOnNewDocument", { source: `window.__sockets = []; const Own = window.WebSocket; window.WebSocket = class extends Own { constructor(...a) { super(...a); window.__sockets.push(this); } };` });
		await page("Page.navigate", { url: `http://127.0.0.1:${server.port}/?lang=en&theme=light&work=${board}` });
		await run(`new Promise((ok) => { const look = () => { if (document.querySelectorAll("#messages .msg").length > 1 && document.querySelector("#usage button") && window.__sockets.length) { watch.disconnect(); ok(); } }; const watch = new MutationObserver(look); watch.observe(document, { subtree: true, childList: true }); look(); })`);
		await run(TOOLS);
		if (kind.css) await run(`document.head.append(Object.assign(document.createElement("style"), { textContent: ${JSON.stringify(kind.css)} }))`);
		// A long chat: sixty answers of several paragraphs, as a conversation of a day has them.
		await run(`(() => { let n = 0; const say = (type, data) => window.__sockets.at(-1).dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ v: 1, id: "m" + ++n, ts: new Date().toISOString(), conv: "main", type, data }) }));
			for (let i = 0; i < 60; i++) { say("message.user", { text: "Question " + i + ": what did the work do with the files of this week, and what is left for tomorrow?" }); say("message.final", { itemId: "f" + i, text: ("The work read the notes of the week, sorted them by day and wrote a summary for each. " + "A paragraph of an answer is long enough to stand on several lines, so a chat that changes its width lays every one of them out again. ").repeat(4) + "\\n\\n- one point of a list\\n- another point of the list\\n\\n" + "A last sentence closes the answer. ".repeat(3) }); } })()`);
		await run("mv.frames(30)");
		const rows = await run(`document.querySelectorAll("#messages .msg").length`);
		const metrics = async () => Object.fromEntries((await page("Performance.getMetrics")).metrics.map((m: { name: string; value: number }) => [m.name, m.value]));
		const pids = await chrome.pids();
		// One round: fold, let the move end, stand for a third of a second of frames; unfold the same way.
		const TOGGLE = `(async () => {
			const stamps = []; let on = true; const tick = (at) => { stamps.push(at); if (on) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
			const moved = async () => { await mv.frames(1); await Promise.allSettled(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished)); await mv.frames(20); };
			for (let round = 0; round < ${ROUNDS}; round++) {
				document.querySelector(".usage-fold").click(); await moved();
				document.querySelector(".strip-unfold").click(); await moved();
			}
			on = false; await mv.frames(2);
			const gaps = stamps.slice(1).map((at, i) => at - stamps[i]);
			return { frames: gaps.length, missed: gaps.reduce((sum, gap) => sum + Math.max(0, Math.round(gap / (1000 / 60)) - 1), 0), longest: Math.round(Math.max(...gaps) * 10) / 10, usual: Math.round([...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] * 10) / 10, over: gaps.filter((gap) => gap > 25).length, total: Math.round(stamps.at(-1) - stamps[0]) };
		})()`;
		await run(`(async () => { document.querySelector(".usage-fold").click(); await mv.frames(40); document.querySelector(".strip-unfold").click(); await mv.frames(40); })()`);
		const m0 = await metrics(), c0 = await cpuOf(pids);
		const frames = await run(TOGGLE);
		const m1 = await metrics(), c1 = await cpuOf(pids);
		const end = await run(`({ folded: document.querySelector(".app").classList.contains("insight-folded"), left: mv.left() })`);
		await Bun.sleep(10_000);
		const m2 = await metrics(), c2 = await cpuOf(pids);
		await run(`(async () => { document.querySelector(".usage-fold").click(); await mv.frames(1); await Promise.allSettled(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished)); await mv.frames(20); })()`);
		const m3 = await metrics(), c3 = await cpuOf(pids);
		await Bun.sleep(10_000);
		const m4 = await metrics(), c4 = await cpuOf(pids);
		const ms = (a: Record<string, number>, b: Record<string, number>, name: string) => Math.round((b[name]! - a[name]!) * 1000);
		const result = {
			page: kind.name, board, rows, rounds: ROUNDS, processes: pids.length,
			moving: { ...frames, layouts: m1.LayoutCount - m0.LayoutCount, layoutMs: ms(m0, m1, "LayoutDuration"), styleMs: ms(m0, m1, "RecalcStyleDuration"), threadMs: ms(m0, m1, "TaskDuration"), cpuSeconds: Math.round((c1 - c0) * 100) / 100 },
			rest10s: { threadMs: ms(m1, m2, "TaskDuration"), layouts: m2.LayoutCount - m1.LayoutCount, cpuSeconds: Math.round((c2 - c1) * 100) / 100 },
			restFolded10s: { threadMs: ms(m3, m4, "TaskDuration"), layouts: m4.LayoutCount - m3.LayoutCount, cpuSeconds: Math.round((c4 - c3) * 100) / 100 },
			end,
		};
		results.push(result);
		console.log(`MEASURE ${JSON.stringify(result)}`);
	} finally {
		await chrome.close();
		server.child.kill();
		await server.child.exited;
	}
}
console.log("MEASURE_DONE");
