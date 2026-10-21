export interface GcCandidateBody { id: string; kind: string; target: string; reason: string; ageMs: number; bytes: number | null }
export interface GcRow { id: string; label: string; sub: string; title: string }

export const GC_PATH: string;
export const GC_CLEAN_PATH: string;
export const KIND_LABELS: Readonly<Record<string, string>>;
export const GC_EMPTY_LINE: string;
export const GC_FAILED_LINE: string;
export function formatBytes(bytes: unknown): string;
export function formatAge(ms: number): string;
export function gcView(report: unknown): { summary: string; rows: GcRow[]; error: boolean };
export function selectAllState(ticked: number, total: number): { hidden: boolean; checked: boolean; indeterminate: boolean };
export function selectAllTarget(ticked: number, total: number): boolean;
export function cleanRequest(ids: Iterable<string>): { method: "POST"; headers: { "content-type": "application/json" }; body: string };
export function cleanResultLine(result: unknown): string;
