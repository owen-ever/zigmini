export type OptionCommand =
	| { kind: "status" | "readFull" | "devices" }
	| { kind: "deviceDelete"; index: number }
	| { kind: "set"; option: "tts" | "wake" | "clap"; value: boolean }
	| { kind: "voice"; value: boolean };

export function parseOptionCommand(text: string): OptionCommand | null;
