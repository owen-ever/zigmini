import dict from "./i18n/diagram.js";
import { registerStrings, t } from "./i18n.js";

registerStrings(dict);

// Diagram input is data only. Markdown recognition stays at the actual lexer boundary.
// Limits come from docs/zigmini-diagram.schema.json (test/unit/diagram-format.test.ts keeps them equal).
export const DIAGRAM_LIMITS = Object.freeze({
	body: 16_384, depth: 8, title: 80, groups: 8, groupLabel: 32,
	nodesMin: 1, nodes: 16, nodeLabel: 48, edges: 24, edgeLabel: 24,
});
const LIMIT = DIAGRAM_LIMITS;
const ID = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
const SHOWN_KEY = /^[A-Za-z0-9_-]{1,32}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const SVG = "http://www.w3.org/2000/svg";

const fail = (reason, path = "", bounds = {}) => ({ error: { reason, path, ...bounds } });
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

function plain(value, limit) {
	return value.trim().length > 0 && [...value].length <= limit && !CONTROL.test(value);
}

function text(value, path, max) {
	if (typeof value !== "string") return fail("type", path);
	return plain(value, max) ? null : fail("text", path, { max });
}

// Paths only ever show fixed field names, numbers and safe keys, never other author text.
function item(value, path, required, optional) {
	if (!isObject(value)) return fail("type", path);
	const absent = required.find((key) => !Object.hasOwn(value, key));
	if (absent !== undefined) return fail("missing", path ? `${path}.${absent}` : absent);
	const unknown = Object.keys(value).filter((key) => !required.includes(key) && !optional.includes(key)).sort()[0];
	if (unknown === undefined) return null;
	const shown = SHOWN_KEY.test(unknown) ? unknown : "?";
	return fail("key", path ? `${path}.${shown}` : shown);
}

function identifier(value, path, seen) {
	if (typeof value !== "string") return fail("type", path);
	return ID.test(value) && !seen.has(value) ? null : fail("id", path);
}

// Bound nesting before JSON.parse, as Android does; the format itself needs only three containers.
function nestingAllowed(body) {
	let depth = 0;
	let quoted = false;
	let escaped = false;
	for (const c of body) {
		if (quoted) {
			if (escaped) escaped = false;
			else if (c === "\\") escaped = true;
			else if (c === "\"") quoted = false;
		} else if (c === "\"") quoted = true;
		else if (c === "{" || c === "[") {
			if (++depth > LIMIT.depth) return false;
		} else if (c === "}" || c === "]") depth--;
	}
	return true;
}

