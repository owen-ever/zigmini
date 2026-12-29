export type SendMode = "ultra" | "swarm";
export type ModeCommand = { readonly name: string; readonly source: string };
export function withMode<T extends object>(mode: SendMode | null, data: T): T & { mode?: SendMode };
export function knownMode(value: unknown): SendMode | null;
export function takesMode(draft: string): boolean;
export function offersMode(commands: readonly ModeCommand[] | null, mode: SendMode): boolean;
export function enterMode(ev: { readonly metaKey: boolean; readonly ctrlKey: boolean; readonly altKey: boolean }): SendMode | null;
export function lensMap(width: number): string;
export function bendsBackdrop(nav: { readonly userAgentData?: { readonly brands: readonly { readonly brand: string }[] } }): boolean;
export function ringMask(width: number, thick: number, soft: number, strength: number): string;
export type SendModePage = {
	conv(): string;
	draft(): string;
	commands(): readonly ModeCommand[] | null;
	blocked(): boolean;
	/** No room for the names: only the icons show, in circles. */
	round(): boolean;
	load(): void;
	emptied(): void;
	send(mode: SendMode): void;
	readonly input: HTMLElement;
	readonly sendButton: HTMLElement;
	/** The feImage that carries the lens map, or null where the browser does not bend a backdrop. */
	readonly lens: Element | null;
	readonly mac: boolean;
};
export function mountSendModes(group: HTMLElement, page: SendModePage, random?: () => number): { render(): void; dismiss(): void; tag(mode: SendMode): HTMLElement };
export function riseFrom(row: Element, top: number): void;
