// New session of the main conversation (work 6f7ef2d9): what the card and the header status line say. The one New session
// button asks the gateway what holds main's session; while something does, the card says why and offers the forced change.
// Only decisions live here, with no DOM, so test/unit/force-session-web.test.ts can exercise them: app.js draws the card from
// forceCard() as DOM text and the status line from forceStatus(). The texts are rows of web/i18n/main.js, which app.js registers.
// The gateway's frames are read tolerantly, as the contract asks of every client: a missing or malformed field becomes its
// empty default, so an answer this page cannot read shows as "not available" and never as a guess.
import { t } from "./i18n.js";

/** How many items a count line names before "…". */
const NAME_LIMIT = 3;
const REASONS = ["agent", "engine_not_ready", "maintenance"];
/** What can hold a plain new session, in the card's order: the gateway's kinds. A kind this page does not know shows as "other". */
const HELD_KINDS = ["main_turn", "dialog", "question", "goal", "todo", "children", "eval_cells", "terminals", "tool_calls", "in_process_children", "other"];
/** The codes of the error frame that refuses a plain new session because something holds it: a turn, or the engine-side checks. */
const HELD_CODES = ["turn_running", "rotation_held"];
/** The background work a forced change stops, in the card's order. */
const CUT_KINDS = ["cells", "terminals", "monitors", "tools", "inProcess", "other"];
/** The kinds the gateway waits for before it closes the old session; a monitor never ends by itself. */
const WAITED_KINDS = ["cells", "terminals", "tools", "inProcess", "other"];

