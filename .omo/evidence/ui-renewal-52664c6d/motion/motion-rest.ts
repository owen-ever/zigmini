// Work 52664c6d, opening and closing: a page at rest stands as it stood before its parts could glide.
//   bun motion-rest.ts <copy before the change> <copy with the change> [folder for pictures]
// A copy is a folder with web/ and test/preview/ of this branch. Each scene is opened the same way in both copies, every
// move is let end, and what shows is compared: every element that is drawn, with its box cut to the window. Left out are
// the pictures that move by themselves (the logo, the work status drawing), the ground of the folded strip, which has the
// colour of the page under it, and what stands half a pixel or less from its old place. Nothing waits for a time: a scene
// stands when two frames in a row show the same.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { browser, preview, TOOLS } from "./cdp.ts";

const [before, after, shots] = process.argv.slice(2);
if (!before || !after) throw new Error("usage: bun motion-rest.ts <copy before> <copy with the change> [folder for pictures]");
if (shots) mkdirSync(shots, { recursive: true });

const REST = `window.restOf = () => { const W = innerWidth, H = innerHeight, out = [], half = (n) => Math.round(n * 2) / 2;
	for (const el of document.body.querySelectorAll("*")) {
		if (el.closest(".ws-graph, .logo, .send-modes, svg, script, style")) continue;
		if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true })) continue;
		const r = el.getBoundingClientRect(), x = Math.max(0, r.left), y = Math.max(0, r.top), w = Math.min(W, r.right) - x, h = Math.min(H, r.bottom) - y;
		if (w <= 0 || h <= 0) continue;
		out.push(el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + [...el.classList].map((name) => "." + name).join("") + " " + [x, y, w, h].map(half).join(" "));
	}
	return out; };
	window.settled = async () => { let last = ""; for (let turn = 0; turn < 90; turn++) { await mv.frames(1); const now = restOf().join("\\n"); if (now === last) break; last = now; } return last.split("\\n"); };
	window.until = (selector) => new Promise((ok) => { let left = 60; const look = () => (document.querySelector(selector) ? ok(true) : left-- > 0 ? requestAnimationFrame(look) : ok(false)); look(); });
	window.arrives = (type, data) => window.__sockets.at(-1).dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ v: 1, id: "r" + Math.random(), ts: new Date().toISOString(), conv: "main", type, data }) }));`;

const click = (id: string) => `document.getElementById(${JSON.stringify(id)}).click();`;
const pane = (name: string) => `${click("toggle-settings")} document.querySelector('[data-show-pane="${name}"]').click();`;
const UNFOLD = `document.querySelector(".strip-unfold").click();`, FOLD = `document.querySelector(".usage-fold").click();`;
const CARD = `await until("#work-slot .ws-opens"); document.querySelector("#work-slot .ws-opens")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));`;
const LOST = `document.getElementById("conn-lost").textContent = "The gateway does not answer.";`;
const LONG = `arrives("message.user", { text: ${JSON.stringify(Array.from({ length: 6 }, (_, line) => `Line ${line + 1} of a long message that the user sent, with enough words to fill a row of the chat.`).join("\n"))} });`;
const LOG = `document.getElementById("gc-audit-list").replaceChildren(...["one", "two", "three"].map((text) => Object.assign(document.createElement("li"), { textContent: "A line of the log, " + text })));`;

