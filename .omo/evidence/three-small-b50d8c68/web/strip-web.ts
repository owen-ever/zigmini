// Improvement 1062: the folded strip of the web page with and without an account at its five-hour limit, before the change (web/ of f7cfe929d) and
// after it, with invented accounts (test/preview/pages-server.ts).
//   bun .omo/evidence/three-small-b50d8c68/web/strip-web.ts <folder for the pictures> [names]
// `names` is a pattern: only the pictures and checks whose name matches it are made (all of them without it).
//
// The page stands in a frame of 1440x900 inside a page of this script, so the tab of the browser keeps its own size: no size of a tab is changed.
// Each page before and after the change has a small server here that hands everything on to its preview server, so the frame and the page around it
// come from one address and the page around it can read and measure the frame. Aside draws it in a tab of its own (aside repl) that is closed at the
// end. Nothing is copied or pasted. Every line that starts with STRIP says what was seen.
// Aside gives a picture as a JPEG, whatever it is asked for, and 8px more than the part it is asked for on every side. So the part that is asked for
// is 8px smaller than the picture that is wanted, and sips writes the JPEG again as a PNG: the pictures carry the marks of that compression.
//
// A picture is the whole page (<name>.png) and the upper right corner of it twice as large (close/<name>.png):
//   <before|after>-none-<ko|en>-<light|dark>      nobody is at a five-hour limit (usage=ok: the accounts have such limits, below 100%)
//   <before|after>-reached-<ko|en>-<light|dark>   one ChatGPT account has used all of its five hours (usage=ultra)
//   <before|after>-tip-<ko|en>-<light|dark>       the same with the pointer on the usage tile, so its tip is open
// Without a picture: <before|after>-html-unlimited (nobody has a five-hour limit at all), whose strip is compared like those of "none", and on the
// page after the change check-colours (the contrast of the mark in both themes) and check-timer (the mark goes at the reset, with nothing asked or pressed).
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const [out, only = ""] = process.argv.slice(2) as [string, string?];
if (!out) throw new Error("usage: bun strip-web.ts <folder for the pictures> [names]");
const wanted = new RegExp(only);
const root = join(import.meta.dir, "../../../..");
const BEFORE = "f7cfe929d";
mkdirSync(join(out, "close"), { recursive: true });