function isRecord(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function record(value) {
	return isRecord(value) ? value : {};
}

function text(value) {
	return typeof value === "string" ? value : "";
}

/** A count the card can show: a whole number, never below zero. */
function count(value) {
	return Number.isInteger(value) ? Math.max(value, 0) : 0;
}

/** An ISO time the page can show, else "". */
function instant(value) {
	return Number.isNaN(Date.parse(text(value))) ? "" : value;
}

/** The names of a list of background items: the label, else a tool call's name, else the id; "" for an item with none of them. */
function names(value) {
	return (Array.isArray(value) ? value : []).filter(isRecord).map((item) => text(item.label) || text(item.name) || text(item.id));
}

/** The kinds that hold a plain new session, each once and in the card's order; an entry that is not text names none. */
function heldKinds(value) {
	const kinds = (Array.isArray(value) ? value : []).filter((kind) => typeof kind === "string").map((kind) => (HELD_KINDS.includes(kind) ? kind : "other"));
	return HELD_KINDS.filter((kind) => kinds.includes(kind));
}

/** The gateway's preview as the card needs it; `waitMinutes` is the wait cap, waitMs / 60000. */
function readPreview(data) {
	const preview = record(data);
	const carry = record(preview.carry);
	const cut = record(preview.cut);
	return {
		available: preview.available === true,
		reason: REASONS.includes(preview.reason) ? preview.reason : null,
		held: heldKinds(preview.blockers),
		requestedAt: instant(record(preview.scheduled).requestedAt),
		turnRunning: preview.turnRunning === true,
		holds: count(preview.dialogs) + count(preview.questions),
		waitMinutes: Number.isFinite(preview.waitMs) ? preview.waitMs / 60000 : 0,
		works: count(carry.works),
		decisions: count(carry.decisions),
		goal: text(record(carry.goal).objective),
		todos: (Array.isArray(carry.todos) ? carry.todos : []).filter(isRecord).length,
		children: names(carry.children),
		cut: Object.fromEntries(CUT_KINDS.map((kind) => [kind, names(cut[kind])])),
		unknown: (Array.isArray(preview.unknown) ? preview.unknown : []).filter((name) => typeof name === "string" && name !== ""),
	};
}

function line(id, key, params) {
	return { id, text: t(key, params) };
}

/** A count line: the count, then up to NAME_LIMIT names after ": ", and "…" when the line does not name every item. */
function countLine(id, key, items) {
	const shown = items.filter((name) => name !== "").slice(0, NAME_LIMIT);
	const named = shown.length === 0 ? "" : `: ${shown.join(", ")}${items.length > shown.length ? "…" : ""}`;
	return { id, text: `${t(key, { count: items.length })}${named}` };
}

function whenLines(preview, formatTime) {
	const lines = [];
	if (preview.requestedAt !== "") lines.push(line("scheduled", "force.when.scheduled", { time: formatTime(preview.requestedAt) }));
	if (preview.turnRunning) lines.push(line("turnRunning", "force.when.turnRunning"));
	if (preview.holds > 0) lines.push(line("holds", "force.when.holds", { count: preview.holds }));
	if (lines.length === 0) lines.push(line("now", "force.when.now"));
	return lines;
}

function carryLines(preview) {
	const lines = [line("recent", "force.carry.recent")];
	if (preview.works > 0) lines.push(line("works", "force.carry.works", { count: preview.works }));
	if (preview.decisions > 0) lines.push(line("decisions", "force.carry.decisions", { count: preview.decisions }));
	if (preview.goal !== "") lines.push(line("goal", "force.carry.goal", { objective: preview.goal }));
	if (preview.todos > 0) lines.push(line("todos", "force.carry.todos", { count: preview.todos }));
	if (preview.children.length > 0) lines.push(countLine("children", "force.carry.children", preview.children));
	return lines;
}

/** What stops, with the two notes about it: how long the gateway waits, and the state it could not read. */
function cutSection(preview) {
	const lines = CUT_KINDS.filter((kind) => preview.cut[kind].length > 0).map((kind) => countLine(kind, `force.cut.${kind}`, preview.cut[kind]));
	if (lines.length === 0) lines.push(line("none", "force.cut.none"));
	const notes = [];
	if (preview.waitMinutes > 0 && WAITED_KINDS.some((kind) => preview.cut[kind].length > 0)) notes.push(line("wait", "force.cut.wait", { minutes: preview.waitMinutes }));
	if (preview.unknown.length > 0) notes.push(line("unknown", "force.unknown", { items: preview.unknown.join(", ") }));
	return { id: "cut", title: t("force.cut.title"), lines, notes };
}

/**
 * The card the New session button opens for the gateway's preview (`data` of a conversation.force.preview frame) in the UI
 * language, or null when nothing holds the session: no card shows then, and the page asks its plain question. A held session
 * gives why it is held first, then what the forced change does. An unavailable preview gives only its reason and the cancel
 * button. `formatTime` turns an ISO time into the page's local time.
 */
export function forceCard(data, formatTime) {
	const preview = readPreview(data);
	const cancel = { id: "cancel", label: t("common.cancel") };
	if (!preview.available) {
		const unavailableReason = preview.reason === null ? null : t(`force.unavailable.${preview.reason}`);
		return { available: false, title: t("head.newSession"), intro: null, unavailableReason, sections: [], buttons: [cancel] };
	}
	if (preview.held.length === 0) return null;
	return {
		available: true, title: t("force.title"), intro: t("force.intro"), unavailableReason: null,
		sections: [
			{ id: "held", title: t("force.held.title"), lines: preview.held.map((kind) => line(kind, `force.held.${kind}`)), notes: [] },
			{ id: "when", title: t("force.when.title"), lines: whenLines(preview, formatTime), notes: [] },
			{ id: "carry", title: t("force.carry.title"), lines: carryLines(preview), notes: [] },
			cutSection(preview),
		],
		buttons: [{ id: "confirm", label: t("force.confirm") }, cancel],
	};
}

/**
 * The header status line for a conversation's newest session.force frame (`data` of the frame), or null when the line is
 * cleared: done, failed, or a frame this page cannot read. A waiting frame without a readable end time still says that a
 * forced change is scheduled.
 */
export function forceStatus(data, formatTime) {
	const frame = record(data);
	const until = instant(frame.waitUntil);
	if (frame.state === "waiting" && until !== "") return t("head.forceStatus.waiting", { time: formatTime(until) });
	if (frame.state === "scheduled" || frame.state === "waiting") return t("head.forceStatus.scheduled");
	return null;
}

/** Whether an error frame's `data` says that the gateway held a plain new session; the card then offers the forced change. */
export function rotationHeld(data) {
	return HELD_CODES.includes(record(data).code);
}
