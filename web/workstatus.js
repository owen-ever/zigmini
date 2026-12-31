// What the gateway is working on (state.snapshot `workStatus` + `work.status` frames): DTO validation, socket generation
// and revision gating, the view and the hub diagram drawn inside the sidebar region above the profile block.
import strings from "./i18n/workstatus.js";
import { onLanguageChange, registerStrings, t } from "./i18n.js";
import { createFigures, SLOT_HUES } from "./workstatus-zig.js";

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
/** Bug 931: a waiting work whose remaining work another work took over (gateway `waitingFor: "work"`). */
let WORK_WAIT_LABEL = t("workstatus.state.work");
/** Bug 765: an unresponsive work of which nothing runs any more; it stopped before it finished (gateway `stopped: true`). */
let STOPPED_LABEL = t("workstatus.state.stopped");

function stateLabels() {
	return Object.fromEntries(STATES.map((state) => [state, t(`workstatus.state.${state}`)]));
}

// The labels follow the UI language.
onLanguageChange(() => {
	STATE_LABELS = stateLabels();
	CHILD_WAIT_LABEL = t("workstatus.state.children");
	WORK_WAIT_LABEL = t("workstatus.state.work");
	STOPPED_LABEL = t("workstatus.state.stopped");
});
const SESSION_STATES = new Set(["running", "idle", "unknown"]);
const WORK_STATES = new Set(["running", "waiting", "waiting_input", "unresponsive", "broken", "completed", "failed", "cancelled", "unknown"]);
/**
 * What a waiting work can wait for (gateway `waitingFor`): its sub-tasks, or its next instruction (bug 767: it finished the last
 * one and is still open), or another work (bug 931: it took over the rest). Any other value, as a newer gateway may send, is
 * dropped, so that work reads as a plain wait.
 */
const WAITING_FOR = new Set(["children", "instruction", "work"]);
/**
 * Completed and cancelled works are the only ones the user can clear from their slot. A broken card stays (bug 597): the
 * gateway asks the operator what to do through its inbox card, and the card leaves when the work moves on. A failed card stays
 * too (bug 624): it leaves once main cancels the work or sends it a new instruction and the work ends cancelled or completed.
 */
const CLEARABLE = new Set(["completed", "cancelled"]);
/** The watcher's reason line is short by contract; anything longer is cut here. */
const NOTE_MAX = 160;
const KIND_LABELS = { session: "workstatus.kind.session", work: "workstatus.kind.work" };

