// Work b77fbcf2, improvement 901: the line with the date between the messages of two days, on the real page over invented chats.
//   bun day-lines-web.ts <wide | phone | steps> <folder for the pictures> [<copy of the page before the change>]
// Aside draws the page in a tab of its own (aside repl), which is closed at the end with its size and scheme given back. A copy is a folder
// with web/ and test/preview/ of this branch. Every line that starts with DAYS says what was seen; the pictures lie in the given folder.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [part, out, before] = process.argv.slice(2) as ["wide" | "phone" | "steps", string, string?];
const root = join(import.meta.dir, "../../..");
mkdirSync(out, { recursive: true });
const free = () => { const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() }); const port = probe.port!; void probe.stop(true); return port; };
const serve = async (copy: string) => { const port = free(); const child = Bun.spawn(["bun", join(copy, "test/preview/pages-server.ts"), String(port)], { stdout: "pipe", stderr: "inherit" }); await child.stdout.getReader().read(); return { port, child }; };
/** Takes the pictures out of the browser tool, whose own folder goes away with its session. */
const sink = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) { writeFileSync(join(out, `${new URL(req.url).pathname.slice(1)}.png`), Buffer.from(await req.text(), "base64")); return new Response(); } });
const now = await serve(root), old = before ? await serve(before) : null;

