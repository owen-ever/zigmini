type CopyIo = { clipboard?: Pick<Clipboard, "writeText"> | undefined; execCopy: (text: string) => boolean };
type CopyDocument = {
	createElement(tag: "textarea"): { value: string; style: { cssText: string }; setAttribute(name: string, value: string): void; select(): void; remove(): void };
	activeElement: { focus?: (options?: FocusOptions) => void } | null;
	body: { append(node: unknown): void };
	execCommand(command: string): boolean;
};

export const ID_COPIED: string;
export const ID_COPY_FAILED: string;
export function workIdOf(target: unknown): string | null;
export function legacyCopy(doc: CopyDocument, text: string): boolean;
export function copyWorkId(text: string, io: CopyIo): Promise<boolean>;
export function onWorkCardMenu(event: { target: unknown; preventDefault(): void }, io: CopyIo): Promise<{ id: string; ok: boolean } | null>;
export function copyNotice(result: { id: string; ok: boolean }): string;
export function setupWorkIdCopy(graph: HTMLElement): void;
