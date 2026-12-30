import type { LogoArt } from "./logo.js";
import type { LogoState } from "./logo-state.js";

type Page = Window & typeof globalThis;
export function isWeekend(date: Date): boolean;
export function followWeekend(page: { readonly show: (weekend: boolean) => void; readonly win: Page; readonly now: () => Date }): () => void;
export function drawLiquid(doc: Document, page: { readonly win: Page; readonly dark: boolean; readonly state: LogoState; readonly random: () => number; readonly now: () => Date }): LogoArt;
export function drawPlain(doc: Document, page: { readonly win: Page; readonly dark: boolean; readonly state: LogoState }): LogoArt;
