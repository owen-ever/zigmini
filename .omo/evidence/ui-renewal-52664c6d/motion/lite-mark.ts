// Work 52664c6d: the turning mark of a running step in a work's conversation stands still in the low-spec look, on the real page.
//   bun lite-mark.ts <copy before the change> <copy now> <folder for the pictures>
// A copy is a folder with web/ and test/preview/. Aside draws the page in a tab of its own (aside repl), in the size the window has, and closes it at the end.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [before, now, out] = process.argv.slice(2);
if (!before || !now || !out) throw new Error("usage: bun lite-mark.ts <copy before> <copy now> <out>");
mkdirSync(out, { recursive: true });
const free = async () => { const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() }), port = probe.port!; await probe.stop(true); return port; };
const serve = async (copy: string) => { const port = await free(), child = Bun.spawn(["bun", join(copy, "test/preview/pages-server.ts"), String(port)], { stdout: "pipe", stderr: "inherit" }); await child.stdout.getReader().read(); return { port, child }; };
/** Takes the pictures out of the browser tool, whose own folder goes away with its session. */
const sink = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) { writeFileSync(join(out, `${new URL(req.url).pathname.slice(1)}.png`), Buffer.from(await req.text(), "base64")); return new Response(); } });
const old = await serve(before), fresh = await serve(now);
/** Runs in the browser tool: no line comment and no blank line in it. */
const look = async (sinkPort: number, oldPort: number, nowPort: number) => {
	const g = globalThis as any;
	const tab = await g.openTab(`http://127.0.0.1:${nowPort}/?lang=ko&days=1&decisions=0&theme=light&lite=1`);
	const shoot = async (name: string) => { const picture = g.Buffer.from(await tab.screenshot({ type: "png" })).toString("base64"); await tab.evaluate(`fetch("http://127.0.0.1:${sinkPort}/${name}", { method: "POST", mode: "no-cors", body: "${picture}" }).then(() => true)`); };
	try {
		for (const [name, port, more] of [["before-lite-light", oldPort, "&theme=light&lite=1"], ["now-lite-light", nowPort, "&theme=light&lite=1"], ["now-lite-dark", nowPort, "&theme=dark&lite=1"], ["now-liquid-light", nowPort, "&theme=light"]] as const) {
			await tab.goto(`http://127.0.0.1:${port}/?lang=ko&days=1&decisions=0${more}`);
			await tab.waitForFunction("document.querySelectorAll('#messages > .msg').length > 1", null, { timeout: 15000 });
			await tab.evaluate("document.getElementById('toggle-status').click()");
			await tab.waitForFunction("document.querySelector('#work-page g[tabindex]') !== null", null, { timeout: 8000 });
			await tab.evaluate("document.querySelector('#work-page g[tabindex]').dispatchEvent(new MouseEvent('click', { bubbles: true }))");
			await tab.waitForFunction("document.querySelector('.workchat .wc-turning') !== null", null, { timeout: 8000 });
			console.log(`LITE ${name} ` + await tab.evaluate("(async () => { const mark = document.querySelector('.workchat .wc-turning'); mark.scrollIntoView({ block: 'center' }); const turn = () => getComputedStyle(mark).transform, first = turn(); await new Promise((ok) => setTimeout(ok, 300)); const box = mark.getBoundingClientRect(); return JSON.stringify({ page: [innerWidth, innerHeight], hidden: document.hidden, lite: document.documentElement.hasAttribute('data-lite'), animation: getComputedStyle(mark).animationName, running: mark.getAnimations().filter((a) => a.playState === 'running').length, turned: first !== turn(), size: [box.width, box.height], shown: box.width > 0 && getComputedStyle(mark).visibility === 'visible', at: [Math.round(box.left), Math.round(box.top)] }); })()"));
			await shoot(name);
		}
	} catch (e) {
		console.log("LITE_FAILED " + (e as Error).message);
	} finally {
		await g.closeTab(tab);
		console.log("LITE_TAB_CLOSED");
	}
};
const tool = Bun.spawn(["aside", "repl", `await (${look.toString()})(${sink.port}, ${old.port}, ${fresh.port});`], { stdout: "pipe", stderr: "pipe" });
const over = setTimeout(() => tool.kill(), 110_000);
const text = await new Response(tool.stdout).text() + await new Response(tool.stderr).text();
clearTimeout(over);
for (const { child } of [old, fresh]) { child.kill(); await child.exited; }
await sink.stop(true);
console.log(text.split("\n").filter((line) => line.startsWith("LITE")).join("\n") || `LITE_NO_ANSWER ${text.slice(0, 600)}`);
process.exit(text.includes("LITE_FAILED") || !text.includes("LITE now-liquid-light") ? 1 : 0);
