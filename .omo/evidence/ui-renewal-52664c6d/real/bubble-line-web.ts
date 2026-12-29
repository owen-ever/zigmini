// Work 52664c6d: one invented chat with three edges of the user's message: none, the product's violet one, and a grey one.
//   bun bubble-line-web.ts <folder with web/ and test/preview/> <folder for the pictures>
// It also says whether the line moved anything: the box of the bubble and of its words with the line and with the older style.
import { writeFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const copies = [process.argv[2]!], out = process.argv[3]!;
if (!out) throw new Error("usage: bun bubble-line-web.ts <copy> <folder for the pictures>");
const free = () => { const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() }); const port = probe.port!; void probe.stop(true); return port; };
const servers = await Promise.all(copies.map(async (copy) => { const port = free(); const child = Bun.spawn(["bun", join(copy, "test/preview/pages-server.ts"), String(port)], { stdout: "pipe", stderr: "inherit" }); await child.stdout.getReader().read(); return { port, child }; }));
const profile = mkdtempSync(join(tmpdir(), "zgw-stream-"));
const chrome = Bun.spawn(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdout: "ignore", stderr: "ignore" });
try {
	const file = join(profile, "DevToolsActivePort");
	for (let i = 0; i < 100 && !(await Bun.file(file).exists()); i++) await Bun.sleep(100);
	const [port, path] = (await Bun.file(file).text()).trim().split("\n");
	const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
	await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
	let id = 0;
	const waiting = new Map<number, (message: any) => void>();
	socket.onmessage = (event) => { const message = JSON.parse(String(event.data)); waiting.get(message.id)?.(message); waiting.delete(message.id); };
	const call = (method: string, params: object = {}, sessionId?: string) => new Promise<any>((ok, no) => { waiting.set(++id, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result))); socket.send(JSON.stringify({ id, method, params, sessionId })); });
	const { targetId } = await call("Target.createTarget", { url: "about:blank" });
	const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
	const page = (method: string, params: object = {}) => call(method, params, sessionId);
	const run = async (expression: string) => { const r = await page("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
	await page("Page.enable");
	await page("Page.addScriptToEvaluateOnNewDocument", { source: `window.__sockets = []; const Own = window.WebSocket; window.WebSocket = class extends Own { constructor(...a) { super(...a); window.__sockets.push(this); } };
		try { localStorage.setItem("zgw.tour.done", "1"); localStorage.setItem("zgw.clap.enabled", "0"); } catch {}` });
	const GREY = { light: "rgb(31 33 40 / 0.48)", dark: "rgb(255 255 255 / 0.33)" };
	for (const [width, height, mobile] of [[1440, 900, false], [390, 844, true]] as const) for (const theme of ["light", "dark"] as const) {
		await page("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile });
		await page("Page.navigate", { url: `http://127.0.0.1:${servers[0]!.port}/?lang=ko&decisions=0&theme=${theme}` });
		await run('new Promise((ok) => { const look = () => (document.querySelectorAll("#messages .msg.mine").length > 0 ? document.fonts.ready.then(ok) : setTimeout(look, 50)); look(); })');
		// An invented chat after what the preview starts with, so that several messages of the user are in view.
		await run(`(async () => {
			const say = (type, data, n) => window.__sockets.at(-1).dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ v: 1, id: "b" + n, ts: new Date().toISOString(), conv: "main", type, data }) }));
			[["message.user", { text: "이번 주에 바뀐 점을 표로 정리해 줘" }], ["message.final", { itemId: "b1", text: "정리했습니다.\\n\\n| 항목 | 상태 |\\n|---|---|\\n| 로그인 화면 | 끝남 |\\n| 검색 속도 | 확인 중 |\\n\\n검색 속도는 **측정이 끝나면** 다시 알려 드립니다." }],
				["message.user", { text: "검색 속도 측정은 작업으로 맡겨 줘. 끝나면 어느 화면이 가장 느렸는지도 함께 적어 주면 좋겠어" }], ["message.final", { itemId: "b2", text: "작업을 시작했습니다. 진행은 작업 화면에서 볼 수 있습니다." }], ["message.user", { text: "고마워" }]].forEach(([type, data], n) => say(type, data, n));
			const list = document.getElementById("messages"); await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); list.scrollTop = list.scrollHeight;
		})()`);
		const shoot = async (name: string) => { await run("new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))"); const { data } = await page("Page.captureScreenshot", { format: "png" }); writeFileSync(join(out, `bubble-web-${width}-${name}-${theme}.png`), Buffer.from(data, "base64")); };
		const edge = (value: string | null) => run(`document.documentElement.style.${value === null ? 'removeProperty("--bubble-line")' : `setProperty("--bubble-line", ${JSON.stringify(value)})`}`);
		const BOXES = `JSON.stringify([...document.querySelectorAll("#messages .msg.mine .msg-text")].map((t) => { const range = document.createRange(); range.selectNodeContents(t); return [t, range].map((n) => { const b = n.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 100) / 100); }); }))`;
		const withLine = await run(BOXES);
		await run(`{ const s = document.createElement("style"); s.id = "older"; s.textContent = ".msg.mine .msg-text { border: 0 !important; padding: ${mobile ? "11px 16px" : "12px 18px"} !important; }"; document.head.append(s); }`);
		const without = await run(BOXES);
		await run('document.getElementById("older").remove()');
		console.log(`BUBBLE ${width} ${theme} same-place=${withLine === without} bubbles=${JSON.parse(withLine).length}`);
		await edge("transparent"); await shoot("now");
		await edge(null); await shoot("violet");
		await edge(GREY[theme]); await shoot("grey");
		await edge(null);
		// A text on its way stands at 72%: the row of a sent one with that mark.
		await run('{ const row = [...document.querySelectorAll("#messages .msg.mine")].at(-1).cloneNode(true); row.classList.add("sending"); row.querySelector(".msg-text").textContent = "보내는 중인 글입니다"; const list = document.getElementById("messages"); list.append(row); list.scrollTop = list.scrollHeight; }');
		await run('document.documentElement.dataset.lite = ""');
		await shoot("sending-lite");
	}
	console.log("BUBBLE_DONE");
	socket.close();
} finally {
	chrome.kill();
	await chrome.exited;
	for (const { child } of servers) { child.kill(); await child.exited; }
	rmSync(profile, { recursive: true, force: true });
	console.log("STREAM_CLEANED");
}
