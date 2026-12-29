// User fonts: font files the user uploads and the one the web and the app show. The files live in the gateway data directory
// (never the repo) and the folder itself is the list, so no index file can disagree with it. Reading and selecting work on
// both ports; uploading and deleting only on the trusted web port.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { removeFile, replaceFile } from "./runtime/replace-file.ts";

export const FONTS_PATH = "/api/settings/fonts";
export const FONTS_EVENT = "fonts.updated";
export const FONT_MAX_BYTES = 20 * 1024 * 1024;
export const MAX_FONTS = 10;
export const FONT_NAME_MAX = 80;
export const SELECTED_FILE = "selected";

const FONT_FILE = /^([0-9a-f]{32})\.(ttf|otf)$/;
const REQUIRED_TABLES = ["cmap", "head", "hhea", "hmtx", "maxp", "name"];
const HEAD_MAGIC = 0x5f0f3cf5;
/** Family, style, full name, typographic family and typographic style. */
const NAME_IDS = [1, 2, 4, 16, 17];

export type FontFormat = "ttf" | "otf";
export type FontError = "font_empty" | "font_too_large" | "font_type" | "font_limit";

export interface CheckedFont {
	readonly format: FontFormat;
	/** The name in the font's own name table, or null when it has no usable one. */
	readonly name: string | null;
	/** The wght axis of a variable font. */
	readonly weights: readonly [number, number] | null;
}

export interface FontInfo extends CheckedFont {
	readonly id: string;
	readonly name: string;
	readonly size: number;
}

export interface FontState {
	readonly selected: string | null;
	readonly fonts: readonly FontInfo[];
	readonly limits: { readonly maxBytes: number; readonly maxFonts: number };
}

/** Reads the parts of a font file that say what it is. The file is not trusted: nothing outside a table is read. */
export function checkFont(bytes: Uint8Array): CheckedFont | { readonly error: "font_type" } {
	const tables = tableDirectory(bytes);
	if (!tables || REQUIRED_TABLES.some((tag) => !tables.has(tag))) return { error: "font_type" };
	if (!(tables.has("glyf") && tables.has("loca")) && !tables.has("CFF ") && !tables.has("CFF2")) return { error: "font_type" };
	const head = tables.get("head")!;
	if (head.byteLength < 16 || head.getUint32(12) !== HEAD_MAGIC) return { error: "font_type" };
	const fvar = tables.get("fvar");
	const weights = fvar ? weightAxis(fvar) : null;
	return { format: tagAt(view(bytes), 0) === "OTTO" ? "otf" : "ttf", name: fontName(tables.get("name")!, weights !== null), weights };
}

