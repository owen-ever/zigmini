// What the gateway is working on (state.snapshot `workStatus` + `work.status` frames): DTO validation, socket generation
// and revision gating, the view and the hub diagram drawn inside the sidebar region above the profile block.
import strings from "./i18n/workstatus.js";
import { getLanguage, onLanguageChange, registerStrings, t } from "./i18n.js";

registerStrings(strings);

/** Work cards beside the fixed main card (gateway WORK_SLOTS). */
export const SLOT_COUNT = 6;

/** The browser's remembered hide/show choice for the region ("1" = folded to its head); anything else is shown. */
export const FOLD_KEY = "zgw.workStatus.folded";

export function readFolded(storage) {
	return storage.getItem(FOLD_KEY) === "1";
}

export function writeFolded(storage, folded) {
	storage.setItem(FOLD_KEY, folded ? "1" : "0");
}

/** The fold button's accessible name: what activating it does. */
export function foldLabel(folded) {
	return t(folded ? "workstatus.fold.expand" : "workstatus.fold.hide");
}

const STATES = ["running", "waiting_input", "waiting", "unresponsive", "broken", "unknown", "idle", "completed", "failed", "cancelled"];
export let STATE_LABELS = stateLabels();
/** A work waiting between turns on its sub-tasks (gateway `waitingFor: "children"`). */
export let CHILD_WAIT_LABEL = t("workstatus.state.children");

function stateLabels() {
	return Object.fromEntries(STATES.map((state) => [state, t(`workstatus.state.${state}`)]));
}

// The exported labels follow the UI language.
onLanguageChange(() => {
	STATE_LABELS = stateLabels();
	CHILD_WAIT_LABEL = t("workstatus.state.children");
});
const SESSION_STATES = new Set(["running", "idle", "unknown"]);
const WORK_STATES = new Set(["running", "waiting", "waiting_input", "unresponsive", "broken", "completed", "failed", "cancelled", "unknown"]);
/** Finished works and works the gateway's watcher judged broken are the only ones the user can clear from their slot. */
const FINISHED = new Set(["completed", "failed", "cancelled", "broken"]);
/** The watcher's reason line is short by contract; anything longer is cut here. */
const NOTE_MAX = 160;
const KIND_LABELS = { session: "workstatus.kind.session", work: "workstatus.kind.work" };

