export type GcRole = "reconcile" | "gc";
export interface GcCandidateBody {
	id: string;
	collector: string;
	target: string;
	reason: string;
	ageMs: number | null;
	bytes: number | null;
	details?: Record<string, unknown>;
	verdict?: { kind: string; why: string };
	confirmation?: string;
	reversibility?: string;
}
export interface GcKeptBody { id: string; collector: string; target: string; why: string; bytes: number | null; reversibility?: string }
export interface GcRow { id: string; role: GcRole; selectable: boolean; label: string; sub: string; title: string; badge: string | null; note: string | null }
export interface GcGroup { role: GcRole; title: string; count: number; hidden: boolean; rows: GcRow[] }
export interface AuditRow { at: string; text: string; title: string; error: boolean }
/** Improvement 683: one change of the automatic cleanup setting; `days` is null when the typed text is no number. */
export interface AutoCleanChange { enabled?: boolean; days?: number | null }
export interface AutoCleanControls { error: boolean; enabled: boolean; choice: "1" | "7" | "30" | "custom"; custom: string; status: string }

export const HOUSEKEEPING_PATH: string;
export const HOUSEKEEPING_CLEAN_PATH: string;
export const HOUSEKEEPING_AUDIT_PATH: string;
export const AUDIT_LINES: number;
export const ROLES: readonly GcRole[];
export const KIND_LABELS: Readonly<Record<string, string>>;
export const GC_EMPTY_LINE: string;
export const GC_FAILED_LINE: string;
export function formatBytes(bytes: unknown): string;
export function formatAge(ms: number): string;
export function reasonLabel(reason: string): string;
export function rowFlags(role: string, kept: boolean, reversibility: string | undefined): { selectable: boolean; irreversible: boolean };
export function gcView(report: unknown): { summary: string; groups: GcGroup[]; error: boolean };
export const GC_CHECKING: Readonly<{ checking: true }>;
export function gcLoader(fetchPage: (path: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>, render: (body: unknown) => void): () => Promise<void>;
export function selectAllState(ticked: number, total: number): { hidden: boolean; checked: boolean; indeterminate: boolean };
export function selectAllTarget(ticked: number, total: number): boolean;
export function cleanRequest(ids: Iterable<string>): { method: "POST"; headers: { "content-type": "application/json" }; body: string };
export function cleanResultLine(result: unknown): string;
export function auditView(body: unknown): { line: string; error: boolean; rows: AuditRow[] };
export const AUTO_CLEAN_PATH: string;
export function autoCleanView(body: unknown, formatTime: (iso: string) => string): AutoCleanControls;
export function autoCleanRequest(change: AutoCleanChange): { method: "PUT"; headers: { "content-type": "application/json" }; body: string };
export function autoCleanDays(text: string): number | null;
export function autoCleanErrorLine(body: unknown, fallback: string): string;
