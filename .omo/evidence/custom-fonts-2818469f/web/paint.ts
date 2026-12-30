// Work 2818469f: how fast the page shows its text with each font, and what the browser keeps, in Aside background tabs.
//   bun paint.ts <fast|slow|update> <folder with the test fonts> <output folder> [end of a case name]
// fast: this computer. slow: the same through a 4 Mbit/s line with 50 ms of delay. update: the font's folder gets another version.
// Every case has its own gateway address, so the browser has nothing cached for the first load.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pick, ROOT, startRig, upload } from "../rig.ts";

const [mode, testFonts, out, only = ""] = process.argv.slice(2) as ["fast" | "slow" | "update", string, string, string?];
const BYTES_PER_SECOND = 4_000_000 / 8, DELAY_MS = 50, SLICE = 8 * 1024;
mkdirSync(out, { recursive: true });

/** A TCP front of the gateway. All answers share one line: each connection sends a slice in turn. Web sockets pass as they are. */
function slowLine(gatewayPort: number) {
	interface Line { readonly send: (bytes: Uint8Array) => void; readonly queue: Uint8Array[]; ended: boolean; readonly end: () => void }
	const lines = new Set<Line>();
	let credit = 0, last = performance.now();
	const pump = setInterval(() => {
		const now = performance.now();
		credit = Math.min(credit + (now - last) / 1000 * BYTES_PER_SECOND, BYTES_PER_SECOND / 10);
		last = now;
		for (let moved = true; moved && credit > 0;) {
			moved = false;
			for (const line of [...lines]) {
				const head = line.queue.shift();
				if (head === undefined) { if (line.ended) { lines.delete(line); line.end(); } continue; }
				const slice = head.subarray(0, SLICE);
				if (head.length > SLICE) line.queue.unshift(head.subarray(SLICE));
				// To the end of the round: the next tick goes on with the connection after this one, so none waits for another to finish.
				lines.delete(line);
				lines.add(line);
				line.send(slice);
				credit -= slice.length;
				moved = true;
				if (credit <= 0) break;
			}
		}
	}, 5);
	const server = Bun.listen<{ up: Promise<Bun.Socket> }>({
		hostname: "127.0.0.1", port: 0,
		socket: {
			open(client) {
				const pending: Uint8Array[] = [];
				const flush = () => { while (pending.length > 0) { const head = pending[0]!, sent = client.write(head); if (sent < head.length) { pending[0] = head.subarray(Math.max(0, sent)); return; } pending.shift(); } };
				const line: Line = { queue: [], ended: false, send: (bytes) => { pending.push(bytes); flush(); }, end: () => client.end() };
				lines.add(line);
				client.data = { up: Bun.connect({ hostname: "127.0.0.1", port: gatewayPort, socket: {
					data: (_, bytes) => { const copy = Uint8Array.from(bytes); setTimeout(() => line.queue.push(copy), DELAY_MS); },
					close: () => { setTimeout(() => { line.ended = true; }, DELAY_MS + 5); }, error: () => { line.ended = true; },
				} }) };
				(client as unknown as { flush: () => void }).flush = flush;
			},
			async data(client, bytes) { const copy = Uint8Array.from(bytes); (await client.data.up).write(copy); },
			drain(client) { (client as unknown as { flush: () => void }).flush(); },
			async close(client) { (await client.data.up.catch(() => null))?.end(); },
			error() {},
		},
	});
	return { port: server.port, stop: () => { clearInterval(pump); server.stop(true); } };
}

