export const DEFAULT_AGENT_ICON: string;
export const AGENT_ICON_KEY: string;
export const ICON_TYPES: readonly string[];
export const ICON_MAX_BYTES: number;
export const ICON_SIDE: number;
export function agentIconUrl(version: unknown): string;
export function iconFileProblem(file: { type?: string; size: number } | null | undefined): string | null;
export function squareCrop(width: number, height: number): { sx: number; sy: number; size: number };
export function readAgentIcon(storage: Pick<Storage, "getItem">): string | null;
export function writeAgentIcon(storage: Pick<Storage, "setItem" | "removeItem">, version: unknown): string | null;
export function editAgentIcon(
	host: HTMLElement,
	currentUrl: string,
	handlers: { onSave: (png: Blob) => Promise<void>; onReset: () => Promise<void> },
): boolean;
