// Work 59b72d0d: the invented conversations of chat-detail-qa.ts. No name, account, path or text of a real one is in here.
export type Lang = "ko" | "en";

/** What the fake model (model.ts) does for a text: its steps one after the other, and the answer it writes at the end. */
export interface Script { readonly ask: string; readonly say?: string; readonly steps: readonly { readonly name: string; readonly args: Record<string, unknown> }[]; readonly end: string }

const page = `http://127.0.0.1:${process.env.DETAIL_PAGE_PORT ?? "9"}/photo-dates`;
const gates = process.env.DETAIL_GATES ?? "/nonexistent";
/** A step that runs as long as the file "tool" is there. */
const held = (summary: string, result: string) => ({ name: "eval", args: { language: "js", summary, code: `const fs = require("node:fs"); while (fs.existsSync(${JSON.stringify(`${gates}/tool`)})) await Bun.sleep(20); print(${JSON.stringify(result)})` } });
const plain = (summary: string, result: string) => ({ name: "eval", args: { language: "js", summary, code: `print(${JSON.stringify(result)})` } });
const web = { name: "webfetch", args: { url: page, format: "text" } };
const read = (path: string) => ({ name: "read", args: { path } });
const lines = (line: (n: number) => string, count: number) => Array.from({ length: count }, (_, i) => line(i + 1)).join("\n\n");

export const TALK: Readonly<Record<Lang, { readonly main: Script; readonly work: Script; readonly more: Script; readonly short: Script; readonly title: string; readonly longTitle: string }>> = {
	ko: {
		main: { ask: "사진이 가장 많은 날은 언제예요?", steps: [held("날짜마다 사진을 셉니다", "둘째 날 61장"), web, read("여행/메모.txt")], end: `둘째 날이 가장 많습니다. 61장입니다.\n\n${lines((n) => `${n}번 폴더의 사진도 차례로 세어 보았습니다.`, 14)}` },
		work: { ask: "여행 사진을 찍은 날짜별로 폴더에 나눠 주세요.", say: "먼저 사진 목록을 보겠습니다.", steps: [plain("사진 214장의 찍은 날짜 읽기", "사진 214장\n날짜 9개\n시간 없는 사진 3장"), web, read("여행/메모.txt"), plain("날짜마다 폴더를 만들고 사진 옮기기", "폴더 9개")], end: "사진 214장을 폴더 9개로 나눴습니다.\n\n- 가장 많은 날: 둘째 날, 61장\n- 시간이 없는 사진: 3장, **확인할 것** 폴더에 두었습니다" },
		more: { ask: "둘째 날 폴더에는 어떤 사진이 많아요?", steps: [held("둘째 날 사진을 장소별로 세기", "바다 34장\n시장 27장"), plain("장소 이름 확인하기", "2곳")], end: `바다 사진이 34장으로 가장 많습니다.\n\n${lines((n) => `${n}번째로 많은 장소도 차례로 적었습니다.`, 10)}` },
		short: { ask: "책 목록을 제목 순서로 정리해 주세요.", steps: [plain("책 48권의 제목 읽기", "48권")], end: "책 48권을 제목 순서로 정리했습니다." },
		title: "여행 사진 정리와 이름 붙이기", longTitle: "책 목록 정리하기",
	},
	en: {
		main: { ask: "Which day has the most photos?", steps: [held("Count the photos of each day", "Day 2: 61"), web, read("trip/notes.txt")], end: `Day 2 has the most, with 61 photos.\n\n${lines((n) => `Folder ${n} is counted as well.`, 14)}` },
		work: { ask: "Sort the travel photos into folders by the day they were taken.", say: "I'll look at the list of photos first.", steps: [plain("Read the dates of 214 photos", "214 photos\n9 days\n3 without a time"), web, read("trip/notes.txt"), plain("Make a folder for each day and move the photos", "9 folders")], end: "I sorted 214 photos into 9 folders.\n\n- Busiest day: day 2, with 61 photos\n- Photos without a time: 3, in the folder **To check**" },
		more: { ask: "What does the folder of day 2 show most?", steps: [held("Count the photos of day 2 by place", "Sea 34\nMarket 27"), plain("Check the names of the places", "2 places")], end: `The sea, with 34 photos.\n\n${lines((n) => `Place number ${n} is on the list as well.`, 10)}` },
		short: { ask: "Put the book list in order of the titles.", steps: [plain("Read the titles of 48 books", "48 books")], end: "The 48 books are in order of their titles." },
		title: "Sort and name the travel photos", longTitle: "Tidy up the book list",
	},
};

