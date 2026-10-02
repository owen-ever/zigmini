// What the gateway is working on (state.snapshot `workStatus` + `work.status` frames): DTO validation, socket generation
// and revision gating, the view and the hub diagram drawn inside the sidebar region above the profile block.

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
 * What to show: "unavailable" before this connection's baseline (or from an older gateway), "empty" when the gateway
 * knows nothing. The main session is the publisher; every other item is a node, at most MAX_VISIBLE in gateway order
 * (running first), with the rest counted in `overflow`. `caption` is the most recently changed node (the publisher when there is none).
 */
export function workStatusView(status, conversationTitles, now) {
	const base = { publisher: null, rows: [], overflow: 0, running: 0, done: 0, caption: null };
	if (!status.current) return { ...base, mode: "unavailable" };
	const items = status.current.items;
	if (items.length === 0) return { ...base, mode: "empty" };
	const row = (item) => ({
		key: `${item.kind}:${item.id}`,
		id: item.id,
		kind: item.kind,
		kindLabel: KIND_LABELS[item.kind],
		title: item.title,
		state: item.state,
		stateLabel: STATE_LABELS[item.state],
		owner: item.kind === "work" ? conversationTitles.get(item.conv) ?? item.conv : null,
		updatedAt: item.updatedAt,
		when: relativeTime(item.updatedAt, now),
	});
	const publisher = items.find((item) => item.kind === "session" && item.id === "main") ?? items.find((item) => item.kind === "session") ?? null;
	const nodes = items.filter((item) => item !== publisher);
	const latest = (nodes.length > 0 ? nodes : items).reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a));
	return {
		mode: "list",
		publisher: publisher ? row(publisher) : null,
		rows: nodes.slice(0, MAX_VISIBLE).map(row),
		overflow: Math.max(0, nodes.length - MAX_VISIBLE),
		running: items.filter((item) => item.state === "running").length,
		done: items.filter((item) => item.state === "completed").length,
		caption: row(latest),
	};
}

/** The text under the diagram: the state of the region, or the latest change. */
export function captionText(view) {
	if (view.mode === "unavailable") return "작업 상태를 확인하는 중입니다.";
	if (view.mode === "empty" || (view.rows.length === 0 && view.running === 0)) return "지금 하고 있는 작업이 없습니다.";
	return `${view.caption.title} · ${view.caption.stateLabel} · ${view.caption.when}`;
}

// ---- The hub diagram: one fixed drawing as wide as the sidebar region, so nothing is ever placed outside it. ----

export const GRAPH = { width: 224, height: 206, chipW: 84, chipH: 26, rowGap: 32, top: 46 };
const HUES = ["#a3acff", "#f0b232", "#4fd18b", "#00a8fc", "#dbdee1"];

function hueOf(id) {
	let h = 0;
	for (const ch of id) h = (h * 31 + ch.codePointAt(0)) >>> 0;
	return HUES[h % HUES.length];
}

/** Shortens [text] to about [units] wide: a Hangul/CJK glyph counts 1, anything else ~0.58. */
export function fitLabel(text, units) {
	let used = 0;
	let out = "";
	for (const ch of text) {
		const w = /[\u1100-\u11ff\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch) ? 1 : 0.58;
		if (used + w > units) return `${out.trimEnd()}…`;
		used += w;
		out += ch;
	}
	return out;
}