const LOOK = `
const look = (tab) => tab.evaluate(async (family) => {
	const text = () => document.body?.innerText.includes("The last line");
	const chatText = await new Promise((done) => {
		if (text()) return done(performance.now());
		new MutationObserver((_, observer) => { if (text()) { observer.disconnect(); done(performance.now()); } }).observe(document, { childList: true, subtree: true, characterData: true });
	});
	const box = () => [...document.querySelectorAll(".msg-text")].map((node) => Math.round(node.getBoundingClientRect().height));
	const here = () => family === "" || [...document.fonts].some((face) => face.status === "loaded" && face.family.replaceAll('"', "").startsWith(family));
	const wasLoading = !here(), before = box();
	while (!here()) await new Promise((done) => requestAnimationFrame(done));
	await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
	const shifts = await new Promise((done) => {
		const seen = [];
		const observer = new PerformanceObserver((list) => seen.push(...list.getEntries()));
		observer.observe({ type: "layout-shift", buffered: true });
		setTimeout(() => { observer.disconnect(); done(seen); }, 200);
	});
	const files = performance.getEntriesByType("resource").filter((entry) => entry.name.endsWith(".woff2") || /\\/api\\/settings\\/fonts\\/[0-9a-f]{32}$/.test(entry.name));
	return {
		firstPaint: Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? -1), chatText: Math.round(chatText),
		fonts: files.map((entry) => ({ name: entry.name.split("/").at(-1).slice(0, 24), from: Math.round(entry.startTime), to: Math.round(entry.responseEnd), bytes: entry.transferSize })),
		chatBeforeFont: wasLoading, messageHeights: wasLoading ? { before, after: box() } : "font was there first",
		layoutShift: { count: shifts.length, sum: Math.round(shifts.reduce((sum, entry) => sum + entry.value, 0) * 10000) / 10000, last: Math.round(shifts.at(-1)?.startTime ?? 0) },
		shiftAfterChat: shifts.filter((entry) => entry.startTime > chatText + 150).map((entry) => ({ at: Math.round(entry.startTime), value: Math.round(entry.value * 10000) / 10000 })),
		family: getComputedStyle(document.body).fontFamily.split(",")[0],
	};
}, EXPECT);
`;

/** Runs a script in Aside; the lines it prints as TAG{json}END come back by tag, pictures are written to the output folder. */
async function aside(script: string, seconds: number): Promise<Record<string, unknown>> {
	const child = Bun.spawn(["perl", "-e", "alarm shift; exec @ARGV", String(seconds), "aside", "repl", script], { stdout: "pipe", stderr: "pipe" });
	const [text, errors] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	await child.exited;
	const read: Record<string, unknown> = {};
	for (const [, tag, json] of text.matchAll(/^([A-Z_]+)(\{.*\})END$/gm)) read[tag!.toLowerCase()] = JSON.parse(json!);
	for (const [, name, data] of text.matchAll(/^PICTURE (\S+) (\S+)$/gm)) writeFileSync(join(out, `${name}.jpg`), Buffer.from(data!, "base64"));
	if (/error/i.test(text + errors)) read.error = (text + errors).replace(/PICTURE \S+ \S+/g, "").slice(-500);
	return read;
}

const visit = (url: string, name: string, pictures: boolean, expect: string) => `const EXPECT = ${JSON.stringify(expect)};
${LOOK}
let tab = (await openTab(${JSON.stringify(url)})) ?? page;
try {
	await tab.setViewportSize({ width: 1440, height: 900 });
	${pictures ? `
	const early = await tab.evaluate(async () => {
		while (!(document.body?.innerText.trim().length > 60)) await new Promise((done) => requestAnimationFrame(done));
		await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
		return { at: Math.round(performance.now()), fontsLoading: document.fonts.status === "loading" };
	});
	console.log("PICTURE ${name}-early " + Buffer.from(await tab.screenshot({ type: "jpeg", quality: 70 })).toString("base64"));
	console.log("EARLY" + JSON.stringify(early) + "END");` : ""}
	console.log("FIRST" + JSON.stringify(await look(tab)) + "END");
	${pictures ? `console.log("PICTURE ${name}-late " + Buffer.from(await tab.screenshot({ type: "jpeg", quality: 70 })).toString("base64"));` : ""}
	await tab.reload();
	console.log("RELOAD" + JSON.stringify(await look(tab)) + "END");
	await closeTab(tab);
	tab = (await openTab(${JSON.stringify(url)})) ?? page;
	console.log("REOPEN" + JSON.stringify(await look(tab)) + "END");
	await tab.evaluate(() => localStorage.clear());
} finally { await closeTab(tab); }
`;

