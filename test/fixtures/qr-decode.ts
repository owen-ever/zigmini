import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import jsQR from "jsqr";

// QA helper for plan Todo 15: decodes the QR in a PNG screenshot with jsqr (Apache-2.0, devDependency) and prints the text.
// The PNG decoder covers what browser screenshots are: 8-bit grayscale, RGB or RGBA, non-interlaced.
// Usage: bun test/fixtures/qr-decode.ts <capture.png>   (exit 1 when no QR decodes)

interface Rgba { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }

export function pngToRgba(png: Uint8Array): Rgba {
	const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
	if (view.getUint32(0) !== 0x89504e47) throw new Error("not a PNG");
	let offset = 8;
	let width = 0;
	let height = 0;
	let bitDepth = 0;
	let colorType = 0;
	let interlace = 0;
	const idat: Uint8Array[] = [];
	while (offset < png.byteLength) {
		const length = view.getUint32(offset);
		const type = String.fromCharCode(...png.subarray(offset + 4, offset + 8));
		const body = png.subarray(offset + 8, offset + 8 + length);
		if (type === "IHDR") {
			width = view.getUint32(offset + 8);
			height = view.getUint32(offset + 12);
			bitDepth = png[offset + 16]!;
			colorType = png[offset + 17]!;
			interlace = png[offset + 20]!;
		} else if (type === "IDAT") idat.push(body);
		else if (type === "IEND") break;
		offset += 12 + length;
	}
	if (bitDepth !== 8 || interlace !== 0) throw new Error(`unsupported PNG: bit depth ${bitDepth}, interlace ${interlace}`);
	const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType];
	if (channels === undefined) throw new Error(`unsupported PNG color type ${colorType}`);
	const raw = inflateSync(Buffer.concat(idat.map((part) => Buffer.from(part))));
	const stride = width * channels;
	const pixels = new Uint8Array(stride * height);
	let previous = new Uint8Array(stride);
	for (let y = 0; y < height; y++) {
		const filter = raw[y * (stride + 1)]!;
		const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
		const current = new Uint8Array(stride);
		for (let x = 0; x < stride; x++) {
			const a = x >= channels ? current[x - channels]! : 0;
			const b = previous[x]!;
			const c = x >= channels ? previous[x - channels]! : 0;
			const value = line[x]!;
			if (filter === 0) current[x] = value;
			else if (filter === 1) current[x] = value + a;
			else if (filter === 2) current[x] = value + b;
			else if (filter === 3) current[x] = value + ((a + b) >> 1);
			else if (filter === 4) current[x] = value + paeth(a, b, c);
			else throw new Error(`unsupported PNG filter ${filter}`);
		}
		pixels.set(current, y * stride);
		previous = current;
	}
	const data = new Uint8ClampedArray(width * height * 4);
	for (let i = 0; i < width * height; i++) {
		const source = i * channels;
		if (channels === 1) data.set([pixels[source]!, pixels[source]!, pixels[source]!, 255], i * 4);
		else if (channels === 2) data.set([pixels[source]!, pixels[source]!, pixels[source]!, pixels[source + 1]!], i * 4);
		else if (channels === 3) data.set([pixels[source]!, pixels[source + 1]!, pixels[source + 2]!, 255], i * 4);
		else data.set(pixels.subarray(source, source + 4), i * 4);
	}
	return { width, height, data };
}

function paeth(a: number, b: number, c: number): number {
	const p = a + b - c;
	const pa = Math.abs(p - a);
	const pb = Math.abs(p - b);
	const pc = Math.abs(p - c);
	return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

export function decodeQr(png: Uint8Array): string | null {
	const { width, height, data } = pngToRgba(png);
	return jsQR(data, width, height)?.data ?? null;
}

if (import.meta.main) {
	const file = process.argv[2];
	if (!file) {
		console.error("usage: bun test/fixtures/qr-decode.ts <capture.png>");
		process.exit(2);
	}
	const text = decodeQr(readFileSync(file));
	if (text === null) {
		console.error("no QR code decoded");
		process.exit(1);
	}
	console.log(text);
}
