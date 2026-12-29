export type Theme = "light" | "dark" | "system";
export interface Look { readonly theme: Theme; readonly lite: boolean }
export interface LookStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
export const THEME_KEY: string;
export const LITE_KEY: string;
export const THEMES: readonly Theme[];
export function readLook(storage: Pick<LookStorage, "getItem">): Look;
export function writeTheme(storage: Pick<LookStorage, "setItem">, theme: Theme): void;
export function writeLite(storage: Pick<LookStorage, "setItem">, lite: boolean): void;
export function applyLook(root: Pick<HTMLElement, "setAttribute" | "removeAttribute" | "toggleAttribute">, look: Look): void;
