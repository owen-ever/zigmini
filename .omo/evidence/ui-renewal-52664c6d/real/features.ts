// Work 52664c6d: the features of the old page that no unit test names, pressed one by one on the new page (gateway-check.ts <folder> features).
// Each result carries the number of its row in inventory-web.md; checklist-web.md points here. Left out on purpose: signing in again opens
// the provider's page in a browser, and the automatic cleaning moves files, so of the first only the button and of the second only the request.
import { join } from "node:path";

export interface Kit {
	run(expression: string): Promise<any>;
	until(what: string, expression: string): Promise<any>;
	page(method: string, params?: object): Promise<any>;
	size(width: number, height: number): Promise<any>;
	open(): Promise<void>;
	/** Only the steps whose name this pattern finds; every step without it. */
	only?: string;
	check(name: string, pass: boolean, seen?: unknown): void;
}

export async function pressFeatures({ run, until, page, size, open, check, only }: Kit): Promise<void> {
	const q = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;
	const click = (selector: string) => run(`${q(selector)}.click()`);
	const api = (path: string) => run(`fetch(${JSON.stringify(path)}).then((r) => r.json())`);
	const text = (words: string) => page("Input.insertText", { text: words });
	/** A press on the send button opens the radial skill buttons (improvement 924), and the press on Plain sends. */
	const send = async () => { await until("the skills of the modes", `${q("#send")}.getAttribute("aria-haspopup") === "menu"`); await click("#send"); await until("the send buttons", `${q("#send-plain")}.getBoundingClientRect().width > 0 && getComputedStyle(${q("#send-plain")}).visibility === "visible"`); await click("#send-plain"); };
	const mouse = async (points: readonly (readonly [string, number, number])[]) => { for (const [type, x, y] of points) await page("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 }); };
	const middle = (selector: string) => run(`(() => { const b = ${q(selector)}.getBoundingClientRect(); return [(b.left + b.right) / 2, (b.top + b.bottom) / 2]; })()`);
	/** Seen by a user: drawn, and not behind the edge of the window. */
	const seen = (selector: string) => run(`(() => { const e = ${q(selector)}; if (!e) return false; const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility === "visible"; })()`);
	const files = async (selector: string, path: string) => {
		const { root } = await page("DOM.getDocument");
		const { nodeId } = await page("DOM.querySelector", { nodeId: root.nodeId, selector });
		await page("DOM.setFileInputFiles", { nodeId, files: [path] });
	};
	const value = (selector: string, next: string, event = "change") => run(`(() => { const e = ${q(selector)}; e.value = ${JSON.stringify(next)}; e.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true })); })()`);
	/** What the chat shows when a step fails: its last rows and whether an answer still runs. */
	const rowsNow = () => run(`({ rows: [...document.querySelectorAll("#messages > *")].slice(-4).map((e) => e.className + ": " + e.textContent.trim().slice(0, 60)), running: !${q("#interrupt")}.hidden, streaming: document.querySelectorAll("#messages .streaming").length })`);
	const step = async (ids: string, name: string, body: () => Promise<unknown>) => {
		if (only !== undefined && !new RegExp(only).test(ids)) return;
		try { const wrong = await body(); check(`${ids} ${name}`, wrong === undefined || wrong === true, wrong); }
		catch (error) { check(`${ids} ${name}`, false, { error: error instanceof Error ? error.message : String(error), ...(await rowsNow()) }); }
	};
	const settings = async (pane: string) => { await click("#toggle-settings"); await click(`[data-show-pane="${pane}"]`); await until(`the settings ${pane}`, `[...document.querySelectorAll('[data-pane="${pane}"]')].some((e) => e.getBoundingClientRect().height > 0)`); };
	const picture = join(import.meta.dir, "../../../../docs/images/zig-icon.png");

	await size(1440, 900);
	await open();
	await step("W081", "the state of the engine is said", async () => (await run(`${q("#omo-status")}.textContent.trim()`)) !== "");
	await step("W004", "the thread of the chat is in its menu", async () => { await until("the thread", `${q("#conv-thread")}.textContent.trim() !== ""`); });

	await step("N922 N923", "the switches of the chat details slide, and the one of the main chat hides the lines of the steps", async () => {
		await settings("display");
		/** One press: which parts of the switch move, for how long, and what it says at once and at the end. */
		const slides = (selector: string) => run(`(async () => { const b = ${q(selector)}, was = b.getAttribute("aria-checked"); b.click();
			await new Promise((ok) => requestAnimationFrame(ok));
			const moves = document.getAnimations().filter((a) => a.effect.target === b), says = b.getAttribute("aria-checked");
			const times = moves.map((a) => a.effect.getTiming().duration), knob = moves.some((a) => a.effect.pseudoElement === "::before");
			await Promise.all(moves.map((a) => a.finished));
			return { turned: says !== was, knob, times: [...new Set(times)], on: Number(getComputedStyle(b).getPropertyValue("--on")), says }; })()`);
		const offered = await run(`!${q("#toggle-work-steps-row")}.hidden`), wrong: unknown[] = [];
		for (const selector of ["#toggle-steps", ...(offered ? ["#toggle-work-steps"] : [])]) for (const end of ["false", "true"]) {
			const saw = await slides(selector);
			if (!saw.turned || !saw.knob || saw.times.length !== 1 || saw.times[0] !== 240 || saw.says !== end || saw.on !== (end === "true" ? 1 : 0)) wrong.push({ selector, ...saw });
			if (selector === "#toggle-steps") {
				await click("#conv-list .nav-item"); await until("the chat", `${q("#messages")}.clientHeight > 0 && ${q("#messages")}.classList.contains("no-steps") === ${end === "false"}`);
				await settings("display");
			}
		}
		await click("#conv-list .nav-item");
		return wrong.length === 0 ? true : { offered, wrong };
	});
	await step("W064", "a picture picked as a file stands above the field, and can be taken away", async () => {
		await files("#attach-input", picture);
		await until("the picture", `${q("#attach-tray")}.querySelector("img")`);
		await run(`${q("#attach-tray")}.querySelector("button").click()`);
		await until("no picture", `!${q("#attach-tray")}.querySelector("img")`);
	});

	await step("W028 W029", "the buttons go to the message before, the next one and the end", async () => {
		await size(1440, 470);
		try {
		for (const words of ["first message", "second message", "third message"]) {
			await run(`${q("#input")}.focus()`); await text(words); await send();
			await until(words, `[...document.querySelectorAll(".msg.mine")].some((e) => e.textContent.includes(${JSON.stringify(words)}))`);
		}
		// The accounts are invented, so no answer comes, only its error again and again. Each new row pulls a list at its end back to the end
		// (bug 894, stream-scroll-check.ts): the turn is stopped before the buttons are pressed.
		await until("a turn that runs", `!${q("#interrupt")}.hidden`); await click("#interrupt"); await until("the stopped turn", `${q("#interrupt")}.hidden`);
		const top = `Math.round(${q("#messages")}.scrollTop)`, end = `(${q("#messages")}.scrollHeight - ${q("#messages")}.clientHeight - ${q("#messages")}.scrollTop < 3)`;
		const settled = () => run(`new Promise((ok) => { let last = -1, same = 0; const look = () => { const now = ${top}; same = now === last ? same + 1 : 0; last = now; same > 8 ? ok(now) : requestAnimationFrame(look); }; look(); })`);
		await run(`${q("#messages")}.scrollTop = 1e6`);
		const bottom = await settled(); await click("#nav-prev"); const before = await settled(); await click("#nav-next"); const next = await settled();
		await click("#nav-prev"); await settled(); await run(`${q("#nav-next")}.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`); await settled();
		const last = await run(end);
		return bottom > 0 && before < bottom && next > before && last ? true : { bottom, before, next, last };
		} finally { await size(1440, 900); }
	});

	await step("W074 W075", "the memo opens, keeps what is typed at the gateway, and closes with a press outside", async () => {
		await click("#toggle-memo"); await until("the memo", `!${q("#memo")}.hidden && ${q("#memo")}.getBoundingClientRect().height > 100`);
		await run(`${q("#memo-text")}.focus()`); await text("buy oat milk"); await run(`${q("#memo-text")}.blur()`);
		await until("the saved memo", `(window.__memo = window.__memo ?? null, fetch("/api/memo").then((r) => r.json()).then((m) => { window.__memo = m.text; }), window.__memo === "buy oat milk")`);
	});
	await step("W076 W077 W080", "a picture goes into the memo, and the count says it", async () => {
		const before = await run(`${q("#memo-image-count")}.textContent`);
		await files("#memo-image-input", picture);
		await until("the picture of the memo", `${q("#memo")}.querySelector(".memo-image img")`);
		const count = await run(`${q("#memo-image-count")}.textContent`), saved = (await api("/api/memo")).images.length;
		return saved === 1 && count !== before && (await seen("#memo-add-image")) ? true : { before, count, saved };
	});
	await step("W079", "the memo is dragged to another size, and the size is kept", async () => {
		const width = `Math.round(${q("#memo")}.getBoundingClientRect().width)`, from = await run(width), [x, y] = await middle("#memo-resize");
		await mouse([["mousePressed", x, y], ["mouseMoved", x + 40, y - 20], ["mouseMoved", x + 80, y - 40], ["mouseReleased", x + 80, y - 40]]);
		const to = await run(width);
		await until("the saved size", `(fetch("/api/memo").then((r) => r.json()).then((m) => { window.__width = m.width; }), window.__width === ${to})`);
		return to >= from + 60 ? true : { from, to };
	});
	await step("W074", "a press outside closes the memo", async () => {
		await mouse([["mousePressed", 700, 200], ["mouseReleased", 700, 200]]);
		await until("no memo", `${q("#memo")}.hidden || ${q("#memo")}.getBoundingClientRect().height === 0`);
	});

	await step("W086", "a double click on the agent's name lets it be changed", async () => {
		await run(`${q("#agent-profile")}.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }))`);
		await until("a field for the name", `document.activeElement?.tagName === "INPUT" && ${q("#agent-profile")}.parentElement.contains(document.activeElement)`);
		await text(" Two"); await run('document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))');
		await until("the saved name", `(fetch("/api/profile").then((r) => r.json()).then((p) => { window.__name = p.agentName; }), /Two/.test(window.__name ?? ""))`);
	});

	await step("W089 W096", "the work status folds and unfolds, and has its line and its list for a screen reader", async () => {
		const open = `${q("#work-status-fold")}.getAttribute("aria-expanded")`, first = await run(open);
		await click("#work-status-fold"); const second = await run(open); await click("#work-status-fold"); const third = await run(open);
		const line = await run(`${q("#work-status-caption")}.textContent.trim()`), list = await run(`${q("#work-status-list")}.children.length`);
		return first === "true" && second === "false" && third === "true" && line !== "" && list > 0 ? true : { first, second, third, line, list };
	});

	await step("W109 W110", "the events show, one opens to its data, and they are cleared", async () => {
		await click("#toggle-dev"); await until("events", `${q("#dev-log")}.querySelectorAll("details").length > 0`);
		await run(`${q("#dev-log")}.querySelector("details summary").click()`);
		const data = await run(`(() => { const d = ${q("#dev-log")}.querySelector("details[open]"); return d ? d.textContent.length - d.querySelector("summary").textContent.length : 0; })()`);
		await click("#clear-dev"); const left = await run(`${q("#dev-log")}.querySelectorAll("details[open]").length`);
		await click("#toggle-dev");
		return data > 2 && left === 0 ? true : { data, left };
	});

	await step("W099 W102", "the inbox says its counts; an item is kept or deleted after a question", async () => {
		await click("#toggle-inbox"); await until("items", `${q("#inbox-list")}.querySelectorAll(".inbox-dismiss-open").length > 0`);
		const count = `${q("#inbox-list")}.querySelectorAll(".inbox-dismiss-open").length`, first = await run(count), words = await run(`${q("#inbox-summary")}.textContent.trim()`);
		await run(`${q("#inbox-list")}.querySelector(".inbox-dismiss-open").click()`); await until("the question", q(".inbox-dismiss-keep"));
		await click(".inbox-dismiss-keep"); await until("the kept item", `!${q(".inbox-dismiss-keep")} && ${count} === ${first}`);
		await run(`${q("#inbox-list")}.querySelector(".inbox-dismiss-open").click()`); await until("the question again", q(".inbox-dismiss-confirm"));
		await click(".inbox-dismiss-confirm"); await until("one item less", `${count} === ${first - 1}`);
		return words !== "" ? true : { words };
	});

	await step("W012 W015 W016 W017", "the four voice switches are there with their state", async () => {
		await settings("voice");
		const all = await run(`["voice", "clap", "wake", "tts"].map((n) => { const b = document.querySelector("#toggle-" + n), r = b.getBoundingClientRect(); return [n, b.getAttribute("role"), b.getAttribute("aria-checked"), r.width > 0, b.disabled]; })`);
		return all.every(([, role, on, drawn]: any[]) => role === "switch" && /^(true|false)$/.test(on) && drawn) ? true : all;
	});
	await step("W017", "the spoken answers are switched on and off", async () => {
		const on = `${q("#toggle-tts")}.getAttribute("aria-checked")`, first = await run(on);
		await click("#toggle-tts"); await until("the other state", `${on} !== "${first}"`); await click("#toggle-tts"); await until("the first state", `${on} === "${first}"`);
	});
	await step("W156", "the notification level is chosen and kept at the gateway", async () => {
		await settings("notify"); await until("a level that can be chosen", `!${q("#notification-mode")}.disabled`);
		const next = await run(`[...${q("#notification-mode")}.options].map((o) => o.value).find((v) => v !== ${q("#notification-mode")}.value)`);
		await value("#notification-mode", next); await until("the saved level", `(fetch("/api/settings/notifications").then((r) => r.text()).then((s) => { window.__level = s; }), (window.__level ?? "").includes(${JSON.stringify(`"${next}"`)}))`);
	});
	await step("W122", "the field of an API key opens and closes", async () => {
		await settings("accounts"); await until("a key button", q('#accounts-body [data-action="key"]'));
		await click('#accounts-body [data-action="key"]'); await until("the form", q("#accounts-body .account-key input"));
		await run(`[...document.querySelectorAll("#accounts-body .account-key button")].at(-1).click()`); await until("no form", `!${q("#accounts-body .account-key")}`);
	});
	await step("W123", "an account has its buttons, and pinning it holds", async () => {
		const row = '#accounts-body .account-row', names = await run(`[...${q(row)}.querySelectorAll("[data-action]")].map((b) => b.dataset.action)`);
		const pinned = `${q(`${row} [data-action="pin"]`)}.getAttribute("aria-pressed")`, first = await run(pinned);
		await click(`${row} [data-action="pin"]`); await until("the other state", `${pinned} === "${first === "true" ? "false" : "true"}"`);
		const missing = ["relogin", "pin", "remove"].filter((name) => !names.includes(name)), order = await run('document.querySelectorAll(\'#accounts-body [data-action="up"], #accounts-body [data-action="down"]\').length');
		return missing.length === 0 && order > 0 ? true : { names, order };
	});
	await step("W150", "a term goes into the list of the security check", async () => {
		await settings("security"); await until("a list that is read", `!${q("#security-baseline-add")}.disabled || !${q("#security-baseline-refresh")}.disabled`);
		const rows = `${q("#security-baseline-list")}.children.length`, first = await run(rows);
		await run(`${q("#security-baseline-input")}.focus()`); await text("invented-term-for-the-check"); await until("Add", `!${q("#security-baseline-add")}.disabled`);
		await run(`${q("#security-baseline-form")}.requestSubmit()`); await until("one term more", `${rows} === ${first + 1}`);
	});
	await step("W164", "a scheduled run is written in its form and saved", async () => {
		await settings("auto"); await until("the button for a new one", `!!document.querySelector('#scheduled-runs-body [data-action="add"]:not(:disabled)')`);
		await click('#scheduled-runs-body [data-action="add"]'); await until("the form", q("form.schedule-form"));
		const field = (name: string) => `form.schedule-form [data-field="${name}"]`, fields = await run('[...document.querySelectorAll("form.schedule-form [data-field]")].map((f) => f.dataset.field)');
		await value(field("name"), "Morning notes", "input"); await value(field("content"), "Write three lines about yesterday.", "input"); await value(field("cadence"), "weekly");
		const days = await run('!document.querySelector(\'form.schedule-form [data-row="days"]\').hidden'); await run('document.querySelector(\'form.schedule-form [data-day="1"]\').checked = true'); await value(field("time"), "09:10");
		await run('document.querySelector("form.schedule-form").requestSubmit()'); await until("the saved run", `[...document.querySelectorAll(".schedule-item")].some((e) => e.textContent.includes("Morning notes"))`);
		const missing = ["name", "contentKind", "content", "cadence", "date", "time", "cwd", "scriptTimeoutS", "workLimitMin"].filter((name) => !fields.includes(name));
		return days && missing.length === 0 ? true : { days, missing };
	});
	await step("W160", "the scheduled run is switched off and on", async () => {
		const on = `${q(".schedule-item [role=switch]")}.getAttribute("aria-checked")`, first = await run(on);
		await click(".schedule-item [role=switch]"); await until("the other state", `${on} === "${first === "true" ? "false" : "true"}" && !${q(".schedule-item [role=switch]")}.disabled`);
	});
	await step("W171 W172 W173 W174", "the period of the automatic cleaning is chosen, also in days of one's own", async () => {
		await settings("update"); await until("a period that can be chosen", `!${q("#gc-auto-days")}.disabled`);
		await value("#gc-auto-days", "30"); await until("30 days", `(fetch("/api/housekeeping/auto-clean").then((r) => r.text()).then((s) => { window.__auto = s; }), /\\b30\\b/.test(window.__auto ?? "")) && !${q("#gc-auto-days")}.disabled`);
		await value("#gc-auto-days", "custom"); await until("the field for the days", `!${q("#gc-auto-custom")}.hidden`);
		await value("#gc-auto-custom-days", "12", "input"); await run(`${q("#gc-auto-custom")}.requestSubmit()`);
		await until("12 days", `(fetch("/api/housekeeping/auto-clean").then((r) => r.text()).then((s) => { window.__auto = s; }), /\\b12\\b/.test(window.__auto ?? ""))`);
	});
	await step("W170", "the switch of the automatic cleaning asks the gateway for it", async () => {
		// Only the request: the gateway would move files. The page gets a refusal, so it keeps its state.
		await run(`(() => { const real = window.fetch; window.__asked = []; window.fetch = (url, init) => init?.method === "PUT" && String(url).includes("/auto-clean") ? (window.__asked.push(String(init.body)), Promise.resolve(new Response("{}", { status: 503 }))) : real(url, init); })()`);
		await until("a switch that can be pressed", `!${q("#toggle-gc-auto")}.disabled`); await click("#toggle-gc-auto"); await until("the request", "window.__asked.length > 0");
		const asked = await run("window.__asked");
		return /true/.test(asked[0]) ? true : asked;
	});
	await step("W036 W037", "a part of a diagram is chosen and left, and its source opens", async () => {
		await open();
		// The page's own module draws it, in the list of the messages, as it does for a message. The stored messages clear the list as they come.
		await until("the stored messages", 'document.querySelector("#messages .msg")');
		await run(`import("/diagram.js").then((m) => { const source = JSON.stringify({ version: 2, nodes: [{ id: "a", label: "Phone" }, { id: "b", label: "Gateway" }], edges: [{ from: "a", to: "b", label: "asks" }] });
			const figure = m.createDiagram(document, m.parseDiagram(source).diagram ?? JSON.parse(source), source); figure.element.id = "qa-diagram"; document.querySelector("#messages").append(figure.element); })`);
		const chosen = '[...document.querySelectorAll("#qa-diagram [data-node]")].map((n) => [n.dataset.node, n.getAttribute("aria-pressed") ?? n.className.baseVal ?? n.className].join()).join("|")';
		const rest = await run(chosen); await run('document.querySelector("#qa-diagram [data-node]").dispatchEvent(new MouseEvent("click", { bubbles: true }))'); const one = await run(chosen);
		await run('document.querySelector("#qa-diagram [data-node]").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))'); const none = await run(chosen);
		await run('document.querySelector("#qa-diagram .diagram-source summary").click()');
		const source = await run('(() => { const d = document.querySelector("#qa-diagram .diagram-source"); return d.open && d.querySelector("pre").getBoundingClientRect().height > 0 && d.textContent.includes("Gateway"); })()');
		return one !== rest && none === rest && source ? true : { rest, one, none, source };
	});
	await step("W098", "the inbox reads its next page with the button", async () => {
		// The invented inbox has one page: the first answer is given a next one, and the request for it is watched.
		const { identifier } = await page("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const real = window.fetch; window.__pages = []; window.fetch = async (url, init) => { const at = new URL(String(url), location.href); const answer = await real(url, init);
			if (at.pathname !== "/api/decisions" || (init?.method ?? "GET") !== "GET") return answer; const list = await answer.json(); window.__pages.push(at.searchParams.get("cursor")); if (window.__pages.length === 1) list.nextCursor = window.__cursor = list.decisions.at(-1).id; return Response.json(list); }; })()` });
		try { await open(); } finally { await page("Page.removeScriptToEvaluateOnNewDocument", { identifier }); }
		// The page reads the inbox when it is connected. An inbox that is opened before that reads it too, and the second answer has no next page.
		await until("the inbox that was read", "window.__pages.length === 1");
		await click("#toggle-inbox");
		await until("the button for more", `(${q("#inbox-more")}.getBoundingClientRect().height > 0)`);
		await click("#inbox-more"); await until("the request for the next page", "window.__pages.some((cursor) => cursor !== null && cursor === window.__cursor)");
	});
	await step("W117", "the update leads to the questions that wait", async () => {
		await settings("update"); await click("#update-questions-open"); await until("the inbox", `${q("#inbox-list")}.getBoundingClientRect().height > 0`);
	});
	await step("W210", "the manual opens and is read", async () => {
		await open(); await settings("display"); await click("#manual-settings-open");
		await until("the text of the manual", `!${q("#manual")}.hidden && ${q("#manual-body")}.textContent.length > 1000`);
	});
	await step("all", "no page error while the features were pressed", async () => { const errors = await run("window.__errors"); return errors.length === 0 ? true : errors; });
}
