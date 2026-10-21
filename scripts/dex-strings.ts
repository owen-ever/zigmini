/** Bounded string extraction, not a bytecode verifier. See AOSP dex-format string_data_item. */
export class DexFormatError extends Error {
	override readonly name = "DexFormatError";
	constructor(readonly reason: string) { super(`private_scan_dex_${reason}`); }
}

export interface DexString {
	readonly text: string;
	/** A declared Kotlin getter's package in an exact compiler source trace, not a host value. */
	readonly sourcePackage: string | null;
}

function stringData(bytes: Uint8Array, range: { readonly start: number; readonly end: number }): string {
	let at = range.start;
	const byte = () => {
		if (at >= range.end) throw new DexFormatError("string_truncated");
		const value = bytes[at++];
		if (value === undefined) throw new DexFormatError("string_truncated");
		return value;
	};
	let length = 0;
	for (let shift = 0; ; shift += 7) {
		const part = byte();
		if (shift === 28 && part > 15) throw new DexFormatError("uleb");
		length += (part & 127) * 2 ** shift;
		if (part < 128) break;
	}
	if (length > range.end - at) throw new DexFormatError("string_length");
	let text = "";
	for (;;) {
		const lead = byte();
		if (lead === 0) break;
		let unit = lead;
		if (lead >= 128) {
			if (lead < 0xc0 || lead >= 0xf0) throw new DexFormatError("mutf8");
			const second = byte();
			if ((second & 0xc0) !== 0x80) throw new DexFormatError("mutf8");
			if (lead < 0xe0) {
				unit = ((lead & 31) << 6) | (second & 63);
				if (unit !== 0 && unit < 128) throw new DexFormatError("mutf8");
			} else {
				const third = byte();
				if ((third & 0xc0) !== 0x80) throw new DexFormatError("mutf8");
				unit = ((lead & 15) << 12) | ((second & 63) << 6) | (third & 63);
				if (unit < 2048) throw new DexFormatError("mutf8");
			}
		}
		text += String.fromCharCode(unit);
	}
	if (text.length !== length) throw new DexFormatError("string_length");
	if (range.end - at > 3 || bytes.subarray(at, range.end).some((value) => value !== 0)) throw new DexFormatError("string_gap");
	return text;
}

/** Magic selects the format, never a filename extension. Recognized malformed/unsupported DEX fails closed. */
export function dexStrings(bytes: Uint8Array): readonly DexString[] | null {
	if (bytes[0] !== 100 || bytes[1] !== 101 || bytes[2] !== 120 || bytes[3] !== 10) return null;
	if (bytes.length < 112) throw new DexFormatError("header");
	const magic = new TextDecoder().decode(bytes.subarray(0, 8));
	if (!/^dex\n0(?:35|37|38|39|40)\0$/.test(magic)) throw new DexFormatError("version");
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const uint = (at: number) => view.getUint32(at, true);
	if (uint(32) !== bytes.length || uint(36) !== 112 || uint(40) !== 0x12345678) throw new DexFormatError("header");
	if (uint(44) !== 0 || uint(48) !== 0) throw new DexFormatError("linked");
	const dataStart = uint(108);
	if (dataStart < 112 || dataStart % 4 !== 0 || uint(104) !== bytes.length - dataStart) throw new DexFormatError("data");
	const table = (at: number, width: number) => {
		const count = uint(at);
		const offset = uint(at + 4);
		if (count === 0) {
			if (offset !== 0) throw new DexFormatError("table");
		} else if (offset < 112 || offset % 4 !== 0 || count > (dataStart - offset) / width) {
			throw new DexFormatError("table");
		}
		return { count, offset };
	};
	const ids = table(56, 4);
	const types = table(64, 4);
	table(72, 12);
	table(80, 8);
	const methods = table(88, 8);
	const classes = table(96, 32);
	const map = uint(52);
	if (map < dataStart || map % 4 !== 0 || map > bytes.length - 4) throw new DexFormatError("map");
	const mapCount = uint(map);
	if (mapCount > (bytes.length - map - 4) / 12) throw new DexFormatError("map");
	let stringStart = 0;
	let stringEnd = bytes.length;
	let stringCount = 0;
	let previous = -1;
	const seen = new Set<number>();
	for (let i = 0; i < mapCount; i++) {
		const at = map + 4 + i * 12;
		const type = view.getUint16(at, true);
		const offset = uint(at + 8);
		if (seen.has(type) || offset <= previous || offset >= bytes.length) throw new DexFormatError("map");
		seen.add(type);
		previous = offset;
		if (stringStart > 0 && offset > stringStart && stringEnd === bytes.length) stringEnd = offset;
		if (type === 0x2002) { stringStart = offset; stringCount = uint(at + 4); }
	}
	if (stringCount !== ids.count || (ids.count > 0 && stringStart < dataStart)) throw new DexFormatError("strings");
	const offsets = Array.from({ length: ids.count }, (_, index) => ({ index, at: uint(ids.offset + index * 4) })).sort((a, b) => a.at - b.at);
	const texts = new Map<number, string>();
	for (const [position, item] of offsets.entries()) {
		const end = offsets[position + 1]?.at ?? stringEnd;
		if (position === 0 && item.at !== stringStart) throw new DexFormatError("string_offset");
		if (item.at < stringStart || item.at >= end || end > stringEnd) throw new DexFormatError("string_offset");
		texts.set(item.index, stringData(bytes, { start: item.at, end }));
	}
	const textAt = (index: number) => {
		const text = texts.get(index);
		if (text === undefined) throw new DexFormatError("string_index");
		return text;
	};
	const descriptors = Array.from({ length: types.count }, (_, index) => textAt(uint(types.offset + index * 4)));
	const sources = new Map<number, { readonly packageName: string; readonly file: string }>();
	for (let i = 0; i < classes.count; i++) {
		const at = classes.offset + i * 32;
		const type = uint(at);
		const descriptor = descriptors[type];
		if (descriptor === undefined || !/^L[^.;[\]\s]+;$/.test(descriptor)) throw new DexFormatError("class");
		const sourceIndex = uint(at + 16);
		if (sourceIndex === 0xffffffff) continue;
		sources.set(type, { packageName: descriptor.slice(1, descriptor.lastIndexOf("/")).replaceAll("/", "."), file: textAt(sourceIndex) });
	}
	const declared = new Set<string>();
	for (let i = 0; i < methods.count; i++) {
		const at = methods.offset + i * 8;
		const type = view.getUint16(at, true);
		if (type >= types.count) throw new DexFormatError("method");
		const name = textAt(uint(at + 4));
		const source = sources.get(type);
		if (source) declared.add(`${source.packageName}\n${source.file}\n${name}`);
	}
	return Array.from({ length: ids.count }, (_, index) => {
		const text = textAt(index);
		// Compose compiler irTraceEventStart: "$kotlinFqName ($file:$line)".
		// Shape alone is insufficient: require the same package, source file and JVM getter declaration.
		const match = /^((?:[A-Za-z_$][A-Za-z0-9_$]*\.)+)<get-([A-Za-z_$][A-Za-z0-9_$]*)> \(([A-Za-z_$][A-Za-z0-9_$.]*\.kt):[0-9]+\)$/.exec(text);
		const prefix = match?.[1], property = match?.[2], file = match?.[3];
		const packageName = prefix?.slice(0, -1);
		const getter = property === undefined ? "" : `get${property.slice(0, 1).toUpperCase()}${property.slice(1)}`;
		const sourcePackage = packageName !== undefined && file !== undefined && declared.has(`${packageName}\n${file}\n${getter}`) ? packageName : null;
		return { text, sourcePackage };
	});
}
