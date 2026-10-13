const TARGETS = [
	{ option: "tts", names: ["/tts", "tts", "음성답변", "음성응답"] },
	{ option: "wake", names: ["/wake", "wake", "호출어대기", "호출어", "웨이크워드"] },
	{ option: "clap", names: ["/clap", "clap", "박수감지", "박수"] },
];
const ON = new Set(["on", "켜", "켜줘", "켜기", "켜라", "켜주세요", "활성화", "활성화해", "활성화해줘", "활성화해주세요", "활성화시켜", "활성화시켜줘"]);
const OFF = new Set(["off", "꺼", "꺼줘", "끄기", "꺼라", "꺼주세요", "비활성화", "비활성화해", "비활성화해줘", "비활성화해주세요", "비활성화시켜", "비활성화시켜줘"]);
const STATUS = new Set(["/옵션", "/options", "옵션", "옵션상태"]);
const READ_FULL = new Set(["/read", "전체읽어줘", "전체읽어", "전체다읽어줘", "전부읽어줘", "다읽어줘", "전체읽어주세요", "전체듣기"]);
const CLOSE_EARS = new Set(["귀닫아", "귀닫아줘", "귀좀닫아", "귀좀닫아줘", "귀닫아라"]);
// Improvement 71: the gateway voice setting (the slash menu offers /voice on and /voice off).
const VOICE_NAMES = ["/voice", "voice"];

export function parseOptionCommand(text) {
	const s = text.toLowerCase().replace(/[\s.!?~,]/g, "");
	if (STATUS.has(s)) return { kind: "status" };
	if (READ_FULL.has(s)) return { kind: "readFull" };
	if (CLOSE_EARS.has(s)) return { kind: "set", option: "wake", value: false };
	if (s === "/기기" || s === "기기목록") return { kind: "devices" };
	const del = /^\/기기(?:삭제|지워|지워줘)(\d+)$/.exec(s);
	if (del) return { kind: "deviceDelete", index: Number(del[1]) };
	for (const { option, names } of TARGETS) {
		const name = names.find((n) => s.startsWith(n));
		if (!name) continue;
		const rest = s.slice(name.length).replace(/^모드/, "").replace(/^[을를]/, "");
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