// The first failing check wins, in the order of the shared contract
// (.omo/evidence/diagram-v2-df9b799d/spec.md), so web and Android report the same reason and path.
export function validateDiagram(body) {
	if (body.length > LIMIT.body) return fail("size");
	if (!nestingAllowed(body)) return fail("json");
	let value;
	try {
		value = JSON.parse(body);
	} catch (error) {
		if (error instanceof SyntaxError) return fail("json");
		throw error;
	}
	if (!isObject(value)) return fail("json");
	if (value.version !== 1 && value.version !== 2) return fail("version", "version");
	const v2 = value.version === 2;
	const root = item(value, "", ["version", "nodes", "edges"], v2 ? ["title", "groups"] : ["title"]);
	if (root) return root;
	if (Object.hasOwn(value, "title")) {
		const error = text(value.title, "title", LIMIT.title);
		if (error) return error;
	}
	const groups = new Set();
	if (v2 && Object.hasOwn(value, "groups")) {
		if (!Array.isArray(value.groups)) return fail("type", "groups");
		if (value.groups.length > LIMIT.groups) return fail("count", "groups", { min: 0, max: LIMIT.groups });
		for (const [index, group] of value.groups.entries()) {
			const path = `groups[${index}]`;
			const error = item(group, path, ["id", "label"], [])
				?? identifier(group.id, `${path}.id`, groups) ?? text(group.label, `${path}.label`, LIMIT.groupLabel);
			if (error) return error;
			groups.add(group.id);
		}
	}
	if (!Array.isArray(value.nodes)) return fail("type", "nodes");
	if (value.nodes.length < LIMIT.nodesMin || value.nodes.length > LIMIT.nodes) {
		return fail("count", "nodes", { min: LIMIT.nodesMin, max: LIMIT.nodes });
	}
	const ids = new Set();
	for (const [index, node] of value.nodes.entries()) {
		const path = `nodes[${index}]`;
		const error = item(node, path, ["id", "label"], v2 ? ["group", "changed"] : [])
			?? identifier(node.id, `${path}.id`, ids) ?? text(node.label, `${path}.label`, LIMIT.nodeLabel);
		if (error) return error;
		if (Object.hasOwn(node, "group")) {
			if (typeof node.group !== "string") return fail("type", `${path}.group`);
			if (!groups.has(node.group)) return fail("ref", `${path}.group`);
		}
		if (Object.hasOwn(node, "changed") && typeof node.changed !== "boolean") return fail("type", `${path}.changed`);
		ids.add(node.id);
	}
	if (!Array.isArray(value.edges)) return fail("type", "edges");
	if (value.edges.length > LIMIT.edges) return fail("count", "edges", { min: 0, max: LIMIT.edges });
	const seen = [];
	for (const [index, edge] of value.edges.entries()) {
		const path = `edges[${index}]`;
		const error = item(edge, path, ["from", "to"], v2 ? ["label", "bidirectional"] : []);
		if (error) return error;
		if (typeof edge.from !== "string") return fail("type", `${path}.from`);
		if (typeof edge.to !== "string") return fail("type", `${path}.to`);
		if (!ids.has(edge.from)) return fail("ref", `${path}.from`);
		if (!ids.has(edge.to)) return fail("ref", `${path}.to`);
		if (edge.from === edge.to) return fail("self", path);
		if (Object.hasOwn(edge, "label")) {
			const label = text(edge.label, `${path}.label`, LIMIT.edgeLabel);
			if (label) return label;
		}
		if (Object.hasOwn(edge, "bidirectional") && typeof edge.bidirectional !== "boolean") {
			return fail("type", `${path}.bidirectional`);
		}
		// A reversed pair is a loop, unless either edge already means both ways.
		const repeats = seen.some((other) => (other.from === edge.from && other.to === edge.to)
			|| (other.from === edge.to && other.to === edge.from && (other.bidirectional === true || edge.bidirectional === true)));
		if (repeats) return fail("duplicate", path);
		seen.push(edge);
	}
	if (!v2 && diagramLevels(value) === null) return fail("cycle", "edges");
	return { diagram: value };
}

export function parseDiagram(body) {
	return validateDiagram(body).diagram ?? null;
}

// Kahn traversal uses maximum parent depth, then restores input order within levels.
export function diagramLevels(diagram) {
	const depths = new Map(diagram.nodes.map((node) => [node.id, 0]));
	const incoming = new Map(diagram.nodes.map((node) => [node.id, 0]));
	const children = new Map(diagram.nodes.map((node) => [node.id, []]));
	for (const edge of diagram.edges) {
		incoming.set(edge.to, incoming.get(edge.to) + 1);
		children.get(edge.from).push(edge.to);
	}
	const queue = diagram.nodes.filter((node) => incoming.get(node.id) === 0).map((node) => node.id);
	let visited = 0;
	for (let cursor = 0; cursor < queue.length; cursor++) {
		const id = queue[cursor];
		visited++;
		for (const child of children.get(id)) {
			depths.set(child, Math.max(depths.get(child), depths.get(id) + 1));
			incoming.set(child, incoming.get(child) - 1);
			if (incoming.get(child) === 0) queue.push(child);
		}
	}
	if (visited !== diagram.nodes.length) return null;
	const levels = [];
	for (const node of diagram.nodes) {
		const depth = depths.get(node.id);
		(levels[depth] ??= []).push(node);
	}
	return levels;
}

// Graphviz-style cycle breaking: an edge into a node on the current depth-first path goes back up the flow.
// Its target ranks above its source, so the main flow keeps reading top to bottom.
function backEdges(diagram) {
	const out = new Map(diagram.nodes.map((node) => [node.id, []]));
	const indegree = new Map(diagram.nodes.map((node) => [node.id, 0]));
	diagram.edges.forEach((edge, index) => {
		out.get(edge.from).push(index);
		indegree.set(edge.to, indegree.get(edge.to) + 1);
	});
	const back = new Set();
	const state = new Map();
	const roots = [...diagram.nodes.filter((node) => indegree.get(node.id) === 0), ...diagram.nodes];
	for (const root of roots) {
		if (state.has(root.id)) continue;
		state.set(root.id, "open");
		const stack = [{ id: root.id, next: 0 }];
		while (stack.length > 0) {
			const frame = stack.at(-1);
			const index = out.get(frame.id)[frame.next++];
			if (index === undefined) {
				state.set(frame.id, "done");
				stack.pop();
				continue;
			}
			const target = diagram.edges[index].to;
			if (state.get(target) === "open") back.add(index);
			else if (!state.has(target)) {
				state.set(target, "open");
				stack.push({ id: target, next: 0 });
			}
		}
	}
	return back;
}

