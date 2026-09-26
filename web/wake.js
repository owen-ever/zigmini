const WAKE_RE = /(?:^|[\s,.!?])(?:헤이|해이|헤의|해의|에이|hey|hi)[\s,.!?~-]*(?:지그|지급|지구|지기|찌그|치그|지크|직|zig|jig)[\s,.!?~-]*/i;
const WAKE_MAX_OFFSET = 6;

export function matchWake(text) {
	const m = WAKE_RE.exec(text);
	if (!m || m.index > WAKE_MAX_OFFSET) return null;
	return { command: text.slice(m.index + m[0].length).trim() };
}

const TRIPLE_HEY_RE = /^[\s,.!?~-]*(?:(?:헤이|해이|헤의|해의|에이|hey)[\s,.!?~-]*){3,}$/i;
const CANCEL_RE = /^[\s,.!?~-]*(?:취소|그만|아니야|아니|멈춰)[\s,.!?~-]*$/;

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
