// Work 52664c6d: the picture of an agent never stands on the day of a day's first row. Six first rows at three widths, of two copies of the page.
//   bun day-check.ts <old copy> <new copy> <folder for pictures>
// A copy is a folder with web/ and test/preview/ of this branch; `first=` of the preview server makes the history. A line ends with
// `covers`: whether the picture meets the text of the day. 2026-12-29: true for every row at 1440 and 1024 before the fix, false for all after it.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
const [oldCopy, newCopy, out] = process.argv.slice(2) as [string, string, string]; mkdirSync(out, { recursive: true });
const free = () => { const p = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("") }); const n = p.port!; void p.stop(true); return n; };
const servers = await Promise.all([oldCopy, newCopy].map(async (copy) => { const port = free(); const child = Bun.spawn(["bun", join(copy, "test/preview/pages-server.ts"), String(port)], { stdout: "pipe", stderr: "inherit" }); await child.stdout.getReader().read(); return { port, child }; }));
const profile = mkdtempSync(join(tmpdir(), "zgw-day-")); const chrome = Bun.spawn(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--mute-audio", "--no-first-run", "--disable-extensions", "--hide-scrollbars", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdout: "ignore", stderr: "ignore" });
try {
	const file = join(profile, "DevToolsActivePort"); for (let i = 0; i < 100 && !(await Bun.file(file).exists()); i++) await Bun.sleep(100);
	const [port, path] = (await Bun.file(file).text()).trim().split("\n"); const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`); await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
	let id = 0; const wait = new Map<number, (m: any) => void>(); socket.onmessage = (e) => { const m = JSON.parse(String(e.data)); wait.get(m.id)?.(m); wait.delete(m.id); };
	const call = (method: string, params: object = {}, sessionId?: string) => new Promise<any>((ok, no) => { wait.set(++id, (m) => m.error ? no(new Error(m.error.message)) : ok(m.result)); socket.send(JSON.stringify({ id, method, params, sessionId })); });
	const { targetId } = await call("Target.createTarget", { url: "about:blank" }); const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true }); const page = (m: string, p: object = {}) => call(m, p, sessionId);
	const run = async (expression: string) => { const r = await page("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
	await page("Page.enable"); await page("Page.addScriptToEvaluateOnNewDocument", { source: 'try { localStorage.setItem("zgw.tour.done", "1"); localStorage.setItem("zgw.clap.enabled", "0"); } catch {}' });
	for (const [name, { port: at }] of [["before", servers[0]!], ["after", servers[1]!]] as const) for (const [width, lang, theme] of [[1440, "ko", "dark"], [1024, "en", "light"], [390, "ko", "light"]] as const) for (const first of ["answer", "notice", "step", "error", "question", "approval"]) {
		await page("Emulation.setDeviceMetricsOverride", { width, height: width === 390 ? 844 : 700, deviceScaleFactor: 1, mobile: false });
		await page("Page.navigate", { url: `http://127.0.0.1:${at}/?lang=${lang}&decisions=0&work=empty&theme=${theme}&first=${first}` });
		const seen = await run(`new Promise((ok) => { const end = performance.now() + 15000; const look = () => { const row = document.querySelector(".messages > .msg[data-day]");
			if (!row && performance.now() < end) return setTimeout(look, 50); if (!row) return ok(null);
			setTimeout(() => { const r = row.getBoundingClientRect(), pad = parseFloat(getComputedStyle(row).paddingTop), day = { top: r.top + pad + 6, bottom: r.top + pad + 23 }, face = row.querySelector(":scope > .avatar"), f = face?.getBoundingClientRect(), h = row.querySelector(".msg-name").getBoundingClientRect();
				const plain = [...document.querySelectorAll(".messages > .msg:not(.mine, .follow, [data-day])")][0], pf = plain?.querySelector(":scope > .avatar")?.getBoundingClientRect();
				ok({ day: row.dataset.day, faceShown: !!f && f.width > 0, covers: !!f && f.width > 0 && f.top < day.bottom && f.bottom > day.top, faceToName: f && f.width ? Math.round((f.top + f.bottom) / 2 - (h.top + h.bottom) / 2) : null, nameUnderDay: h.top >= day.bottom, plainTop: pf && pf.width ? Math.round(pf.top - plain.getBoundingClientRect().top) : null }); }, 150); }; look(); })`);
		console.log(`DAY ${name} ${width} ${lang} ${first} ${JSON.stringify(seen)}`);
		writeFileSync(join(out, `${name}-${width}-${first}.jpg`), Buffer.from((await page("Page.captureScreenshot", { format: "jpeg", quality: 85 })).data, "base64"));
	}
	console.log("DAY_DONE"); socket.close();
} finally { chrome.kill(); await chrome.exited; for (const s of servers) { s.child.kill(); await s.child.exited; } rmSync(profile, { recursive: true, force: true }); }
