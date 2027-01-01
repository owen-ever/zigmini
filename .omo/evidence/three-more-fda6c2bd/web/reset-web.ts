// Bug 1065: the unfolded usage panel a few seconds after a five-hour limit at 100% has reset, before the change (web/ of beb9e9923) and after it, with
// invented accounts (test/preview/pages-server.ts).
//   bun .omo/evidence/three-more-fda6c2bd/web/reset-web.ts <folder for the pictures>
// The way is the one of ../../three-small-b50d8c68/web/strip-web.ts: the page stands in a frame of its own size inside a page of this script, a small server
// here hands everything on to the preview server, and Aside draws it in background tabs of its own (aside repl) that are closed at the end. Nothing is
// copied or pasted. Aside gives a JPEG with 8px more on every side than it was asked for; sips writes it as a PNG.
// The first usage answer of a page is given again to each later request, as the gateway gives a look again that it holds. Only "check-ask" gets a new value.
// Every line that starts with RESET says what was seen.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const out = process.argv[2];
if (!out) throw new Error("usage: bun reset-web.ts <folder for the pictures>");
const root = join(import.meta.dir, "../../../..");
mkdirSync(out, { recursive: true });
/** A view: the size of the page, the part of it that is taken (from the right), and how much larger. */
const VIEWS = { desktop: [1440, 900, 1440, 900, 1], panel: [1440, 900, 460, 440, 2], phone: [320, 568, 320, 568, 1.5] } as const;
type View = keyof typeof VIEWS;

const free = () => { const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() }); const port = probe.port!; void probe.stop(true); return port; };

/** What the page around the frame does for the steps below. It runs in the browser. */
const HELPERS = `
const VIEWS = ${JSON.stringify(VIEWS)}, PAD = 8;
const frame = document.getElementById("page"), box = document.getElementById("view"), cut = document.getElementById("cut");
const doc = () => frame.contentDocument, win = () => frame.contentWindow;
const frames = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(true))));
const until = (test, ms = 20000) => new Promise((ok, fail) => {
	const end = performance.now() + ms;
	(function again() {
		let found = false;
		try { found = test(); } catch { found = false; }
		if (found) ok(true);
		else if (performance.now() > end) fail(new Error("waited too long for " + test));
		else requestAnimationFrame(again);
	})();
});
const usage = async () => (await fetch("/__usage")).json();
let reset = 0;
window.shot = {
	view(name) {
		const [width, height, w, h, zoom] = VIEWS[name];
		Object.assign(frame.style, { width: width + "px", height: height + "px", zoom: String(zoom), left: w - width + "px" });
		Object.assign(cut.style, { width: w * zoom + "px", height: h * zoom + "px" });
		Object.assign(box.style, { width: w * zoom - PAD + "px", height: h * zoom - PAD + "px" });
		return frames();
	},
	/** Loads the page, opens the Work screen on a phone, where the usage is, and waits until [late] ms after the reset. */
	async open(query, phone, details, late) {
		await new Promise((ok) => { frame.addEventListener("load", ok, { once: true }); frame.src = "/?decisions=1&work=normal&usage=ultra&reset=4&" + query; });
		await until(() => doc().querySelectorAll("#usage .usage-limit").length > 0);
		if (phone) doc().getElementById("toggle-status").click();
		if (details) doc().querySelector('[data-focus="details:chatgpt:5h"]').click();
		doc().activeElement.blur();
		await doc().fonts.ready;
		reset = (await usage()).reset;
		await until(() => Date.now() >= reset + late);
		await frames();
		return true;
	},
	/** What the panel says, and whether a part of it is wider than its place or lies on another one. */
	look() {
		const panel = doc().getElementById("usage"), rect = (node) => node.getBoundingClientRect(), shown = (node) => rect(node).width > 0 && !node.classList.contains("sr-only");
		const rows = [...panel.querySelectorAll(".usage-account, .usage-window")].filter(shown), wrong = [];
		for (const row of rows) {
			const parts = [...row.children].filter(shown), place = rect(row);
			parts.forEach((part, at) => {
				if (rect(part).right > place.right + 0.5 || rect(part).left < place.left - 0.5 || part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 0) wrong.push(part.className + " is too wide");
				if (at > 0 && rect(part).top < rect(parts[at - 1]).bottom - 1) wrong.push(part.className + " lies on " + parts[at - 1].className);
			});
		}
		return {
			afterResetMs: Date.now() - reset, size: [win().innerWidth, win().innerHeight], rows: rows.map((row) => row.innerText.replace(/\\s+/g, " ").trim()), heights: rows.map((row) => Math.round(rect(row).height)),
			said: [...panel.querySelectorAll(".usage-account .sr-only")].map((node) => node.textContent), wrong, sideways: doc().documentElement.scrollWidth > win().innerWidth || panel.scrollWidth > panel.clientWidth, errors: win().__errors,
		};
	},
	async asks() { return { ...(await usage()), now: Date.now() - reset }; },
	/** Waits for the new value, and then for ten seconds more in which no other request may come. */
	async renewed() {
		await until(() => doc().querySelectorAll("#usage .usage-word").length === 0);
		const seen = Date.now() - reset;
		await until(() => Date.now() > reset + seen + 10000);
		return { shownAfterResetMs: seen, ...(await usage()) };
	},
};
`;
const WRAP = `<!doctype html><meta charset="utf-8"><title>usage 1065</title><body style="margin:0;background:#777"><div id="cut" style="position:relative;overflow:hidden"><div id="view" style="position:absolute;top:0;left:0"><iframe id="page" style="position:absolute;top:0;left:0;border:0" src="about:blank"></iframe></div></div><script>${HELPERS}</script>`;