function record(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Improvement 349: a work's model as the gateway recorded it from the engine; null when malformed. */
function parseModel(value) {
	if (!record(value)) return null;
	const { provider, id, thinkingLevel, at } = value;
	if (typeof provider !== "string" || !provider || typeof id !== "string" || !id || typeof at !== "string") return null;
	return { provider, id, thinkingLevel: typeof thinkingLevel === "string" && thinkingLevel ? thinkingLevel : null, at };
}

/** Work 3b1ff69b: the models of a work's running sub-tasks; malformed entries are dropped, none is null. */
function parseChildModels(value) {
	if (!Array.isArray(value)) return null;
	const models = value.filter((entry) => record(entry) && typeof entry.provider === "string" && entry.provider &&
		typeof entry.id === "string" && entry.id && Number.isInteger(entry.count) && entry.count >= 1)
		.map(({ provider, id, count }) => ({ provider, id, count }));
	return models.length > 0 ? models : null;
}

/** A model's id and thinking level, or "no record" for a work the gateway has no model for. */
export function modelLabel(model) {
	if (!model) return t("workstatus.model.none");
	return model.thinkingLevel ? `${model.id} · ${model.thinkingLevel}` : model.id;
}

/**
 * Work 3b1ff69b: what a work card adds after its assigned model, or null: the model its session runs on now when that
 * changed, and the models of its running sub-tasks ("×N" when N of them run on one).
 */
export function modelExtra(item) {
	const parts = [];
	if (item.currentModel) parts.push(t("workstatus.model.now", { model: modelLabel(item.currentModel) }));
	if (item.childModels) {
		parts.push(t("workstatus.model.children", { models: item.childModels.map(({ id, count }) => (count > 1 ? `${id} ×${count}` : id)).join(", ") }));
	}
	return parts.length > 0 ? parts.join(" · ") : null;
}

/** Improvement 514: a time of the gateway's feed as it was sent, or null when it is not a time. */
function feedTime(value) {
	return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;
}

/**
 * Improvement 514: what an expected time rests on: the number of past runs of the command (a median needs one) or of the
 * recent mutation runs of any command (bug 908). Anything else is no basis.
 */
function parseBasis(value) {
	if (!record(value)) return null;
	if (Number.isInteger(value.runs) && value.runs >= 1) return { runs: value.runs };
	return Number.isInteger(value.recent) && value.recent >= 1 ? { recent: value.recent } : null;
}

/**
 * Improvement 514: the expected time of a use, under [name]. A gateway that does not send it, or sends another type, adds
 * nothing (an older gateway); null says the gateway does not know the time; a basis stays only beside a time it knows.
 */
function parseEstimate(value, name) {
	if (value[name] === null) return { [name]: null };
	const at = feedTime(value[name]);
	if (at === null) return {};
	const basis = parseBasis(value.basis);
	return basis ? { [name]: at, basis } : { [name]: at };
}

/** Improvement 514: what the gateway adds to a held use: its expected end and, once the command's input changed, when. */
function heldExtras(value) {
	const inputChangedAt = feedTime(value.inputChangedAt);
	return inputChangedAt === null ? parseEstimate(value, "expectedEndAt") : { ...parseEstimate(value, "expectedEndAt"), inputChangedAt };
}

/** Improvement 514: what the gateway adds to a wait: its place in the queue (1 is next), its expected start and the operator's order. */
function waitExtras(value) {
	return {
		...(Number.isInteger(value.position) && value.position >= 1 ? { position: value.position } : {}),
		...parseEstimate(value, "expectedStartAt"),
		...(value.prioritized === true ? { prioritized: true } : {}),
	};
}

/**
 * Improvement 371: one use of a heavy slot (`bun run heavy <kind>`) as the gateway reports it, with what [extras] reads for the
 * list it is on (improvement 514); null when malformed.
 */
function parseHeavyUse(value, extras) {
	if (!record(value) || typeof value.kind !== "string" || !value.kind) return null;
	const text = (field) => (typeof field === "string" && field ? field : null);
	const slots = Array.isArray(value.slots) ? value.slots.filter((slot) => typeof slot === "string" && slot) : [];
	return { kind: value.kind, ...(slots.length > 0 ? { slots } : {}), command: text(value.command), startedAt: text(value.startedAt), ...extras(value) };
}

/** Improvement 371: the heavy slots a session holds and waits for; malformed uses are dropped, and none at all is null. */
function parseHeavy(value) {
	if (!record(value)) return null;
	const uses = (list, extras) => (Array.isArray(list) ? list.map((use) => parseHeavyUse(use, extras)).filter((use) => use !== null) : []);
	const holding = uses(value.holding, heldExtras);
	const waiting = uses(value.waiting, waitExtras);
	return holding.length + waiting.length > 0 ? { holding, waiting } : null;
}

function parseItem(value) {
	if (!record(value)) return null;
	const { kind, id, conv, title, state, updatedAt } = value;
	if (kind !== "session" && kind !== "work") return null;
	if (!(kind === "session" ? SESSION_STATES : WORK_STATES).has(state)) return null;
	if ([id, conv, title, updatedAt].some((field) => typeof field !== "string")) return null;
	const heavy = parseHeavy(value.heavy);
	if (kind === "session") return heavy ? { kind, id, conv, title, state, updatedAt, heavy } : { kind, id, conv, title, state, updatedAt };
	const reported = Number.isInteger(value.reported) && value.reported > 0 ? value.reported : 0;
	const item = { kind, id, conv, title, state, updatedAt, reported };
	if (typeof value.note === "string" && value.note.trim()) item.note = value.note.trim().slice(0, NOTE_MAX);
	const model = parseModel(value.model);
	if (model) item.model = model;
	const currentModel = parseModel(value.currentModel);
	if (currentModel) item.currentModel = currentModel;
	const childModels = parseChildModels(value.childModels);
	if (childModels) item.childModels = childModels;
	if (heavy) item.heavy = heavy;
	if (state === "unresponsive" && value.stopped === true) item.stopped = true;
	return state === "waiting" && WAITING_FOR.has(value.waitingFor) ? { ...item, waitingFor: value.waitingFor } : item;
}

/**
 * Improvement 514: how many heavy slots the gateway allows now, how many are in use and why the limit is what it is. The
 * gateway sends it only while it sizes the slots itself; a malformed one is as if it had not been sent.
 */
function parseCapacity(value) {
	if (!record(value) || typeof value.reason !== "string") return null;
	const count = (field) => Number.isInteger(field) && field >= 0;
	if (!count(value.total) || !count(value.used)) return null;
	// Improvement 993: absent from an older gateway, and the line then reads as before.
	const growth = count(value.ceiling) ? { ceiling: value.ceiling, ...(typeof value.lacks === "string" ? { lacks: value.lacks } : {}) } : {};
	return { total: value.total, used: value.used, reason: value.reason, ...growth };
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
	const heavyCapacity = parseCapacity(value.heavyCapacity);
	return heavyCapacity ? { rev: value.rev, items, slots, queued, heavyCapacity } : { rev: value.rev, items, slots, queued };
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

/** Improvement 514: a feed time as the clock time of the viewer's zone, HH:MM. */
function clockTime(iso) {
	const at = new Date(iso);
	return [at.getHours(), at.getMinutes()].map((part) => String(part).padStart(2, "0")).join(":");
}

/**
 * Improvement 514: the expected end or start of a use, worded by [key]: the clock time with what it rests on, "no estimate"
 * when the gateway does not know it, and null when the gateway says nothing about it (an older gateway).
 */
function estimateText(key, at, basis) {
	if (at === undefined) return null;
	if (at === null) return t("workstatus.heavy.noEstimate");
	const time = t(key, { time: clockTime(at) });
	if (!basis) return time;
	return `${time} ${"runs" in basis ? t("workstatus.heavy.basis.runs", { count: basis.runs }) : t("workstatus.heavy.basis.recent", { count: basis.recent })}`;
}

/**
 * Improvement 371: one line for each heavy slot use in a card's detail, held slots first: the slots held (the kind without
 * them) or the kind waited for, then the command and when it started. Improvement 514: then what the gateway's feed adds. A
 * held use gets its expected end and a changed input; a wait gets its place in the queue at the head of the line, its
 * expected start and the operator's order. What the gateway does not know is left out.
 */
export function heavyLines(heavy, now) {
	if (!heavy) return [];
	const detail = (what, use, added) => [what, use.command, use.startedAt && relativeTime(use.startedAt, now), ...added].filter(Boolean).join(" · ");
	return [
		...heavy.holding.map((use) => t("workstatus.heavy.holding", { detail: detail(use.slots?.join(", ") ?? use.kind, use,
			[estimateText("workstatus.heavy.end", use.expectedEndAt, use.basis), use.inputChangedAt && t("workstatus.heavy.inputChanged")]) })),
		...heavy.waiting.map((use) => t(use.position ? "workstatus.heavy.waiting.position" : "workstatus.heavy.waiting", { position: use.position, detail: detail(use.kind, use,
			[estimateText("workstatus.heavy.start", use.expectedStartAt, use.basis), use.prioritized && t("workstatus.heavy.prioritized")]) })),
	];
}

/**
 * Improvement 514: the capacity line of a detail: the heavy slots in use of the slots the gateway allows now, then why the limit
 * is what it is. A reason this page has no text for (a newer gateway's) is left out. Improvement 993: below the ceiling "normal" does not
 * say that slots can come back, so the line says that, or what the computer lacks for it; and that running commands go on when there
 * are more of them than slots.
 */
function capacityLine({ used, total, reason, ceiling = total, lacks = "nothing" }) {
	const growth = `workstatus.heavy.growth.${lacks}`;
	const why = reason === "normal" && total < ceiling && Object.hasOwn(strings.en, growth) ? growth : `workstatus.heavy.reason.${reason}`;
	return [t("workstatus.heavy.capacity", { used, total }), Object.hasOwn(strings.en, why) && t(why, { ceiling }), used > total && t("workstatus.heavy.over")]
		.filter(Boolean).join(" · ");
}

/** A state in words, for the card of a work and for the head of its conversation. A state this page does not know stays as it is. */
export function stateWord({ state, waitingFor, stopped }) {
	if (waitingFor === "children") return CHILD_WAIT_LABEL;
	if (waitingFor === "work") return WORK_WAIT_LABEL;
	return stopped ? STOPPED_LABEL : STATE_LABELS[state] ?? state;
}

/**
 * Bug 767: a work's reason line, or null. A work that finished its last instruction and is still open (gateway `waitingFor:
 * "instruction"`) keeps the plain waiting word and says here, in the page's language, that it waits for the next one; the
 * watcher's reason line follows.
 */
function reasonLine(item) {
	if (item.waitingFor !== "instruction") return item.note ?? null;
	return [t("workstatus.waitingFor.instruction"), item.note].filter(Boolean).join(" · ");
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
	const { items, slots, queued, heavyCapacity } = status.current;
	if (items.length === 0 && slots.every((slot) => slot === null)) return { ...base, mode: "empty" };
	const publisher = items.find((item) => item.kind === "session" && item.id === "main") ?? items.find((item) => item.kind === "session") ?? null;
	// Improvement 514: the capacity line ends the detail of a row that holds or waits for a heavy slot, and of the main session.
	const capacity = heavyCapacity ? [capacityLine(heavyCapacity)] : [];
	const row = (item) => ({
		key: `${item.kind}:${item.id}`,
		id: item.id,
		kind: item.kind,
		kindLabel: t(KIND_LABELS[item.kind]),
		title: item.title,
		state: item.state,
		waitingFor: item.waitingFor ?? null,
		stateLabel: stateWord(item),
		owner: item.kind === "work" ? conversationTitles.get(item.conv) ?? item.conv : null,
		updatedAt: item.updatedAt,
		when: relativeTime(item.updatedAt, now),
		clearable: CLEARABLE.has(item.state),
		reported: item.reported ?? 0,
		note: reasonLine(item),
		model: item.model ?? null,
		modelText: item.kind === "work" ? modelLabel(item.model ?? null) : null,
		modelExtra: item.kind === "work" ? modelExtra(item) : null,
		heavy: item.heavy ?? null,
		heavyLines: [...heavyLines(item.heavy, now), ...(item.heavy || item === publisher ? capacity : [])],
	});
	const reports = new Map();
	slots.forEach((slot, index) => { if (slot) reports.set(`work:${slot.id}`, { key: `work:${slot.id}`, reported: slot.reported, slot: index }); });
	for (const item of items) {
		const key = `work:${item.id}`;
		if (item.kind === "work" && !reports.has(key)) reports.set(key, { key, reported: item.reported, slot: null });
	}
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
export const GRAPH = { width: 488, height: 412, chipW: 148, chipH: 107, rowGap: 121, top: 60, hubR: 62, portR: 72 };
/** One shot every SHOT_PERIOD_S per running card; several running cards take turns inside one period. */
export const SHOT_PERIOD_S = 2.4;
/** The fraction of a period a shot spends travelling; the rest is the hit ripple and a pause. */
export const SHOT_TRAVEL = 0.55;
/** A message from the user travelling into Zig. */
export const USER_MSG_S = 0.8;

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
 * Bug 465: a card's state line (600 10px monospace, 0.04em spacing: 6.4px a Latin glyph, about 9px a Hangul one) starts 67px
 * into the 148px card, beside the mini, and has 80px before its right edge, 7.2 units at 10px. A longer state is drawn smaller, down to
 * 8px, so its whole wording stays on the card; only beyond that is it shortened, and the card's detail then shows it in full.
 */
export const STATE_LINE = Object.freeze({ units: 7.2, size: 10, minSize: 8 });
export function fitStateLine(text) {
	const units = [...text].reduce((sum, ch) => sum + glyphWidth(ch), 0);
	if (units <= STATE_LINE.units) return { text, size: STATE_LINE.size, full: true };
	const size = Math.floor((STATE_LINE.size * STATE_LINE.units * 10) / units) / 10;
	if (size >= STATE_LINE.minSize) return { text, size, full: true };
	return { text: fitLabel(text, (STATE_LINE.units * STATE_LINE.size) / STATE_LINE.minSize - glyphWidth("…")), size: STATE_LINE.minSize, full: false };
}

/** Breaks [text] into at most [maxLines] lines about [units] wide; the last line is shortened with an ellipsis. */
export function fitLines(text, units, maxLines, lastUnits = units) {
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
	if (rest) lines.push(labelUnits(rest) <= units ? rest : fitLabel(rest, lastUnits));
	return lines;
}

/** The title beside the mini. One that would lose its end takes the last free units of the card, so it loses no more than it has to. */
function titleLines(title) {
	const lines = fitLines(title, 7.05, 3);
	return lines.at(-1).endsWith("…") ? fitLines(title, 7.6, 3, 7.05) : lines;
}

/** The state beside the mini: one line, or two at the full size where one would be shortened or drawn small ("Waiting for input"). */
function cardState(text) {
	const line = fitStateLine(text);
	if (line.full && line.size >= 9) return { lines: [line.text], size: line.size, full: true };
	const lines = fitLines(text, STATE_LINE.units, 2);
	return { lines, size: STATE_LINE.size, full: !lines.at(-1).endsWith("…") };
}

/**
 * Improvement 371: the heavy slot mark is a tag 10 units high around a 700 8px monospace label (4.8px a Latin glyph, 8.3px a
 * glyph unit) with 4 units on each side. The label has 7 units, the 12 Latin glyphs of "omo-check +1". On a work card the
 * tag is right-aligned on the line of the relative time (93 to 103 of the card's 107 units, the label's baseline 7.5 under the
 * tag's top), under the model lines. The main session's tag hangs centred 20 units
 * under the hub circle: the hub's particle figure (web/workstatus-gl.js) is 2.5 hub radii wide and ends 15.5 under that circle.
 */
export const HEAVY_MARK = Object.freeze({ units: 7, unitPx: 8.3, pad: 4, h: 10, baseline: 7.5, card: Object.freeze({ inset: 8, top: 93 }), hub: Object.freeze({ gap: 20 }) });

function labelUnits(text) {
	return [...text].reduce((sum, ch) => sum + glyphWidth(ch), 0);
}

/**
 * Improvement 371: the mark of a card whose session holds or waits for heavy command slots, or null without a use: the kind
 * of the first slot it holds (of the first it waits for when it holds none; the mark then reads as waiting), "+N" for its
 * other uses, and the tag's width for that label. A kind too long for the room gives way to an ellipsis.
 */
export function heavyMark(heavy) {
	if (!heavy) return null;
	const waiting = heavy.holding.length === 0;
	const first = waiting ? heavy.waiting[0] : heavy.holding[0];
	const more = heavy.holding.length + heavy.waiting.length - 1;
	const count = more > 0 ? ` +${more}` : "";
	const room = HEAVY_MARK.units - labelUnits(count);
	const label = `${labelUnits(first.kind) <= room ? first.kind : fitLabel(first.kind, room - glyphWidth("…"))}${count}`;
	return { waiting, label, w: Math.ceil(labelUnits(label) * HEAVY_MARK.unitPx) + 2 * HEAVY_MARK.pad };
}

/** A heavy mark with its box: [left] gives the box's left edge for the mark's width and [y] is its top; null without a mark. */
function placeMark(mark, left, y) {
	return mark ? { ...mark, x: left(mark.w), y, h: HEAVY_MARK.h } : null;
}

/**
 * The publisher on top feeds the Zig hub at the centre; slot i is in row floor(i/2), on the left when i is even. Each
 * filled slot has a link from its hub port to the card's inner edge; the shot to a running card follows that link.
 */
export function graphLayout(view) {
	const { width, chipW, chipH, rowGap, top, hubR, portR } = GRAPH;
	const hub = { x: width / 2, y: top + rowGap + chipH / 2, r: hubR };
	const publisher = { x: width / 2 - 70, y: 2, w: 140, h: 34 };
	const hubMark = placeMark(heavyMark(view.publisher?.heavy), (w) => hub.x - w / 2, hub.y + hub.r + HEAVY_MARK.hub.gap);
	const slots = view.slots.map((row, i) => {
		const left = i % 2 === 0;
		const x = left ? 0 : width - chipW;
		const y = top + Math.floor(i / 2) * rowGap;
		const ex = left ? x + chipW : x;
		const ey = y + chipH / 2;
		const angle = Math.atan2(ey - hub.y, ex - hub.x);
		const sx = hub.x + portR * Math.cos(angle);
		const sy = hub.y + portR * Math.sin(angle);
		const mx = (sx + ex) / 2;
		const box = { index: i, x, y, w: chipW, h: chipH };
		if (!row) return { ...box, empty: true };
		return {
			...row,
			...box,
			empty: false,
			lines: titleLines(row.title),
			stateLine: cardState(row.stateLabel),
			heavyMark: placeMark(heavyMark(row.heavy), (w) => box.x + box.w - HEAVY_MARK.card.inset - w, box.y + HEAVY_MARK.card.top),
			hue: SLOT_HUES[i],
			anchor: { x: sx, y: sy },
			target: { x: ex, y: ey },
			link: `M${sx.toFixed(1)} ${sy.toFixed(1)} C${mx.toFixed(1)} ${sy.toFixed(1)} ${mx.toFixed(1)} ${ey.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
		};
	});
	const nodes = slots.filter((slot) => !slot.empty);
	const running = nodes.filter((node) => node.state === "running");
	const shots = running.map((node, k) => ({ key: node.key, path: node.link, target: node.target, hue: node.hue, delay: (k * SHOT_PERIOD_S) / running.length }));
	// Above the bolt over Zig's head.
	const feed = `M${hub.x} ${publisher.y + publisher.h} L${hub.x} ${(hub.y - hub.r - 32).toFixed(1)}`;
	// Reports of works waiting for a slot rise from below the drawing, where the "+N 대기" tag is.
	const intake = `M${hub.x} ${GRAPH.height} L${hub.x} ${(hub.y + hub.r + 5).toFixed(1)}`;
	return { ...GRAPH, hub, hubMark, publisher, slots, nodes, shots, feed, intake };
}

const SVG = "http://www.w3.org/2000/svg";

/** The particle hub (workstatus-gl.js) once it runs; without it the hub is drawn in the SVG. */
let hubEffects = null;
/** Zig and the minis of the drawing (workstatus-zig.js), once it is drawn. */
let figures = null;
/** Whether the user chose a picture for the agent: the hub then shows that picture, and without the particle hub a plain ring. */
let ownPicture = false;
/** The board of the last connection: without a connection it stays in view, grey, because its states are not known. */
let lastView = null;

const svgHub = () => figures?.setHub(ownPicture ? "none" : "flat");

export function setHubEffects(effects) {
	hubEffects = effects;
	if (!effects) svgHub();
}

export function setHubPicture(own) {
	ownPicture = own;
	if (!hubEffects) svgHub();
}

export const drawnFigures = () => figures;

function withoutConnection() {
	const unknown = (row) => row && { ...row, state: "unknown", waitingFor: null, stateLabel: t("workstatus.state.unknown") };
	return { ...lastView, publisher: unknown(lastView.publisher), slots: lastView.slots.map(unknown) };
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
 * watcher's reason line, for a work its full model line, and its heavy lines (one for each use, then the capacity) under it.
 */
function showTip(tip, region, g, node) {
	if (!tip || !region) return;
	tip.replaceChildren(document.createTextNode(node.title));
	if (node.stateLine && !node.stateLine.full) tip.append(el("span", "ws-tip-note", node.stateLabel));
	if (node.note) tip.append(el("span", "ws-tip-note", node.note));
	if (node.modelText) tip.append(el("span", "ws-tip-note", t("workstatus.model.assigned", { model: modelLine(node) })));
	for (const line of node.heavyLines) tip.append(el("span", "ws-tip-note ws-tip-heavy", line));
	tip.dataset.key = node.key;
	placeTip(tip, region, g);
}

/** A work row's whole model line: the assigned model, then what modelExtra adds. */
export function modelLine(row) {
	return row.modelExtra ? `${row.modelText} · ${row.modelExtra}` : row.modelText;
}

/** The card's model lines are monospace at 9px (measured about 5.4px a glyph): 24 glyphs fit its 130px, 0.58 units each. */
const MODEL_LINE_UNITS = 13.92;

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
 * A one-shot signal: [head] and a comet tail of [tailClass] particles carried along [path] in [seconds]. Every particle starts
 * together; a tail particle waits at the start for its lag, so it trails the head by the same distance all the way. Returns the
 * group and its start function; arrival removes it and calls [onArrive].
 */
function cometSignal(head, tailClass, path, seconds, onArrive) {
	const group = svg("g", { class: "ws-comet" });
	const moves = [];
	for (let k = TAIL; k >= 0; k--) {
		const lag = Math.min(0.5, (k * TAIL_LAG_S) / seconds);
		const node = k === 0 ? head : svg("circle", { r: tailRadius(3.4, k), class: tailClass, opacity: tailOpacity(k).toFixed(2) });
		const move = svg("animateMotion", {
			path, dur: `${seconds}s`, begin: "indefinite", fill: "freeze", calcMode: "linear", keyPoints: `0;0;${1 - lag}`, keyTimes: `0;${lag.toFixed(3)};1`,
		});
		node.append(move);
		group.append(node);
		moves.push(move);
	}
	const headMove = moves[moves.length - 1];
	headMove.setAttribute("keyPoints", "0;1");
	headMove.setAttribute("keyTimes", "0;1");
	headMove.addEventListener("endEvent", () => { group.remove(); onArrive(); }, { once: true });
	return { group, start: () => { for (const move of moves) move.beginElement(); } };
}

function hideTip(tip) {
	if (tip) tip.hidden = true;
}

/** Shows [node]'s detail over [g] while the pointer or the keyboard focus is on it. */
function tipOn(g, tip, region, node) {
	g.addEventListener("pointerenter", () => showTip(tip, region, g, node));
	g.addEventListener("pointerleave", () => hideTip(tip));
	g.addEventListener("focus", () => showTip(tip, region, g, node));
	g.addEventListener("blur", () => hideTip(tip));
}

/**
 * Improvement 371: a heavy slot tag at its place, its stroke kept inside: filled while the session holds a slot, a dashed
 * outline while it only waits for one (web/style.css `ws-heavy-holding`, `ws-heavy-waiting`). The main session's tag stands
 * alone under the hub, so it also carries [main]: its own focus, role and name.
 */
function heavyMarkNode(mark, main) {
	const g = svg("g", { class: `ws-heavy ${mark.waiting ? "ws-heavy-waiting" : "ws-heavy-holding"}${main ? " ws-heavy-main" : ""}`, ...main });
	g.append(svg("rect", { x: mark.x + 0.5, y: mark.y + 0.5, width: mark.w - 1, height: mark.h - 1, rx: 2, class: "ws-heavy-box" }));
	g.append(svg("text", { x: mark.x + mark.w / 2, y: mark.y + HEAVY_MARK.baseline, class: "ws-heavy-label" }, mark.label));
	return g;
}

/**
 * The lines of a card are broken by the widths of one font, as an estimate, and the user may choose another font: a line that is
 * still wider than its room is set closer. All are measured before one is changed, so the page is laid out once.
 */
function keepInside(lines) {
	const wide = lines.filter(({ node, room }) => node.getComputedTextLength?.() > room);
	for (const { node, room } of wide) {
		node.setAttribute("textLength", room);
		node.setAttribute("lengthAdjust", "spacingAndGlyphs");
	}
}

/** A row's heavy lines (its uses, then the capacity) as the end of its spoken description; nothing without a line. */
function heavyText(row) {
	return row.heavyLines.map((line) => `, ${line}`).join("");
}

/** The persistent drawing: one <svg> per region whose timeline keeps running, so a signal in flight survives a re-render. */
function drawing(graph, view, layout, lost) {
	let root = graph.querySelector(":scope > svg.ws-svg");
	if (!root) {
		root = svg("svg", { viewBox: `0 0 ${layout.width} ${layout.height}`, focusable: "false" });
		root.append(svg("g", { class: "ws-transients", "aria-hidden": "true" }));
		const layer = svg("g", { class: "ws-figures", "aria-hidden": "true" });
		root.append(layer);
		figures = createFigures(layer);
		// The dotted and the flat Zig show the finished work by themselves; a picture of the user's own flares.
		figures.onArrive = () => { if (figures.shape === "none") hubSignal(root, "ws-receive"); };
		svgHub();
		graph.append(root);
	}
	root.setAttribute("class", `ws-svg ws-mode-${view.mode}${lost ? " ws-lost" : ""}`);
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
	const { group, start } = cometSignal(chevron, "ws-user-msg-tail", feed, USER_MSG_S, () => hubSignal(root, "ws-hear"));
	root.querySelector(":scope > .ws-transients").append(group);
	start();
	return true;
}

/**
 * Draws [view] into the region's parts and returns this render's node signatures (state + time per key, and each work's
 * `reported`). Zig (the hub) is the main session: its ring turns while main is working and stands still otherwise. While
 * [motion] is on, Zig keeps shooting dots at running cards, a card whose signature changed gets a packet and a pulse, and a
 * work whose report Zig has just passed on sends the bolt back from its card (or from below, waiting for a slot). Without a
 * connection the last board stays in view, grey. A clearable card is a button: activating it calls `parts.onDismiss(id)`; any other card opens its work with `parts.onOpen(id)`.
 * With `parts.onTalk` every card opens the conversation of its work instead, and a slot is cleared from there.
 */
export function renderWorkStatus(parts, view, previous, motion) {
	const { graph, caption, more, list, tip, region, onDismiss, onOpen, onTalk } = parts;
	const text = captionText(view), unavailable = view.mode === "unavailable", lost = unavailable && lastView !== null;
	if (lost) view = withoutConnection();
	else if (!unavailable) lastView = view;
	const layout = graphLayout(view);
	hideTip(tip);
	const { root, transients } = drawing(graph, view, layout, lost);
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
	// Improvement 371: the hub is the main session. Its heavy slot tag stands beside the hub group, which stays hidden from
	// assistive technology, and takes focus to show the detail.
	if (layout.hubMark) {
		const markG = heavyMarkNode(layout.hubMark, { tabindex: "0", role: "img", "aria-label": `${view.publisher.title}${heavyText(view.publisher)}` });
		tipOn(markG, tip, region, view.publisher);
		nodes.append(markG);
	}
	hubEffects?.update({ width: layout.width, height: layout.height, hub, live: mainWorking });

	const signatures = new Map();
	const linkOf = new Map();
	const lines = [];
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
		const link = svg("path", { d: node.link, class: `ws-link ws-${node.state}`, style: `--hue:${node.hue}` });
		links.append(link);
		linkOf.set(node.key, link);
		hubG.append(svg("circle", { cx: node.anchor.x.toFixed(1), cy: node.anchor.y.toFixed(1), r: 2.4, class: "ws-port", style: `--hue:${node.hue}` }));
		const described = `${node.title}, ${node.stateLabel}${node.note ? ` (${node.note})` : ""}, ${node.when}, ${t("workstatus.model.assigned", { model: modelLine(node) })}${heavyText(node)}`;
		const clears = node.clearable && !onTalk;
		const press = onTalk ?? (node.clearable ? onDismiss : onOpen);
		const label = clears || press ? `${described}. ${t(onTalk ? "workstatus.slot.talk" : clears ? "workstatus.slot.clear" : "workstatus.slot.open")}` : described;
		const g = svg("g", {
			class: `ws-node ws-${node.state}${clears ? " ws-dismissable" : press ? " ws-opens" : ""}`, style: `--hue:${node.hue}`, "data-key": node.key, "data-slot": node.index,
			tabindex: "0", role: clears || press ? "button" : "img", "aria-label": label,
		});
		g.append(svg("rect", { x: node.x + 0.5, y: node.y + 0.5, width: node.w - 1, height: node.h - 1, rx: 4, class: "ws-node-box" }));
		g.append(svg("path", { d: brackets(node.x + 0.5, node.y + 0.5, node.w - 1, node.h - 1), class: "ws-node-frame" }));
		/** One line of the card at x, y. It ends before the card's right bracket, or before `end`. */
		const write = (x, y, className, text, more = {}, end = node.x + node.w - 4) => {
			const line = svg("text", { x: node.x + x, y: node.y + y, class: className, ...more }, text);
			g.append(line);
			lines.push({ node: line, room: end - node.x - x });
		};
		const [head, gap] = [[32, 0], [23, 16], [16, 14]][node.lines.length - 1];
		node.lines.forEach((line, i) => write(57, head + i * gap, "ws-node-label", line));
		const twoLines = node.stateLine.lines.length > 1;
		g.append(svg("circle", { cx: node.x + 60, cy: node.y + (twoLines ? 54 : 57), r: 3, class: "ws-node-dot" }));
		const stateSize = node.stateLine.size === STATE_LINE.size ? {} : { style: `font-size:${node.stateLine.size}px` };
		node.stateLine.lines.forEach((line, i) => write(67, twoLines ? 58 + i * 11 : 61, "ws-node-state", line, stateSize));
		// Improvement 349, work 3b1ff69b: the model the work was assigned with, so works started on different models read
		// apart at a glance; a second line, only when there is one, names the session's changed model and running sub-tasks.
		const extra = node.modelExtra;
		// The heavy slot tag takes the end of the time's line. The hint then stands in the line above, where no second model line does.
		const tag = node.heavyMark, hint = clears ? t("workstatus.slot.clear.short") : null, hintAbove = Boolean(hint && tag && !extra);
		write(9, extra || hintAbove ? 80 : 82, `ws-node-model${node.model ? "" : " ws-node-model-none"}`, fitLabel(node.modelText, MODEL_LINE_UNITS));
		if (extra) write(9, 90.5, "ws-node-model ws-node-model-extra", fitLabel(extra, MODEL_LINE_UNITS));
		if (hintAbove) write(9, 90.5, "ws-node-when", hint);
		write(9, 101.5, "ws-node-when", hint && !tag ? `${node.when} · ${hint}` : node.when, {}, tag ? tag.x - 4 : undefined);
		if (node.heavyMark) g.append(heavyMarkNode(node.heavyMark));
		tipOn(g, tip, region, node);
		if (press) {
			g.addEventListener("click", () => press(node.id));
			g.addEventListener("keydown", (event) => {
				if (event.key !== "Enter" && event.key !== " ") return;
				event.preventDefault();
				press(node.id);
			});
		}
		nodes.append(g);
		const signature = `${node.state}|${node.updatedAt}`;
		signatures.set(node.key, signature);
		if (previous.has(node.key) && previous.get(node.key) !== signature) changed.push({ path: node.link, hue: node.hue, g });
	}
	keepInside(lines);
	if (view.publisher) {
		const signature = `${view.publisher.state}|${view.publisher.updatedAt}`;
		signatures.set(view.publisher.key, signature);
		if (previous.has(view.publisher.key) && previous.get(view.publisher.key) !== signature) changed.push({ path: null, hue: null, g: hubG });
	}
	for (const report of view.reports ?? []) signatures.set(`report:${report.key}`, String(report.reported));
	const incoming = incomingReports(previous, view);
	if (motion) {
		for (const shot of layout.shots) shots.append(...shotNodes(shot));
		if (incoming.offBoard > 0) {
			const intake = svg("path", { d: layout.intake, class: "ws-intake" });
			links.append(intake);
			linkOf.set("away", intake);
		}
		for (const { path, hue, g } of changed) {
			g.classList.add("ws-pulse");
			// The bolt that comes back along the same link says it.
			if (path && incoming.slots.some((index) => layout.slots[index].link === path)) continue;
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

	figures.update({
		view, layout, links: linkOf, motion, lost: unavailable,
		fresh: new Set(previous.size > 0 ? layout.nodes.filter((node) => !previous.has(node.key)).map((node) => node.key) : []),
		returned: [...incoming.slots.map((index) => layout.slots[index].key), ...(incoming.offBoard > 0 ? ["away"] : [])],
	});

	caption.textContent = text;
	caption.title = text;
	more.hidden = view.queued === 0;
	more.textContent = view.queued > 0 ? t("workstatus.queued.badge", { count: view.queued }) : "";
	more.title = view.queued > 0 ? t("workstatus.queued.title", { count: view.queued }) : "";
	const rows = [view.publisher, ...view.slots.filter(Boolean)].filter(Boolean);
	list.replaceChildren(...rows.map((row) => el("li", "", `${row.kindLabel} ${row.title}: ${row.stateLabel}${row.note ? ` (${row.note})` : ""}, ${row.when}${row.owner ? ` (${row.owner})` : ""}${row.modelText ? `, ${t("workstatus.model.assigned", { model: modelLine(row) })}` : ""}${heavyText(row)}`)));
	if (view.queued > 0) list.append(el("li", "", t("workstatus.queued.item", { count: view.queued })));
	// A lost connection clears the baseline: the first list after it throws no bolt and replays no report.
	return lost ? new Map() : signatures;
}
