import type { ConversationRow } from "./agents.js";

/** The text lookup of web/i18n.js (`t`), handed in so the lines are drawn in the page's language. */
export type Translate = (key: string) => string;

/** The DOM members the locked views use; an HTMLElement fits. */
export interface LockElement<Self> {
	className: string;
	textContent: string | null;
	setAttribute(name: string, value: string): void;
	append(...nodes: Self[]): void;
}

/** The one document member the locked views use; a Document fits. */
export interface LockDocument<E extends LockElement<E>> {
	createElement(tagName: string): E;
}

export function lockedFailure(failure: unknown): boolean;
export function lockedErrorLine(data: unknown, t: Translate): string | null;
export function selectableWhileLocked(conversation: Partial<ConversationRow> | null | undefined): boolean;
export function lockedRow<E extends LockElement<E>>(document: LockDocument<E>, t: Translate): E;
export function lockedPanel<E extends LockElement<E>>(document: LockDocument<E>, t: Translate): E;
