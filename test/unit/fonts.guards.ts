import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as FontsModule from "../../src/fonts.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for user fonts. They take the fonts module as a parameter so the mutation run can execute them
// against a mutated copy of src/. node:assert is used so a killed mutant does not fail the test. The fonts are built here:
// they hold only what the gateway reads, no letters.

export type Modules = typeof FontsModule;

type Tables = Record<string, Uint8Array>;
interface NameRecord { readonly platform: number; readonly encoding: number; readonly language: number; readonly id: number; readonly text: string | Uint8Array }

function join8(...parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
	return new Uint8Array(Buffer.concat(parts));
}

function u16(...values: number[]): Uint8Array {
	return Uint8Array.from(values.flatMap((value) => [value >>> 8 & 0xff, value & 0xff]));
}

function u32(...values: number[]): Uint8Array {
	return u16(...values.flatMap((value) => [value >>> 16, value & 0xffff]));
}

const ascii = (text: string) => new TextEncoder().encode(text);
const utf16 = (text: string) => u16(...Array.from({ length: text.length }, (_, i) => text.charCodeAt(i)));

/** A font file of [tables]; the last table ends exactly at the end of the file. */
export function sfnt(tables: Tables, tag: Uint8Array = u32(0x00010000)): Uint8Array<ArrayBuffer> {
	const entries = Object.entries(tables);
	let offset = 12 + entries.length * 16;
	const records = entries.map(([name, data]) => {
		const record = join8(ascii(name), u32(0, offset, data.length));
		offset += data.length;
		return record;
	});
	return join8(tag, u16(entries.length, 0, 0, 0), ...records, ...entries.map(([, data]) => data));
}

function nameTable(records: readonly NameRecord[], count = records.length): Uint8Array {
	const texts = records.map(({ text, platform }) => typeof text === "string" ? platform === 1 ? ascii(text) : utf16(text) : text);
	let offset = 0;
	const rows = records.map(({ platform, encoding, language, id }, i) => {
		const row = u16(platform, encoding, language, id, texts[i]!.length, offset);
		offset += texts[i]!.length;
		return row;
	});
	return join8(u16(0, count, 6 + records.length * 12), ...rows, ...texts);
}

const windows = (id: number, text: string, language = 0x0409, encoding = 1): NameRecord => ({ platform: 3, encoding, language, id, text });
const mac = (id: number, text: string | Uint8Array, language = 0, encoding = 0): NameRecord => ({ platform: 1, encoding, language, id, text });
const unicode = (id: number, text: string, language = 0): NameRecord => ({ platform: 0, encoding: 3, language, id, text });

const HEAD = join8(new Uint8Array(12), u32(0x5f0f3cf5));
/** The tables of the smallest accepted font, in the order of the file. */
function tables(name: Uint8Array = nameTable([windows(4, "Test Font")]), more: Tables = {}): Tables {
	return { cmap: u16(1), glyf: u16(2), head: HEAD, hhea: u16(3), hmtx: u16(4), loca: u16(5), maxp: u16(6), ...more, name };
}

export function font(name: string, more: Tables = {}): Uint8Array<ArrayBuffer> {
	return sfnt(tables(nameTable([windows(4, name)]), more));
}

function without(from: Tables, ...tags: string[]): Tables {
	return Object.fromEntries(Object.entries(from).filter(([tag]) => !tags.includes(tag)));
}

const fixed = (value: number) => u32(Math.round(value * 65536) >>> 0);
const axis = (tag: string, min: number, max: number) => join8(ascii(tag), fixed(min), fixed(min), fixed(max), u16(0, 256));
const fvar = (count: number, ...axes: Uint8Array[]) => join8(u16(1, 0, 16, 2, count, 20, 0, 0), ...axes);

const NOT_A_FONT = { error: "font_type" } as const;
const LIMITS = { maxBytes: 20971520, maxFonts: 10 };

