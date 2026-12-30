// Work 361de150, improvement 904: the head of the usage without the words "even pace", and the tip of the mark on each bar.
//   bun usage-pace-web.ts <wide | phone | steps> <folder for the pictures> [<copy of the page before the change>]
// Aside draws the page in a tab of its own (aside repl), which is closed at the end with its size given back. A copy is a folder with
// web/ and test/preview/ of this branch. Every line that starts with PACE says what was seen; the accounts and numbers are invented.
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

/** Runs in the browser tool, where `openTab` and `closeTab` are. No blank line and no line comment: the tool reads one line. */
const steps = async (part: string, sinkPort: number, nowPort: number, oldPort: number | null) => {
	const g = globalThis as any;
	const phone = part === "phone";
	const [width, height] = phone ? [390, 844] : [1440, 900];
	const tab = await g.openTab(`http://127.0.0.1:${nowPort}/?lang=ko&theme=light`);
	const say = (name: string, value: unknown) => console.log(`PACE ${name} ${JSON.stringify(value)}`);
	const shoot = async (name: string) => { const picture = g.Buffer.from(await tab.screenshot({ type: "png" })).toString("base64"); await tab.evaluate(`fetch("http://127.0.0.1:${sinkPort}/${name}", { method: "POST", mode: "no-cors", body: "${picture}" }).then(() => 1)`); };
	const open = async (port: number, query: string) => {
		await tab.goto(`http://127.0.0.1:${port}/?decisions=1&work=normal&${query}`);
		if (phone) await tab.evaluate("document.getElementById('toggle-status').click()");
		await tab.waitForFunction("document.querySelectorAll('#usage .usage-pace').length > 3", null, { timeout: 15000 });
		await tab.evaluate("document.fonts.ready.then(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(1)))))");
	};
	const tip = "(() => { const t = document.getElementById('zgw-tip'); if (t.hidden) return null; const b = t.getBoundingClientRect(); return { text: t.textContent, inside: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight, side: t.dataset.side, middle: Math.round((b.left + b.right) / 2) }; })()";
	const tipShows = async (shows: boolean) => { await tab.waitForFunction(`document.getElementById('zgw-tip').hidden === ${!shows}`, null, { timeout: 5000 }); return tab.evaluate(tip); };
	const markAt = (list: number, account: number) => tab.evaluate(`(() => { const cell = document.querySelectorAll('#usage .usage-accounts')[${list}].children[${account}]; const b = cell.querySelector('.usage-pace').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
	const head = "(() => { const at = (s) => { const e = document.querySelector('#usage ' + s); if (!e || getComputedStyle(e).display === 'none') return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); }; const h = at('.usage-head'); return { head: h, title: at('.usage-title'), side: at('.usage-side'), fold: at('.usage-fold'), high: h[3] - h[1], legend: document.querySelectorAll('#usage .usage-legend').length }; })()";
	const tap = (x: number, y: number) => tab.evaluate(`(() => { const e = document.elementFromPoint(${x}, ${y}); const at = { bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, pointerType: 'touch' }; for (const type of ['pointerover', 'pointerdown', 'pointerup', 'pointerout']) e.dispatchEvent(new PointerEvent(type, at)); e.dispatchEvent(new PointerEvent('click', { ...at, detail: 1 })); return e.className; })()`);
	try {
		await tab.setViewportSize({ width, height });
		if (part !== "steps") for (const lang of ["ko", "en"]) for (const theme of ["light", "dark"]) {
			for (const [name, port] of [["before", oldPort], ["after", nowPort]] as const) {
				if (port === null) continue;
				await open(port, `lang=${lang}&theme=${theme}`);
				say(`head ${width} ${lang} ${theme} ${name}`, await tab.evaluate(head));
				await shoot(`web-${width}-${lang}-${theme}-${name}`);
			}
			const place = await markAt(2, 1);
			if (phone) await tap(place.x, place.y); else await tab.mouse.move(place.x, place.y);
			say(`tip ${width} ${lang} ${theme} left`, { line: Math.round(place.x), ...await tipShows(true) });
			await shoot(`web-${width}-${lang}-${theme}-tip-left`);
			await tab.evaluate("document.querySelector('[data-focus=\"side:used\"]').click()");
			if (!phone) await tab.mouse.move(5, 5);
			await tab.evaluate("document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))");
			const used = await markAt(0, 0);
			if (phone) await tap(used.x, used.y); else await tab.mouse.move(used.x, used.y);
			say(`tip ${width} ${lang} ${theme} used`, { line: Math.round(used.x), ...await tipShows(true) });
			await shoot(`web-${width}-${lang}-${theme}-tip-used`);
			await tab.evaluate("document.querySelector('[data-focus=\"side:left\"]').click()");
		}
		if (part === "steps") {
			await open(nowPort, "lang=ko&theme=light");
			const place = await markAt(0, 1);
			await tab.mouse.move(place.x, place.y);
			say("mouse on the line", await tipShows(true));
			await tab.evaluate("window.__old = document.querySelectorAll('.usage-mark')[1]; document.querySelector('[data-focus=\"side:used\"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))");
			say("the panel drew itself again under an open tip", { old: await tab.evaluate("window.__old.isConnected"), tip: await tab.evaluate(tip) });
			await tab.evaluate("document.querySelector('[data-focus=\"side:left\"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))");
			for (const [where, dx, dy] of [["right of", 11, 0], ["left of", -11, 0], ["above", 0, -11], ["below", 0, 11]] as const) {
				await tab.mouse.move(5, 5);
				await tipShows(false);
				await tab.mouse.move(place.x + dx, place.y + dy);
				say(`mouse 11px ${where} the line`, (await tipShows(true)) !== null);
			}
			await tab.mouse.move(place.x + 40, place.y);
			say("mouse beside the mark", await tipShows(false));
			await tab.evaluate("document.querySelector('[data-focus=\"details:claude:\"]').focus()");
			await tab.keyboard.press("Tab");
			say("Tab from the row's button", { on: await tab.evaluate("document.activeElement.dataset.focus"), said: await tab.evaluate("document.activeElement.getAttribute('aria-label')"), described: await tab.evaluate("document.activeElement.getAttribute('aria-describedby')"), ...await tipShows(true) });
			await shoot("web-1440-ko-light-tip-keyboard");
			await tab.keyboard.press("Enter");
			say("Enter", await tipShows(false));
			await tab.keyboard.press("Enter");
			say("Enter again", await tipShows(true));
			await tab.keyboard.press("Escape");
			say("Escape", await tipShows(false));
			say("what a pointer finds never reaches the next account's, wherever the lines stand", await tab.evaluate("(() => { const seen = []; for (const list of document.querySelectorAll('#usage .usage-accounts')) { const marks = [...list.querySelectorAll('.usage-mark')]; for (const [a, b] of [['0%', '100%'], ['100%', '0%'], ['50%', '50%']]) { marks.forEach((m, i) => m.style.setProperty('--at', i % 2 ? a : b)); const at = marks.map((m) => m.getBoundingClientRect()); seen.push([marks.length, Math.round(10 * Math.min(...at.slice(1).map((r, i) => r.left - at[i].right))) / 10, Math.round(at[0].width)]); } } return seen; })()"));
			await tab.evaluate("document.querySelector('[data-focus=\"details:claude:\"]').click()");
			await tab.waitForFunction("document.querySelectorAll('.usage-detail .usage-mark').length === 9", null, { timeout: 5000 });
			const inside = await tab.evaluate("(() => { const b = document.querySelector('.usage-detail .usage-pace').getBoundingClientRect(); return { x: b.left + 1, y: b.top + 6 }; })()");
			await tab.mouse.move(inside.x, inside.y);
			say("in the details", await tipShows(true));
			await shoot("web-1440-ko-light-tip-details");
			for (const [name, port] of [["before", oldPort], ["after", nowPort]] as const) for (const lang of ["ko", "en"]) for (const wide of [1440, 1000]) {
				if (port === null) continue;
				await tab.setViewportSize({ width: wide, height: 900 });
				await open(port, `lang=${lang}&theme=light`);
				await tab.evaluate("document.querySelector('.app').classList.contains('insight-folded') && document.querySelector('#insight-strip button').click()");
				for (const size of [1, 1.3, 1.5]) {
					await tab.evaluate(`(() => { let s = document.getElementById('larger'); if (!s) { s = document.createElement('style'); s.id = 'larger'; document.head.append(s); } s.textContent = '.usage-title { font-size: ${15 * size}px !important } .usage-side .segment { font-size: ${12 * size}px !important }'; })()`);
					say(`head ${name} ${wide} ${lang} text x${size}`, await tab.evaluate(head));
				}
				const fold = await tab.evaluate("(() => { document.getElementById('larger').textContent = ''; const b = document.querySelector('.usage-fold').getBoundingClientRect(); document.querySelector('.usage-fold').click(); const u = document.querySelector('#insight-strip button').getBoundingClientRect(); return { fold: [b.right, b.top].map(Math.round), unfold: [u.right, u.top].map(Math.round) }; })()");
				say(`fold and unfold ${name} ${wide} ${lang}`, fold);
			}
		}
	} catch (e) {
		console.log("PACE_FAILED " + (e as Error).message);
	} finally {
		await tab.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
		await g.closeTab(tab);
		console.log("PACE_TAB_CLOSED");
	}
};
try {
	const source = `await (${steps.toString()})(${JSON.stringify(part)}, ${sink.port}, ${now.port}, ${old?.port ?? null}).catch((e) => console.log("PACE_FAILED " + e.message));`.split("\n").map((line) => line.trim()).filter(Boolean).join(" ");
	const aside = Bun.spawn([join(process.env.HOME!, ".local/bin/aside"), "repl"], { stdin: new Blob([source + "\n"]), stdout: "pipe", stderr: "pipe" });
	const text = await new Response(aside.stdout).text() + await new Response(aside.stderr).text();
	await aside.exited;
	for (const line of text.split("\n")) if (/PACE|rror/.test(line)) console.log(line.replaceAll(process.env.HOME!, "~"));
} finally {
	void sink.stop(true);
	for (const server of [now, old]) { server?.child.kill(); await server?.child.exited; }
	console.log("PACE_SERVERS_STOPPED");
}
