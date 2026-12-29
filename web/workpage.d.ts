import type { WorkStatusRow, WorkStatusView } from "./workstatus.js";

/** The states by their urgency, the most urgent first. */
export const URGENCY: readonly string[];
/** The states that are a problem, in the order of their counts. */
export const TROUBLE: readonly string[];

export function mostUrgent<T extends Pick<WorkStatusRow, "state" | "updatedAt">>(rows: readonly T[]): T | null;
export function troubleCounts(rows: readonly Pick<WorkStatusRow, "state">[]): { state: string; count: number }[];
export function otherProblems<T extends Pick<WorkStatusRow, "id" | "state">>(rows: readonly T[], shownId: string): T[];

export interface WorkPageDeps {
	/** #work-counts, #work-notes and #work-detail of web/index.html. */
	readonly counts: HTMLElement;
	readonly notes: HTMLElement;
	readonly detail: HTMLElement;
	/** GET /api/works/<id>: the response, or a rejection when the gateway cannot be reached. */
	readonly fetchDetail: (id: string) => Promise<{ readonly status: number; json(): Promise<unknown> }>;
	/** Copies a work ID. With a boolean answer the detail says the result in words; with none it says nothing. */
	readonly copyId: (id: string) => Promise<boolean | void> | boolean | void;
	/** Opens the inbox at the decision with this id. */
	readonly openInbox: (decisionId: string) => void;
	readonly reconnect: () => void;
	readonly now: () => number;
	/** The name of the default agent, the owner of a work of the main conversation. */
	readonly agentName: () => string;
	/** Whether the detail shows as a layer over the screen; by default a page of web/pages.js PHONE px and below. */
	readonly layered?: () => boolean;
}

export interface WorkPageState {
	/** The board as workStatusView gives it. */
	readonly view: Pick<WorkStatusView, "mode" | "slots">;
	readonly online: boolean;
	/** When the page last heard from the gateway, in ms; null when never. */
	readonly lastAt: number | null;
	/** The decisions that wait; one with the work's id shows "Handle it in the inbox". */
	readonly decisions: readonly { readonly id: string; readonly workId: string | null }[];
}

export interface WorkPage {
	/** Draws the counts, the notes and the detail. The detail of a work is asked only while #work-detail is not hidden. */
	update(state: WorkPageState): void;
	/** Picks the work of the detail; null, or an id that is not on the board, gives the detail back to the most urgent work. */
	select(id: string | null): void;
}

export function createWorkPage(deps: WorkPageDeps): WorkPage;
