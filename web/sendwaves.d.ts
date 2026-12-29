/**
 * Fills the wave slot (`.waves`) of each pill of the group, and stops the pills' pictures while the page is covered (class `away`).
 * The answer gives the water of the two pills new starts, drawn with `random` (0 up to but not 1); call it while the group is closed.
 */
export function mountWaves(group: HTMLElement, random: () => number): () => void;
/** Marks `el` with the class `away` while the page is covered. */
export function stopWhenCovered(el: HTMLElement): void;
/** One layer of the water, as far as a fit may look at it: `back` slides to the right. */
export interface Wave { readonly period: number; readonly back?: boolean }
export interface WaterFit { readonly across: number; readonly down: number; readonly strength: (wave: Wave) => number }
export function water(doc: Document, mode: "ultra" | "swarm", fit: WaterFit, random: () => number): HTMLElement[];
export const SURFACE: { readonly period: number; readonly line: string };