interface Scene { readonly name: string; readonly width: number; readonly height: number; readonly more?: string; readonly act?: string; readonly picture?: boolean; readonly meant?: string }
const wide = (name: string, act = "", more = ""): Scene => ({ name, width: 1440, height: 900, act, more });
const SCENES: Scene[] = [
	wide("chat, column open"), wide("chat, column folded", FOLD), wide("chat, Korean", "", "lang=ko&"), wide("chat, dark", "", "theme=dark&"), wide("chat, low-spec", "", "lite=1&"), wide("chat, high-spec", "", "high=1&"),
	wide("event log", click("toggle-dev")), { ...wide("event log, a row open", `${click("toggle-dev")} await until("#dev-log details"); document.querySelector("#dev-log details summary")?.click();`), meant: "the room under the open row belongs to the row now; the next row stands where it stood" },
	wide("last sent, open", `${LONG} await until("#last-sent:not([hidden])"); ${click("last-sent")}`),
	wide("head menu", click("head-more")), wide("clip menu", click("attach-open")), wide("memo", click("toggle-memo")),
	wide("slash menu", `{ const box = document.getElementById("input"); box.value = "/"; box.dispatchEvent(new Event("input", { bubbles: true })); } await until("#slash-menu .slash-item");`),
	wide("inbox", click("toggle-inbox")), wide("inbox, context open", `${click("toggle-inbox")} await until(".inbox-context"); for (const fold of document.querySelectorAll(".inbox-context")) fold.open = true;`),
	wide("work screen", click("toggle-status")), wide("work screen, a work picked", `${click("toggle-status")} ${CARD}`),
	...["display", "voice", "notify", "accounts", "phone", "security", "auto", "update"].map((name) => wide(`settings, ${name}`, `${pane(name)} await until("#accounts-body > *");`)),
	wide("settings, accounts with every fold-out open", `${pane("accounts")} await until("#accounts-body > *"); for (const fold of document.querySelectorAll("#accounts details")) fold.open = true;`),
	wide("settings, font question", `${pane("display")} document.getElementById("font-confirm-text").textContent = "The font is taken out of the list."; document.getElementById("font-confirm").hidden = false;`),
	wide("settings, removal questions", `${pane("security")} document.getElementById("security-allowed-confirm").hidden = false; document.getElementById("security-baseline-confirm").hidden = false;`),
	wide("settings, cleanup log and update question", `${pane("update")} ${LOG} document.getElementById("gc-audit-list").hidden = false; document.getElementById("update-ask").hidden = false;`),
	wide("manual", `${pane("display")} ${click("manual-open")}`), wide("agents", click("toggle-agents")), wide("new session card", `document.getElementById("force-dialog").showModal();`),
	{ name: "1100px, column folded", width: 1100, height: 800 }, { name: "1100px, column open", width: 1100, height: 800, act: UNFOLD }, { name: "1100px, event log", width: 1100, height: 800, act: click("toggle-dev") },
	{ name: "900px, column folded", width: 900, height: 800 }, { name: "900px, column over the chat", width: 900, height: 800, act: UNFOLD }, { name: "900px, event log", width: 900, height: 800, act: click("toggle-dev") },
	{ name: "700px, column folded", width: 700, height: 800 }, { name: "700px, column over the chat", width: 700, height: 800, act: UNFOLD },
	{ name: "900px, connection lost", width: 900, height: 800, act: LOST, picture: true, meant: "the strip begins under the line of the lost connection" },
	{ name: "900px, connection lost, column over the chat", width: 900, height: 800, act: `${LOST} ${UNFOLD}`, picture: true, meant: "the column begins under the line of the lost connection, as every layer does (web/DESIGN.md 5)" },
	{ name: "900px, connection lost, event log", width: 900, height: 800, act: `${LOST} ${click("toggle-dev")}`, meant: "the event log begins under the line of the lost connection" },
	{ name: "phone, chat", width: 390, height: 844 }, { name: "phone, head menu", width: 390, height: 844, act: click("head-more") }, { name: "phone, event log", width: 390, height: 844, act: click("toggle-dev"), picture: true },
	{ name: "phone, work screen", width: 390, height: 844, act: click("toggle-status") }, { name: "phone, detail of a work", width: 390, height: 844, act: `${click("toggle-status")} ${CARD}` },
	{ name: "phone, settings accounts", width: 390, height: 844, act: `${pane("accounts")} await until("#accounts-body > *");` }, { name: "phone, settings update", width: 390, height: 844, act: pane("update") },
	{ name: "short window, column folded", width: 1440, height: 300, act: FOLD },
];

/** Whether two lines tell of the same element at the same place, give or take half a pixel. */
function near(a: string, b: string): boolean {
	const [m, n] = [a.split(" "), b.split(" ")];
	return m.length === n.length && m.every((part, i) => part === n[i] || (i > 0 && Math.abs(Number(part) - Number(n[i])) <= 0.5));
}

const servers = [await preview(before), await preview(after)];
const chrome = await browser();
let same = 0, meant = 0, different = 0;
try {
	const { run, page } = chrome;
	await page("Page.addScriptToEvaluateOnNewDocument", { source: `window.__sockets = []; { const Own = window.WebSocket; window.WebSocket = class extends Own { constructor(...a) { super(...a); window.__sockets.push(this); } }; }` });
	for (const scene of SCENES) {
		const seen: string[][] = [];
		for (const [at, server] of servers.entries()) {
			await chrome.size(scene.width, scene.height);
			await page("Page.navigate", { url: `http://127.0.0.1:${server.port}/?${scene.more ?? ""}lang=en&theme=light&work=trouble` });
			await run(`new Promise((ok) => { const look = () => { if (document.querySelectorAll("#messages .msg").length > 1 && document.querySelector("#usage button") && window.__sockets.length) { watch.disconnect(); ok(); } }; const watch = new MutationObserver(look); watch.observe(document, { subtree: true, childList: true }); look(); })`);
			await run(TOOLS + REST);
			seen.push(await run(`(async () => { await mv.frames(2); ${scene.act ?? ""} await mv.frames(1); await mv.end(); return await settled(); })()`));
			if (shots && scene.picture) {
				const { data } = await page("Page.captureScreenshot", { format: "jpeg", quality: 82 });
				await Bun.write(join(shots, `${scene.name.replaceAll(/[ ,]+/g, "-")}-${at === 0 ? "before" : "new"}.jpg`), Buffer.from(data, "base64"));
			}
		}
		const [old, now] = seen as [string[], string[]];
		const ground = (line: string) => /^div#insight-strip|^div\.strip /.test(line);
		const gone = old.filter((line) => !ground(line) && !now.some((other) => near(line, other))), come = now.filter((line) => !ground(line) && !old.some((other) => near(line, other)));
		if (gone.length === 0 && come.length === 0) { same++; console.log(`REST same      ${scene.name} (${now.length} elements)`); continue; }
		if (scene.meant) meant++; else different++;
		console.log(`REST ${scene.meant ? "meant    " : "DIFFERENT"} ${scene.name}: ${gone.length} only before, ${come.length} only now${scene.meant ? ` - ${scene.meant}` : ""}`);
		for (const line of gone.slice(0, 8)) console.log(`     before ${line}`);
		for (const line of come.slice(0, 8)) console.log(`     now    ${line}`);
	}
	console.log(`REST_DONE scenes=${SCENES.length} same=${same} meant=${meant} different=${different}`);
} finally {
	await chrome.close();
	for (const server of servers) { server.child.kill(); await server.child.exited; }
	console.log("REST_CLEANED");
}
process.exit(different === 0 ? 0 : 1);
