// Work 52664c6d, bug 894: the buttons over the chat are pressed while an answer still comes.
//   bun stream-scroll-check.ts <copy of the released page> <copy of the new page> [released | new] [a pattern of the parts to run: up, down, again, wheel, hand, reduced, noend, older]
// A copy is a folder with web/ and test/preview/ of this branch. The page's own socket gets invented frames; the time between two pieces of
// the answer is what is under test. Everything else waits for the signal that the list stands still (scrollend), never for a time.
// Each line counts how often the list did what the button says.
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
	// The socket of the page: its frames can be invented, and the first history can say that older messages exist and hold them back.
	await page("Page.addScriptToEvaluateOnNewDocument", { source: `window.__sockets = []; window.__older = null;
		const Own = window.WebSocket;
		window.WebSocket = class extends Own {
			constructor(...a) { super(...a); window.__sockets.push(this); }
			set onmessage(fn) { super.onmessage = (m) => { const e = typeof m.data === "string" && location.search.includes("older=1") ? JSON.parse(m.data) : null; if (e?.type === "history" && e.data.reset) { e.data.hasMore = true; fn(new MessageEvent("message", { data: JSON.stringify(e) })); } else fn(m); }; }
			send(raw) { const e = JSON.parse(raw); if (e.type === "history.get" && e.before !== undefined) window.__older = e; else super.send(raw); }
		};
		try { localStorage.setItem("zgw.tour.done", "1"); localStorage.setItem("zgw.clap.enabled", "0"); } catch {}` });
	await page("Emulation.setDeviceMetricsOverride", { width: 1440, height: 700, deviceScaleFactor: 1, mobile: false });
	// What the steps below share, in the page.
	const TOOLS = `window.qa = (() => {
		const list = document.getElementById("messages"); let n = 0, timer = 0;
		const say = (type, data) => window.__sockets.at(-1).dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ v: 1, id: "s" + ++n, ts: new Date().toISOString(), conv: "main", type, data }) }));
		const piece = () => say("message.delta", { itemId: "live", delta: "word word word word " });
		const fromEnd = () => list.scrollHeight - list.scrollTop - list.clientHeight;
		const mine = () => [...list.querySelectorAll(".msg.mine")];
		/** Resolves at the first standstill for which \`is\` holds; "never" when none comes. */
		const still = (is = () => true) => new Promise((ok) => { const over = setTimeout(() => { list.removeEventListener("scrollend", look); ok("never"); }, 2500); const look = () => { const seen = is(); if (!seen) return; clearTimeout(over); list.removeEventListener("scrollend", look); ok(seen); }; list.addEventListener("scrollend", look); });
		const frames = (k) => new Promise((ok) => { const next = () => (k-- > 0 ? requestAnimationFrame(next) : ok()); next(); });
		return { list, say, piece, fromEnd, mine, still, frames,
			fill() { for (let i = 0; i < 4; i++) { say("message.user", { text: "Question " + i }); say("message.final", { itemId: "f" + i, text: "A line of the answer.\\\\n\\\\n".repeat(12) }); } say("message.user", { text: "The last question" }); say("turn.started", {}); for (let i = 0; i < 12; i++) say("message.delta", { itemId: "live", delta: "A piece of the answer that comes now.\\\\n\\\\n" }); },
			stream(ms) { clearInterval(timer); timer = ms ? setInterval(piece, ms) : 0; },
			/** The list at its end, with no scroll under way. */
			async atEnd() { if (fromEnd() > 1) { const there = still(() => fromEnd() < 2); list.scrollTop = list.scrollHeight; await there; } await frames(3); },
			/** Pressed right after a piece has scrolled the list, so that nothing of that jump comes after the press. Answers with the row that up leads to. */
			async press(id) { if (timer && fromEnd() < 2) { const jumped = await Promise.race([still(), frames(40)]); void jumped; } const row = this.before(); document.getElementById(id).click(); return row; },
			before() { return mine().filter((r) => r.offsetTop - 8 < list.scrollTop - 4).at(-1); },
			at(row) { return Math.abs(list.scrollTop - Math.min(row.offsetTop - 8, list.scrollHeight - list.clientHeight)) < 2; },
		};
	})();`;
	const load = async (at: number, more = "") => {
		await page("Page.navigate", { url: `http://127.0.0.1:${servers[at]!.port}/?lang=en&decisions=0&work=empty&theme=dark${more}` });
		await run('new Promise((ok) => { const look = () => (document.querySelectorAll("#messages .msg.mine").length > 1 && window.__sockets.length ? ok() : setTimeout(look, 50)); look(); })');
		await run(TOOLS + "qa.fill(); qa.atEnd()");
	};
	// Up, then five more pieces: the list stands at the message before, and stays there.
	const UP = `(async () => { await qa.atEnd(); const row = await qa.press("nav-prev"); const how = await qa.still(() => (qa.at(row) ? "there" : qa.fromEnd() < 2 ? "back" : "")); for (let i = 0; i < 5; i++) { qa.piece(); await qa.frames(2); } return how === "there" && qa.at(row) ? true : how; })()`;
	const times = async (rounds: number, step: string) => { let good = 0; const bad: unknown[] = []; for (let i = 0; i < rounds; i++) { const seen = await run(step); if (seen === true) good++; else bad.push(seen); } return `${good}/${rounds}${bad.length ? ` ${JSON.stringify(bad)}` : ""}`; };
	const part = (name: string) => process.argv[5] === undefined || new RegExp(`^(${process.argv[5]})$`).test(name);
	for (const [at, name] of ["released", "new"].entries()) {
		if (process.argv[4] !== undefined && process.argv[4] !== name) continue;
		await load(at);
		if (part("up")) for (const pause of [0, 120, 60, 30]) {
			await run(`qa.stream(${pause})`);
			console.log(`STREAM ${name} up pause=${pause || "none"} ${await times(10, UP)}`);
		}
		// Down from the last own message to the end while pieces come: the chat follows again.
		const FOLLOWS = "for (let i = 0; i < 5; i++) { qa.piece(); await qa.frames(3); } return qa.fromEnd() < 2;";
		if (part("down")) for (const pause of [120, 60, 30]) {
			await run(`qa.stream(${pause})`);
			for (const [how, press] of [["down", 'document.getElementById("nav-next").click()'], ["down twice", 'for (const type of ["click", "click", "dblclick"]) document.getElementById("nav-next").dispatchEvent(new MouseEvent(type, { bubbles: true }))']] as const) {
				console.log(`STREAM ${name} ${how} pause=${pause} ${await times(5, `(async () => { const row = qa.mine().at(-1), top = ${how === "down" ? "row.offsetTop - 8" : "0"}; if (Math.abs(qa.list.scrollTop - top) > 1) { const there = qa.still(() => Math.abs(qa.list.scrollTop - top) < 2); qa.list.scrollTop = top; await there; } await qa.frames(3); ${press}; await qa.still(() => qa.list.scrollTop > top + 40); ${FOLLOWS} })()`)}`);
			}
		}
		await run("qa.stream(60)");
		// Pressed again on the way: it still ends at a message of the user, and stays.
		if (part("again")) console.log(`STREAM ${name} up, again on the way ${await times(5, `(async () => { await qa.atEnd(); await qa.press("nav-prev"); await new Promise((ok) => qa.list.addEventListener("scroll", ok, { once: true })); const row = qa.before(); document.getElementById("nav-prev").click(); const how = await qa.still(() => (qa.at(row) ? "there" : qa.fromEnd() < 2 ? "back" : "")); for (let i = 0; i < 5; i++) { qa.piece(); await qa.frames(2); } return how === "there" && qa.at(row); })()`)}`);
		// The user's wheel on the way: up it stays where the user goes, down at the end it follows.
		// The answers of the parts before are long by now, further than a hand turns a wheel.
		if (part("wheel")) { await load(at); await run("qa.stream(60)"); }
		if (part("wheel")) for (const [how, delta, wanted] of [["wheel up on the way", -200, "qa.fromEnd() > 100"], ["wheel down on the way", 1500, "qa.fromEnd() < 2"]] as const) {
			let good = 0;
			for (let i = 0; i < 3; i++) {
				await run(`(async () => { await qa.atEnd(); await qa.press("nav-prev"); await new Promise((ok) => qa.list.addEventListener("scroll", ok, { once: true })); window.__wheels = 0; qa.list.addEventListener("wheel", () => window.__wheels++); window.__rest = qa.still(() => ${wanted}); })()`);
				// As a hand does: the wheel goes on until the list is where the user wants it.
				for (let turn = 0; turn < 12 && !(turn > 0 && await run(wanted)); turn++) await page("Input.dispatchMouseEvent", { type: "mouseWheel", x: 620, y: 300, deltaX: 0, deltaY: delta });
				const seen = await run(`(async () => { const how = await window.__rest; for (let i = 0; i < 5; i++) { qa.piece(); await qa.frames(3); } return how === true && ${wanted} ? true : { how, fromEnd: qa.fromEnd(), wheels: window.__wheels }; })()`);
				if (seen === true) good++; else console.log(`  ${JSON.stringify(seen)}`);
			}
			console.log(`STREAM ${name} ${how} ${good}/3`);
		}
		// Bug 895: the user's hand takes the list up from its end, slowly or in one turn. Counted: the list has left the end and stays away.
		if (part("hand")) for (const pause of [0, 120, 60, 30]) for (const [px, turns] of [[3, 40], [8, 30], [100, 1]] as const) {
			await load(at);
			await run(`qa.stream(${pause})`);
			let away = 0;
			for (let i = 0; i < 5; i++) {
				await run("qa.atEnd()");
				for (let turn = 0; turn < turns; turn++) await page("Input.dispatchMouseEvent", { type: "mouseWheel", x: 620, y: 300, deltaX: 0, deltaY: -px });
				if (await run("(async () => { for (let i = 0; i < 5; i++) { qa.piece(); await qa.frames(3); } return qa.fromEnd() > 50; })()") === true) away++;
			}
			console.log(`STREAM ${name} hand up ${px}px x${turns} pause=${pause || "none"} ${away}/5`);
		}
		await page("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
		if (part("reduced")) console.log(`STREAM ${name} up with reduced motion ${await times(5, UP)}`);
		await page("Emulation.setEmulatedMedia", { features: [] });
		// A browser that does not know scrollend: only the page is without it, the check still hears it.
		if (part("noend")) {
		await page("Page.navigate", { url: "about:blank" });
		const { identifier } = await page("Page.addScriptToEvaluateOnNewDocument", { source: "delete HTMLElement.prototype.onscrollend; delete Document.prototype.onscrollend; delete Window.prototype.onscrollend;" });
		await load(at);
		await run("qa.stream(60)");
		console.log(`STREAM ${name} up without scrollend (known=${await run('"onscrollend" in document.getElementById("messages")')}) ${await times(5, UP)}`);
		await page("Page.removeScriptToEvaluateOnNewDocument", { identifier });
		}
		// Older messages come in on the way up: the list goes on to the same message.
		let kept = 0;
		if (part("older")) for (let i = 0; i < 8; i++) {
			await load(at, "&older=1");
			const seen = await run(`(async () => {
				const { list } = qa, row = qa.mine()[1], low = row.offsetTop + 300;
				const there = qa.still(() => Math.abs(list.scrollTop - low) < 2); list.scrollTop = low; await there; await qa.frames(3);
				if (window.__older === null) { list.scrollTop = 100; await qa.still(); list.scrollTop = low; await qa.still(() => Math.abs(list.scrollTop - low) < 2); await qa.frames(3); }
				if (window.__older === null) return "no request";
				qa.stream(60); let steps = 0; const target = qa.before();
				const give = () => { if (++steps !== 1) return; list.removeEventListener("scroll", give); window.__sockets.at(-1).dispatchEvent(new MessageEvent("message", { data: JSON.stringify({ v: 1, id: "older", ts: new Date().toISOString(), conv: "main", type: "history", data: { conv: "main", mode: "before", hasMore: false, events: Array.from({ length: 6 }, (_, k) => ({ v: 1, id: "o" + k, seq: k - 10, ts: new Date(Date.now() - 9e7).toISOString(), conv: "main", type: k % 2 ? "message.final" : "message.user", data: k % 2 ? { itemId: "o" + k, text: "An older answer.\\n\\n".repeat(8) } : { text: "An older question" } })) } }) })); };
				list.addEventListener("scroll", give); document.getElementById("nav-prev").click();
				const how = await qa.still(() => steps >= 1 && qa.at(target)); await qa.frames(10); return qa.at(target) ? true : { how, steps, top: Math.round(list.scrollTop), goal: target.offsetTop - 8, rows: qa.mine().length };
			})()`);
			if (seen === true) kept++; else console.log(`  ${JSON.stringify(seen)}`);
		}
		if (part("older")) console.log(`STREAM ${name} up while older messages come in ${kept}/8`);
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
