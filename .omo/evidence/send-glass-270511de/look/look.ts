// Work 270511de: pictures and lowest text contrast of the two send buttons on fixed backgrounds at fixed wave moments.
//   bun look.ts <web folder> <label> <output folder> [<mockup folder>]
// With a mockup folder (send-modes-glass.css and .html) the approved code is laid over that web folder, so the mockup and the
// product stand on the same page. Every animation is paused at the same time, so two targets show the same moment.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";

const [rootArg, label, out, mockup] = process.argv.slice(2);
if (!rootArg || !label || !out) throw new Error("usage: bun look.ts <web folder> <label> <output folder> [<mockup folder>]");
const root = realpathSync(rootArg);
mkdirSync(out, { recursive: true });
const MOMENTS = [0, 400, 900, 1500, 2200, 3100, 4300, 5600];
const PICTURES = [0, 1500];
const GROUNDS = { light: ["#ffffff", "#172033"], dark: ["#111827", "#eaf0f8"], app: ["#313338", "#dbdee1"], white: ["#ffffff", "#ffffff"], black: ["#000000", "#000000"], stripes: ["#ffffff", "#000000"] };
const SCALE = 2;

const html = readFileSync(join(root, "index.html"), "utf8");
const start = html.indexOf('<div class="send-modes"');
let block = html.slice(start, html.indexOf("</div>", html.indexOf('class="send-lens"', start)) + 6);
let extra = "";
if (mockup) {
	const mat = readFileSync(join(mockup, "send-modes-glass.html"), "utf8").match(/<span class="mat"[\s\S]*?<\/span>/)![0];
	block = block.replace(/<span class="mat"[\s\S]*?<\/span>/g, () => mat);
	extra = readFileSync(join(mockup, "send-modes-glass.css"), "utf8");
}
const line = "저장 처리는 검증을 통과했습니다. 파일 전달 검증은 남아 있어요. 문서 파일 세 가지를 확인했고 두 가지는 바로 열립니다. ";
const pageHtml = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><link rel="stylesheet" href="/style.css"><style>${extra}</style>
<style>html, body { display: block; margin: 0; background: var(--ground); } #stage { position: relative; width: 390px; height: 220px; overflow: hidden; background: var(--ground); color: var(--ink); font: 14px/1.6 "Apple SD Gothic Neo", sans-serif; }
#words { padding: 10px 16px; } [data-ground="stripes"] #words { visibility: hidden; } [data-ground="stripes"] #stage { background: repeating-linear-gradient(90deg, #fff 0 9px, #000 9px 18px); }
.no-words .send-mode .txt, .no-words .send-mode > svg { visibility: hidden; }</style></head>
<body><div id="stage" class="messages-wrap"><div id="words">${line.repeat(6)}</div>${block}</div><textarea id="input"></textarea><button id="send">Send</button>
<script type="module">
import { bendsBackdrop, mountSendModes } from "/sendmode.js";
const group = document.getElementById("send-modes"), bends = bendsBackdrop(navigator);
group.classList.toggle("refract", bends);
for (const [mode, name] of [["ultra", "울트라 전송"], ["swarm", "스웜 전송"]]) group.querySelector('[data-mode="' + mode + '"] .txt span').textContent = name;
mountSendModes(group, { conv: () => "main", draft: () => "글", blocked: () => false, load() {}, emptied() {}, send() {}, mac: true,
	commands: () => [{ source: "skill", name: "skill:ultrawork" }, { source: "skill", name: "skill:mass-ulw" }],
	lens: bends ? document.getElementById("send-lens-map") : null, input: document.getElementById("input"), sendButton: document.getElementById("send") }).render();
