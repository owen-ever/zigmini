export type LastSent = { seq: number; text: string; images: number; references: number };
export function decisionCommand(event: { type?: string; seq?: number; data?: unknown } | null | undefined): boolean;
export function nextLastSent(prev: LastSent | null, event: { type?: string; seq?: number; data?: { text?: string; images?: unknown[]; references?: unknown[]; decision_operation?: string } }): LastSent;
export function lastSentLabel(rec: LastSent | null): string;
export function lastSentTooltip(rec: LastSent | null): string;
