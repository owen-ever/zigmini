// Design preview of every web page without a gateway, OMO or bridge: serves web/ as it is and answers the page's requests with
// invented data in English or Korean. Nothing here is a real name, account, path or conversation.
// Run: bun test/preview/pages-server.ts [port]   (127.0.0.1 only; default port 5192)
// Address: /?lang=ko|en &theme=light|dark|system &lite=1 &high=1 &work=normal|trouble|empty|heavy|heavy-memory &usage=ok|ultra|unlimited|empty|failed|signin|mixed|many|held|down|slow
//   (ultra: no Claude account has a five-hour limit and the first ChatGPT account has reached its own, which resets in 84 minutes or in
//   &reset=<seconds>; unlimited: nobody has one)
//   (heavy: the slots went from four to one while two commands ran; heavy-memory: too little memory for the last ones to come back)
//   &detail=fail (the detail of a work cannot be read)
//   &days=1 (a chat over three days with an older page, the conversation of a work over two with its to-do list, and a text that is sent keeps waiting)
//   &days=latest (the same without the older page)
//   &mine=1 (my own messages have Markdown in them, in the chat and in the conversation of a work)
//   &tools=1 (the lines of tools are on, with what came out of them: a Git log, JSON, JSON between words, code; also in the conversation of a
//   work with &days=1)
//   &windows=1 (the gateway runs on a Windows PC, which has no file attachments)
//   &decisions=0 &draft=<text> &answering=1 &update=1 &accounts=none   The choices are read from the page's address, so two tabs can differ.
//   &link=release (the download QR code of Home Wi-Fi only: the app comes from GitHub)
// /app/install?t=preview is the page a phone opens from the download QR code, made by the gateway's own code in the language the browser
//   asks for; ?t=over is a link whose 10 minutes are over, any other token an unknown link.
import { join, normalize } from "node:path";
import type { ServerWebSocket } from "bun";
import { APK_PAGE_PATH, serveApkPage } from "../../src/app-download.ts";
import { settingsAnswer } from "./settings-data.ts";

const webDir = normalize(join(import.meta.dir, "..", "..", "web"));
const port = Number(process.argv[2] ?? 5192);
type Lang = "en" | "ko";
type Socket = { readonly choices: URLSearchParams };

let sequence = 0;
const iso = (minutesAgo = 0) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const say = (lang: Lang, en: string, ko: string) => (lang === "ko" ? ko : en);

function workStatus(lang: Lang, kind: string) {
	const model = (id = "opus-5-5", at = 60) => ({ provider: "anthropic-subscription", id, thinkingLevel: "high", at: iso(at) });
	const work = (id: string, title: string, state: string, minutes: number, extra: object = {}) => ({ kind: "work", id, conv: "main", title, state, updatedAt: iso(minutes), reported: 0, model: model(), ...extra });
	const normal = [
		work("w1", say(lang, "Sort and name the travel photos", "여행 사진 정리와 이름 붙이기"), "running", 2),
		work("w2", say(lang, "Draft the weekly report", "주간 보고서 초안 쓰기"), "waiting", 6, { waitingFor: "children", childModels: [{ provider: "anthropic-subscription", id: "sonnet-5-5", count: 2 }] }),
		work("w3", say(lang, "Polish the English translation", "영어 문서 번역 다듬기"), "running", 9),
		work("w4", say(lang, "Transcribe the meeting notes", "회의 녹음 글로 옮기기"), "waiting_input", 14),
		work("w5", say(lang, "Make the household budget table", "가계부 표 만들기"), "completed", 31),
		null,
	];
	const trouble = [
		work("w1", say(lang, "Sort and name the travel photos", "여행 사진 정리와 이름 붙이기"), "running", 2),
		work("w3", say(lang, "Polish the English translation", "영어 문서 번역 다듬기"), "failed", 7, { note: say(lang, "The file to translate could not be opened.", "번역할 파일을 열지 못했습니다.") }),
		work("w2", say(lang, "Draft the weekly report", "주간 보고서 초안 쓰기"), "broken", 21, { note: say(lang, "No answer for 15 minutes, so it is taken as broken.", "15분 동안 응답이 없어 고장으로 판정했습니다.") }),
		work("w4", say(lang, "Transcribe the meeting notes", "회의 녹음 글로 옮기기"), "waiting_input", 14),
		work("w5", say(lang, "Make the household budget table", "가계부 표 만들기"), "unresponsive", 11, { note: say(lang, "No sign of progress for 10 minutes.", "10분 동안 진행 신호가 없습니다.") }),
		work("w6", say(lang, "Tidy up the book list", "책 목록 정리하기"), "completed", 31),
	];
	const heavy = kind.startsWith("heavy");
	if (heavy) {
		const held = (use: string, slot: number, minutes: number) => ({ kind: use, slots: [`${use}-1`, `total-${slot}`], command: `bun run ${use}`, startedAt: iso(30 - minutes), expectedEndAt: iso(-minutes), basis: { runs: 5 }, inputChangedAt: null });
		Object.assign(normal[0]!, { heavy: { holding: [held("test", 1, 18)], waiting: [] } });
		Object.assign(normal[1]!, { heavy: { holding: [held("build", 2, 26)], waiting: [] } });
		Object.assign(normal[2]!, { heavy: { holding: [], waiting: [{ kind: "test", command: "bun test", startedAt: iso(3), position: 1, expectedStartAt: iso(kind === "heavy" ? -2 : -18), basis: null, prioritized: false, passedBy: 0 }] } });
	}
	const capacity = kind === "heavy" ? { total: 1, used: 2, reason: "normal", ceiling: 4 } : { total: 2, used: 2, reason: "normal", ceiling: 4, lacks: "memory" };
	const slots = kind === "empty" ? Array<null>(6).fill(null) : kind === "trouble" ? trouble : normal;
	const main = { kind: "session", id: "main", conv: "main", title: "main", state: kind === "empty" ? "idle" : "running", updatedAt: iso(1) };
	return { rev: ++sequence, items: [main, ...slots.filter((slot) => slot !== null)], slots, queued: 0, ...(heavy ? { heavyCapacity: capacity } : {}) };
}