// Logical grid shared with Android: node and label-cell positions, group ranges and back edges.
export function diagramLayout(diagram) {
	const back = diagram.version === 2 ? backEdges(diagram) : new Set();
	const levels = diagramLevels({ ...diagram, edges: diagram.edges.filter((_, index) => !back.has(index)) });
	const level = new Map(levels.flatMap((nodes, depth) => nodes.map((node) => [node.id, depth])));
	const lane = (node) => node.group ?? "";
	const laneOf = new Map(diagram.nodes.map((node) => [node.id, lane(node)]));
	const labeled = diagram.edges.flatMap((edge, index) => typeof edge.label === "string" ? [index] : []);
	const nodeRow = [];
	const labelRow = [];
	let rows = 0;
	for (const depth of levels.keys()) {
		nodeRow[depth] = rows++;
		if (labeled.some((index) => level.get(diagram.edges[index].from) === depth)) labelRow[depth] = rows++;
	}
	const lanes = [...new Set(diagram.nodes.map(lane))];
	const cells = new Map(lanes.map((key) => [key, new Map()]));
	const place = (key, row, entry) => {
		const lists = cells.get(key);
		if (!lists.has(row)) lists.set(row, []);
		lists.get(row).push(entry);
	};
	for (const [depth, nodes] of levels.entries()) for (const node of nodes) place(lane(node), nodeRow[depth], { node: node.id });
	for (const index of labeled) {
		const from = diagram.edges[index].from;
		place(laneOf.get(from), labelRow[level.get(from)], { label: index });
	}
	const nodes = {};
	const labels = {};
	const groups = {};
	const columns = new Map();
	let start = 0;
	for (const key of lanes) {
		const lists = [...cells.get(key)];
		for (const [row, entries] of lists) {
			for (const [offset, entry] of entries.entries()) {
				if ("node" in entry) nodes[entry.node] = [row, start + offset];
				else labels[entry.label] = [row, start + offset];
			}
		}
		const width = Math.max(1, ...lists.map(([, entries]) => entries.length));
		columns.set(key, [start, start + width - 1]);
		start += width;
	}
	for (const group of diagram.groups ?? []) {
		const members = diagram.nodes.filter((node) => node.group === group.id).map((node) => nodes[node.id][0]);
		if (members.length > 0) groups[group.id] = [Math.min(...members), Math.max(...members), ...columns.get(group.id)];
	}
	return { nodes, labels, groups, back: [...back].sort((a, b) => a - b), rows, columns: start };
}

// Highlight targets only: the selected item, the nodes it joins and the edges it uses. Layout never changes.
export function diagramSelection(diagram, selection) {
	if ("node" in selection) {
		const edges = diagram.edges.flatMap((edge, index) => edge.from === selection.node || edge.to === selection.node ? [index] : []);
		const joined = new Set(edges.flatMap((index) => [diagram.edges[index].from, diagram.edges[index].to]));
		return { related: diagram.nodes.filter((node) => node.id !== selection.node && joined.has(node.id)).map((node) => node.id), edges };
	}
	const edge = diagram.edges[selection.edge];
	return { related: diagram.nodes.filter((node) => node.id === edge.from || node.id === edge.to).map((node) => node.id), edges: [selection.edge] };
}

function edgeMarks(diagram, index, back) {
	const edge = diagram.edges[index];
	return `${edge.label === undefined ? "" : ` (${edge.label})`}${edge.bidirectional ? ` ${t("diagram.mark.both")}` : ""}`
		+ `${back.has(index) ? ` ${t("diagram.mark.back")}` : ""}`;
}

function edgeName(diagram, index, back) {
	const label = new Map(diagram.nodes.map((node) => [node.id, node.label]));
	const edge = diagram.edges[index];
	return `${label.get(edge.from)} → ${label.get(edge.to)}${edgeMarks(diagram, index, back)}`;
}

