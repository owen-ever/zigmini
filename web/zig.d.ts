export type ZigState = "wait" | "rest" | "listen" | "work" | "hand" | "call" | "talk" | "done" | "hurt" | "lost";
export type Point = readonly [x: number, y: number, radius?: number];
export type Pose = Record<"wt" | "wb" | "top" | "bot" | "sl" | "lean" | "rot" | "dy" | "eye" | "open" | "happy" | "gx" | "gy" | "mw" | "md" | "mz" | "bx" | "by" | "bk" | "br" | "bm" | "bs" | "gray" | "fs", number>;
export type Gaze = readonly [x: number, y: number];
export type Attributes = Record<string, string | number>;
export interface PoseOptions { readonly calm?: boolean; readonly tight?: boolean; readonly loud?: boolean; readonly base?: Partial<Pose> | null }
export interface Mini { readonly x: number; readonly hw: number; readonly top: number; readonly r?: number; readonly color: string; readonly grow?: boolean; readonly ink?: string }
export interface ZigOptions extends PoseOptions { readonly minis?: readonly Mini[]; readonly skin?: string; readonly gold?: string; readonly ink?: string; readonly mouth?: boolean; readonly follows?: boolean }
export const C: Readonly<Record<"zig" | "bolt" | "night" | "day" | "boltDay", string>>;
export const MINI: readonly string[];
export const BASE: Readonly<Pose>;
export const BLINK_S: number;
export const THROW_S: number;
export const TRACE: readonly number[];
export function mix(a: number, b: number, t: number): number;
export function cap(x: number, low?: number, high?: number): number;
export function F(x: number): number;
export function tint(a: string, b: string, t: number): string;
export function el(name: string, attributes?: Attributes, parent?: Element | null): SVGElement;
export function put(node: Element, attributes: Attributes): void;
export function shape(points: readonly Point[]): string;
export function boltShape(round?: number): string;
export function bodyShape(pose: Pose): string;
export function at(x: number, y: number, scale: number, turn?: number): string;
export function hop(q: number, length: number): number;
export function poseOf(state: ZigState, q: number, options?: PoseOptions): Pose;
export function approach(v: Pose, speed: Partial<Pose>, to: Pose, q: number, dt: number): void;
export function nextBlink(): number;
export function lids(open: number, blink: number): number;
export function eyesOf(v: Pose, gaze: Gaze, open: number): readonly Readonly<Record<"ring" | "light" | "line", Attributes>>[];
export function mouthOf(v: Pose, gaze: Gaze, q: number): string;
export function traceOf(length: number, q: number, calm: boolean, strength?: number): { readonly d: string; readonly opacity: number };
export function voiceWave(i: number, v: Pose, q: number, calm: boolean, reach?: (z: number) => number): { readonly d: string; readonly strength: number };
export function callWave(i: number, q: number, calm: boolean): { readonly d: string; readonly opacity: number };
export function throwAt(i: number): number;
export function followPointer(): void;
export function gazeAt(node: Element, state: ZigState): Gaze | null;
export class Zig {
	constructor(into: Element, state: ZigState, options?: ZigOptions);
	state: ZigState;
	q: number;
	v: Pose;
	calm: boolean;
	blink: number;
	readonly gaze: Gaze;
	readonly crew: readonly { readonly awake: number }[];
	readonly body: SVGElement;
	readonly bolt: SVGElement;
	readonly halves: readonly SVGElement[];
	readonly waves: readonly SVGElement[];
	readonly marks: readonly { readonly length: number; readonly path: SVGElement }[];
	set(state: ZigState): void;
	settle(): void;
	draw(dt: number): void;
	move(dt: number): void;
}
