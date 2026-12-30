// Work 2a31df47, the switches that slide: holds each of the 18 switches of the page at its start, at half its time and at its
// end, and checks the behaviours 2 to 8 of the work's order with a measured value each. A step of qa-host.ts:
//   {"cmd": ["bun", ".omo/evidence/switch-slide-2a31df47/measure.ts", "[a pattern of the parts to run]"]}
// It writes measure.json (measure-part.json with a pattern) beside this file. Nothing here waits for a time: the page's time is
// held (browser.ts), and a press that goes to the gateway is followed by the change it brings.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Look, repl, settings, step } from "./browser.ts";

const WIDE: Look = { width: 1440, height: 900, theme: "light" };
const PACE_MS = 240, EASE = "cubic-bezier(0, 0, 0.58, 1)";
/** How far a move with the page's ease is at half its time: the y of the curve where its x is 0.5. */
const HALF = (() => {
	let s = 0.5;
	for (let i = 0; i < 40; i++) s -= (1.74 * s * s - 0.74 * s * s * s - 0.5) / (3.48 * s - 2.22 * s * s);
	return 3 * s * s - 2 * s * s * s;
})();

/** What every part can use in the page: the three moments of a knob or a mark, and the element that has to stay. */
const HELP = `
	const moments = [["start", 0], ["half", ${PACE_MS / 2}], ["end", ${PACE_MS}]];
	const knobAt = async (selector) => { const out = {}; for (const [name, ms] of moments) { await run("qa.at(" + ms + ")"); out[name] = await run("qa.knob(" + sel(selector) + ")"); } return out; };
	const markAt = async (selector) => { const out = {}; for (const [name, ms] of moments) { await run("qa.at(" + ms + ")"); out[name] = await run("qa.mark(" + sel(selector) + ")"); } return out; };
	const settle = () => run("qa.end()");
	const keep = (selector) => run("(() => { window.__kept = " + sel(selector) + "; return true; })()");
	const kept = (selector) => run("window.__kept === " + sel(selector) + " && window.__kept.isConnected");
	const free = (selector) => until("the switch can be pressed", "!" + sel(selector) + ".disabled");
	const pane = async (name) => { await run(sel("[data-show-pane=" + name + "]") + ".click()"); await pass(4); };
	/**
	 * One on/off switch: pressed, held at the three moments, and pressed back. by is "go" for a switch of the gateway, "press" for
	 * one of the page. "same" says that the pressed element itself is still in the page when its value has changed.
	 */
	const turned = async (name, screen, selector, how, by = "go", back = true) => {
		await run(sel(selector) + ".scrollIntoView({ block: 'center' })");
		await free(selector);
		const seen = await run("qa.turn(" + sel(selector) + ", " + q(by) + ", ${PACE_MS})");
		await settle();
		const rest = await run("(() => { const el = " + sel(selector) + "; return el ? qa.knob(el) : null; })()");
		if (back) { await free(selector); await run("qa." + by + "(" + sel(selector) + ")"); await settle(); }
		data("place", { name, screen, how, kind: "switch", ...seen, rest });
	};
	/** One choice switch: another segment pressed, the mark held at the three moments, and the first one pressed again. */
	const chosen = async (name, screen, group, to, back, how) => {
		const seen = await run("qa.choose(" + sel(group) + ", " + sel(to) + ", ${PACE_MS})");
		await settle();
		const rest = await run("qa.mark(" + sel(group) + ")");
		await run("qa.press(" + sel(back) + ")");
		await settle();
		data("place", { name, screen, how, kind: "choice", ...seen, rest });
	};
	const switchMoves = () => run("qa.moves().filter((move) => /switch|segment|toggle|work-tab|pe-field/.test(move.of))");
`;

