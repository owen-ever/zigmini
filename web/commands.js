import dict from "./i18n/commands.js";

const words = (key) => [...new Set([dict.en[key], dict.ko[key]].flatMap((value) => value.split(",")))];
const escaped = (list) => list.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");

const TARGETS = [
	{ option: "tts", names: words("commands.tts.names") },
	{ option: "wake", names: words("commands.wake.names") },
	{ option: "clap", names: words("commands.clap.names") },
];
const ON = new Set(words("commands.on"));
const OFF = new Set(words("commands.off"));
const STATUS = new Set(words("commands.status"));
const READ_FULL = new Set(words("commands.readFull"));
const CLOSE_EARS = new Set(words("commands.closeEars"));
const DEVICES = new Set(words("commands.devices"));
const DEVICE_DELETE = new RegExp(`^(?:${escaped(words("commands.devices.prefix"))})(?:${escaped(words("commands.devices.delete"))})(\\d+)$`);
const MODE = new RegExp(`^(?:${escaped(words("commands.mode"))})`);
const PARTICLE = new RegExp(`^(?:${escaped(words("commands.particle"))})`);
// Improvement 71: the gateway voice setting (the slash menu offers /voice on and /voice off).
const VOICE_NAMES = ["/voice", "voice"];

export function parseOptionCommand(text) {
	const s = text.toLowerCase().replace(/[\s.!?~,]/g, "");
	if (STATUS.has(s)) return { kind: "status" };
	if (READ_FULL.has(s)) return { kind: "readFull" };
	if (CLOSE_EARS.has(s)) return { kind: "set", option: "wake", value: false };
	if (DEVICES.has(s)) return { kind: "devices" };
	const del = DEVICE_DELETE.exec(s);
	if (del) return { kind: "deviceDelete", index: Number(del[1]) };
	for (const { option, names } of TARGETS) {
		const name = names.find((n) => s.startsWith(n));
		if (!name) continue;
		const rest = s.slice(name.length).replace(MODE, "").replace(PARTICLE, "");
		if (ON.has(rest)) return { kind: "set", option, value: true };
		if (OFF.has(rest)) return { kind: "set", option, value: false };
	}
	const voiceName = VOICE_NAMES.find((n) => s.startsWith(n));
	if (voiceName) {
		const rest = s.slice(voiceName.length);
		if (ON.has(rest)) return { kind: "voice", value: true };
		if (OFF.has(rest)) return { kind: "voice", value: false };
	}
	return null;
}
