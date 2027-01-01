export interface AttachmentSpan {
	readonly start: number;
	readonly end: number;
	readonly query: string;
	readonly raw: string;
}
export interface OwnerDocument {
	readonly id: string;
	readonly grantId: string;
	readonly name: string;
	readonly format: "html" | "md" | "txt" | "pdf";
	readonly bytes: number;
	readonly sha256: string;
	readonly readMode: "text" | "pages" | "ocr" | "native-document";
	/** Per-grant state the server adds to message frames (absent on older servers). */
	readonly grantRevoked?: boolean;
}
export interface AttachmentItem {
	key: string;
	id?: string;
	revision: number;
	state: string;
	removed?: boolean;
	eventRevision?: number;
	readonly [field: string]: unknown;
}
export interface AttachmentDraft {
	readonly conv: string;
	readonly id: string;
	items: AttachmentItem[];
	submission: null | { id: string; state: string };
	notice: string;
}
export interface AttachmentDrafts {
	get(conv: string): AttachmentDraft;
	reset(conv: string): AttachmentDraft;
	update(event: { readonly conv: string; readonly data: unknown }): boolean;
	ready(draft: AttachmentDraft): boolean;
}
export function attachmentQuery(text: string, caret: number): AttachmentSpan | null;
export function attachmentPath(query: string): { segments: string[]; prefix: string };
export function matchesPrefix(name: string, prefix: string): boolean;
export function replaceAttachmentQuery(text: string, span: AttachmentSpan | null): string;
export function hostFilesSupported(snapshot: unknown): boolean;
export function validDocument(value: unknown): value is OwnerDocument;
export function validAttachmentStatus(value: unknown): boolean;
export function visibleOwnerText(value: unknown): string;
export function createAttachmentDrafts(uuid?: () => string): AttachmentDrafts;
export class HostFileError extends Error { readonly code: string; constructor(code: string); }
export function hostFileRequest(path: string, body?: unknown): Promise<unknown>;
/** Ports of the sent document block: the chat's confirm dialog and the authenticated request; tests inject both. */
export interface DocumentActions {
	readonly request: (path: string, body?: unknown) => Promise<unknown>;
	readonly confirm: (text: string) => boolean;
}
export const documentActions: DocumentActions;
export function sentDocumentBlock(documents: unknown, actions?: DocumentActions): HTMLUListElement;
export interface HostFileUI {
	readonly input: HTMLTextAreaElement;
	readonly menu: HTMLElement;
	readonly tray: HTMLElement;
	readonly note: HTMLElement;
	/** The menu row that attaches a file of the gateway's computer. */
	readonly fileRow: HTMLElement;
}
export interface HostFileContext {
	readonly conv: () => string;
	readonly conversations: () => readonly string[];
	readonly request: (path: string, body?: unknown) => Promise<unknown>;
	readonly closeSlash: () => void;
	readonly selected: (draft: AttachmentDraft, span: AttachmentSpan | null) => void;
	/** Replaces the typed "@" path with a chosen folder's path, then fires the input event. */
	readonly rewrite: (span: AttachmentSpan, text: string) => void;
	readonly retry: (draft: AttachmentDraft) => void;
	/** Shows a text for a short time above a composer (mountRefusalNotice). */
	readonly refuse: (text: string, composer: HTMLElement) => void;
	readonly changed?: () => void;
	readonly locked?: () => boolean;
}
export interface HostFileComposer {
	readonly drafts: AttachmentDrafts;
	readonly visible: boolean;
	readonly composing: boolean;
	current(): AttachmentDraft;
	render(): void;
	refuseSend(reason: "limit" | "pending"): void;
	/** On a Windows gateway says above `composer` that no file can be attached, and answers whether it did. */
	refuseFiles(composer: HTMLElement, files?: readonly Pick<File, "type">[] | null): boolean;
	close(): void;
	open(span?: AttachmentSpan | null): Promise<void>;
	choose(index: number): Promise<void>;
	composition(active: boolean): void;
	input(): void;
	key(event: Pick<KeyboardEvent, "key" | "keyCode" | "isComposing" | "shiftKey">): boolean;
	snapshot(data: unknown, connected?: boolean): void;
	disconnect(): void;
	event(event: { readonly conv: string; readonly data: unknown }): void;
	ready(draft?: AttachmentDraft): boolean;
}
export function mountRefusalNotice(): (text: string, composer: HTMLElement) => void;
export function mountHostFiles(ui: HostFileUI, context: HostFileContext): HostFileComposer;
