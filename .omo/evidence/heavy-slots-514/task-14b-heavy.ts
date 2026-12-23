// Improvement 514 todo 14, card lines: heavy check (kind: test). Run from the worktree root through the known-good launcher:
//   env -u ZIGMINI_HOME -u ZGW_HOME bun ~/Developer/zigmini-gateway-wt/heavy-known-good-a094f6da/host/heavy-slot.ts run test --clean-env --limit 20 -- bun .omo/evidence/heavy-slots-514/task-14b-heavy.ts [output-folder]
// Starts the isolated inbox gateway of the test fixtures (temp home, own ports, the test engine, the fake model: no paid model),
// opens its real page in an Aside tab of its own (`aside repl`, the first browser of the QA order) and hands the page's own
// message handler one `work.status` frame with a stubbed feed: a card that holds (expected end, basis, changed input), a card
// that waits (position, expected start, basis, operator priority), a card without estimates, a card in the older gateway's
// shape, a card without a use, the main session with a use, and the capacity. For Korean and English, 1440x900 and 390x844,
// light and dark it opens the detail of five targets, saves a PNG of each and fails when a line differs from the line the page's
// module gives for the same feed, is cut, overlaps another line or its own card, or leaves the region or the screen. Every tab
// it opens is closed with its emulation cleared, and the gateway and its temp home are removed. The PNGs and the full result go
// to the output folder, which must be outside the repository (default: a new folder under TMPDIR).
// `--dry-run` starts no gateway, engine or browser: it checks the stub against the real parser, the judge on good, cut and
// overlapping details, the syntax of every program and the page code the delivery relies on.
// Prints one JSON line; exit 1 on a failed step.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { setLanguage } from "../../../web/i18n.js";
import { applyWorkStatusSnapshot, beginGeneration, createWorkStatus, parseWorkStatus, workStatusView } from "../../../web/workstatus.js";

const ROOT = resolve(import.meta.dir, "../../..");
const DRY = process.argv.includes("--dry-run");
const OUT = resolve(process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? join(tmpdir(), `zgw-hs514-t14b-web-${Date.now().toString(36)}`));
const ID = `t14b${Date.now().toString(36)}`;
const STEP_LIMIT_S = 180;
const MIN = 60_000;
const LANGS = ["ko", "en"] as const;
const VIEWPORTS = [[1440, 900], [390, 844]] as const;
const SCHEMES = ["light", "dark"] as const;
type Lang = (typeof LANGS)[number];

const TITLES: Readonly<Record<Lang, readonly [string, string, string, string, string]>> = {
	ko: ["전체 시험을 돌리는 작업", "뮤테이션 시험을 기다리는 작업", "예상 시간이 없는 빌드 작업", "옛 게이트웨이 형식의 작업", "헤비슬롯을 쓰지 않는 작업"],
	en: ["Work that runs the full tests", "Work that waits for mutation tests", "Build work without an estimate", "Work in the older gateway's shape", "Work that uses no heavy slot"],
};
const TARGETS = [
	{ name: "holding", row: "work:hs514-hold", selector: '#work-status-graph .ws-node[data-slot="0"]' },
	{ name: "waiting-priority", row: "work:hs514-wait", selector: '#work-status-graph .ws-node[data-slot="1"]' },
	{ name: "no-estimate", row: "work:hs514-none", selector: '#work-status-graph .ws-node[data-slot="2"]' },
	{ name: "older-gateway", row: "work:hs514-old", selector: '#work-status-graph .ws-node[data-slot="3"]' },
	{ name: "main", row: "session:main", selector: "#work-status-graph .ws-heavy-main" },
] as const;
const IDLE_ROW = "work:hs514-idle";

interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
interface Detail {
	readonly shown: boolean;
	readonly key: string | null;
	readonly label: string | null;
	readonly lines: readonly { readonly text: string; readonly box: Box; readonly cut: boolean }[];
	readonly tip: Box;
	readonly tipCut: boolean;
	readonly target: Box;
	readonly region: Box;
	readonly viewport: readonly [number, number];
}
interface Spec { readonly lang: Lang; readonly width: number; readonly height: number; readonly scheme: (typeof SCHEMES)[number] }
interface Step { readonly name: string; readonly ok: boolean; readonly problems: readonly string[]; readonly checks: number; readonly shots: readonly string[]; readonly ms: number }

