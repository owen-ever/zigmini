export const NICKNAME_KEY: string;
export const DEFAULT_NICKNAME: string;
export const NICKNAME_MAX: number;
export function normalizeNickname(value: unknown): string;
export function readNickname(storage: Pick<Storage, "getItem">): string;
export function writeNickname(storage: Pick<Storage, "setItem">, value: unknown): string;
export function nicknameInitial(name: string): string;
export function editNickname(nameEl: HTMLElement, current: string, onSave: (value: string) => string): boolean;
