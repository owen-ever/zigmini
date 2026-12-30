import type { t as translate } from "./i18n.js";

export function sameDay(one: string, other: string): boolean;
export function dayLabel(at: Date, now: Date, locale: string, t: typeof translate): string;
export function drawDays(list: Element, rows: Iterable<HTMLElement>, now: Date, locale: string, t: typeof translate): void;
export function lineAbove(row: Element): HTMLElement | null;
export function rowsOf<E extends Element>(box: E): E[];
export function placeRows(box: Element, rows: Iterable<Element>): void;
/**
 * `answered` makes the mark of a reply that has its answer; it is asked for only where a heading lacks one. `panel`: the event panel is
 * open, `steps`: the lines of the steps show. Both are true where the list hides no row.
 */
export function groupReplies(rows: Iterable<Element>, answered: () => HTMLElement, shown?: { readonly panel?: boolean; readonly steps?: boolean }): void;