function workDetail(lang: Lang, id: string, kind: string) {
	const report = (minutes: number, kind: string, en: string, ko: string) => ({ at: iso(minutes), kind, summary: say(lang, en, ko) });
	const started = report(73, "progress", "Started the work.", "작업을 시작했습니다.");
	// On the trouble board the broken and the failed work say their whole reason and what they reported last.
	const trouble: Readonly<Record<string, { readonly reason: string; readonly activity: readonly object[] }>> = {
		w2: {
			reason: say(lang, "No answer for 15 minutes, so it is taken as broken. Its session no longer answers, and main asks in the inbox what to do.", "15분 동안 응답이 없어 고장으로 판정했습니다. 작업 세션이 더는 답하지 않아서, 어떻게 할지 main이 확인함에서 묻습니다."),
			activity: [report(6, "observation", "Taken as broken.", "고장으로 판정했습니다."), report(21, "progress", "Last sign of progress.", "마지막 진행 신호"), started],
		},
		w3: {
			reason: say(lang, "The file to translate could not be opened.", "번역할 파일을 열지 못했습니다."),
			activity: [report(7, "failed", "The file to translate could not be opened.", "번역할 파일을 열지 못했습니다."), report(31, "progress", "Translated the first chapter.", "첫 장을 번역했습니다."), started],
		},
	};
	const told = kind === "trouble" ? trouble[id] : undefined;
	return {
		id, createdAt: iso(74), lastActivityAt: iso(21), reason: told?.reason ?? null,
		activity: told?.activity ?? [
			report(21, "progress", "The outline and the numbers of the first two sections are done.", "차례와 앞의 두 절에 들어갈 숫자를 정리했습니다."),
			report(48, "progress", "Collected this week's notes.", "이번 주 메모를 모았습니다."),
			started,
		],
	};
}

/** A whole usage read that is refused: for a moment while the gateway holds requests, or because the engine cannot be asked. */
const USAGE_REFUSALS: Readonly<Record<string, string>> = { held: "maintenance_held", down: "usage_unavailable" };

function usage(kind: string, resetSeconds: number) {
	const hour = 3_600_000, week = 604_800;
	const window = (label: string, used: number, hoursLeft: number, model: string | null = null, seconds = week) => ({ label, model, seconds, usedPercent: used, resetsAt: new Date(Date.now() + hoursLeft * hour).toISOString() });
	const account = (provider: string, number: number, windows: object[], extra: object = {}) => ({ provider, number, name: number === 1 ? "default" : `login-${number}`, pinned: provider === "claude" && number === 1, state: "ok", windows, readAt: iso(2), lastUsedAt: iso(provider === "chatgpt" && number === 1 ? 900 : number * 40), ...extra });
	const claude = [[58, 115, 72], [36, 131, 49], [24, 143, 38]].map(([used, hours, model], i) => account("claude", i + 1, [window("5h", 20 + i * 14, 2 + i, null, 18_000), window("7d", used!, hours!), window("7d fable", model!, hours!, "fable")]));
	const chatgpt = [[100, 153], [65, 167], [42, 148], [28, 160], [9, 163]].map(([used, hours], i) => account("chatgpt", i + 1, [window("5h", 12 + i * 9, 1 + i, null, 18_000), window("7d", used!, hours!)]));
	const accounts = kind === "empty" ? [] : [...claude, ...chatgpt];
	if (kind === "ultra" || kind === "unlimited") for (const entry of kind === "ultra" ? claude : accounts) entry.windows.shift();
	if (kind === "ultra") accounts.splice(claude.length, chatgpt.length, account("chatgpt", 1, [window("5h", 100, resetSeconds / 3_600, null, 18_000), window("7d", 16, 163)]));
	if (kind === "signin") Object.assign(accounts[1]!, { state: "sign_in", windows: [], readAt: null });
	if (kind === "failed") for (const entry of accounts.slice(0, 2)) Object.assign(entry, { state: "failed", windows: [], readAt: null });
	// One of each state the panel tells apart: a sign-in, a failed read, a value kept from an earlier read, a sign-in that reports no limits.
	if (kind === "mixed") {
		Object.assign(accounts[1]!, { state: "sign_in", windows: [], readAt: null });
		Object.assign(accounts[2]!, { state: "failed", windows: [], readAt: null });
		Object.assign(accounts[4]!, { state: "stale", readAt: iso(47) });
		Object.assign(accounts[6]!, { state: "not_shared", windows: [], readAt: null });
	}
	// More accounts than one row holds.
	if (kind === "many") accounts.push(...[[51, 120], [77, 96]].map(([used, hours], i) => account("chatgpt", i + 6, [window("7d", used!, hours!)])));
	return { accounts, readAt: iso(2) };
}

