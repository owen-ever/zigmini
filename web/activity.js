// Current conversation activity from the gateway: DTO validation, socket connection generation and revision gating.
// Pure: no DOM, no WebSocket. Rendering and transport live in app.js; state.running and #interrupt never read this.

const STATES = new Set(["busy", "idle", "unknown"]);

function record(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function reset(activity) {
	activity.generation += 1;
	activity.snapshotSeen = false;
	activity.byConv.clear();
	return activity.generation;
}

export function createActivity() {
	return { generation: 0, snapshotSeen: false, byConv: new Map() };
}

/** Protocol boundary: a malformed entry is ignored, never mapped onto chat state; unknown keys stay compatible. */
export function parseActivity(value) {
	if (!record(value)) return null;
	const { main, works, state, rev } = value;
	if (typeof main !== "boolean" || !STATES.has(state)) return null;
	if (!Number.isInteger(works) || works < 0 || !Number.isInteger(rev) || rev < 0) return null;
	return { main, works, state, rev };
}

/** A new socket connection; the returned generation is what its callbacks must carry. */
export function beginGeneration(activity) {
	return reset(activity);
}

/** Loss of the current connection clears display activity; a replaced socket's close changes nothing. */
export function endGeneration(activity, generation) {
	if (generation !== activity.generation) return false;
	reset(activity);
	return true;
}

/** The first snapshot of a generation replaces every entry and the revision baseline (a new gateway process may restart rev). */
export function applyActivitySnapshot(activity, generation, data) {
	if (generation !== activity.generation || activity.snapshotSeen || !record(data) || !record(data.activity)) return false;
	activity.byConv.clear();
	for (const [conv, value] of Object.entries(data.activity)) {
		const parsed = parseActivity(value);
		if (parsed) activity.byConv.set(conv, parsed);
	}
	activity.snapshotSeen = true;
	return true;
}

/** After the handshake only a same-conversation event with a strictly larger revision is applied. */
export function applyActivityEvent(activity, generation, conv, data) {
	if (generation !== activity.generation || !activity.snapshotSeen || typeof conv !== "string") return false;
	const next = parseActivity(data);
	if (!next) return false;
	const current = activity.byConv.get(conv);
	if (current && next.rev <= current.rev) return false;
	activity.byConv.set(conv, next);
	return true;
}

export function activityFor(activity, conv) {
	return activity.byConv.get(conv) ?? null;
}

export function isBusy(activity, conv) {
	return activityFor(activity, conv)?.state === "busy";
}

/** Absent or unknown: the gateway has not confirmed this conversation's work state on this connection. */
export function isUnknown(activity, conv) {
	const current = activityFor(activity, conv);
	return current === null || current.state === "unknown";
}
