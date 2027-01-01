// Improvement 1060: the usage panel with and without five-hour limits, before the change and after it, with invented accounts (test/preview/pages-server.ts).
//   bun usage-session-web.ts <folder for the pictures> <copy of the page before the change>
// Aside draws the page in a tab of its own (aside repl), which is closed at the end with its size given back. A copy is a folder with web/ of the old
// code and test/preview/ of this branch. Every line that starts with USAGE says what was seen.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [out, before] = process.argv.slice(2) as [string, string];
const root = join(import.meta.dir, "../../..");
mkdirSync(out, { recursive: true });
const free = () => { const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() }); const port = probe.port!; void probe.stop(true); return port; };
const serve = async (copy: string) => { const port = free(); const child = Bun.spawn(["bun", join(copy, "test/preview/pages-server.ts"), String(port)], { stdout: "pipe", stderr: "inherit" }); await child.stdout.getReader().read(); return { port, child }; };
/** Takes the pictures out of the browser tool, whose own folder goes away with its session. */
const sink = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(req) { writeFileSync(join(out, `${new URL(req.url).pathname.slice(1)}.png`), Buffer.from(await req.text(), "base64")); return new Response(); } });
const now = await serve(root), old = await serve(before);

/** Runs in the browser tool, where `openTab` and `closeTab` are. No blank line and no line comment: the tool reads one line. */
const steps = async (sinkPort: number, nowPort: number, oldPort: number) => {
	const g = globalThis as any;
	const tab = await g.openTab(`http://127.0.0.1:${nowPort}/?lang=ko&theme=light`);
	const say = (name: string, value: unknown) => console.log(`USAGE ${name} ${JSON.stringify(value)}`);
	const shoot = async (name: string) => { const picture = g.Buffer.from(await tab.screenshot({ type: "png" })).toString("base64"); await tab.evaluate(`fetch("http://127.0.0.1:${sinkPort}/${name}", { method: "POST", mode: "no-cors", body: "${picture}" }).then(() => 1)`); };
	const open = async (port: number, width: number, query: string) => {
		await tab.setViewportSize({ width, height: width < 600 ? 844 : 900 });
		await tab.goto(`http://127.0.0.1:${port}/?decisions=1&work=normal&${query}`);
		if (width < 600) await tab.evaluate("document.getElementById('toggle-status').click()");
		await tab.waitForFunction("document.querySelectorAll('#usage .usage-limit').length > 0", null, { timeout: 15000 });
		await tab.evaluate("document.fonts.ready.then(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(1)))))");
	};
	const look = "(() => { const box = document.querySelector('#usage').getBoundingClientRect(); const names = [...document.querySelectorAll('#usage .usage-limit-name')]; return { blocks: names.map((n) => n.textContent), cut: names.filter((n) => n.scrollWidth > n.clientWidth).map((n) => n.textContent), outside: [...document.querySelectorAll('#usage .usage-account > :not(.sr-only)')].filter((e) => { const b = e.getBoundingClientRect(); return b.right > box.right + 0.5 || b.left < box.left - 0.5 || e.scrollWidth > e.clientWidth + 9; }).length, wrapped: [...document.querySelectorAll('#usage .usage-percent, #usage .usage-until')].filter((e) => e.getBoundingClientRect().height > 20).length, high: Math.round(box.height) }; })()";
	try {
		for (const width of [1440, 390]) {
			const drawn: string[] = [];
			for (const [name, port] of [["before", oldPort], ["after", nowPort]] as const) {
				await open(port, width, "lang=ko&theme=light&usage=unlimited");
				say(`${width} nobody has the limit, ${name}`, await tab.evaluate(look));
				drawn.push(await tab.evaluate("document.querySelector('#usage').innerHTML.replace(/(left|--at): [0-9.]+%/g, (m) => m.split(':')[0])"));
				await shoot(`web-${width}-ko-light-none-${name}`);
			}
			say(`${width} nobody has the limit: the panel is the same`, drawn[0] === drawn[1]);
			for (const lang of ["ko", "en"]) for (const theme of ["light", "dark"]) {
				for (const [name, port] of [["before", oldPort], ["after", nowPort]] as const) {
					await open(port, width, `lang=${lang}&theme=${theme}&usage=ultra`);
					say(`${width} ${lang} ${theme} ChatGPT at its limit, ${name}`, await tab.evaluate(look));
					await shoot(`web-${width}-${lang}-${theme}-reached-${name}`);
				}
				await open(nowPort, width, `lang=${lang}&theme=${theme}`);
				say(`${width} ${lang} ${theme} eight accounts`, await tab.evaluate(look));
				await shoot(`web-${width}-${lang}-${theme}-many-after`);
			}
		}
		for (const lang of ["ko", "en"]) for (const [name, port] of [["before", oldPort], ["after", nowPort]] as const) { await open(port, 320, `lang=${lang}&theme=light`); say(`320 ${lang} eight accounts, ${name}`, await tab.evaluate(look)); await shoot(`web-320-${lang}-light-many-${name}`); }
		await open(nowPort, 1440, "lang=ko&theme=light&usage=ultra");
		await tab.evaluate("document.querySelector('[data-focus=\"details:chatgpt:5h\"]').click()");
		say("details of ChatGPT", await tab.evaluate("[...document.querySelectorAll('.usage-window')].map((w) => w.textContent)"));
		await shoot("web-1440-ko-light-reached-details");
		await tab.evaluate("document.querySelector('.usage-fold').click()");
		await tab.waitForFunction("document.querySelector('[data-focus=\"usage\"]') !== null", null, { timeout: 5000 });
		say("folded", await tab.evaluate("document.querySelector('#insight-strip').textContent"));
		await shoot("web-1440-ko-light-reached-folded");
	} catch (e) {
		console.log("USAGE_FAILED " + (e as Error).message);
	} finally {
		await tab.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
		await g.closeTab(tab);
		console.log("USAGE_TAB_CLOSED");
	}
};
try {
	const source = `await (${steps.toString()})(${sink.port}, ${now.port}, ${old.port}).catch((e) => console.log("USAGE_FAILED " + e.message));`.split("\n").map((line) => line.trim()).filter(Boolean).join(" ");
	const aside = Bun.spawn([join(process.env.HOME!, ".local/bin/aside"), "repl"], { stdin: new Blob([source + "\n"]), stdout: "pipe", stderr: "pipe" });
	const text = await new Response(aside.stdout).text() + await new Response(aside.stderr).text();
	await aside.exited;
	for (const line of text.split("\n")) if (/USAGE|rror/.test(line)) console.log(line.replaceAll(process.env.HOME!, "~"));
} finally {
	void sink.stop(true);
	for (const server of [now, old]) { server.child.kill(); await server.child.exited; }
	console.log("USAGE_SERVERS_STOPPED");
}
