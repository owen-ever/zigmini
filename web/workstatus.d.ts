import type { SessionState, WorkState, WorkStatusData, WorkStatusItem } from "../src/work-status.ts";

/** Mutable display state owned by the browser for one socket connection at a time. */
export interface WorkStatusState {
	generation: number;
	snapshotSeen: boolean;
	current: WorkStatusData | null;
}

export interface WorkStatusRow {
	readonly key: string;
	readonly kind: WorkStatusItem["kind"];
	readonly kindLabel: string;
	readonly title: string;
	readonly state: SessionState | WorkState;
	readonly stateLabel: string;
	readonly owner: string | null;
	readonly updatedAt: string;
	readonly when: string;
}

export interface WorkStatusView {
	readonly mode: "unavailable" | "empty" | "list";
	readonly rows: readonly WorkStatusRow[];
	readonly overflow: number;
	readonly running: number;
}

export const MAX_VISIBLE: number;
export const STATE_LABELS: Readonly<Record<SessionState | WorkState, string>>;
export function parseWorkStatus(value: unknown): WorkStatusData | null;
export function createWorkStatus(): WorkStatusState;
export function beginGeneration(status: WorkStatusState): number;
export function endGeneration(status: WorkStatusState, generation: number): boolean;
export function applyWorkStatusSnapshot(status: WorkStatusState, generation: number, data: unknown): boolean;
export function applyWorkStatusEvent(status: WorkStatusState, generation: number, data: unknown): boolean;
export function relativeTime(iso: string, now: number): string;
export function workStatusView(status: WorkStatusState, conversationTitles: ReadonlyMap<string, string>, now: number): WorkStatusView;
export function renderWorkStatus(list: HTMLElement, summary: HTMLElement, view: WorkStatusView): void;
