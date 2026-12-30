import type { LogoState } from "./logo-state.js";

/** One way to draw the logo. web/logo.js gives it its place and its clock. */
export interface LogoArt {
	readonly el: Element;
	/** Pictures a second while it moves. */
	readonly fps: number;
	/** Rejects where this browser cannot draw it. Without it the drawing is ready at once. */
	readonly ready?: Promise<unknown>;
	/** The seconds until something moves by itself: 0 while it moves, Infinity while it stands still. */
	readonly idle: number;
	/** The next state; the motion to it follows with step(). */
	set(state: LogoState): void;
	/** One picture, dt seconds after the last one. */
	step(dt: number): void;
	/** The still picture of its state, at once. */
	settle(): void;
	/** Drops what it listens to. */
	remove(): void;
}

/** Draws the logo beside the name in `el`, which keeps the name as its text; it follows the look of the page. */
export function mountLogo(el: HTMLElement, page: {
	readonly win: Window & typeof globalThis; readonly random?: () => number; readonly now?: () => Date;
}): { show(state: LogoState): void };