const home = (text: string) => process.env.HOME ? text.replaceAll(process.env.HOME, "~") : text;
const label = (spec: Spec) => `${spec.lang}-${spec.width}x${spec.height}-${spec.scheme}`;
const spoken = (lines: readonly string[]) => lines.map((line) => `, ${line}`).join("");

/**
 * The stubbed feed: every case of the card lines on one board. Times are set from [now]; the starts are 150 and 90 minutes old,
 * so their relative text stays the same for the half hour a run may take.
 */
function stubFeed(now: number, lang: Lang) {
	const at = (minutes: number) => new Date(now + minutes * MIN).toISOString();
	const [hold, wait, none, old, idle] = TITLES[lang];
	const work = (id: string, title: string, heavy?: unknown) => ({ kind: "work", id, conv: "main", title, state: "running", updatedAt: at(-3), reported: 0, ...(heavy ? { heavy } : {}) });
	const slots = [
		work("hs514-hold", hold, { holding: [{ kind: "test", slots: ["test-1", "total-1"], command: "bun run test:all", startedAt: at(-150), expectedEndAt: at(40), basis: { runs: 5 }, inputChangedAt: at(-20) }], waiting: [] }),
		work("hs514-wait", wait, { holding: [], waiting: [{ kind: "mutation", command: "bun run test:mutation", startedAt: at(-90), position: 2, expectedStartAt: at(55), basis: { files: 12 }, prioritized: true, passedBy: 1 }] }),
		work("hs514-none", none, { holding: [{ kind: "build", slots: ["build-1", "total-2"], command: "bun run build", startedAt: at(-150), expectedEndAt: null, basis: null, inputChangedAt: null }],
			waiting: [{ kind: "test", command: "bun test test/unit", startedAt: at(-90), position: 3, expectedStartAt: null, basis: null, prioritized: false, passedBy: 0 }] }),
		work("hs514-old", old, { holding: [{ kind: "android", slots: ["android-1", "total-3"], command: "./android/build.sh test", startedAt: at(-150) }], waiting: [] }),
		work("hs514-idle", idle),
	];
	const main = { kind: "session", id: "main", conv: "main", title: "main", state: "running", updatedAt: at(-3),
		heavy: { holding: [{ kind: "omo-check", slots: ["omo-check-1", "total-4"], command: "bun host/omo-check/check.ts", startedAt: at(-150), expectedEndAt: at(10), basis: { runs: 3 }, inputChangedAt: null }], waiting: [] } };
	return { rev: 2 ** 40, items: [main, ...slots], slots: [...slots, null], queued: 0, heavyCapacity: { total: 4, used: 4, reason: "memory_pressure" } };
}

/** The detail lines of every row, as the page's own module makes them from [feed] in [lang] at [now] (in this process's zone). */
function expectedLines(feed: unknown, lang: Lang, now: number): Map<string, readonly string[]> {
	setLanguage(lang);
	const status = createWorkStatus();
	if (!applyWorkStatusSnapshot(status, beginGeneration(status), { workStatus: feed })) throw new Error("the stub feed does not pass the page's parser");
	const view = workStatusView(status, new Map(), now);
	return new Map([view.publisher, ...view.slots].flatMap((row) => (row ? [[row.key, row.heavyLines] as const] : [])));
}

/** What is wrong with one opened detail; empty when its lines are the expected ones, whole, apart and inside the region and the screen. */
function judgeDetail(detail: Detail | null, expected: readonly string[]): string[] {
	if (!detail?.shown) return ["the detail did not open, or a redraw closed it twice"];
	const problems: string[] = [];
	const texts = detail.lines.map((line) => line.text);
	if (JSON.stringify(texts) !== JSON.stringify(expected)) problems.push(`lines differ: ${JSON.stringify(texts)}, expected ${JSON.stringify(expected)}`);
	if (!detail.label?.endsWith(spoken(expected))) problems.push("the spoken label does not end with the lines of the detail");
	const inside = (inner: Box, outer: Box) => inner.left >= outer.left - 1 && inner.right <= outer.right + 1 && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
	if (detail.tipCut || detail.lines.some((line) => line.cut)) problems.push("a line is cut");
	if (detail.lines.some((line) => !inside(line.box, detail.tip))) problems.push("a line leaves the detail box");
	if (!inside(detail.tip, detail.region)) problems.push("the detail leaves the work status region");
	if (!inside(detail.tip, { left: 0, top: 0, right: detail.viewport[0], bottom: detail.viewport[1] })) problems.push("the detail leaves the screen");
	detail.lines.forEach((line, index) => {
		const next = detail.lines[index + 1];
		if (next && next.box.top < line.box.bottom - 0.5) problems.push(`line ${index + 2} overlaps line ${index + 1}`);
	});
	const { tip, target } = detail;
	if (tip.bottom > target.top + 1 && tip.top < target.bottom - 1 && tip.right > target.left + 1 && tip.left < target.right - 1) problems.push("the detail overlaps its own card");
	return problems;
}

