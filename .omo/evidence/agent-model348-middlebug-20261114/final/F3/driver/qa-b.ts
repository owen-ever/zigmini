import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

// F3 tree B: bun qa-b.ts <ready.json> <out-dir> [combo]; replays composition/key event sequences on the real #input element.
const ready = JSON.parse(readFileSync(resolve(process.argv[2]!), "utf8"));
const out = resolve(process.argv[3] ?? "F3");
mkdirSync(out, { recursive: true });
const WEB: string = ready.webUrl;
const tilde = (text: string) => (process.env.HOME ? text.replaceAll(process.env.HOME, "~") : text);

const PAGE = `(() => {
if (window.__b) return;
const input = document.getElementById('input');
const menu = document.getElementById('slash-menu');
const files = document.getElementById('host-file-menu');
const b = window.__b = { frames: [] };
const origSend = WebSocket.prototype.send;
WebSocket.prototype.send = function (data) { try { const m = JSON.parse(data); if (m.type === 'input.text') b.frames.push(m); } catch {} return origSend.call(this, data); };
const open = (el) => Boolean(el) && !el.hidden && el.getClientRects().length > 0;
const state = () => ({ value: input.value, menuOpen: open(menu), items: open(menu) ? [...menu.querySelectorAll('.slash-item .slash-name')].map((n) => n.textContent) : [], active: open(menu) ? [...menu.querySelectorAll('.slash-item')].findIndex((r) => r.classList.contains('active')) : -1, filesOpen: open(files), frames: b.frames.length });
b.state = state;
b.run = (steps) => {
	const trace = [];
	for (const s of steps) {
		const op = s[0];
		const before = state();
		let prevented = null;
		if (op === 'reset') { input.focus(); input.value = ''; input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContent' })); }
		else if (op === 'type') { input.value = s[1]; input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: s[1].slice(-1), isComposing: false })); }
		else if (op === 'compose') { input.value = s[1]; input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertCompositionText', data: s[1].slice(-1), isComposing: true })); }
		else if (op === 'cs') input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
		else if (op === 'ce') input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: s[1] }));
		else if (op === 'kd') { const o = s[2] || {}; const ev = new KeyboardEvent('keydown', { key: s[1], code: s[1] === 'Enter' ? 'Enter' : s[1] === 'Tab' ? 'Tab' : s[1], keyCode: o.keyCode ?? (s[1] === 'Enter' ? 13 : s[1] === 'Tab' ? 9 : s[1] === 'Escape' ? 27 : s[1] === 'ArrowDown' ? 40 : s[1] === 'ArrowUp' ? 38 : 0), isComposing: Boolean(o.isComposing), shiftKey: Boolean(o.shiftKey), bubbles: true, cancelable: true }); input.dispatchEvent(ev); prevented = ev.defaultPrevented; }
		else if (op === 'ku') input.dispatchEvent(new KeyboardEvent('keyup', { key: s[1], bubbles: true, cancelable: true }));
		else if (op === 'blur') input.blur();
		else if (op === 'focus') input.focus();
		else if (op === 'click') input.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		const after = state();
		const picked = op === 'kd' && before.menuOpen && !after.menuOpen && after.value !== '' && after.frames === before.frames && after.value.startsWith(before.items[before.active] ?? '#none#');
		const sent = op === 'kd' && (after.frames > before.frames || (before.value !== '' && after.value === ''));
		trace.push({ step: s, prevented, picked, sent, before, after });
	}
	return trace;
};
})()`;

