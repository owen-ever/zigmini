export type Theme = "light" | "dark" | "system";
export type Spec = "low" | "basic" | "high";
export interface Look { readonly theme: Theme; readonly spec: Spec }
export interface LookStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
export const THEME_KEY: string;
export const SPEC_KEY: string;
export const THEMES: readonly Theme[];
export const SPECS: Readonly<Record<Spec, string>>;
export type StepsChat = "main" | "work";
export const STEPS_KEYS: Readonly<Record<StepsChat, string>>;
export function readLook(storage: Pick<LookStorage, "getItem">): Look;
export function writeTheme(storage: Pick<LookStorage, "setItem">, theme: Theme): void;
export function writeSpec(storage: Pick<LookStorage, "setItem">, spec: Spec): void;
export function readSteps(storage: Pick<LookStorage, "getItem">, chat: StepsChat): boolean;
export function writeSteps(storage: Pick<LookStorage, "setItem">, chat: StepsChat, shown: boolean): void;
export function applyLook(root: Pick<HTMLElement, "setAttribute" | "removeAttribute" | "toggleAttribute">, look: Look): void;