type Relay = { readonly up: WebSocket; readonly early: string[] };
type Answer = { readonly accounts: { readonly windows: { readonly seconds: number; usedPercent: number; resetsAt: string }[] }[]; readAt: string };
const session = (answer: Answer) => answer.accounts.flatMap((account) => account.windows).find((window) => window.seconds === 18_000)!;
/** A server for the page around the frame. Everything else goes to the preview server at [target], the socket too, so both have one address. */
const front = (target: number) => {
	let asked = "", first: Answer | null = null, requests: number[] = [], reset = 0;
	return Bun.serve<Relay>({
		hostname: "127.0.0.1", port: 0,
		async fetch(req, server) {
			const url = new URL(req.url);
			if (url.pathname === "/__page") return new Response(WRAP, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
			if (url.pathname === "/__usage") return Response.json({ reset, requestsAfterResetMs: requests.map((at) => at - reset) });
			if (url.pathname.startsWith("/__shot/")) {
				const file = join(out, url.pathname.slice("/__shot/".length) + ".png"), taken = file + ".jpg";
				writeFileSync(taken, Buffer.from(await req.text(), "base64"));
				const made = Bun.spawn(["sips", "-s", "format", "png", taken, "--out", file], { stdin: "ignore", stdout: "ignore", stderr: "inherit" });
				if (await made.exited !== 0) console.log("RESET_FAILED sips " + file.slice(out.length));
				rmSync(taken);
				const head = readFileSync(file);
				console.log("RESET picture " + file.slice(out.length + 1) + " " + head.readUInt32BE(16) + "x" + head.readUInt32BE(20));
				return new Response("ok");
			}
			if (url.pathname === "/ws") return server.upgrade(req, { data: { up: new WebSocket("ws://127.0.0.1:" + target + "/ws" + url.search), early: [] } }) ? undefined : new Response("upgrade failed", { status: 500 });
			const headers = new Headers(req.headers);
			headers.delete("host");
			const answer = await fetch("http://127.0.0.1:" + target + url.pathname + url.search, { method: req.method, headers, body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer() });
			if (url.pathname !== "/api/usage") return new Response(answer.body, { status: answer.status, headers: answer.headers });
			const from = req.headers.get("referer") ?? "";
			const next = await answer.json() as Answer;
			if (from !== asked) { asked = from; first = next; requests = []; reset = Date.parse(session(next).resetsAt); }
			requests.push(Date.now());
			if (requests.length > 1 && from.includes("check-ask")) {
				Object.assign(session(next), { usedPercent: 2, resetsAt: new Date(Date.now() + 17_900_000).toISOString() });
				return Response.json({ ...next, readAt: new Date().toISOString() });
			}
			return Response.json(first);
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

type State = { readonly name: string; readonly query: string; readonly views: readonly View[]; readonly details?: true };
/** Runs in the browser tool, where openTab, closeTab and listBrowserTabs are. No blank line and no line comment: the tool reads one line. */
const steps = async (port: number, states: State[]) => {
	const g = globalThis as any;
	const say = (name: string, value: unknown) => console.log("RESET " + name + " " + JSON.stringify(value));
	const tab = await g.openTab("http://127.0.0.1:" + port + "/__page");
	const call = (code: string) => tab.evaluate(code);
	say("tab", await call("[innerWidth, innerHeight, devicePixelRatio, document.hidden]"));
	try {
		for (const { name, query, views, details } of states) {
			await call("shot.view(\"" + views[0] + "\")");
			await call("shot.open(" + JSON.stringify(query + "&name=" + name) + ", " + (views[0] === "phone") + ", " + (details === true) + ", 1500)");
			say(name, await call("shot.look()"));
			for (const view of views) {
				await call("shot.view(\"" + view + "\")");
				const data = g.Buffer.from(await tab.locator("#view").screenshot({ type: "png" })).toString("base64");
				await call("fetch(\"/__shot/" + name + "-" + view + "\", { method: \"POST\", body: " + JSON.stringify(data) + " }).then(() => 1)");
			}
			say(name + " requests by then", await call("shot.asks()"));
			if (name.includes("check-ask")) { say("check-ask, the new value", await call("shot.renewed()")); say("check-ask after it", await call("shot.look()")); }
		}
	} catch (e) {
		console.log("RESET_FAILED " + (e as Error).message);
	} finally {
		await g.closeTab(tab);
		const left = (await g.listBrowserTabs()).filter((other: any) => other.targetId === tab.targetId).length;
		console.log("RESET_TAB_CLOSED left=" + left);
	}
};

const old = mkdtempSync(join(tmpdir(), "usage1065-before-"));
const running: (() => unknown)[] = [];
try {
	const archive = Bun.spawn(["bash", "-c", 'git -C "$1" archive beb9e9923 web | tar -x -C "$2"', "_", root, old], { stdin: "ignore", stdout: "inherit", stderr: "inherit" });
	if (await archive.exited !== 0) throw new Error("git archive failed");
	cpSync(join(root, "test/preview"), join(old, "test/preview"), { recursive: true });
	const looks = ["ko", "en"].flatMap((lang) => ["light", "dark"].map((theme) => [lang + "-" + theme, "lang=" + lang + "&theme=" + theme] as const));
	for (const [which, copy] of [["before", old], ["after", root]] as const) {
		const port = free();
		const env = { PATH: process.env.PATH!, HOME: process.env.HOME!, TMPDIR: process.env.TMPDIR ?? "/tmp", LANG: "en_US.UTF-8" };
		const child = Bun.spawn(["bun", join(copy, "test/preview/pages-server.ts"), String(port)], { env, stdin: "ignore", stdout: "pipe", stderr: "inherit" });
		running.push(async () => { child.kill(); await child.exited; });
		await child.stdout.getReader().read();
		const server = front(port);
		running.push(() => server.stop(true));
		const shots: State[][] = [
			looks.map(([look, query]) => ({ name: which + "-" + look, query, views: ["desktop", "panel"] })), looks.map(([look, query]) => ({ name: which + "-" + look, query, views: ["phone"] })),
			[
				{ name: which + "-details-ko-light", query: looks[0]![1], views: ["panel"], details: true }, { name: which + "-details-en-dark", query: looks[3]![1], views: ["phone"], details: true },
				...(which === "after" ? [{ name: "after-check-ask", query: looks[0]![1], views: ["panel"] } as const] : []),
			],
		];
		// Aside ends a call after two minutes, so each group is a call and a tab of its own.
		for (const states of shots) {
			const source = ("await (" + steps.toString() + ")(" + server.port + ", " + JSON.stringify(states) + ").catch((e) => console.log(\"RESET_FAILED \" + e.message));").split("\n").map((line) => line.trim()).filter(Boolean).join(" ");
			const aside = Bun.spawn([join(process.env.HOME!, ".local/bin/aside"), "repl"], { stdin: new Blob([source + "\n"]), stdout: "pipe", stderr: "pipe" });
			const text = await new Response(aside.stdout).text() + await new Response(aside.stderr).text();
			await aside.exited;
			for (const line of text.split("\n")) if (/RESET|rror/.test(line)) console.log(line.replaceAll(process.env.HOME!, "~").replace(/^repl > /, ""));
		}
	}
} finally {
	for (const stop of running.reverse()) await stop();
	rmSync(old, { recursive: true, force: true });
	console.log("RESET_SERVERS_STOPPED, the copy of the page before the change is removed");
}
