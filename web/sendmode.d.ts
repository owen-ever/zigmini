export type SendMode = "ultra" | "swarm";
export type ModeCommand = { readonly name: string; readonly source: string };
export function withMode<T extends object>(mode: SendMode | null, data: T): T & { mode?: SendMode };
export function knownMode(value: unknown): SendMode | null;
export function takesMode(draft: string): boolean;
export function offersMode(commands: readonly ModeCommand[] | null, mode: SendMode): boolean;
export function enterMode(ev: { readonly metaKey: boolean; readonly ctrlKey: boolean; readonly altKey: boolean }): SendMode | null;
/** The degrees the ring leans, 0 to 42; `room` is the height above the middle of the send button. */
export function leanFor(room: number): number;
export function lensMap(): string;
export function bendsBackdrop(nav: { readonly userAgentData?: { readonly brands: readonly { readonly brand: string }[] } }): boolean;
export type SendModePage = {
	conv(): string;
	draft(): string;
	commands(): readonly ModeCommand[] | null;
	/** Whether the conversation starts works. */
	works(): boolean;
	blocked(): boolean;
	load(): void;
	emptied(): void;
	/** Sends the draft; null is a plain send. */
	send(mode: SendMode | null): void;
	readonly input: HTMLElement;
	readonly sendButton: HTMLElement;
	readonly stopButton: HTMLElement;
	/** What lies over the page while the ring is open and takes every other press: it closes the ring. */
	readonly outside: HTMLElement;
	/** The two scroll buttons, which step up where the upper button would lie on them. */
	readonly nav: HTMLElement;
	/** The feImage that carries the lens map, or null where the browser does not bend a backdrop. */
	readonly lens: Element | null;
	readonly mac: boolean;
};
export type SendModes = {
	render(): void;
	/** A press on the send button: true when it opened the ring, false when the draft goes the plain way. */
	press(): boolean;
	close(): void;
	/** Holds the ring open for the tour; nothing is sent from it then. */
	show(on: boolean): void;
	tag(mode: SendMode): HTMLElement;
};
export function mountSendModes(group: HTMLElement, page: SendModePage, random?: () => number): SendModes;
export function riseFrom(row: Element, top: number): void;
