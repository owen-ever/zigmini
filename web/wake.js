import dict from "./i18n/wake.js";

const words = (key) => [...new Set([dict.en[key], dict.ko[key]].flatMap((value) => value.split(",")))].join("|");

const WAKE_RE = new RegExp(`(?:^|[\\s,.!?])(?:${words("wake.hey")})[\\s,.!?~-]*(?:${words("wake.name")})[\\s,.!?~-]*`, "i");
const WAKE_MAX_OFFSET = 6;

export function matchWake(text) {
	const m = WAKE_RE.exec(text);
	if (!m || m.index > WAKE_MAX_OFFSET) return null;
	return { command: text.slice(m.index + m[0].length).trim() };
}

const TRIPLE_HEY_RE = new RegExp(`^[\\s,.!?~-]*(?:(?:${words("wake.hey.triple")})[\\s,.!?~-]*){3,}$`, "i");
const CANCEL_RE = new RegExp(`^[\\s,.!?~-]*(?:${words("wake.cancel")})[\\s,.!?~-]*$`);

export function isTripleHey(text) {
	return TRIPLE_HEY_RE.test(text);
}

export function isCancelWord(text) {
	return CANCEL_RE.test(text);
}

export function encodeWav(samples, sampleRate) {
	const buffer = new ArrayBuffer(44 + samples.length * 2);
	const view = new DataView(buffer);
	const ascii = (offset, s) => {
		for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
	};
	ascii(0, "RIFF");
	view.setUint32(4, 36 + samples.length * 2, true);
	ascii(8, "WAVE");
	ascii(12, "fmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	ascii(36, "data");
	view.setUint32(40, samples.length * 2, true);
	for (let i = 0; i < samples.length; i++) {
		const s = Math.max(-1, Math.min(1, samples[i]));
		view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
	}
	return new Blob([buffer], { type: "audio/wav" });
}