/** The gateway's own card about the broken work of the trouble board: no work id, the payload names the work (src/work-broken-card.ts). */
function brokenCard(lang: Lang) {
	const title = say(lang, "Draft the weekly report", "주간 보고서 초안 쓰기");
	const options = [[say(lang, "Cancel", "취소"), say(lang, "The work gets a cancel.", "작업에 취소 명령을 보냅니다.")], [say(lang, "Send a new instruction", "새 지시 보내기"), say(lang, "Write it in the text box.", "입력칸에 지시를 쓰세요.")],
		[say(lang, "Keep waiting", "계속 기다리기"), say(lang, "Nothing is done.", "아무 조치도 하지 않습니다.")]].map(([label, description]) => ({ label, description }));
	return {
		id: "d3", revision: 1, ownerConv: "main", scope: "conv:main", workId: null, sourceSessionPath: null, sourceRequestId: "watch:broken:w2:1:1", sourceCommandSeq: null, legacyActionId: null, method: "question",
		permission: false, required: true, bindingState: "closed", deadlineAt: null, status: "pending", submissionId: null, submissionRevision: null, submissionMode: null, answer: null, commandId: null, answerRoute: null,
		supersededBy: null, reason: "report_only", createdAt: iso(6), updatedAt: iso(6), allowedActions: ["resume"], work: null,
		payload: { kind: "work_broken", workId: "w2", commandSeq: 1, title: say(lang, `Broken work: ${title}`, `고장 작업 조치: ${title}`), questions: [{ id: "action", header: say(lang, "Broken work", "작업 고장"), multiSelect: false,
			question: say(lang, `The gateway's work watcher judged the work "${title}" broken. Choose one action.`, `게이트웨이 작업 감시자가 작업 「${title}」을 고장으로 판정했습니다. 조치를 하나 고르세요.`), options }] },
	};
}

function decisions(lang: Lang, count: number) {
	const question = (id: string, minutes: number, title: string, header: string, text: string, options: [string, string][], work: { id: string; title: string } | null) => ({
		id, revision: 1, ownerConv: "main", scope: work ? `work:${work.id}` : "conv:main", workId: work?.id ?? null, sourceSessionPath: "/sessions/preview.jsonl", sourceRequestId: `src-${id}`,
		sourceCommandSeq: null, legacyActionId: `card-${id}`, method: "question", permission: false, required: true, bindingState: "live", deadlineAt: null, status: "pending",
		submissionId: null, submissionRevision: null, submissionMode: null, answer: null, commandId: null, answerRoute: null, supersededBy: null, reason: null,
		createdAt: iso(minutes), updatedAt: iso(minutes), allowedActions: ["answer"], work: work ? { ...work, status: "waiting_input", statusReason: null } : null,
		payload: { title, detail: "", options: [], questions: [{ id: "q", header, question: text, multiSelect: false, options: options.map(([label, description]) => ({ label, description })) }] },
	});
	return [
		question("d1", 3, say(lang, "File check results", "파일 첨부 검증 결과"), say(lang, "Order", "순서"), say(lang, "Which files should be checked first?", "어떤 파일부터 전달을 검증할까요?"), [
			[say(lang, "Documents", "문서 파일"), say(lang, "PDF and TXT: send and open", "PDF·TXT 전달과 열기")],
			[say(lang, "Images", "이미지 파일"), say(lang, "PNG and JPG: send and preview", "PNG·JPG 전달과 미리보기")],
			[say(lang, "Archives", "압축 파일"), say(lang, "ZIP: send and unpack", "ZIP 전달과 압축 해제")],
		], null),
		question("d2", 14, say(lang, "Names in the meeting notes", "회의록에 적을 이름"), say(lang, "Names", "이름"), say(lang, "How should the speakers be written?", "말한 사람을 어떻게 적을까요?"), [
			[say(lang, "By role", "역할로"), say(lang, "Host, guest", "진행자, 손님")], [say(lang, "By letter", "글자로"), say(lang, "Speaker A, speaker B", "말한 사람 A, B")],
		], { id: "w4", title: say(lang, "Transcribe the meeting notes", "회의 녹음 글로 옮기기") }),
	].slice(0, count);
}