/**
 * Runs in the page. Hands [frame] to the message handler of the page's live socket: the page reports its presence on `pageshow`,
 * and that send shows which socket is live. The frame then takes the page's own path (onServerEvent, the revision gate, the
 * render), so the page keeps the stubbed feed through its 30 s redraws.
 */
function deliverInPage(frame: string): string {
	const proto = WebSocket.prototype;
	const send = proto.send;
	const seen: WebSocket[] = [];
	proto.send = function (this: WebSocket, data: Parameters<WebSocket["send"]>[0]) {
		seen.push(this);
		return send.call(this, data);
	};
	try {
		window.dispatchEvent(new Event("pageshow"));
	} finally {
		proto.send = send;
	}
	const socket = seen[0];
	if (!socket) return "no_live_socket";
	if (typeof socket.onmessage !== "function") return "no_message_handler";
	socket.onmessage.call(socket, new MessageEvent("message", { data: frame }));
	return "delivered";
}

/** Runs in the page. Opens the detail of the element at [selector] as a pointer does and reads it back in the same task. */
function openDetailInPage(selector: string) {
	const element = document.querySelector(selector);
	const tip = document.getElementById("work-status-tip");
	const region = document.getElementById("work-status");
	const box = (node: Element) => {
		const rect = node.getBoundingClientRect();
		return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
	};
	const none = { left: 0, top: 0, right: 0, bottom: 0 };
	if (!element || !tip || !region) return { shown: false, key: null, label: null, lines: [], tip: none, tipCut: false, target: none, region: none, viewport: [innerWidth, innerHeight] };
	element.dispatchEvent(new PointerEvent("pointerenter", { pointerType: "mouse" }));
	const cut = (node: Element) => node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1;
	return {
		shown: !tip.hidden, key: tip.dataset.key ?? null, label: element.getAttribute("aria-label"),
		lines: [...tip.querySelectorAll(".ws-tip-heavy")].map((node) => ({ text: node.textContent ?? "", box: box(node), cut: cut(node) })),
		tip: box(tip), tipCut: cut(tip), target: box(element), region: box(region), viewport: [innerWidth, innerHeight],
	};
}

/** Runs in the page. Closes the detail of the element at [selector] as a leaving pointer does. */
function closeDetailInPage(selector: string): boolean {
	document.querySelector(selector)?.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" }));
	return true;
}

const call = (fn: (argument: string) => unknown, argument: string) => `(${fn.toString()})(${JSON.stringify(argument)})`;

