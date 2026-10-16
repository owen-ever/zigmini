export type ReferenceRole = "user" | "assistant";
export type ReferenceSource = { seq: number; role: ReferenceRole; text: string; images: string[] };
export type References = { conv: string | null; items: ReferenceSource[]; locked: boolean; notice: string };
export type AddResult = "added" | "duplicate" | "full" | "locked";
export type InputData = { text: string; images?: string[]; references?: number[] };
export type SendPlan<C> =
	| { kind: "none" }
	| { kind: "blocked"; notice: string }
	| { kind: "upload"; text: string; references: number[] }
	| { kind: "command"; command: C }
	| { kind: "send"; data: InputData };

export const MAX_REFERENCES: number;
export const MAX_IMAGES: number;
export const ROLE_LABELS: Record<ReferenceRole, string>;
export const NOTICES: Record<Exclude<AddResult, "added"> | "images", string>;

export function referenceSource(event: unknown): ReferenceSource | null;
export function referenceLabel(ref: Pick<ReferenceSource, "text" | "images">): string;
export function referenceTitle(ref: Pick<ReferenceSource, "text" | "images">): string;
export function createReferences(): References;
export function addReference(refs: References, conv: string, source: ReferenceSource): AddResult;
export function removeReference(refs: References, seq: number): boolean;
export function clearReferences(refs: References): void;
export function referenceSeqs(refs: References): number[];
export function plannedImages(refs: References, attachments: number): number;
export function inputData(text: string, extra?: { images?: string[]; references?: number[] }): InputData;
export function planSend<C>(text: string, refs: References, parseCommand: (text: string) => C | null, attachments?: number): SendPlan<C>;
export function sentReferences(data: unknown): ReferenceSource[];

export function markReferenceable(row: HTMLElement, source: ReferenceSource): void;
export function rowSource(row: Element | null | undefined): ReferenceSource | null;
export function renderReferenceTray(
	parts: { tray: HTMLElement; list: HTMLElement; note: HTMLElement },
	refs: References,
	onRemove: (seq: number, chip: HTMLElement) => void,
	labels?: Record<ReferenceRole, string>,
): void;
export function sentReferenceBlock(list: readonly ReferenceSource[], labels?: Record<ReferenceRole, string>): HTMLElement;