/** Runs in the browser tool, where `openTab` and `page` are. No blank line and no line comment: the tool reads one line. */
const steps = async (part: string, sinkPort: number, nowPort: number, oldPort: number | null) => {
	const g = globalThis as any;
	const [width, height] = part === "phone" ? [390, 844] : [1440, 900];
	const tab = await g.openTab(`http://127.0.0.1:${nowPort}/?lang=ko&days=1&decisions=0&theme=light`);
	const say = (name: string, value: unknown) => console.log(`DAYS ${name} ${JSON.stringify(value)}`);
	const shoot = async (name: string) => { const picture = g.Buffer.from(await tab.screenshot({ type: "png" })).toString("base64"); await tab.evaluate(`fetch("http://127.0.0.1:${sinkPort}/${name}", { method: "POST", mode: "no-cors", body: "${picture}" }).then(() => 1)`); };
	const olderToo = async () => { await ready(7); await tab.evaluate("(() => { const list = document.getElementById('messages'); list.scrollTop = 0; list.dispatchEvent(new Event('scroll')); })()"); await ready(11); };
	const ready = async (rows: number) => { await tab.waitForFunction(`document.querySelectorAll("#messages > .msg").length >= ${rows}`, null, { timeout: 15000 }); await tab.evaluate("document.fonts.ready.then(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(1)))))"); };
	const read = `JSON.stringify([...document.querySelectorAll("#messages > *, #messages > .outbox > *")].filter((e) => !e.matches(".outbox")).map((e) => e.matches(".day-line") ? "[" + e.textContent + "]" : e.dataset.day ? "(" + e.dataset.day + ")" : (e.querySelector(".msg-text") ?? e).textContent.slice(0, 14)))`;
	try {
		await tab.setViewportSize({ width, height });
		if (part !== "steps") for (const lang of ["ko", "en"]) for (const theme of ["light", "dark"]) {
			await tab.goto(`http://127.0.0.1:${nowPort}/?lang=${lang}&days=1&decisions=0&work=empty&theme=${theme}`);
			await olderToo();
			await tab.evaluate("(() => { const list = document.getElementById('messages'); list.scrollTop = 0; })()");
			await shoot(`web-${width}-${lang}-${theme}-top`);
			await tab.evaluate("(() => { const list = document.getElementById('messages'); list.scrollTop = list.scrollHeight; })()");
			await shoot(`web-${width}-${lang}-${theme}-end`);
			if (theme === "light") say(`list ${width} ${lang}`, JSON.parse(await tab.evaluate(read)));
			say(`fits ${width} ${lang} ${theme}`, await tab.evaluate("(() => { const list = document.getElementById('messages'); return { errors: window.__errors, sideways: list.scrollWidth > list.clientWidth, lines: [...list.querySelectorAll('.day-line')].map((l) => { const b = l.getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(l); const t = r.getBoundingClientRect(); return { middle: Math.abs((t.left + t.right) / 2 - (b.left + b.right) / 2) < 1, side: Math.round(t.left - b.left), role: l.getAttribute('role') }; }) }; })()"));
		}
		if (part !== "steps" && oldPort !== null) {
			await tab.goto(`http://127.0.0.1:${oldPort}/?lang=ko&days=1&decisions=0&work=empty&theme=light`);
			await olderToo();
			await tab.evaluate("(() => { const list = document.getElementById('messages'); list.scrollTop = 0; })()");
			await shoot(`web-${width}-ko-light-before-the-change-top`);
			await tab.evaluate("(() => { const list = document.getElementById('messages'); list.scrollTop = list.scrollHeight; })()");
			await shoot(`web-${width}-ko-light-before-the-change-end`);
			say(`before the change ${width}`, JSON.parse(await tab.evaluate(read)));
		}
		if (part === "steps") {
		await tab.setViewportSize({ width: 1440, height: 640 });
		await tab.goto(`http://127.0.0.1:${nowPort}/?lang=ko&days=latest&decisions=0&work=empty&theme=light`);
		await ready(7);
		say("without the older page", JSON.parse(await tab.evaluate(read)));
		await tab.goto(`http://127.0.0.1:${nowPort}/?lang=ko&days=1&decisions=0&work=empty&theme=light`);
		await ready(7);
		say("older page keeps the place", await tab.evaluate(`(async () => { const list = document.getElementById("messages"), rows = () => list.querySelectorAll(":scope > .msg").length; if (rows() > 8) return { note: "the older page was there at once", rows: rows() }; const row = [...list.querySelectorAll(".msg.mine")].at(-1); const older = new Promise((ok) => { const seen = new MutationObserver(() => { if (rows() > 8) { seen.disconnect(); requestAnimationFrame(() => requestAnimationFrame(ok)); } }); seen.observe(list, { childList: true }); }); list.scrollTop = 200; const at = row.getBoundingClientRect().top; await older; return { before: Math.round(at), after: Math.round(row.getBoundingClientRect().top), rows: rows() }; })()`));
		await shoot("web-older-loaded");
		say("up and down stop at the date", await tab.evaluate(`(async () => { const list = document.getElementById("messages"); const go = (id) => new Promise((ok) => { const over = setTimeout(() => ok("never"), 3000); list.addEventListener("scrollend", () => { clearTimeout(over); ok(Math.round(list.scrollTop)); }, { once: true }); document.getElementById(id).click(); }); const stop = (r) => { const above = r.previousElementSibling; return Math.max(0, (above?.matches(".day-line") ? above : r).offsetTop - 8); }; const goals = [...list.querySelectorAll(".msg.mine")].map(stop); list.scrollTop = 0; await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); const seen = [await go("nav-next"), await go("nav-next"), await go("nav-prev")]; return { goals, seen, end: list.scrollHeight - list.clientHeight }; })()`));
		say("a selection copies the messages alone", await tab.evaluate(`(() => { const list = document.getElementById("messages"), pick = getSelection(); pick.selectAllChildren(list); const text = pick.toString(); pick.removeAllRanges(); return { hasMessages: text.includes("보고서를 만들었습니다"), hasDates: [...list.querySelectorAll(".day-line")].some((l) => text.includes(l.textContent)) }; })()`));
		await tab.evaluate(`(() => { const Own = Date; window.Date = class extends Own { constructor(...a) { a.length ? super(...a) : super(Own.now() + 864e5); } static now() { return Own.now() + 864e5; } }; document.dispatchEvent(new Event("visibilitychange")); })()`);
		say("the page is looked at a day later", JSON.parse(await tab.evaluate(read)).filter((t: string) => t.startsWith("[")));
		await tab.evaluate(`(() => { const input = document.getElementById("input"); input.value = "하나 더 부탁해요."; input.dispatchEvent(new Event("input", { bubbles: true })); input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); return new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(1)))); })()`);
		say("a text on its way is the first of the new day", JSON.parse(await tab.evaluate(read)).slice(-3));
		await shoot("web-waiting-after-midnight");
		} else for (const theme of ["light", "dark"]) {
			await tab.goto(`http://127.0.0.1:${nowPort}/?lang=ko&days=1&decisions=0&theme=${theme}`);
			await ready(7);
			await tab.evaluate("document.getElementById('toggle-status').click()");
			await tab.waitForFunction("document.querySelector('#work-page g[tabindex]') !== null", null, { timeout: 8000 });
			await tab.evaluate("document.querySelector('#work-page g[tabindex]').dispatchEvent(new MouseEvent('click', { bubbles: true }))");
			await tab.waitForFunction("document.querySelectorAll('.workchat .msg').length > 3", null, { timeout: 8000 });
			say(`work ${width} ${theme}`, await tab.evaluate("[...document.querySelectorAll('.workchat .day-line, .workchat .msg, .workchat .progress')].map((e) => e.matches('.day-line') ? '[' + e.textContent + ']' : (e.querySelector('.msg-name') && !e.matches('.follow, .mine') ? e.querySelector('.msg-name').textContent + ': ' : '') + (e.querySelector('.msg-text') ?? e).textContent.slice(0, 14))"));
			await shoot(`web-work-${width}-${theme}`);
		}
	} catch (e) {
		console.log("DAYS_FAILED " + (e as Error).message);
	} finally {
		await tab.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
		await g.closeTab(tab);
		console.log("DAYS_TAB_CLOSED");
	}
};
try {
	const source = `await (${steps.toString()})(${JSON.stringify(part)}, ${sink.port}, ${now.port}, ${old?.port ?? null}).catch((e) => console.log("DAYS_FAILED " + e.message));`.split("\n").map((line) => line.trim()).filter(Boolean).join(" ");
	const aside = Bun.spawn([join(process.env.HOME!, ".local/bin/aside"), "repl"], { stdin: new Blob([source + "\n"]), stdout: "pipe", stderr: "pipe" });
	const text = await new Response(aside.stdout).text() + await new Response(aside.stderr).text();
	await aside.exited;
	for (const line of text.split("\n")) if (/DAYS|rror/.test(line) && !/account/i.test(line)) console.log(line.replaceAll(process.env.HOME!, "~"));
} finally {
	void sink.stop(true);
	for (const server of [now, old]) { server?.child.kill(); await server?.child.exited; }
	console.log("DAYS_SERVERS_STOPPED");
}
