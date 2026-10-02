import type { ConversationActivity } from "../src/protocol.ts";

/** Mutable display state owned by the browser for one socket connection at a time. */
export interface ActivityState {
	generation: number;
	snapshotSeen: boolean;
	readonly byConv: Map<string, ConversationActivity>;
}

export function createActivity(): ActivityState;
export function parseActivity(value: unknown): ConversationActivity | null;
export function beginGeneration(activity: ActivityState): number;
export function endGeneration(activity: ActivityState, generation: number): boolean;
export function applyActivitySnapshot(activity: ActivityState, generation: number, data: unknown): boolean;
export function applyActivityEvent(activity: ActivityState, generation: number, conv: unknown, data: unknown): boolean;
export function activityFor(activity: ActivityState, conv: string): ConversationActivity | null;
export function isBusy(activity: ActivityState, conv: string): boolean;
export function isUnknown(activity: ActivityState, conv: string): boolean;
