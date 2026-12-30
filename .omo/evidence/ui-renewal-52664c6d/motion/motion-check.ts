// Work 52664c6d, opening and closing: every part that glides, looked at in a real browser.
//   bun motion-check.ts <copy of the page> [folder for pictures, or -] [a pattern of the parts to run, or -] [light or dark]
// A copy is a folder with web/ and test/preview/ of this branch. A move is a CSS transition; the check holds it with the Web
// Animations API, puts it at its start, its middle and its end, and reads the page there. A move that the browser does not
// hand over (the inside of a <details>) is read at the page's own frames: from each height on the way and the time of its
// frame follows how long the whole move takes along the rule's curve. Nothing waits for a time.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { browser, preview, TOOLS } from "./cdp.ts";

const [copy, folder, parts, theme = "light"] = process.argv.slice(2);
const pattern = parts && parts !== "-" ? parts : undefined;
if (!copy) throw new Error("usage: bun motion-check.ts <copy of the page> [folder for pictures, or -] [pattern, or -] [light or dark]");
const shots = folder && folder !== "-" ? folder : null;
if (shots) mkdirSync(shots, { recursive: true });
const wanted = (name: string) => pattern === undefined || new RegExp(`^(${pattern})`).test(name);

const OPEN = 240, CLOSE = 180, EASE = "cubic-bezier(0, 0, 0.58, 1)";
const server = await preview(copy);
const chrome = await browser();
let failed = 0, passed = 0;
const say = (name: string, ok: boolean, more: unknown = "") => { if (ok) passed++; else failed++; console.log(`MOTION ${ok ? "ok  " : "FAIL"} ${name}${more === "" ? "" : ` ${typeof more === "string" ? more : JSON.stringify(more)}`}`); };
const { run, page } = chrome;
// The page's own socket, so a check can let a message of the gateway arrive.
await page("Page.addScriptToEvaluateOnNewDocument", { source: `window.__sockets = []; { const Own = window.WebSocket; window.WebSocket = class extends Own { constructor(...a) { super(...a); window.__sockets.push(this); } }; }` });
const ARRIVES = `window.arrives = (type, data) => window.__sockets.at(-1).dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ v: 1, id: "c" + Math.random(), ts: new Date().toISOString(), conv: "main", type, data }) }));`;
const TURNED = `window.turned = async (el, open, close) => { const at = () => Math.round(el.getBoundingClientRect().height * 10) / 10; const rest = at(); open(); let stood = rest; for (let i = 0; i < 120 && stood <= rest + 1; i++) { await mv.frames(1); stood = at(); } close(); const after = []; for (let i = 0; i < 120; i++) { await mv.frames(1); after.push(at()); if (after.at(-1) === rest) break; } return { rest, stood, after }; };`;
/** The height of an element at each frame while something is done to it: where it began and ended, in how many steps, and its way as pairs of the time since the move began and the height then. */
const TIMED = `window.timed = async (el, act) => { const at = () => el.getBoundingClientRect().height, clock = () => document.timeline.currentTime; const seen = [[clock(), at()]]; act(); seen.push([clock(), at()]); for (let i = 0; i < 30; i++) { await mv.frames(1); seen.push([clock(), at()]); } const changes = seen.filter((s, i) => i > 0 && Math.abs(s[1] - seen[i - 1][1]) > 0.01); const began = seen.findLast((s) => Math.abs(s[1] - seen[0][1]) < 0.01)[0]; return { from: seen[0][1], to: seen.at(-1)[1], steps: changes.length, way: seen.filter((s) => s[0] > began).map((s) => [Math.round((s[0] - began) * 10) / 10, s[1]]) }; };`;

/** Opens the page and waits until it has drawn its chat and its side column. */
async function load(width: number, height: number, more = "") {
	await chrome.size(width, height);
	await page("Page.navigate", { url: `http://127.0.0.1:${server.port}/?lang=en&theme=${theme}&work=trouble${more}` });
	await run(`new Promise((ok) => { const look = () => { if (document.querySelectorAll("#messages .msg").length > 1 && document.querySelector("#usage button") && window.__sockets.length) { watch.disconnect(); ok(); } }; const watch = new MutationObserver(look); watch.observe(document, { subtree: true, childList: true }); look(); })`);
	await run(TOOLS + ARRIVES + TIMED + TURNED);
	await run("mv.frames(2)");
}