function nodeName(diagram, node) {
	const group = diagram.groups?.find((item) => item.id === node.group);
	return `${node.label}${node.changed ? ` ${t("diagram.mark.changed")}` : ""}`
		+ `${group ? `, ${t("diagram.mark.group", { label: group.label })}` : ""}`;
}

// Screen-reader text for a selection; null clears it.
export function diagramAnnouncement(diagram, selection) {
	if (!selection) return t("diagram.cleared");
	const back = new Set(diagramLayout(diagram).back);
	const label = new Map(diagram.nodes.map((node) => [node.id, node.label]));
	if ("edge" in selection) {
		const edge = diagram.edges[selection.edge];
		return `${t("diagram.selected", { item: edgeName(diagram, selection.edge, back) })} `
			+ t("diagram.ends", { items: `${label.get(edge.from)}, ${label.get(edge.to)}` });
	}
	const node = diagram.nodes.find((item) => item.id === selection.node);
	const parts = [t("diagram.selected", { item: nodeName(diagram, node) })];
	const list = (end, other) => diagram.edges.flatMap((edge, index) => edge[end] === node.id
		? [`${label.get(edge[other])}${edgeMarks(diagram, index, back)}`] : []);
	const goes = list("from", "to");
	const comes = list("to", "from");
	if (goes.length > 0) parts.push(t("diagram.goesTo", { items: goes.join(", ") }));
	if (comes.length > 0) parts.push(t("diagram.comesFrom", { items: comes.join(", ") }));
	return parts.join(" ");
}

export function diagramParts(text, markdown) {
	const renderer = new markdown.Marked({
		gfm: true,
		breaks: true,
		// Let Marked handle double delimiters; leave single tildes to inline text.
		tokenizer: { del: (src) => src.startsWith("~~") ? false : undefined },
	});
	const tokens = renderer.lexer(text);
	const parts = [];
	let ordinary = [];
	// The lexer normalizes CRLF. Recover original spans for the body-size limit
	// and source view instead of validating a shorter normalized body.
	const normalized = text.replace(/\r\n?/g, "\n");
	let tokenCursor = 0;
	let originalCursor = 0;
	let normalizedCursor = 0;
	const originalOffset = (target) => {
		while (normalizedCursor < target) {
			if (text[originalCursor] === "\r" && text[originalCursor + 1] === "\n") originalCursor++;
			originalCursor++;
			normalizedCursor++;
		}
		return originalCursor;
	};
	const flush = () => {
		if (ordinary.length === 0) return;
		// The full-message lexer has already resolved inline reference links.
		parts.push({ html: renderer.parser(ordinary) });
		ordinary = [];
	};
	for (const token of tokens) {
		const start = normalized.indexOf(token.raw, tokenCursor);
		tokenCursor = start + token.raw.length;
		const from = originalOffset(start);
		const source = text.slice(from, originalOffset(tokenCursor));
		// Do not search rendered <code> elements: raw HTML is not a supported fence.
		const fence = token.type === "code" && token.lang === "zigmini-diagram"
			? /^```zigmini-diagram\r?\n([\s\S]*?)\r?\n```[ \t]*(?:\r?\n|$)$/.exec(source) : null;
		if (!fence) {
			ordinary.push(token);
			continue;
		}
		// A complete fence always gets a figure: the drawing, or a notice that says why it can't be drawn.
		flush();
		const result = validateDiagram(fence[1]);
		parts.push("diagram" in result ? { diagram: result.diagram, source } : { invalid: result.error, source });
	}
	flush();
	return parts;
}

function element(doc, tag, className, text) {
	const el = doc.createElement(tag);
	if (className) el.className = className;
	if (text !== undefined) el.textContent = text;
	return el;
}

function sourceDetails(doc, source) {
	const details = element(doc, "details", "diagram-source");
	details.append(element(doc, "summary", "", t("diagram.source")));
	const pre = element(doc, "pre");
	pre.append(element(doc, "code", "", source));
	details.append(pre);
	return details;
}

export function createDiagramNotice(doc, error, source) {
	const figure = element(doc, "figure", "chat-diagram diagram-invalid");
	figure.append(element(doc, "figcaption", "diagram-title", t("diagram.invalid.title")));
	const reason = element(doc, "p", "diagram-invalid-reason", t(`diagram.invalid.${error.reason}`, error));
	figure.append(reason, sourceDetails(doc, source));
	return { element: figure, dispose: () => {} };
}

