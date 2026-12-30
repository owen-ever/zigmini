// Work 52664c6d: the new web page on a real gateway and a real engine, both isolated (temporary home, own ports).
//   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- env ZGW_OMO_BIN=<test engine> bun <this file> <folder for pictures> [features [a pattern of row numbers]]
// With "features" it presses the features of features.ts instead and writes features.json.
// It checks what the preview cannot: the theme and the low-spec switch in a browser's own storage over a reload, a device that
// changes between light and dark, and that the usage and the detail of a work show what the gateway's API answers.
// The ChatGPT accounts are invented: test/fixtures/provider-proxy.ts answers for the provider on this computer, and refuses every
// other address. Chrome is owned, headless and has a new profile, because the page needs a storage of its own and an emulated device.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { startInboxServer } from "../../../../test/fixtures/inbox-server.ts";
import { startProviderProxy } from "../../../../test/fixtures/provider-proxy.ts";
import { Store } from "../../../../src/store.ts";
import { pressFeatures } from "./features.ts";

const shots = resolve(process.argv[2] ?? ".");
if (!process.env.ZGW_OMO_BIN) throw new Error("test_engine_required");
mkdirSync(shots, { recursive: true });
const HOUR = 3_600_000, CHATGPT = "chatgpt-subscription", USED: Record<string, number> = { first: 12, second: 64 };
const access = (account: string) => ["x", Buffer.from(JSON.stringify({ jti: "new", "https://api.openai.com/auth": { chatgpt_account_id: account } })).toString("base64url"), "y"].join(".");
const account = (name: string, hours: number) => ({ name, source: "login", access: access(name), refresh: `fake-refresh-${name}`, expires: Date.now() + hours * HOUR });
const names = [account("first", 9), account("second", 9), account("ended", -48)];

const FEATURES = process.argv[3] === "features", DONE = new Error("the features are pressed");
const checks: { name: string; pass: boolean; seen?: unknown }[] = [];
const check = (name: string, pass: boolean, seen?: unknown) => { checks.push({ name, pass, ...(pass ? {} : { seen }) }); console.log(`${pass ? "PASS" : "FAIL"} ${name}${pass ? "" : ` ${JSON.stringify(seen)}`}`); };

const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-ui-renewal-real-")));
const proxy = await startProviderProxy(join(root, "proxy"), ["auth.openai.com", "chatgpt.com"], (request, url) => {
	if (url.pathname === "/oauth/token") return Response.json({ error: { code: "refresh_token_reused" } }, { status: 401 });
	const name = names.find((entry) => request.headers.get("authorization") === `Bearer ${entry.access}`)?.name;
	if (name === undefined || USED[name] === undefined) return Response.json({ error: "unknown" }, { status: 401 });
	return Response.json({ plan_type: "plus", rate_limit: { allowed: true, primary_window: { used_percent: USED[name], limit_window_seconds: 604_800, reset_at: Math.round(Date.now() / 1000) + 90 * 3600 } } });
});
let failedWork = "";
// The fixture tells only the engine where the accounts are and which proxy answers for the provider. The gateway reads the usage
// itself, so it needs both; the folder is known once the engine's part stands, before the gateway starts.
const gatewayEnv: Record<string, string> = { ...proxy.env };
const server = await startInboxServer({
	omoBin: process.env.ZGW_OMO_BIN, inheritedEnv: { ...process.env, ...proxy.env }, env: gatewayEnv,
	agentFiles: { "auth.json": JSON.stringify({ fake: { type: "api_key", key: "canonical-key" }, [CHATGPT]: { type: "oauth", access: names[0]!.access, refresh: names[0]!.refresh, expires: names[0]!.expires, accounts: names } }) },
	prepare: (harness, dataDir) => {
		gatewayEnv.ZGW_OMO_AGENT_DIR = harness.agentDir;
		const store = new Store(dataDir);
		const placed: string[] = [];
		try {
			for (const [key, title, kind] of [["done", "Sort the holiday photos", "completed"], ["failed", "Translate the user guide", "failed"]] as const) {
				const { work, command } = store.createWork({ ownerConv: "main", title, goal: "check of the new screens", cwd: harness.workDir, sessionPath: join(harness.sessionDir, `real-${key}.jsonl`),
					requestKey: `real-${key}`, sourceSessionPath: join(dataDir, "seed-main.jsonl"), thinkingLevel: "high", payload: { instructions: "invented" } });
				store.setWorkCommandDelivery(command.id, "accepted");
				store.recordWorkUpdate(work.id, { sourceKey: `real-${key}-end`, kind, commandSeq: command.seq, summary: `The invented summary of the ${key} work.`, details: {} });
				if (key === "failed") failedWork = work.id;
				placed.push(work.id);
			}
			// A work gets its slot while it runs and keeps it when it ends. One that ended before the gateway saw it never gets one
			// (src/work-status.ts assignSlots, bug 624), so the slots of the two are written as a gateway leaves them.
			store.setSetting("workStatus.slots", JSON.stringify({ slots: placed, queue: [] }));
		} finally { store.close(); }
	},
});
const profile = join(root, "chrome");
const chrome = Bun.spawn(["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "--headless=new", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking",
	"--hide-scrollbars", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdout: "ignore", stderr: "ignore" });