async function shot(name: string) {
	if (!shots) return;
	const { data } = await page("Page.captureScreenshot", { format: "jpeg", quality: 82 });
	await Bun.write(join(shots, `${name.replaceAll(" ", "-")}.jpg`), Buffer.from(data, "base64"));
}

interface Part {
	readonly name: string;
	/** The element that glides, as an expression of the page. */
	readonly el: string;
	readonly open: string;
	readonly close: string;
	/** The properties that carry the pace, as the browser names them; the others of a move only switch at its start or its end. */
	readonly paced: readonly string[];
	/** How a closed part is gone: it has no box (the default), it is no part of what the page draws, or it is one line again. */
	readonly closed?: "skipped" | "line";
	/** The part that takes no press while it closes, when that is not the element itself; "" when the part is one control that stays. */
	readonly leaving?: string;
	/** What the page has to show before the part can open. */
	readonly before?: string;
}

/** The share of its time at which cubic-bezier(0, 0, 0.58, 1) has brought a move this share of its way. */
function timeOf(share: number): number {
	let low = 0, high = 1;
	for (let turn = 0; turn < 40; turn++) {
		const s = (low + high) / 2;
		if (3 * s * s - 2 * s * s * s < share) low = s;
		else high = s;
	}
	const s = (low + high) / 2;
	return 3 * 0.58 * s * s * (1 - s) + s * s * s;
}

type Move = { property: string; ms: number; ease: string };
const paceOf = (moves: Move[], paced: readonly string[]) => moves.filter((move) => paced.includes(move.property)).map((move) => `${move.property} ${Math.round(move.ms * 10) / 10} ${move.ease}`);
const inPace = (moves: Move[], part: Part, ms: number) => paceOf(moves, part.paced).length === part.paced.length && paceOf(moves, part.paced).every((line) => line.endsWith(` ${ms} ${EASE}`));

