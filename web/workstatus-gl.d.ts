import type { Pose } from "./zig.js";
import type { HubEffects } from "./workstatus.js";
import type { Figures } from "./workstatus-zig.js";

export type Dot = readonly [x: number, y: number, size: number];
export const DOT_LIMIT: number;
export const VIEW: { readonly x: number; readonly y: number; readonly size: number };
export const RASTER: number;
export function dotsOf(data: ArrayLike<number>, pose: Pose): readonly [body: Dot[], bolt: Dot[], lights: Dot[]];
export function packed(parts: readonly Dot[][], pose: Pose): { readonly at: Float32Array; readonly size: Float32Array; readonly pose: Pose };
export function createHubEffects(graph: HTMLElement, page: {
	readonly reducedMotion: MediaQueryList; readonly figures: Figures; readonly iconUrl: string; readonly onLost?: () => void;
}): Promise<(HubEffects & { setIcon(url: string): Promise<void> }) | null>;
