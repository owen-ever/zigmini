export type Box = { left: number; top: number; right: number; bottom: number };
export type Size = { width: number; height: number };
export type Shades = Record<"top" | "right" | "bottom" | "left", HTMLElement>;
/** Where a bubble stands. `low` and `high` are the lower and the upper edge of the view, with a hole that ends before the bubble. */
export interface BesidePlace {
	readonly left: number;
	readonly top: number;
	readonly side: "below" | "above" | "right" | "left" | "low" | "high";
	readonly hole: Box;
}
export const HOLE_PAD: number;
export const BUBBLE_GAP: number;
export const BUBBLE_MARGIN: number;
export const HOLE_MIN: number;
export function holeBox(rects: readonly Box[], view: Size, pad?: number): Box | null;
export function shadeRects(hole: Box, view: Size): { top: Box; right: Box; bottom: Box; left: Box };
export function placeBubble(hole: Box, size: Size, view: Size): { left: number; top: number; side: "below" | "above" };
export function placeBeside(hole: Box, size: Size, view: Size, clear?: readonly Box[], read?: readonly Box[]): BesidePlace;
export function setBox(el: HTMLElement, box: Box): void;
export function visibleBoxes(doc: Document, selector: string): DOMRect[];
export function drawHole(shades: Shades, ring: HTMLElement, hole: Box, view: Size): void;
export function watchPage(doc: Document, win: Window & typeof globalThis, root: Element, repaint: () => void): void;
