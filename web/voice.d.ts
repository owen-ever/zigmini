import type { OptionCommand } from "./commands.js";

export const VOICE_SETTING_PATH: string;
export const VOICE_OFF_CLASS: string;
export const VOICE_CONTROL_IDS: readonly string[];
export const VOICE_COMMANDS: readonly string[];
export const VOICE_DISABLED_LINE: string;
export const VOICE_OFF_STATUS_LINE: string;
export const TTS_KEY: string;
export const CLAP_KEY: string;
export function voiceEnabledFrom(body: unknown): boolean;
export function fetchVoiceEnabled(fetchFn: (path: string, init: { cache: "no-store" }) => Promise<{ ok: boolean; json(): Promise<unknown> }>): Promise<boolean>;
export function visibleCommands<T extends { name: string }>(commands: readonly T[], enabled: boolean): readonly T[];
export function needsVoice(command: OptionCommand | null | undefined): boolean;
export function restorePlan(storage: Pick<Storage, "getItem">, micAvailable: boolean): { clap: boolean; tts: boolean };
export function voiceToggleView(enabled: boolean): { text: string; pressed: boolean };
export function voiceSettingRequest(enabled: boolean): { method: "PUT"; headers: { "content-type": "application/json" }; body: string };
export function optionStatusLine(voiceEnabled: boolean, state: { tts: boolean; wake: boolean; clap: boolean }): string;