/** One `aside repl` program: its own tab, the emulation, the stubbed feed, the details, then the cleanup of everything it set. */
function program(webUrl: string, spec: Spec, feed: unknown): string {
	const frame = JSON.stringify({ id: `w-${ID}`, ts: new Date().toISOString(), conv: "*", type: "work.status", data: feed });
	const targets = TARGETS.map(({ name, selector }) => ({ name, open: call(openDetailInPage, selector), close: call(closeDetailInPage, selector) }));
	return `await (async () => {
const WEB = ${JSON.stringify(webUrl)}, ID = ${JSON.stringify(ID)}, LABEL = ${JSON.stringify(label(spec))}, LANG = ${JSON.stringify(spec.lang)};
const WIDTH = ${spec.width}, HEIGHT = ${spec.height}, SCHEME = ${JSON.stringify(spec.scheme)};
const DELIVER = ${JSON.stringify(call(deliverInPage, frame))};
const TARGETS = ${JSON.stringify(targets)};
` + String.raw`let tab = null, reference = null, owned = null, activeBefore = null;
const check = (name, pass, detail) => console.log("CHECK " + JSON.stringify({ name, pass: Boolean(pass), detail }));
const evaluate = (code) => owned.evaluate(code);
const shown = (selector) => "(() => { const e = document.querySelector(" + JSON.stringify(selector) + "); return Boolean(e && !e.hidden && e.getClientRects().length); })()";
// Subscribes before it waits; the 30 s limit only fails a state that never comes.
const until = (name, expression) => evaluate("new Promise((resolve, reject) => { const ready = () => Boolean(" + expression + "); if (ready()) return resolve(true); const o = new MutationObserver(() => { if (ready()) { o.disconnect(); clearTimeout(t); resolve(true); } }); o.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); const t = setTimeout(() => { o.disconnect(); reject(Error(" + JSON.stringify("timeout: " + name) + ")); }, 30000); })");
const still = (key) => evaluate("(() => { const tip = document.getElementById('work-status-tip'); return Boolean(tip) && !tip.hidden && tip.dataset.key === " + JSON.stringify(key) + "; })()");
const shot = async (name) => { const raw = await owned.screenshot(); const bytes = raw instanceof Uint8Array ? raw : (raw?.buffer instanceof Uint8Array ? raw.buffer : Buffer.from(raw)); console.log("SHOT " + LABEL + "-" + name + " " + Buffer.from(bytes).toString("base64")); };
try {
  activeBefore = (await listBrowserTabs()).find((t) => t.active)?.targetId ?? null;
  tab = await openTab(WEB + "/api/health?hs514=" + ID); owned = page;
  console.log("TAB " + JSON.stringify({ targetId: tab.targetId, label: LABEL }));
  // On the isolated origin before the first app load: no first-run tour, and the region is not folded.
  await evaluate("(() => { localStorage.setItem('zgw.tour.done', '1'); localStorage.setItem('zgw.workStatus.folded', '0'); return true; })()");
  await owned.emulate({ viewport: { width: WIDTH, height: HEIGHT }, isMobile: WIDTH < 500, hasTouch: WIDTH < 500, deviceScaleFactor: 1 });
  await owned.emulateMedia({ colorScheme: SCHEME });
  await owned.goto(WEB + "?hs514=" + ID);
  await until("the composer", shown("#composer"));
  const size = await evaluate("[innerWidth, innerHeight]");
  check("viewport", JSON.stringify(size) === JSON.stringify([WIDTH, HEIGHT]), size);
  check("colour scheme", await evaluate("matchMedia('(prefers-color-scheme: " + SCHEME + ")').matches"), SCHEME);
  const lang = await evaluate("document.documentElement.lang");
  check("page language", lang === LANG, lang);
  await until("a connection with its baseline", "document.getElementById('head-avatar').classList.contains('live') && Boolean(document.querySelector('#work-status-graph svg.ws-svg')) && !document.querySelector('#work-status-graph svg.ws-mode-unavailable')");
  const delivered = await evaluate(DELIVER);
  check("the stub frame reached the page's own message handler", delivered === "delivered", delivered);
  await until("the stub board", "document.querySelectorAll('#work-status-graph .ws-node').length === 5 && Boolean(document.querySelector('#work-status-graph .ws-heavy-main'))");
  if (WIDTH <= 640) {
    await owned.locator("#toggle-status").first().click();
    await until("the phone's status screen", "document.querySelector('.app').classList.contains('status-open')");
  }
  for (const target of TARGETS) {
    let detail = null;
    // The page redraws the board every 30 s, which closes an open detail. A capture that such a redraw crossed is taken once more.
    for (let attempt = 0; attempt < 2 && detail === null; attempt++) {
      const opened = await evaluate(target.open);
      await shot(target.name);
      if (!opened.shown || await still(opened.key)) detail = opened;
    }
    console.log("DETAIL " + JSON.stringify({ target: target.name, detail }));
    await evaluate(target.close);
  }
  console.log("LIST " + JSON.stringify(await evaluate("[...document.querySelectorAll('#work-status-list li')].map((li) => li.textContent)")));
  console.log("PAGE " + JSON.stringify(await evaluate("({ overflow: document.documentElement.scrollWidth > innerWidth + 1, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, at: Date.now() })")));
} catch (error) {
  console.log("STEP_ERROR " + JSON.stringify({ message: error?.message ?? String(error), stack: String(error?.stack ?? "").split("\n").slice(0, 4) }));
} finally {
  try {
    if (owned) {
      await owned.emulateMedia({ colorScheme: null }); await owned.emulate(null);
      // A fresh tab of its own in the same window is the reference for both restored dimensions.
      reference = await openTab(WEB + "/api/health?hs514ref=" + ID);
      console.log("TAB " + JSON.stringify({ targetId: reference.targetId, label: LABEL + "-reference" }));
      const normal = await page.evaluate("[innerWidth, innerHeight]"), restored = await owned.evaluate("[innerWidth, innerHeight]");
      check("viewport restored before the tab closes", JSON.stringify(normal) === JSON.stringify(restored), { normal, restored });
      const active = (await listBrowserTabs()).find((t) => t.active)?.targetId ?? null;
      check("the active tab of the window is unchanged", active === activeBefore, { before: activeBefore, after: active });
    }
  } catch (error) {
    console.log("CLEANUP_ERROR " + String(error));
  } finally {
    try { if (reference) { await closeTab(reference); console.log("CLOSED " + reference.targetId); } }
    finally { if (tab) { await closeTab(tab); console.log("CLOSED " + tab.targetId); } }
  }
}
})()`;
}

