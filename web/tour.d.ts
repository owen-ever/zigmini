import type { UiLanguage } from "./i18n.js";

export type TourAdvance = "input" | "click" | "edit" | "next";
/** The anchor of one manual section in the manual of each UI language. */
export type TourLink = Readonly<Record<UiLanguage, string>>;
/** A web page and the dictionary key of the link to it. */
export interface TourSite {
	readonly href: string;
	readonly text: string;
}
export interface TourStep {
	readonly id: string;
	readonly target: string;
	readonly or?: string;
	readonly needs?: string;
	readonly macOnly?: boolean;
	readonly advance: TourAdvance;
	readonly next?: boolean;
	readonly hit?: string;
	readonly screen?: "chat" | "settings";
	readonly pane?: string;
	readonly elsewhere?: "settings";
	readonly opens?: "agents" | "sendModes";
	readonly within?: string;
	readonly text?: readonly string[];
	readonly also?: { readonly text: string; readonly needs: string };
	readonly site?: TourSite;
	readonly link?: TourLink;
}
export interface TourCover {
	readonly id: string;
	readonly open: string;
	readonly close: string;
}
export interface TourStorage {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
}
export type TourReason = "running" | "finished" | "skipped";
export interface TourState {
	readonly at: number;
	readonly done: boolean;
	readonly reason: TourReason;
}
export type Box = { left: number; top: number; right: number; bottom: number };
export type Size = { width: number; height: number };
export interface TourController {
	readonly start: () => void;
	readonly skip: () => void;
	readonly active: () => boolean;
	readonly step: () => number;
}
export const TOUR_DONE_KEY: string;
export const TOUR_ID: string;
export const HOLE_PAD: number;
export const BUBBLE_GAP: number;
export const BUBBLE_MARGIN: number;
export const TOUR_STEPS: readonly TourStep[];
export const COVERS: readonly TourCover[];
export function readTourDone(storage: Pick<TourStorage, "getItem">): boolean;
export function writeTourDone(storage: Pick<TourStorage, "setItem">): void;
export function autoStartWanted(storage: Pick<TourStorage, "getItem">): boolean;
export function startState(): TourState;
export function tourTransition(state: TourState, action: "advance" | "skip", count?: number): TourState;
export function stepLabel(at: number, count: number): string;
export function advanceMode(step: Pick<TourStep, "advance">, hasHit: boolean): TourAdvance;
export function nextShown(mode: TourAdvance, step: Pick<TourStep, "next">): boolean;
export const TOUR_STEP_ATTR: string;
export const TOUR_TEXT_ATTR: string;
export const MANUAL_ANCHOR_ATTR: string;
export function lineKeys(step: Pick<TourStep, "id" | "text">): readonly string[];
export function linkAnchor(step: Pick<TourStep, "link">, lang: UiLanguage): string | null;
export function hintKey(mode: TourAdvance, next?: boolean): string;
export type TourKeyPlace = "shielded" | "input" | "row" | "other";
export type TourKeyAction = "skip" | "tab" | "block" | "activate";
export function keyAction(mode: TourAdvance, key: string, place: TourKeyPlace, shift?: boolean): TourKeyAction | null;
export function cycleIndex(length: number, at: number, shift: boolean): number;
export function holeBox(rects: readonly Box[], view: Size, pad?: number): Box | null;
export function shadeRects(hole: Box, view: Size): { top: Box; right: Box; bottom: Box; left: Box };
export function placeBubble(hole: Box, size: Size, view: Size): { left: number; top: number; side: "below" | "above" };
/** Shows a screen of the menu; `pane` is the part of the settings to show. */
export type TourOpen = (screen: string, pane?: string) => void;
export function installTour(doc: Document, win: Window & typeof globalThis, storage: TourStorage, open: TourOpen, showModes: (on: boolean) => void): TourController;
