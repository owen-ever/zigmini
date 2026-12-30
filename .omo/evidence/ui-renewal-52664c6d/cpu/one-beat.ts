// Work 52664c6d: in a real browser, all water of the page starts on one clock of 24 a second (runWater in web/sendwaves.js).
//   bun one-beat.ts <copy>   A copy is a folder with web/ and test/preview/ of this branch.
import { browser, preview } from "../motion/cdp.ts";

const [copy] = process.argv.slice(2);
if (!copy) throw new Error("usage: bun one-beat.ts <copy>");
const OFF = `(async () => {
	const water = () => document.getAnimations().filter((a) => a.effect.target.closest?.(".logo, .send-modes") && a.effect.getComputedTiming().iterations === Infinity);
	await Promise.all(water().map((a) => a.ready)); await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
	const beat = 1000 / 24, all = water();
	return { water: all.length, running: all.filter((a) => a.playState === "running").length, offTheClock: all.filter((a) => a.startTime !== null && Math.abs(a.startTime / beat - Math.round(a.startTime / beat)) > 1e-6).length };
})()`;
const HIDE = (hidden: boolean) => `(() => { Object.defineProperty(document, "hidden", { value: ${hidden}, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); })()`;
const STEPS: readonly (readonly [string, string, number, number])[] = [
	["the logo alone", "0", 6, 6],
	["the skill buttons open", '(async () => { const i = document.getElementById("input"), send = document.getElementById("send"); i.value = "Put the check results in a table."; i.focus(); i.dispatchEvent(new Event("input")); while (send.getAttribute("aria-haspopup") !== "menu") await new Promise(requestAnimationFrame); send.click(); if (!document.querySelector(".send-modes.open")) throw new Error("the ring did not open"); })()', 24, 24],
	["the page is covered", HIDE(true), 24, 0], ["the page is seen again", HIDE(false), 24, 24],
	["the other theme", 'document.documentElement.dataset.theme = "light"', 24, 24],
	["low-spec", 'document.documentElement.dataset.lite = ""', 0, 0], ["low-spec off again", "delete document.documentElement.dataset.lite", 24, 24],
];
const server = await preview(copy), chrome = await browser();
let failed = 0;
try {
	await chrome.size(1440, 900);
	await chrome.page("Page.navigate", { url: `http://127.0.0.1:${server.port}/?lang=en&decisions=0&work=empty&theme=dark` });
	await chrome.run('new Promise((ok) => { const look = () => (document.querySelector(".drawn > .logo .w") && document.getElementById("input") ? ok(true) : requestAnimationFrame(look)); look(); })');
	for (const [name, act, water, running] of STEPS) {
		await chrome.run(act);
		const seen = await chrome.run(OFF), good = seen.water === water && seen.running === running && seen.offTheClock === 0;
		if (!good) failed++;
		console.log(`BEAT ${good ? "PASS" : "FAIL"} ${name} ${JSON.stringify(seen)}`);
	}
} finally { await chrome.close(); server.child.kill(); await server.child.exited; }
console.log(`BEAT_DONE failed=${failed}`);
process.exit(failed === 0 ? 0 : 1);