/** Closes the tabs of [ids] that are still open, with their emulation cleared: only tabs this run recorded when it opened them. */
function recoveryProgram(ids: readonly string[]): string {
	return `await (async () => {
const IDS = ${JSON.stringify(ids)};
` + String.raw`for (const target of (await listBrowserTabs()).filter((t) => IDS.includes(t.targetId))) {
  await attachBrowserTab(target.targetId); const recovering = page;
  try { await recovering.emulateMedia({ colorScheme: null }); await recovering.emulate(null); } catch (error) { console.log("CLEANUP_ERROR " + String(error)); }
  await closeTab(recovering);
  console.log("CLOSED " + target.targetId);
}
console.log("REMAINING " + JSON.stringify((await listBrowserTabs()).filter((t) => IDS.includes(t.targetId)).map((t) => t.targetId)));
})()`;
}

const opened = new Set<string>();
const closed = new Set<string>();

async function repl(code: string): Promise<{ readonly lines: readonly string[]; readonly exit: number; readonly error: string }> {
	const child = Bun.spawn(["perl", "-e", "alarm shift; exec @ARGV", String(STEP_LIMIT_S), "aside", "repl", code], { cwd: OUT, env: process.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	const lines = stdout.split("\n");
	for (const line of lines) {
		if (line.startsWith("TAB ")) opened.add((JSON.parse(line.slice(4)) as { targetId: string }).targetId);
		if (line.startsWith("CLOSED ")) closed.add(line.slice(7).trim());
	}
	return { lines, exit, error: home(stderr.trim().split("\n").at(-1) ?? "") };
}

async function runStep(webUrl: string, spec: Spec): Promise<Step> {
	const started = performance.now();
	const now = Date.now();
	const feed = stubFeed(now, spec.lang);
	const { lines, exit, error } = await repl(program(webUrl, spec, feed));
	const problems: string[] = exit === 0 ? [] : [`aside repl exit ${exit}: ${error}`];
	const details = new Map<string, Detail | null>();
	const shots = new Set<string>();
	let checks = 0;
	let list: readonly string[] = [];
	let page: { overflow: boolean; zone: string; at: number } | null = null;
	for (const line of lines) {
		if (line.startsWith("CHECK ")) {
			const row = JSON.parse(line.slice(6)) as { name: string; pass: boolean; detail?: unknown };
			checks++;
			if (!row.pass) problems.push(`${row.name}: ${home(JSON.stringify(row.detail ?? null))}`);
		} else if (line.startsWith("SHOT ")) {
			const [, name, data] = line.split(" ", 3);
			if (name && data) {
				writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, "base64"));
				shots.add(`${name}.png`);
			}
		} else if (line.startsWith("DETAIL ")) {
			const row = JSON.parse(line.slice(7)) as { target: string; detail: Detail | null };
			details.set(row.target, row.detail);
		} else if (line.startsWith("LIST ")) list = JSON.parse(line.slice(5)) as string[];
		else if (line.startsWith("PAGE ")) page = JSON.parse(line.slice(5)) as { overflow: boolean; zone: string; at: number };
		else if (line.startsWith("STEP_ERROR ") || line.startsWith("CLEANUP_ERROR ")) problems.push(home(line.slice(0, 600)));
	}
	if (!page) problems.push("the page facts are missing: the step did not reach its end");
	else {
		// The page shows clock times in the browser's zone; this process words the expected lines in the same zone.
		if (page.zone !== Intl.DateTimeFormat().resolvedOptions().timeZone) process.env.TZ = page.zone;
		if (page.overflow) problems.push("the page scrolls sideways");
	}
	const expected = expectedLines(feed, spec.lang, page?.at ?? now);
	for (const target of TARGETS) {
		const wanted = expected.get(target.row) ?? [];
		for (const problem of judgeDetail(details.get(target.name) ?? null, wanted)) problems.push(`${target.name}: ${problem}`);
		if (!list.some((text) => text.endsWith(spoken(wanted)))) problems.push(`${target.name}: no list item for assistive technology ends with the lines`);
	}
	const capacity = expected.get("session:main")?.at(-1) ?? "";
	const idle = list.find((text) => text.includes(TITLES[spec.lang][4]));
	if (!idle || idle.includes(capacity) || (expected.get(IDLE_ROW)?.length ?? 1) !== 0) problems.push("the card without a use must show no capacity line");
	if (shots.size !== TARGETS.length) problems.push(`captures: ${shots.size} of ${TARGETS.length}`);
	const step = { name: label(spec), ok: problems.length === 0, problems, checks, shots: [...shots], ms: Math.round(performance.now() - started) };
	writeFileSync(join(OUT, `${step.name}.json`), `${JSON.stringify({ ...step, expected: Object.fromEntries(expected), details: Object.fromEntries(details), list, page }, null, 2)}\n`);
	return step;
}

