// Improvement 993: the detail of a card after a cut of the heavy slots, in the real page before the change and after it, in tabs of
// Aside that this script opens and closes:
//   zigmini heavy test --clean-env --limit 10 -- bun .omo/evidence/heavy-991-994-ba4b483e/web-shots.ts <folder for the pictures>
// The page is that of test/preview/pages-server.ts: no gateway, invented texts. Nothing is copied and nothing is pasted.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../..");
const out = process.argv[2];
if (!out) throw new Error("usage: bun web-shots.ts <folder for the pictures>");
mkdirSync(out, { recursive: true });

const before = mkdtempSync("/tmp/zgw-heavy-993-ba4b483e.");
const base = (await Bun.$`git -C ${ROOT} merge-base HEAD origin/dev`.text()).trim();
await Bun.$`git -C ${ROOT} archive ${base} web test/preview | tar -x -C ${before}`;
// The older page gets the feed of the new gateway: an open page during an update reads it that way.
await Bun.$`cp ${join(ROOT, "test/preview/pages-server.ts")} ${join(before, "test/preview/pages-server.ts")}`;

async function serve(root: string) {
	const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
	const port = probe.port!;
	await probe.stop(true);
	const child = Bun.spawn(["bun", join(root, "test/preview/pages-server.ts"), String(port)], { stdout: "pipe", stderr: "inherit" });
	await child.stdout.getReader().read();
	return { child, address: `http://127.0.0.1:${port}` };
}

const SHOTS = [
	{ name: "ko-light-1440", lang: "ko", theme: "light", work: "heavy", width: 1440 }, { name: "ko-dark-1440", lang: "ko", theme: "dark", work: "heavy", width: 1440 },
	{ name: "en-light-1440", lang: "en", theme: "light", work: "heavy", width: 1440 }, { name: "ko-light-360", lang: "ko", theme: "light", work: "heavy", width: 360 },
	{ name: "ko-light-1440-memory", lang: "ko", theme: "light", work: "heavy-memory", width: 1440 },
] as const;

/** Runs in Aside. It opens a tab for each picture and closes it. */
const script = (address: string, shots: readonly (typeof SHOTS)[number][]) => `
for (const s of ${JSON.stringify(shots)}) {
	const tab = await openTab("${address}/?decisions=0&lang=" + s.lang + "&theme=" + s.theme + "&work=" + s.work);
	try {
		await page.setViewportSize({ width: s.width, height: 900 });
		await page.waitForSelector(".ws-heavy", { state: "attached" });
		await page.evaluate(() => document.querySelector("#toggle-status").click());
		await sleep(600);
		const lines = await page.evaluate(() => {
			const card = [...document.querySelectorAll(".ws-node")].find((node) => node.querySelector(".ws-heavy"));
			card.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false }));
			card.dispatchEvent(new FocusEvent("focus"));
			const tip = document.querySelector("#work-status-tip"), box = tip.getBoundingClientRect();
			return { shown: !tip.hidden && box.width > 0, lines: [...tip.children].map((line) => line.textContent), outside: box.right > innerWidth || box.left < 0, wide: document.documentElement.scrollWidth > innerWidth };
		});
		await sleep(300);
		console.log("MEASURE " + JSON.stringify({ name: s.name, ...lines }));
		console.log("IMG " + s.name + " " + Buffer.from(await page.screenshot({})).toString("base64"));
	} catch (error) { console.log("FAILED " + s.name + " " + error.message); }
	finally { await closeTab(tab); }
}`;

const measures: Record<string, unknown[]> = {};
let failed = 0;
const pages = { before: await serve(before), after: await serve(ROOT) };
try {
	for (const [when, { address }] of Object.entries(pages)) {
		const run = Bun.spawn(["perl", "-e", "alarm shift; exec @ARGV", "118", "aside", "repl", script(address, SHOTS)], { stdout: "pipe", stderr: "pipe", cwd: before });
		const [said, complained] = await Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text(), run.exited]);
		for (const line of said.split("\n")) {
			const picture = /^IMG (\S+) (\S+)$/.exec(line);
			if (picture) await Bun.write(join(out, `web-${when}-${picture[1]}.png`), Buffer.from(picture[2]!, "base64"));
			else if (line.startsWith("MEASURE ")) (measures[when] ??= []).push(JSON.parse(line.slice(8)));
			else if (line.startsWith("FAILED ")) { failed++; console.log(`${when} ${line}`); }
		}
		if (!said.includes("MEASURE")) console.log(`${when}: ${complained.slice(0, 500)}`);
	}
} finally {
	for (const { child } of Object.values(pages)) { child.kill(); await child.exited; }
	rmSync(before, { recursive: true, force: true });
}
await Bun.write(join(import.meta.dir, "web-shots.json"), `${JSON.stringify(measures, null, "\t")}\n`);
const count = Object.values(measures).flat().length;
console.log(`WEB_SHOTS pictures=${count}/${SHOTS.length * 2} failed=${failed}`);
process.exit(count === SHOTS.length * 2 && failed === 0 ? 0 : 1);
