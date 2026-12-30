export type Box = { left: number; top: number; right: number; bottom: number };
export type TipElement = {
	getAttribute(name: string): string | null;
	setAttribute(name: string, value: string): void;
	removeAttribute(name: string): void;
	hasAttribute(name: string): boolean;
};
export const TIP_GAP: number;
export const TIP_MARGIN: number;
export const TIP_ID: string;
export const TIP_QUIET_ATTR: string;
export function placeTip(anchor: Box, tip: { width: number; height: number }, view: { width: number; height: number }, first?: "below" | "left" | "above"): { left: number; top: number; side: "above" | "below" | "left" };
export function adoptTitle(el: Pick<TipElement, "getAttribute" | "setAttribute" | "removeAttribute" | "hasAttribute">): void;
export function tipText(el: TipElement): string;
export function tipQuiet(body: Pick<TipElement, "hasAttribute">): boolean;
export function addId(list: string | null, id: string): string;
export function removeId(list: string | null, id: string): string;
export function installTooltips(doc: Document, win: Window & typeof globalThis): void;
