import dict from "./i18n/diagram.js";
import { registerStrings, t } from "./i18n.js";

registerStrings(dict);

// Diagram input is data only. Markdown recognition stays at the actual lexer boundary.
const BODY_LIMIT = 16_384;
const ID = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

function keys(value, required, optional = []) {
	return value !== null && typeof value === "object" && !Array.isArray(value)
		&& required.every((key) => Object.hasOwn(value, key))
		&& Object.keys(value).every((key) => required.includes(key) || optional.includes(key));
}

function plain(value, limit) {
	return typeof value === "string" && value.trim().length > 0
		&& [...value].length <= limit && !CONTROL.test(value);
}

export function parseDiagram(body) {
	if (body.length > BODY_LIMIT) return null;
	let value;
	try {
		value = JSON.parse(body);
	} catch (error) {
		if (error instanceof SyntaxError) return null;
		throw error;
	}
	if (!keys(value, ["version", "nodes", "edges"], ["title"]) || value.version !== 1) return null;
	if (Object.hasOwn(value, "title") && !plain(value.title, 80)) return null;
	if (!Array.isArray(value.nodes) || value.nodes.length < 1 || value.nodes.length > 16) return null;
	if (!Array.isArray(value.edges) || value.edges.length > 24) return null;
	const ids = new Set();
	for (const node of value.nodes) {
		if (!keys(node, ["id", "label"]) || typeof node.id !== "string" || !ID.test(node.id)
			|| ids.has(node.id) || !plain(node.label, 48)) return null;
		ids.add(node.id);
	}
	const seen = new Set();
	for (const edge of value.edges) {
		if (!keys(edge, ["from", "to"]) || !ids.has(edge.from) || !ids.has(edge.to)
			|| edge.from === edge.to) return null;
		const pair = `${edge.from}:${edge.to}`;
		if (seen.has(pair)) return null;
		seen.add(pair);
	}
	if (diagramLevels(value) === null) return null;
	return value;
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
		const diagram = fence ? parseDiagram(fence[1]) : null;
		if (!diagram) {
			ordinary.push(token);
			continue;
		}
		flush();
		parts.push({ diagram, source });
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

export function createDiagram(doc, diagram, source) {
	const figure = element(doc, "figure", "chat-diagram");
	const title = diagram.title ?? t("diagram.title.default");
	figure.append(element(doc, "figcaption", "diagram-title", title));
	const viewport = element(doc, "div", "diagram-viewport");
	viewport.tabIndex = 0;
	viewport.setAttribute("role", "region");
	viewport.setAttribute("aria-label", t("diagram.region", { title }));
	const stage = element(doc, "div", "diagram-stage");
	const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
	svg.setAttribute("class", "diagram-edges");
	svg.setAttribute("aria-hidden", "true");
	svg.setAttribute("focusable", "false");
	stage.append(svg);
	const nodes = new Map();
	const depths = new Map();
	const levels = diagramLevels(diagram);
	for (const [row, level] of levels.entries()) {
		for (const [column, node] of level.entries()) {
			const label = element(doc, "div", "diagram-node", node.label);
			label.style.gridRow = String(row + 1);
			label.style.gridColumn = String(column + 1);
			stage.append(label);
			nodes.set(node.id, label);
			depths.set(node.id, row);
		}
	}
	viewport.append(stage);
	const relationships = element(doc, "ul", "sr-only");
	const labels = new Map(diagram.nodes.map((node) => [node.id, node.label]));
	for (const edge of diagram.edges) {
		relationships.append(element(doc, "li", "", `${labels.get(edge.from)} → ${labels.get(edge.to)}`));
	}
	const details = element(doc, "details", "diagram-source");
	details.append(element(doc, "summary", "", t("diagram.source")));
	const pre = element(doc, "pre");
	pre.append(element(doc, "code", "", source));
	details.append(pre);
	figure.append(viewport, relationships, details);

	// Measure native text boxes, not estimated glyph widths. Text zoom/font changes
	// resize the stage; scrolling does not change the stage-relative coordinates.
	const observer = new ResizeObserver(() => {
		if (!stage.isConnected) {
			observer.disconnect();
			return;
		}
		const bounds = stage.getBoundingClientRect();
		svg.setAttribute("width", String(bounds.width));
		svg.setAttribute("height", String(bounds.height));
		svg.replaceChildren();
		const boxes = new Map([...nodes].map(([id, node]) => [id, node.getBoundingClientRect()]));
		const rowBottoms = new Map();
		let right = 0;
		for (const [id, box] of boxes) {
			const row = depths.get(id);
			rowBottoms.set(row, Math.max(rowBottoms.get(row) ?? 0, box.bottom - bounds.top));
			right = Math.max(right, box.right - bounds.left);
		}
		const gutter = right + 12;
		for (const edge of diagram.edges) {
			const from = boxes.get(edge.from);
			const to = boxes.get(edge.to);
			const x1 = from.left + from.width / 2 - bounds.left;
			const y1 = from.bottom - bounds.top;
			const x2 = to.left + to.width / 2 - bounds.left;
			const y2 = to.top - bounds.top;
			const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
			// Long edges travel outside all node boxes, entering/leaving in row gaps.
			const mid = rowBottoms.get(depths.get(edge.from)) + 24;
			const skips = depths.get(edge.to) > depths.get(edge.from) + 1;
			const route = skips ? `V${mid} H${gutter} V${y2 - 24} H${x2}` : `V${mid} H${x2}`;
			path.setAttribute("d", `M${x1},${y1} ${route} V${y2} m-4,-6 l4,6 l4,-6`);
			svg.append(path);
		}
	});
	observer.observe(stage);
	return { element: figure, dispose: () => observer.disconnect() };
}

const mounted = new WeakMap();

export function renderDiagramMarkdown(el, text, markdown, purify) {
	const previous = mounted.get(el) ?? [];
	const open = previous.map(({ element: figure }) => figure.querySelector("details").open);
	for (const view of previous) view.dispose();
	el.replaceChildren();
	const views = [];
	for (const part of diagramParts(text, markdown)) {
		if ("html" in part) {
			el.insertAdjacentHTML("beforeend", purify.sanitize(part.html));
		} else {
			const view = createDiagram(el.ownerDocument, part.diagram, part.source);
			view.element.querySelector("details").open = open[views.length] ?? false;
			el.append(view.element);
			views.push(view);
		}
	}
	mounted.set(el, views);
}
