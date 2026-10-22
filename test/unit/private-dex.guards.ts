import { deepStrictEqual, ok, throws } from "node:assert/strict";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";
import { hideDexStrings, makeDex } from "../fixtures/private-dex.ts";
import { makeZip } from "./private-strings.guards.ts";

export interface Modules { readonly ps: typeof import("../../scripts/private-strings.ts") }
const empty = { hashes: new Set<string>(), terms: [] };
const host = ["fixture", "code", "internal"].join(".");
const email = ["synthetic", "mail", "invalidmail.org"].join("@").replace("@mail@", "@mail.");
const metadata = { packageName: host, file: "Source.common.kt", getter: "getValue" };
const trace = `${host}.<get-value> (${metadata.file}:42)`;
const token = `gh${"p_"}${"Ab1c".repeat(9)}`;
const home = ["", "Users", "fixture-person"].join("/");
const bytes = (text: string) => new TextEncoder().encode(text);
const rules = (ps: Modules["ps"], data: Uint8Array) => ps.scanBytes("fixture.dex", data, empty).map((hit) => hit.rule);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "accepts an empty DEX with consistent header and map", run: ({ ps }) => {
		// Given / When / Then: genuinely absent strings are not malformed hidden data.
		deepStrictEqual(rules(ps, makeDex({ strings: [] })), []);
	} },
	...[false, true].flatMap((keepMap) => [false, true].map((zipped): Guard<Modules> => ({
		name: `rejects zero string counts with retained map ${keepMap} zipped ${zipped}`, run: ({ ps }) => {
			// Given: sensitive bytes remain after advertised string counts disappear.
			const hidden = hideDexStrings(makeDex({ strings: [email] }), keepMap);
			const data = zipped ? makeZip([{ name: "classes.dex", data: hidden, deflate: true }]) : hidden;
			// When / Then: exact registration cannot turn malformed extraction into a clean scan.
			throws(() => ps.scanBytes(zipped ? "fixture.zip" : "fixture.dex", data,
				{ terms: [email], hashes: new Set([ps.hashTerm(email)]) }),
			(error: unknown) => error instanceof Error && error.name === "DexFormatError");
		},
	}))),
	{ name: "retains host detection for a reference without an encoded declaration", run: ({ ps }) => {
		// Given: a valid method/prototype reference and class, but no class_data declaration.
		const data = makeDex({ strings: [trace], metadata, declaration: "reference" });
		// When / Then: method_ids alone cannot authorize suppression.
		ok(rules(ps, data).includes("internal-host"));
	} },
	{ name: "accepts a genuine virtual getter declaration", run: ({ ps }) => {
		// Given / When / Then: both encoded method lists can declare a getter.
		deepStrictEqual(rules(ps, makeDex({ strings: [trace], metadata, declaration: "virtual" })), []);
	} },
	...[
		{ name: "method prototype index", corrupt: (v: DataView) => v.setUint16(v.getUint32(92, true) + 2, 65535, true) },
		{ name: "prototype return index", corrupt: (v: DataView) => v.setUint32(v.getUint32(76, true) + 4, 65535, true) },
		{ name: "prototype shorty index", corrupt: (v: DataView) => v.setUint32(v.getUint32(76, true), 0xffffffff, true) },
		{ name: "prototype parameters offset", corrupt: (v: DataView) => v.setUint32(v.getUint32(76, true) + 8, v.byteLength - 1, true) },
		{ name: "method owner differs from class", corrupt: (v: DataView) => v.setUint16(v.getUint32(92, true), 0, true) },
		{ name: "class data outside its section", corrupt: (v: DataView) => v.setUint32(v.getUint32(100, true) + 24, v.getUint32(52, true), true) },
		{ name: "encoded method index", corrupt: (v: DataView) => v.setUint8(v.getUint32(v.getUint32(100, true) + 24, true) + 4, 1) },
		{ name: "encoded method count", corrupt: (v: DataView) => v.setUint8(v.getUint32(v.getUint32(100, true) + 24, true) + 2, 127) },
		{ name: "encoded code offset", corrupt: (v: DataView) => {
			const at = v.getUint32(v.getUint32(100, true) + 24, true);
			v.setUint8(at + 6, 0x80);
			v.setUint8(at + 7, 0x7f);
		} },
	].map((fixture): Guard<Modules> => ({ name: `rejects invalid declaration ${fixture.name}`, run: ({ ps }) => {
		// Given: real encoded declaration with one invalid proof reference.
		const data = makeDex({ strings: [trace], metadata });
		fixture.corrupt(new DataView(data.buffer));
		// When / Then: malformed proof must not authorize metadata suppression.
		throws(() => rules(ps, data), (error: unknown) => error instanceof Error && error.name === "DexFormatError");
	} })),
	{ name: "reads actual string data instead of fabricated code bytes", run: ({ ps }) => {
		// Given: email-shaped instruction bytes, not a string_data_item.
		const dex = makeDex({ strings: ["ordinary"], code: bytes(email) });
		// When / Then: no manufactured email.
		deepStrictEqual(rules(ps, dex), []);
	} },
	...[0, 1, 2].map((encoding): Guard<Modules> => ({ name: `retains raw sensitive values in encoding ${encoding}`, run: ({ ps }) => {
		// Given: raw UTF-8 or UTF-16LE at either alignment, outside a recognized DEX.
		const text = `${email} ${host} ${token} ${home}`;
		const body = encoding === 0 ? Buffer.from(text) : Buffer.from(text, "utf16le");
		const data = Buffer.concat([Buffer.alloc(encoding === 2 ? 1 : 2), body]);
		// When: inspect the raw binary through the unchanged extraction path.
		const found = rules(ps, data);
		// Then: all sensitive values remain detectable.
		for (const rule of ["email", "internal-host", "github-token", "user-home-path"]) ok(found.includes(rule), rule);
	} })),
	{ name: "classifies a declared getter source trace as metadata", run: ({ ps }) => {
		// Given: a compiler-shaped trace backed by class/source/method declarations.
		const dex = makeDex({ strings: [trace], metadata });
		// When / Then: the package is not treated as a network hostname.
		deepStrictEqual(rules(ps, dex), []);
	} },
	{ name: "rejects real sensitive values in DEX strings and APK entries", run: ({ ps }) => {
		// Given: each sensitive value is in actual MUTF-8 string data.
		const data = makeDex({ strings: [email, host, home, token, `password=${"fixture-pass-93"}`, `${"-----BEGIN "}PRIVATE KEY-----`] });
		// When: inspect both compressed DEX and an independent embedded file.
		const findings = ps.scanBytes("fixture.apk", makeZip([
			{ name: "classes.dex", data, deflate: true }, { name: "assets/data.txt", data: bytes(email) },
		]), empty);
		// Then: every sensitive class survives format-aware extraction.
		for (const rule of ["email", "internal-host", "user-home-path", "github-token", "credential-assignment", "private-key"]) {
			ok(findings.some((hit) => hit.rule === rule && hit.file.endsWith("!classes.dex")), rule);
		}
		ok(findings.some((hit) => hit.rule === "email" && hit.file.endsWith("!assets/data.txt")));
	} },
	...[
		{ name: "missing declaration", metadata: undefined },
		{ name: "different package", metadata: { ...metadata, packageName: "fixture.other" } },
		{ name: "different source", metadata: { ...metadata, file: "Other.kt" } },
		{ name: "different getter", metadata: { ...metadata, getter: "getOther" } },
	].map((fixture): Guard<Modules> => ({ name: `retains host detection with ${fixture.name}`, run: ({ ps }) => {
		// Given: a source-shaped string without the matching structural evidence.
		const data = makeDex({ strings: [trace], ...(fixture.metadata ? { metadata: fixture.metadata } : {}) });
		// When / Then: shape alone cannot exempt the host.
		ok(rules(ps, data).includes("internal-host"));
	} })),
	{ name: "retains ordinary host beside confirmed source metadata", run: ({ ps }) => {
		// Given: the same package text also exists as an ordinary user string.
		const data = makeDex({ strings: [trace, host], metadata });
		// When / Then: only the declared metadata occurrence is classified.
		deepStrictEqual(rules(ps, data), ["internal-host"]);
	} },
	{ name: "retains private list and hash detection inside source metadata", run: ({ ps }) => {
		// Given: a known private value coincides with a declared package.
		const set = { terms: [host], hashes: new Set([ps.hashTerm(host)]) };
		// When: scan metadata with the private registration present.
		const found = ps.scanBytes("fixture.dex", makeDex({ strings: [trace], metadata }), set);
		// Then: metadata classification never disables private registrations.
		ok(found.some((hit) => hit.rule === "private-list"));
		ok(found.some((hit) => hit.rule === "private-term"));
	} },
	{ name: "retains source-shaped strings in ordinary text", run: ({ ps }) => {
		// Given: identical text outside a DEX declaration context.
		const data = bytes(trace);
		// When / Then: ordinary text is still checked as a host value.
		ok(ps.scanBytes("trace.txt", data, empty).some((hit) => hit.rule === "internal-host"));
	} },
	{ name: "retains suffixed source strings", run: ({ ps }) => {
		// Given: a DEX trace carrying extra content.
		const data = makeDex({ strings: [`${trace} ${email}`], metadata });
		// When / Then: neither is trusted as source metadata.
		const found = rules(ps, data);
		ok(found.includes("internal-host"));
		ok(found.includes("email"));
	} },
	{ name: "decodes MUTF8 null surrogate and multibyte strings without joining", run: ({ ps }) => {
		// Given: MUTF-8 differs from UTF-8 for NUL and surrogate units.
		const data = makeDex({ strings: [`한글\0😀 ${email}`, "ab", "cd"] });
		// When / Then: complete decoded strings reach private matching, independently.
		const set = { terms: [`한글\0😀`, "ab", "abcd"], hashes: new Set<string>() };
		const found = ps.scanBytes("fixture.bin", data, set);
		ok(found.some((hit) => hit.rule === "email"));
		deepStrictEqual(found.filter((hit) => hit.rule === "private-list").map((hit) => hit.value).sort(), ["ab", "한글\0😀"].sort());
	} },
	{ name: "does not join printable length prefixes to string data", run: ({ ps }) => {
		// Given: 64 is both the ULEB length and an ASCII email delimiter.
		const text = `mail.invalidmail.org${"x".repeat(44)}`;
		const data = makeDex({ strings: [text] });
		// When / Then: lengths are not string content.
		deepStrictEqual(rules(ps, data), []);
	} },
	{ name: "fails closed on unreferenced bytes inside the string section", run: ({ ps }) => {
		// Given: an early terminator leaves nonzero bytes before the next declared string.
		const data = makeDex({ strings: ["abc", email] });
		const at = new DataView(data.buffer).getUint32(112, true);
		data[at] = 1;
		data[at + 2] = 0;
		// When / Then: the scanner must not silently discard that unclaimed content.
		throws(() => rules(ps, data), /private_scan_dex_/);
	} },
	...[
		{ name: "truncated header", corrupt: (data: Uint8Array) => data.slice(0, 100) },
		{ name: "truncated payload", corrupt: (data: Uint8Array) => data.slice(0, -1) },
		{ name: "appended content", corrupt: (data: Uint8Array) => Uint8Array.from([...data, ...bytes(email)]) },
		{ name: "unsupported version", corrupt: (data: Uint8Array) => { data[6] = 57; data[5] = 57; return data; } },
		{ name: "wrong endian", corrupt: (data: Uint8Array) => { data[40] = 0; return data; } },
		{ name: "string table out of bounds", corrupt: (data: Uint8Array) => { new DataView(data.buffer).setUint32(60, data.length, true); return data; } },
		{ name: "string offset into header", corrupt: (data: Uint8Array) => { new DataView(data.buffer).setUint32(112, 40, true); return data; } },
		{ name: "oversized ULEB", corrupt: (data: Uint8Array) => { const at = new DataView(data.buffer).getUint32(112, true); data.fill(255, at, at + 5); return data; } },
		{ name: "wrong UTF16 length", corrupt: (data: Uint8Array) => { const at = new DataView(data.buffer).getUint32(112, true); data[at] = 1; return data; } },
		{ name: "invalid MUTF8", corrupt: (data: Uint8Array) => { const at = new DataView(data.buffer).getUint32(112, true); data[at + 1] = 0xff; return data; } },
		{ name: "bad continuation", corrupt: (data: Uint8Array) => { const at = new DataView(data.buffer).getUint32(112, true); data[at + 1] = 0xc2; data[at + 2] = 0x41; return data; } },
		{ name: "overlong encoding", corrupt: (data: Uint8Array) => { const at = new DataView(data.buffer).getUint32(112, true); data[at + 1] = 0xc1; data[at + 2] = 0x81; return data; } },
		{ name: "missing string terminator", corrupt: (data: Uint8Array) => { const view = new DataView(data.buffer); const at = view.getUint32(112, true); data.fill(65, at + 3 + email.length, view.getUint32(52, true)); return data; } },
		{ name: "missing string map", corrupt: (data: Uint8Array) => { const view = new DataView(data.buffer); view.setUint32(view.getUint32(52, true), 0, true); return data; } },
	].map((fixture): Guard<Modules> => ({ name: `fails closed on ${fixture.name}`, run: ({ ps }) => {
		// Given: a recognized but malformed DEX carrying a real sensitive string.
		const data = fixture.corrupt(makeDex({ strings: [`\u0081${email}`] }));
		// When / Then: malformed data is an input error, never a clean scan.
		throws(() => rules(ps, data), /private_scan_dex_/);
	} })),
];

export async function load(_src: string, root: string): Promise<Modules> {
	return { ps: await import(join(root, "scripts/private-strings.ts")) };
}