function history(lang: Lang, first: string | null = null) {
	let seq = 0;
	const event = (type: string, minutes: number, data: object) => ({ v: 1, id: `h${seq}`, seq: ++seq, ts: iso(minutes), conv: "main", type, data });
	const answer = () => event("message.final", 4, { itemId: "a1", text: say(lang, "The files are sorted by the day they were taken.", "사진을 찍은 날짜별로 정리했습니다.") });
	const step = () => event("progress.update", 4, { itemId: "p1", kind: "read", status: "completed", summary: say(lang, "Storage code and the check results", "첨부 저장 처리와 검증 결과") });
	const kinds: Record<string, () => unknown[]> = {
		answer: () => [answer()], notice: () => [event("message.precomment", 5, { text: say(lang, "I checked the code.", "코드를 확인했습니다.") }), answer()], step: () => [step(), answer()],
		error: () => [event("error", 5, { message: "The model did not answer." }), answer()],
		question: () => [event("action.request", 3, { actionId: "card-d1", decisionId: "d1", method: "question", title: say(lang, "File check results", "파일 첨부 검증 결과"), permission: false, questions: decisions(lang, 1)[0]!.payload.questions, createdAt: Date.now() - 180_000, deadlineAt: null })],
		approval: () => [event("action.request", 3, { actionId: "card-p1", decisionId: "p1", method: "select", title: say(lang, "Permission: run a command", "권한 요청: 명령 실행"), detail: "ls", permission: true, options: ["Allow once", "Deny"], createdAt: Date.now() - 180_000, deadlineAt: null })],
	};
	if (first !== null) return kinds[first]!();
	return [
		event("message.user", 1500, { text: say(lang, "Good morning! What is running?", "좋은 아침이에요! 지금 뭐가 돌고 있어요?") }),
		event("message.final", 1499, { itemId: "a0", text: say(lang, "Good morning! Two works are running:\n\n- Sorting the travel photos\n- The English translation\n\nI will tell you when they finish.", "좋은 아침이에요! 작업 두 개가 돌고 있어요.\n\n- 여행 사진 정리\n- 영어 문서 번역\n\n끝나면 알려 드릴게요.") }),
		event("message.user", 5, { text: say(lang, "Look at the file attachments first.", "파일 첨부 작업부터 확인해줘.") }),
		event("message.precomment", 5, { text: say(lang, "I checked the code and the test results.", "현재 구현된 코드와 검증 결과를 확인했습니다.") }),
		event("progress.update", 4, { itemId: "p1", kind: "read", status: "completed", summary: say(lang, "Storage code and the check results", "첨부 저장 처리와 검증 결과") }),
		event("message.final", 4, { itemId: "a1", text: say(lang, "**Saving passed every check. Sending the files is left to check.**\n\nAnswer the question below and I will go on.", "**저장 처리는 검증을 통과했습니다. 파일 전달 검증은 남아 있어요.**\n\n아래 질문에 답해 주시면 이어서 진행하겠습니다.") }),
		event("action.request", 3, { actionId: "card-d1", decisionId: "d1", method: "question", title: say(lang, "File check results", "파일 첨부 검증 결과"), permission: false, questions: decisions(lang, 1)[0]!.payload.questions, createdAt: Date.now() - 180_000, deadlineAt: null }),
	];
}

