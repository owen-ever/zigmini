export const NICKNAME_KEY: string;
export const DEFAULT_NICKNAME: string;
export const NICKNAME_MAX: number;
export function normalizeNickname(value: unknown): string;
export function readNickname(storage: Pick<Storage, "getItem">): string;
export function writeNickname(storage: Pick<Storage, "setItem">, value: unknown): string;
export function nicknameInitial(name: string): string;
export const AGENT_NAME_KEY: string;
export const DEFAULT_AGENT_NAME: string;
export const AGENT_NAME_WIDTH: number;
export function displayWidth(text: string): number;
export function normalizeAgentName(value: unknown): string;
export function agentNameFits(value: unknown): boolean;
export function readAgentName(storage: Pick<Storage, "getItem">): string;
export function writeAgentName(storage: Pick<Storage, "setItem">, value: unknown): string;
export const DEFAULT_AGENT_AVATAR: string;
/** The DOM surface renderAgentAvatar draws on; an HTMLElement fits. */
export type AvatarElement = {
	textContent: string | null;
	querySelector(selectors: "img"): IconImage | null;
	replaceChildren(...nodes: IconImage[]): void;
	ownerDocument: { createElement(tagName: "img"): IconImage };
};
export type IconImage = { alt: string; getAttribute(name: "src"): string | null; setAttribute(name: "src", value: string): void };
/** A chat row as the agent functions read it; an HTMLElement fits. */
export type AgentRow = {
	querySelector(selectors: ".msg-name.bot"): { textContent: string | null } | null;
	querySelector(selectors: ".bot-avatar"): AvatarElement | null;
	querySelector(selectors: string): unknown;
};
export function renderAgentAvatar(avatar: AvatarElement, iconUrl: string | null | undefined, iconText?: string | null): void;
export function nameAgentRows(rows: Iterable<AgentRow>, agentName: string): void;
export function iconAgentRows(rows: Iterable<AgentRow>, iconUrl: string | null | undefined, iconText?: string | null): void;
export function editNickname(
	nameEl: HTMLElement,
	current: string,
	onSave: (value: string) => string,
	options?: { label?: string; fits?: (value: string) => boolean; onReject?: (value: string) => void },
): boolean;
