// Work cabd5bf9: opens the pills several times on a wide and on a phone page, reads the starts, takes pictures, and checks every stop.
//   bun check.ts <pages folder> <out folder>
// An own headless Chrome, because a tab in the background of the user's browser is a covered page, where the water stands still.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chrome, sleep } from "./chrome.ts";
const [pages, out] = process.argv.slice(2);
if (!pages || !out) throw new Error("usage: bun check.ts <pages> <out>");
mkdirSync(out, { recursive: true });
const report: Record<string, unknown>[] = [];
const note = (row: Record<string, unknown>) => { report.push(row); console.log("ROW " + JSON.stringify(row)); };
let failed = false;
for (const [size, width, height] of [["wide", 1280, 800], ["phone", 390, 844]] as const) {
	const c = await chrome(pages, width, height);
	try {
		for (const build of ["before", "after"]) {
			const p = await c.open(build + ".html", 2);
			const box = await p.js('(() => { const r = document.querySelector(".send-modes").getBoundingClientRect(); return { x: r.right - 190, y: r.top - 8, width: 200, height: r.height + 16 }; })()');
			const leads: number[] = [], firsts: number[] = [];
			for (let i = 0; i < 6; i++) {
				await p.js("PILLS.close()"); await sleep(300);
				await p.js("PILLS.open()"); await sleep(900);
				const at: number[][] = await p.js("PILLS.at()");
				// The slide and the bob of a layer share one start, so each pill answers the same number twice.
				if (at.some((pill) => pill.length !== 2 || pill[0] !== pill[1])) throw new Error("starts differ inside a pill: " + JSON.stringify(at));
				leads.push(at[1]![0]! - at[0]![0]!); firsts.push(at[0]![0]!);
				const { data } = await p.S("Page.captureScreenshot", { format: "png", clip: { ...box, scale: 1 } });
				await Bun.write(join(out, `${size}-${build}-${i}.png`), Buffer.from(data, "base64"));
			}
			const good = build === "before" ? leads.every((lead) => lead === 0) : leads.every((lead) => lead >= 40 && lead <= 69) && new Set(firsts).size > 1;
			failed ||= !good;
			note({ size, build, leads, firsts, good });
			const states: Record<string, string[]> = { open: await p.js("PILLS.running()") };
			await p.js('Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange"))');
			states.covered = await p.js("PILLS.running()");
			await p.js('delete document.hidden; document.dispatchEvent(new Event("visibilitychange"))');
			states.seenAgain = await p.js("PILLS.running()");
			await p.js('document.querySelector(".send-mode.swarm").hidden = true'); states.swarmHidden = await p.js("PILLS.running()");
			await p.js('document.querySelector(".send-mode.swarm").hidden = false; PILLS.close()'); await sleep(300); states.closed = await p.js("PILLS.running()");
			await p.S("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
			await p.js("PILLS.open()"); await sleep(300); states.reducedMotion = await p.js("PILLS.running()");
			note({ size, build, stops: Object.fromEntries(Object.entries(states).map(([name, list]) => [name, { running: list.filter((s) => s === "running").length, paused: list.filter((s) => s === "paused").length }])) });
			await p.shut();
		}
	} catch (e) { failed = true; console.log("CHECK_FAILED " + (e as Error).message); } finally { console.log(size, await c.close()); }
	const [before, after] = report.filter((row) => row.size === size && row.stops).map((row) => JSON.stringify(row.stops));
	if (before !== after || !before) { failed = true; console.log("STOPS_DIFFER " + size); }
}
await Bun.write(join(out, "check.json"), JSON.stringify(report, null, 2) + "\n");
console.log(failed ? "CHECK FAIL" : "CHECK PASS");
process.exit(failed ? 1 : 0);
