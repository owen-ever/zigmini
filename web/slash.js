export const WEB_COMMANDS = [
	{ name: "tts on", description: "음성 답변 켜기", source: "web" },
	{ name: "tts off", description: "음성 답변 끄기", source: "web" },
	{ name: "wake on", description: "호출어(헤이 지그) 대기 켜기", source: "web" },
	{ name: "wake off", description: "호출어(헤이 지그) 대기 끄기", source: "web" },
	{ name: "clap on", description: "박수 감지 켜기", source: "web" },
	{ name: "clap off", description: "박수 감지 끄기", source: "web" },
	{ name: "voice on", description: "음성 기능 켜기(음성 서버 시작)", source: "web" },
	{ name: "voice off", description: "음성 기능 끄기(음성 서버 정지)", source: "web" },
	{ name: "옵션", description: "음성 기능·음성 답변·호출어·박수 감지 상태 보기", source: "web" },
	{ name: "read", description: "마지막 답변 전체를 음성으로 읽기", source: "web" },
	{ name: "기기", description: "등록된 기기 목록 (맥에서만)", source: "web" },
	{ name: "기기 삭제", description: "번호로 등록된 기기 삭제, 예: /기기 삭제 2 (맥에서만)", source: "web" },
];

export const SOURCE_LABELS = { skill: "스킬", extension: "명령", prompt: "템플릿", web: "웹 지그" };
const SOURCE_ORDER = ["skill", "extension", "prompt", "web"];

export function slashQuery(text) {
	const m = /^\/(\S*)$/.exec(text);
	return m ? m[1] : null;
}

function sourceRank(source) {
	const i = SOURCE_ORDER.indexOf(source);
	return i === -1 ? SOURCE_ORDER.length : i;
}

/** Name prefix matches first (skills also match without "skill:"), then name substrings, then descriptions. */
export function filterCommands(list, query) {
	const q = query.toLowerCase();
	const ranked = [];
	for (const c of list) {
		const name = c.name.toLowerCase();
		const bare = name.startsWith("skill:") ? name.slice("skill:".length) : name;
		let rank;
		if (!q || name.startsWith(q) || bare.startsWith(q)) rank = 0;
		else if (name.includes(q)) rank = 1;
		else if ((c.description ?? "").toLowerCase().includes(q)) rank = 2;
		else continue;
		ranked.push({ c, rank });
	}
	ranked.sort((a, b) => a.rank - b.rank || sourceRank(a.c.source) - sourceRank(b.c.source) || a.c.name.localeCompare(b.c.name));
	return ranked.map((r) => r.c);
}

export function commandInsertText(c) {
	const complete = c.source === "web" && c.name !== "기기 삭제";
	return complete ? `/${c.name}` : `/${c.name} `;
}