function view(bytes: Uint8Array): DataView {
	return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function tagAt(data: DataView, offset: number): string {
	return String.fromCharCode(data.getUint8(offset), data.getUint8(offset + 1), data.getUint8(offset + 2), data.getUint8(offset + 3));
}

/** Every table by its tag, or null when this is no single TrueType or OpenType font or a table lies outside the file. */
function tableDirectory(bytes: Uint8Array): Map<string, DataView> | null {
	const file = view(bytes);
	if (file.byteLength < 12) return null;
	if (file.getUint32(0) !== 0x00010000 && !["OTTO", "true"].includes(tagAt(file, 0))) return null;
	const count = file.getUint16(4);
	if (12 + count * 16 > file.byteLength) return null;
	const tables = new Map<string, DataView>();
	for (let i = 0; i < count; i++) {
		const record = 12 + i * 16;
		const offset = file.getUint32(record + 8);
		const length = file.getUint32(record + 12);
		if (offset + length > file.byteLength) return null;
		tables.set(tagAt(file, record), new DataView(bytes.buffer, bytes.byteOffset + offset, length));
	}
	return tables;
}

/**
 * The full name, else the typographic family and style, else the plain family and style. A font with many weights shows its
 * family alone: its full name is that of one weight, often the thinnest.
 */
function fontName(table: DataView, manyWeights: boolean): string | null {
	if (table.byteLength < 6) return null;
	const strings = table.getUint16(4);
	// Only the first record of each name and rank is decoded, also when its text is empty, so a hostile table costs 20 strings at most.
	const found = new Map<string, string>();
	for (let i = 0; i < table.getUint16(2); i++) {
		const record = 6 + i * 12;
		if (record + 12 > table.byteLength) break;
		const platform = table.getUint16(record);
		const rank = nameRank(platform, table.getUint16(record + 2), table.getUint16(record + 4));
		const id = table.getUint16(record + 6);
		const key = `${id}:${rank}`;
		const length = table.getUint16(record + 8);
		const offset = strings + table.getUint16(record + 10);
		if (rank === null || !NAME_IDS.includes(id) || found.has(key) || offset + length > table.byteLength) continue;
		const text = new Uint8Array(table.buffer, table.byteOffset + offset, length);
		found.set(key, cleanName(new TextDecoder(platform === 1 ? "macintosh" : "utf-16be").decode(text)));
	}
	const best = (id: number) => [0, 1, 2, 3].map((rank) => found.get(`${id}:${rank}`)).find((name) => name);
	const styled = (family: number, style: number) => best(family) && cleanName(`${best(family)} ${best(style) ?? ""}`);
	const full = best(4) ?? styled(16, 17) ?? styled(1, 2) ?? null;
	return manyWeights ? best(16) ?? best(1) ?? full : full;
}

/** 0 is read first: English before other languages, then Unicode before Mac Roman. Null for text in an old regional encoding. */
function nameRank(platform: number, encoding: number, language: number): number | null {
	if (platform === 3 && [0, 1, 10].includes(encoding)) return (language & 0xff) === 0x09 ? 0 : 2;
	if (platform === 0) return language === 0 ? 0 : 2;
	if (platform === 1 && encoding === 0) return language === 0 ? 1 : 3;
	return null;
}

/** One line of visible text: no control or invisible formatting characters (they could reverse or hide the text around it). */
function cleanName(text: string): string {
	const line = text.replace(/\s+/gu, " ").replace(/[\p{Cc}\p{Cf}]/gu, "").trim();
	return [...line].slice(0, FONT_NAME_MAX).join("").trim();
}

function weightAxis(fvar: DataView): readonly [number, number] | null {
	if (fvar.byteLength < 12) return null;
	for (let i = 0; i < fvar.getUint16(8); i++) {
		const axis = fvar.getUint16(4) + i * fvar.getUint16(10);
		if (axis + 16 > fvar.byteLength) return null;
		if (tagAt(fvar, axis) !== "wght") continue;
		// 16.16 fixed point: the minimum, the default and the maximum.
		const min = Math.round(fvar.getInt32(axis + 4) / 65536);
		const max = Math.round(fvar.getInt32(axis + 12) / 65536);
		return min < max ? [min, max] : null;
	}
	return null;
}

/** The font files in [dir] and the id of the one in use. */
export class FontStore {
	private readonly dir: string;
	/** Font files already read, by file name. The name comes from the content, so an entry never goes stale. */
	private readonly known = new Map<string, FontInfo | null>();

	constructor(dir: string) {
		this.dir = dir;
	}

	state(): FontState {
		const fonts = this.list();
		const selected = this.savedSelection();
		return { selected: fonts.some((font) => font.id === selected) ? selected : null, fonts, limits: { maxBytes: FONT_MAX_BYTES, maxFonts: MAX_FONTS } };
	}

	/** An id only ever counts when it is in the list, so no other file can be named. */
	find(id: string): FontInfo | null {
		return this.list().find((font) => font.id === id) ?? null;
	}

	file(font: FontInfo): string {
		return join(this.dir, `${font.id}.${font.format}`);
	}

	add(bytes: Uint8Array): { readonly id: string; readonly created: boolean } | { readonly error: FontError } {
		if (bytes.length === 0) return { error: "font_empty" };
		if (bytes.length > FONT_MAX_BYTES) return { error: "font_too_large" };
		const checked = checkFont(bytes);
		if ("error" in checked) return checked;
		const id = createHash("sha256").update(bytes).digest("hex").slice(0, 32);
		if (this.find(id)) return { id, created: false };
		if (this.list().length >= MAX_FONTS) return { error: "font_limit" };
		// A selection left from a font file that disappeared must not come back to life: an upload selects nothing.
		if (this.savedSelection() === id) this.select(null);
		this.write(`${id}.${checked.format}`, bytes);
		return { id, created: true };
	}

	select(id: string | null): void {
		if (id === null) removeFile(join(this.dir, SELECTED_FILE));
		else this.write(SELECTED_FILE, id);
	}

	remove(font: FontInfo): void {
		if (this.savedSelection() === font.id) this.select(null);
		removeFile(this.file(font));
	}

	private write(name: string, content: Uint8Array | string): void {
		mkdirSync(this.dir, { recursive: true, mode: 0o700 });
		const file = join(this.dir, name);
		writeFileSync(`${file}.tmp`, content);
		replaceFile(`${file}.tmp`, file);
	}

	private savedSelection(): string | null {
		try { return readFileSync(join(this.dir, SELECTED_FILE), "utf8").trim(); } catch { return null; }
	}

	private list(): FontInfo[] {
		let entries;
		// No folder yet: nothing was uploaded.
		try { entries = readdirSync(this.dir, { withFileTypes: true }); } catch { return []; }
		return entries.filter((entry) => entry.isFile()).map((entry) => this.read(entry.name)).filter((font) => font !== null)
			.sort((a, b) => a.name.localeCompare(b.name, "en") || a.id.localeCompare(b.id, "en"));
	}

	private read(name: string): FontInfo | null {
		const known = this.known.get(name);
		if (known !== undefined) return known;
		const id = FONT_FILE.exec(name)?.[1];
		if (!id) return null;
		let bytes;
		// Not remembered: a file that cannot be read now may be readable the next time.
		try { bytes = readFileSync(join(this.dir, name)); } catch { return null; }
		const font = checkFont(bytes);
		const info = "error" in font || name !== `${id}.${font.format}` ? null
			: { id, name: font.name ?? id.slice(0, 8), format: font.format, size: bytes.length, weights: font.weights };
		this.known.set(name, info);
		return info;
	}
}

export interface FontsDeps {
	readonly fonts: FontStore;
	/** Called with the new state after a change that altered it. */
	readonly publish: (state: FontState) => void;
}

const ADD_STATUS: Record<FontError, number> = { font_empty: 400, font_too_large: 413, font_type: 415, font_limit: 409 };

/** FONTS_PATH (list, select, upload) and FONTS_PATH/<id> (the file, delete); null for other paths. */
export async function handleFonts(req: Request, url: URL, trusted: boolean, deps: FontsDeps): Promise<Response | null> {
	if (url.pathname !== FONTS_PATH && !url.pathname.startsWith(`${FONTS_PATH}/`)) return null;
	const { fonts } = deps;
	const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "cache-control": "no-store" } });
	const change = <T>(run: () => T): T => {
		const before = JSON.stringify(fonts.state());
		const result = run();
		const after = fonts.state();
		if (JSON.stringify(after) !== before) deps.publish(after);
		return result;
	};
	if (url.pathname === FONTS_PATH) {
		if (req.method === "GET") return json(fonts.state());
		if (req.method === "PUT") {
			const body = (await req.json().catch(() => null)) as { selected?: unknown } | null;
			const selected = body?.selected;
			if (selected !== null && typeof selected !== "string") return json({ error: "bad_selection" }, 400);
			if (selected !== null && !fonts.find(selected)) return json({ error: "font_not_found" }, 404);
			change(() => fonts.select(selected));
			return json(fonts.state());
		}
		if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
		if (!trusted) return json({ error: "forbidden" }, 403);
		// This type makes a browser ask first (CORS preflight), so another web site cannot upload.
		if (req.headers.get("content-type")?.split(";")[0]!.trim().toLowerCase() !== "application/octet-stream") return json({ error: "font_content_type" }, 415);
		if (Number(req.headers.get("content-length")) > FONT_MAX_BYTES) return json({ error: "font_too_large" }, 413);
		const bytes = new Uint8Array(await req.arrayBuffer());
		const added = change(() => fonts.add(bytes));
		if ("error" in added) return json({ error: added.error }, ADD_STATUS[added.error]);
		return json({ ...fonts.state(), added: added.id }, added.created ? 201 : 200);
	}
	if (req.method !== "GET" && req.method !== "DELETE") return json({ error: "method_not_allowed" }, 405);
	if (req.method === "DELETE" && !trusted) return json({ error: "forbidden" }, 403);
	const font = fonts.find(url.pathname.slice(FONTS_PATH.length + 1));
	if (!font) return json({ error: "font_not_found" }, 404);
	if (req.method === "DELETE") {
		change(() => fonts.remove(font));
		return json(fonts.state());
	}
	return new Response(Bun.file(fonts.file(font)), {
		headers: {
			"content-type": `font/${font.format}`,
			"x-content-type-options": "nosniff",
			"content-security-policy": "default-src 'none'; sandbox",
			"cache-control": "private, max-age=31536000, immutable",
		},
	});
}