/** One part through its opening, its closing, a press on the way, and the end of both. */
async function walk(part: Part) {
	const el = part.el, leaving = part.leaving ?? el;
	const look = () => run(`mv.look(${el})`);
	if (part.before) await run(`(async () => { ${part.before}; await mv.frames(3); })()`);
	await run("mv.end()");
	const rest = await look();
	const gone = (seen: any) => (part.closed === "skipped" ? seen.skipped === "hidden" && seen.visibility === "hidden" : part.closed === "line" ? Math.abs(seen.height - rest.height) < 0.5 : seen.display === "none" || seen.height === 0);
	// Opening: the pace, and the picture at the start, the middle and the end.
	await run(part.open);
	const opening: Move[] = await run(`(mv.hold(), mv.said(${el}))`);
	say(`${part.name}: opens in ${OPEN}ms and slows down as the rule says`, inPace(opening, part, OPEN), paceOf(opening, part.paced));
	const way: Record<string, any> = {};
	for (const [share, word] of [[0, "start"], [0.5, "middle"], [1, "end"]] as const) {
		await run(`mv.at(${share})`);
		await run("mv.frames(2)");
		way[word] = await look();
		await shot(`${part.name}-open-${word}`);
	}
	say(`${part.name}: an opening part takes a press from its first moment`, way.start.press !== "none" && way.start.reach !== "inert" && way.start.visibility === "visible" && way.start.skipped === "visible", { press: way.start.press, reach: way.start.reach, visibility: way.start.visibility, skipped: way.start.skipped });
	await run("mv.end()");
	const open = await look();
	say(`${part.name}: nothing of it is drawn again once it is open`, (await run("mv.left()")).length === 0 && open.will === "auto", await run("mv.left()"));
	// Closing.
	await run(part.close);
	const closing: Move[] = await run(`(mv.hold(), mv.said(${el}))`);
	say(`${part.name}: closes in ${CLOSE}ms and slows down as the rule says`, inPace(closing, part, CLOSE), paceOf(closing, part.paced));
	for (const [share, word] of [[0, "start"], [0.5, "middle"], [1, "end"]] as const) {
		await run(`mv.at(${share})`);
		await run("mv.frames(2)");
		way[`close ${word}`] = await run(`mv.look(${leaving || el})`);
		await shot(`${part.name}-close-${word}`);
	}
	if (leaving !== "") {
		const first = way["close start"];
		const pressed = await run(`(() => { const part = ${leaving}, hit = mv.under(part); return hit !== null && (hit === part || part.contains(hit)); })()`);
		const reached = await run(`(() => { const part = ${leaving}; const control = part.matches("button, summary, [tabindex]") ? part : part.querySelector("button, textarea, input, select, a[href], summary, [tabindex]"); if (!control) return "no control"; const before = document.activeElement; control.focus(); const got = document.activeElement === control; before?.focus?.(); return got; })()`);
		say(`${part.name}: a closing part still shows, and takes no press and no key`, first.display !== "none" && first.skipped !== "hidden" && first.visibility === "visible" && first.press === "none" && first.reach === "inert" && pressed === false && reached !== true, { display: first.display, skipped: first.skipped, visibility: first.visibility, press: first.press, reach: first.reach, pressed, reached });
	}
	await run("mv.end()");
	const closed = await run(`mv.look(${part.closed === "skipped" ? leaving : el})`);
	say(`${part.name}: a closed part is gone and nothing of it is drawn again`, gone(closed) && (await run("mv.left()")).length === 0, { display: closed.display, skipped: closed.skipped, visibility: closed.visibility, height: closed.height, left: await run("mv.left()") });
	// A second press on the way: the part turns back from where it stands, in less than the whole time.
	if (part.paced.includes("height")) {
		// A height is read in the page's own time: pressed again at the first frame that shows the part on its way, it goes back from there and never jumps.
		const live = await run(`turned(${el}, () => { ${part.open}; }, () => { ${part.close}; })`);
		say(`${part.name}: a second press on the way turns it back from where it stands`, live.stood > live.rest + 1 && live.stood < open.height - 1 && live.after.every((height: number, i: number) => height <= (i === 0 ? live.stood : live.after[i - 1]) + 0.5) && live.after.at(-1) === live.rest, { full: open.height, ...live });
	} else {
		await run(part.open);
		await run("mv.hold(); mv.at(0.5); mv.frames(2)");
		const stood = await look();
		await run(part.close);
		const back: Move[] = await run(`(mv.hold(), mv.said(${el}))`);
		await run("mv.at(0); mv.frames(2)");
		const from = await look();
		const same = (a: any, b: any) => Math.abs(a.opacity - b.opacity) < 0.02 && a.transform === b.transform && Math.abs(a.left - b.left) < 1;
		say(`${part.name}: a second press on the way turns it back from where it stands`, same(stood, from) && paceOf(back, part.paced).length > 0 && back.filter((move) => part.paced.includes(move.property)).every((move) => move.ms < CLOSE), { stood: [stood.opacity, stood.transform, stood.left], from: [from.opacity, from.transform, from.left], back: paceOf(back, part.paced) });
	}
	await run("mv.end()");
	return way;
}

/** With the low-spec switch and with reduced motion a part changes at once: no move starts, and the end is there. */
async function atOnce(part: Part, why: string) {
	if (part.before) await run(`(async () => { ${part.before}; await mv.frames(3); })()`);
	const rest = await run(`mv.look(${part.el})`);
	await run(part.open);
	const opened = await run(`({ moves: mv.moves().length, look: mv.look(${part.el}) })`);
	await run(part.close);
	const closed = await run(`({ moves: mv.moves().length, look: mv.look(${part.closed === "skipped" ? part.leaving ?? part.el : part.el}) })`);
	const gone = part.closed === "skipped" ? closed.look.skipped === "hidden" && closed.look.visibility === "hidden" : part.closed === "line" ? Math.abs(closed.look.height - rest.height) < 0.5 && opened.look.height > rest.height + 10 : closed.look.display === "none" || closed.look.height === 0;
	say(`${part.name}: ${why}, it opens and closes at once`, opened.moves === 0 && closed.moves === 0 && opened.look.opacity === 1 && opened.look.transform === "none" && gone, { opened: opened.moves, closed: closed.moves, display: closed.look.display, skipped: closed.look.skipped, height: [rest.height, opened.look.height, closed.look.height] });
}