/** What came out of some tools, as the gateway stores it: at most 2000 characters. */
function outputs(lang: Lang) {
	const words = say(lang, "**The photos are sorted.** There are 214 of them in 9 folders, one for each day of the trip. I named every folder after its day and the place where most of its photos were taken.\n\nThree photos have no date. They are in the folder \"no-date\", and nothing was deleted.\n\n## What is next\nThe last day goes to the backup disk as soon as it is connected.\n\n- **Largest folder:** the one of the second day, with 61 photos. It takes about four minutes to copy, and the disk has room for all of them.\n- **Names:** I kept the name that the camera gave to each photo, so an album that you made before still finds them. If you would rather have the day in the name, say so and I add it in front.",
		"**여행 사진을 날짜별로 정리했습니다.** 모두 214장이고 폴더는 9개입니다. 폴더 이름은 날짜와 그날 사진을 가장 많이 찍은 곳으로 지었습니다. 이름을 바꾸고 싶은 폴더가 있으면 말씀해 주세요. 사진 안의 정보는 그대로입니다.\n\n날짜가 없는 사진이 3장 있습니다. \"날짜 없음\" 폴더에 넣었고, 지운 사진은 없습니다.\n\n## 다음에 할 일\n마지막 날의 사진은 백업 디스크를 연결하시면 바로 복사합니다.\n\n- **가장 큰 폴더:** 둘째 날 폴더이고 61장입니다. 복사하는 데 4분쯤 걸릴 것으로 봅니다(추정). 디스크의 남은 자리는 넉넉합니다. 복사가 끝나면 장수를 세어 원본과 견주고, 다르면 바로 알려 드리겠습니다. 그 뒤에는 첫날부터 차례로 나머지 폴더도 복사합니다.\n- **사진 이름:** 카메라가 지은 이름을 그대로 두었습니다. 그래서 전에 만드신 앨범도 사진을 그대로 찾습니다. 이름 앞에 날짜를 붙이는 편이 좋으시면 말씀해 주세요. 사진을 고르는 데 쓴 기준과 폴더마다의 장수는 정리한 표에 따로 적었습니다. 표는 같은 폴더의 맨 위에 있고, 사진을 더 넣으시면 다시 세어 고쳐 적겠습니다. 이름이 같은 사진이 두 장 있으면 뒤의 것에 번호를 붙입니다. 이번에는 그런 사진이 없었습니다.\n- **동영상:** 사진과 섞이지 않게 따로 모았습니다. 모두 12개이고, 찍은 날짜는 사진과 같은 방법으로 확인했습니다. 가장 긴 것은 다섯째 날의 것이고 8분입니다.");
	return {
		log: `===== 0\nc6437d0ca 2027-01-01 09:59:21 +0900 chore(photos): name the folders of the trip (9 folders, 214 photos as before; one folder for each day, photos without a date go into a folder of their own and nothing is deleted)\nd0112ea22 2026-12-31 23:32:38 +0900 test: three checks that only the full run shows follow the new names of the folders and the copied files (trip)\na49f21d60 2026-12-31 22:13:26 +0900 Merge branch 'photos/day-9' into photos/all (the last day of the trip, with the photos of both phones and of the camera, in the order of the day)\n19ac731e1 2026-12-31 21:21:54 +0900 fix(photos): the bu`,
		published: JSON.stringify({ events: [{ seq: 2314, conv: "main", type: "message.final", data: { text: words } }] }),
		mixed: `== day-1\n${JSON.stringify({ v: 1, kind: "photos", command: "sort --by day", startedAt: "2027-01-01T20:15:24.252Z", limit: { minutes: 30, deadline: "2027-01-01T21:48:36.971Z" } })}\n== day-2\n${JSON.stringify({ v: 1, kind: "check", command: "count --all", tags: [say(lang, "Monday", "월요일"), say(lang, "morning", "오전")], held: true })}\n`,
		code: 'export function inFolder({ day, place }) {\n\treturn (day === "none" || place === "") && !kept.has(day);\n}\n\nconst row = part(found ? "button" : "div", "photo-row");\nif (place) {\n\trow.append(part("span", "photo-place", place));\n}\n',
	};
}

/** Tools in the chat with main, each between words so that all of them show without the event panel. */
function toolsHistory(lang: Lang) {
	let seq = 0;
	const event = (type: string, minutes: number, data: object) => ({ v: 1, id: `t${seq}`, seq: ++seq, ts: iso(minutes), conv: "main", type, data });
	const tool = (minutes: number, kind: string, output: string) => event("progress.update", minutes, { itemId: `s${seq}`, kind, summary: "", status: "completed", output });
	const note = (minutes: number, en: string, ko: string) => event("message.precomment", minutes, { text: say(lang, en, ko) });
	const { log, published, mixed, code } = outputs(lang);
	return [
		event("message.user", 12, { text: say(lang, "Sort the travel photos by day.", "여행 사진을 날짜별로 정리해 줘요.") }),
		tool(12, "eval", log),
		note(11, "I'll sort the photos into a folder for each day.", "사진을 날짜별 폴더에 나누어 넣겠습니다."),
		tool(9, "zgw_work_publish", published),
		note(8, "Now I look at the two folders that are left.", "남은 폴더 두 개를 봅니다."),
		tool(7, "eval", mixed),
		note(6, "This is the part that decides where a photo goes.", "사진을 어느 폴더에 넣을지 정하는 부분입니다."),
		tool(5, "eval", code),
		event("message.final", 4, { itemId: "a1", text: say(lang, "All done.", "모두 끝났습니다.") }),
	];
}

/** The time of day so many days ago, on the clock of this Mac. */
const day = (daysAgo: number, hour: number, minute: number) => { const at = new Date(); at.setDate(at.getDate() - daysAgo); at.setHours(hour, minute, 0, 0); return at.toISOString(); };

/** A chat over three days: what the page gets first, and the older messages it asks for. Yesterday is in both. */
function daysHistory(lang: Lang, older: boolean) {
	let seq = older ? 0 : 10;
	const event = (type: string, ts: string, data: object) => ({ v: 1, id: `d${seq}`, seq: ++seq, ts, conv: "main", type, data });
	const mine = (ts: string, en: string, ko: string) => event("message.user", ts, { text: say(lang, en, ko) });
	const answer = (ts: string, en: string, ko: string) => event("message.final", ts, { itemId: `a${seq}`, text: say(lang, en, ko) });
	if (older) return [
		mine(day(2, 21, 40), "Can you sort the travel photos this week?", "이번 주에 여행 사진을 정리해 줄 수 있어요?"),
		answer(day(2, 21, 41), "Yes. I'll sort them by the day they were taken.", "네. 찍은 날짜별로 정리하겠습니다."),
		mine(day(1, 8, 20), "Good morning! How far are the photos?", "좋은 아침이에요! 사진은 어디까지 됐어요?"),
		answer(day(1, 8, 21), "Half of them are sorted. The rest will be done tonight.", "절반을 정리했습니다. 나머지는 오늘 밤에 끝납니다."),
	];
	return [
		mine(day(1, 22, 30), "Send me the weekly report too.", "주간 보고서도 보내 줘요."),
		event("message.precomment", day(1, 22, 30), { text: say(lang, "I'm collecting this week's notes.", "이번 주 메모를 모으고 있습니다.") }),
		answer(day(1, 22, 34), "The report is ready:\n\n- Photos: half are sorted\n- Translation: done", "보고서를 만들었습니다.\n\n- 사진: 절반을 정리함\n- 번역: 끝남"),
		mine(day(1, 23, 58), "Tell me when the photos are done.", "사진 정리가 끝나면 알려 줘요."),
		event("progress.update", day(0, 0, 2), { itemId: "p1", kind: "read", status: "completed", summary: say(lang, "The dates of the last photos", "마지막 사진들의 날짜 확인") }),
		answer(day(0, 0, 3), "All photos are sorted. There are 214 of them in 9 folders.", "사진을 모두 정리했습니다. 폴더 9개에 214장이 있습니다."),
		mine(day(0, 0, 58), "Thank you. Good night!", "고마워요. 잘 자요!"),
		answer(day(0, 0, 58), "Good night!", "안녕히 주무세요!"),
	];
}

