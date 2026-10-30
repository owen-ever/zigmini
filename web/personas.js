// Persona screens (persona-sessions plan todo 10, design D5). Only decisions live here, with no DOM, so
// test/unit/persona-web.test.ts can exercise them: the sidebar group and header view models, the definition editor
// state (registry widgets, origin labels, raw YAML for unknown keys, the instruction body), the `persona.md` source the
// editor saves, the delete confirmation, 보관함 rows and the knowledge file list. app.js draws the screens from these.
// The gateway validates every save (src/persona/definition.ts); this module composes the source and checks what the
// editor can tell before the request.
import { formatBytes } from "./gc.js";

export const PERSONAS_PATH = "/api/personas";
export const DEFAULTS_PATH = "/api/personas/defaults";
export const TRASH_PATH = "/api/personas/trash";
export const PERSONA_MAX_BYTES = 32768;
export const DESCRIPTION_MAX = 120;
export const MEMORY_MAX_BYTES = 32768;
export const THINKING_LEVELS = Object.freeze(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
export const ORIGIN_LABELS = Object.freeze({ package: "패키지 기본값", defaults: "공통", persona: "페르소나", none: "값 없음" });
export const DEFAULT_ICON = "◎";
export const STALE_LABEL = "정의 바뀜 · 새 세션부터 적용";
export const STALE_TITLE = "정의가 바뀌었습니다. 열린 세션은 이전 정의를 씁니다. 누르면 새 세션을 시작해 바뀐 정의를 적용합니다.";
export const DELETE_HINT = "삭제하려면 페르소나 이름을 똑같이 입력하세요. 대화는 숨기고 정의와 지식은 보관함에 30일 둡니다.";
export const EMPTY_PERSONAS_LINE = "아직 페르소나가 없습니다";
export const EMPTY_TRASH_LINE = "보관함이 비었습니다";
export const EMPTY_FILES_LINE = "지식 파일이 없습니다";
export const NEW_PERSONA_BODY = "너는 이 페르소나의 역할을 맡는다. 역할과 말투, 해야 할 일과 하지 말아야 할 일을 여기에 적는다.\n";

/**
 * The gateway's field registry (src/persona/fields.ts) with the editor's labels. test/unit/persona-web.test.ts keeps
 * name, type, default, required, merge, applies, widget and forbidden equal to the gateway rows, so a new gateway field
 * fails that test until its row is added here.
 */
export const PERSONA_FIELDS = Object.freeze([
	{ name: "schema", type: "integer", default: 1, required: false, merge: "replace", applies: "gateway", widget: "number", forbidden: false, label: "스키마 버전", help: "정의 형식의 버전입니다. 지금은 1입니다." },
	{ name: "name", type: "string", default: undefined, required: true, merge: "replace", applies: "gateway", widget: "text", forbidden: false, label: "이름", help: "사이드바와 대화 머리줄에 보입니다." },
	{ name: "description", type: "string", default: undefined, required: true, merge: "replace", applies: "gateway", widget: "textarea", forbidden: false, label: "목적 한 줄", help: `120자 이하. 목록과 main의 페르소나 목록 도구에 나옵니다.` },
	{ name: "icon", type: "string", default: undefined, required: false, merge: "replace", applies: "gateway", widget: "text", forbidden: false, label: "아이콘", help: "이모지 하나." },
	{ name: "model", type: "object", default: undefined, required: false, merge: "keys", applies: "extension", widget: "model", forbidden: false, label: "모델", help: "비우면 게이트웨이의 현재 모델을 씁니다. 둘 다 채우거나 둘 다 비웁니다." },
	{ name: "model.provider", type: "string", default: undefined, required: false, merge: "replace", applies: "extension", widget: "text", forbidden: false, label: "제공자", help: "" },
	{ name: "model.modelId", type: "string", default: undefined, required: false, merge: "replace", applies: "extension", widget: "text", forbidden: false, label: "모델 ID", help: "" },
	{ name: "thinking", type: "string", default: undefined, required: false, merge: "replace", applies: "extension", widget: "select", forbidden: false, label: "사고 수준", help: "", options: THINKING_LEVELS },
	{ name: "skills", type: "strings", default: [], required: false, merge: "replace", applies: "extension", widget: "skills", forbidden: false, label: "스킬 허용 목록", help: "쉼표나 줄바꿈으로 나눕니다. 목록 밖 스킬은 이 페르소나의 / 메뉴에서 빠집니다." },
	{ name: "tools", type: "object", default: {}, required: false, merge: "keys", applies: "extension", widget: "group", forbidden: false, label: "도구", help: "" },
	{ name: "tools.web", type: "boolean", default: false, required: false, merge: "replace", applies: "extension", widget: "toggle", forbidden: false, label: "웹 리서치 (web_search, webfetch)", help: "" },
	{ name: "tools.bash", type: "boolean", default: undefined, required: false, merge: "replace", applies: "extension", widget: "toggle", forbidden: true, label: "셸 (금지)", help: "" },
	{ name: "tools.eval", type: "boolean", default: undefined, required: false, merge: "replace", applies: "extension", widget: "toggle", forbidden: true, label: "코드 실행 (금지)", help: "" },
	{ name: "notify", type: "boolean", default: false, required: false, merge: "replace", applies: "gateway", widget: "toggle", forbidden: false, label: "답이 끝나면 앱 알림", help: "" },
	{ name: "rules", type: "object", default: {}, required: false, merge: "keys", applies: "extension", widget: "group", forbidden: false, label: "규칙", help: "" },
	{ name: "rules.gateway", type: "boolean", default: true, required: false, merge: "replace", applies: "extension", widget: "toggle", forbidden: false, label: "게이트웨이 규칙 붙이기", help: "" },
	{ name: "rules.install", type: "boolean", default: true, required: false, merge: "replace", applies: "extension", widget: "toggle", forbidden: false, label: "설치 규칙(rules.md) 붙이기", help: "" },
	{ name: "memory", type: "object", default: {}, required: false, merge: "keys", applies: "extension", widget: "group", forbidden: false, label: "장기 메모", help: "" },
	{ name: "memory.maxBytes", type: "integer", default: 8192, required: false, merge: "replace", applies: "extension", widget: "number", forbidden: false, label: "MEMORY.md 상한 (바이트)", help: "0부터 32768까지.", min: 0, max: MEMORY_MAX_BYTES },
]);

const FRONTMATTER = /^---\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m;

function isObject(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function fieldAt(fields, name) {
	let value = fields;
	for (const key of name.split(".")) {
		if (!isObject(value) || !Object.hasOwn(value, key)) return undefined;
		value = value[key];
	}
	return value;
}

function setPath(target, keys, value) {
	const [head, ...rest] = keys;
	if (rest.length === 0) {
		if (value === undefined) delete target[head];
		else target[head] = value;
		return;
	}
	if (value === undefined) {
		if (!isObject(target[head])) return;
		setPath(target[head], rest, value);
		if (Object.keys(target[head]).length === 0) delete target[head];
		return;
	}
	if (!isObject(target[head])) target[head] = {};
	setPath(target[head], rest, value);
}

export function fieldByName(name) {
	return PERSONA_FIELDS.find((field) => field.name === name) ?? null;
}

/** Top-level registry keys, in registry order (a group's children share their group's key). */
export function topLevelKeys() {
	const keys = [];
	for (const field of PERSONA_FIELDS) {
		const top = field.name.split(".")[0];
		if (!keys.includes(top)) keys.push(top);
	}
	return keys;
}

// ---- YAML subset: what persona.md frontmatter uses (block maps and sequences, flow maps and sequences, plain, quoted
// and block scalars, comments). Anything else throws, and the editor then keeps that entry's text as it is.

const QUOTE_OPENER = /^(?:|.*[\s:,\[{-])$/;
const FLOW_START = /^[\[{]/;

function stripComment(line) {
	let quote = null;
	for (let i = 0; i < line.length; i++) {
		const ch = line[i];
		if (quote) {
			if (ch === "\\" && quote === '"') i++;
			else if (ch === "'" && quote === "'" && line[i + 1] === "'") i++;
			else if (ch === quote) quote = null;
			continue;
		}
		if ((ch === '"' || ch === "'") && QUOTE_OPENER.test(line.slice(0, i))) quote = ch;
		else if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).trimEnd();
	}
	return line.trimEnd();
}

function indentOf(line) {
	return line.length - line.trimStart().length;
}

function closingQuote(text, start, quote) {
	for (let i = start + 1; i < text.length; i++) {
		if (quote === '"' && text[i] === "\\") {
			i++;
			continue;
		}
		if (text[i] === quote) {
			if (quote === "'" && text[i + 1] === "'") {
				i++;
				continue;
			}
			return i;
		}
	}
	throw new Error("unterminated quote");
}

function parseQuoted(text) {
	if (text[0] === '"') return JSON.parse(text);
	return text.slice(1, -1).replace(/''/g, "'");
}

function parseFlow(text) {
	let i = 0;
	const ws = () => {
		while (i < text.length && /\s/.test(text[i])) i++;
	};
	const scalarToken = (key) => {
		ws();
		const ch = text[i];
		if (ch === '"' || ch === "'") {
			const end = closingQuote(text, i, ch);
			const value = parseQuoted(text.slice(i, end + 1));
			i = end + 1;
			return value;
		}
		const start = i;
		while (i < text.length) {
			const c = text[i];
			if (c === "," || c === "]" || c === "}") break;
			if (c === ":" && (i + 1 >= text.length || /[\s,\]}]/.test(text[i + 1]))) break;
			i++;
		}
		const raw = text.slice(start, i).trim();
		if (key) return raw;
		return parsePlain(raw);
	};
	const value = () => {
		ws();
		const ch = text[i];
		if (ch === "[") {
			i++;
			const out = [];
			ws();
			if (text[i] === "]") {
				i++;
				return out;
			}
			for (;;) {
				out.push(value());
				ws();
				if (text[i] === ",") {
					i++;
					ws();
					if (text[i] === "]") {
						i++;
						return out;
					}
					continue;
				}
				if (text[i] === "]") {
					i++;
					return out;
				}
				throw new Error("flow sequence");
			}
		}
		if (ch === "{") {
			i++;
			const out = {};
			ws();
			if (text[i] === "}") {
				i++;
				return out;
			}
			for (;;) {
				const key = String(scalarToken(true));
				ws();
				if (text[i] !== ":") throw new Error("flow map key");
				i++;
				out[key] = value();
				ws();
				if (text[i] === ",") {
					i++;
					ws();
					if (text[i] === "}") {
						i++;
						return out;
					}
					continue;
				}
				if (text[i] === "}") {
					i++;
					return out;
				}
				throw new Error("flow map");
			}
		}
		return scalarToken(false);
	};
	const result = value();
	ws();
	if (i !== text.length) throw new Error("trailing text");
	return result;
}

function parsePlain(raw) {
	const t = raw.trim();
	if (t === "" || t === "~" || /^null$/i.test(t)) return null;
	if (/^true$/i.test(t)) return true;
	if (/^false$/i.test(t)) return false;
	if (/^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)(?:[eE][-+]?[0-9]+)?$/.test(t)) return Number(t);
	if (t[0] === '"' || t[0] === "'") {
		if (closingQuote(t, 0, t[0]) !== t.length - 1) throw new Error("text after quote");
		return parseQuoted(t);
	}
	if (FLOW_START.test(t)) return parseFlow(t);
	if (/^[&*!|>@`%]/.test(t)) throw new Error("unsupported scalar");
	return t;
}

function flowBalanced(text) {
	let depth = 0;
	let quote = null;
	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (quote) {
			if (ch === "\\" && quote === '"') i++;
			else if (ch === "'" && quote === "'" && text[i + 1] === "'") i++;
			else if (ch === quote) quote = null;
			continue;
		}
		if (ch === '"' || ch === "'") quote = ch;
		else if (ch === "[" || ch === "{") depth++;
		else if (ch === "]" || ch === "}") depth--;
	}
	return depth <= 0 && quote === null;
}

function parseBlockScalar(lines, i, indent, header) {
	const style = header[0];
	const chomp = header.includes("-") ? "strip" : header.includes("+") ? "keep" : "clip";
	const collected = [];
	let inner = null;
	while (i < lines.length) {
		const line = lines[i];
		if (line.trim() === "") {
			collected.push("");
			i++;
			continue;
		}
		if (indentOf(line) <= indent) break;
		inner ??= indentOf(line);
		if (indentOf(line) < inner) throw new Error("block scalar indentation");
		collected.push(line.slice(inner));
		i++;
	}
	while (collected.length && collected.at(-1) === "") collected.pop();
	let text;
	if (style === "|") text = collected.join("\n");
	else {
		text = "";
		for (const [index, piece] of collected.entries()) {
			if (piece === "") text += "\n";
			else text += (index > 0 && collected[index - 1] !== "" ? " " : "") + piece;
		}
	}
	if (chomp !== "strip" && collected.length) text += "\n";
	return [text, i];
}

function parseMap(lines, i, indent) {
	const out = {};
	while (i < lines.length) {
		if (lines[i].trim() === "") {
			i++;
			continue;
		}
		const ind = indentOf(lines[i]);
		if (ind < indent) break;
		if (ind > indent) throw new Error("mapping indentation");
		const line = lines[i].trim();
		if (line === "-" || line.startsWith("- ")) throw new Error("sequence in mapping");
		const match = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#][^:]*?)\s*:(?:\s+(.*))?$/.exec(line);
		if (!match) throw new Error("expected key");
		const key = match[1][0] === '"' || match[1][0] === "'" ? parseQuoted(match[1]) : match[1];
		let rest = match[2] ?? "";
		i++;
		if (rest.trim() === "") {
			const [value, next] = parseNode(lines, i, indent + 1);
			out[key] = value;
			i = next;
		} else if (/^[|>]/.test(rest.trim())) {
			const [value, next] = parseBlockScalar(lines, i, indent, rest.trim());
			out[key] = value;
			i = next;
		} else {
			while (!flowBalanced(rest) && i < lines.length && (lines[i].trim() === "" || indentOf(lines[i]) > indent)) rest += ` ${lines[i++].trim()}`;
			out[key] = parsePlain(rest);
		}
	}
	return [out, i];
}

function parseSeq(lines, i, indent) {
	const out = [];
	while (i < lines.length) {
		if (lines[i].trim() === "") {
			i++;
			continue;
		}
		const ind = indentOf(lines[i]);
		if (ind < indent) break;
		if (ind > indent) throw new Error("sequence indentation");
		const line = lines[i].trim();
		if (!(line === "-" || line.startsWith("- "))) throw new Error("expected sequence item");
		const rest = line === "-" ? "" : line.slice(2);
		if (rest.trim() === "") {
			const [value, next] = parseNode(lines, i + 1, indent + 1);
			out.push(value);
			i = next;
		} else if (/^[^\s"'#\[{][^:]*?\s*:(?:\s|$)/.test(rest) || rest === "-" || rest.startsWith("- ")) {
			// "- key: value" and "- - item": the item is a collection whose first entry sits on the dash line.
			lines[i] = " ".repeat(indent + 2) + rest;
			const [value, next] = parseNode(lines, i, indent + 2);
			out.push(value);
			i = next;
		} else {
			out.push(parsePlain(rest));
			i++;
		}
	}
	return [out, i];
}

function parseNode(lines, i, minIndent) {
	while (i < lines.length && lines[i].trim() === "") i++;
	if (i >= lines.length) return [null, i];
	const indent = indentOf(lines[i]);
	if (indent < minIndent) return [null, i];
	const first = lines[i].trim();
	if (first === "-" || first.startsWith("- ")) return parseSeq(lines, i, indent);
	if (/^[\[{"']/.test(first)) {
		let text = first;
		let next = i + 1;
		while (next < lines.length && (lines[next].trim() === "" || indentOf(lines[next]) >= minIndent)) text += ` ${lines[next++].trim()}`;
		return [parsePlain(text), next];
	}
	return parseMap(lines, i, indent);
}

/** Parses the YAML subset persona.md frontmatter uses; throws for anything outside it. */
export function parseYaml(text) {
	const lines = text.replace(/\r\n/g, "\n").split("\n").map(stripComment);
	let i = 0;
	while (i < lines.length && lines[i].trim() === "") i++;
	if (i >= lines.length) return null;
	if (indentOf(lines[i]) !== 0) throw new Error("root indentation");
	const rootIsScalar = /^[\[{"']/.test(lines[i]) || (!/:(\s|$)/.test(lines[i]) && lines[i] !== "-" && !lines[i].startsWith("- "));
	const [value, next] = rootIsScalar ? [parsePlain(lines.slice(i).join(" ")), lines.length] : parseNode(lines, i, 0);
	for (let j = next; j < lines.length; j++) if (lines[j].trim() !== "") throw new Error("trailing text");
	return value;
}

const PLAIN_UNSAFE = /^[-?:,\[\]{}#&*!|>'"%@`\s]|[\[\]{},]|:\s|\s#|:$|[\u0000-\u001f\u007f]|\s$/;
const PLAIN_RESERVED = /^(?:true|false|null|~|yes|no|on|off|y|n|\.inf|-\.inf|\.nan)$/i;
const PLAIN_NUMERIC = /^[-+]?(?:0x[0-9a-f]+|0o[0-7]+|(?:0|[1-9][0-9_]*)(?:\.[0-9_]*)?(?:[eE][-+]?[0-9]+)?|\.[0-9]+(?:[eE][-+]?[0-9]+)?)$/i;

export function emitScalar(value) {
	if (value === null || value === undefined) return "null";
	if (typeof value === "boolean") return String(value);
	if (typeof value === "number") return Number.isFinite(value) ? String(value) : "null";
	const text = String(value);
	if (text === "" || PLAIN_UNSAFE.test(text) || PLAIN_RESERVED.test(text) || PLAIN_NUMERIC.test(text)) return JSON.stringify(text);
	return text;
}

function isScalar(value) {
	return !Array.isArray(value) && !isObject(value);
}

function emitMapEntries(value, indent) {
	const pad = " ".repeat(indent);
	return Object.keys(value).map((key) => `${pad}${emitScalar(key)}:${emitValue(value[key], indent + 2)}`).join("");
}

function emitSeqItems(value, indent) {
	const pad = " ".repeat(indent);
	return value.map((item) => {
		if (isScalar(item) || item.length === 0 || (Array.isArray(item) && item.every(isScalar))) return `${pad}-${emitValue(item, indent + 2)}`;
		if (Array.isArray(item)) return `${pad}-\n${emitSeqItems(item, indent + 2)}`;
		if (Object.keys(item).length === 0) return `${pad}- {}\n`;
		return `${pad}- ${emitMapEntries(item, indent + 2).slice(indent + 2)}`;
	}).join("");
}

function emitValue(value, indent) {
	if (Array.isArray(value)) {
		if (value.length === 0) return " []\n";
		if (value.every(isScalar)) return ` [${value.map((item) => emitScalar(item)).join(", ")}]\n`;
		return `\n${emitSeqItems(value, indent)}`;
	}
	if (isObject(value)) return Object.keys(value).length === 0 ? " {}\n" : `\n${emitMapEntries(value, indent)}`;
	return ` ${emitScalar(value)}\n`;
}

/** One top-level frontmatter entry (block style for objects, flow style for lists), ending with a newline. */
export function emitEntry(key, value) {
	return `${emitScalar(key)}:${emitValue(value, 2)}`;
}

/**
 * Splits persona.md into the comment lines before the first key, the top-level frontmatter entries (each `key` with its
 * exact text, `null` when the line is not `key:`) and the instruction body. `ok` is false without a frontmatter block.
 */
export function splitSource(source) {
	const match = FRONTMATTER.exec(source);
	if (!match || match.index !== 0) return { ok: false, preamble: "", entries: [], body: source };
	const lines = match[1].split("\n");
	if (lines.at(-1) === "") lines.pop();
	const entries = [];
	let preamble = "";
	for (const line of lines) {
		if (/^[^\s#]/.test(line)) {
			const key = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s"'#:\[\]{},&*!|>%@`?-][^:]*?)\s*:(?:\s|$)/.exec(line);
			entries.push({ key: key ? (key[1][0] === '"' || key[1][0] === "'" ? parseQuoted(key[1]) : key[1]) : null, raw: `${line}\n` });
		} else if (entries.length === 0) preamble += `${line}\n`;
		else entries.at(-1).raw += `${line}\n`;
	}
	return { ok: true, preamble, entries, body: source.slice(match[0].length) };
}

/** The editor's state for one definition: `kind` is "new", "persona" or "defaults"; `detail` is the gateway's answer. */
export function editorState(detail, kind = "persona") {
	const split = splitSource(detail?.source ?? "");
	const known = topLevelKeys();
	const own = {};
	const rawByKey = {};
	const unparsed = new Set();
	let unknownRaw = "";
	for (const entry of split.entries) {
		if (entry.key !== null && known.includes(entry.key)) {
			rawByKey[entry.key] = entry.raw;
			try {
				const parsed = parseYaml(entry.raw);
				if (!isObject(parsed) || !Object.hasOwn(parsed, entry.key)) throw new Error("entry");
				own[entry.key] = parsed[entry.key];
			} catch {
				unparsed.add(entry.key);
			}
		} else unknownRaw += entry.raw;
	}
	const inherited = kind === "persona" && isObject(detail?.fields) ? detail.fields : packageDefaults();
	return {
		kind, id: kind === "persona" ? detail?.id ?? null : null, name: kind === "persona" ? detail?.name ?? null : null,
		convId: kind === "persona" ? detail?.convId ?? null : null, stale: kind === "persona" && detail?.stale === true,
		own, rawByKey, touched: new Set(), unparsed, unknownRaw, unknownTouched: false, preamble: split.preamble,
		body: split.ok ? split.body : kind === "new" ? NEW_PERSONA_BODY : split.body, bodyTouched: false,
		inherited, origins: kind === "persona" && isObject(detail?.origins) ? detail.origins : {}, dirty: false,
	};
}

/** The registry's package defaults as nested fields (the values every persona has before defaults.md and persona.md). */
export function packageDefaults() {
	const fields = {};
	for (const field of PERSONA_FIELDS) if (field.default !== undefined) setPath(fields, field.name.split("."), structuredClone(field.default));
	return fields;
}

/** The rows the editor draws, in registry order: a `group` row before its children and a `field` row per leaf. */
export function editorRows(state) {
	const rows = [];
	for (const field of PERSONA_FIELDS) {
		if (field.forbidden) continue;
		if (state.kind === "defaults" && field.required) continue;
		const top = field.name.split(".")[0];
		if (field.widget === "group" || field.widget === "model") {
			rows.push({ kind: "group", name: field.name, label: field.label, help: field.help });
			continue;
		}
		const ownValue = fieldAt(state.own, field.name);
		const own = ownValue !== undefined;
		const inheritedValue = state.kind === "persona" ? fieldAt(state.inherited, field.name) : field.default;
		const value = own ? ownValue : inheritedValue;
		let origin;
		if (own) origin = state.kind === "defaults" ? "defaults" : "persona";
		else if (state.kind === "persona") origin = state.origins[field.name] ?? (value === undefined ? "none" : "package");
		else origin = field.default === undefined ? "none" : "package";
		rows.push({
			kind: "field", name: field.name, label: field.label, help: field.help, widget: field.widget, type: field.type, required: field.required,
			value: value === undefined ? null : value, own, origin, originLabel: ORIGIN_LABELS[origin],
			clearable: own && !field.required,
			unparsed: state.unparsed.has(top) && !state.touched.has(top),
			...(field.options ? { options: field.options } : {}), ...(field.min !== undefined ? { min: field.min } : {}), ...(field.max !== undefined ? { max: field.max } : {}),
		});
	}
	return rows;
}

/** The value a widget's input means for its field; `undefined` clears an optional override; `{ error }` refuses it. */
export function widgetValue(field, input) {
	if (field.widget === "toggle") return { value: Boolean(input) };
	const text = typeof input === "string" ? input : input === null || input === undefined ? "" : String(input);
	if (field.widget === "number") {
		if (text.trim() === "") return field.required ? { error: `${field.label}: 값이 필요합니다` } : { value: undefined };
		const number = Number(text.trim());
		if (!Number.isSafeInteger(number)) return { error: `${field.label}: 정수를 입력하세요` };
		if (field.min !== undefined && number < field.min || field.max !== undefined && number > field.max) return { error: `${field.label}: ${field.min ?? ""}부터 ${field.max ?? ""}까지` };
		return { value: number };
	}
	if (field.widget === "skills") {
		const items = [...new Set(text.split(/[\n,]+/).map((item) => item.trim()).filter(Boolean))];
		return { value: items };
	}
	if (field.widget === "select") {
		if (text === "") return { value: undefined };
		if (field.options && !field.options.includes(text)) return { error: `${field.label}: ${field.options.join(", ")} 중 하나` };
	}
	if (field.required) return { value: text };
	return { value: text.trim() === "" ? undefined : text };
}

/** A new state with the field set (`undefined` removes the override and empties parents); never changes `state`. */
export function setField(state, name, value) {
	const own = structuredClone(state.own);
	setPath(own, name.split("."), value === undefined ? undefined : structuredClone(value));
	const touched = new Set(state.touched);
	touched.add(name.split(".")[0]);
	return { ...state, own, touched, dirty: true };
}

export function clearField(state, name) {
	return setField(state, name, undefined);
}

export function setBody(state, body) {
	return { ...state, body, bodyTouched: true, dirty: true };
}

export function setUnknownRaw(state, unknownRaw) {
	return { ...state, unknownRaw, unknownTouched: true, dirty: true };
}

/** The persona.md text the editor saves: untouched entries keep their exact text, touched ones are emitted anew. */
export function composeSource(state) {
	let header = state.preamble ?? "";
	for (const key of topLevelKeys()) {
		if (!state.touched.has(key) && state.rawByKey[key] !== undefined) {
			header += state.rawByKey[key];
			continue;
		}
		const value = state.own[key];
		if (value !== undefined) header += emitEntry(key, value);
	}
	const extra = state.unknownRaw.replace(/\s+$/, "");
	if (extra) header += `${extra}\n`;
	return `---\n${header}---\n${state.body}`;
}

function characters(text) {
	return [...text].length;
}

/** What the editor can tell before the gateway validates: required fields, lengths, ranges, the model pair, the size. */
export function validateEditor(state) {
	const errors = [];
	const own = state.own;
	if (state.kind !== "defaults") {
		if (typeof own.name !== "string" || !own.name.trim()) errors.push({ name: "name", message: "이름을 입력하세요" });
		if (typeof own.description !== "string" || !own.description.trim()) errors.push({ name: "description", message: "목적 한 줄을 입력하세요" });
	} else {
		if (own.name !== undefined) errors.push({ name: "name", message: "공통 기본값에는 이름을 둘 수 없습니다" });
		if (own.description !== undefined) errors.push({ name: "description", message: "공통 기본값에는 목적 한 줄을 둘 수 없습니다" });
	}
	if (typeof own.description === "string" && characters(own.description) > DESCRIPTION_MAX) errors.push({ name: "description", message: `목적 한 줄은 ${DESCRIPTION_MAX}자 이하입니다 (지금 ${characters(own.description)}자)` });
	const maxBytes = fieldAt(own, "memory.maxBytes");
	if (maxBytes !== undefined && (!Number.isSafeInteger(maxBytes) || maxBytes < 0 || maxBytes > MEMORY_MAX_BYTES)) errors.push({ name: "memory.maxBytes", message: `MEMORY.md 상한은 0부터 ${MEMORY_MAX_BYTES}까지입니다` });
	if (own.schema !== undefined && own.schema !== 1) errors.push({ name: "schema", message: "스키마 버전은 1입니다" });
	if (own.thinking !== undefined && !THINKING_LEVELS.includes(own.thinking)) errors.push({ name: "thinking", message: `사고 수준은 ${THINKING_LEVELS.join(", ")} 중 하나입니다` });
	if (own.model !== undefined) {
		const provider = fieldAt(own, "model.provider");
		const modelId = fieldAt(own, "model.modelId");
		if (typeof provider !== "string" || !provider.trim() || typeof modelId !== "string" || !modelId.trim()) errors.push({ name: "model", message: "모델은 제공자와 모델 ID를 둘 다 채우거나 둘 다 비웁니다" });
	}
	for (const name of ["tools.bash", "tools.eval"]) if (fieldAt(own, name) !== undefined) errors.push({ name, message: `${name}은(는) 쓸 수 없습니다` });
	const bytes = new TextEncoder().encode(composeSource(state)).length;
	if (bytes > PERSONA_MAX_BYTES) errors.push({ name: "file", message: `정의가 ${PERSONA_MAX_BYTES}바이트를 넘습니다 (지금 ${bytes}바이트)` });
	return errors;
}

/** The request that saves the editor: POST for a new persona, PUT for an existing one or the defaults. */
export function saveRequest(state) {
	const body = JSON.stringify({ source: composeSource(state) });
	const headers = { "content-type": "application/json" };
	if (state.kind === "defaults") return { method: "PUT", path: DEFAULTS_PATH, headers, body };
	if (state.kind === "new" || !state.id) return { method: "POST", path: PERSONAS_PATH, headers, body };
	return { method: "PUT", path: `${PERSONAS_PATH}/${encodeURIComponent(state.id)}`, headers, body };
}

/** The delete button works only when the typed name is exactly the persona's current name (the gateway checks the same). */
export function deleteEnabled(typed, name) {
	return typeof name === "string" && name !== "" && typed === name;
}

export function deleteRequest(id, name) {
	return { method: "POST", path: `${PERSONAS_PATH}/${encodeURIComponent(id)}/delete`, headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) };
}

export function cloneRequest(id) {
	return { method: "POST", path: `${PERSONAS_PATH}/${encodeURIComponent(id)}/clone` };
}

export function restoreRequest(entry) {
	return { method: "POST", path: `${TRASH_PATH}/${encodeURIComponent(entry)}/restore` };
}

export function filesPath(id) {
	return `${PERSONAS_PATH}/${encodeURIComponent(id)}/files`;
}

export function sourceUploadPath(id) {
	return `${PERSONAS_PATH}/${encodeURIComponent(id)}/source`;
}

const ERROR_LINES = Object.freeze({
	name_mismatch: "이름이 다릅니다. 페르소나 이름을 똑같이 입력하세요",
	persona_busy: "진행 중인 턴이나 열린 질문이 있어 지금은 할 수 없습니다. 끝난 뒤 다시 시도하세요",
	persona_not_found: "페르소나를 찾지 못했습니다",
	invalid_persona_definition: "정의가 올바르지 않습니다",
	invalid_request: "요청이 올바르지 않습니다",
	too_large: "파일이 너무 큽니다",
	missing_file: "올릴 파일을 고르세요",
	invalid_filename: "파일 이름을 쓸 수 없습니다",
	file_exists: "같은 이름의 파일이 이미 있습니다",
	exists: "같은 ID의 페르소나가 이미 있어 되살리지 못했습니다",
	invalid_trash_entry: "보관함 항목이 올바르지 않습니다",
	forbidden: "이 기기에서는 쓸 수 없습니다",
	method_not_allowed: "허용되지 않는 요청입니다",
});

/** The Korean line for a gateway refusal (`{ error, field? }` with its HTTP status). */
export function errorLine(body, status) {
	const code = typeof body?.error === "string" ? body.error : null;
	const base = (code && ERROR_LINES[code]) ?? (code ? `요청이 거절됐습니다 (${code})` : `요청이 거절됐습니다 (HTTP ${status})`);
	return typeof body?.field === "string" && body.field ? `${base}: ${body.field}` : base;
}

/** `persona.updated` from the gateway: a summary upserts the persona (and brings its conversation back after a restore); `hidden` removes both. */
export function applyPersonaUpdate(personas, conversations, data, now = Date.now()) {
	if (!isObject(data) || typeof data.id !== "string") return { personas, conversations, removedConv: null, restoredConv: null };
	if (data.hidden === true) {
		const convId = typeof data.convId === "string" ? data.convId : personas.find((p) => p.id === data.id)?.convId ?? null;
		return {
			personas: personas.filter((p) => p.id !== data.id),
			conversations: conversations.filter((c) => c.id !== convId && c.personaId !== data.id),
			removedConv: convId, restoredConv: null,
		};
	}
	const summary = { ...data };
	const next = personas.some((p) => p.id === data.id) ? personas.map((p) => (p.id === data.id ? { ...p, ...summary } : p)) : [...personas, summary];
	let restoredConv = null;
	let convs = conversations;
	if (typeof data.convId === "string") {
		if (!conversations.some((c) => c.id === data.convId)) {
			convs = [...conversations, { id: data.convId, title: String(data.name ?? data.id), threadId: null, createdAt: new Date(now).toISOString(), personaId: data.id }];
			restoredConv = data.convId;
		} else if (typeof data.name === "string") convs = conversations.map((c) => (c.id === data.convId && c.title !== data.name ? { ...c, title: data.name } : c));
	}
	return { personas: next, conversations: convs, removedConv: null, restoredConv };
}

/** `persona.applied` of a conversation: the new session carries `sha`; the badge stays only while the definition differs. */
export function applyPersonaApplied(personas, convId, data) {
	const sha = typeof data?.sha === "string" ? data.sha : null;
	if (!sha) return personas;
	return personas.map((p) => (p.convId === convId ? { ...p, stale: p.definitionSha !== sha } : p));
}

/** The conversations the 대화 list shows: every conversation without a persona. */
export function mainConversations(conversations) {
	return conversations.filter((c) => !c.personaId);
}

export function personaInitial(name) {
	const text = String(name ?? "").trim();
	return text ? [...text][0] : DEFAULT_ICON;
}

/** The sidebar group's rows, in conversation order: icon (or the name's first letter), name, running dot, stale and pending. */
export function sidebarItems(conversations, personas, view) {
	const items = [];
	for (const conv of conversations) {
		if (!conv.personaId) continue;
		const persona = personas.find((p) => p.id === conv.personaId) ?? null;
		const name = persona?.name ?? conv.title;
		items.push({
			convId: conv.id, personaId: conv.personaId, name, description: persona?.description ?? "",
			icon: typeof persona?.icon === "string" && persona.icon.trim() ? persona.icon.trim() : personaInitial(name),
			active: conv.id === view.current, running: view.running.has(conv.id) || view.busy(conv.id) === true,
			pending: (view.pending.get(conv.id) ?? 0) > 0, stale: persona?.stale === true,
		});
	}
	return items;
}

/** The chat header for the open conversation: the persona name, its stale badge and the edit button, or nothing for main. */
export function headerView(conv, personas) {
	if (!conv?.personaId) return { persona: false, icon: "", name: "", stale: false, personaId: null };
	const persona = personas.find((p) => p.id === conv.personaId) ?? null;
	const name = persona?.name ?? conv.title;
	return {
		persona: true, personaId: conv.personaId, name,
		icon: typeof persona?.icon === "string" && persona.icon.trim() ? persona.icon.trim() : personaInitial(name),
		stale: persona?.stale === true,
	};
}

/** 보관함 rows: the entry name carries the persona id and the UTC time it was deleted. */
export function trashRows(entries) {
	if (!Array.isArray(entries)) return [];
	return entries.map((entry) => {
		const match = /^([a-f0-9]{8})-(.+)$/.exec(String(entry.entry ?? ""));
		const deletedAt = match && !Number.isNaN(Date.parse(match[2])) ? new Date(match[2]).toISOString() : null;
		return { entry: String(entry.entry ?? ""), id: match?.[1] ?? null, name: String(entry.name ?? ""), description: String(entry.description ?? ""), icon: typeof entry.icon === "string" && entry.icon ? entry.icon : personaInitial(entry.name), deletedAt };
	});
}

/** Knowledge file rows, folders first within each folder, with a size label; `source/` files are the ones the web uploads. */
export function fileRows(entries) {
	if (!Array.isArray(entries)) return [];
	const rows = entries.filter((e) => typeof e?.path === "string").map((e) => ({
		path: e.path, type: e.type === "directory" ? "directory" : "file", size: typeof e.size === "number" ? e.size : 0,
		depth: e.path.split("/").length - 1, name: e.path.slice(e.path.lastIndexOf("/") + 1),
		label: e.type === "directory" ? "폴더" : formatBytes(typeof e.size === "number" ? e.size : null),
		source: e.path === "source" || e.path.startsWith("source/"),
	}));
	return rows.sort((a, b) => a.path.localeCompare(b.path, "ko"));
}
