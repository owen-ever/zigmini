export const FONTS_PATH: string;
export const FONT_CACHE_KEY: string;
export const FONT_DEFAULT_KEY: string;
/** The wght axis of a variable font: its lowest and its highest weight. */
export type FontWeights = readonly [number, number];
/** What a face needs of a font. */
export interface FaceInfo {
	readonly id: string;
	readonly weights: FontWeights | null;
}
export interface FontInfo extends FaceInfo {
	readonly name: string;
}
export interface FontState {
	readonly selected: string | null;
	readonly fonts: readonly FontInfo[];
	readonly limits: { readonly maxBytes: number; readonly maxFonts: number };
}
export function fontFamily(id: string): string;
export function fontUrl(id: string): string;
export function fontStack(id: string): string;
export function fontWeight(weights: FontWeights | null): string;
export function fontState(body: unknown): FontState | null;
export function readFontCache(storage: Pick<Storage, "getItem">): FaceInfo | null;
export function writeFontCache(storage: Pick<Storage, "setItem" | "removeItem">, font: FaceInfo | null): void;

export interface FontRequest {
	readonly method?: string;
	readonly cache?: "no-store";
	readonly headers?: Readonly<Record<string, string>>;
	readonly body?: string | ArrayBuffer;
}
/** The part of a FontFace this module uses. */
export interface LoadableFace {
	load(): Promise<unknown>;
}
export interface FontsEnv {
	readonly fetch: (path: string, init: FontRequest) => Promise<Pick<Response, "ok" | "status" | "json">>;
	readonly storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
	readonly FontFace: new (family: string, source: string | ArrayBuffer, descriptors?: { readonly display: string; readonly weight: string }) => LoadableFace;
	/** document.fonts */
	readonly faces: { add(face: LoadableFace): unknown; delete(face: LoadableFace): unknown; load(font: string): Promise<readonly unknown[]> };
	/** The root element. */
	readonly root: { readonly style: { setProperty(name: string, value: string): void; removeProperty(name: string): unknown } };
	/** The <link> of the default font's style sheet. `sheet` is null until the browser has read it. */
	readonly sheet: {
		disabled: boolean;
		readonly sheet: unknown;
		getAttribute(name: string): string | null;
		addEventListener(type: string, listener: () => void): void;
	};
}
export interface FontsView {
	readonly ready: boolean;
	readonly busy: boolean;
	/** The default font (id null) and the uploaded fonts. The label of the font in use carries its mark. */
	readonly options: readonly { readonly id: string | null; readonly label: string }[];
	readonly chosen: string | null;
	/** The font-family of the sample. */
	readonly sample: string;
	readonly canUse: boolean;
	readonly canDelete: boolean;
	/** The question before a delete, or null. */
	readonly confirm: string | null;
	readonly status: { readonly text: string; readonly error: boolean };
	readonly note: string;
}
export interface FontFile {
	readonly size: number;
	arrayBuffer(): Promise<ArrayBuffer>;
}
export interface Fonts {
	start(): Promise<void>;
	/** The app is up: font files that this browser does not have may load now. */
	appReady(): Promise<void>;
	read(): Promise<void>;
	updated(body: unknown): void;
	view(): FontsView;
	choose(id: string | null): void;
	use(): Promise<void>;
	upload(file: FontFile): Promise<void>;
	askDelete(): void;
	keep(): void;
	remove(): Promise<void>;
	onChange(draw: () => void): void;
}
export function createFonts(env: FontsEnv): Fonts;
export function pageFonts(): Fonts;

type Handler = ((event: never) => unknown) | null;
interface Button {
	disabled: boolean;
	hidden: boolean;
	onclick: Handler;
	focus(): void;
}
/** The nodes of the "Font" section of web/index.html. */
export interface FontSettingsElements {
	readonly document: { createElement(tag: string): { value: string; textContent: string | null } };
	readonly choice: { value: string; disabled: boolean; onchange: Handler; replaceChildren(...nodes: never[]): void; focus(): void };
	readonly sample: { readonly style: { fontFamily: string } };
	readonly use: Button;
	readonly upload: Button;
	readonly remove: Button;
	readonly file: { files: Iterable<FontFile>; value: string; onchange: Handler; click(): void };
	readonly confirm: { hidden: boolean };
	readonly confirmText: { textContent: string | null };
	readonly confirmYes: Button;
	readonly keep: Button;
	readonly status: { textContent: string | null; readonly classList: { toggle(name: string, force?: boolean): boolean } };
	readonly note: { textContent: string | null; hidden: boolean };
}
export function mountFontSettings(fonts: Fonts, els: FontSettingsElements): void;
