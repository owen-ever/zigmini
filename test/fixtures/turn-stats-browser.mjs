import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const url = new URL(process.argv[2]);
if (url.hostname !== "127.0.0.1") throw new Error("requires_test_owned_loopback_gateway");
const modulePath = process.env.ZGW_BROWSER_MODULE;
if (!modulePath) throw new Error("requires_explicit_browser_module");
const output = resolve(".omo/evidence/turn-stats-183/browser");
mkdirSync(output, { recursive: true });
const { loadOmowright } = await import(pathToFileURL(modulePath).href);
const { omowright } = await loadOmowright();
const session = await omowright.connectBrowserSkill({ name: "TPS 183 isolated QA", focused: false, width: 1440, height: 900 });
const report = [];
const ready = `new Promise((resolve,reject) => {
  const done = () => document.querySelectorAll(".turn-stats").length === 2;
  if (done()) { resolve(true); return; }
  const observer = new MutationObserver(() => {
    if (done()) { clearTimeout(timer); observer.disconnect(); resolve(true); }
  });
  const timer = setTimeout(() => { observer.disconnect(); reject(new Error("stats_not_rendered")); }, 15000);
  observer.observe(document.documentElement, {childList:true,subtree:true});
})`;
const inspect = `(() => {
  const notes = [...document.querySelectorAll(".turn-stats")];
  const nav = document.querySelector(".scroll-nav").getBoundingClientRect();
  const bodies = [...document.querySelectorAll(".msg-body")];
  const last = notes.at(-1).parentElement;
  const range = document.createRange();
  range.selectNodeContents(last);
  const selection = getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  const selected = selection.toString();
  selection.removeAllRanges();
  return {
    viewport:{width:innerWidth,height:innerHeight},
    overflow:document.documentElement.scrollWidth>innerWidth,
    overlappingNavigation:notes.some(node => {
      const r=node.getBoundingClientRect();
      return r.left<nav.right && r.right>nav.left && r.top<nav.bottom && r.bottom>nav.top;
    }),
    notes:notes.map(node => {
      const r=node.getBoundingClientRect();
      const s=getComputedStyle(node);
      return {label:node.getAttribute("aria-label"),role:node.getAttribute("role"),text:node.textContent,
        bounds:{x:r.x,y:r.y,width:r.width,height:r.height},font:s.fontSize,color:s.color};
    }),
    selectedAnswer:selected,
    selectionContainsStats:/tok\\/s|캐시 적중|모델 처리/.test(selected),
    plainAnswerHasStats:bodies.filter(node => node.textContent.includes("측정값이 없는 답변"))[0]?.querySelector(".turn-stats")!==null,
  };
})()`;
try {
	for (const [name, width, height, mobile] of [
		["desktop", 1440, 900, false],
		["mobile", 390, 844, true],
		["narrow", 320, 740, true],
	]) {
		await session.emulate({ overrides: { width, height, mobile } });
		await session.navigate(url.href, { waitUntil: "load" });
		const waited = await session.evaluate(ready, { awaitPromise: true, timeoutMs: 20_000 });
		if (!waited.ok) throw new Error(`readiness_failed:${name}`);
		const measured = await session.evaluate(inspect);
		if (!measured.ok) throw new Error(`inspect_failed:${name}`);
		const data = measured.value;
		if (data.overflow || data.overlappingNavigation || data.notes.length !== 2 || data.selectionContainsStats || data.plainAnswerHasStats ||
			data.notes.some(note => note.text !== "" || note.bounds.x < 0 || note.bounds.x + note.bounds.width > width + 1)) {
			throw new Error(`layout_or_selection_failed:${name}`);
		}
		const screenshot = await session.screenshot();
		writeFileSync(join(output, `${name}.png`), screenshot.buffer);
		report.push({ name, ...data, screenshot: `${name}.png`, screenshotWidth: screenshot.width, screenshotHeight: screenshot.height });
		console.log(`TPS_BROWSER_CAPTURE ${name} notes=${data.notes.length} selectionClean=true overflow=false`);
	}
	await session.reload();
	const restored = await session.evaluate(ready, { awaitPromise: true, timeoutMs: 20_000 });
	if (!restored.ok) throw new Error("replay_stats_missing");
	const repeated = await session.evaluate('document.querySelectorAll(".turn-stats").length');
	if (!repeated.ok || repeated.value !== 2) throw new Error("replay_stats_duplicated");
	writeFileSync(join(output, "report.json"), `${JSON.stringify({ source: "seeded display fixture; not native provider evidence", engine: "BrowserSkill", report, reloadNotes: repeated.value }, null, 2)}\n`);
	console.log("TPS_BROWSER_PASS");
} finally {
	try {
		await session.emulate({ off: true });
	} finally {
		await session.stop();
	}
}