function step(c: { lang: "en" | "ko"; width: number; height: number; scheme: "light" | "dark" }): string {
	const tag = `${c.lang}-${c.width}-${c.scheme}`;
	return `
const WEB = ${JSON.stringify(WEB)};
const checks = [];
const traces = {};
const check = (name, pass, detail) => { const row = { name, pass: Boolean(pass), ...(detail === undefined ? {} : { detail }) }; checks.push(row); console.log("CHECK " + JSON.stringify(row)); };
const shot = async (name) => { const buf = await page.screenshot(); const bytes = buf instanceof Uint8Array ? buf : (buf?.buffer instanceof Uint8Array ? buf.buffer : Buffer.from(buf)); console.log("SHOT " + name + " " + Buffer.from(bytes).toString("base64")); };
const ev = async (expr) => JSON.parse(await page.evaluate("JSON.stringify(" + expr + ")"));
const until = async (name, expr, timeout = 15000) => { await page.evaluate("new Promise((resolve, reject) => { const ready = () => Boolean(" + expr + "); if (ready()) return resolve(true); const observer = new MutationObserver(() => { if (ready()) { observer.disconnect(); clearTimeout(timer); resolve(true); } }); observer.observe(document.documentElement, {subtree:true, childList:true, attributes:true, characterData:true}); const timer = setTimeout(() => { observer.disconnect(); reject(new Error(" + JSON.stringify("timeout waiting for " + name) + ")); }, " + timeout + "); })") };
const run = async (name, steps) => { const t = await ev("window.__b.run(" + JSON.stringify(steps) + ")"); traces[name] = t; return t; };
const kds = (t) => t.filter((r) => r.step[0] === "kd");
const count = (t, k) => t.filter((r) => r[k]).length;
let tab = null;
try {
	tab = await openTab(WEB + "/api/health");
	await page.evaluate("localStorage.setItem('zgw.tour.done', '1')");
	await page.emulateMedia({ colorScheme: ${JSON.stringify(c.scheme)} });
	await page.goto(WEB);
	await page.setViewportSize({ width: ${c.width}, height: ${c.height} });
	await until("composer", "document.getElementById('composer') && document.getElementById('input')");
	await until("socket", "document.getElementById('conn') ? !/connecting|연결 중/i.test(document.getElementById('conn').textContent) : true");
	await page.evaluate(${JSON.stringify(PAGE)});
	const size = await ev("[innerWidth, innerHeight, matchMedia('(prefers-color-scheme: dark)').matches, document.documentElement.lang]");
	check("viewport, scheme, language", Math.abs(size[0] - ${c.width}) <= 20 && size[2] === ${c.scheme === "dark"} && String(size[3]).startsWith(${JSON.stringify(c.lang)}), size);
	await until("commands loaded", "fetch('/api/commands?conv=main').then(() => true)");

	// B1 Safari order: compositionend, then the committing Enter keydown (isComposing false)
	let t = await run("B1-safari-enter-options", [["reset"], ["type", "/"], ["cs"], ["compose", "/오"], ["compose", "/옵"], ["compose", "/옵셔"], ["compose", "/옵션"], ["ce", "션"], ["kd", "Enter"], ["ku", "Enter"], ["kd", "Enter"]]);
	let k = kds(t);
	check("B1 Safari /옵션: commit Enter consumed (prevented, picks 0, sends 0, menu stays with /옵션 first)", k[0].prevented && !k[0].picked && !k[0].sent && k[0].after.menuOpen && k[0].after.items[0] === "/옵션" && k[0].after.value === "/옵션", k[0]);
	check("B1 Safari /옵션: next separate Enter picks /옵션 (1 pick, 0 sends)", k[1].prevented && k[1].picked && !k[1].sent && k[1].after.value === "/옵션" && !k[1].after.menuOpen, k[1]);
	await run("B1-shot-state", [["reset"], ["type", "/"], ["cs"], ["compose", "/옵션"], ["ce", "션"], ["kd", "Enter"]]);
	await shot("B-safari-commit-consumed-${tag}");

	// B2 Chrome order: keyCode 229 keydown while composing, compositionend, second Enter keydown; next separate Tab picks
	t = await run("B2-chrome229-devices-tab", [["reset"], ["type", "/"], ["cs"], ["compose", "/기"], ["compose", "/깋"], ["compose", "/기기"], ["kd", "Enter", { keyCode: 229, isComposing: true }], ["ce", "기"], ["kd", "Enter"], ["ku", "Enter"], ["kd", "Tab"]]);
	k = kds(t);
	check("B2 Chrome /기기: keyCode 229 keydown ignored (not prevented, no pick, no send)", !k[0].prevented && !k[0].picked && !k[0].sent, k[0]);
	check("B2 Chrome /기기: second Enter keydown consumed (picks 0, sends 0, menu open with /기기 first)", k[1].prevented && !k[1].picked && !k[1].sent && k[1].after.menuOpen && k[1].after.items[0] === "/기기", k[1]);
	check("B2 Chrome /기기: next separate Tab picks /기기", k[2].prevented && k[2].picked && !k[2].sent && k[2].after.value === "/기기", k[2]);
	await shot("B-chrome-tab-picked-${tag}");

	// B3 Chrome order with Enter, Safari order with Tab
	t = await run("B3-chrome229-options-enter", [["reset"], ["type", "/"], ["cs"], ["compose", "/옵션"], ["kd", "Enter", { keyCode: 229, isComposing: true }], ["ce", "션"], ["kd", "Enter"], ["ku", "Enter"], ["kd", "Enter"]]);
	k = kds(t);
	check("B3 Chrome /옵션: second keydown consumed, next Enter picks", !k[0].prevented && k[1].prevented && !k[1].picked && !k[1].sent && k[2].picked && !k[2].sent, k);
	t = await run("B3-safari-devices-tab", [["reset"], ["type", "/"], ["cs"], ["compose", "/기기"], ["ce", "기"], ["kd", "Tab"], ["ku", "Tab"], ["kd", "Tab"]]);
	k = kds(t);
	check("B3 Safari /기기 Tab: commit Tab consumed, next Tab picks", k[0].prevented && !k[0].picked && !k[0].sent && k[0].after.menuOpen && k[1].picked && !k[1].sent && k[1].after.value === "/기기", k);

	// B4 a rolled-over letter keyup does not release; a non-letter keyup does
	t = await run("B4-letter-keyup", [["reset"], ["type", "/"], ["cs"], ["compose", "/옵션"], ["ce", "션"], ["ku", "ㄴ"], ["kd", "Enter"], ["ku", "Enter"], ["kd", "Enter"]]);
	k = kds(t);
	check("B4 letter keyup before the commit Enter: still consumed, next Enter picks", k[0].prevented && !k[0].picked && !k[0].sent && k[1].picked, k);
	t = await run("B4-nonletter-keyup", [["reset"], ["type", "/"], ["cs"], ["compose", "/옵션"], ["ce", "션"], ["ku", "Shift"], ["kd", "Enter"]]);
	k = kds(t);
	check("B4 non-letter keyup releases: the following Enter picks at once", k[0].prevented && k[0].picked && !k[0].sent, k[0]);

	// B5 blur / pointer release the flag; ordinary slash picking unchanged
	t = await run("B5-blur-release", [["reset"], ["type", "/"], ["cs"], ["compose", "/옵션"], ["ce", "션"], ["blur"], ["focus"], ["type", "/옵"], ["kd", "Enter"]]);
	k = kds(t);
	const blurRow = t.find((r) => r.step[0] === "blur");
	check("B5 blur closes the menu and releases: next Enter picks /옵션 at once", !blurRow.after.menuOpen && k[0].prevented && k[0].picked && k[0].after.value === "/옵션", { blur: blurRow.after, enter: k[0] });
	t = await run("B5-click-release", [["reset"], ["type", "/"], ["cs"], ["compose", "/옵션"], ["ce", "션"], ["click"], ["kd", "Enter"]]);
	k = kds(t);
	check("B5 pointer in the input releases: next Enter picks at once", k[0].prevented && k[0].picked && !k[0].sent, k[0]);
	t = await run("B5-plain-slash", [["reset"], ["type", "/"], ["type", "/기"], ["kd", "Enter"]]);
	k = kds(t);
	check("B5 typed /기 without IME: Enter picks /기기 at once (unchanged)", k[0].prevented && k[0].picked && k[0].after.value === "/기기", k[0]);

	// B6 arrows / Escape / blur unchanged
	t = await run("B6-arrows-escape", [["reset"], ["type", "/"], ["type", "/기"], ["kd", "ArrowDown"], ["kd", "ArrowUp"], ["kd", "Escape"]]);
	k = kds(t);
	check("B6 ArrowDown/ArrowUp move the active row (1 then 0), Escape closes; nothing picked or sent", k[0].prevented && k[0].after.active === 1 && k[1].prevented && k[1].after.active === 0 && k[2].prevented && !k[2].after.menuOpen && k[2].after.value === "/기" && count(t, "picked") === 0 && count(t, "sent") === 0, k);
	await run("B6-shot", [["reset"], ["type", "/"], ["type", "/기"], ["kd", "ArrowDown"]]);
	await shot("B-arrow-menu-${tag}");
	t = await run("B6-blur", [["reset"], ["type", "/"], ["type", "/기"], ["blur"]]);
	check("B6 blur closes the open slash menu", !t.at(-1).after.menuOpen && t.at(-2).after.menuOpen, t.slice(-2).map((r) => r.after));

	// B7 Shift+Enter and normal send unchanged
	t = await run("B7-shift-enter", [["focus"], ["reset"], ["type", "line one"], ["kd", "Enter", { shiftKey: true }]]);
	k = kds(t);
	check("B7 Shift+Enter: not prevented, no send, text kept", !k[0].prevented && !k[0].sent && k[0].after.value === "line one", k[0]);
	t = await run("B7-normal-send", [["focus"], ["reset"], ["type", "hello f3 ${tag}"], ["kd", "Enter"]]);
	k = kds(t);
	check("B7 normal Enter sends exactly one input.text frame and clears the input", k[0].prevented && k[0].sent && k[0].after.frames === k[0].before.frames + 1 && k[0].after.value === "", k[0]);
	const sentFrame = await ev("window.__b.frames.at(-1)");
	check("B7 the sent frame carries the typed text for main", sentFrame?.conv === "main" && JSON.stringify(sentFrame.data).includes("hello f3 ${tag}"), sentFrame);
	await until("echo", "document.body.textContent.includes('hello f3 ${tag}')");
	await shot("B-normal-send-${tag}");
	t = await run("B7-ime-enter-without-menu", [["focus"], ["reset"], ["cs"], ["compose", "안녕"], ["ce", "녕"], ["kd", "Enter"]]);
	k = kds(t);
	check("B7 IME text without the slash menu: the Enter after compositionend still sends (menu-only guard)", k[0].prevented && k[0].sent, k[0]);

	// B8 host-file picker (@) unchanged
	t = await run("B8-file-picker-open", [["focus"], ["reset"], ["type", "@"]]);
	await until("file picker", "(() => { const el = document.getElementById('host-file-menu'); return el && !el.hidden && el.getClientRects().length > 0; })()").catch(() => {});
	const filesOpen = await ev("window.__b.state()");
	await shot("B-file-picker-${tag}");
	t = await run("B8-file-picker-escape", [["kd", "Escape"]]);
	k = kds(t);
	check("B8 typing @ opens the host-file picker; Escape closes it; slash menu stays closed; nothing sent", filesOpen.filesOpen && !filesOpen.menuOpen && k[0].prevented && !k[0].after.filesOpen && !k[0].sent, { open: filesOpen, escape: k[0] });
	await run("B-cleanup", [["reset"]]);
} catch (error) {
	console.log("STEP_ERROR " + JSON.stringify({ message: error?.message ?? String(error), stack: String(error?.stack ?? "").split("\\n").slice(0, 3) }));
} finally {
	console.log("TRACES " + JSON.stringify(traces));
	if (tab) await closeTab(tab).catch(() => {});
}
console.log("CHECKS " + checks.length);
`;
}