const id = (name: string) => `document.getElementById(${JSON.stringify(name)})`;
const press = (name: string) => `${id(name)}.click()`;
const type = (text: string) => `(() => { const box = ${id("input")}; box.value = ${JSON.stringify(text)}; box.dispatchEvent(new Event("input", { bubbles: true })); })()`;
const LONG = `arrives("message.user", { text: ${JSON.stringify(Array.from({ length: 6 }, (_, line) => `Line ${line + 1} of a long message that the user sent, with enough words to fill a row of the chat.`).join("\n"))} })`;
const pane = (name: string) => `if (${id("settings")}.hidden) ${press("toggle-settings")}; document.querySelector('[data-show-pane="${name}"]').click()`;
const OVER: Part[] = [
	{ name: "head menu", el: id("head-menu"), open: press("head-more"), close: press("head-more"), paced: ["opacity", "transform"] },
	{ name: "clip menu", el: id("attach-menu"), open: press("attach-open"), close: press("attach-open"), paced: ["opacity", "transform"] },
	{ name: "slash menu", el: id("slash-menu"), open: type("/"), close: type(""), paced: ["opacity", "transform"] },
	{ name: "memo", el: id("memo"), open: press("toggle-memo"), close: press("toggle-memo"), paced: ["opacity", "transform"] },
	{ name: "new session dialog", el: id("force-dialog"), open: `${id("force-dialog")}.showModal()`, close: `${id("force-dialog")}.close()`, paced: ["opacity", "transform"] },
	{ name: "event log", el: id("dev"), open: press("toggle-dev"), close: press("toggle-dev"), paced: ["transform"], closed: "skipped" },
	{ name: "last sent", el: id("last-sent"), open: press("last-sent"), close: press("last-sent"), paced: ["height"], closed: "line", leaving: "", before: LONG },
];
const FOLDS = ["height", "opacity", "padding-bottom", "padding-top", "margin-top"];
const SETTINGS: Part[] = [
	{ name: "manual", el: id("manual"), open: press("manual-open"), close: press("manual-close"), paced: ["opacity"], before: pane("display") },
	{ name: "removal question", el: id("security-allowed-confirm"), open: `${id("security-allowed-confirm")}.hidden = false`, close: `${id("security-allowed-confirm")}.hidden = true`, paced: FOLDS, before: pane("security") },
	{ name: "font question", el: id("font-confirm"), open: `${id("font-confirm")}.hidden = false`, close: `${id("font-confirm")}.hidden = true`, paced: FOLDS, before: `${pane("display")}; ${id("font-confirm-text")}.textContent = "The font is taken out of the list."` },
	{ name: "cleanup log", el: id("gc-audit-list"), open: `${id("gc-audit-list")}.hidden = false`, close: `${id("gc-audit-list")}.hidden = true`, paced: FOLDS, before: `${pane("update")}; ${id("gc-audit-list")}.replaceChildren(...["one", "two", "three"].map((text) => Object.assign(document.createElement("li"), { textContent: "A line of the log, " + text })))` },
];
const FOLD = `document.querySelector(".usage-fold").click()`, UNFOLD = `document.querySelector(".strip-unfold").click()`;
const COLUMN: Part = { name: "side column", el: id("insight"), open: UNFOLD, close: FOLD, paced: ["transform"], leaving: id("insight-body"), closed: "skipped" };
const FILL = `(() => { for (let i = 0; i < 14; i++) { arrives("message.user", { text: "Question " + i + " with enough words to stand on more than one line when the chat is narrow, and on one line when it is wide." }); arrives("message.final", { itemId: "f" + i, text: ("A sentence of the answer that is long enough to wrap again when the width of the chat changes. ").repeat(9) }); } })()`;

