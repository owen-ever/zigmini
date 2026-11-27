import type { SessionState, WorkModelEntry, WorkModelView, WorkState, WorkStatusData, WorkStatusItem } from "../src/work-status.ts";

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
	/** The card can be cleared: finished or broken. */
	readonly finished: boolean;
	readonly reported: number;
	/** The gateway watcher's reason line, or null. */
	readonly note: string | null;
	/** Improvement 349: a work's current model, or null without a record (always null for a session). */
	readonly model: WorkModelView | null;
	/** The model line a work's card shows ("no record" without one); null for a session. */
	readonly modelText: string | null;
}

export type ModelHistoryEntry = WorkModelEntry;
export function parseModelHistory(value: unknown): ModelHistoryEntry[] | null;
export function modelLabel(model: WorkModelView | null): string;
export function modelHistoryLine(entry: ModelHistoryEntry): string;
export function fetchModelHistory(id: string): Promise<ModelHistoryEntry[] | null>;

export interface ReportMark {
	readonly key: string;
	readonly reported: number;
	/** The slot index, or null for a work that waits for a slot. */
	readonly slot: number | null;
}

export interface WorkStatusView {
	readonly mode: "unavailable" | "empty" | "list";
	readonly publisher: WorkStatusRow | null;
	readonly slots: readonly (WorkStatusRow | null)[];
	readonly queued: number;
	readonly running: number;
	readonly caption: WorkStatusRow | null;
	readonly reports?: readonly ReportMark[];
}

interface SlotBox {
	readonly index: number;
	readonly x: number;
	readonly y: number;
	readonly w: number;
	readonly h: number;
}

export interface EmptySlot extends SlotBox {
	readonly empty: true;
}

export interface GraphNode extends WorkStatusRow, SlotBox {
	readonly empty: false;
	readonly lines: readonly string[];
	readonly stateLine: StateLine;
	readonly hue: string;
	readonly anchor: { readonly x: number; readonly y: number };
	readonly target: { readonly x: number; readonly y: number };
	readonly link: string;
}

export interface Shot {
	readonly key: string;
	readonly path: string;
	readonly target: { readonly x: number; readonly y: number };
	readonly hue: string;
	readonly delay: number;
}

export interface GraphLayout {
	readonly width: number;
	readonly height: number;
	readonly hub: { readonly x: number; readonly y: number; readonly r: number };
	readonly publisher: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
	readonly slots: readonly (GraphNode | EmptySlot)[];
	readonly nodes: readonly GraphNode[];
	readonly shots: readonly Shot[];
	readonly feed: string;
	readonly intake: string;
}

export interface WorkStatusParts {
	readonly graph: HTMLElement;
	readonly caption: HTMLElement;
	readonly more: HTMLElement;
	readonly list: HTMLElement;
	readonly tip?: HTMLElement;
	readonly region?: HTMLElement;
	readonly onDismiss?: (workId: string) => void;
	/** The profile nickname on the user card ("나" when absent). */
	readonly userName?: string;
	/** The agent's name (gateway main) on the hub when WebGL is unavailable. */
	readonly agentName?: string;
	/** Improvement 349: reads a work's model history for its card detail (default: `GET /api/work-status/models`). */
	readonly loadModels?: (workId: string) => Promise<ModelHistoryEntry[] | null>;
}

/** The particle hub handle from workstatus-gl.js. */
export interface HubEffects {
	update(frame: { width: number; height: number; hub: { x: number; y: number; r: number }; live: boolean }): void;
	pulse(kind: "ws-receive" | "ws-hear" | "ws-pulse"): void;
	setActive(active: boolean): void;
	destroy(): void;
}

export function setHubEffects(effects: HubEffects | null): void;
export const SLOT_COUNT: number;
export const FOLD_KEY: string;
export function readFolded(storage: Pick<Storage, "getItem">): boolean;
export function writeFolded(storage: Pick<Storage, "setItem">, folded: boolean): void;
export function foldLabel(folded: boolean): string;
export const SHOT_PERIOD_S: number;
export const SHOT_TRAVEL: number;
export const REPORT_S: number;
export const USER_MSG_S: number;
export function signalUserMessage(parts: WorkStatusParts, motion: boolean): boolean;
export function incomingReports(previous: ReadonlyMap<string, string>, view: WorkStatusView): { slots: number[]; offBoard: number };
export const GRAPH: {
	readonly width: number; readonly height: number; readonly chipW: number; readonly chipH: number; readonly rowGap: number; readonly top: number; readonly hubR: number;
};
export const CHILD_WAIT_LABEL: string;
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
export function fitLines(text: string, units: number, maxLines: number): string[];
/** Bug 465: the card's state line, drawn at [size]px; [full] is false when [text] is the state shortened. */
export interface StateLine {
	readonly text: string;
	readonly size: number;
	readonly full: boolean;
}
export const STATE_LINE: { readonly units: number; readonly size: number; readonly minSize: number };
export function fitStateLine(text: string): StateLine;
export function graphLayout(view: WorkStatusView): GraphLayout;
export function renderWorkStatus(parts: WorkStatusParts, view: WorkStatusView, previous: ReadonlyMap<string, string>, motion: boolean): Map<string, string>;