function record(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

const MODEL_REASONS = new Set(["start", "fallback", "fallback_revert", "changed"]);

/** Improvement 349: a work's model as the gateway recorded it from the engine; null when malformed. */
function parseModel(value) {
	if (!record(value)) return null;
	const { provider, id, thinkingLevel, at } = value;
	if (typeof provider !== "string" || !provider || typeof id !== "string" || !id || typeof at !== "string") return null;
	return { provider, id, thinkingLevel: typeof thinkingLevel === "string" && thinkingLevel ? thinkingLevel : null, at };
}

/** `GET /api/work-status/models` at the protocol boundary: malformed rows are dropped, an unknown reason is none. */
export function parseModelHistory(value) {
	if (!record(value) || !Array.isArray(value.models)) return null;
	return value.models.flatMap((entry) => {
		const model = parseModel(entry);
		return model ? [{ ...model, reason: MODEL_REASONS.has(entry.reason) ? entry.reason : null }] : [];
	});
}

/** The model a card shows: its id and thinking level, or "no record" for a work the gateway has no model for. */
export function modelLabel(model) {
	if (!model) return t("workstatus.model.none");
	return model.thinkingLevel ? `${model.id} · ${model.thinkingLevel}` : model.id;
}

/** One history row: local time, model, and the reason the engine gave for the change. */
export function modelHistoryLine(entry) {
	const when = new Date(entry.at).toLocaleString(getLanguage() === "ko" ? "ko-KR" : "en-US",
		{ month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
	return `${when} ${modelLabel(entry)}${entry.reason ? ` (${t(`workstatus.model.reason.${entry.reason}`)})` : ""}`;
}

function parseItem(value) {
	if (!record(value)) return null;
	const { kind, id, conv, title, state, updatedAt } = value;
	if (kind !== "session" && kind !== "work") return null;
	if (!(kind === "session" ? SESSION_STATES : WORK_STATES).has(state)) return null;
	if ([id, conv, title, updatedAt].some((field) => typeof field !== "string")) return null;
	if (kind === "session") return { kind, id, conv, title, state, updatedAt };
	const reported = Number.isInteger(value.reported) && value.reported > 0 ? value.reported : 0;
	const item = { kind, id, conv, title, state, updatedAt, reported };
	if (typeof value.note === "string" && value.note.trim()) item.note = value.note.trim().slice(0, NOTE_MAX);
	const model = parseModel(value.model);
	if (model) item.model = model;
	return state === "waiting" && value.waitingFor === "children" ? { ...item, waitingFor: "children" } : item;
}

/**
 * Protocol boundary: a malformed list is rejected, a malformed entry is dropped (a malformed slot is empty), unknown
 * keys stay compatible. A gateway without slots gets its first works in list order.
 */
export function parseWorkStatus(value) {
	if (!record(value) || !Number.isInteger(value.rev) || value.rev < 0 || !Array.isArray(value.items)) return null;
	const items = value.items.map(parseItem).filter((item) => item !== null);
	const source = Array.isArray(value.slots) ? value.slots.map(parseItem) : items;
	const works = Array.isArray(value.slots) ? source : source.filter((item) => item.kind === "work");
	const slots = Array.from({ length: SLOT_COUNT }, (_, i) => (works[i]?.kind === "work" ? works[i] : null));
	const queued = Number.isInteger(value.queued) && value.queued > 0 ? value.queued : 0;
	return { rev: value.rev, items, slots, queued };
}

export function createWorkStatus() {
	return { generation: 0, snapshotSeen: false, current: null };
}

function reset(status) {
	status.generation += 1;
	status.snapshotSeen = false;
	status.current = null;
	return status.generation;
}

/** A new socket connection; its callbacks carry the returned generation. */
export function beginGeneration(status) {
	return reset(status);
}

/** Loss of the current connection hides the list until the next snapshot; a replaced socket's close changes nothing. */
export function endGeneration(status, generation) {
	if (generation !== status.generation) return false;
	reset(status);
	return true;
}

/** The first snapshot of a generation is the baseline (a restarted gateway may restart rev); an older gateway has none. */
export function applyWorkStatusSnapshot(status, generation, data) {
	if (generation !== status.generation || status.snapshotSeen || !record(data)) return false;
	const parsed = parseWorkStatus(data.workStatus);
	if (!parsed) return false;
	status.current = parsed;
	status.snapshotSeen = true;
	return true;
}

/** After the baseline only a strictly newer list replaces it (a frame, or the reply to clearing a slot). */
export function applyWorkStatusEvent(status, generation, data) {
	if (generation !== status.generation || !status.snapshotSeen) return false;
	const next = parseWorkStatus(data);
	if (!next || next.rev <= status.current.rev) return false;
	status.current = next;
	return true;
}

export function relativeTime(iso, now) {
	const at = Date.parse(iso);
	if (Number.isNaN(at)) return "";
	const seconds = Math.max(0, Math.floor((now - at) / 1000));
	if (seconds < 60) return t("workstatus.time.now");
	if (seconds < 3600) return t("workstatus.time.minutes", { count: Math.floor(seconds / 60) });
	if (seconds < 86400) return t("workstatus.time.hours", { count: Math.floor(seconds / 3600) });
	return t("workstatus.time.days", { count: Math.floor(seconds / 86400) });
}

/**
 * What to show: "unavailable" before this connection's baseline (or from an older gateway), "empty" when the gateway
 * knows nothing. The main session is the fixed publisher; the [SLOT_COUNT] work slots are the gateway's, by position
 * (null is an empty slot), and `queued` counts started works waiting for one. `caption` is the most recently changed
 * item other than the publisher (the publisher when there is none).
 */
export function workStatusView(status, conversationTitles, now) {
	const base = { publisher: null, slots: Array(SLOT_COUNT).fill(null), queued: 0, running: 0, caption: null };
	if (!status.current) return { ...base, mode: "unavailable" };
	const { items, slots, queued } = status.current;
	if (items.length === 0 && slots.every((slot) => slot === null)) return { ...base, mode: "empty" };
	const row = (item) => ({
		key: `${item.kind}:${item.id}`,
		id: item.id,
		kind: item.kind,
		kindLabel: t(KIND_LABELS[item.kind]),
		title: item.title,
		state: item.state,
		stateLabel: item.waitingFor === "children" ? CHILD_WAIT_LABEL : STATE_LABELS[item.state],
		owner: item.kind === "work" ? conversationTitles.get(item.conv) ?? item.conv : null,
		updatedAt: item.updatedAt,
		when: relativeTime(item.updatedAt, now),
		finished: FINISHED.has(item.state),
		reported: item.reported ?? 0,
		note: item.note ?? null,
		model: item.model ?? null,
		modelText: item.kind === "work" ? modelLabel(item.model ?? null) : null,
	});
	const reports = new Map();
	slots.forEach((slot, index) => { if (slot) reports.set(`work:${slot.id}`, { key: `work:${slot.id}`, reported: slot.reported, slot: index }); });
	for (const item of items) {
		const key = `work:${item.id}`;
		if (item.kind === "work" && !reports.has(key)) reports.set(key, { key, reported: item.reported, slot: null });
	}
	const publisher = items.find((item) => item.kind === "session" && item.id === "main") ?? items.find((item) => item.kind === "session") ?? null;
	const others = [...items.filter((item) => item !== publisher), ...slots.filter((slot) => slot !== null)];
	const all = publisher ? [publisher, ...others] : others;
	const latest = (others.length > 0 ? others : all).reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a));
	return {
		mode: "list",
		publisher: publisher ? row(publisher) : null,
		slots: slots.map((slot) => (slot ? row(slot) : null)),
		queued,
		running: items.filter((item) => item.state === "running").length,
		caption: row(latest),
		reports: [...reports.values()],
	};
}

/**
 * Works whose message Zig has just passed on to the user: `reported` rose since [previous] (a render's signatures), so
 * nothing fires for a first render or a work seen for the first time. A work on the board is its slot index; a work
 * waiting for a slot counts in `offBoard`.
 */
export function incomingReports(previous, view) {
	const slots = [];
	let offBoard = 0;
	for (const report of view.reports ?? []) {
		const before = previous.get(`report:${report.key}`);
		if (before === undefined || report.reported <= Number(before)) continue;
		if (report.slot === null) offBoard += 1;
		else slots.push(report.slot);
	}
	return { slots: slots.sort((a, b) => a - b), offBoard };
}

/** The text under the diagram: the state of the region, or the latest change. */
export function captionText(view) {
	if (view.mode === "unavailable") return t("workstatus.caption.unavailable");
	if (view.mode === "empty" || (view.slots.every((slot) => slot === null) && view.running === 0)) return t("workstatus.caption.empty");
	return `${view.caption.title} · ${view.caption.stateLabel} · ${view.caption.when}`;
}

// ---- The hub diagram: one fixed drawing as wide as the sidebar region, so nothing is ever placed outside it. ----

/** SVG units; 1 unit = 1px at the 512px sidebar. Six slots sit in three fixed rows, left and right of the Zig hub. */
export const GRAPH = { width: 488, height: 412, chipW: 148, chipH: 104, rowGap: 120, top: 60, hubR: 62 };
/** One shot every SHOT_PERIOD_S per running card; several running cards take turns inside one period. */
export const SHOT_PERIOD_S = 2.4;
/** The fraction of a period a shot spends travelling; the rest is the hit ripple and a pause. */
export const SHOT_TRAVEL = 0.55;
/** A report's trip from a card (or from below, for a waiting work) into the hub. */
export const REPORT_S = 1;
/** A message from the user travelling into Zig. */
export const USER_MSG_S = 0.8;
const HUES = ["#a3acff", "#f0b232", "#4fd18b", "#00a8fc", "#dbdee1"];

function hueOf(id) {
	let h = 0;
	for (const ch of id) h = (h * 31 + ch.codePointAt(0)) >>> 0;
	return HUES[h % HUES.length];
}

function glyphWidth(ch) {
	return /[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch) ? 1 : 0.58;
}

/** Shortens [text] to about [units] wide: a Hangul/CJK glyph counts 1, anything else ~0.58. */
export function fitLabel(text, units) {
	let used = 0;
	let out = "";
	for (const ch of text) {
		const w = glyphWidth(ch);
		if (used + w > units) return `${out.trimEnd()}…`;
		used += w;
		out += ch;
	}
	return out;
}

/**
 * Bug 465: a card's state line (600 10px monospace, 0.04em spacing: 6.4px a Latin glyph, about 9px a Hangul one) starts 20px
 * into the 148px card and has 120px before its right bracket, 10.8 units at 10px. A longer state is drawn smaller, down to
 * 8px, so its whole wording stays on the card; only beyond that is it shortened, and the card's detail then shows it in full.
 */
export const STATE_LINE = Object.freeze({ units: 10.8, size: 10, minSize: 8 });
export function fitStateLine(text) {
	const units = [...text].reduce((sum, ch) => sum + glyphWidth(ch), 0);
	if (units <= STATE_LINE.units) return { text, size: STATE_LINE.size, full: true };
	const size = Math.floor((STATE_LINE.size * STATE_LINE.units * 10) / units) / 10;
	if (size >= STATE_LINE.minSize) return { text, size, full: true };
	return { text: fitLabel(text, (STATE_LINE.units * STATE_LINE.size) / STATE_LINE.minSize - glyphWidth("…")), size: STATE_LINE.minSize, full: false };
}

/** Breaks [text] into at most [maxLines] lines about [units] wide; the last line is shortened with an ellipsis. */
export function fitLines(text, units, maxLines) {
	const lines = [];
	let rest = text.trim();
	while (rest && lines.length < maxLines - 1) {
		let used = 0;
		let cut = 0;
		for (const ch of rest) {
			if (used + glyphWidth(ch) > units) break;
			used += glyphWidth(ch);
			cut += ch.length;
		}
		if (cut >= rest.length) break;
		const space = rest.lastIndexOf(" ", cut);
		const at = space > 0 ? space : cut;
		lines.push(rest.slice(0, at).trimEnd());
		rest = rest.slice(at).trimStart();
	}
	if (rest) lines.push(fitLabel(rest, units));
	return lines;
}

/**
 * The publisher on top feeds the Zig hub at the centre; slot i is in row floor(i/2), on the left when i is even. Each
 * filled slot has a link from its hub port to the card's inner edge; the shot to a running card follows that link.
 */
export function graphLayout(view) {
	const { width, chipW, chipH, rowGap, top, hubR } = GRAPH;
	const hub = { x: width / 2, y: top + rowGap + chipH / 2, r: hubR };
	const publisher = { x: width / 2 - 70, y: 2, w: 140, h: 34 };
	const slots = view.slots.map((row, i) => {
		const left = i % 2 === 0;
		const x = left ? 0 : width - chipW;
		const y = top + Math.floor(i / 2) * rowGap;
		const ex = left ? x + chipW : x;
		const ey = y + chipH / 2;
		const angle = Math.atan2(ey - hub.y, ex - hub.x);
		const sx = hub.x + hub.r * Math.cos(angle);
		const sy = hub.y + hub.r * Math.sin(angle);
		const mx = (sx + ex) / 2;
		const box = { index: i, x, y, w: chipW, h: chipH };
		if (!row) return { ...box, empty: true };
		return {
			...row,
			...box,
			empty: false,
			lines: fitLines(row.title, 10.4, 2),
			stateLine: fitStateLine(row.stateLabel),
			hue: hueOf(row.id),
			anchor: { x: sx, y: sy },
			target: { x: ex, y: ey },
			link: `M${sx.toFixed(1)} ${sy.toFixed(1)} C${mx.toFixed(1)} ${sy.toFixed(1)} ${mx.toFixed(1)} ${ey.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
		};
	});
	const nodes = slots.filter((slot) => !slot.empty);
	const running = nodes.filter((node) => node.state === "running");
	const shots = running.map((node, k) => ({ key: node.key, path: node.link, target: node.target, hue: node.hue, delay: (k * SHOT_PERIOD_S) / running.length }));
	const feed = `M${hub.x} ${publisher.y + publisher.h} L${hub.x} ${(hub.y - hub.r - 5).toFixed(1)}`;
	// Reports of works waiting for a slot rise from below the drawing, where the "+N 대기" tag is.
	const intake = `M${hub.x} ${GRAPH.height} L${hub.x} ${(hub.y + hub.r + 5).toFixed(1)}`;
	return { ...GRAPH, hub, publisher, slots, nodes, shots, feed, intake };
}

const SVG = "http://www.w3.org/2000/svg";

/** The particle hub (workstatus-gl.js) once it runs; without it the SVG hub is shown. */
let hubEffects = null;

export function setHubEffects(effects) {
	hubEffects = effects;
}

/** A signal reached Zig: the SVG hub flashes and the particle hub, when present, flares in the same tint. */
function hubSignal(root, kind) {
	flash(root.querySelector(".ws-hub"), kind);
	hubEffects?.pulse(kind);
}

function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

function svg(tag, attrs, text) {
	const node = document.createElementNS(SVG, tag);
	for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
	if (text !== undefined) node.textContent = text;
	return node;
}

/** Corner brackets around a box, the reel's HUD frame, as one path. */
function brackets(x, y, w, h, c = 6) {
	return `M${x} ${y + c}V${y}H${x + c} M${x + w - c} ${y}H${x + w}V${y + c} M${x + w} ${y + h - c}V${y + h}H${x + w - c} M${x + c} ${y + h}H${x}V${y + h - c}`;
}

/** A dot that leaves the hub along [shot]'s link, reaches the card and ripples there, once per period (SMIL, GPU-cheap). */
function shotNodes(shot) {
	const begin = `${(-shot.delay).toFixed(2)}s`;
	const dur = `${SHOT_PERIOD_S}s`;
	const t = SHOT_TRAVEL;
	// A comet: the head and a tail of smaller, fainter particles a few hundredths of a second behind it.
	const comet = Array.from({ length: TAIL + 1 }, (_, k) => {
		const lag = `${(-shot.delay + k * TAIL_LAG_S).toFixed(3)}s`;
		const dot = svg("circle", { r: tailRadius(3.1, k), class: `ws-shot${k > 0 ? " ws-shot-tail" : ""}`, style: `--hue:${shot.hue}`, ...(k === 0 ? { "data-key": shot.key } : {}) });
		const peak = tailOpacity(k).toFixed(2);
		dot.append(
			svg("animateMotion", { path: shot.path, dur, begin: lag, repeatCount: "indefinite", calcMode: "linear", keyPoints: "0;1;1", keyTimes: `0;${t};1` }),
			svg("animate", { attributeName: "opacity", dur, begin: lag, repeatCount: "indefinite", values: `0;${peak};${peak};0;0`, keyTimes: `0;0.06;${t - 0.02};${t};1` }),
		);
		return dot;
	});
	const hit = svg("circle", { cx: shot.target.x.toFixed(1), cy: shot.target.y.toFixed(1), r: 0, class: "ws-hit", style: `--hue:${shot.hue}` });
	hit.append(
		svg("animate", { attributeName: "r", dur, begin, repeatCount: "indefinite", values: "0;0;11;11", keyTimes: `0;${t};${t + 0.2};1` }),
		svg("animate", { attributeName: "opacity", dur, begin, repeatCount: "indefinite", values: "0;0.9;0;0", keyTimes: `0;${t};${t + 0.2};1` }),
	);
	return [...comet, hit];
}

/**
 * Shows the full name of the card under the pointer (or keyboard focus) above it, kept inside the region, with the
 * watcher's reason line and, for a work, its current model under it. The work's model history follows once loaded.
 */
function showTip(tip, region, g, node, loadModels) {
	if (!tip || !region) return;
	tip.replaceChildren(document.createTextNode(node.title));
	if (node.stateLine && !node.stateLine.full) tip.append(el("span", "ws-tip-note", node.stateLabel));
	if (node.note) tip.append(el("span", "ws-tip-note", node.note));
	if (node.modelText) tip.append(el("span", "ws-tip-note", t("workstatus.model.current", { model: node.modelText })));
	tip.dataset.key = node.key;
	placeTip(tip, region, g);
	if (node.kind !== "work" || !loadModels) return;
	void modelHistory(node, loadModels).then((history) => {
		if (tip.hidden || tip.dataset.key !== node.key) return;
		const section = el("span", "ws-tip-history");
		if (history === null) section.append(el("span", "ws-tip-note", t("workstatus.model.history.failed")));
		else if (history.length === 0) section.append(el("span", "ws-tip-note", t("workstatus.model.history.none")));
		else {
			section.append(el("span", "ws-tip-note", t("workstatus.model.history")));
			for (const entry of history.slice(-HISTORY_ROWS)) section.append(el("span", "ws-tip-model", modelHistoryLine(entry)));
		}
		tip.append(section);
		placeTip(tip, region, g);
	});
}

/** The card's model line is monospace at 9px (measured about 5.4px a glyph): 24 glyphs fit its 130px, 0.58 units each. */
const MODEL_LINE_UNITS = 13.92;
/** The newest model rows a card's detail lists. */
const HISTORY_ROWS = 8;
const historyCache = new Map();

/** One history read per work and current model: a new model on the card reads the history again, a failed read too. */
function modelHistory(node, loadModels) {
	const key = `${node.id}|${node.model?.at ?? ""}`;
	if (!historyCache.has(key)) {
		if (historyCache.size >= 64) historyCache.clear();
		historyCache.set(key, loadModels(node.id).catch(() => null).then((history) => {
			if (history === null) historyCache.delete(key);
			return history;
		}));
	}
	return historyCache.get(key);
}

/** Improvement 349: the default history read through the gateway API. */
export async function fetchModelHistory(id) {
	const res = await fetch(`/api/work-status/models?id=${encodeURIComponent(id)}`);
	return res.ok ? parseModelHistory(await res.json()) : null;
}

function placeTip(tip, region, g) {
	tip.hidden = false;
	const box = g.getBoundingClientRect();
	const area = region.getBoundingClientRect();
	const width = tip.offsetWidth;
	const height = tip.offsetHeight;
	const left = Math.min(Math.max(box.left - area.left + box.width / 2 - width / 2, 4), area.width - width - 4);
	const above = box.top - area.top - height - 6;
	tip.style.left = `${left}px`;
	tip.style.top = `${above >= 0 ? above : box.bottom - area.top + 6}px`;
}

/** Comet tails: TAIL particles, each TAIL_LAG_S behind the one before, shrinking and fading. */
const TAIL = 7;
const TAIL_LAG_S = 0.028;

function tailRadius(head, k) {
	return (head * (1 - k / (TAIL + 2))).toFixed(2);
}

function tailOpacity(k) {
	return (1 - k / (TAIL + 1)) ** 1.5;
}

/**
 * A one-shot signal: [head] and a comet tail of [tailClass] particles carried along [path] (traversed from its end when
 * [reverse]) in [seconds]. Every particle starts together; a tail particle waits at the start for its lag, so it trails the
 * head by the same distance all the way. Returns the group and its start function; arrival removes it and calls [onArrive].
 */
function cometSignal(head, tailClass, path, reverse, seconds, onArrive) {
	const group = svg("g", { class: "ws-comet" });
	const moves = [];
	for (let k = TAIL; k >= 0; k--) {
		const lag = Math.min(0.5, (k * TAIL_LAG_S) / seconds);
		const node = k === 0 ? head : svg("circle", { r: tailRadius(3.4, k), class: tailClass, opacity: tailOpacity(k).toFixed(2) });
		const [from, to] = reverse ? [1, lag] : [0, 1 - lag];
		const move = svg("animateMotion", {
			path, dur: `${seconds}s`, begin: "indefinite", fill: "freeze", calcMode: "linear", keyPoints: `${from};${from};${to}`, keyTimes: `0;${lag.toFixed(3)};1`,
		});
		node.append(move);
		group.append(node);
		moves.push(move);
	}
	const headMove = moves[moves.length - 1];
	headMove.setAttribute("keyPoints", reverse ? "1;0" : "0;1");
	headMove.setAttribute("keyTimes", "0;1");
	headMove.addEventListener("endEvent", () => { group.remove(); onArrive(); }, { once: true });
	return { group, start: () => { for (const move of moves) move.beginElement(); } };
}

/** A one-shot warm comet with a diamond head that carries a work's report into Zig. */
function reportNode(path, reverse, seconds, onArrive) {
	return cometSignal(svg("path", { d: "M0 -5.5L5.5 0L0 5.5L-5.5 0Z", class: "ws-report" }), "ws-report-tail", path, reverse, seconds, onArrive);
}

function hideTip(tip) {
	if (tip) tip.hidden = true;
}

/** The persistent drawing: one <svg> per region whose timeline keeps running, so a signal in flight survives a re-render. */
function drawing(graph, view, layout) {
	let root = graph.querySelector(":scope > svg.ws-svg");
	if (!root) {
		root = svg("svg", { viewBox: `0 0 ${layout.width} ${layout.height}`, focusable: "false" });
		root.append(svg("g", { class: "ws-transients", "aria-hidden": "true" }));
		graph.append(root);
	}
	root.setAttribute("class", `ws-svg ws-mode-${view.mode}`);
	for (const layer of root.querySelectorAll(":scope > .ws-layer")) layer.remove();
	return { root, transients: root.querySelector(":scope > .ws-transients") };
}

function flash(g, kind) {
	if (!g) return;
	g.classList.remove(kind);
	void g.getBBox();
	g.classList.add(kind);
}

/**
 * The user sent main a message: a light chevron travels down the feed line from the user card into Zig. [parts] is the
 * rendered region; nothing happens before the first render or when [motion] is off.
 */
export function signalUserMessage(parts, motion) {
	const root = parts.graph.querySelector(":scope > svg.ws-svg");
	const feed = root?.querySelector(".ws-feed")?.getAttribute("d");
	if (!motion || !root || !feed) return false;
	const chevron = svg("path", { d: "M-5.5 -3.6L0 3L5.5 -3.6", class: "ws-user-msg" });
	const { group, start } = cometSignal(chevron, "ws-user-msg-tail", feed, false, USER_MSG_S, () => hubSignal(root, "ws-hear"));
	root.querySelector(":scope > .ws-transients").append(group);
	start();
	return true;
}

/**
 * Draws [view] into the region's parts and returns this render's node signatures (state + time per key, and each work's
 * `reported`). Zig (the hub) is the main session: its ring turns while main is working and stands still otherwise. While
 * [motion] is on, Zig keeps shooting dots at running cards, a card whose signature changed gets a packet and a pulse, and a
 * work whose report Zig has just passed on sends a diamond from its card (or from below, waiting for a slot) into Zig. A
 * finished card is a button: activating it calls `parts.onDismiss(id)`.
 */
export function renderWorkStatus(parts, view, previous, motion) {
	const { graph, caption, more, list, tip, region, onDismiss } = parts;
	const layout = graphLayout(view);
	hideTip(tip);
	const { root, transients } = drawing(graph, view, layout);
	const links = svg("g", { class: "ws-layer ws-links" });
	const nodes = svg("g", { class: "ws-layer ws-nodes" });
	const shots = svg("g", { class: "ws-layer ws-shots", "aria-hidden": "true" });
	root.insertBefore(links, transients);
	root.insertBefore(nodes, transients);
	root.insertBefore(shots, transients);

	const pub = layout.publisher;
	links.append(svg("path", { d: layout.feed, class: "ws-link ws-feed" }));
	const pubG = svg("g", { class: "ws-pub ws-user", "aria-hidden": "true" });
	pubG.append(svg("rect", { x: pub.x, y: pub.y, width: pub.w, height: pub.h, rx: 5, class: "ws-pub-box" }));
	for (let i = 0; i < 9; i++) {
		pubG.append(svg("circle", { cx: pub.x + 9 + (i % 3) * 5, cy: pub.y + 11 + Math.floor(i / 3) * 6, r: 1.3, class: i % 4 === 0 ? "ws-grid-on" : "ws-grid" }));
	}
	pubG.append(svg("text", { x: pub.x + 30, y: pub.y + 16, class: "ws-pub-name" }, fitLabel(parts.userName ?? t("workstatus.user.me"), 7.6)));
	pubG.append(svg("text", { x: pub.x + 30, y: pub.y + 28, class: "ws-pub-state" }, t("workstatus.user")));
	nodes.append(pubG);

	const { hub } = layout;
	const mainWorking = view.publisher?.state === "running";
	const hubG = svg("g", { class: `ws-hub${mainWorking ? " ws-live" : ""}`, "aria-hidden": "true" });
	hubG.append(svg("circle", { cx: hub.x, cy: hub.y, r: hub.r + 5, class: "ws-hub-ring" }));
	hubG.append(svg("circle", { cx: hub.x, cy: hub.y, r: hub.r, class: "ws-hub-core" }));
	hubG.append(svg("text", { x: hub.x, y: hub.y + 1, class: "ws-hub-name" }, fitLabel(parts.agentName ?? "ZIG", 8)));
	hubG.append(svg("text", { x: hub.x, y: hub.y + 10, class: "ws-hub-sub" }, "gateway"));
	nodes.append(hubG);
	hubEffects?.update({ width: layout.width, height: layout.height, hub, live: mainWorking });

	const signatures = new Map();
	const changed = [];
	for (const slot of layout.slots) {
		if (slot.empty) {
			const g = svg("g", { class: "ws-slot-empty", "data-slot": slot.index, "aria-hidden": "true" });
			g.append(svg("rect", { x: slot.x + 0.5, y: slot.y + 0.5, width: slot.w - 1, height: slot.h - 1, rx: 4, class: "ws-empty-box" }));
			g.append(svg("text", { x: slot.x + slot.w / 2, y: slot.y + slot.h / 2 + 4, class: "ws-empty-label" }, t("workstatus.slot.empty")));
			nodes.append(g);
			continue;
		}
		const node = slot;
		links.append(svg("path", { d: node.link, class: `ws-link ws-${node.state}`, style: `--hue:${node.hue}` }));
		hubG.append(svg("circle", { cx: node.anchor.x.toFixed(1), cy: node.anchor.y.toFixed(1), r: 2.4, class: "ws-port", style: `--hue:${node.hue}` }));
		const described = `${node.title}, ${node.stateLabel}${node.note ? ` (${node.note})` : ""}, ${node.when}, ${t("workstatus.model.current", { model: node.modelText })}`;
		const label = node.finished ? `${described}. ${t("workstatus.slot.clear")}` : described;
		const g = svg("g", {
			class: `ws-node ws-${node.state}${node.finished ? " ws-dismissable" : ""}`, style: `--hue:${node.hue}`, "data-key": node.key, "data-slot": node.index,
			tabindex: "0", role: node.finished ? "button" : "img", "aria-label": label,
		});
		g.append(svg("rect", { x: node.x + 0.5, y: node.y + 0.5, width: node.w - 1, height: node.h - 1, rx: 4, class: "ws-node-box" }));
		g.append(svg("path", { d: brackets(node.x + 0.5, node.y + 0.5, node.w - 1, node.h - 1), class: "ws-node-frame" }));
		node.lines.forEach((line, i) => g.append(svg("text", { x: node.x + 9, y: node.y + 21 + i * 16, class: "ws-node-label" }, line)));
		g.append(svg("circle", { cx: node.x + 12, cy: node.y + 57, r: 3, class: "ws-node-dot" }));
		const stateSize = node.stateLine.size === STATE_LINE.size ? {} : { style: `font-size:${node.stateLine.size}px` };
		g.append(svg("text", { x: node.x + 20, y: node.y + 61, class: "ws-node-state", ...stateSize }, node.stateLine.text));
		// Improvement 349: the model the work runs on now, so works started on different models read apart at a glance.
		g.append(svg("text", { x: node.x + 9, y: node.y + 79, class: `ws-node-model${node.model ? "" : " ws-node-model-none"}` }, fitLabel(node.modelText, MODEL_LINE_UNITS)));
		g.append(svg("text", { x: node.x + 9, y: node.y + 95, class: "ws-node-when" }, node.finished ? `${node.when} · ${t("workstatus.slot.clear.short")}` : node.when));
		const loadModels = parts.loadModels ?? fetchModelHistory;
		g.addEventListener("pointerenter", () => showTip(tip, region, g, node, loadModels));
		g.addEventListener("pointerleave", () => hideTip(tip));
		g.addEventListener("focus", () => showTip(tip, region, g, node, loadModels));
		g.addEventListener("blur", () => hideTip(tip));
		if (node.finished && onDismiss) {
			g.addEventListener("click", () => onDismiss(node.id));
			g.addEventListener("keydown", (event) => {
				if (event.key !== "Enter" && event.key !== " ") return;
				event.preventDefault();
				onDismiss(node.id);
			});
		}
		nodes.append(g);
		const signature = `${node.state}|${node.updatedAt}`;
		signatures.set(node.key, signature);
		if (previous.has(node.key) && previous.get(node.key) !== signature) changed.push({ path: node.link, hue: node.hue, g });
	}
	if (view.publisher) {
		const signature = `${view.publisher.state}|${view.publisher.updatedAt}`;
		signatures.set(view.publisher.key, signature);
		if (previous.has(view.publisher.key) && previous.get(view.publisher.key) !== signature) changed.push({ path: null, hue: null, g: hubG });
	}
	for (const report of view.reports ?? []) signatures.set(`report:${report.key}`, String(report.reported));
	const incoming = incomingReports(previous, view);
	if (motion) {
		for (const shot of layout.shots) shots.append(...shotNodes(shot));
		const trips = [
			...incoming.slots.map((index) => ({ path: layout.slots[index].link, reverse: true })),
			...(incoming.offBoard > 0 ? [{ path: layout.intake, reverse: false }] : []),
		];
		for (const trip of trips) {
			if (!trip.path) continue;
			const { group, start } = reportNode(trip.path, trip.reverse, REPORT_S, () => hubSignal(root, "ws-receive"));
			transients.append(group);
			start();
		}
		for (const { path, hue, g } of changed) {
			g.classList.add("ws-pulse");
			if (g === hubG) hubEffects?.pulse("ws-pulse");
			if (!path) continue;
			const packet = svg("rect", { x: -3.5, y: -2.5, width: 7, height: 5, rx: 1, class: "ws-packet", style: `--hue:${hue}` });
			const move = svg("animateMotion", { dur: "0.9s", path, fill: "freeze", begin: "indefinite" });
			packet.append(move);
			transients.append(packet);
			move.addEventListener("endEvent", () => packet.remove(), { once: true });
			move.beginElement();
		}
	}

	const text = captionText(view);
	caption.textContent = text;
	caption.title = text;
	more.hidden = view.queued === 0;
	more.textContent = view.queued > 0 ? t("workstatus.queued.badge", { count: view.queued }) : "";
	more.title = view.queued > 0 ? t("workstatus.queued.title", { count: view.queued }) : "";
	const rows = [view.publisher, ...view.slots.filter(Boolean)].filter(Boolean);
	list.replaceChildren(...rows.map((row) => el("li", "", `${row.kindLabel} ${row.title}: ${row.stateLabel}${row.note ? ` (${row.note})` : ""}, ${row.when}${row.owner ? ` (${row.owner})` : ""}${row.modelText ? `, ${t("workstatus.model.current", { model: row.modelText })}` : ""}`)));
	if (view.queued > 0) list.append(el("li", "", t("workstatus.queued.item", { count: view.queued })));
	return signatures;
}