async function runStep(name: string, code: string) {
	const started = performance.now();
	const child = Bun.spawn(["aside", "repl", code], { cwd: out, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
	const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
	const exit = await child.exited;
	const checks: any[] = [];
	const shots: string[] = [];
	let traces: unknown = null;
	let error: string | null = exit === 0 ? null : `exit ${exit}: ${tilde(stderr.trim().split("\n").at(-1) ?? "")}`;
	for (const line of stdout.split("\n")) {
		if (line.startsWith("CHECK ")) checks.push(JSON.parse(line.slice(6)));
		else if (line.startsWith("SHOT ")) {
			const [, shot, data] = line.split(" ", 3);
			if (shot && data) { writeFileSync(join(out, `${shot}.png`), Buffer.from(data, "base64")); shots.push(`${shot}.png`); }
		} else if (line.startsWith("TRACES ")) traces = JSON.parse(line.slice(7));
		else if (line.startsWith("STEP_ERROR ")) error = tilde(line.slice(11));
		else if (/SyntaxError|Error:/.test(line) && !error) error = tilde(line.slice(0, 300));
	}
	const ok = error === null && checks.length >= 19 && checks.every((c) => c.pass);
	console.log(`QA_STEP ${name} ok=${ok} checks=${checks.length} failed=${checks.filter((c) => !c.pass).map((c) => c.name).join(" | ")} shots=${shots.length}${error ? ` error=${error}` : ""}`);
	return { name, ok, checks, shots, traces, error, ms: Math.round(performance.now() - started) };
}

const only = process.argv[4];
const results = [];
for (const lang of ["en", "ko"] as const) {
	const res = await fetch(`${WEB}/api/settings/language`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ language: lang }) });
	if (res.status !== 200) throw new Error(`language_${lang}_${res.status}`);
	for (const [width, height] of [[1280, 900], [390, 844]] as const) {
		for (const scheme of ["light", "dark"] as const) {
			const name = `${lang}-${width}-${scheme}`;
			if (only && only !== name) continue;
			results.push(await runStep(name, step({ lang, width, height, scheme })));
		}
	}
}
const pass = results.length === (only ? 1 : 8) && results.every((r) => r.ok);
writeFileSync(join(out, only ? `B-report-${only}.json` : "B-report.json"), `${tilde(JSON.stringify({ tree: "B", engine: "Aside CLI repl (browser order 1)", gateway: "startInboxServer isolated temp home, free port, fake model, never 8700", events: "synthetic CompositionEvent/InputEvent/KeyboardEvent dispatched on the real #input element in Aside (Chromium); value set before each input event because untrusted key events have no default text action", pass, steps: results, at: new Date().toISOString() }, null, 2))}\n`);
console.log(`QA_B_RESULT pass=${pass}`);