const steps: Step[] = [];
const cleanup: Record<string, unknown> = {};
let failure: string | null = null;

function dry(name: string, ok: boolean, detail: unknown): void {
	steps.push({ name: `dry: ${name}`, ok, problems: ok ? [] : [home(JSON.stringify(detail ?? null))], checks: 1, shots: [], ms: 0 });
}

function dryRun(): void {
	const now = Date.now();
	for (const lang of LANGS) {
		const feed = stubFeed(now, lang);
		dry(`${lang}: the stub feed passes the page's parser with its capacity`, parseWorkStatus(feed)?.heavyCapacity?.total === 4, null);
		const expected = expectedLines(feed, lang, now);
		const counts = Object.fromEntries(TARGETS.map((target) => [target.name, expected.get(target.row)?.length ?? 0]));
		dry(`${lang}: each target has a line for each use and the capacity line, and the card without a use has none`,
			JSON.stringify(counts) === JSON.stringify({ holding: 2, "waiting-priority": 2, "no-estimate": 3, "older-gateway": 2, main: 2 }) && expected.get(IDLE_ROW)?.length === 0,
			Object.fromEntries(expected));
	}
	const texts = ["first line", "second line"];
	const line = (text: string, top: number) => ({ text, box: { left: 12, top, right: 300, bottom: top + 15 }, cut: false });
	const good: Detail = { shown: true, key: "work:w1", label: `title, state${spoken(texts)}`, lines: [line("first line", 104), line("second line", 119)],
		tip: { left: 4, top: 80, right: 310, bottom: 140 }, tipCut: false, target: { left: 0, top: 150, right: 148, bottom: 254 }, region: { left: 0, top: 0, right: 496, bottom: 480 }, viewport: [1440, 900] };
	const refused = (detail: Detail | null, problem: string) => judgeDetail(detail, texts).some((found) => found.startsWith(problem));
	dry("the judge accepts a whole detail", judgeDetail(good, texts).length === 0, judgeDetail(good, texts));
	dry("the judge refuses a detail that did not open", refused(null, "the detail did not open") && refused({ ...good, shown: false }, "the detail did not open"), null);
	dry("the judge refuses other words", refused({ ...good, lines: [line("first line", 104), line("another line", 119)] }, "lines differ"), null);
	dry("the judge refuses a cut line", refused({ ...good, lines: [{ ...line("first line", 104), cut: true }, line("second line", 119)] }, "a line is cut") && refused({ ...good, tipCut: true }, "a line is cut"), null);
	dry("the judge refuses overlapping lines", refused({ ...good, lines: [line("first line", 104), line("second line", 110)] }, "line 2 overlaps line 1"), null);
	dry("the judge refuses a detail outside the region or the screen", refused({ ...good, region: { left: 0, top: 100, right: 496, bottom: 480 } }, "the detail leaves the work status region") &&
		refused({ ...good, viewport: [300, 900] }, "the detail leaves the screen"), null);
	dry("the judge refuses a detail over its own card", refused({ ...good, target: { left: 0, top: 120, right: 148, bottom: 224 } }, "the detail overlaps its own card"), null);
	dry("the judge refuses a spoken label without the lines", refused({ ...good, label: "title, state" }, "the spoken label"), null);
	const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (...source: string[]) => unknown;
	const parses = (source: string) => {
		try {
			new AsyncFunction(source);
			return null;
		} catch (error) {
			return error instanceof Error ? error.message : String(error);
		}
	};
	const sources = [...LANGS.flatMap((lang) => VIEWPORTS.flatMap(([width, height]) => SCHEMES.map((scheme) => program("http://127.0.0.1:1", { lang, width, height, scheme }, stubFeed(now, lang))))),
		recoveryProgram(["tab-1"]), `return ${call(deliverInPage, "{}")};`, ...TARGETS.flatMap(({ selector }) => [`return ${call(openDetailInPage, selector)};`, `return ${call(closeDetailInPage, selector)};`])];
	const broken = sources.map(parses).filter((message) => message !== null);
	dry(`${sources.length} programs (8 steps, the recovery and the page functions) parse`, broken.length === 0 && sources.length === 20, broken);
	const app = readFileSync(join(ROOT, "web/app.js"), "utf8");
	dry("the page still hands frames to ws.onmessage, reports presence on pageshow and applies work.status frames",
		app.includes("ws.onmessage = (m) =>") && app.includes('window.addEventListener("pageshow", () => sendWebPresence());') && app.includes('case "work.status":'), null);
	dry("the output folder is outside the repository", !`${OUT}${sep}`.startsWith(`${ROOT}${sep}`), home(OUT));
}