export const PARTS: { readonly name: string; readonly look?: Look; readonly body: string }[] = [
	{ name: "setup", body: `
	data("language", await run("fetch('/api/settings/language', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: 'ko' }) }).then((answer) => answer.status)"));
	${settings("auto")}
	await until("the scheduled runs", sel("#scheduled-runs-body [data-action=add]"));
	if (!(await run("Boolean(" + sel("#scheduled-runs-body [data-schedule]") + ")"))) {
		await run(sel("#scheduled-runs-body [data-action=add]") + ".click()");
		await until("the form", sel("#scheduled-runs-body [data-part=form]"));
		// It comes due once, in 2027: no run starts while the checks go on.
		await run("(() => { const form = document.querySelector('#scheduled-runs-body [data-part=form]'), field = (name) => form.querySelector('[data-field=' + name + ']'); field('name').value = '아침 요약'; field('content').value = '오늘 할 일을 세 줄로 알려 줘.'; field('cadence').value = 'once'; field('cadence').onchange(); field('date').value = '2027-06-01'; field('time').value = '09:00'; form.querySelector('[data-action=save]').click(); return true; })()");
		await until("the schedule", sel("#scheduled-runs-body [data-schedule]"));
	}
	data("schedule", await run("[...document.querySelectorAll('#scheduled-runs-body [data-schedule]')].map((row) => row.querySelector('.device-name').textContent + ' / ' + row.querySelector('.switch').getAttribute('aria-checked'))"));
	await run(sel("#agent-manage") + ".click()");
	await until("the agents", sel("#pe-new"));
	if (!(await run("Boolean(" + sel("#pe-agent-list [data-act=edit]") + ")"))) {
		await run(sel("#pe-new") + ".click()");
		await until("the editor", sel("#pe-form #pe-field-name"));
		await page.locator("#pe-field-name").first().fill("여행 도우미");
		await page.locator("#pe-field-description").first().fill("여행 계획을 함께 짜는 도우미");
		await page.locator("#pe-body").first().fill("너는 여행 계획을 돕는다. 날짜와 예산을 먼저 묻는다.");
		await run(sel("#pe-save") + ".click()");
		await until("the saved agent", sel("#agent-head-name"), 40000);
	}
	data("agents", await run("fetch('/api/agents').then((answer) => answer.json()).then((list) => list.map((agent) => agent.name ?? agent.id))"));
` },
	{ name: "display", body: `${HELP}
	${settings("display")}
	await chosen("#theme-choice (app.js renderLook)", "설정 > 화면과 언어", "#theme-choice", "[data-theme-choice=dark]", "[data-theme-choice=light]", "밝게에서 어둡게를 누름");
	// The low-spec switch: turning it on takes the page's pace away, so that press is at once. Turning it off gives the pace back first, so it slides.
	await keep("#toggle-lite");
	const fresh = await run("qa.press(" + sel("#toggle-lite") + ")");
	const turningOn = { fresh, moves: await switchMoves(), knob: await run("qa.knob(" + sel("#toggle-lite") + ")"), pace: await run("getComputedStyle(document.documentElement).getPropertyValue('--move-open')") };
	const marked = await run("qa.press(" + sel("[data-theme-choice=dark]") + ")");
	const lowSpec = { fresh: marked, moves: await switchMoves(), mark: await run("qa.mark(" + sel("#theme-choice") + ")"), page: await run("getComputedStyle(document.body).backgroundColor") };
	await run("qa.press(" + sel("[data-theme-choice=light]") + ")");
	const before = await run("qa.knob(" + sel("#toggle-lite") + ")");
	await run("qa.press(" + sel("#toggle-lite") + ")");
	const moves = await run("qa.moves()");
	const at = await knobAt("#toggle-lite");
	await settle();
	data("place", { name: "#toggle-lite", screen: "설정 > 화면과 언어", how: "켠 뒤 다시 꺼서 잼 (켤 때는 저사양이라 바로 바뀜)", kind: "switch", before, moves, at, rest: await run("qa.knob(" + sel("#toggle-lite") + ")"), same: await kept("#toggle-lite") });
	data("low-spec", { turningOn, lowSpec });
` },
	{ name: "voice", body: `${HELP}
	${settings("voice")}
	// The gateway of the checks starts no voice service and the page gets no microphone: the answer to "voice on" and the microphone are the check's own.
	await run("(() => { const real = window.fetch; window.fetch = (input, init) => { const url = String(input?.url ?? input); if (url.endsWith('/api/settings/voice') && init?.method === 'PUT') return Promise.resolve(new Response(JSON.stringify({ enabled: JSON.parse(init.body).enabled }), { status: 200, headers: { 'content-type': 'application/json' } })); return real(input, init); }; const mic = window.__mic = { silent: true, held: null, fail: false, refuse() { mic.fail = true; mic.held?.reject(new DOMException('no microphone in this check', 'NotFoundError')); } }; navigator.mediaDevices.getUserMedia = () => { if (mic.silent) return Promise.resolve(new AudioContext().createMediaStreamDestination().stream); mic.held = Promise.withResolvers(); if (mic.fail) mic.refuse(); return mic.held.promise; }; return true; })()");
	data("voice before", await run("({ voice: qa.knob(document.querySelector('#toggle-voice')), blocked: document.querySelector('#toggle-voice').disabled, rows: ['tts', 'wake', 'clap'].map((name) => document.querySelector('#toggle-' + name).getClientRects().length) })"));
	const wasOn = (await run(sel("#toggle-voice") + ".getAttribute('aria-checked')")) === "true";
	if (!wasOn) { await run("qa.go(" + sel("#toggle-voice") + ")"); await settle(); }
	await turned("#toggle-voice", "설정 > 음성", "#toggle-voice", "누름. 게이트웨이의 답은 이 확인이 대신 줌(음성 서버를 건드리지 않으려고)", "go");
	await turned("#toggle-tts", "설정 > 음성", "#toggle-tts", "음성을 켠 상태에서 누름", "press");
	await turned("#toggle-clap", "설정 > 음성", "#toggle-clap", "누름. 마이크는 이 확인이 준 소리 없는 것", "go");
	// The wake word waits for its microphone: the switch is on while it loads, and goes off when the microphone is refused.
	await run("(() => { window.__mic.silent = false; return true; })()");
	const seen = await run("qa.turn(" + sel("#toggle-wake") + ", 'press', ${PACE_MS})");
	await settle();
	const rest = await run("qa.knob(" + sel("#toggle-wake") + ")");
	const off = await run("(() => { const el = document.querySelector('#toggle-wake'); if (el.getAttribute('aria-checked') === 'false') return 'off already'; const told = qa.changed(el); window.__mic.refuse(); return told; })()").catch((error) => String(error));
	await settle();
	data("place", { name: "#toggle-wake", screen: "설정 > 음성", how: "누름. 마이크를 기다리는 동안 켜져 있고, 이 확인이 마이크를 거절하면 꺼짐", kind: "switch", ...seen, rest, extra: { off, after: await run("qa.knob(" + sel("#toggle-wake") + ")") } });
	if (!wasOn) { await free("#toggle-voice"); await run("qa.go(" + sel("#toggle-voice") + ")"); await settle(); }
` },
	{ name: "gateway", body: `${HELP}
	${settings("notify")}
	await turned("#toggle-main-goal", "설정 > 알림과 대화", "#toggle-main-goal", "누름. 게이트웨이의 답이 온 뒤에 움직임");
	await pane("security");
	await turned("#toggle-security", "설정 > 보안 검사", "#toggle-security", "누름. 게이트웨이의 답이 온 뒤에 움직임");
	await turned("#toggle-repo-security", "설정 > 보안 검사", "#toggle-repo-security", "누름. 게이트웨이의 답이 온 뒤에 움직임");
	// The formal checks are hidden (bug 377). The check shows them for itself and hides them again.
	const tools = await run("(() => { document.querySelector('#formal-verification').hidden = false; return [...document.querySelectorAll('#formal-tools .switch')].map((each) => each.disabled); })()");
	data("formal tools", tools);
	if (tools.length > 0 && !tools[0]) await turned("renderFormal (app.js)", "설정 > 보안 검사의 숨긴 구역", "#formal-tools li:first-child .switch", "버그 377로 숨긴 구역을 이 확인에서만 보이게 한 뒤 누름");
	else data("place", { name: "renderFormal (app.js)", screen: "설정 > 보안 검사의 숨긴 구역", how: "누를 수 있는 도구 행이 없었음", kind: "missing" });
	await run("(() => { document.querySelector('#formal-verification').hidden = true; return true; })()");
	await pane("auto");
	await turned("#toggle-heavy-slots", "설정 > 자동 실행", "#toggle-heavy-slots", "누름. 게이트웨이의 답이 온 뒤에 움직임");
	await until("the schedule", sel("#scheduled-runs-body [data-schedule] .switch"));
	await turned("schedules.js item()", "설정 > 자동 실행 > 예약 실행", "#scheduled-runs-body [data-schedule] .switch", "누름. 목록을 다시 읽은 답이 온 뒤에 움직임");
	await pane("update");
	await free("#toggle-gc-auto");
	await turned("#toggle-gc-auto", "설정 > 업데이트와 정리", "#toggle-gc-auto", "누름. 게이트웨이의 답이 온 뒤에 움직임");
` },
	{ name: "side", body: `${HELP}
	await until("the usage", sel("#usage .usage-side"));
	await chosen("usage.js sideSwitch()", "옆 칸의 AI 구독 사용량", "#usage .usage-side", "#usage [data-focus='side:used']", "#usage [data-focus='side:left']", "사용을 누름");
	// The arrow keys choose and take the focus along, as before: the group and its two radios are the same elements.
	await run("(() => { window.__radios = [...document.querySelectorAll('#usage .usage-side .segment')]; window.__radios[1].focus(); return true; })()");
	await key("ArrowLeft");
	const keys = await run("({ chosen: document.querySelector('#usage [aria-checked=true]').dataset.focus, focus: document.activeElement.dataset.focus, same: window.__radios.every((radio, at) => radio === document.querySelectorAll('#usage .usage-side .segment')[at]), tab: window.__radios.map((radio) => radio.tabIndex), moves: qa.moves().filter((move) => /segment/.test(move.of)).length })");
	await key("ArrowRight");
	await settle();
	data("keyboard", { usage: keys, after: await run("document.activeElement.dataset.focus") });
	await run(sel("#toggle-status") + ".click()");
	await pass(30);
	await until("the tabs", sel("#work-detail .work-tabs"));
	await chosen("workpage.js tabs()", "작업 현황 > 작업 상세", "#work-detail .work-tabs", "#work-detail [data-focus='tab:pane']", "#work-detail [data-focus='tab:info']", "할 일 탭을 누름");
	await run("(() => { window.__head = document.querySelector('#work-detail .work-detail-head'); return true; })()");
	await run(sel("#work-detail [data-focus='tab:info']") + ".focus()");
	await key("ArrowRight");
	const tabs = await run("({ chosen: document.querySelector('#work-detail [aria-selected=true]').dataset.focus, focus: document.activeElement.dataset.focus, head: window.__head === document.querySelector('#work-detail .work-detail-head'), moves: qa.moves().filter((move) => /work-tab/.test(move.of)).length })");
	await key("Home");
	await settle();
	data("keyboard tabs", { tabs, after: await run("document.activeElement.dataset.focus") });
` },
	{ name: "agents", body: `${HELP}
	await run(sel("#agent-manage") + ".click()");
	await until("the list of agents", sel("#pe-agent-list [data-act=edit]"));
	await run(sel("#pe-agent-list [data-act=edit]") + ".click()");
	await until("the editor", sel("#pe-form #pe-field-notify"));
	await pass(40);
	await turned("에이전트 편집기의 스위치 (app.js renderEditorRow)", "에이전트 > 편집 (등록 에이전트 잠금을 연 시험 게이트웨이)", "#pe-field-notify", "알림 스위치를 누름", "press", false);
	// The clear button of the row gives the field back to its default: the same switch slides off.
	const clear = await run("Boolean(" + sel("[data-field=notify] .pe-clear") + ")");
	if (clear) {
		await keep("#pe-field-notify");
		const before = await run("qa.knob(" + sel("#pe-field-notify") + ")");
		await run("qa.press(" + sel("[data-field=notify] .pe-clear") + ")");
		const moves = await run("qa.moves()");
		const at = await knobAt("#pe-field-notify");
		await settle();
		data("clear", { before, moves, at, rest: await run("qa.knob(" + sel("#pe-field-notify") + ")"), same: await kept("#pe-field-notify"), words: await run(sel("[data-field=notify] .pe-toggle span") + ".textContent"), clearLeft: await run("Boolean(" + sel("[data-field=notify] .pe-clear") + ")") });
	} else data("clear", { missing: true });
	data("place", { name: "renderForbiddenRow (app.js)", screen: "에이전트 > 편집", how: "늘 꺼져 있고 누를 수 없음: 눌러도 값과 움직임이 없는지 봄", kind: "fixed",
		state: await run("(() => { const el = document.querySelector('#pe-field-tools-bash'), was = el.getAttribute('aria-checked'); el.click(); return { disabled: el.disabled, ariaDisabled: el.getAttribute('aria-disabled'), before: was, after: el.getAttribute('aria-checked'), fresh: qa.take(), knob: qa.knob(el) }; })()") });
	// A grant of a tool: the owner adds one from the search, and its switch takes it back.
	await until("the tool grants", sel("#pe-tools") + ".getAttribute('aria-busy') === 'false'");
	if (!(await run("Boolean(" + sel("#pe-tools .pe-tool-row .switch:not(:disabled)") + ")"))) {
		await page.locator("#pe-tool-search").first().fill("web");
		await until("the tools that can be added", sel("#pe-tool-search-results .pe-tool-add") + " || " + sel("#pe-tool-search-results .pe-empty, #pe-tool-search-results .pe-tool-status.error"), 30000);
		data("catalog", await run("[...document.querySelectorAll('#pe-tool-search-results .pe-tool-result')].slice(0, 8).map((row) => row.querySelector('.pe-tool-name').textContent)"));
		if (await run("Boolean(" + sel("#pe-tool-search-results .pe-tool-add") + ")")) {
			await run(sel("#pe-tool-search-results .pe-tool-add") + ".click()");
			await until("the grant", sel("#pe-tools .pe-tool-row .switch:not(:disabled)"), 30000);
		}
	}
	const grant = await run(sel("#pe-tools .pe-tool-row .switch:not(:disabled)") + "?.id ?? null");
	if (grant !== null) {
		await turned("renderToolGrantRow (app.js)", "에이전트 > 편집 > 도구 권한", "[id='" + grant + "']", "켜진 권한의 스위치를 눌러 회수함. 게이트웨이의 답이 온 뒤에 움직임", "go", false);
	} else data("place", { name: "renderToolGrantRow (app.js)", screen: "에이전트 > 편집 > 도구 권한", how: "권한 행을 만들 수 없었음", kind: "missing" });
` },
	{ name: "on-the-way", body: `${HELP}
	${settings("display")}
	// The mark: on its way to Dark it is stopped at half its time, and Light is pressed.
	const from = await run("qa.mark(" + sel("#theme-choice") + ")");
	await run("qa.press(" + sel("[data-theme-choice=dark]") + ")");
	await run("qa.at(${PACE_MS / 2})");
	const stood = await run("qa.mark(" + sel("#theme-choice") + ")");
	await run("qa.press(" + sel("[data-theme-choice=light]") + ")");
	const moves = await run("qa.moves()");
	const turnedAt = await markAt("#theme-choice");
	await settle();
	data("on the way: mark", { from, stood, moves, turned: turnedAt, rest: await run("qa.mark(" + sel("#theme-choice") + ")") });
	// The knob: the same with the goal switch of main, whose two presses both wait for the gateway.
	await pane("notify");
	const knob = await run("qa.knob(" + sel("#toggle-main-goal") + ")");
	await run("qa.go(" + sel("#toggle-main-goal") + ")");
	await run("qa.at(${PACE_MS / 2})");
	const half = await run("qa.knob(" + sel("#toggle-main-goal") + ")");
	await run("qa.go(" + sel("#toggle-main-goal") + ")");
	const back = await run("qa.moves()");
	const first = await run("qa.knob(" + sel("#toggle-main-goal") + ")");
	await settle();
	data("on the way: knob", { knob, half, back, first, rest: await run("qa.knob(" + sel("#toggle-main-goal") + ")") });
` },
	{ name: "open", body: `${HELP}
	// Nothing of a switch moves when the settings open, when a pane comes, or when a dialog opens.
	const seen = [];
	await run(sel("#toggle-settings") + ".click()");
	seen.push(["the settings open", await switchMoves(), await run("qa.mark(" + sel("#theme-choice") + ")")]);
	await pass(40);
	for (const name of ["voice", "notify", "security", "auto", "update", "display"]) { await run(sel("[data-show-pane=" + name + "]") + ".click()"); seen.push(["pane " + name, await switchMoves()]); await pass(4); }
	await run(sel("#toggle-status") + ".click()");
	seen.push(["the work screen", await switchMoves()]);
	await pass(30);
	await run(sel("#agent-manage") + ".click()");
	await until("the agents", sel("#pe-agent-list [data-act=edit]"));
	await run(sel("#pe-agent-list [data-act=edit]") + ".click()");
	await until("the editor", sel("#pe-form #pe-field-notify"));
	seen.push(["the editor of an agent", await switchMoves()]);
	data("open", seen);
` },
	{ name: "first", body: `${HELP}
	// The first value the gateway tells, with its pane on the screen. The cleanup switch is read when the settings open; this
	// part turns it on, loads the page anew with the cleanup pane chosen, opens the settings and takes the moment the answer lands.
	${settings("update")}
	await free("#toggle-gc-auto");
	if ((await run(sel("#toggle-gc-auto") + ".getAttribute('aria-checked')")) !== "true") { await run("qa.go(" + sel("#toggle-gc-auto") + ")"); await settle(); }
	const later = await run("(() => { const el = document.querySelector('#toggle-gc-auto'); return qa.go(el).then(() => ({ moves: qa.moves().filter((move) => move.of.startsWith('switch') || move.of.includes('toggle-gc-auto')), knob: qa.knob(el) })); })()");
	await settle();
	await free("#toggle-gc-auto");
	await run("qa.go(" + sel("#toggle-gc-auto") + ")");
	await settle();
	await page.goto(WEB + "/");
	await until("the connected page", 'document.readyState === "complete" && document.querySelector("#input") && document.querySelector("#conn")?.dataset.state === "connected"');
	await run(TOOLS);
	const placeholder = await run("qa.knob(" + sel("#toggle-gc-auto") + ")");
	const landed = await run("(() => { const el = document.querySelector('#toggle-gc-auto'), told = qa.changed(el); document.querySelector('[data-show-pane=update]').click(); document.querySelector('#toggle-settings').click(); return told.then(() => ({ moves: qa.moves().filter((move) => move.of.includes('toggle-gc-auto')), knob: qa.knob(el), pane: document.querySelector('#settings').dataset.pane, settingsShown: !document.querySelector('#settings').hidden })); })()");
	data("first value", { placeholder, landed, later });
	await pass(40);
	await free("#toggle-gc-auto");
	await run("qa.go(" + sel("#toggle-gc-auto") + ")");
	await settle();
` },
	{ name: "theme", body: `${HELP}
	// A new theme under a knob that is on its way: the page and the track are the new theme's at once, and the knob stays where it is.
	${settings("notify")}
	const light = await run("getComputedStyle(document.body).backgroundColor");
	await run("qa.go(" + sel("#toggle-main-goal") + ")");
	await run("qa.at(${PACE_MS / 2})");
	const before = { knob: await run("qa.knob(" + sel("#toggle-main-goal") + ")"), moves: (await switchMoves()).length };
	await run(sel("[data-theme-choice=dark]") + ".click()");
	const after = { knob: await run("qa.knob(" + sel("#toggle-main-goal") + ")"), moves: (await run("qa.moves()")).filter((move) => move.of.includes("toggle-main-goal")).length, page: await run("getComputedStyle(document.body).backgroundColor"), others: await run("[...document.querySelectorAll('#settings .switch')].filter((each) => each.id !== 'toggle-main-goal' && each.getClientRects().length).map((each) => each.id + ' ' + getComputedStyle(each).backgroundColor)"), tokens: await run("(() => { const probe = document.createElement('i'); document.body.append(probe); const read = (name) => { probe.style.color = 'var(' + name + ')'; return getComputedStyle(probe).color; }; const out = { accent: read('--accent'), off: read('--switch-off'), strong: read('--ink-strong'), ink: read('--ink') }; probe.remove(); return out; })()") };
	await settle();
	data("theme under a knob", { light, before, after });
	await run(sel("[data-theme-choice=light]") + ".click()");
	await settle();
	await free("#toggle-main-goal");
	await run("qa.go(" + sel("#toggle-main-goal") + ")");
	await settle();
` },
	{ name: "layout", body: `${HELP}
	// A new language, another font and another width put the mark in its place at once: nothing of the switch moves.
	${settings("display")}
	const seen = [["at rest", await run("qa.mark(" + sel("#theme-choice") + ")"), []]];
	await run("fetch('/api/settings/language', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: 'en' }) }).then((answer) => answer.status)");
	await until("the page in English", "document.documentElement.lang === 'en' && " + sel("[data-theme-choice=light] span") + ".textContent === 'Light'");
	seen.push(["English", await run("qa.mark(" + sel("#theme-choice") + ")"), await switchMoves()]);
	await run("(() => { document.body.style.fontFamily = 'Georgia, serif'; return true; })()");
	seen.push(["another font", await run("qa.mark(" + sel("#theme-choice") + ")"), await switchMoves()]);
	await run("(() => { document.body.style.fontFamily = ''; return true; })()");
	await page.setViewportSize({ width: 600, height: 900 });
	seen.push(["600 wide", await run("qa.mark(" + sel("#theme-choice") + ")"), await switchMoves()]);
	await page.setViewportSize({ width: W, height: H });
	await run("fetch('/api/settings/language', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language: 'ko' }) }).then((answer) => answer.status)");
	await until("the page in Korean", "document.documentElement.lang === 'ko'");
	seen.push(["Korean again", await run("qa.mark(" + sel("#theme-choice") + ")"), await switchMoves()]);
	data("layout", seen);
` },
	{ name: "elsewhere", body: `${HELP}
	// A change that another device made: the gateway tells every page, and the switch of this page slides as for a press of its own.
	// The other device here is a request of this page that goes past the switch.
	${settings("notify")}
	const seen = await run("(() => { const el = document.querySelector('#toggle-main-goal'), was = el.getAttribute('aria-checked') === 'true', told = qa.changed(el); fetch('/api/settings/main-goal', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: !was }) }); return told.then((after) => ({ was, after, moves: qa.moves().filter((move) => move.of.includes('toggle-main-goal')), knob: qa.knob(el) })); })()");
	await settle();
	data("from another device", seen);
	await free("#toggle-main-goal");
	await run("qa.go(" + sel("#toggle-main-goal") + ")");
	await settle();
` },
	{ name: "reduced", body: `${HELP}
	// A device that asks for less motion: the page's pace is 0, and a switch changes at once. The tab gets its own setting back.
	data("emulated", await page.emulateMedia({ reducedMotion: "reduce" }).then(() => "reduce", (error) => String(error)));
	${settings("display")}
	const asked = await run("({ reduced: matchMedia('(prefers-reduced-motion: reduce)').matches, pace: getComputedStyle(document.documentElement).getPropertyValue('--move-open') })");
	const fresh = await run("qa.press(" + sel("[data-theme-choice=dark]") + ")");
	const choice = { fresh, moves: await switchMoves(), mark: await run("qa.mark(" + sel("#theme-choice") + ")") };
	await run("qa.press(" + sel("[data-theme-choice=light]") + ")");
	await pane("notify");
	const knob = await run("(() => { const el = document.querySelector('#toggle-main-goal'); return qa.go(el).then((told) => ({ told, moves: qa.moves().filter((move) => move.of.includes('toggle-main-goal')), knob: qa.knob(el) })); })()");
	await free("#toggle-main-goal");
	await run("qa.go(" + sel("#toggle-main-goal") + ")");
	await page.emulateMedia({ reducedMotion: null });
	data("reduced motion", { asked, choice, knob, after: await run("matchMedia('(prefers-reduced-motion: reduce)').matches") });
` },
	{ name: "rest", body: `${HELP}
	// After a move nothing of a switch is left: no move that runs, no layer that is kept, no style on the element.
	${settings("display")}
	await run("qa.press(" + sel("[data-theme-choice=dark]") + ")");
	await pass(20);
	await run("qa.press(" + sel("#toggle-lite") + ")");
	await pass(20);
	await run("qa.press(" + sel("#toggle-lite") + ")");
	await pass(20);
	await run("qa.press(" + sel("[data-theme-choice=light]") + ")");
	await pass(20);
	data("rest", await run("({ moves: document.getAnimations().filter((move) => move.effect?.target?.closest?.('.switch, .segments')).length, all: document.getAnimations().map((move) => (move.animationName ?? move.transitionProperty ?? 'animation') + ' of ' + (move.effect.target.id || move.effect.target.className)), kept: [...document.querySelectorAll('.switch, .segments, .segment')].filter((each) => getComputedStyle(each).willChange !== 'auto' || getComputedStyle(each, '::before').willChange !== 'auto').length, styled: [...document.querySelectorAll('.switch, .segments, .segment')].filter((each) => each.getAttribute('style')).map((each) => each.className + ': ' + each.getAttribute('style')), reduced: matchMedia('(prefers-reduced-motion: reduce)').matches })"));
	data("api", { emulateMedia: typeof page.emulateMedia, route: typeof page.route, init: typeof page.addInitScript });
` },
];

if (import.meta.main) {
	const pattern = process.argv[2];
	const results: Record<string, unknown> = {};
	let failed = 0;
	for (const part of PARTS) {
		if (pattern && !new RegExp(pattern).test(part.name)) continue;
		const ran = await repl(step(part.look ?? WIDE, part.body));
		results[part.name] = { ok: ran.ok, error: ran.error, ms: ran.ms, data: ran.data, lines: ran.lines.slice(0, 12) };
		if (!ran.ok) failed++;
		console.log(`MEASURE ${part.name} ok=${ran.ok} ms=${ran.ms} data=${ran.data.length}${ran.error ? ` error=${ran.error}` : ""}`);
	}
	const file = join(import.meta.dir, pattern ? "measure-part.json" : "measure.json");
	writeFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), pace: { ms: PACE_MS, ease: EASE, half: Math.round(HALF * 10000) / 10000 }, results }, null, "\t")}\n`);
	console.log(`MEASURE_DONE failed=${failed} file=${file.replace(import.meta.dir, ".")}`);
	process.exit(failed === 0 ? 0 : 1);
}
