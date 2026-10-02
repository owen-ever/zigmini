// What the gateway is working on (state.snapshot `workStatus` + `work.status` frames): DTO validation, socket generation
// and revision gating, and the list the sidebar and the status pane show. Rendering takes plain view data only.

export const MAX_VISIBLE = 9;

export const STATE_LABELS = {
	running: "진행 중",
	waiting_input: "입력 대기",
	waiting: "대기 중",
	unknown: "확인 중",
	idle: "쉬는 중",
	completed: "완료",
	failed: "실패",
	cancelled: "취소됨",
};
const SESSION_STATES = new Set(["running", "idle", "unknown"]);
const WORK_STATES = new Set(["running", "waiting", "waiting_input", "completed", "failed", "cancelled", "unknown"]);
const KIND_LABELS = { session: "세션", work: "작업" };

function record(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseItem(value) {
	if (!record(value)) return null;
	const { kind, id, conv, title, state, updatedAt } = value;
	if (kind !== "session" && kind !== "work") return null;
	if (!(kind === "session" ? SESSION_STATES : WORK_STATES).has(state)) return null;
	if ([id, conv, title, updatedAt].some((field) => typeof field !== "string")) return null;
	return { kind, id, conv, title, state, updatedAt };
}

/** Protocol boundary: a malformed list is rejected, a malformed entry is dropped, unknown keys stay compatible. */
export function parseWorkStatus(value) {
	if (!record(value) || !Number.isInteger(value.rev) || value.rev < 0 || !Array.isArray(value.items)) return null;
	return { rev: value.rev, items: value.items.map(parseItem).filter((item) => item !== null) };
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

/** After the baseline only a strictly newer list replaces it. */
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
	if (seconds < 60) return "방금";
	if (seconds < 3600) return `${Math.floor(seconds / 60)}분 전`;
	if (seconds < 86400) return `${Math.floor(seconds / 3600)}시간 전`;
	return `${Math.floor(seconds / 86400)}일 전`;
}

/**
 * What to show: `unavailable` before this connection's baseline (or from an older gateway), `empty` when the gateway
 * knows nothing, otherwise the first MAX_VISIBLE rows in gateway order and how many more there are.
 */
export function workStatusView(status, conversationTitles, now) {
	if (!status.current) return { mode: "unavailable", rows: [], overflow: 0, running: 0 };
	const items = status.current.items;
	if (items.length === 0) return { mode: "empty", rows: [], overflow: 0, running: 0 };
	const rows = items.slice(0, MAX_VISIBLE).map((item) => ({
		key: `${item.kind}:${item.id}`,
		kind: item.kind,
		kindLabel: KIND_LABELS[item.kind],
		title: item.title,
		state: item.state,
		stateLabel: STATE_LABELS[item.state],
		owner: item.kind === "work" ? conversationTitles.get(item.conv) ?? item.conv : null,
		updatedAt: item.updatedAt,
		when: relativeTime(item.updatedAt, now),
	}));
	return {
		mode: "list",
		rows,
		overflow: items.length - rows.length,
		running: items.filter((item) => item.state === "running").length,
	};
}

function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

export function renderWorkStatus(list, summary, view) {
	list.replaceChildren();
	summary.textContent = view.mode === "list" && view.running > 0 ? `진행 중 ${view.running}` : "";
	if (view.mode !== "list") {
		list.append(el("li", "ws-note", view.mode === "empty" ? "지금 하고 있는 작업이 없습니다." : "작업 상태를 확인하는 중입니다."));
		return;
	}
	for (const row of view.rows) {
		const item = el("li", `ws-item ws-${row.state}`);
		item.dataset.key = row.key;
		item.title = row.title;
		const body = el("div", "ws-body");
		const meta = el("div", "ws-meta");
		meta.append(el("span", `ws-chip chip-${row.state}`, row.stateLabel), el("span", "ws-kind", row.owner ? `${row.kindLabel} · ${row.owner}` : row.kindLabel));
		const time = el("time", "ws-time", row.when);
		time.dateTime = row.updatedAt;
		meta.append(time);
		body.append(el("div", "ws-title", row.title), meta);
		const dot = el("span", "ws-dot");
		dot.setAttribute("aria-hidden", "true");
		item.append(dot, body);
		list.append(item);
	}
	if (view.overflow > 0) list.append(el("li", "ws-more", `+${view.overflow}개 더 있음`));
}
