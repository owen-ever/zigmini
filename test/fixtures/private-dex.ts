/** Synthetic DEX sections for byte extraction tests; never an installed application. */
export function makeDex(input: {
	readonly strings: readonly string[];
	readonly metadata?: { readonly packageName: string; readonly file: string; readonly getter: string };
	readonly code?: Uint8Array;
}): Uint8Array {
	const metadata = input.metadata;
	const descriptor = metadata ? `L${metadata.packageName.replaceAll(".", "/")}/SourceKt;` : "";
	const strings = [...new Set([...input.strings, ...(metadata ? [descriptor, metadata.file, metadata.getter] : [])])].sort();
	const ids = 112;
	const types = ids + strings.length * 4;
	const methods = types + (metadata ? 4 : 0);
	const classes = methods + (metadata ? 8 : 0);
	const data = classes + (metadata ? 32 : 0);
	const chunks = strings.map((text) => {
		const bytes: number[] = [];
		let length = text.length;
		do {
			const part = length & 127;
			length >>>= 7;
			bytes.push(part | (length > 0 ? 128 : 0));
		} while (length > 0);
		for (let i = 0; i < text.length; i++) {
			const unit = text.charCodeAt(i);
			if (unit > 0 && unit < 128) bytes.push(unit);
			else if (unit < 2048) bytes.push(0xc0 | (unit >> 6), 0x80 | (unit & 63));
			else bytes.push(0xe0 | (unit >> 12), 0x80 | ((unit >> 6) & 63), 0x80 | (unit & 63));
		}
		return Uint8Array.from([...bytes, 0]);
	});
	const stringEnd = data + chunks.reduce((sum, chunk) => sum + chunk.length, 0);
	const codeStart = (stringEnd + 3) & ~3;
	const code = input.code ?? new Uint8Array();
	const codeSize = code.length === 0 ? 0 : 16 + ((code.length + 1) & ~1);
	const mapStart = (codeStart + codeSize + 3) & ~3;
	const sections = [
		{ type: 0, size: 1, offset: 0 },
		{ type: 1, size: strings.length, offset: ids },
		...(metadata ? [
			{ type: 2, size: 1, offset: types },
			{ type: 5, size: 1, offset: methods },
			{ type: 6, size: 1, offset: classes },
		] : []),
		{ type: 0x2002, size: strings.length, offset: data },
		...(codeSize > 0 ? [{ type: 0x2001, size: 1, offset: codeStart }] : []),
		{ type: 0x1000, size: 1, offset: mapStart },
	];
	const out = new Uint8Array(mapStart + 4 + sections.length * 12);
	const view = new DataView(out.buffer);
	out.set(new TextEncoder().encode("dex\n038\0"));
	view.setUint32(32, out.length, true);
	view.setUint32(36, 112, true);
	view.setUint32(40, 0x12345678, true);
	view.setUint32(52, mapStart, true);
	view.setUint32(56, strings.length, true);
	view.setUint32(60, ids, true);
	view.setUint32(104, out.length - data, true);
	view.setUint32(108, data, true);
	let at = data;
	for (const [index, chunk] of chunks.entries()) {
		view.setUint32(ids + index * 4, at, true);
		out.set(chunk, at);
		at += chunk.length;
	}
	if (metadata) {
		for (const [count, offset, value] of [[64, 68, types], [88, 92, methods], [96, 100, classes]]) {
			if (count === undefined || offset === undefined || value === undefined) throw new Error("fixture_header");
			view.setUint32(count, 1, true);
			view.setUint32(offset, value, true);
		}
		view.setUint32(types, strings.indexOf(descriptor), true);
		view.setUint32(methods + 4, strings.indexOf(metadata.getter), true);
		view.setUint32(classes + 4, 1, true);
		view.setUint32(classes + 8, 0xffffffff, true);
		view.setUint32(classes + 16, strings.indexOf(metadata.file), true);
	}
	if (codeSize > 0) {
		view.setUint32(codeStart + 12, (code.length + 1) >> 1, true);
		out.set(code, codeStart + 16);
	}
	view.setUint32(mapStart, sections.length, true);
	for (const [index, section] of sections.entries()) {
		const start = mapStart + 4 + index * 12;
		view.setUint16(start, section.type, true);
		view.setUint32(start + 4, section.size, true);
		view.setUint32(start + 8, section.offset, true);
	}
	return out;
}
