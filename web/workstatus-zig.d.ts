import type { Zig, ZigState } from "./zig.js";

export const SLOT_HUES: readonly string[];
export const HUB_FIGURE: { readonly scale: number; readonly rise: number };
export const MINI_FIGURE: { readonly scale: number; readonly x: number; readonly y: number };

export interface FigureRow { readonly state: string; readonly waitingFor?: string | null }
export interface FigureView { readonly publisher: { readonly state: string } | null; readonly slots: readonly (FigureRow | null)[] }
export function miniState(row: FigureRow, lost: boolean): ZigState;
export function hubState(view: FigureView, lost: boolean): ZigState;

/** What the figures ask the page for. */
export interface FigureClock {
	frame(run: (now: number) => void): number;
	dropFrame(id: number): void;
	later(run: () => void, ms: number): number;
	drop(id: number): void;
	hidden(): boolean;
	onHidden(run: () => void): void;
	onSeen(node: Element, run: (seen: boolean) => void): void;
}
export type HubShape = "flat" | "dots" | "none";
export interface FigureUpdate {
	readonly view: FigureView;
	readonly layout: { readonly hub: { readonly x: number; readonly y: number }; readonly slots: readonly ({ readonly index: number; readonly x: number; readonly y: number } & ({ readonly empty: true } | ({ readonly empty: false; readonly key: string } & FigureRow)))[] };
	readonly links: ReadonlyMap<string, Pick<SVGPathElement, "getTotalLength" | "getPointAtLength">>;
	readonly fresh: ReadonlySet<string>;
	readonly returned: readonly string[];
	readonly lost: boolean;
	readonly motion: boolean;
}
export interface Figures {
	onPose: ((state: ZigState) => void) | null;
	onStep: (() => void) | null;
	onArrive: (() => void) | null;
	readonly hub: Zig | null;
	readonly shape: HubShape;
	setShown(on: boolean): void;
	setHub(as: HubShape): void;
	update(now: FigureUpdate): void;
}
export function createFigures(layer: SVGElement, clock?: FigureClock): Figures;