try {
	const portFile = join(profile, "DevToolsActivePort");
	for (let i = 0; i < 100 && !(await Bun.file(portFile).exists()); i++) await Bun.sleep(100);
	const [port, path] = (await Bun.file(portFile).text()).trim().split("\n");
	const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
	await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
	let id = 0;
	const waiting = new Map<number, (message: any) => void>();
	socket.onmessage = (event) => { const message = JSON.parse(String(event.data)); waiting.get(message.id)?.(message); waiting.delete(message.id); };
	const call = (method: string, params: object = {}, sessionId?: string) => new Promise<any>((ok, fail) => { waiting.set(++id, (m) => (m.error ? fail(new Error(`${method}: ${m.error.message}`)) : ok(m.result))); socket.send(JSON.stringify({ id, method, params, sessionId })); });
	const { targetId } = await call("Target.createTarget", { url: "about:blank" });
	const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
	const page = (method: string, params: object = {}) => call(method, params, sessionId);
	const run = async (expression: string) => {
		const answer = await page("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
		if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text);
		return answer.result.value;
	};
	/** Waits for a state of the page itself, never for a time. */
	const until = async (what: string, expression: string) => {
		const seen = await run(`new Promise((ok) => { const end = performance.now() + 20000; const look = () => { let value = null; try { value = (${expression}); } catch {} if (value || performance.now() > end) ok(value || null); else setTimeout(look, 50); }; look(); })`);
		if (seen === null) throw new Error(`never seen: ${what}`);
		return seen;
	};
	const device = (scheme: string) => page("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
	const size = (width: number, height: number) => page("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
	const open = async () => { await page("Page.navigate", { url: `${server.webUrl}/` }); await until("the connected page", `document.readyState === "complete" && document.querySelector(".logo.drawn, .brand.drawn") && document.querySelector("#input")`); };
	const PAGE = "getComputedStyle(document.body).backgroundColor", LIGHT = "rgb(252, 252, 253)", DARK = "rgb(49, 51, 56)";
	const press = (selector: string) => run(`document.querySelector(${JSON.stringify(selector)}).click()`);
	await page("Page.enable");
	await page("Page.addScriptToEvaluateOnNewDocument", { source: `try { if (!localStorage.getItem("qa.tour")) localStorage.setItem("zgw.tour.done", "1"); localStorage.setItem("zgw.clap.enabled", "0"); } catch {} window.__errors = []; for (const type of ["error", "unhandledrejection"]) addEventListener(type, (ev) => window.__errors.push(String(ev.reason?.message ?? ev.message)));` });
	if (FEATURES) {
		await pressFeatures({ run, until, page, size, open, check, only: process.argv[4] });
		throw DONE;
	}
	await size(1440, 900);

	// The device's own colours, without a choice.
	await device("dark");
	await open();
	check("a new browser follows a dark device", (await run(PAGE)) === DARK, await run(PAGE));
	await device("light");
	check("the page follows when the device turns light, without a reload", (await run(PAGE)) === LIGHT, await run(PAGE));

	// A choice shows at once and stays over a reload.
	await press("#toggle-settings");
	await press('[data-show-pane="display"]');
	await press('#theme-choice [data-choice="dark"]');
	check("a pressed theme shows at once", (await run(PAGE)) === DARK, await run(PAGE));
	await open();
	check("the chosen theme is there after a reload", (await run(PAGE)) === DARK && (await run('localStorage.getItem("zgw.theme")')) === "dark", await run(PAGE));
	const level = () => run('[document.documentElement.hasAttribute("data-lite"), document.documentElement.hasAttribute("data-high"), document.querySelector("#spec-choice [aria-checked=true]").dataset.choice]');
	check("a new browser has the standard screen effects", JSON.stringify(await level()) === '[false,false,"basic"]', await level());
	await press("#toggle-settings");
	await press('[data-show-pane="display"]');
	await press('#spec-choice [data-choice="high"]');
	check("high-spec shows at once", JSON.stringify(await level()) === '[false,true,"high"]', await level());
	await open();
	check("high-spec is there after a reload", JSON.stringify(await level()) === '[false,true,"high"]', await level());
	await press("#toggle-settings");
	await press('[data-show-pane="display"]');
	await press('#spec-choice [data-choice="low"]');
	await open();
	check("low-spec is there after a reload", await run('document.documentElement.hasAttribute("data-lite")'));
	const moving = await run(`({ blur: [...document.querySelectorAll("*")].filter((e) => !["none", ""].includes(getComputedStyle(e).backdropFilter)).length, running: document.getAnimations().filter((a) => a.playState === "running" && !a.effect.target.closest("#work-status")).map((a) => a.animationName ?? "transition") })`);
	check("low-spec has no blur and nothing that moves outside the work status", moving.blur === 0 && moving.running.length === 0, moving);

	// The numbers on the screen are the gateway's.
	// One account's sign-in has ended, so the gateway also asks the engine (at most 25 seconds). Until then the panel says that it reads.
	const reading = await run('document.querySelector("#usage, .usage")?.innerText ?? null');
	const read = await run('(async () => { const from = performance.now(); const answer = await fetch("/api/usage"); return { ms: Math.round(performance.now() - from), status: answer.status, body: await answer.json() }; })()');
	console.log("USAGE_READ " + JSON.stringify({ ms: read.ms, status: read.status, reading, body: read.body }).slice(0, 900));
	const api = read.body;
	await until("the usage", 'document.querySelector(".usage-account .usage-percent")');
	check("the gateway read the invented accounts", JSON.stringify(api.accounts.map((a: any) => [a.provider, a.number, a.state, a.windows[0]?.usedPercent ?? null])) === JSON.stringify([["chatgpt", 1, "ok", 12], ["chatgpt", 2, "ok", 64], ["chatgpt", 3, "sign_in", null]]), api.accounts);
	const shown = () => run('[...document.querySelectorAll(".usage-account")].map((e) => [Number(e.querySelector(".usage-number")?.textContent), e.querySelector(".usage-percent")?.textContent ?? null, e.querySelector(".usage-until")?.textContent ?? null, Boolean(e.querySelector(".usage-signin"))])');
	const expected = (side: string) => api.accounts.map((a: any) => [a.number, a.windows[0] ? `${side === "used" ? a.windows[0].usedPercent : 100 - a.windows[0].usedPercent}%` : null]);
	const left = await shown();
	check("what is left is what the API says", JSON.stringify(left.map((row: any[]) => row.slice(0, 2))) === JSON.stringify(expected("left")), left);
	check("the time left is the time of the API", left.filter((row: any[]) => row[1]).every((row: any[]) => /^3d (17|18)h$/.test(row[2])), left);
	check("an account that must sign in again has its button and no number", left[2]?.[3] === true && left[2]?.[1] === null, left[2]);
	await run('[...document.querySelectorAll(".usage-side .segment")][0].click()');
	const spent = await shown();
	check("the other side is what is used", JSON.stringify(spent.map((row: any[]) => row.slice(0, 2))) === JSON.stringify(expected("used")), spent);
	await run('[...document.querySelectorAll(".usage-side .segment")][1].click()');

	// The detail of a work.
	await press("#toggle-status");
	const work = await run(`fetch("/api/works/${failedWork}").then((r) => r.json())`);
	const board = await run('fetch("/api/work-status").then((r) => r.json())');
	check("the board of the gateway holds the failed work", JSON.stringify(board).includes(failedWork), JSON.stringify(board).slice(0, 600));
	console.log("DETAIL_BEFORE " + JSON.stringify(await run('document.querySelector("#work-detail").innerText')).slice(0, 500));
	await until("the detail", `document.querySelector("#work-detail .work-reports") && document.querySelector("#work-detail .work-id")?.textContent.includes(${JSON.stringify(failedWork.slice(0, 8))})`);
	const text = await run('document.querySelector("#work-detail").innerText');
	check("the detail has the title, the id and the reports of the API", ["Translate the user guide", failedWork.slice(0, 8), ...work.activity.map((entry: any) => entry.summary)].every((part) => text.includes(part)), { text: text.slice(0, 600), work });
	// The detail shows the first eight characters of the id, and the button beside them gives all of it.
	await run('window.__copied = null; Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => { window.__copied = text; } } }); document.querySelector("#work-detail .work-id button, #work-detail .work-copy").click()');
	const copied = await until("the copied id", "window.__copied");
	check("the button beside the id copies the whole id", copied === failedWork, { copied, failedWork });
	check("no page error", (await run("window.__errors")).length === 0, await run("window.__errors"));

	// Every page in both themes and the three levels of screen effects at three widths. Nothing may be wider than the page.
	for (const width of [1440, 1024, 390]) for (const theme of ["light", "dark"]) for (const lite of ["0", "1", "high"]) {
		await size(width, width === 390 ? 844 : 900);
		await run(`localStorage.setItem("zgw.theme", "${theme}"); localStorage.setItem("zgw.lite", "${lite}")`);
		await open();
		for (const [name, selector] of [["chat", null], ["inbox", "#toggle-inbox"], ["work", "#toggle-status"], ["settings", "#toggle-settings"]] as const) {
			if (selector) await press(selector);
			await run("new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))");
			const wide = await run("document.documentElement.scrollWidth - innerWidth");
			if (wide > 0) check(`${name} ${width} ${theme} ${lite}: nothing is wider than the page`, false, wide);
			writeFileSync(join(shots, `${name}-${width}-${theme}${lite === "1" ? "-low" : lite === "high" ? "-high" : ""}.jpg`), Buffer.from((await page("Page.captureScreenshot", { format: "jpeg", quality: 82 })).data, "base64"));
		}
	}
	// The head of the chat on a phone: the model, the new session, the connection and the menu stand beside each other, never over each other.
	const crowded: unknown[] = [];
	await run(`localStorage.setItem("zgw.theme", "light"); localStorage.setItem("zgw.lite", "0")`);
	for (const language of ["en", "ko"]) {
		await run(`fetch("/api/settings/language", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ language: "${language}" }) }).then((r) => r.status)`);
		for (const width of [320, 360, 390, 430, 560, 640]) {
			await size(width, 844);
			await open();
			await until(`the page in ${language}`, `document.documentElement.lang === "${language}" && document.querySelector("#conn").dataset.state === "connected"`);
			const head = await run(`(() => {
				const box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom].map(Math.round); };
				const words = [...document.querySelectorAll("#conn .conn-text")].filter((e) => e.getClientRects().length);
				const notice = document.querySelector("#notices"), press = notice.querySelector(".notice:not([hidden]) .text-btn");
				return { row: [".model-choice", "#rotate-session", "#conn", "#head-more"].map((s) => box(document.querySelector(s))), words: words.map((e) => e.textContent), cut: words.some((e) => e.scrollWidth > e.clientWidth), notice: press ? [box(notice), box(press)] : null };
			})()`);
			const over = head.row.some((box: number[], i: number) => i > 0 && box[0]! < head.row[i - 1][1]);
			const tight = head.notice !== null && (head.notice[1][2] - head.notice[0][2] < 3 || head.notice[0][3] - head.notice[1][3] < 3);
			if (over || tight || head.cut || head.words.length !== 1) crowded.push({ language, width, over, tight, ...head });
			if (width === 390) writeFileSync(join(shots, `head-390-${language}.jpg`), Buffer.from((await page("Page.captureScreenshot", { format: "jpeg", quality: 90 })).data, "base64"));
		}
	}
	check("the head of the chat on a phone has room for each of its parts, and a notice for its button", crowded.length === 0, crowded);
	const painted: unknown[] = [];
	for (const lite of ["0", "1"]) {
		await size(390, 844);
		await run(`localStorage.setItem("zgw.lite", "${lite}")`);
		await open();
		await press("#toggle-settings");
		const row = await run('(() => { const s = getComputedStyle(document.querySelector(".settings-nav .nav-item[aria-current]")); return [s.backgroundColor, s.backgroundImage, s.boxShadow]; })()');
		if (JSON.stringify(row) !== JSON.stringify(["rgba(0, 0, 0, 0)", "none", "none"])) painted.push({ lite, row });
	}
	check("the settings on a phone are a plain list, with no row filled", painted.length === 0, painted);
	// The first-run tour, from its own start to its end: each step the way its hint says, at every width and in both languages.
	for (const [width, language, theme, lite] of [[1440, "ko", "dark", "0"], [1440, "en", "light", "1"], [1024, "en", "light", "0"], [1024, "ko", "dark", "1"], [390, "ko", "light", "0"], [390, "en", "dark", "1"]] as const) {
		const at = `${width} ${language} ${theme}${lite === "1" ? " low-spec" : ""}`, wrong: unknown[] = [], steps: string[] = [];
		await size(width, width === 390 ? 844 : 900);
		await run(`fetch("/api/settings/language", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ language: "${language}" }) }).then((r) => r.status)`);
		await run(`localStorage.setItem("zgw.theme", "${theme}"); localStorage.setItem("zgw.lite", "${lite}"); localStorage.setItem("qa.tour", "1"); localStorage.removeItem("zgw.tour.done")`);
		await open();
		const sent = await run('document.querySelectorAll(".msg.mine").length');
		await run('import("/tour.js").then((m) => { window.__steps = m.TOUR_STEPS; })');
		for (let turn = 0; turn < 20; turn++) {
			// At rest: the hole and the bubble stand still for a quarter of a second, and it is another step than the last one.
			const step = await run(`new Promise((ok) => { const end = performance.now() + 15000; let last = "", since = 0; const look = () => { const id = document.body.getAttribute("data-tour-step");
				const box = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
				const now = id === null ? "over" : JSON.stringify([id, box(".tour-ring"), box(".tour-bubble"), ...(id === "accounts" ? [box("#accounts")] : [])]);
				if (now !== last) { last = now; since = performance.now(); }
				if ((performance.now() - since > 250 && (id !== "accounts" || document.querySelector("#accounts .text-btn")) && id !== ${JSON.stringify(steps.at(-1) ?? "")}) || performance.now() > end) ok(id); else setTimeout(look, 50); }; look(); })`);
			if (step === null) break;
			if (step === steps.at(-1)) { wrong.push({ step, stuck: true }); break; }
			steps.push(step);
			const seen = await run(`(() => {
				const step = window.__steps.find((each) => each.id === document.body.getAttribute("data-tour-step")), shown = (s) => [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height);
				const target = shown(step.target).length ? shown(step.target) : step.or ? shown(step.or) : [];
				const ring = document.querySelector(".tour-ring").getBoundingClientRect(), bubble = document.querySelector(".tour-bubble"), b = bubble.getBoundingClientRect();
				const inside = (r) => r.left >= ring.left - 1 && r.right <= ring.right + 1 && r.top >= ring.top - 1 && r.bottom <= ring.bottom + 1;
				const clipped = (r) => ({ left: Math.max(0, r.left), right: Math.min(innerWidth, r.right), top: Math.max(0, r.top), bottom: Math.min(innerHeight, r.bottom) });
				const words = [...bubble.querySelectorAll("p, button, a, span")].filter((e) => e.getClientRects().length);
				const hit = (e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); };
				// A target as high as the screen leaves the bubble no room beside it. Then it may lie over the target, but never over the buttons its words name.
				const room = Math.max(ring.top, innerHeight - ring.bottom) >= b.height + 20, meet = (r) => Math.max(0, Math.min(b.right, r.right) - Math.max(b.left, r.left)) * Math.max(0, Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top));
				const called = step.id === "accounts" ? [...document.querySelectorAll("#accounts button")].filter((e) => ["로그인", "계정 추가", "Sign in", "Add an account"].includes(e.textContent.trim())).slice(0, 2).map((e) => e.getBoundingClientRect()) : [];
				return { framed: target.length > 0 && target.every((r) => inside(clipped(r))), onScreen: ring.width > 8 && ring.height > 8 && ring.left >= 0 && ring.top >= 0 && ring.right <= innerWidth && ring.bottom <= innerHeight,
					bubbleFits: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight, overlap: room ? meet(ring) : 0, hides: called.filter((r) => meet(r) > 0).length, called: called.length,
					cut: words.filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline").map((e) => e.textContent), covered: words.filter((e) => !bubble.contains(hit(e))).map((e) => e.textContent),
					count: bubble.querySelector(".tour-count").textContent, next: !bubble.querySelector(".tour-next").hidden, advance: step.advance, ring: [ring.left, ring.top, ring.right, ring.bottom].map(Math.round), text: bubble.querySelector(".tour-text").textContent };
			})()`);
			if (!seen.framed || !seen.onScreen || !seen.bubbleFits || seen.overlap > 0 || seen.hides > 0 || (step === "accounts" && seen.called !== 2) || seen.cut.length || seen.covered.length) wrong.push({ step, ...seen });
			writeFileSync(join(shots, `tour-${width}-${language}-${String(steps.length).padStart(2, "0")}-${step}.jpg`), Buffer.from((await page("Page.captureScreenshot", { format: "jpeg", quality: 80 })).data, "base64"));
			// The step's own way on where it has one, else its button.
			await run(seen.advance === "input" ? '(() => { const i = document.querySelector("#input"); i.focus(); i.value = "hello"; i.dispatchEvent(new Event("input", { bubbles: true })); })()'
				: seen.advance === "click" ? '(() => { const s = window.__steps.find((each) => each.id === document.body.getAttribute("data-tour-step")); document.querySelector(s.hit ?? s.target).click(); })()' : 'document.querySelector(".tour-next").click()');
		}
		const end = await run(`({ hidden: document.querySelector("#zgw-tour").hidden, done: localStorage.getItem("zgw.tour.done"), step: document.body.getAttribute("data-tour-step"), left: document.querySelectorAll("[inert], [data-tour-inert], [data-tour-focus]").length,
			page: document.querySelector(".app").dataset.page, focus: document.activeElement?.className ?? "", sent: document.querySelectorAll(".msg.mine").length })`);
		const over = end.hidden && end.done === "1" && end.step === null && end.left === 0 && end.page === "settings" && /page-title|settings-title/.test(end.focus) && end.sent === sent;
		console.log(`TOUR ${at}: ${steps.join(" ")}`);
		check(`the tour runs to its end at ${at}`, wrong.length === 0 && over && steps.length >= 10 && steps.at(-1) === "manual", { wrong, end, sent, steps });
	}
	// Bug 890: a press sends what stands in the field while the keyboard still composes its last syllable, once, and leaves nothing behind.
	await size(1440, 900);
	await run('localStorage.removeItem("qa.tour"); localStorage.setItem("zgw.tour.done", "1")');
	await open();
	for (const [name, selector, text] of [["Plain", "#send-plain", "안녕하세요"], ["Ultra", "#send-ultra", "안녕히 계세요"], ["Swarm", "#send-swarm", "고맙습니다"]] as const) {
		const mine = `[...document.querySelectorAll(".msg.mine")].filter((row) => [...row.querySelectorAll("*")].some((e) => e.children.length === 0 && e.textContent.trim() === ${JSON.stringify(text)})).length`;
		await run('document.querySelector("#input").focus()');
		await page("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
		const composed = await run('document.querySelector("#input").value');
		// The first press opens the radial skill buttons (improvement 924), the second one sends.
		await until("the skills of the modes", 'document.querySelector("#send").getAttribute("aria-haspopup") === "menu"');
		for (const [what, target] of [["the send button", "#send"], [name, selector]] as const) {
			const [x, y] = await until(`${what} at rest`, `(() => { const box = document.querySelector(${JSON.stringify(target)}).getBoundingClientRect(), now = JSON.stringify([box.left, box.top, box.width]), still = window.__at === now && box.width > 20;
				window.__at = now; return still ? [(box.left + box.right) / 2, (box.top + box.bottom) / 2] : null; })()`);
			for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await page("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
		}
		// The text shows once it is taken; then the page gets time for a second one, which must not come.
		await run(`new Promise((ok) => { const end = performance.now() + 6000; const look = () => (${mine} > 0 || performance.now() > end) ? setTimeout(ok, 800) : setTimeout(look, 50); look(); })`);
		const after = await run(`({ sent: ${mine}, left: document.querySelector("#input").value })`);
		check(`${name} takes a Korean text whose last syllable is still composed`, composed === text && after.sent === 1 && after.left === "", { composed, ...after });
		await run('document.querySelector("#input").blur(); document.querySelector("#input").value = ""; document.querySelector("#input").dispatchEvent(new Event("input", { bubbles: true }))');
	}
	check("every page fits its width", !checks.some((entry) => !entry.pass && entry.name.includes("wider")));
	socket.close();
} catch (error) {
	if (error !== DONE) check("the run came to its end", false, error instanceof Error ? error.stack ?? error.message : String(error));
} finally {
	chrome.kill();
	await chrome.exited;
	await server.stop();
	await proxy.close();
	rmSync(root, { recursive: true, force: true });
	writeFileSync(join(import.meta.dir, FEATURES ? (process.argv[4] ? "features-part.json" : "features.json") : "result.json"), `${JSON.stringify({ passed: checks.filter((entry) => entry.pass).length, failed: checks.filter((entry) => !entry.pass).length, checks }, null, "\t")}\n`);
	console.log(`REAL_DONE passed=${checks.filter((entry) => entry.pass).length} failed=${checks.filter((entry) => !entry.pass).length}`);
	process.exit(checks.every((entry) => entry.pass) ? 0 : 1);
}
