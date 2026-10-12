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
export function editNickname(
	nameEl: HTMLElement,
	current: string,
	onSave: (value: string) => string,
	options?: { label?: string; fits?: (value: string) => boolean; onReject?: (value: string) => void },
): boolean;
