// Work 52664c6d: where the head of the usage panel puts its four parts, in both languages and at the widths of the side column.
//   bun usage-head-web.ts <folder with web/ and test/preview/> <folder for the pictures>
import { mkdirSync, writeFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const copies = [process.argv[2]!], out = process.argv[3]!;
if (!out) throw new Error("usage: bun usage-head-web.ts <copy> <folder for the pictures>");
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
	await page("Page.addScriptToEvaluateOnNewDocument", { source: 'try { localStorage.setItem("zgw.tour.done", "1"); localStorage.setItem("zgw.clap.enabled", "0"); } catch {}' });
	mkdirSync(out, { recursive: true });
	let bad = 0;
	for (const [width, height] of [[1720, 900], [1440, 900], [1280, 800], [1024, 800], [900, 800], [700, 800], [390, 844]] as const) for (const lang of ["ko", "en"] as const) for (const at of ["column", "work"] as const) {
		if (at === "column" && width < 641) continue;
		await page("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 641 });
		await page("Page.navigate", { url: `http://127.0.0.1:${servers[0]!.port}/?lang=${lang}&decisions=0&theme=light` });
		await run('new Promise((ok) => { const look = () => (document.querySelector(".usage-head") ? document.fonts.ready.then(ok) : setTimeout(look, 50)); look(); })');
		if (at === "work") await run('document.getElementById("toggle-status").click()');
		else await run('document.querySelector(".app.insight-folded .strip-unfold")?.click()');
		// What opens glides: the places count when it stands.
		await run("new Promise((ok) => requestAnimationFrame(() => { for (const move of document.getAnimations()) if (move instanceof CSSTransition) move.finish(); requestAnimationFrame(ok); }))");
		const seen = JSON.parse(await run(`JSON.stringify((() => { const head = [...document.querySelectorAll(".usage-head")].find((h) => h.getBoundingClientRect().width > 0); if (!head) return null; const h = head.getBoundingClientRect(); const box = (s) => { const b = head.querySelector(s)?.getBoundingClientRect(); return b && b.width ? { l: Math.round(b.left - h.left), r: Math.round(h.right - b.right), y: Math.round(b.top - h.top), w: Math.round(b.width), h: Math.round(b.height) } : null; }; return { width: Math.round(h.width), height: Math.round(h.height), title: box(".usage-title"), side: box(".usage-side"), pace: box(".usage-legend"), fold: box(".usage-fold") }; })())`));
		// The button ends the first line; the switch never covers the title; the legend ends its line.
		// A wide work page has no usage of its own: the side column shows it. Less than 14px down is still the first line.
		if (seen === null) { console.log(`HEAD ${width} ${lang} ${at} none`); continue; }
		const fine = (at === "work" || (seen.fold?.r === 0 && seen.fold.y < 14)) && (seen.side.y >= 14 || seen.title.l + seen.title.w <= seen.side.l) && (seen.pace.y < 14 || seen.pace.r === 0);
		if (!fine) bad++;
		console.log(`HEAD ${width} ${lang} ${at} ${fine ? "ok" : "WRONG"} ${JSON.stringify(seen)}`);
		{ const clip = JSON.parse(await run('JSON.stringify((() => { const b = [...document.querySelectorAll(".usage-head")].find((h) => h.getBoundingClientRect().width > 0).getBoundingClientRect(); return { x: Math.max(0, b.left - 16), y: Math.max(0, b.top - 10), width: b.width + 32, height: 150, scale: 1 }; })())')); const { data } = await page("Page.captureScreenshot", { format: "png", clip }); writeFileSync(join(out, `head-${width}-${at}-${lang}.png`), Buffer.from(data, "base64")); }
	}
	console.log(`HEAD_DONE wrong=${bad}`);
	socket.close();
} finally {
	chrome.kill();
	await chrome.exited;
	for (const { child } of servers) { child.kill(); await child.exited; }
	rmSync(profile, { recursive: true, force: true });
	console.log("STREAM_CLEANED");
}
