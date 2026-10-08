export type LastSent = { seq: number; text: string; images: number; references: number };
export function nextLastSent(prev: LastSent | null, event: { seq?: number; data?: { text?: string; images?: unknown[]; references?: unknown[] } }): LastSent;
export function lastSentLabel(rec: LastSent | null): string;
export function lastSentTooltip(rec: LastSent | null): string;