const grounds = ${JSON.stringify(GROUNDS)};
globalThis.ground = (name) => { document.body.dataset.ground = name; for (const [key, value] of [["--ground", grounds[name][0]], ["--ink", grounds[name][1]]]) document.documentElement.style.setProperty(key, value); };
globalThis.moment = (ms) => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = ms; } return document.getAnimations().length; };
globalThis.words = (on) => document.body.classList.toggle("no-words", !on);
const light = (c) => { const v = c.map((x) => (x /= 255) <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
/** The lowest contrast of each piece of text against the pixels that lie under it, from a picture taken without the text. */
globalThis.contrast = async (png, scale) => {
	const image = await createImageBitmap(await (await fetch("data:image/png;base64," + png)).blob());
	const canvas = new OffscreenCanvas(image.width, image.height), ctx = canvas.getContext("2d");
	ctx.drawImage(image, 0, 0);
	const result = {};
	for (const button of group.querySelectorAll(".send-mode")) for (const [part, el] of [["label", button.querySelector(".txt span")], ["shortcut", button.querySelector("kbd")], ["icon", button.querySelector("svg")]]) {
		const box = el.getBoundingClientRect(), ink = getComputedStyle(el).color.match(/[\\d.]+/g).slice(0, 3).map(Number), see = Number(getComputedStyle(el).opacity);
		const data = ctx.getImageData(Math.floor(box.x * scale), Math.floor(box.y * scale), Math.ceil(box.width * scale), Math.ceil(box.height * scale)).data;
		let low = Infinity;
		for (let i = 0; i < data.length; i += 4) {
			const under = [data[i], data[i + 1], data[i + 2]], a = light(ink.map((c, n) => c * see + under[n] * (1 - see))), b = light(under);
			low = Math.min(low, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
		}
		result[button.dataset.mode + " " + part] = Math.round(low * 100) / 100;
	}
	return result;
};
globalThis.ready = true;
</script></body></html>`;
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) {
	const path = new URL(req.url).pathname;
	if (path === "/") return new Response(pageHtml, { headers: { "content-type": "text/html; charset=utf-8" } });
	const file = resolve(root, `.${path}`);
	return file.startsWith(root + sep) ? new Response(Bun.file(file)) : new Response(null, { status: 404 });
}, error: () => new Response(null, { status: 404 }) });
const profile = mkdtempSync(join(tmpdir(), "zgw-send-glass-look-"));
const chrome = Bun.spawn(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--mute-audio", "--no-first-run",
	"--no-default-browser-check", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--remote-debugging-port=0",
	`--user-data-dir=${profile}`, "--window-size=800,600", `--force-device-scale-factor=${SCALE}`, "about:blank"], { env: process.env, stdin: "ignore", stdout: "ignore", stderr: "ignore" });
try {
	const portFile = join(profile, "DevToolsActivePort");
	for (let i = 0; i < 100 && !(await Bun.file(portFile).exists()); i++) await Bun.sleep(100);
	const [port, path] = (await Bun.file(portFile).text()).trim().split("\n");
	const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
	await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
	const waiting = new Map<number, { ok(value: any): void; fail(error: Error): void }>();
	socket.onmessage = (event) => {
		const message = JSON.parse(String(event.data)), wait = waiting.get(message.id);
		if (!wait) return;
		waiting.delete(message.id);
		if (message.error) wait.fail(new Error(message.error.message)); else wait.ok(message.result);
	};
	let id = 0;
	const call = (method: string, params: object = {}, sessionId?: string): Promise<any> => new Promise((ok, fail) => { waiting.set(++id, { ok, fail }); socket.send(JSON.stringify({ id, method, params, sessionId })); });
	const { targetId } = await call("Target.createTarget", { url: `http://127.0.0.1:${server.port}/` });
	const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
	const run = async (expression: string) => {
		const result = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
		if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
		return result.result.value;
	};
	const shot = async (): Promise<string> => {
		await run("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
		return (await call("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 390, height: 220, scale: 1 } }, sessionId)).data;
	};
	for (let i = 0; i < 100 && !(await run("globalThis.ready === true")); i++) await Bun.sleep(100);
	await run("document.fonts.ready.then(() => Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished))).then(() => true)");
	const rows: { ground: string; moment: number; lowest: Record<string, number> }[] = [];
	let animations = 0;
	for (const ground of Object.keys(GROUNDS)) for (const moment of MOMENTS) {
		await run(`ground(${JSON.stringify(ground)}); true`);
		animations = await run(`moment(${moment})`);
		if (PICTURES.includes(moment)) { await run("words(true)"); writeFileSync(join(out, `${label}-${ground}-${moment}.png`), Buffer.from(await shot(), "base64")); }
		await run("words(false)");
		rows.push({ ground, moment, lowest: await run(`contrast(${JSON.stringify(await shot())}, ${SCALE})`) });
	}
	if (mockup) {
		// The same backgrounds without the buttons, at the pixel density of the emulators (420 dpi), for the app's comparison screen.
		for (const ground of ["light", "dark", "app"]) {
			await run(`ground(${JSON.stringify(ground)}); document.getElementById("send-modes").style.display = "none"; true`);
			await run("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
			writeFileSync(join(out, `ground-${ground}.png`), Buffer.from((await call("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 390, height: 220, scale: 2.625 / SCALE } }, sessionId)).data, "base64"));
		}
	}
	// A light follows the pointer and a fourth wave rises under it, so the words are measured again with a real pointer on many places of
	// both buttons, resting and pressed, on the white page (the ground with the lowest values above).
	const underPointer: Record<string, { ratio: number; pressed: boolean; x: number; y: number; moment: number }> = {};
	await run('ground("white"); words(false); true');
	if (!mockup) for (const mode of ["ultra", "swarm"]) {
		const box = await run(`(() => { const b = document.querySelector('[data-mode="${mode}"]').getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; })()`);
		const places = Array.from({ length: 11 }, (_, i) => 10 + i * (box.w - 20) / 10).flatMap((x) => [9, 22].map((y) => ({ x, y, pressed: false })));
		for (const place of [...places, { x: 60, y: 14, pressed: true }, { x: box.w - 24, y: 14, pressed: true }]) {
			const at = { x: Math.round(box.x + place.x), y: Math.round(box.y + place.y) };
			await call("Input.dispatchMouseEvent", { type: "mouseMoved", ...at, button: "none" }, sessionId);
			if (place.pressed) await call("Input.dispatchMouseEvent", { type: "mousePressed", ...at, button: "left", clickCount: 1 }, sessionId);
			await run("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
			for (const moment of [2200, 3100, 5600]) {
				await run(`for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish(); moment(${moment}); true`);
				for (const [part, ratio] of Object.entries(await run(`contrast(${JSON.stringify(await shot())}, ${SCALE})`) as Record<string, number>))
					if (part.startsWith(mode) && (!underPointer[part] || ratio < underPointer[part]!.ratio)) underPointer[part] = { ratio, pressed: place.pressed, x: Math.round(place.x), y: place.y, moment };
			}
			if (place.pressed) await call("Input.dispatchMouseEvent", { type: "mouseReleased", ...at, button: "left", clickCount: 1 }, sessionId);
		}
		await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2, button: "none" }, sessionId);
		await run(`document.querySelector('[data-mode="${mode}"]').focus({ focusVisible: true }); new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`);
		for (const moment of MOMENTS) {
			await run(`for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish(); moment(${moment}); true`);
			for (const [part, ratio] of Object.entries(await run(`contrast(${JSON.stringify(await shot())}, ${SCALE})`) as Record<string, number>))
				if (part.startsWith(mode) && (!underPointer[part + " (focus)"] || ratio < underPointer[part + " (focus)"]!.ratio)) underPointer[part + " (focus)"] = { ratio, pressed: false, x: -1, y: -1, moment };
		}
		await run("document.activeElement.blur(); true");
	}
	// Pictures with the pointer on a button: as shipped, and with the light over the dense centre as in the mockup.
	if (!mockup) for (const ground of ["light", "app"]) for (const mode of ["ultra", "swarm"]) for (const above of [false, true]) {
		await run(`ground("${ground}"); words(true); document.getElementById("light-above")?.remove(); ${above ? 'document.head.insertAdjacentHTML("beforeend", "<style id=light-above>.send-modes .send-mode:is(:hover, :active) .glint { z-index: auto; }</style>");' : ""} true`);
		const box = await run(`(() => { const b = document.querySelector('[data-mode="${mode}"]').getBoundingClientRect(); return { x: b.x, y: b.y }; })()`);
		await call("Input.dispatchMouseEvent", { type: "mouseMoved", x: Math.round(box.x + 100), y: Math.round(box.y + 12), button: "none" }, sessionId);
		await run("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
		await run("for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish(); moment(1500); true");
		writeFileSync(join(out, `${label}-hover-${mode}-${ground}-${above ? "above" : "below"}.png`), Buffer.from(await shot(), "base64"));
	}
	await run('document.getElementById("light-above")?.remove(); true');
	console.log(`UNDER_POINTER ${label} ${JSON.stringify(underPointer)}`);
	const lowest: Record<string, { ratio: number; ground: string; moment: number }> = {};
	for (const row of rows) for (const [part, ratio] of Object.entries(row.lowest)) if (!lowest[part] || ratio < lowest[part].ratio) lowest[part] = { ratio, ground: row.ground, moment: row.moment };
	/** What moves in each state in which the pills must stand still, counted by the browser itself. */
	const states: Record<string, unknown> = {};
	if (!mockup) {
		const media = (motion: string, transparency: string) => call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: motion }, { name: "prefers-reduced-transparency", value: transparency }] }, sessionId);
		const fresh = async () => {
			await call("Page.navigate", { url: `http://127.0.0.1:${server.port}/?${Math.random()}` }, sessionId);
			for (let i = 0; i < 100 && !(await run("globalThis.ready === true && document.readyState === 'complete'")); i++) await Bun.sleep(100);
			await run("ground('white'); true");
			await Bun.sleep(1200);
		};
		const moving = () => run(`(() => { const all = document.getElementById("send-modes").getAnimations({ subtree: true }).filter((a) => a.playState === "running");
			return { running: all.length, properties: [...new Set(all.flatMap((a) => a.effect.getKeyframes().flatMap((k) => Object.keys(k))))].filter((k) => !["offset", "computedOffset", "easing", "composite"].includes(k)).sort() }; })()`);
		const pointer = async (type: string) => {
			const at = await run('(() => { const b = document.querySelector(".send-mode.ultra").getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()');
			await call("Input.dispatchMouseEvent", { type, ...at, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 }, sessionId);
			await Bun.sleep(150);
		};
		await media("no-preference", "no-preference");
		await fresh();
		states["at rest"] = await moving();
		await run('document.querySelector(".send-mode.ultra").hidden = true; true');
		states["Ultra hidden: what moves inside it"] = await run('document.querySelector(".send-mode.ultra").getAnimations({ subtree: true }).length');
		await fresh();
		await run('document.getElementById("send-modes").classList.remove("open"); true');
		await Bun.sleep(600);
		states["group closed"] = await moving();
		await fresh();
		const cover = await call("Target.createTarget", { url: "about:blank" });
		await call("Target.activateTarget", { targetId: cover.targetId });
		await Bun.sleep(500);
		states["another tab in front"] = { visibility: await run("document.visibilityState"), away: await run('document.getElementById("send-modes").classList.contains("away")'), ...await moving() };
		await call("Target.closeTarget", { targetId: cover.targetId });
		await call("Target.activateTarget", { targetId });
		await Bun.sleep(500);
		states["in front again"] = { visibility: await run("document.visibilityState"), ...await moving() };
		await media("reduce", "no-preference");
		await fresh();
		states["reduced motion"] = await moving();
		await pointer("mouseMoved");
		states["reduced motion, pointer on Ultra"] = await moving();
		await pointer("mousePressed");
		states["reduced motion, Ultra pressed"] = await moving();
		await pointer("mouseReleased");
		await media("no-preference", "reduce");
		await fresh();
		await run("moment(2200)");
		writeFileSync(join(out, `${label}-reduced-transparency.png`), Buffer.from(await shot(), "base64"));
		await run("words(false)");
		states["reduced transparency"] = { backdropFilter: await run('[...document.querySelectorAll(".send-mode")].map((el) => getComputedStyle(el).backdropFilter)'), lowest: await run(`contrast(${JSON.stringify(await shot())}, ${SCALE})`) };
		await media("no-preference", "no-preference");
		console.log(`STATES ${JSON.stringify(states)}`);
	}
	writeFileSync(join(out, `${label}.json`), `${JSON.stringify({ label, mockup: Boolean(mockup), animations, moments: MOMENTS, grounds: Object.keys(GROUNDS), lowest, underPointer, states, rows }, null, 2)}\n`);
	console.log(`LOOK_DONE ${label} animations=${animations} ${JSON.stringify(lowest)}`);
	socket.close();
} finally {
	chrome.kill();
	await chrome.exited;
	await server.stop(true);
	rmSync(profile, { recursive: true, force: true });
	console.log("LOOK_CLEANED");
}