/** What I typed: a text with every mark that my own message draws, and one of which each character has to stay. */
function mineTexts(lang: Lang) {
	return [
		say(lang,
			"## Plan for the trip\n\n- **First** the photos\n- Then the `report.md` file\n\n```sh\nls photos | sort | head -20 && echo \"all of them are sorted by the day they were taken\"\n```\n\n| Folder | Photos | State |\n|---|---:|---|\n| Day one | 48 | done |\n| Day two | 61 | **open** |\n\nTell me when it is done.\nThe rest can wait until [tomorrow](https://example.com/plan).",
			"## 여행 정리 계획\n\n- **먼저** 사진 정리\n- 그다음 `report.md` 파일\n\n```sh\nls photos | sort | head -20 && echo \"찍은 날짜별로 모두 정리했습니다\"\n```\n\n| 폴더 | 사진 | 상태 |\n|---|---:|---|\n| 첫째 날 | 48 | 끝 |\n| 둘째 날 | 61 | **남음** |\n\n끝나면 알려 줘.\n나머지는 [내일](https://example.com/plan) 해도 돼."),
		say(lang,
			"<div>a tag</div>, ~/photos, 2~15, a_b_c, #953, 1.2.0\n* a star\n1. one\n1. one again\n\n    [ref]: 2*3*4   __init__\n-----",
			"<div>태그</div>, ~/사진, 2~15, a_b_c, #953, 1.2.0\n* 별표\n1. 하나\n1. 또 하나\n\n    [ref]: 2*3*4   __init__\n-----"),
	] as const;
}

/** The conversation of a work over two days, as the gateway answers when the page opens it. */
function workChatPage(lang: Lang, workId: string, mine: boolean, tools: boolean) {
	const detail = workStatus(lang, "normal").slots.find((slot) => slot?.id === workId);
	const answer = (id: string, at: string, en: string, ko: string, ends: boolean) => ({ id, at, type: "answer", itemId: id, text: say(lang, en, ko), ends });
	return {
		workId, before: null, live: null,
		work: { id: workId, title: detail?.title ?? workId, state: "running", stateNote: null, ended: false, answering: false, canWrite: true, refusal: null, clearable: false, model: { provider: "anthropic-subscription", id: "opus-5-5", thinkingLevel: "high" }, updatedAt: iso(2) },
		rows: [
			{ id: "c1", at: day(1, 23, 40), type: "instruction", seq: 1, text: say(lang, "Sort the travel photos by the day they were taken.", "여행 사진을 찍은 날짜별로 정리하세요.") },
			answer("e1", day(1, 23, 52), "The first five folders are done.", "폴더 5개를 끝냈습니다.", true),
			{ id: "t1", at: day(0, 0, 1), type: "tool", itemId: "t1", name: "bash", summary: "ls photos", status: "completed", output: "214 files" },
			answer("e2", day(0, 0, 2), "The other four are done as well.", "나머지 4개도 끝냈습니다.", true),
			{ id: "c2", at: day(0, 0, 58), type: "user", seq: 2, text: say(lang, "Which folder is the largest?", "어느 폴더가 가장 커요?"), delivery: "sent" },
			answer("e3", day(0, 0, 59), "The one of the second day, with 61 photos.", "둘째 날 폴더입니다. 61장이 있습니다.", true),
			...(tools ? Object.values(outputs(lang)).map((output, i) => ({ id: `f${i}`, at: iso(4), type: "tool", itemId: `f${i}`, name: "eval", summary: say(lang, "Looks at the photos", "사진을 살펴봅니다"), status: "completed", output })) : []),
			...(mine ? mineTexts(lang).map((text, i) => ({ id: `m${i}`, at: iso(3 - i), type: "user", seq: 3 + i, text, delivery: "sent" })) : []),
		],
	};
}

