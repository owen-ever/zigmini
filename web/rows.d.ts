import type { t as translate } from "./i18n.js";

export function dayLabel(at: Date, now: Date, locale: string, t: typeof translate): string;
export function markDays(rows: Iterable<HTMLElement>, now: Date, locale: string, t: typeof translate): void;
/** `answered` makes the mark of a reply that has its answer; it is asked for only where a heading lacks one. */
export function groupReplies(rows: Iterable<Element>, answered: () => HTMLElement): void;