export interface Seed { readonly type: string; readonly at: Date; readonly data: Record<string, unknown> }

/** The chat with main as the gateway keeps it. `long`: with three days before it, among them more steps than two pages hold and a day that has nothing but steps and thinking. */
export function mainEvents(lang: Lang, long: boolean): Seed[] {
	const events: Seed[] = [];
	let n = 0;
	const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
	const day = (back: number, hour: number, minute: number, second = 0) => { const at = new Date(); at.setDate(at.getDate() - back); at.setHours(hour, minute, second, 0); return at; };
	const put = (type: string, at: Date, data: Record<string, unknown>) => void events.push({ type, at, data });
	const mine = (at: Date, text: string) => put("message.user", at, { text });
	const answer = (at: Date, text: string) => put("message.final", at, { itemId: `seed-m${++n}`, text });
	const step = (at: Date, kind: string, summary: string, status = "completed", output = "") => put("progress.update", at, { itemId: `seed-p${++n}`, kind, status, summary, output });
	const ko = lang === "ko";
	if (long) {
		for (let i = 1; i <= 16; i++) {
			mine(day(3, 10, i), `질문 ${i}`);
			step(day(3, 10, i, 10), "eval", `cards.slice(${i})`, "completed", "끝");
			step(day(3, 10, i, 20), "webfetch", "https://example.com/cards");
			answer(day(3, 10, i, 30), `답 ${i}입니다.\n\n카드를 한 장씩 보았습니다.\n\n틀린 것은 없었습니다.`);
		}
		mine(day(2, 22, 0), "사진 이름을 모두 바꿔 줘요.");
		for (let i = 0; i < 230; i++) step(day(2, 22, 1 + Math.floor(i / 4), (i % 4) * 15), "eval", `photos[${i}].rename()`);
		for (let i = 0; i < 3; i++) step(day(1, 9, i), "eval", `photos[${230 + i}].rename()`);
		put("thinking.final", day(1, 9, 5), { itemId: "seed-thinking", text: "이름이 겹치는 사진이 있는지 한 번 더 본다." });
		answer(day(0, 0, 10), "사진 이름을 모두 바꿨습니다.");
		for (let i = 1; i <= 8; i++) {
			mine(day(0, 0, 20 + i), `오늘의 질문 ${i}`);
			step(day(0, 0, 20 + i, 10), "read", `목록/${i}.txt`);
			answer(day(0, 0, 20 + i, 20), `${i}번 목록을 읽었습니다.`);
			step(day(0, 0, 20 + i, 30), "webfetch", "https://example.com/list");
			answer(day(0, 0, 20 + i, 40), `${i}번 목록의 답입니다.\n\n목록을 끝까지 보았습니다.`);
		}
	}
	mine(ago(38), ko ? "여행 사진을 찍은 날짜별로 정리해 줘요." : "Sort the travel photos by the day they were taken.");
	step(ago(37), "eval", "photos.groupBy(day)", "completed", ko ? "사진 214장, 날짜 9개" : "214 photos, 9 days");
	answer(ago(36), ko ? "사진 214장의 날짜를 읽었습니다. 카메라 시계가 맞는지도 보겠습니다." : "I read the dates of 214 photos. I'll check the clock of the camera as well.");
	step(ago(35), "webfetch", "https://example.com/camera/clock");
	answer(ago(34), ko ? "사진을 폴더 9개로 나눴습니다.\n\n- 가장 많은 날: 둘째 날, 61장\n- 시간이 없는 사진: 3장" : "The photos are in 9 folders now.\n\n- Busiest day: day 2, with 61 photos\n- Photos without a time: 3");
	mine(ago(12), ko ? "시간이 없는 사진은 어디에 뒀어요?" : "Where are the photos without a time?");
	step(ago(11.8), "eval", "photos.filter(noTime)");
	step(ago(11.5), "read", ko ? "여행/메모.txt" : "trip/notes.txt", "failed", ko ? "파일이 없습니다." : "There is no such file.");
	answer(ago(11), ko ? "**확인할 것** 폴더에 두었습니다. 날짜를 알려 주시면 제자리로 옮기겠습니다." : "They are in the folder **To check**. Tell me the dates and I'll move them to their places.");
	mine(ago(4), ko ? "고마워요. 사진첩도 만들어 줘요." : "Thank you. Please make an album too.");
	step(ago(3.5), "write", ko ? "여행/사진첩.html" : "trip/album.html");
	answer(ago(3), ko ? "사진첩을 만들었습니다. 하루에 한 쪽씩, 모두 9쪽입니다." : "The album is ready. It has 9 pages, one for each day.");
	return events;
}