/** `system`: no default font at all. `atOnce`: every font loads as soon as the page names it, also in a new browser. */
interface Case { readonly name: string; readonly file?: string; readonly system?: true; readonly atOnce?: true }
const DEFAULT: Case = { name: "pretendard" };
const NOTO: Case = { name: "noto-10mb", file: "NotoSansKR-wght.ttf" };

function change(file: string, from: RegExp, to: string) {
	const text = readFileSync(file, "utf8");
	if (!from.test(text)) throw new Error(`nothing to change in ${file}`);
	writeFileSync(file, text.replace(from, to));
}

async function measure({ name, file, system, atOnce }: Case, slow: boolean): Promise<Record<string, unknown>> {
	const copy = system || atOnce ? mkdtempSync(join(tmpdir(), "zgw-fonts-web-")) : null;
	if (copy !== null) {
		cpSync(join(ROOT, "web"), copy, { recursive: true });
		if (system) writeFileSync(join(copy, "vendor/pretendard-1.3.9/pretendardvariable.css"), "");
		if (atOnce) {
			change(join(copy, "index.html"), /(<script id="font-default-gate">).*?(<\/script>)/, "$1$2");
			change(join(copy, "fonts.js"), /held: true/, "held: false");
		}
	}
	const rig = await startRig("10.0.2.2", copy ?? undefined);
	const line = slow ? slowLine(Number(new URL(rig.web).port)) : null;
	try {
		if (file !== undefined) await pick(rig.web, await upload(rig.web, join(testFonts, file)));
		return { name, ...await aside(visit(line === null ? `${rig.web}/` : `http://127.0.0.1:${line.port}/`, `${mode}-${name}`, slow, system ? "" : file ? "zgw-font-" : "Pretendard Variable"), 100) };
	} finally {
		line?.stop();
		await rig.stop();
		if (copy !== null) rmSync(copy, { recursive: true, force: true });
	}
}

/** One gateway whose pages change the way an update changes them: the font's folder has another version, so its address is new. */
async function update(): Promise<Record<string, unknown>> {
	const web = mkdtempSync(join(tmpdir(), "zgw-fonts-web-"));
	cpSync(join(ROOT, "web"), web, { recursive: true });
	const rig = await startRig("10.0.2.2", web);
	const once = `const EXPECT = "Pretendard Variable";
${LOOK}
const tab = (await openTab(${JSON.stringify(`${rig.web}/`)})) ?? page;
try { console.log("LOOK" + JSON.stringify(await look(tab)) + "END"); } finally { await closeTab(tab); }`;
	try {
		const first = await aside(once, 40), again = await aside(once, 40);
		renameSync(join(web, "vendor/pretendard-1.3.9"), join(web, "vendor/pretendard-9.9.9"));
		const page = join(web, "index.html");
		writeFileSync(page, readFileSync(page, "utf8").replace("pretendard-1.3.9", "pretendard-9.9.9"));
		await rig.restart();
		return { first, again, afterUpdate: await aside(once, 40), afterUpdateAgain: await aside(once, 40) };
	} finally {
		await rig.stop();
		rmSync(web, { recursive: true, force: true });
	}
}

const results = mode === "update" ? await update()
	: mode === "slow" ? await Promise.all([{ name: "system-font", system: true } as const, DEFAULT, { ...DEFAULT, name: "pretendard-at-once", atOnce: true } as const, NOTO, { ...NOTO, name: "noto-10mb-at-once", atOnce: true } as const]
		.filter((one) => one.name.endsWith(only)).map((one) => measure(one, true)))
		: [await measure(DEFAULT, false), await measure({ name: "nanum-2mb", file: "NanumGothic-Regular.ttf" }, false), await measure(NOTO, false)];
writeFileSync(join(out, `paint-${mode}.json`), `${JSON.stringify({ width: 1440, ...(mode === "slow" ? { bytesPerSecond: BYTES_PER_SECOND, delayMs: DELAY_MS } : {}), results }, null, 2)}\n`);
console.log(JSON.stringify(results));
