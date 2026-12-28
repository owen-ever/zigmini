import type { OptionCommand } from "./commands.js";
import type { Sentence } from "./i18n.js";

export const VOICE_SETTING_PATH: string;
export const VOICE_INSTALL_PATH: string;
export interface VoiceInstallProgress { state: "idle" | "running" | "done" | "failed"; step: string | null; index: number; total: number; message: string; error?: string }
export interface VoiceInstallStatus { installable: boolean; installed?: boolean; estimateBytes?: number; progress?: VoiceInstallProgress }
export function voiceInstallView(status: unknown): { hidden: boolean; text: string; disabled: boolean };
export function installStatusWith(status: VoiceInstallStatus | null, progress: VoiceInstallProgress): VoiceInstallStatus;
export const VOICE_OFF_CLASS: string;
export const VOICE_CONTROL_IDS: readonly string[];
export const VOICE_COMMANDS: readonly string[];
export const VOICE_SETTING_COMMANDS: readonly string[];
export const VOICE_DISABLED_LINE: string;
export const VOICE_OFF_STATUS_LINE: string;
export const TTS_KEY: string;
export const CLAP_KEY: string;
export function voiceEnabledFrom(body: unknown): boolean | null;
export function voiceUnsupportedFrom(body: unknown): Sentence | null;
/** The answer body, or null for a failed read. */
export function fetchVoiceSetting(fetchFn: (path: string, init: { cache: "no-store" }) => Promise<{ ok: boolean; json(): Promise<unknown> }>): Promise<unknown>;
export function visibleCommands<T extends { name: string }>(commands: readonly T[], enabled: boolean): readonly T[];
export function supportedCommands<T extends { name: string }>(commands: readonly T[], unsupported: Sentence | null): readonly T[];
export function needsVoice(command: OptionCommand | null | undefined): boolean;
export function unsupportedReply(command: OptionCommand | null | undefined, unsupported: Sentence | null): string | null;
export function restorePlan(storage: Pick<Storage, "getItem">, micAvailable: boolean): { clap: boolean; tts: boolean };
export function voiceToggleView(enabled: boolean): { text: string; pressed: boolean };
export function voiceBlockView(unsupported: Sentence | null): { disabled: boolean; reason: string };
/** The key or the press the open note hears; a DOM KeyboardEvent or PointerEvent fits. */
export interface VoiceBlockEvent { readonly key?: string; readonly target: unknown; preventDefault(): void; stopPropagation(): void }
/** The nodes of the blocked toggle (an HTMLElement fits each) and the document that hears what closes the note. */
export interface VoiceBlockDeps {
	readonly doc: {
		addEventListener(type: "keydown" | "pointerdown", listener: (event: VoiceBlockEvent) => void, capture: boolean): void;
		removeEventListener(type: "keydown" | "pointerdown", listener: (event: VoiceBlockEvent) => void, capture: boolean): void;
	};
	readonly toggle: { disabled: boolean };
	readonly why: { hidden: boolean; onclick: ((event: never) => unknown) | null; setAttribute(name: string, value: string): void };
	readonly note: { hidden: boolean; textContent: string | null };
	/** Puts the opened note on the screen. */
	readonly place: () => void;
}
export function mountVoiceBlock(deps: VoiceBlockDeps): { render(unsupported: Sentence | null): void; close(): void };
export function voiceSettingRequest(enabled: boolean): { method: "PUT"; headers: { "content-type": "application/json" }; body: string };
export function refusalText(status: number, body: unknown): string;
export function optionStatusLine(voiceEnabled: boolean, state: { tts: boolean; wake: boolean; clap: boolean }): string;