/** The to-do list a work keeps for itself, with a task in each state. */
function workTodoList(lang: Lang, workId: string) {
	const task = (status: string, en: string, ko: string) => ({ text: say(lang, en, ko), status });
	return { workId, list: { phases: [
		{ name: say(lang, "Sort", "정리"), tasks: [task("completed", "Read the dates of the photos", "사진의 날짜 읽기"), task("in_progress", "Put the photos into folders", "사진을 폴더에 넣기"), task("abandoned", "Look for doubles", "같은 사진 찾기")] },
		{ name: say(lang, "Names", "이름"), tasks: [task("pending", "Name the folders", "폴더에 이름 붙이기")] },
	] } };
}

/** The same texts as stored messages of the chat, behind those of [daysHistory]. */
const mineEvents = (lang: Lang) => mineTexts(lang).map((text, i) => ({ v: 1, id: `m${i}`, seq: 100 + i, ts: iso(3 - i), conv: "main", type: "message.user", data: { text } }));

const accountsStatus = { ready: true, unsupported: false, providers: [{ id: "anthropic-subscription", name: "Claude", state: "needs_attention" }, { id: "chatgpt-subscription", name: "ChatGPT", state: "ok" }] };
const on = { enabled: true };

function api(path: string, choices: URLSearchParams, lang: Lang): unknown {
	switch (path) {
		case "/api/settings/language": return { language: lang, ...(choices.has("windows") ? { windows: true } : {}) };
		case "/api/health": return { ok: true, omo: "ready", version: "0.0.0-preview" };
		case "/api/profile": return { nickname: say(lang, "User", "사용자"), agentName: say(lang, "Default agent", "메인 에이전트"), agentIcon: null };
		case "/api/model": return { current: { provider: "chatgpt-subscription", id: "gpt-6-astra", name: "GPT-6 Astra" }, thinkingLevel: "high", options: [{ provider: "chatgpt-subscription", id: "gpt-6-astra", name: "GPT-6 Astra" }, { provider: "anthropic-subscription", id: "claude-opus-5-5", name: "Claude Opus 5.5" }] };
		case "/api/commands": return [{ name: "skill:ultrawork", description: "Ultra", source: "skill" }, { name: "skill:mass-ulw", description: "Swarm", source: "skill" }, { name: "compact", description: say(lang, "Shorten the conversation", "대화 줄이기"), source: "extension" }];
		case "/api/memo": return { text: "", images: [] };
		case "/api/decisions": { const list = [...decisions(lang, Number(choices.get("decisions") ?? 2)), ...(choices.get("work") === "trouble" ? [brokenCard(lang)] : [])]; return { decisions: list, counters: { pending: list.length, submitted: 0, needsReview: 0, unresolved: list.length, required: list.length }, nextCursor: null }; }
		case "/api/work-status": return workStatus(lang, choices.get("work") ?? "normal");
		case "/api/usage": return usage(choices.get("usage") ?? "ok", Number(choices.get("reset") ?? 5_040));
		case "/api/accounts/status": return choices.get("accounts") === "none" ? { ...accountsStatus, ready: false, providers: accountsStatus.providers.map((provider) => ({ ...provider, state: "none" })) } : accountsStatus;
		case "/api/settings/voice": case "/api/settings/security-check": case "/api/settings/repo-security-check": case "/api/settings/main-goal": case "/api/settings/heavy-slots": return on;
		case "/api/settings/notifications": return { mode: "inbox-only" };
		case "/api/update/status": return choices.get("update") === "1" ? { current: "3.3.1-beta", latest: "3.4.0-beta", updatable: true, changelogUrl: "https://example.com/changes", checkedAt: iso(12) } : { current: "3.3.1-beta", latest: "3.3.1-beta", available: false, updatable: true, checkedAt: iso(12) };
		default: return settingsAnswer(path, lang, choices);
	}
}

/** The choices of the page that asked: its own address, or the address in the Referer of its requests. */
function choicesOf(req: Request): URLSearchParams {
	const referer = req.headers.get("referer");
	return referer ? new URL(referer).searchParams : new URL(req.url).searchParams;
}