const free = () => { const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() }); const port = probe.port!; void probe.stop(true); return port; };
/** The preview server of the tree under [copy], with nothing of this session's environment. */
const preview = async (copy: string) => {
	const port = free();
	const env = { PATH: process.env.PATH!, HOME: process.env.HOME!, TMPDIR: process.env.TMPDIR ?? "/tmp", LANG: "en_US.UTF-8" };
	const child = Bun.spawn(["bun", join(copy, "test/preview/pages-server.ts"), String(port)], { env, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
	await child.stdout.getReader().read();
	return { port, child };
};

/** What the page around the frame does for the steps below. It runs in the browser. */
const HELPERS = String.raw`
const frame = document.getElementById("page"), box = document.getElementById("view"), cut = document.getElementById("cut");
const doc = () => frame.contentDocument;
const tile = () => doc().querySelector('[data-focus="usage"]');
const frames = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))));
const until = (test, ms = 15000) => new Promise((ok, fail) => {
	const end = performance.now() + ms;
	(function again() {
		let found = false;
		try { found = test(); } catch { found = false; }
		if (found) ok(true);
		else if (performance.now() > end) fail(new Error("waited too long for " + test));
		else requestAnimationFrame(again);
	})();
});
const rect = (node) => { const r = node.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 100) / 100); };
/** The part of the page that a close picture shows, and how much larger. The zoom of the frame makes its own lengths larger too, its place as well as its size. */
const CLOSE = { width: 460, height: 330, zoom: 2 };
/** What the browser tool adds around the part it takes a picture of. */
const PAD = 8;
let close = false;
const left = () => (close ? -(1440 - CLOSE.width) : 0);
window.strip = {
	/** Loads the page with [query], waits for its usage, folds the side column as a press on Fold does, and waits until nothing glides any more. */
	async open(query) {
		await new Promise((ok) => { frame.addEventListener("load", ok, { once: true }); frame.src = "/?decisions=1&work=normal&" + query; });
		await until(() => doc().querySelectorAll("#usage .usage-limit").length > 0 && tile().querySelector(".strip-value").textContent !== "-");
		doc().querySelector(".usage-fold").click();
		await until(() => doc().querySelector(".app").classList.contains("insight-folded"));
		// The fold button gives the keyboard focus to the strip. A picture shows the strip as it stands without a press.
		doc().activeElement.blur();
		await doc().fonts.ready;
		await Promise.all(doc().getAnimations().filter((motion) => motion instanceof frame.contentWindow.CSSTransition).map((motion) => motion.finished.catch(() => null)));
		await frames();
		return true;
	},
	/** "full": the whole page of 1440x900. "close": its upper right corner, twice as large. */
	async view(mode) {
		close = mode === "close";
		frame.style.zoom = close ? String(CLOSE.zoom) : "1";
		frame.style.left = left() + "px";
		const width = close ? CLOSE.width * CLOSE.zoom : 1440, height = close ? CLOSE.height * CLOSE.zoom : 900;
		cut.style.width = width + "px";
		cut.style.height = height + "px";
		box.style.width = width - PAD + "px";
		box.style.height = height - PAD + "px";
		await frames();
		return [frame.contentWindow.innerWidth, frame.contentWindow.innerHeight];
	},
	/** The middle of the usage tile in the tab's own coordinates, and the size of the tab. */
	point() {
		const zoom = close ? CLOSE.zoom : 1, inner = tile().getBoundingClientRect();
		return { x: Math.round((left() + inner.left + inner.width / 2) * zoom), y: Math.round((inner.top + inner.height / 2) * zoom), width: innerWidth, height: innerHeight };
	},
	/** A pointer event in the place of a pointer that cannot reach the tile. */
	over() { tile().dispatchEvent(new frame.contentWindow.PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" })); },
	async tipOpen() {
		await until(() => { const tip = doc().getElementById("zgw-tip"); return tip !== null && !tip.hidden && tip.textContent !== ""; }, 4000);
		await frames();
		return { tip: doc().getElementById("zgw-tip").textContent, side: doc().getElementById("zgw-tip").dataset.side, hover: tile().matches(":hover") };
	},
	/** What the strip shows and says, and where its parts are. */
	look() {
		const d = doc(), t = tile(), mark = d.querySelector(".strip-reached");
		return {
			folded: d.querySelector(".app").classList.contains("insight-folded"), value: t.querySelector(".strip-value").textContent, name: t.getAttribute("aria-label"), tip: t.getAttribute("data-tip"),
			marks: d.querySelectorAll(".strip-reached").length, mark: mark ? rect(mark) : null, tile: rect(t), parts: [...t.children].filter((part) => part !== mark).map(rect), strip: rect(d.querySelector(".strip")),
			usageRequests: frame.contentWindow.performance.getEntriesByType("resource").filter((entry) => entry.name.includes("/api/usage")).length, errors: frame.contentWindow.__errors,
		};
	},
	html() { return doc().getElementById("insight-strip").innerHTML; },
	/** The colour of the mark against what stands behind it, as contrast ratios (WCAG). */
	colours() {
		const d = doc(), view = frame.contentWindow, mark = d.querySelector(".strip-reached");
		const parse = (text) => { const n = text.match(/[\d.]+/g).map(Number); return { r: n[0], g: n[1], b: n[2], a: n[3] ?? 1 }; };
		const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
		const light = ({ r, g, b }) => { const [x, y, z] = [r, g, b].map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * x + 0.7152 * y + 0.0722 * z; };
		const ratio = (a, b) => { const [high, low] = [light(a), light(b)].sort((x, y) => y - x); return Math.round(((high + 0.05) / (low + 0.05)) * 100) / 100; };
		const of = (value) => { const probe = d.createElement("i"); probe.style.background = value; d.body.append(probe); const found = parse(view.getComputedStyle(probe).backgroundColor); probe.remove(); return found; };
		const page = of("var(--page)"), ink = parse(view.getComputedStyle(mark).backgroundColor);
		return { mark: view.getComputedStyle(mark).backgroundColor, page: view.getComputedStyle(d.querySelector(".insight-strip")).backgroundColor, onTile: ratio(ink, over(of("var(--bar)"), page)), onHover: ratio(ink, over(of("var(--hover)"), page)), onPress: ratio(ink, over(of("var(--press)"), page)) };
	},
	/** Waits until the mark is gone and says how long after the reset of the last usage answer that was. Nothing is pressed or asked meanwhile. */
	async gone() {
		const from = Date.now();
		const usage = await (await fetch("/__usage")).json();
		const reset = Date.parse(usage.accounts.flatMap((account) => account.windows).find((window) => window.seconds === 18000 && window.usedPercent === 100).resetsAt);
		const seen = new Promise((ok) => {
			const watch = new frame.contentWindow.MutationObserver(() => { if (doc().querySelectorAll(".strip-reached").length === 0) { watch.disconnect(); ok(Date.now()); } });
			watch.observe(doc().getElementById("insight-strip"), { childList: true, subtree: true });
		});
		const at = await Promise.race([seen, new Promise((ok) => setTimeout(() => ok(null), 40000))]);
		return { waitedMs: at === null ? null : at - from, afterResetMs: at === null ? null : at - reset };
	},
};
`;
const WRAP = `<!doctype html><meta charset="utf-8"><title>strip 1062</title><body style="margin:0;background:#777"><div id="cut" style="position:relative;overflow:hidden;width:1440px;height:900px"><div id="view" style="position:absolute;top:0;left:0;width:1432px;height:892px"><iframe id="page" style="position:absolute;top:0;left:0;width:1440px;height:900px;border:0" src="about:blank"></iframe></div></div><script>${HELPERS}</script>`;

/** What a step left: the pictures go to the folder, the notes (the HTML of a strip) stay here to be compared. */
const notes = new Map<string, string>();
type Relay = { readonly up: WebSocket; readonly early: string[] };
/** A server for the page around the frame. Everything else goes to the preview server at [target], the socket too, so both have one address. */
const front = (target: number) => {
	let usage = "{}";
	return Bun.serve<Relay>({
		hostname: "127.0.0.1", port: 0,
		async fetch(req, server) {
			const url = new URL(req.url);
			if (url.pathname === "/__strip") return new Response(WRAP, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
			if (url.pathname === "/__usage") return new Response(usage, { headers: { "content-type": "application/json" } });
			if (url.pathname.startsWith("/__shot/")) {
				const name = url.pathname.slice("/__shot/".length), file = join(out, `${name}.png`), taken = `${file}.jpg`;
				mkdirSync(dirname(file), { recursive: true });
				writeFileSync(taken, Buffer.from(await req.text(), "base64"));
				const made = Bun.spawn(["sips", "-s", "format", "png", taken, "--out", file], { env: process.env, stdin: "ignore", stdout: "ignore", stderr: "inherit" });
				if (await made.exited !== 0) console.log(`STRIP_FAILED sips could not write ${name}.png`);
				rmSync(taken);
				const head = readFileSync(file), size = `${head.readUInt32BE(16)}x${head.readUInt32BE(20)}`;
				if (size !== (name.startsWith("close/") ? "920x660" : "1440x900")) console.log(`STRIP_FAILED ${name}.png is ${size}`);
				return new Response("ok");
			}
			if (url.pathname.startsWith("/__note/")) { notes.set(url.pathname.slice("/__note/".length), await req.text()); return new Response("ok"); }
			if (url.pathname === "/ws") return server.upgrade(req, { data: { up: new WebSocket(`ws://127.0.0.1:${target}/ws${url.search}`), early: [] } }) ? undefined : new Response("upgrade failed", { status: 500 });
			const headers = new Headers(req.headers);
			headers.delete("host");
			const answer = await fetch(`http://127.0.0.1:${target}${url.pathname}${url.search}`, { method: req.method, headers, body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer() });
			if (url.pathname !== "/api/usage") return new Response(answer.body, { status: answer.status, headers: answer.headers });
			// The last usage answer is kept: it says when the limit of the page resets.
			usage = await answer.text();
			return new Response(usage, { status: answer.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
		},
		websocket: {
			open(socket) {
				const { up, early } = socket.data;
				up.addEventListener("open", () => { for (const message of early.splice(0)) up.send(message); });
				up.addEventListener("message", (event) => { socket.send(event.data as string); });
				up.addEventListener("close", () => socket.close());
			},
			message(socket, message) {
				const { up, early } = socket.data;
				if (up.readyState === WebSocket.OPEN) up.send(message);
				else early.push(String(message));
			},
			close(socket) { socket.data.up.close(); },
		},
	});
};

/** [name, what the page is asked to show, whether the tip is open]. The pictures with a tip come last: the pointer stays where it was put. */
type State = readonly [name: string, query: string, tip: boolean];
const statesOf = (which: string): State[] => {
	const looks = ["ko", "en"].flatMap((lang) => ["light", "dark"].map((theme) => [`${lang}-${theme}`, `lang=${lang}&theme=${theme}`] as const));
	return [
		...looks.map(([look, query]) => [`${which}-none-${look}`, `${query}&usage=ok`, false] as const),
		...looks.map(([look, query]) => [`${which}-reached-${look}`, `${query}&usage=ultra`, false] as const),
		[`${which}-html-unlimited`, "lang=ko&theme=light&usage=unlimited", false] as const,
		...looks.map(([look, query]) => [`${which}-tip-${look}`, `${query}&usage=ultra`, true] as const),
	].filter(([name]) => wanted.test(name));
};

/** Runs in the browser tool, where `openTab`, `closeTab` and `listBrowserTabs` are. No blank line and no line comment: the tool reads one line. */
const steps = async (port: number, which: string, states: State[], checks: string[]) => {
	const g = globalThis as any;
	const say = (name: string, value: unknown) => console.log("STRIP " + name + " " + JSON.stringify(value));
	const tab = await g.openTab("http://127.0.0.1:" + port + "/__strip");
	const call = (code: string) => tab.evaluate(code);
	say(which + " tab", { targetId: tab.targetId, size: await call("[innerWidth, innerHeight, devicePixelRatio, document.hidden]") });
	const post = (path: string, text: string) => call("fetch(\"/__" + path + "\", { method: \"POST\", body: " + JSON.stringify(text) + " }).then(() => 1)");
	const shoot = async (name: string) => post("shot/" + name, g.Buffer.from(await tab.locator("#view").screenshot({ type: "png" })).toString("base64"));
	const hover = async () => {
		const at = await call("strip.point()");
		if (at.x < at.width && at.y < at.height) { await tab.mouse.move(at.x - 4, at.y - 4); await tab.mouse.move(at.x, at.y); } else { await call("strip.over()"); say("the pointer cannot reach the tile in this tab, so a pointer event stood in for it", at); }
		return call("strip.tipOpen()");
	};
	try {
		for (const [name, query, tip] of states) {
			await call("strip.open(" + JSON.stringify(query) + ")");
			for (const mode of name.includes("-html-") ? [] : ["full", "close"]) {
				const inner = await call("strip.view(\"" + mode + "\")");
				if (tip) say(name + " " + mode + ", the tip that is open", await hover());
				await shoot(mode === "full" ? name : "close/" + name);
				if (inner[0] !== 1440 || inner[1] !== 900) say(name + " the page is not 1440x900", inner);
			}
			await call("strip.view(\"full\")");
			say(name, await call("strip.look()"));
			await post("note/" + name, await call("strip.html()"));
		}
		if (checks.includes("check-colours")) for (const theme of ["light", "dark"]) {
			await call("strip.open(\"lang=ko&usage=ultra&theme=" + theme + "\")");
			say("check-colours " + theme, await call("strip.colours()"));
		}
		if (checks.includes("check-timer")) {
			await call("strip.open(\"lang=ko&theme=light&usage=ultra&reset=10\")");
			const marked = await call("strip.look()");
			const waited = await call("strip.gone()");
			const after = await call("strip.look()");
			say("check-timer", { waited, marksBefore: marked.marks, marksAfter: after.marks, sameTile: JSON.stringify(marked.tile) === JSON.stringify(after.tile), sameParts: JSON.stringify(marked.parts) === JSON.stringify(after.parts), sameStrip: JSON.stringify(marked.strip) === JSON.stringify(after.strip), usageRequests: [marked.usageRequests, after.usageRequests], nameBefore: marked.name, nameAfter: after.name, tipBefore: marked.tip, tipAfter: after.tip, errors: after.errors });
		}
	} catch (e) {
		console.log("STRIP_FAILED " + (e as Error).message);
	} finally {
		await g.closeTab(tab);
		const left = (await g.listBrowserTabs()).filter((other: any) => other.targetId === tab.targetId).length;
		console.log("STRIP_TAB_CLOSED " + which + " " + tab.targetId + " left=" + left);
	}
};

const old = mkdtempSync(join(tmpdir(), "strip1062-before-"));
const running: { stop(): void | Promise<void> }[] = [];
try {
	const archive = Bun.spawn(["bash", "-c", 'git -C "$1" archive "$2" web | tar -x -C "$3"', "_", root, BEFORE, old], { env: process.env, stdin: "ignore", stdout: "inherit", stderr: "inherit" });
	if (await archive.exited !== 0) throw new Error("git archive failed");
	cpSync(join(root, "test/preview"), join(old, "test/preview"), { recursive: true });
	for (const [which, copy] of [["before", old], ["after", root]] as const) {
		const states = statesOf(which);
		const checks = which === "after" ? ["check-colours", "check-timer"].filter((name) => wanted.test(name)) : [];
		if (states.length === 0 && checks.length === 0) continue;
		const page = await preview(copy);
		running.push({ stop: async () => { page.child.kill(); await page.child.exited; } });
		const server = front(page.port);
		running.push({ stop: () => void server.stop(true) });
		const source = `await (${steps.toString()})(${server.port}, "${which}", ${JSON.stringify(states)}, ${JSON.stringify(checks)}).catch((e) => console.log("STRIP_FAILED " + e.message));`.split("\n").map((line) => line.trim()).filter(Boolean).join(" ");
		const aside = Bun.spawn([join(process.env.HOME!, ".local/bin/aside"), "repl"], { env: process.env, stdin: new Blob([`${source}\n`]), stdout: "pipe", stderr: "pipe" });
		const text = await new Response(aside.stdout).text() + await new Response(aside.stderr).text();
		await aside.exited;
		for (const line of text.split("\n")) if (/STRIP|rror/.test(line)) console.log(line.replaceAll(process.env.HOME!, "~").replace(/^repl > /, ""));
	}
	// The strip without an account at its limit has to be the same markup before and after the change.
	for (const [name, html] of notes) {
		const twin = name.startsWith("after-") && !name.includes("-reached-") && !name.includes("-tip-") ? notes.get(name.replace("after-", "before-")) : undefined;
		if (twin !== undefined) console.log(`STRIP same strip HTML before and after, ${name.slice("after-".length)}: ${twin === html} (${html.length} characters)`);
	}
	for (const name of ["after-reached-ko-light", "before-reached-ko-light"]) if (notes.has(name)) console.log(`STRIP strip HTML ${name}: ${notes.get(name)}`);
} finally {
	for (const part of running.reverse()) await part.stop();
	rmSync(old, { recursive: true, force: true });
	console.log("STRIP_SERVERS_STOPPED, the copy of the page before the change is removed");
}
