import type { SessionState, WorkState, WorkStatusData, WorkStatusItem } from "../src/work-status.ts";

/** Mutable display state owned by the browser for one socket connection at a time. */
export interface WorkStatusState {
	generation: number;
	snapshotSeen: boolean;
	current: WorkStatusData | null;
}

export interface WorkStatusRow {
	readonly key: string;
	readonly id: string;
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
	readonly publisher: WorkStatusRow | null;
	readonly rows: readonly WorkStatusRow[];
	readonly overflow: number;
	readonly running: number;
	readonly done: number;
	readonly caption: WorkStatusRow | null;
}

export interface GraphNode extends WorkStatusRow {
	readonly x: number;
	readonly y: number;
	readonly w: number;
	readonly h: number;
	readonly label: string;
	readonly hue: string;
	readonly anchor: { readonly x: number; readonly y: number };
	readonly link: string;
}

export interface GraphLayout {
	readonly width: number;
	readonly height: number;
	readonly hub: { readonly x: number; readonly y: number; readonly r: number };
	readonly publisher: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
	readonly nodes: readonly GraphNode[];
	readonly feed: string;
}

export interface WorkStatusParts {
	readonly hud: HTMLElement;
	readonly graph: HTMLElement;
	readonly caption: HTMLElement;
	readonly more: HTMLElement;
	readonly list: HTMLElement;
}

export const MAX_VISIBLE: number;
export const GRAPH: { readonly width: number; readonly height: number; readonly chipW: number; readonly chipH: number; readonly rowGap: number; readonly top: number };
export const STATE_LABELS: Readonly<Record<SessionState | WorkState, string>>;
export function parseWorkStatus(value: unknown): WorkStatusData | null;
export function createWorkStatus(): WorkStatusState;
export function beginGeneration(status: WorkStatusState): number;
export function endGeneration(status: WorkStatusState, generation: number): boolean;
export function applyWorkStatusSnapshot(status: WorkStatusState, generation: number, data: unknown): boolean;
export function applyWorkStatusEvent(status: WorkStatusState, generation: number, data: unknown): boolean;
export function relativeTime(iso: string, now: number): string;
export function workStatusView(status: WorkStatusState, conversationTitles: ReadonlyMap<string, string>, now: number): WorkStatusView;
export function captionText(view: WorkStatusView): string;
export function fitLabel(text: string, units: number): string;
export function graphLayout(view: WorkStatusView): GraphLayout;
export function renderWorkStatus(parts: WorkStatusParts, view: WorkStatusView, previous: ReadonlyMap<string, string>, motion: boolean): Map<string, string>;