try {
	if (wanted("side column")) {
		await load(1440, 900);
		const facts = "({ chat: document.getElementById('messages').clientWidth, edge: Math.round(document.getElementById('insight').getBoundingClientRect().left), fold: Math.round(document.querySelector('.usage-fold').getBoundingClientRect().right), word: Math.round(document.querySelector('#usage .usage-title').getBoundingClientRect().left), unfold: Math.round(document.querySelector('.strip-unfold').getBoundingClientRect().left) })";
		const open = await run(facts);
		await run(FOLD);
		const focused = await run(`document.activeElement === document.querySelector(".strip-unfold")`);
		await run("mv.hold()");
		const first = await run(`({ ...${facts}, strip: mv.look(${id("insight-strip")}) })`);
		await run("mv.at(0.5); mv.frames(2)");
		const middle = await run(`({ ...${facts}, fades: [mv.look(${id("insight")}).opacity, mv.look(${id("insight-body")}).opacity, mv.look(${id("insight-strip")}).opacity], pressed: (() => { const button = document.querySelector(".strip-unfold"), hit = mv.under(button); return hit !== null && button.contains(hit); })() })`);
		await run("mv.end()");
		const folded = await run(facts);
		say("side column: the chat has its final width from the first moment, so its text is laid out once", first.chat === folded.chat && middle.chat === folded.chat && folded.chat - open.chat === 344, { open: open.chat, first: first.chat, middle: middle.chat, folded: folded.chat });
		say("side column: only its left edge moves; what it holds, the fold button and the unfold button stand still", first.edge === open.edge && middle.edge > open.edge && middle.edge < folded.edge && folded.edge === open.edge + 344 && first.word === open.word && middle.word === open.word && first.fold === open.fold && middle.fold === open.fold && first.unfold === folded.unfold && middle.unfold === folded.unfold, { edge: [open.edge, first.edge, middle.edge, folded.edge], word: [open.word, first.word, middle.word], fold: [open.fold, first.fold, middle.fold], unfold: [first.unfold, middle.unfold, folded.unfold] });
		say("side column: the strip that comes takes the focus at once, and a press where its window has come", focused === true && first.strip.press !== "none" && first.strip.reach !== "inert" && first.strip.visibility === "visible" && first.strip.skipped === "visible" && middle.pressed === true, { focused, press: first.strip.press, reach: first.strip.reach, visibility: first.strip.visibility, skipped: first.strip.skipped, pressedHalfWay: middle.pressed });
		say("side column: nothing of it fades, so the dark drawing is never a grey band on a light page", middle.fades.every((opacity: number) => opacity === 1), middle.fades);
		// The folded box and the closed event log stand beyond the page's right edge: nothing can scroll the page to them.
		const pulled = await run(`(() => { const app = document.querySelector(".app"), page = document.scrollingElement; app.scrollLeft = 200; page.scrollLeft = 200; window.scrollTo(200, 0); const seen = { frame: app.scrollLeft, page: page.scrollLeft, window: window.scrollX, wider: page.scrollWidth - page.clientWidth }; app.scrollLeft = 0; page.scrollLeft = 0; window.scrollTo(0, 0); return seen; })()`);
		say("side column: the page cannot be scrolled sideways to what stands beyond its right edge", pulled.frame === 0 && pulled.page === 0 && pulled.window === 0 && pulled.wider === 0, pulled);
		await run(UNFOLD);
		say("side column: the column that comes takes the focus at once", await run(`${id("insight-body")}.contains(document.activeElement)`));
		await run(`mv.end(); ${FOLD}; mv.end()`);
		// The strip is gone, or whole, after a quarter of the way; before, pieces of it stood beside the column until the end.
		for (const [word, press, ms, cut] of [["opens", UNFOLD, 62, "inset(0px 0px 0px 100%)"], ["closes", FOLD, 47, "inset(0px)"]] as const) {
			await run(press);
			const seen = await run(`(() => { for (const move of document.getAnimations()) if (move instanceof CSSTransition) { move.pause(); move.currentTime = ${ms}; } return { cut: getComputedStyle(${id("insight-strip")}).clipPath, edge: Math.round(${id("insight")}.getBoundingClientRect().left) }; })()`);
			say(`side column: when it ${word}, no piece of the strip is left beside it after a quarter of the way`, seen.cut === cut && seen.edge > open.edge && seen.edge < folded.edge, seen);
			await run("mv.end()");
		}
		const way = await walk(COLUMN);
		say("side column: at rest it stands where it stood before it could glide", way.end.left === open.edge && way.end.width === 416, { left: way.end.left, width: way.end.width });
	}
	if (wanted("chat list")) {
		// The list of the chat while the column opens and closes: at its end it stays at its end, and scrolled up it keeps the message that is read.
		// These lines hold for a page that changes at once as well, so they can be read on the page before the change.
		await load(1440, 900);
		await run(FILL);
		await run("mv.frames(4)");
		const list = id("messages");
		for (const [word, press] of [["closes", FOLD], ["opens", UNFOLD]] as const) {
			await run(`(async () => { ${list}.scrollTop = ${list}.scrollHeight; await mv.frames(4); })()`);
			const before = await run(`${list}.scrollHeight - ${list}.scrollTop - ${list}.clientHeight`);
			await run(press);
			await run("mv.go()");
			await run("mv.frames(4)");
			const after = await run(`({ fromEnd: ${list}.scrollHeight - ${list}.scrollTop - ${list}.clientHeight, room: ${list}.scrollHeight - ${list}.clientHeight })`);
			say(`chat list: at its end it stays at its end while the column ${word}`, before < 2 && after.fromEnd < 2 && after.room > 400, { before, after });
		}
		for (const [word, press] of [["closes", FOLD], ["opens", UNFOLD]] as const) {
			// The message that is read: the row that lies across the upper edge of the list.
			await run(`(async () => { ${list}.scrollTop = Math.round((${list}.scrollHeight - ${list}.clientHeight) / 2); await mv.frames(4); const edge = ${list}.getBoundingClientRect().top; window.__read = [...${list}.querySelectorAll(".msg")].find((row) => row.getBoundingClientRect().bottom > edge + 1); })()`);
			const before = await run(`Math.round(window.__read.getBoundingClientRect().top - ${list}.getBoundingClientRect().top)`);
			await run(press);
			await run("mv.go()");
			await run("mv.frames(4)");
			const after = await run(`({ top: Math.round(window.__read.getBoundingClientRect().top - ${list}.getBoundingClientRect().top), fromEnd: ${list}.scrollHeight - ${list}.scrollTop - ${list}.clientHeight })`);
			say(`chat list: scrolled up it keeps the message that is read in its place while the column ${word}`, Math.abs(after.top - before) <= 1 && after.fromEnd > 100, { before, after });
		}
	}
	for (const part of OVER) if (wanted(part.name)) { await load(1440, 900); await walk(part); }
	if (SETTINGS.some((part) => wanted(part.name))) {
		await load(1440, 900);
		for (const part of SETTINGS) if (wanted(part.name)) await walk(part);
	}
	if (wanted("agents")) {
		await load(1440, 900);
		await run(press("toggle-agents"));
		const opens = await run(`!${id("agents")}.hidden`);
		await run(`mv.end(); if (!${id("agents")}.hidden) ${press("agents-close")}; mv.end()`);
		if (opens) await walk({ name: "agents", el: id("agents"), open: press("toggle-agents"), close: press("agents-close"), paced: ["opacity"] });
		else console.log("MOTION note agents: the layer does not open in the preview");
	}
	if (wanted("fold-out")) {
		// What a <details> holds is the browser's own part, and its move is not handed over: it is read frame by frame.
		for (const [why, more, media] of [["", "", null], ["with the low-spec switch", "&lite=1", null], ["with reduced motion", "", "reduce"]] as const) {
			if (media) await page("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: media }] });
			await load(1440, 900, more);
			await run(`${press("toggle-dev")}; mv.end()`);
			await run(`mv.frames(2); window.__row = document.querySelector("#dev-log details")`);
			const row = "window.__row", toggle = `() => ${row}.querySelector("summary").click()`;
			if (!(await run(`${row} !== null`))) { say("fold-out: the event log has a row to open", false); continue; }
			const opened = await run(`timed(${row}, ${toggle})`);
			const leaving = await run(`(async () => { (${toggle})(); const held = ${row}.lastElementChild, s = getComputedStyle(held); const seen = { press: s.pointerEvents, reach: s.interactivity, height: ${row}.getBoundingClientRect().height }; await mv.frames(40); return seen; })()`);
			const reopened = await run(`timed(${row}, ${toggle})`);
			const closed = await run(`timed(${row}, ${toggle})`);
			if (why) say(`fold-out: ${why}, it opens and closes at once`, opened.steps === 1 && closed.steps === 1 && opened.to > opened.from + 20 && closed.to === opened.from, { opened: [opened.from, opened.to, opened.steps], closed: [closed.from, closed.to, closed.steps] });
			else {
				// The share of its way that a height stands for, and the share of the time at which the rule's curve reaches it: the whole time follows.
				const whole = (seen: { from: number; to: number; way: [number, number][] }) => seen.way.map(([ms, height]) => ({ ms, share: (height - seen.from) / (seen.to - seen.from) })).filter(({ share }) => share > 0.02 && share < 0.98).map(({ ms, share }) => Math.round(ms / timeOf(share)));
				const opens = whole(opened), closes = whole(closed);
				say(`fold-out: opens in ${OPEN}ms along the rule's curve`, opened.to > opened.from + 20 && opens.length > 0 && opens.every((ms) => Math.abs(ms - OPEN) <= 10), { opens, way: opened.way });
				say(`fold-out: closes in ${CLOSE}ms along the rule's curve, to where it began`, closed.to === opened.from && closed.from === reopened.to && closes.length > 0 && closes.every((ms) => Math.abs(ms - CLOSE) <= 10), { closes, way: closed.way });
				say("fold-out: what it holds still shows while it closes, and takes no press and no key", leaving.press === "none" && leaving.reach === "inert" && leaving.height > opened.from + 20, leaving);
				const live = await run(`turned(${row}, ${toggle}, ${toggle})`);
				say("fold-out: a second press on the way turns it back from where it stands", live.stood > live.rest + 1 && live.stood < opened.to - 1 && live.after.every((height: number, i: number) => height <= (i === 0 ? live.stood : live.after[i - 1]) + 0.5) && live.after.at(-1) === live.rest, { full: opened.to, ...live });
				// At rest an open row keeps the room it had before it could glide: 6px under what it holds, then the next row.
				const gap = await run(`(async () => { (${toggle})(); await mv.frames(30); const row = ${row}, next = row.nextElementSibling; const held = row.lastElementChild.getBoundingClientRect().bottom; const seen = next ? Math.round((next.getBoundingClientRect().top - held) * 10) / 10 : null; (${toggle})(); await mv.frames(30); return seen; })()`);
				say("fold-out: an open row of the event log stands 6px above the next, as before", gap === 6 || gap === null, { gap });
			}
			if (media) await page("Emulation.setEmulatedMedia", { features: [] });
		}
	}
	if (wanted("over the chat")) {
		await load(900, 800);
		const before = await run(`({ chat: document.getElementById("messages").clientWidth })`);
		const way = await walk({ ...COLUMN, name: "over the chat" });
		const after = await run(`({ chat: document.getElementById("messages").clientWidth })`);
		say("over the chat: the chat keeps its width", before.chat === after.chat && way.end.width === 364, { before, after, width: way.end.width });
	}
	if (wanted("work detail")) {
		await load(390, 844);
		await run(`${press("toggle-status")}; mv.frames(3)`);
		const card = `document.querySelector("#work-slot .ws-opens")`;
		if (await run(`${card} !== null`)) {
			const title = `document.querySelector("#work-detail .work-title")?.textContent`;
			await walk({ name: "work detail", el: id("work-detail"), open: `${card}.dispatchEvent(new MouseEvent("click", { bubbles: true }))`, close: `document.querySelector(".work-detail-close").click()`, paced: ["transform"] });
			// What it shows stays until its picture is gone, whatever the gateway answers meanwhile; the work it would show next is drawn after that.
			await run(`${card}.dispatchEvent(new MouseEvent("click", { bubbles: true })); mv.end()`);
			// The layer has stood for two frames before it is closed, as it has for any hand.
			await run("mv.frames(2)");
			const shown = await run(title);
			await run(`(() => { const layer = ${id("work-detail")}, draw = layer.replaceChildren.bind(layer); window.__draws = []; layer.replaceChildren = (...nodes) => { window.__draws.push(new Error().stack.split("\\n").slice(2, 6).map((line) => line.trim().replace(/^at /, "").replace(/\\(?http[^)]*\\/([\\w.-]+:\\d+):\\d+\\)?/, "$1")).join(" < ")); return draw(...nodes); }; })()`);
			const leaves = await run(`(() => { document.querySelector(".work-detail-close").click(); const moves = ${id("work-detail")}.getAnimations().length; mv.hold(); mv.at(0.5); return moves; })()`);
			await run("mv.frames(6)");
			console.log(`MOTION note work detail: ${leaves} moves began when it closed; drawn meanwhile by ${JSON.stringify(await run("window.__draws"))}`);
			const leaving = await run(`({ title: ${title}, close: document.querySelector(".work-detail-close") !== null, picked: ${id("work-detail")}.hasAttribute("data-picked") })`);
			await run("mv.end()");
			await run("mv.frames(2)");
			const gone = await run(`({ close: document.querySelector(".work-detail-close") !== null, display: getComputedStyle(${id("work-detail")}).display })`);
			say("work detail: a layer that leaves keeps what it shows, and is drawn anew only when it is gone", leaving.title === shown && leaving.close && !leaving.picked && !gone.close && gone.display === "none", { shown, leaving, gone });
			// Leaving the Work screen with the layer open is a change of screens: nothing glides.
			await run(`${card}.dispatchEvent(new MouseEvent("click", { bubbles: true })); mv.end()`);
			await run(`document.querySelector("#conv-list button").click()`);
			const left = await run(`({ moves: mv.moves().length, display: getComputedStyle(${id("work-detail")}).display, page: document.querySelector(".app").dataset.page })`);
			say("work detail: leaving the Work screen is a change of screens, and nothing glides", left.moves === 0 && left.display === "none" && left.page === "chat", left);
		} else say("work detail: the Work screen has a card to open", false);
	}
	if (wanted("screens")) {
		// A change of screens, and a page that loads with its column open, start no move.
		await load(1440, 900);
		const loaded = await run("mv.moves().length");
		await run(press("toggle-settings"));
		const there = await run("mv.moves().length");
		await run(`document.querySelector("#conv-list button").click()`);
		const back = await run(`({ moves: mv.moves().length, column: mv.look(${id("insight")}), body: mv.look(${id("insight-body")}) })`);
		say("screens: a page that loads and a change of screens start no move, and the column is there at once", loaded === 0 && there === 0 && back.moves === 0 && back.column.width === 416 && back.body.opacity === 1 && back.body.transform === "none", { loaded, there, back: back.moves, width: back.column.width });
	}
	// At once: the low-spec switch, and a device that asks for less motion.
	if (wanted("at once")) {
		await load(1440, 900, "&lite=1");
		for (const part of [COLUMN, ...OVER]) await atOnce(part, "with the low-spec switch");
		await page("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
		await load(1440, 900);
		for (const part of [COLUMN, ...OVER]) await atOnce(part, "with reduced motion");
		await page("Emulation.setEmulatedMedia", { features: [] });
	}
	console.log(`MOTION_DONE passed=${passed} failed=${failed} errors=${JSON.stringify(await run("window.__errors ?? []"))}`);
} finally {
	await chrome.close();
	server.child.kill();
	await server.child.exited;
	console.log("MOTION_CLEANED");
}
process.exit(failed === 0 ? 0 : 1);