async function live(): Promise<void> {
	if (`${OUT}${sep}`.startsWith(`${ROOT}${sep}`)) throw new Error("the output folder must be outside the repository");
	if (!Bun.which("aside")) throw new Error("the aside CLI is not on PATH");
	mkdirSync(OUT, { recursive: true });
	const { startInboxServer } = await import("../../../test/fixtures/inbox-server.ts");
	const server = await startInboxServer({});
	try {
		for (const lang of LANGS) {
			const response = await fetch(`${server.webUrl}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: lang }), signal: AbortSignal.timeout(10_000) });
			if (!response.ok) throw new Error(`language_put_failed:${response.status}`);
			for (const [width, height] of VIEWPORTS) for (const scheme of SCHEMES) steps.push(await runStep(server.webUrl, { lang, width, height, scheme }));
		}
	} finally {
		const left = [...opened].filter((id) => !closed.has(id));
		if (left.length > 0) {
			const { lines } = await repl(recoveryProgram(left));
			cleanup.recovered = lines.filter((line) => line.startsWith("CLOSED ") || line.startsWith("REMAINING "));
		}
		await server.stop();
		cleanup.gatewayStopped = true;
	}
}

try {
	if (DRY) dryRun();
	else await live();
} catch (error) {
	failure = home(error instanceof Error ? error.message : String(error));
}
cleanup.tabsOpened = opened.size;
cleanup.tabsLeftOpen = [...opened].filter((id) => !closed.has(id));
const expectedSteps = DRY ? steps.length : LANGS.length * VIEWPORTS.length * SCHEMES.length;
const ok = failure === null && steps.length === expectedSteps && steps.length > 0 && steps.every((step) => step.ok) && (cleanup.tabsLeftOpen as string[]).length === 0;
const result = { task: "improvement-514-todo-14b-heavy", dry: DRY, ok, failure, engine: DRY ? null : "Aside CLI repl", out: DRY ? null : home(OUT), steps, cleanup };
if (!DRY) writeFileSync(join(OUT, "task-14b-web-qa.json"), `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result));
process.exit(ok ? 0 : 1);
