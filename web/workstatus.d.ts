import type { SessionState, WorkModelView, WorkState, WorkStatusData, WorkStatusItem } from "../src/work-status.ts";
import type { Figures } from "./workstatus-zig.js";

/**
 * Improvement 514: the heavy slots the gateway allows now, the slots in use and the reason word of the limit, as the feed
 * carries them while the gateway sizes the slots itself. Improvement 993: the most slots this computer allows and what it lacks for one
 * more; absent from an older gateway.
 */
export interface HeavyCapacity {
	readonly total: number;
	readonly used: number;
	readonly reason: string;
	readonly ceiling?: number;
	readonly lacks?: string;
}

/** The gateway's feed as the page keeps it after the protocol boundary; the capacity is absent when the gateway sends none. */
export type ParsedWorkStatus = Omit<WorkStatusData, "heavyCapacity"> & { readonly heavyCapacity?: HeavyCapacity };

/** Mutable display state owned by the browser for one socket connection at a time. */
export interface WorkStatusState {
	generation: number;
	snapshotSeen: boolean;
	current: ParsedWorkStatus | null;
}

export interface WorkStatusRow {
	readonly key: string;
	readonly id: string;
	readonly kind: WorkStatusItem["kind"];
	readonly kindLabel: string;
	readonly title: string;
	readonly state: SessionState | WorkState;
	/** What a waiting work waits for, as the gateway tells it, or null. */
	readonly waitingFor: string | null;
	readonly stateLabel: string;
	readonly owner: string | null;
	readonly updatedAt: string;
	readonly when: string;
	/** The card can be cleared: completed or cancelled (not broken, bug 597, nor failed, bug 624). */
	readonly clearable: boolean;
	readonly reported: number;
	/**
	 * The card's reason line, or null: the gateway watcher's line. Bug 767: for a work that waits for its next instruction the
	 * page's own line comes first.
	 */
	readonly note: string | null;
	/** Improvement 349: the model a work was assigned with, or null without a record (always null for a session). */
	readonly model: WorkModelView | null;
	/** The assigned model a work's card shows ("no record" without one); null for a session. */
	readonly modelText: string | null;
	/** Work 3b1ff69b: the session's changed model and the running sub-tasks' models, or null without them. */
	readonly modelExtra: string | null;
	/** Improvement 371: the heavy slots the row's session holds or waits for, or null. */
	readonly heavy: HeavyUses | null;
	/**
	 * One detail line for each heavy slot use, held slots first. Improvement 514: then the capacity line, on a row that holds
	 * or waits and on the main session, while the gateway sends its capacity. Empty without a line.
	 */
	readonly heavyLines: readonly string[];
}

/** Improvement 371: the heavy slots a session holds and waits for (`heavy` of a work.status item). */
export type HeavyUses = NonNullable<WorkStatusItem["heavy"]>;

/** A card's heavy slot tag: its label, its width in drawing units, and whether the session only waits. */
export interface HeavyMark {
	readonly waiting: boolean;
	readonly label: string;
	readonly w: number;
}

/** A heavy slot tag at its place: on a work card, or under the hub for the main session. */
export interface PlacedHeavyMark extends HeavyMark {
	readonly x: number;
	readonly y: number;
	readonly h: number;
}

export const HEAVY_MARK: {
	readonly units: number; readonly unitPx: number; readonly pad: number; readonly h: number; readonly baseline: number;
	readonly card: { readonly inset: number; readonly top: number }; readonly hub: { readonly gap: number };
};
export function heavyMark(heavy: HeavyUses | null | undefined): HeavyMark | null;
export function heavyLines(heavy: HeavyUses | null | undefined, now: number): string[];