function withDir(run: (m: Modules, dir: string) => void | Promise<void>) {
	return async (m: Modules) => {
		const root = mkdtempSync(join(tmpdir(), "zgw-fonts-"));
		try {
			await run(m, join(root, "fonts"));
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	};
}

const URL_FONTS = "http://gw/api/settings/fonts";
const BINARY = { "content-type": "application/octet-stream" };

function api(m: Modules, dir: string) {
	const fonts = new m.FontStore(dir);
	const events: unknown[] = [];
	const call = async (method: string, init: { body?: BodyInit; headers?: Record<string, string>; trusted?: boolean; path?: string } = {}) => {
		const req = new Request(`${URL_FONTS}${init.path ?? ""}`, { method, body: init.body, headers: init.headers });
		const res = await m.handleFonts(req, new URL(req.url), init.trusted ?? true, { fonts, publish: (state) => void events.push(state) });
		ok(res, "a response");
		return res;
	};
	const json = async (...args: Parameters<typeof call>): Promise<[number, unknown]> => {
		const res = await call(...args);
		strictEqual(res.headers.get("cache-control"), "no-store");
		return [res.status, await res.json()];
	};
	const upload = (body: Uint8Array<ArrayBuffer>) => json("POST", { body, headers: BINARY });
	return { fonts, events, call, json, upload };
}

/** The id of a font the store took. */
function addTo(store: InstanceType<Modules["FontStore"]>, bytes: Uint8Array): string {
	const added = store.add(bytes);
	ok("id" in added, JSON.stringify(added));
	return added.id;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-font-is-told-by-its-first-bytes-and-its-tables", run: (m) => {
		const plain = { format: "ttf", name: "Test Font", weights: null };
		deepStrictEqual(m.checkFont(sfnt(tables())), plain);
		deepStrictEqual(m.checkFont(sfnt(tables(), ascii("true"))), plain);
		const cff = without(tables(), "glyf", "loca");
		deepStrictEqual(m.checkFont(sfnt({ "CFF ": u16(1), ...cff }, ascii("OTTO"))), { ...plain, format: "otf" });
		deepStrictEqual(m.checkFont(sfnt({ CFF2: u16(1), ...cff }, ascii("OTTO"))), { ...plain, format: "otf" });
		for (const tag of ["ttcf", "wOFF", "wOF2", "typ1"]) deepStrictEqual(m.checkFont(sfnt(tables(), ascii(tag))), NOT_A_FONT, tag);
		for (const tag of ["cmap", "head", "hhea", "hmtx", "maxp", "name", "glyf", "loca"]) deepStrictEqual(m.checkFont(sfnt(without(tables(), tag))), NOT_A_FONT, tag);
		deepStrictEqual(m.checkFont(sfnt(cff)), NOT_A_FONT);
	} },
	{ name: "the-head-table-must-carry-its-magic-number", run: (m) => {
		deepStrictEqual(m.checkFont(sfnt({ ...tables(), head: HEAD.subarray(0, 15) })), NOT_A_FONT);
		deepStrictEqual(m.checkFont(sfnt({ ...tables(), head: new Uint8Array(54) })), NOT_A_FONT);
	} },
	{ name: "a-cut-file-or-a-table-outside-the-file-is-refused", run: (m) => {
		const whole = sfnt(tables());
		for (let length = 0; length < whole.length; length++) deepStrictEqual(m.checkFont(whole.slice(0, length)), NOT_A_FONT, `${length} bytes`);
		const huge = whole.slice();
		huge.set(u32(0xffffffff, 0xffffffff), 12 + 8);
		deepStrictEqual(m.checkFont(huge), NOT_A_FONT);
		const many = whole.slice();
		many.set(u16(0xffff), 4);
		deepStrictEqual(m.checkFont(many), NOT_A_FONT);
	} },
	{ name: "a-table-directory-may-end-the-file", run: (m) => {
		// Every table lies inside the directory. The magic number of head is the checksum field of the first record.
		const tags = ["cmap", "glyf", "head", "hhea", "hmtx", "loca", "maxp", "name"];
		const rows = tags.map((tag, i) => join8(ascii(tag), u32(i === 0 ? 0x5f0f3cf5 : 0, tag === "head" ? 4 : 0, tag === "head" ? 16 : 0)));
		deepStrictEqual(m.checkFont(join8(u32(0x00010000), u16(tags.length, 0, 0, 0), ...rows)), { format: "ttf", name: null, weights: null });
	} },
	{ name: "bytes-in-the-middle-of-a-buffer-are-read-from-their-own-start", run: (m) => {
		const whole = font("Offset", { fvar: fvar(1, axis("wght", 100, 900)) });
		const inside = join8(new Uint8Array(7), whole, new Uint8Array(5)).subarray(7, 7 + whole.length);
		deepStrictEqual(m.checkFont(inside), { format: "ttf", name: "Offset", weights: [100, 900] });
	} },
	{ name: "the-name-is-the-full-name-then-the-typographic-then-the-plain-family-and-style", run: (m) => {
		const name = (...records: NameRecord[]) => nameOf(m, nameTable(records));
		const all = [windows(1, "Plain"), windows(2, "Bold"), windows(16, "Typo"), windows(17, "Heavy"), windows(4, "Full")];
		strictEqual(name(...all), "Full");
		strictEqual(name(...all.slice(0, 4)), "Typo Heavy");
		strictEqual(name(...all.slice(0, 2)), "Plain Bold");
		strictEqual(name(windows(1, "Plain")), "Plain");
		strictEqual(name(windows(16, "Typo"), windows(1, "Plain")), "Typo");
		strictEqual(name(windows(2, "Bold"), windows(3, "Unique"), windows(5, "Version 1")), null);
		strictEqual(name(windows(4, "  "), windows(1, "Plain")), "Plain");
		strictEqual(name(), null);
	} },
	{ name: "a-variable-font-shows-its-family-not-the-name-of-its-first-weight", run: (m) => {
		const name = (more: Tables, ...records: NameRecord[]) => {
			const checked = m.checkFont(sfnt(tables(nameTable(records), more)));
			ok("name" in checked);
			return checked.name;
		};
		const variable = { fvar: fvar(1, axis("wght", 100, 900)) };
		const thin = [windows(1, "Sans Thin"), windows(2, "Regular"), windows(4, "Sans Thin"), windows(16, "Sans"), windows(17, "Thin")];
		strictEqual(name(variable, ...thin), "Sans");
		strictEqual(name({}, ...thin), "Sans Thin");
		strictEqual(name(variable, windows(1, "Sans"), windows(4, "Sans Regular")), "Sans");
		strictEqual(name(variable, windows(4, "Only Full")), "Only Full");
		strictEqual(name({ fvar: fvar(1, axis("wdth", 75, 125)) }, ...thin), "Sans Thin");
	} },
	{ name: "english-comes-before-other-languages-and-unicode-before-mac-roman", run: (m) => {
		const name = (...records: NameRecord[]) => nameOf(m, nameTable(records));
		const korean = windows(4, "나눔고딕", 0x0412);
		strictEqual(name(korean, windows(4, "Nanum Gothic")), "Nanum Gothic");
		strictEqual(name(korean, windows(4, "British", 0x0809)), "British");
		strictEqual(name(mac(4, "Mac"), windows(4, "Windows")), "Windows");
		strictEqual(name(mac(4, "Mac"), unicode(4, "Unicode")), "Unicode");
		strictEqual(name(korean, mac(4, "Mac")), "Mac");
		strictEqual(name(mac(4, "Mac French", 1), korean), "나눔고딕");
		strictEqual(name(mac(4, "Mac French", 1), unicode(4, "Unicode other", 5)), "Unicode other");
		strictEqual(name(korean), "나눔고딕");
		strictEqual(name(mac(4, "Mac French", 1)), "Mac French");
		strictEqual(name(windows(4, "First"), windows(4, "Second")), "First");
	} },
	{ name: "text-is-decoded-by-its-platform-and-old-regional-encodings-are-skipped", run: (m) => {
		const name = (...records: NameRecord[]) => nameOf(m, nameTable(records));
		strictEqual(name(mac(4, Uint8Array.of(0x43, 0x61, 0x66, 0x8e))), "Café");
		for (const encoding of [0, 1, 10]) strictEqual(name(windows(4, "Unicode", 0x0409, encoding)), "Unicode");
		for (const encoding of [2, 5, 11]) strictEqual(name(windows(4, "Regional", 0x0409, encoding)), null);
		strictEqual(name(mac(4, "Mac Korean", 0, 3)), null);
		strictEqual(name({ platform: 2, encoding: 0, language: 0, id: 4, text: "Old" }), null);
	} },
	{ name: "a-name-is-one-visible-line-of-at-most-80-characters", run: (m) => {
		const name = (text: string) => nameOf(m, nameTable([windows(4, text)]));
		strictEqual(m.FONT_NAME_MAX, 80);
		strictEqual(name("  A \t\n B\u0000\u0007C  "), "A BC");
		strictEqual(name("\u202eevil\u2066 name\u200b"), "evil name");
		strictEqual(name("\u202e\u0000"), null);
		strictEqual(name("x".repeat(80)), "x".repeat(80));
		strictEqual(name("x".repeat(81)), "x".repeat(80));
		strictEqual(name("😀".repeat(81)), "😀".repeat(80));
	} },
	{ name: "a-broken-name-table-gives-no-name", run: (m) => {
		for (let length = 0; length < 18; length++) strictEqual(nameOf(m, nameTable([windows(4, "Cut")]).slice(0, length)), null, `${length} bytes`);
		// The string ends outside the table: that record is skipped, the next one is read.
		const cut = nameTable([windows(1, "Plain"), windows(4, "Cut")]);
		strictEqual(nameOf(m, cut.slice(0, cut.length - 1)), "Plain");
		strictEqual(nameOf(m, nameTable([windows(4, "Few records")], 0xffff)), "Few records");
		strictEqual(nameOf(m, nameTable([windows(1, "Counted"), windows(4, "Not counted")], 1)), "Counted");
		// The only record ends the table; its text is the first field of the table.
		strictEqual(nameOf(m, u16(0x0041, 1, 0, 3, 1, 0x0409, 4, 2, 0)), "A");
	} },
	{ name: "a-hostile-name-table-decodes-20-strings-at-most", run: (m) => {
		// As many records as a table can hold, all with an empty text: every name id, platform, encoding and language takes its turn.
		const rows = Array.from({ length: 0xffff }, (_, i) => u16([0, 1, 3][i % 3]!, i % 4, i % 7 === 0 ? 0x0409 : i % 2, i % 29, 0, 0));
		const decode = TextDecoder.prototype.decode;
		let decoded = 0;
		TextDecoder.prototype.decode = function (this: TextDecoder, ...args: Parameters<typeof decode>) {
			decoded++;
			return decode.apply(this, args);
		};
		try {
			strictEqual(nameOf(m, join8(u16(0, rows.length, 0), ...rows)), null);
		} finally {
			TextDecoder.prototype.decode = decode;
		}
		strictEqual(decoded, 20, "five name ids in four ranks");
	} },
	{ name: "the-weights-are-the-rounded-ends-of-the-weight-axis", run: (m) => {
		const weights = (table: Uint8Array) => {
			const checked = m.checkFont(font("Variable", { fvar: table }));
			ok("weights" in checked);
			return checked.weights;
		};
		deepStrictEqual(weights(fvar(1, axis("wght", 100, 900))), [100, 900]);
		deepStrictEqual(weights(fvar(2, axis("wdth", 75, 125), axis("wght", 100.5, 900.5))), [101, 901]);
		deepStrictEqual(weights(fvar(1, axis("wght", 45.2, 920.4))), [45, 920]);
		strictEqual(weights(fvar(1, axis("wdth", 75, 125), axis("wght", 100, 900))), null);
		strictEqual(weights(fvar(1, axis("wght", 400, 400))), null);
		strictEqual(weights(fvar(1, axis("wght", 900, 100))), null);
		const one = fvar(1, axis("wght", 100, 900));
		deepStrictEqual(weights(one.slice(0, 32)), [100, 900]);
		for (let length = 0; length < 32; length++) strictEqual(weights(one.slice(0, length)), null, `${length} bytes`);
	} },
	{ name: "an-uploaded-font-is-kept-under-the-hash-of-its-content", run: withDir((m, dir) => {
		const store = new m.FontStore(dir);
		deepStrictEqual(store.state(), { selected: null, fonts: [], limits: LIMITS });
		strictEqual(existsSync(dir), false, "reading creates no folder");
		const bytes = font("Kept");
		const id = new Bun.CryptoHasher("sha256").update(bytes).digest("hex").slice(0, 32);
		deepStrictEqual(store.add(bytes), { id, created: true });
		deepStrictEqual(store.add(bytes), { id, created: false });
		deepStrictEqual(readdirSync(dir), [`${id}.ttf`]);
		deepStrictEqual(new Uint8Array(readFileSync(join(dir, `${id}.ttf`))), bytes);
		if (process.platform !== "win32") strictEqual(statSync(dir).mode & 0o777, 0o700);
		const kept = { id, name: "Kept", format: "ttf", size: bytes.length, weights: null };
		deepStrictEqual(store.state(), { selected: null, fonts: [kept], limits: LIMITS });
		deepStrictEqual(new m.FontStore(dir).state(), store.state());
		deepStrictEqual(store.find(id), kept);
		strictEqual(store.find("0".repeat(32)), null);
	}) },
	{ name: "the-list-is-sorted-by-name-then-id-and-a-nameless-font-shows-its-id", run: withDir((m, dir) => {
		const store = new m.FontStore(dir);
		for (const name of ["banana", "Cherry", "apple"]) addTo(store, font(name));
		const twins = ["one", "two", "three"].map((text) => addTo(store, font("Twin", { "cvt ": ascii(text) }))).sort();
		const nameless = addTo(store, sfnt(tables(nameTable([]))));
		const { fonts } = store.state();
		deepStrictEqual(fonts.filter((item) => item.id !== nameless).map((item) => item.name), ["apple", "banana", "Cherry", "Twin", "Twin", "Twin"]);
		deepStrictEqual(fonts.filter((item) => item.name === "Twin").map((item) => item.id), twins);
		strictEqual(store.find(nameless)?.name, nameless.slice(0, 8));
	}) },
	{ name: "ten-fonts-of-20-mib-at-most", run: withDir((m, dir) => {
		strictEqual(m.FONT_MAX_BYTES, 20971520);
		strictEqual(m.MAX_FONTS, 10);
		const store = new m.FontStore(dir);
		deepStrictEqual(store.add(new Uint8Array(0)), { error: "font_empty" });
		deepStrictEqual(store.add(ascii("not a font")), NOT_A_FONT);
		deepStrictEqual(store.add(new Uint8Array(m.FONT_MAX_BYTES + 1)), { error: "font_too_large" });
		strictEqual(existsSync(dir), false, "a refused file creates nothing");
		const full = join8(font("Largest"), new Uint8Array(m.FONT_MAX_BYTES - font("Largest").length));
		const largest = addTo(store, full);
		strictEqual(store.find(largest)?.size, m.FONT_MAX_BYTES);
		for (let i = 2; i <= m.MAX_FONTS; i++) addTo(store, font(`Font ${i}`));
		deepStrictEqual(store.add(font("One more")), { error: "font_limit" });
		deepStrictEqual(store.add(font("Font 2")), { id: addTo(store, font("Font 2")), created: false });
		strictEqual(store.state().fonts.length, 10);
	}) },
	{ name: "the-selection-lasts-and-falls-back-to-the-default-without-its-font", run: withDir((m, dir) => {
		const store = new m.FontStore(dir);
		const a = addTo(store, font("A"));
		strictEqual(store.state().selected, null, "an upload selects nothing");
		store.select(a);
		strictEqual(store.state().selected, a);
		strictEqual(new m.FontStore(dir).state().selected, a);
		const b = addTo(store, font("B"));
		strictEqual(store.state().selected, a);
		store.remove(store.find(b)!);
		strictEqual(store.state().selected, a);
		store.select(null);
		strictEqual(store.state().selected, null);
		strictEqual(existsSync(join(dir, m.SELECTED_FILE)), false);
		store.select(a);
		store.remove(store.find(a)!);
		deepStrictEqual(readdirSync(dir), []);
		// The file of the selected font disappears without the gateway: the default shows, also after the same upload.
		addTo(store, font("A"));
		store.select(a);
		rmSync(join(dir, `${a}.ttf`));
		strictEqual(store.state().selected, null);
		strictEqual(addTo(store, font("A")), a);
		strictEqual(store.state().selected, null);
	}) },
	{ name: "only-real-font-files-of-the-folder-are-listed", run: withDir((m, dir) => {
		const store = new m.FontStore(dir);
		const kept = addTo(store, font("Kept"));
		const bytes = font("Stray");
		const id = (digit: string) => digit.repeat(32);
		for (const name of ["undefined.ttf", "notes.txt", `${id("1")}.ttf.tmp`, `${id("2")}.otf`, `${id("A")}.ttf`, `${id("3")}.woff`]) writeFileSync(join(dir, name), bytes);
		writeFileSync(join(dir, `${id("4")}.ttf`), "not a font");
		mkdirSync(join(dir, `${id("5")}.ttf`));
		if (process.platform !== "win32") {
			writeFileSync(join(dir, "..", "outside.ttf"), bytes);
			symlinkSync(join(dir, "..", "outside.ttf"), join(dir, `${id("6")}.ttf`));
		}
		deepStrictEqual(store.state().fonts.map((item) => item.id), [kept]);
	}) },
	{ name: "a-font-file-is-read-once-and-an-unreadable-one-is-tried-again", run: withDir((m, dir) => {
		const store = new m.FontStore(dir);
		const id = addTo(store, font("Read once"));
		const file = join(dir, `${id}.ttf`);
		if (process.platform !== "win32") {
			chmodSync(file, 0o000);
			deepStrictEqual(new m.FontStore(dir).state().fonts, []);
			const early = new m.FontStore(dir);
			deepStrictEqual(early.state().fonts, []);
			chmodSync(file, 0o600);
			strictEqual(early.state().fonts.length, 1);
		}
		strictEqual(store.state().fonts[0]?.name, "Read once");
		writeFileSync(file, font("Changed"));
		strictEqual(store.state().fonts[0]?.name, "Read once");
		strictEqual(new m.FontStore(dir).state().fonts[0]?.name, "Changed");
	}) },
	{ name: "the-api-uploads-selects-serves-and-deletes-with-an-event-per-change", run: withDir(async (m, dir) => {
		const { events, call, json, upload } = api(m, dir);
		const empty = { selected: null, fonts: [], limits: LIMITS };
		deepStrictEqual(await json("GET", { trusted: false }), [200, empty]);
		const bytes = sfnt({ "CFF ": u16(1), ...without(tables(), "glyf", "loca") }, ascii("OTTO"));
		const id = new Bun.CryptoHasher("sha256").update(bytes).digest("hex").slice(0, 32);
		const one = { ...empty, fonts: [{ id, name: "Test Font", format: "otf", size: bytes.length, weights: null }] };
		deepStrictEqual(await upload(bytes), [201, { ...one, added: id }]);
		deepStrictEqual(events, [one]);
		deepStrictEqual(await upload(bytes), [200, { ...one, added: id }]);
		strictEqual(events.length, 1, "the same font again changes nothing");
		const put = (selected: unknown) => json("PUT", { body: JSON.stringify({ selected }), trusted: false });
		deepStrictEqual(await put(id), [200, { ...one, selected: id }]);
		deepStrictEqual(await put(id), [200, { ...one, selected: id }]);
		deepStrictEqual(events, [one, { ...one, selected: id }]);
		deepStrictEqual(await put(null), [200, one]);
		deepStrictEqual(await put(id), [200, { ...one, selected: id }]);
		strictEqual(events.length, 4);
		const file = await call("GET", { path: `/${id}`, trusted: false });
		strictEqual(file.status, 200);
		deepStrictEqual(new Uint8Array(await file.arrayBuffer()), bytes);
		deepStrictEqual(["content-type", "x-content-type-options", "content-security-policy", "cache-control"].map((name) => file.headers.get(name)),
			["font/otf", "nosniff", "default-src 'none'; sandbox", "private, max-age=31536000, immutable"]);
		deepStrictEqual(await json("DELETE", { path: `/${id}` }), [200, empty]);
		deepStrictEqual(events.slice(4), [empty]);
		deepStrictEqual(await json("GET", { path: `/${id}` }), [404, { error: "font_not_found" }]);
	}) },
	{ name: "the-api-refuses-what-the-contract-refuses-without-an-event", run: withDir(async (m, dir) => {
		const { events, json, upload } = api(m, dir);
		const body = font("Refused");
		const otherTypes: Record<string, string>[] = [{}, { "content-type": "font/ttf" }, { "content-type": "text/plain, application/octet-stream" }];
		for (const headers of otherTypes) {
			deepStrictEqual(await json("POST", { body, headers }), [415, { error: "font_content_type" }]);
		}
		deepStrictEqual(await json("POST", { body, headers: BINARY, trusted: false }), [403, { error: "forbidden" }]);
		deepStrictEqual(await upload(new Uint8Array(0)), [400, { error: "font_empty" }]);
		deepStrictEqual(await upload(new Uint8Array(ascii("GIF89a"))), [415, { error: "font_type" }]);
		deepStrictEqual(await upload(new Uint8Array(m.FONT_MAX_BYTES + 1)), [413, { error: "font_too_large" }]);
		for (const text of ["", "null", "{}", "[]", '{"selected":1}', '{"selected":false}']) {
			deepStrictEqual(await json("PUT", { body: text }), [400, { error: "bad_selection" }], text);
		}
		deepStrictEqual(await json("PUT", { body: JSON.stringify({ selected: "0".repeat(32) }) }), [404, { error: "font_not_found" }]);
		deepStrictEqual(await json("DELETE", { path: "/x", trusted: false }), [403, { error: "forbidden" }]);
		for (const method of ["DELETE", "PATCH"]) deepStrictEqual(await json(method), [405, { error: "method_not_allowed" }]);
		for (const method of ["POST", "PUT"]) deepStrictEqual(await json(method, { path: "/x", body: "x" }), [405, { error: "method_not_allowed" }]);
		strictEqual(existsSync(dir), false);
		for (let i = 1; i <= m.MAX_FONTS; i++) strictEqual((await upload(font(`Font ${i}`)))[0], 201);
		deepStrictEqual(await upload(body), [409, { error: "font_limit" }]);
		strictEqual(events.length, m.MAX_FONTS);
	}) },
	{ name: "a-url-reaches-only-listed-fonts", run: withDir(async (m, dir) => {
		const { fonts, json } = api(m, dir);
		const id = addTo(fonts, font("Listed"));
		writeFileSync(join(dir, "..", "outside"), "outside");
		for (const path of ["/", `/${id}.ttf`, `/${id}/`, "/selected", "/..%2Foutside", "/%2e%2e%2foutside"]) {
			for (const method of ["GET", "DELETE"]) deepStrictEqual(await json(method, { path }), [404, { error: "font_not_found" }], path);
		}
		strictEqual(readFileSync(join(dir, "..", "outside"), "utf8"), "outside");
		const other = new Request("http://gw/api/settings/fontsize");
		strictEqual(await m.handleFonts(other, new URL(other.url), true, { fonts, publish: () => {} }), null);
	}) },
	{ name: "a-declared-size-is-checked-before-the-body-is-read", run: withDir(async (m, dir) => {
		const { json, fonts } = api(m, dir);
		const refuse = async (trusted: boolean, size: number) => {
			const body = new ReadableStream({ pull() { throw new Error("body_was_read"); } });
			const req = new Request(URL_FONTS, { method: "POST", body, headers: { ...BINARY, "content-length": String(size) }, duplex: "half" } as RequestInit);
			const res = await m.handleFonts(req, new URL(URL_FONTS), trusted, { fonts, publish: () => { throw new Error("no_event"); } });
			return [res?.status, await res?.json()];
		};
		deepStrictEqual(await refuse(true, m.FONT_MAX_BYTES + 1), [413, { error: "font_too_large" }]);
		deepStrictEqual(await refuse(false, 1), [403, { error: "forbidden" }]);
		const headers = { "content-type": "Application/Octet-Stream; charset=binary", "content-length": String(m.FONT_MAX_BYTES) };
		strictEqual((await json("POST", { body: font("Largest declared"), headers }))[0], 201);
	}) },
];

function nameOf(m: Modules, name: Uint8Array): string | null {
	const checked = m.checkFont(sfnt(tables(name)));
	ok("name" in checked);
	return checked.name;
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/fonts.ts", anchor: "export const FONT_MAX_BYTES", lines: 3 },
	{ file: "src/fonts.ts", anchor: "const NAME_IDS", lines: 1 },
	{ file: "src/fonts.ts", anchor: "export function checkFont" },
	{ file: "src/fonts.ts", anchor: "function tagAt" },
	{ file: "src/fonts.ts", anchor: "function tableDirectory" },
	{ file: "src/fonts.ts", anchor: "function fontName" },
	{ file: "src/fonts.ts", anchor: "function nameRank" },
	{ file: "src/fonts.ts", anchor: "function cleanName" },
	{ file: "src/fonts.ts", anchor: "function weightAxis" },
	{ file: "src/fonts.ts", anchor: "export class FontStore" },
	{ file: "src/fonts.ts", anchor: "const ADD_STATUS", lines: 1 },
	{ file: "src/fonts.ts", anchor: "export async function handleFonts" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => await import(join(src, "fonts.ts")) as Modules;