// Version 1 keeps its original drawing: centre ports, one bend row, the right gutter for skipped levels.
function versionOneRoutes(diagram, boxes, bounds, rows) {
	const rowBottoms = new Map();
	let right = 0;
	for (const [id, box] of boxes) {
		const row = rows.get(id);
		rowBottoms.set(row, Math.max(rowBottoms.get(row) ?? 0, box.bottom - bounds.top));
		right = Math.max(right, box.right - bounds.left);
	}
	const gutter = right + 12;
	return diagram.edges.map((edge) => {
		const from = boxes.get(edge.from);
		const to = boxes.get(edge.to);
		const x1 = from.left + from.width / 2 - bounds.left;
		const y1 = from.bottom - bounds.top;
		const x2 = to.left + to.width / 2 - bounds.left;
		const y2 = to.top - bounds.top;
		// Long edges travel outside all node boxes, entering/leaving in row gaps.
		const mid = rowBottoms.get(rows.get(edge.from)) + 24;
		const skips = rows.get(edge.to) > rows.get(edge.from) + 1;
		const route = skips ? `V${mid} H${gutter} V${y2 - 24} H${x2}` : `V${mid} H${x2}`;
		return { line: `M${x1},${y1} ${route} V${y2}`, heads: [`M${x2 - 4},${y2 - 6} L${x2},${y2} L${x2 + 4},${y2 - 6}`] };
	});
}

// Version 2 drawing (spec "Drawing"): spread ports, one band per row gap shared in edge order, and a right gutter
// lane per long or returning segment, so lines never cross node or label boxes.
function versionTwoRoutes(diagram, layout, boxes, labelBoxes, bounds, grouped) {
	const rel = (box) => ({ left: box.left - bounds.left, right: box.right - bounds.left, top: box.top - bounds.top,
		bottom: box.bottom - bounds.top, width: box.width });
	const items = new Map();
	for (const [id, box] of boxes) items.set(`n:${id}`, { ...rel(box), row: layout.nodes[id][0], col: layout.nodes[id][1], centre: false });
	for (const [index, box] of labelBoxes) {
		items.set(`l:${index}`, { ...rel(box), row: layout.labels[index][0], col: layout.labels[index][1], centre: true });
	}
	const rowTop = [];
	const rowBottom = [];
	let right = 0;
	for (const entry of items.values()) {
		rowTop[entry.row] = Math.min(rowTop[entry.row] ?? Infinity, entry.top);
		rowBottom[entry.row] = Math.max(rowBottom[entry.row] ?? -Infinity, entry.bottom);
		right = Math.max(right, entry.right);
	}
	right += grouped ? 8 : 0;
	const gap = grouped ? 72 : 48;
	const segments = [];
	diagram.edges.forEach((edge, index) => {
		const ends = typeof edge.label === "string"
			? [[`n:${edge.from}`, `l:${index}`], [`l:${index}`, `n:${edge.to}`]] : [[`n:${edge.from}`, `n:${edge.to}`]];
		ends.forEach(([start, end], order) => {
			const a = items.get(start);
			const b = items.get(end);
			segments.push({ index, order, start, end, a, b, adjacent: b.row === a.row + 1 });
		});
	});
	const port = (key, list, pick) => {
		const entry = items.get(key);
		// Gutter lines run to the right edge, so they take the rightmost port and never cross a line under the item.
		const sorted = list.filter((segment) => segment[pick] === key)
			.sort((x, y) => (Number(!x.adjacent) - Number(!y.adjacent))
				|| (x[pick === "start" ? "b" : "a"].col - y[pick === "start" ? "b" : "a"].col) || (x.index - y.index));
		return new Map(sorted.map((segment, k) => [segment,
			entry.centre ? entry.left + entry.width / 2 : entry.left + entry.width * (k + 1) / (sorted.length + 1)]));
	};
	const exits = new Map();
	const entries = new Map();
	for (const key of items.keys()) {
		for (const [segment, x] of port(key, segments, "start")) exits.set(segment, x);
		for (const [segment, x] of port(key, segments, "end")) entries.set(segment, x);
	}
	const band = (row) => {
		const base = row < 0 ? rowTop[0] - gap : rowBottom[row];
		return grouped ? [base + 8, base + 32] : [base + 12, base + 36];
	};
	const pieces = new Map();
	const claim = (row, segment, side) => {
		if (!pieces.has(row)) pieces.set(row, []);
		pieces.get(row).push({ segment, side });
	};
	const gutters = segments.filter((segment) => !segment.adjacent);
	for (const segment of segments) {
		claim(segment.a.row, segment, "exit");
		if (!segment.adjacent) claim(segment.b.row - 1, segment, "entry");
	}
	const y = new Map();
	for (const [row, list] of pieces) {
		const [top, bottom] = band(row);
		list.sort((p, q) => (p.segment.index - q.segment.index) || (p.segment.order - q.segment.order)
			|| (p.side === "exit" ? -1 : 1));
		list.forEach((piece, k) => y.set(`${piece.side}:${segments.indexOf(piece.segment)}`, top + (bottom - top) * (k + 1) / (list.length + 1)));
	}
	return diagram.edges.map((edge, index) => {
		const own = segments.filter((segment) => segment.index === index);
		const line = own.map((segment) => {
			const id = segments.indexOf(segment);
			const sx = exits.get(segment);
			const ex = entries.get(segment);
			const sy = segment.a.bottom;
			const ey = segment.b.top;
			const exitY = y.get(`exit:${id}`);
			if (segment.adjacent) return `M${sx},${sy} V${exitY} H${ex} V${ey}`;
			const gx = right + 12 + 8 * gutters.indexOf(segment);
			return `M${sx},${sy} V${exitY} H${gx} V${y.get(`entry:${id}`)} H${ex} V${ey}`;
		}).join(" ");
		const first = own[0];
		const last = own.at(-1);
		const x2 = entries.get(last);
		const y2 = last.b.top;
		const heads = [`M${x2 - 4},${y2 - 6} L${x2},${y2} L${x2 + 4},${y2 - 6}`];
		if (edge.bidirectional) {
			const x1 = exits.get(first);
			const y1 = first.a.bottom;
			heads.push(`M${x1 - 4},${y1 + 6} L${x1},${y1} L${x1 + 4},${y1 + 6}`);
		}
		return { line, heads };
	});
}