// Each tab keeps its own choices: tabs of one address share localStorage, and a page follows a change made in another tab.
async function page(): Promise<Response> {
	const look = `const kept = new Map(); Object.defineProperty(window, "localStorage", { value: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)), removeItem: (k) => void kept.delete(k) } });
		window.__errors = []; for (const type of ["error", "unhandledrejection"]) addEventListener(type, (ev) => window.__errors.push(String(ev.reason?.stack ?? ev.error?.stack ?? ev.message)));
		localStorage.setItem("zgw.tour.done", "1"); localStorage.setItem("zgw.clap.enabled", "0"); const c = new URLSearchParams(location.search);
		if (c.has("tools")) for (const chat of ["main", "work"]) localStorage.setItem("zgw.steps." + chat, "on");
		if (c.has("theme")) localStorage.setItem("zgw.theme", c.get("theme")); localStorage.setItem("zgw.lite", c.get("lite") === "1" ? "1" : c.get("high") === "1" ? "high" : "0");
		const Plain = WebSocket; window.WebSocket = class extends Plain { constructor(address) { super(address + location.search); } };`;
	const html = (await Bun.file(join(webDir, "index.html")).text()).replace(/<script src="\/vendor\/(ort|vad)[^"]*"><\/script>\n/g, "").replace("<title>", `<script>${look}</script>\n<title>`);
	return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

const frame = (type: string, data: unknown, conv = "main") => JSON.stringify({ v: 1, id: `p${++sequence}`, ts: iso(), conv, type, data });

const server = Bun.serve<Socket>({
	hostname: "127.0.0.1",
	port,
	async fetch(req, srv) {
		const url = new URL(req.url);
		const choices = url.pathname === "/" || url.pathname === "/setup" ? url.searchParams : choicesOf(req);
		const lang: Lang = choices.get("lang") === "en" ? "en" : "ko";
		if (url.pathname === "/" || url.pathname === "/setup") return page();
		if (url.pathname === APK_PAGE_PATH) {
			return serveApkPage(req, url, {
				links: { check: (token) => token === "preview" ? "ok" : token === "over" ? "expired" : token ? "unknown" : "missing" },
				source: { info: () => ({ versionCode: 1, versionName: "3.3.1-beta", sha256: "0".repeat(64), file: "", size: 0 }) },
			});
		}
		// A socket request carries no Referer, so the page's script puts the choices on its address.
		if (url.pathname === "/ws") return srv.upgrade(req, { data: { choices: url.searchParams } }) ? undefined : new Response("upgrade failed", { status: 500 });
		if (url.pathname.startsWith("/api/")) {
			if (url.pathname === "/api/usage" && choices.get("usage") === "slow") await Promise.withResolvers<void>().promise;
			// The registered agents are locked, as they are in the product.
			if (url.pathname.startsWith("/api/agents")) return Response.json({ error: "agents_locked" }, { status: 423 });
			const decision = /^\/api\/decisions\/([^/]+)$/.exec(url.pathname); // one of them
			if (decision) return Response.json(decisions(lang, 2).find((entry) => entry.id === decision[1]) ?? { error: "not_found" });
			const refused = url.pathname === "/api/usage" ? USAGE_REFUSALS[choices.get("usage") ?? ""] : undefined;
			if (refused) return Response.json({ error: refused }, { status: 503 });
			const work = /^\/api\/works\/([^/]+)$/.exec(url.pathname)?.[1];
			if (work && choices.get("detail") === "fail") return Response.json({ error: "preview_refuses" }, { status: 503 });
			const body = work ? workDetail(lang, work, choices.get("work") ?? "normal") : api(url.pathname, choices, lang);
			return body === undefined ? Response.json({ error: "preview_has_none" }, { status: 404 }) : Response.json(body);
		}
		const full = normalize(join(webDir, url.pathname));
		const file = Bun.file(full);
		if (!full.startsWith(webDir) || !(await file.exists())) return new Response("not found", { status: 404 });
		return new Response(file, { headers: { "cache-control": "no-store" } });
	},
	websocket: {
		message(socket: ServerWebSocket<Socket>, raw) {
			const message = JSON.parse(String(raw)) as { readonly type?: string; readonly before?: number; readonly data?: { readonly workId?: string } };
			const { choices } = socket.data;
			const lang: Lang = choices.get("lang") === "en" ? "en" : "ko";
			if (message.type === "hello") {
				socket.send(frame("state.snapshot", {
					conversations: [{ id: "main", title: "main", threadId: "preview", createdAt: iso(4000) }], approvals: [], sessionTransitions: [], omo: "ready", stt: "off",
					capabilities: { sendModes: 1, ...(choices.has("windows") ? {} : { hostFileAttachments: 1 }) }, ...(choices.has("days") ? { workChat: true, workTodo: true, capabilities: { sendModes: 1, textReceipts: 1 } } : {}), workStatus: workStatus(lang, choices.get("work") ?? "normal"), activity: { main: { main: choices.get("answering") === "1", works: 0, state: choices.get("answering") === "1" ? "busy" : "idle", rev: 1 } },
				}, "*"));
			} else if (message.type === "work.chat.open") {
				socket.send(frame("work.chat.page", workChatPage(lang, message.data!.workId!, choices.has("mine"), choices.has("tools")), `work:${message.data!.workId}`));
			} else if (message.type === "work.todo.open") {
				socket.send(frame("work.todo", workTodoList(lang, message.data!.workId!), `work:${message.data!.workId}`));
			} else if (message.type === "history.get" && choices.has("days")) {
				const older = message.before !== undefined;
				socket.send(frame("history", { conv: "main", mode: older ? "before" : "latest", events: [...daysHistory(lang, older), ...(choices.has("mine") && !older ? mineEvents(lang) : [])], hasMore: !older && choices.get("days") === "1", reset: !older }));
			} else if (message.type === "history.get") {
				socket.send(frame("history", { conv: "main", events: choices.has("tools") ? toolsHistory(lang) : history(lang, choices.get("first")), hasMore: false, reset: true }));
				if (choices.get("answering") === "1") socket.send(frame("turn.started", {}));
			}
		},
	},
});
console.log(`pages preview: http://${server.hostname}:${server.port}/ (pid ${process.pid})`);
