import type { HeldState, AllowedValue } from "../src/security-allow.ts";
import type { HeldMessage } from "../src/security-check.ts";
import type { SecurityBaselineTerm } from "../src/store.ts";

export const HELD_PATH: "/api/security-check/held";
export const ALLOWED_PATH: "/api/settings/security-check/allowed-values";
export const BASELINE_PATH: "/api/settings/security-check/baseline";
export type HeldDetail = HeldState & Partial<Pick<HeldMessage, "occurrences" | "draft">>;
export interface Entry {
	held: HeldDetail;
	busy: boolean;
	uncertain: boolean;
	draft: string | undefined;
	restored: boolean;
	request?: {
		readonly send: boolean; readonly remember?: true;
		readonly expectedRevision: number; readonly submissionId: string;
	};
}
export type Fetcher = (path: string, init: RequestInit) => Promise<Pick<Response, "ok" | "status" | "json">>;
export function completeDetail(held: HeldDetail): boolean;
export function canRestoreHeld(held: HeldState, composer: { conv: string; text: string; images: number; references: number }): boolean;
export function heldView(entry: Entry, online: boolean, supported: boolean): {
	status: HeldState["status"]; remembered: boolean | null; approve: boolean; cancel: boolean; check: boolean; hide: boolean;
};
export function createSecurityInbox(fetcher: Fetcher, changed?: () => void): {
	entries: Map<string, Entry>; hidden: Set<string>;
	merge(held: HeldDetail, confirmed?: boolean): boolean;
	refresh(): Promise<void>; detail(id: string): Promise<void>; decide(id: string, send: boolean): Promise<void>;
	view(id: string): ReturnType<typeof heldView>;
	supported(value: boolean): void; connect(): Promise<void>; disconnect(): void; hide(id: string): boolean;
};
export function createAllowedValues(fetcher: Fetcher, changed?: () => void): {
	state: { revision: number; values: AllowedValue[]; online: boolean; busy: boolean; loading: boolean; error: string; notice: string; ready: boolean };
	refresh(): Promise<void>; connect(): Promise<void>; disconnect(): void; updated(revision: number): void;
	remove(id?: string | null): Promise<void>;
	setScope(id: string, repo: boolean): Promise<boolean>;
};
export type AllowScope = NonNullable<AllowedValue["scopes"]>[number];
export function repoAllowed(value: Pick<AllowedValue, "scopes">): boolean;
export function scopesFor(repo: boolean): AllowScope[];
export function repoScopeBlock(value: string, auto: BaselineState["auto"]): string;
export interface BaselineState {
	revision: number; terms: SecurityBaselineTerm[]; auto: { home: string; user: string } | null;
	exportedAt: string | null; exportError: string | null;
	online: boolean; busy: boolean; loading: boolean; error: string; notice: string; ready: boolean;
}
export function createSecurityBaseline(fetcher: Fetcher, changed?: () => void): {
	state: BaselineState;
	refresh(): Promise<void>; connect(): Promise<void>; disconnect(): void; updated(revision: number): void;
	add(value: string): Promise<boolean>; remove(id: string): Promise<boolean>;
};
