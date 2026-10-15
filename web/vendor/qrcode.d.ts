// Type declarations for the vendored qrcode-generator 1.4.4 (`qrcode.js`, MIT, Copyright (c) 2009 Kazuhiko Arase).
// Adapted from the package's own `qrcode.d.ts` (a global-script declaration) into the module shape Bun gives the file:
// `import qrcode from "./qrcode.js"` is the factory. The browser gets the same factory as the global `qrcode`.
// The word "QR Code" is a registered trademark of DENSO WAVE INCORPORATED.

export type TypeNumber =
	| 0
	| 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10
	| 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20
	| 21 | 22 | 23 | 24 | 25 | 26 | 27 | 28 | 29 | 30
	| 31 | 32 | 33 | 34 | 35 | 36 | 37 | 38 | 39 | 40;

export type ErrorCorrectionLevel = "L" | "M" | "Q" | "H";

export type Mode = "Numeric" | "Alphanumeric" | "Byte" | "Kanji";

export interface QRCode {
	addData(data: string, mode?: Mode): void;
	make(): void;
	getModuleCount(): number;
	isDark(row: number, col: number): boolean;
	createImgTag(cellSize?: number, margin?: number): string;
	createSvgTag(cellSize?: number, margin?: number): string;
	createSvgTag(opts?: { cellSize?: number; margin?: number; scalable?: boolean }): string;
	createDataURL(cellSize?: number, margin?: number): string;
	createTableTag(cellSize?: number, margin?: number): string;
	createASCII(cellSize?: number, margin?: number): string;
	renderTo2dContext(context: CanvasRenderingContext2D, cellSize?: number): void;
}

export interface QRCodeFactory {
	(typeNumber: TypeNumber, errorCorrectionLevel: ErrorCorrectionLevel): QRCode;
	stringToBytes(s: string): number[];
	stringToBytesFuncs: { [encoding: string]: (s: string) => number[] };
	createStringToBytes(unicodeData: string, numChars: number): (s: string) => number[];
}

declare const qrcode: QRCodeFactory;
export default qrcode;