export function modelLabel(model: WorkModelView | null): string;
export function modelExtra(item: Pick<WorkStatusItem, "currentModel" | "childModels">): string | null;
export function modelLine(row: Pick<WorkStatusRow, "modelText" | "modelExtra">): string | null;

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
	readonly stateLine: CardState;
	readonly heavyMark: PlacedHeavyMark | null;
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
	/** Improvement 371: the main session's heavy slot tag under the hub, or null without a use. */
	readonly hubMark: PlacedHeavyMark | null;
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
	/** A press on a card that cannot be cleared; without it such a card is a picture. */
	readonly onOpen?: (workId: string) => void;
	/** Opens the conversation of a work. With it every card does that, a finished one too. */
	readonly onTalk?: (workId: string) => void;
	/** The profile nickname on the user card ("나" when absent). */
	readonly userName?: string;
	/** The agent's name (gateway main) on the hub when WebGL is unavailable. */
	readonly agentName?: string;
}

/** The particle hub handle from workstatus-gl.js. */
export interface HubEffects {
	update(frame: { width: number; height: number; hub: { x: number; y: number; r: number }; live: boolean }): void;
	pulse(kind: "ws-receive" | "ws-hear" | "ws-pulse"): void;
	setActive(active: boolean): void;
	destroy(): void;
}

export function setHubEffects(effects: HubEffects | null): void;
/** Whether the user chose a picture for the agent; the hub then shows it, or a plain ring, instead of Zig. */
export function setHubPicture(own: boolean): void;
/** Zig and the minis, once the drawing stands. */
export function drawnFigures(): Figures | null;
export const SLOT_COUNT: number;
export const FOLD_KEY: string;
export function readFolded(storage: Pick<Storage, "getItem">): boolean;
export function writeFolded(storage: Pick<Storage, "setItem">, folded: boolean): void;
export function foldLabel(folded: boolean): string;
export const SHOT_PERIOD_S: number;
export const SHOT_TRAVEL: number;
export const USER_MSG_S: number;
export function signalUserMessage(parts: WorkStatusParts, motion: boolean): boolean;
export function incomingReports(previous: ReadonlyMap<string, string>, view: WorkStatusView): { slots: number[]; offBoard: number };
export const GRAPH: {
	readonly width: number; readonly height: number; readonly chipW: number; readonly chipH: number; readonly rowGap: number; readonly top: number; readonly hubR: number; readonly portR: number;
};
export const CHILD_WAIT_LABEL: string;
export const STATE_LABELS: Readonly<Record<SessionState | WorkState, string>>;
export function stateWord(item: { readonly state: string; readonly waitingFor?: string; readonly stopped?: boolean }): string;
export function parseWorkStatus(value: unknown): ParsedWorkStatus | null;
export function createWorkStatus(): WorkStatusState;
export function beginGeneration(status: WorkStatusState): number;
export function endGeneration(status: WorkStatusState, generation: number): boolean;
export function applyWorkStatusSnapshot(status: WorkStatusState, generation: number, data: unknown): boolean;
export function applyWorkStatusEvent(status: WorkStatusState, generation: number, data: unknown): boolean;
export function relativeTime(iso: string, now: number): string;
export function workStatusView(status: WorkStatusState, conversationTitles: ReadonlyMap<string, string>, now: number): WorkStatusView;
export function captionText(view: WorkStatusView): string;
export function fitLabel(text: string, units: number): string;
/** `lastUnits`: the width a last line is shortened to when the text is longer. */
export function fitLines(text: string, units: number, maxLines: number, lastUnits?: number): string[];
/** Bug 465: the card's state line, drawn at [size]px; [full] is false when [text] is the state shortened. */
export interface StateLine {
	readonly text: string;
	readonly size: number;
	readonly full: boolean;
}
/** The state beside the mini of a card: one line, or two at the full size; [full] is false when the last one is shortened. */
export interface CardState {
	readonly lines: readonly string[];
	readonly size: number;
	readonly full: boolean;
}
export const STATE_LINE: { readonly units: number; readonly size: number; readonly minSize: number };
export function fitStateLine(text: string): StateLine;
export function graphLayout(view: WorkStatusView): GraphLayout;
export function renderWorkStatus(parts: WorkStatusParts, view: WorkStatusView, previous: ReadonlyMap<string, string>, motion: boolean): Map<string, string>;