export function createDiagram(doc, diagram, source, initialSelection = null) {
	const v2 = diagram.version === 2;
	const layout = diagramLayout(diagram);
	const back = new Set(layout.back);
	const grouped = Object.keys(layout.groups).length > 0;
	const figure = element(doc, "figure", "chat-diagram");
	const title = diagram.title ?? t("diagram.title.default");
	figure.append(element(doc, "figcaption", "diagram-title", title));
	const viewport = element(doc, "div", "diagram-viewport");
	viewport.tabIndex = 0;
	viewport.setAttribute("role", "region");
	viewport.setAttribute("aria-label", t("diagram.region", { title }));
	const stage = element(doc, "div", v2 ? "diagram-stage diagram-v2" : "diagram-stage");
	if (grouped) stage.classList.add("diagram-grouped");
	if (v2) {
		// Room above row 0 for a returning line or a group label, and one right gutter lane per long segment.
		const enterTop = diagram.edges.some((edge, index) => back.has(index) && layout.nodes[edge.to][0] === 0);
		const groupTop = Object.values(layout.groups).some((range) => range[0] === 0);
		stage.style.paddingTop = `${enterTop ? (grouped ? 72 : 48) : groupTop ? 32 : 0}px`;
		const longSegments = diagram.edges.reduce((sum, edge, index) => {
			const rowsOf = typeof edge.label === "string"
				? [layout.nodes[edge.from][0], layout.labels[index][0], layout.nodes[edge.to][0]]
				: [layout.nodes[edge.from][0], layout.nodes[edge.to][0]];
			return sum + rowsOf.slice(1).filter((row, k) => row !== rowsOf[k] + 1).length;
		}, 0);
		stage.style.paddingRight = `${24 + (grouped ? 8 : 0) + 8 * Math.max(0, longSegments - 1)}px`;
		// A line that leaves the last row still needs its gap band below it.
		const lastRow = layout.rows - 1;
		const leavesLast = diagram.edges.some((edge, index) => back.has(index)
			&& (typeof edge.label === "string" ? layout.labels[index][0] : layout.nodes[edge.from][0]) === lastRow);
		stage.style.paddingBottom = `${leavesLast ? (grouped ? 72 : 48) : 0}px`;
	}
	const svg = doc.createElementNS(SVG, "svg");
	svg.setAttribute("class", "diagram-edges");
	svg.setAttribute("focusable", "false");
	stage.append(svg);
	for (const group of diagram.groups ?? []) {
		const range = layout.groups[group.id];
		if (!range) continue;
		const box = element(doc, "div", "diagram-group");
		box.style.gridRow = `${range[0] + 1} / ${range[1] + 2}`;
		box.style.gridColumn = `${range[2] + 1} / ${range[3] + 2}`;
		box.setAttribute("aria-hidden", "true");
		// The name is its own grid item above the lines (the box sits below them), so a line never hides it.
		const tag = element(doc, "span", "diagram-group-label", group.label);
		tag.style.gridRow = String(range[0] + 1);
		tag.style.gridColumn = `${range[2] + 1} / ${range[3] + 2}`;
		tag.setAttribute("aria-hidden", "true");
		stage.append(box, tag);
	}
	const nodes = new Map();
	const rows = new Map();
	for (const node of diagram.nodes) {
		const [row, column] = layout.nodes[node.id];
		const label = element(doc, "div", node.changed ? "diagram-node diagram-node-changed" : "diagram-node", node.label);
		label.style.gridRow = String(row + 1);
		label.style.gridColumn = String(column + 1);
		label.tabIndex = 0;
		label.setAttribute("role", "button");
		label.setAttribute("aria-pressed", "false");
		label.setAttribute("aria-label", nodeName(diagram, node));
		label.dataset.node = node.id;
		stage.append(label);
		nodes.set(node.id, label);
		rows.set(node.id, row);
	}
	const labelCells = new Map();
	for (const [index, [row, column]] of Object.entries(layout.labels)) {
		const cell = element(doc, "div", "diagram-edge-label", diagram.edges[index].label);
		cell.style.gridRow = String(row + 1);
		cell.style.gridColumn = String(column + 1);
		cell.dataset.edge = index;
		cell.setAttribute("aria-hidden", "true");
		stage.append(cell);
		labelCells.set(Number(index), cell);
	}
	viewport.append(stage);
	const relationships = element(doc, "ul", "sr-only");
	for (const index of diagram.edges.keys()) relationships.append(element(doc, "li", "", edgeName(diagram, index, back)));
	for (const group of diagram.groups ?? []) {
		const members = diagram.nodes.filter((node) => node.group === group.id).map((node) => node.label);
		if (members.length > 0) relationships.append(element(doc, "li", "", t("diagram.list.group", { label: group.label, items: members.join(", ") })));
	}
	const changed = diagram.nodes.filter((node) => node.changed).map((node) => node.label);
	if (changed.length > 0) relationships.append(element(doc, "li", "", t("diagram.list.changed", { items: changed.join(", ") })));
	const live = element(doc, "div", "sr-only diagram-live");
	live.setAttribute("aria-live", "polite");
	figure.append(viewport, relationships, live, sourceDetails(doc, source));

	let selection = null;
	let edgeGroups = [];
	const apply = () => {
		const state = selection ? diagramSelection(diagram, selection) : null;
		const related = new Set(state?.related ?? []);
		const active = new Set(state?.edges ?? []);
		figure.classList.toggle("diagram-has-selection", state !== null);
		for (const [id, el] of nodes) {
			const selected = selection?.node === id;
			el.classList.toggle("is-selected", selected);
			el.classList.toggle("is-related", related.has(id));
			el.classList.toggle("is-dimmed", state !== null && !selected && !related.has(id));
			el.setAttribute("aria-pressed", String(selected));
		}
		const edgeState = (el, index) => {
			el.classList.toggle("is-active", active.has(index));
			el.classList.toggle("is-dimmed", state !== null && !active.has(index));
		};
		for (const [index, cell] of labelCells) edgeState(cell, index);
		edgeGroups.forEach((group, index) => {
			edgeState(group, index);
			group.lastChild.setAttribute("aria-pressed", String(selection?.edge === index));
		});
	};
	const choose = (next, announce = true) => {
		const same = next && selection && next.node === selection.node && next.edge === selection.edge;
		const value = same ? null : next;
		if (value === null && selection === null) return;
		selection = value;
		apply();
		if (announce) live.textContent = diagramAnnouncement(diagram, selection);
	};
	const target = (event) => {
		const hit = event.target.closest?.("[data-node],[data-edge]");
		if (!hit) return null;
		return hit.dataset.node !== undefined ? { node: hit.dataset.node } : { edge: Number(hit.dataset.edge) };
	};
	// Finishing a drag that selects node text must not toggle the highlight.
	const onClick = (event) => {
		if (String(doc.getSelection?.() ?? "") !== "") return;
		choose(target(event));
	};
	const onKey = (event) => {
		if (event.key === "Escape" && selection) {
			event.preventDefault();
			choose(null);
			return;
		}
		if (event.key !== "Enter" && event.key !== " ") return;
		const next = target(event);
		if (!next) return;
		event.preventDefault();
		choose(next);
	};
	viewport.addEventListener("click", onClick);
	figure.addEventListener("keydown", onKey);

	// Measure native text boxes, not estimated glyph widths. Text zoom/font changes
	// resize the stage; scrolling does not change the stage-relative coordinates.
	const observer = new ResizeObserver(() => {
		if (!stage.isConnected) {
			observer.disconnect();
			return;
		}
		const focused = edgeGroups.findIndex((group) => group.lastChild === doc.activeElement);
		const boxes = new Map([...nodes].map(([id, node]) => [id, node.getBoundingClientRect()]));
		const bounds = stage.getBoundingClientRect();
		svg.setAttribute("width", String(bounds.width));
		svg.setAttribute("height", String(bounds.height));
		const routes = v2
			? versionTwoRoutes(diagram, layout, boxes, new Map([...labelCells].map(([i, cell]) => [i, cell.getBoundingClientRect()])), bounds, grouped)
			: versionOneRoutes(diagram, boxes, bounds, rows);
		edgeGroups = routes.map(({ line, heads }, index) => {
			const group = doc.createElementNS(SVG, "g");
			group.setAttribute("class", back.has(index) ? "diagram-edge diagram-edge-back" : "diagram-edge");
			const path = doc.createElementNS(SVG, "path");
			path.setAttribute("class", "diagram-edge-line");
			path.setAttribute("d", line);
			const head = doc.createElementNS(SVG, "path");
			head.setAttribute("class", "diagram-edge-head");
			head.setAttribute("d", heads.join(" "));
			// One keyboard stop per edge: a wide transparent copy of the line.
			const hit = doc.createElementNS(SVG, "path");
			hit.setAttribute("class", "diagram-edge-hit");
			hit.setAttribute("d", line);
			hit.setAttribute("tabindex", "0");
			hit.setAttribute("role", "button");
			hit.setAttribute("aria-label", edgeName(diagram, index, back));
			hit.dataset.edge = String(index);
			group.append(path, head, hit);
			return group;
		});
		svg.replaceChildren(...edgeGroups);
		apply();
		edgeGroups[focused]?.lastChild.focus();
	});
	observer.observe(stage);
	if (initialSelection) choose(initialSelection, false);
	return {
		element: figure,
		get selection() { return selection; },
		dispose: () => {
			observer.disconnect();
			viewport.removeEventListener("click", onClick);
			figure.removeEventListener("keydown", onKey);
		},
	};
}

const mounted = new WeakMap();

// Streaming re-renders rebuild the message; keep each diagram's source foldout and selection by position.
function stillValid(diagram, selection) {
	if (!selection) return null;
	if ("node" in selection) return diagram.nodes.some((node) => node.id === selection.node) ? selection : null;
	return selection.edge < diagram.edges.length ? selection : null;
}

export function renderDiagramMarkdown(el, text, markdown, purify) {
	const previous = mounted.get(el) ?? [];
	const open = previous.map(({ element: figure }) => figure.querySelector("details").open);
	const selections = previous.map((view) => view.selection ?? null);
	for (const view of previous) view.dispose();
	el.replaceChildren();
	const views = [];
	for (const part of diagramParts(text, markdown)) {
		if ("html" in part) {
			el.insertAdjacentHTML("beforeend", purify.sanitize(part.html));
			continue;
		}
		const position = views.length;
		const view = "diagram" in part
			? createDiagram(el.ownerDocument, part.diagram, part.source, stillValid(part.diagram, selections[position]))
			: createDiagramNotice(el.ownerDocument, part.invalid, part.source);
		view.element.querySelector("details").open = open[position] ?? false;
		el.append(view.element);
		views.push(view);
	}
	mounted.set(el, views);
}
