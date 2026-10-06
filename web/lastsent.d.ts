export type LastSent = { seq: number; text: string; images: number };
export function nextLastSent(prev: LastSent | null, event: { seq?: number; data?: { text?: string; images?: unknown[] } }): LastSent;
export function lastSentLabel(rec: LastSent | null): string;
export function lastSentTooltip(rec: LastSent | null): string;