/** The hub sits at the drawing's centre under the publisher; node chips alternate left/right, rows centred on the hub. */
export function graphLayout(view) {
	const { width, chipW, chipH, rowGap, top } = GRAPH;
	const rows = Math.max(1, Math.ceil(view.rows.length / 2));
	const maxRows = Math.ceil(MAX_VISIBLE / 2);
	const hub = { x: width / 2, y: top + ((maxRows - 1) * rowGap) / 2 + chipH / 2, r: 21 };
	const firstRowY = hub.y - chipH / 2 - ((rows - 1) * rowGap) / 2;
	const publisher = { x: width / 2 - 46, y: 2, w: 92, h: 28 };
	const nodes = view.rows.map((row, i) => {
		const left = i % 2 === 0;
		const x = left ? 0 : width - chipW;
		const y = firstRowY + Math.floor(i / 2) * rowGap;
		const ex = left ? x + chipW : x;
		const ey = y + chipH / 2;
		const angle = Math.atan2(ey - hub.y, ex - hub.x);
		const sx = hub.x + hub.r * Math.cos(angle);
		const sy = hub.y + hub.r * Math.sin(angle);
		const mx = (sx + ex) / 2;
		return {
			...row,
			x, y, w: chipW, h: chipH,
			label: fitLabel(row.title, 6.2),
			hue: hueOf(row.id),
			anchor: { x: sx, y: sy },
			link: `M${sx.toFixed(1)} ${sy.toFixed(1)} C${mx.toFixed(1)} ${sy.toFixed(1)} ${mx.toFixed(1)} ${ey.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
		};
	});
	const feed = `M${hub.x} ${publisher.y + publisher.h} L${hub.x} ${(hub.y - hub.r - 5).toFixed(1)}`;
	return { ...GRAPH, hub, publisher, nodes, feed };
}

const SVG = "http://www.w3.org/2000/svg";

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
function brackets(x, y, w, h, c = 5) {
	return `M${x} ${y + c}V${y}H${x + c} M${x + w - c} ${y}H${x + w}V${y + c} M${x + w} ${y + h - c}V${y + h}H${x + w - c} M${x + c} ${y + h}H${x}V${y + h - c}`;
}

function hud(label, value, kind) {
	const box = el("span", `ws-hud-box ws-hud-${kind}`);
	box.append(el("b", "ws-hud-num", String(value)), el("span", "ws-hud-label", label));
	return box;
}

/**
 * Draws [view] into the region's parts and returns this render's node signatures (state + time per key). A node whose
 * signature differs from [previous] gets a packet along its link and a pulse, unless [motion] is off.
 */
export function renderWorkStatus(parts, view, previous, motion) {
	const { hud: hudEl, graph, caption, more, list } = parts;
	const layout = graphLayout(view);
	hudEl.replaceChildren(hud("진행 중", view.running, "run"), hud("완료", view.done, "done"));
	const root = svg("svg", { viewBox: `0 0 ${layout.width} ${layout.height}`, class: `ws-svg ws-mode-${view.mode}`, "aria-hidden": "true", focusable: "false" });
	const links = svg("g", { class: "ws-links" });
	const nodes = svg("g", { class: "ws-nodes" });
	root.append(links, nodes);

	const pub = layout.publisher;
	links.append(svg("path", { d: layout.feed, class: "ws-link ws-feed" }));
	const pubG = svg("g", { class: `ws-pub ws-${view.publisher?.state ?? "unknown"}` });
	pubG.append(svg("rect", { x: pub.x, y: pub.y, width: pub.w, height: pub.h, rx: 5, class: "ws-pub-box" }));
	for (let i = 0; i < 9; i++) {
		pubG.append(svg("circle", { cx: pub.x + 8 + (i % 3) * 4.5, cy: pub.y + 9 + Math.floor(i / 3) * 5, r: 1.2, class: i % 4 === 0 ? "ws-grid-on" : "ws-grid" }));
	}
	pubG.append(svg("text", { x: pub.x + 24, y: pub.y + 12, class: "ws-pub-name" }, "MAIN"));
	pubG.append(svg("text", { x: pub.x + 24, y: pub.y + 23, class: "ws-pub-state" }, view.publisher?.stateLabel ?? "확인 중"));
	nodes.append(pubG);

	const { hub } = layout;
	const hubG = svg("g", { class: `ws-hub${view.running > 0 ? " ws-live" : ""}` });
	hubG.append(svg("circle", { cx: hub.x, cy: hub.y, r: hub.r + 5, class: "ws-hub-ring" }));
	hubG.append(svg("circle", { cx: hub.x, cy: hub.y, r: hub.r, class: "ws-hub-core" }));
	hubG.append(svg("text", { x: hub.x, y: hub.y, class: "ws-hub-name" }, "ZIG"));
	hubG.append(svg("text", { x: hub.x, y: hub.y + 9, class: "ws-hub-sub" }, "gateway"));
	nodes.append(hubG);

	const signatures = new Map();
	const changed = [];
	for (const node of layout.nodes) {
		links.append(svg("path", { d: node.link, class: `ws-link ws-${node.state}`, style: `--hue:${node.hue}` }));
		hubG.append(svg("circle", { cx: node.anchor.x.toFixed(1), cy: node.anchor.y.toFixed(1), r: 2.4, class: "ws-port", style: `--hue:${node.hue}` }));
		const g = svg("g", { class: `ws-node ws-${node.state}`, style: `--hue:${node.hue}`, "data-key": node.key });
		g.append(svg("rect", { x: node.x + 0.5, y: node.y + 0.5, width: node.w - 1, height: node.h - 1, rx: 3, class: "ws-node-box" }));
		g.append(svg("path", { d: brackets(node.x + 0.5, node.y + 0.5, node.w - 1, node.h - 1), class: "ws-node-frame" }));
		g.append(svg("circle", { cx: node.x + 8, cy: node.y + 9, r: 2.6, class: "ws-node-dot" }));
		g.append(svg("text", { x: node.x + 14, y: node.y + 12, class: "ws-node-label" }, node.label));
		g.append(svg("text", { x: node.x + 8, y: node.y + 22, class: "ws-node-state" }, node.stateLabel));
		nodes.append(g);
		const signature = `${node.state}|${node.updatedAt}`;
		signatures.set(node.key, signature);
		if (previous.has(node.key) && previous.get(node.key) !== signature) changed.push({ path: node.link, hue: node.hue, g });
	}
	if (view.publisher) {
		const signature = `${view.publisher.state}|${view.publisher.updatedAt}`;
		signatures.set(view.publisher.key, signature);
		if (previous.has(view.publisher.key) && previous.get(view.publisher.key) !== signature) changed.push({ path: layout.feed, hue: "#dbdee1", g: pubG });
	}
	graph.replaceChildren(root);
	if (motion) {
		for (const { path, hue, g } of changed) {
			g.classList.add("ws-pulse");
			const packet = svg("rect", { x: -3.5, y: -2.5, width: 7, height: 5, rx: 1, class: "ws-packet", style: `--hue:${hue}` });
			const move = svg("animateMotion", { dur: "0.9s", path, fill: "freeze", begin: "indefinite" });
			packet.append(move);
			root.append(packet);
			move.addEventListener("endEvent", () => packet.remove(), { once: true });
			move.beginElement();
		}
	}

	const text = captionText(view);
	caption.textContent = text;
	caption.title = text;
	more.hidden = view.overflow === 0;
	more.textContent = view.overflow > 0 ? `+${view.overflow}` : "";
	more.title = view.overflow > 0 ? `${view.overflow}개 더 있음` : "";
	const rows = [view.publisher, ...view.rows].filter(Boolean);
	list.replaceChildren(...rows.map((row) => el("li", "", `${row.kindLabel} ${row.title}: ${row.stateLabel}, ${row.when}${row.owner ? ` (${row.owner})` : ""}`)));
	if (view.overflow > 0) list.append(el("li", "", `${view.overflow}개 더 있음`));
	return signatures;
}
