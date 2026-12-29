// Work 52664c6d, bug 894: the button to the message before is pressed at the end of the chat while an answer still comes.
//   bun stream-scroll-check.ts <copy of the released page> <copy of the new page>
// A copy is a folder with web/ and test/preview/ of this branch. The page's own socket gets invented frames; the pause between two pieces
// of the answer is what is under test, so the times here are the subject and not a wait. LEFT counts the presses that left the end.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const copies = process.argv.slice(2, 4);
if (copies.length !== 2) throw new Error("usage: bun stream-scroll-check.ts <released copy> <new copy>");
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
	await page("Page.addScriptToEvaluateOnNewDocument", { source: 'window.__sockets = []; const Own = window.WebSocket; window.WebSocket = class extends Own { constructor(...a) { super(...a); window.__sockets.push(this); } }; try { localStorage.setItem("zgw.tour.done", "1"); localStorage.setItem("zgw.clap.enabled", "0"); } catch {}' });
	await page("Emulation.setDeviceMetricsOverride", { width: 1440, height: 700, deviceScaleFactor: 1, mobile: false });
	for (const [at, name] of ["released", "new"].entries()) for (const pause of [0, 120, 60, 30]) {
		const seen: { left: boolean; from: number; to: number }[] = [];
		for (let round = 0; round < 3; round++) {
			await page("Page.navigate", { url: `http://127.0.0.1:${servers[at]!.port}/?lang=en&decisions=0&work=empty&theme=dark` });
			await run('new Promise((ok) => { const look = () => (document.querySelectorAll("#messages .msg.mine").length > 1 && window.__sockets.length ? ok() : setTimeout(look, 50)); look(); })');
			seen.push(await run(`(async () => {
				const list = document.getElementById("messages"), wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); let n = 0;
				const say = (type, data) => window.__sockets.at(-1).dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ v: 1, id: "s" + ++n, ts: new Date().toISOString(), conv: "main", type, data }) }));
				for (let i = 0; i < 4; i++) { say("message.user", { text: "Question " + i }); say("message.final", { itemId: "f" + i, text: "A line of the answer.\\n\\n".repeat(8) }); }
				say("message.user", { text: "The last question" }); say("turn.started", {});
				for (let i = 0; i < 12; i++) say("message.delta", { itemId: "live", delta: "A piece of the answer that comes now.\\n\\n" });
				await wait(300);
				const timer = ${pause} ? setInterval(() => say("message.delta", { itemId: "live", delta: "word " }), ${pause}) : 0;
				await wait(300); const from = Math.round(list.scrollTop); document.getElementById("nav-prev").click(); await wait(1200); clearInterval(timer);
				return { from, to: Math.round(list.scrollTop), left: list.scrollHeight - list.scrollTop - list.clientHeight > 40 };
			})()`));
		}
		console.log(`STREAM ${name} pause=${pause || "none"} LEFT ${seen.filter(({ left }) => left).length}/3 ${JSON.stringify(seen.map(({ from, to }) => [from, to]))}`);
	}
	console.log("STREAM_DONE");
	socket.close();
} finally {
	chrome.kill();
	await chrome.exited;
	for (const { child } of servers) { child.kill(); await child.exited; }
	rmSync(profile, { recursive: true, force: true });
	console.log("STREAM_CLEANED");
}
