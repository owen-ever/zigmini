// Work 469c844d: the invented works that phone.ts shows, and the two processes it starts from this file:
//   with FAKE_MODEL_PORT   the model behind the works: it writes its answers slowly and keeps the running work busy
//   with ZGW_PORT          the gateway, after a look at the six values that keep it apart from an installed one
// Every name, title and text is invented.
import { existsSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseWorkEnvelope, workEnvelope } from "../../../src/work-envelope.ts";
import type { Store } from "../../../src/store.ts";
import { reportRuleOf, userMessagePayload } from "../../../src/work-user.ts";
import { isSummaryRequest } from "../../../test/fixtures/summary-request.ts";

export type Lang = "ko" | "en";
export type Part = "running" | "question" | "failed" | "completed" | "cancelled" | "waiting";
/** One line of a conversation: an instruction of main, a text of the user, an answer, a step, or the start of today. */
type Line = { main: string } | { user: string } | { answer: string } | { step: string; args: Record<string, unknown>; output: string; failed?: true } | "today";
export interface InventedWork {
	readonly part: Part;
	readonly title: string;
	/** Words of the oldest and of the newest row, to look for on a screen. */
	readonly first: string;
	readonly last: string;
	readonly lines: readonly Line[];
	/** An instruction that the gateway hands to the work after its start, so the engine really runs it. */
	readonly next?: string;
	readonly report?: string;
}

const command = (summary: string, output: string, failed?: true): Line => ({ step: "eval", args: { language: "js", summary, code: "await run()" }, output, ...(failed ? { failed } : {}) });
const read = (path: string, output: string): Line => ({ step: "read", args: { path }, output });

export const people = (lang: Lang) => lang === "ko" ? { nickname: "하늘", agentName: "모아" } : { nickname: "Robin", agentName: "Moa" };

export function works(lang: Lang): InventedWork[] {
	const t = (ko: string, en: string) => lang === "ko" ? ko : en;
	const books = Array.from({ length: 42 }, (_, i) => {
		const kinds = lang === "ko" ? ["조용한", "늦은", "작은", "푸른", "오래된", "느린", "하얀"] : ["Quiet", "Late", "Little", "Blue", "Old", "Slow", "White"];
		const things = lang === "ko" ? ["정원", "우산", "기차역", "겨울 바다", "부엌", "편지함"] : ["Garden", "Umbrella", "Station", "Winter Sea", "Kitchen", "Letter Box"];
		return `${kinds[i % 7]} ${things[i % 6]}`;
	});
	const firsts = {
		running: t("여행 사진을 날짜별로 정리하고 흐린 사진을 골라 주세요.", "Sort the travel photos by day and pick out the blurred ones."),
		question: t("주말 저녁 식단을 네 가지로 짜 주세요.", "Plan four dinners for the weekend."),
		failed: t("동네 도서관의 행사 일정을 표로 옮겨 주세요.", "Copy the events of the town library into a table."),
		completed: t("이번 주 주간 보고서를 한 쪽으로 써 주세요.", "Write this week's weekly report on one page."),
		cancelled: t("지난달 가계부를 항목별 표로 만들어 주세요.", "Turn last month's household budget into a table."),
		waiting: t("책장에 있는 책의 목록을 만들어 주세요.", "Make a list of the books on the shelf."),
	};
	const lasts = {
		running: t("둘째 날 사진부터 이어서 보겠습니다.", "I will go on with the photos of day two."),
		question: t("채소를 많이 쓰는 식단으로 하겠습니다.", "I will use a lot of vegetables."),
		failed: t("일정 파일이 비어 있어서 표를 만들지 못했습니다.", "The file with the events is empty, so there is no table."),
		completed: t("보고서를 다 썼습니다.", "The report is finished."),
		cancelled: t("여기까지 하고 멈추겠습니다.", "I stop here."),
		waiting: t("다음에 할 일을 알려 주시면 이어서 하겠습니다.", "Tell me what to do next and I will go on."),
	};
	const work = (part: Part, title: string, lines: Line[], more: Pick<InventedWork, "next" | "report"> = {}): InventedWork =>
		({ part, title, first: firsts[part], last: lasts[part], lines: [{ main: firsts[part] }, ...lines, { answer: lasts[part] }], ...more });
	return [
		work("running", t("여행 사진 정리", "Sort travel photos"), [
			{ answer: t("먼저 사진이 몇 장인지 보겠습니다.", "First I count the photos.") },
			command(t("사진 수 세기", "Count the photos"), t("사진 214장", "214 photos")),
			command(t("날짜별로 나누기", "Group them by day"), t("첫째 날 61장\n둘째 날 88장\n셋째 날 65장\n모두 214장", "Day one: 61\nDay two: 88\nDay three: 65\nAll: 214")),
			{ answer: t("날짜별로 나눴습니다.\n\n| 날 | 사진 | 흐린 사진 |\n|---|---|---|\n| 첫째 날 | 61장 | 4장 |\n| 둘째 날 | 88장 | 보는 중 |\n| 셋째 날 | 65장 | 보는 중 |",
				"The photos are grouped by day.\n\n| Day | Photos | Blurred |\n|---|---|---|\n| One | 61 | 4 |\n| Two | 88 | not yet |\n| Three | 65 | not yet |") },
			"today",
			{ user: t("바다에서 찍은 사진은 흐려도 남겨 줘.", "Keep the photos from the sea, even the blurred ones.") },
			{ answer: t("네, **바다 사진은 모두 남기겠습니다.** 나머지 가운데 흐린 것만 고르겠습니다.", "Yes, **all photos from the sea stay.** I only pick blurred ones among the others.") },
		], { next: t("둘째 날과 셋째 날 사진도 이어서 봐 주세요.", "Go on with the photos of day two and day three.") }),
		work("question", t("주말 식단 짜기", "Weekend dinners"), [
			read("kitchen/fridge.txt", t("두부 2모\n애호박 1개\n달걀 6개\n버섯 한 봉지", "Tofu\nCourgette\nSix eggs\nMushrooms")),
			"today",
			{ answer: t("냉장고에 있는 재료로 시작하겠습니다.\n\n- 두부와 버섯\n- 달걀과 애호박", "I start with what is in the fridge.\n\n- Tofu and mushrooms\n- Eggs and courgette") },
		], { next: t("일요일 저녁은 무엇이 좋을지 물어보고 정해 주세요.", "Ask what is wanted for Sunday evening and then decide.") }),
		work("failed", t("도서관 행사 표", "Library events"), [
			command(t("행사 일정 파일 찾기", "Look for the file with the events"), "events/december.txt"),
			"today",
			command(t("행사 일정 읽기", "Read the events"), t("읽을 줄이 없습니다.\nevents/december.txt: 0줄", "Nothing to read.\nevents/december.txt: 0 lines"), true),
			{ user: t("다른 폴더에도 있는지 봐 줘.", "Look in the other folders too.") },
			command(t("다른 폴더에서 찾기", "Look in the other folders"), t("찾은 파일 없음", "No file found")),
		], { report: t("일정 파일이 비어 있어서 표를 만들지 못했습니다.", "The file with the events is empty, so there is no table.") }),
		work("completed", t("주간 보고서", "Weekly report"), [
			read("report/notes.txt", t("월: 화분 옮기기\n화: 창고 정리\n수: 자전거 수리\n목: 페인트 고르기\n금: 선반 달기", "Mon: move the plants\nTue: tidy the shed\nWed: mend the bicycle\nThu: choose the paint\nFri: put up the shelf")),
			{ answer: t("메모를 읽었습니다. 다섯 가지 일이 있습니다.", "I read the notes. There are five things.") },
			{ user: t("표도 하나 넣어 줘.", "Add a table as well.") },
			{ answer: t("네, 요일별 표를 넣겠습니다.", "Yes, I add one with the days.") },
			"today",
			{ main: t("표를 넣고 마무리해 주세요.", "Add the table and finish.") },
			command(t("보고서 저장", "Save the report"), "report/week.md"),
			command(t("맞춤법 검사", "Check the spelling"), t("1쪽 확인\n틀린 곳 2개\n2개 모두 고침", "1 page checked\n2 mistakes\nboth corrected")),
			{ answer: t("**이번 주에 한 일**\n\n- 화분을 옮기고 창고를 정리했습니다.\n- 자전거를 고쳤습니다.\n\n| 요일 | 일 | 상태 |\n|---|---|---|\n| 월 | 화분 옮기기 | 끝 |\n| 수 | 자전거 수리 | 끝 |\n| 금 | 선반 달기 | 다음 주 |",
				"**Done this week**\n\n- The plants are moved and the shed is tidy.\n- The bicycle works again.\n\n| Day | What | State |\n|---|---|---|\n| Mon | Plants | done |\n| Wed | Bicycle | done |\n| Fri | Shelf | next week |") },
			command(t("파일 확인", "Look at the file"), t("report/week.md 1쪽", "report/week.md, 1 page")),
		], { report: t("주간 보고서를 한 쪽으로 썼습니다.", "The weekly report is written, on one page.") }),
		work("cancelled", t("가계부 표 만들기", "Household budget"), [
			command(t("영수증 합계 내기", "Add up the receipts"), t("식비 31건\n교통 12건\n집 4건", "Food: 31\nTravel: 12\nHome: 4")),
			"today",
			{ answer: t("| 항목 | 건수 |\n|---|---|\n| 식비 | 31 |\n| 교통 | 12 |\n| 집 | 4 |", "| Kind | Receipts |\n|---|---|\n| Food | 31 |\n| Travel | 12 |\n| Home | 4 |") },
			{ user: t("이건 다음 달에 할게.", "I will do this next month.") },
		], { report: t("다음 달로 미루어 취소했습니다.", "Cancelled, because it waits until next month.") }),
		work("waiting", t("책장 목록", "Book list"), [
			...books.flatMap((title, i): Line[] => [
				...(i === 30 ? ["today" as const] : []),
				read(`shelf/${i + 1}.txt`, title),
				command(t(`${i + 1}번째 책의 쪽수 확인`, `Look up the pages of book ${i + 1}`), t(`${title}\n${120 + i * 7}쪽`, `${title}\n${120 + i * 7} pages`)),
				{ answer: t(`${i + 1}번째 책은 "${title}"입니다.`, `Book ${i + 1} is "${title}".`) },
			]),
			{ user: t("모두 몇 권이야?", "How many are there?") },
			{ answer: t("모두 **42권**입니다.", "There are **42** books.") },
			command(t("목록 저장", "Save the list"), "shelf/list.md"),
		], { report: t("책 42권의 목록을 만들었습니다.", "The list of 42 books is finished.") }),
	];
}

/** Writes the works into a new store and their conversations into the session folder, with rows of yesterday and of today. Returns the id of each. */
export function seedWorks(store: Store, lang: Lang, folders: { readonly sessions: string; readonly cwd: string; readonly main: string }): { ids: Record<Part, string>; times: { table: "work_items" | "work_commands"; id: string; at: string }[] } {
	const ids = {} as Record<Part, string>, times: { table: "work_items" | "work_commands"; id: string; at: string }[] = [];
	const now = Date.now(), midnight = new Date(now).setHours(0, 0, 0, 0), yesterday = midnight - 10 * 3_600_000;
	for (const work of works(lang)) {
		const sessionPath = join(folders.sessions, `zgw-work-${work.part}.jsonl`), key = (name: string) => `invented-${work.part}-${name}`;
		const { work: item, command: start } = store.createWork({ ownerConv: "main", title: work.title, goal: work.first, cwd: folders.cwd, sessionPath, requestKey: key("start"),
			sourceSessionPath: folders.main, thinkingLevel: "high", payload: { instructions: work.first, part: work.part } });
		ids[work.part] = item.id;
		const today = work.lines.indexOf("today"), rows = work.lines.filter((line) => line !== "today");
		const from = Math.max(midnight + 60_000, now - 90 * 60_000), pace = Math.max(1000, (now - 180_000 - from) / (rows.length - today));
		const timeOf = (i: number) => Math.round(i < today ? yesterday + i * 150_000 : from + (i - today) * pace);
		const entries: Record<string, unknown>[] = [{ type: "session", version: 3, id: crypto.randomUUID(), timestamp: new Date(yesterday - 1000).toISOString(), cwd: folders.cwd }];
		let parentId: string | null = null, seq = start.seq;
		const add = (i: number, message: Record<string, unknown>) => {
			const id = crypto.randomUUID().slice(0, 8);
			entries.push({ type: "message", id, parentId, timestamp: new Date(timeOf(i)).toISOString(), message: { ...message, timestamp: timeOf(i) } });
			parentId = id;
		};
		const assistant = (i: number, content: unknown[], stopReason: "stop" | "toolUse") => add(i, { role: "assistant", content, api: "openai-completions", provider: "fake", model: "fake-1", stopReason,
			usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 15, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } });
		let said: { type: "text"; text: string }[] = [];
		rows.forEach((line, i) => {
			const next = rows[i + 1];
			if ("main" in line || "user" in line) {
				const request = { requestKey: key(String(i)), sourceSessionPath: folders.main };
				const given = i === 0 ? start : "main" in line ? store.addWorkCommand(item.id, { ...request, kind: "instruct", payload: { instructions: line.main } })
					: store.addUserCommand(item.id, "message", { ...request, requestKey: JSON.stringify(["user-message", item.id, crypto.randomUUID()]), kind: "instruct", payload: userMessagePayload({ text: line.user, images: [], ended: null, reopen: false }) });
				store.setWorkCommandDelivery(given.id, "accepted");
				times.push({ table: "work_commands", id: given.id, at: new Date(timeOf(i)).toISOString() });
				seq = given.seq;
				add(i, { role: "user", content: [{ type: "text", text: workEnvelope({ version: 1, work_id: item.id, command_id: given.id, command_seq: given.seq, kind: given.kind, payload: given.payload, report_rule: reportRuleOf(given.payload, "Report the outcome.") }) }] });
			} else if ("answer" in line) {
				const text = { type: "text" as const, text: line.answer };
				// What a work says before a step is one message with that step, as the engine writes it.
				if (next && "step" in next) said = [text];
				else assistant(i, [text], "stop");
			} else {
				const id = `call_${work.part}_${i}`;
				assistant(i, [...said, { type: "toolCall", id, name: line.step, arguments: line.args }], "toolUse");
				said = [];
				add(i, { role: "toolResult", toolCallId: id, toolName: line.step, content: [{ type: "text", text: line.output }], isError: line.failed === true });
			}
		});
		// Main read these texts long ago; an unread one would hold back main's instructions.
		for (const note of store.unreadUserNotes("main", item.id)) store.readUserNote(note.id);
		writeFileSync(sessionPath, `${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`);
		if (work.report !== undefined) {
			const kind = work.part === "waiting" ? "waiting" : work.part as "failed" | "completed" | "cancelled";
			const update = store.recordWorkUpdate(item.id, { sourceKey: key("end"), kind, commandSeq: seq, summary: work.report, details: work.part === "waiting" ? { instruction_done: true } : {} });
			store.publishWorkUpdates("main", [update.id], work.report);
		}
		if (work.next !== undefined) store.addWorkCommand(item.id, { kind: "instruct", requestKey: key("next"), sourceSessionPath: folders.main, payload: { instructions: work.next } });
		else times.push({ table: "work_items", id: item.id, at: new Date(timeOf(rows.length - 1)).toISOString() });
	}
	return { ids, times };
}

/** What a work writes to a text of the user. The last sentence of each is `ANSWER_END`. */
const answers = (lang: Lang) => lang === "ko"
	? ["네, 말씀하신 대로 하겠습니다. 지금까지 본 사진 가운데 **바다에서 찍은 사진**은 모두 따로 모아 두었습니다. 흐린 사진은 바로 지우지 않고 한 폴더에 옮겨 두겠습니다. 그러면 나중에 직접 보고 고르실 수 있습니다. 남은 일도 같은 방법으로 이어서 하겠습니다. 다 되면 여기에 적어 두겠습니다.",
		"좋은 생각입니다. 먼저 할 일을 셋으로 나눠 보았습니다.\n\n- 날짜와 이름을 맞춥니다.\n- 겹치는 것을 하나로 모읍니다.\n- 마지막에 표로 정리합니다.\n\n첫 번째 일은 벌써 절반쯤 끝났습니다. 두 번째 일은 조금 더 걸립니다. 다 되면 여기에 적어 두겠습니다."]
	: ["Yes, I will do it the way you say. So far I put **the photos from the sea** in a place of their own. I do not delete the blurred ones; they go into one folder. Then you can look at them later and choose for yourself. I will do the rest in the same way. I will write here when it is finished.",
		"That is a good idea. I split the job into three parts.\n\n- Match the dates and the names.\n- Bring together what is there twice.\n- Put it all into a table at the end.\n\nThe first part is about half finished. The second one takes a little longer. I will write here when it is finished."];
export const ANSWER_END = (lang: Lang) => lang === "ko" ? "다 되면 여기에 적어 두겠습니다." : "I will write here when it is finished.";
export const QUESTION = (lang: Lang) => lang === "ko" ? "일요일 저녁은 무엇이 좋을까요?" : "What would you like on Sunday evening?";

/** The gateway's own process says and checks what keeps it apart, so the values are the ones it really runs with. */
async function gateway(): Promise<void> {
	const env = process.env, own = realpathSync(tmpdir()), values = Object.fromEntries(["ZIGMINI_HOME", "ZGW_HOME", "ZGW_PORT", "ZGW_LAN_PORT", "ZIGMINI_LAUNCHD_PREFIX", "BUN_INSTALL"].map((name) => [name, env[name] ?? ""]));
	console.log(`ISOLATED ${JSON.stringify(values)}`);
	const shared = Object.entries(values).filter(([name, value]) => name.endsWith("PORT") ? !(Number(value) > 0) || ["8700", "8701"].includes(value)
		: name === "ZIGMINI_LAUNCHD_PREFIX" ? !value.startsWith("com.zigmini.test-") : !value.startsWith(`${own}/`));
	if (shared.length > 0) throw new Error(`not isolated: ${shared.map(([name]) => name).join(", ")}`);
	await import("../../../src/main.ts");
}

type Message = { readonly role: string; readonly content?: unknown; readonly tool_call_id?: string };
const textOf = ({ content }: Message): string => typeof content === "string" ? content
	: Array.isArray(content) ? content.filter((part) => part?.type === "text").map((part) => String(part.text)).join("\n") : "";
const ANSWER_MS = 8000;

function model(): void {
	const lang = process.env.WORK_CHAT_LANG as Lang, go = process.env.WORK_CHAT_GO!;
	let serial = 0;
	const line = (delta: unknown, finish: string | null = null) => `data: ${JSON.stringify({ id: "invented", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
	const end = `data: ${JSON.stringify({ id: "invented", object: "chat.completion.chunk", model: "fake-1", choices: [], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } })}\n\ndata: [DONE]\n\n`;
	type Call = { readonly name: string; readonly args: unknown };
	/** Text first and then a step, both optional. A slow text comes in pieces of a few letters. */
	const reply = (request: Request, text: string, { call, slow = false }: { call?: Call; slow?: boolean } = {}) => {
		const pieces = slow ? text.match(/[\s\S]{1,4}/g)! : text ? [text] : [];
		return new Response(async function* () {
			yield line({ role: "assistant", content: "" });
			for (const piece of pieces) {
				if (request.signal.aborted) return;
				yield line({ content: piece });
				if (slow) await Bun.sleep(ANSWER_MS / pieces.length);
			}
			if (call) yield line({ tool_calls: [{ index: 0, id: `call_live_${Date.now().toString(36)}_${++serial}`, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } }] });
			yield line({}, call ? "tool_calls" : "stop") + end;
		} as unknown as BodyInit, { headers: { "content-type": "text/event-stream" } });
	};
	/** A step of the running work. It ends at once when the file `go` appears, because the engine hands over a new text between two steps. */
	let looked = 0;
	const step = (): Call => {
		looked = looked % 150 + 6;
		const seen = lang === "ko" ? `사진 ${looked}장 확인, 흐린 사진 ${looked % 5}장` : `${looked} photos checked, ${looked % 5} blurred`;
		return { name: "eval", args: { language: "js", summary: lang === "ko" ? `둘째 날 사진 보기 (${looked}/153)` : `Look at the photos of day two (${looked}/153)`, on_timeout: "error", timeout: 60,
			code: `const fs = await import("node:fs"); for (let i = 0; i < 250 && !fs.existsSync(${JSON.stringify(go)}); i++) await Bun.sleep(100); fs.rmSync(${JSON.stringify(go)}, { force: true }); print(${JSON.stringify(seen)});` } };
	};
	let answered = 0;
	Bun.serve({
		hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
		async fetch(request) {
			if (new URL(request.url).pathname.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
			const body = await request.json() as { messages?: Message[]; tools?: { function?: { name?: string } }[]; tool_choice?: string };
			const messages = body.messages ?? [], tools = (body.tools ?? []).flatMap((tool) => tool.function?.name ?? []);
			if (isSummaryRequest(body.tool_choice, messages)) return reply(request, "<summary>An invented conversation.</summary>");
			const commands = messages.flatMap((message, index) => {
				// The engine sends the gateway's own rules in the same message, in front of the command.
				const command = message.role === "user" ? textOf(message).split("\n").map(parseWorkEnvelope).find((found) => found !== null) : null;
				return command ? [{ index, seq: command.command_seq, payload: command.payload as Record<string, unknown> }] : [];
			});
			const last = commands.at(-1);
			if (!last) return reply(request, lang === "ko" ? "네, 확인했습니다." : "Yes, I have seen it.");
			const part = commands[0]!.payload.part as Part, fresh = last.index > messages.map((message) => message.role).lastIndexOf("assistant");
			const reopened = last.payload.author === "user" && last.payload.report === undefined && last.payload.ended === undefined;
			const busy = part === "running" && last.payload.ended === undefined || reopened;
			if (fresh && last.payload.author === "user") return reply(request, answers(lang)[answered++ % 2]!, { slow: true, ...(busy ? { call: step() } : {}) });
			if (busy) return reply(request, "", { call: step() });
			if (part !== "question") return reply(request, lang === "ko" ? "네, 알겠습니다." : "Yes, understood.");
			if (fresh) {
				const option = (label: string, description: string) => ({ label, description });
				const options = lang === "ko" ? [option("버섯전골", "냉장고의 버섯과 두부를 씁니다."), option("애호박 파스타", "20분이면 됩니다.")] : [option("Mushroom stew", "Uses the mushrooms and the tofu."), option("Courgette pasta", "Takes twenty minutes.")];
				return reply(request, "", { call: { name: tools.includes("ask_user_question") ? "ask_user_question" : "request_user_input",
					args: { waitForAnswer: true, questions: [{ question: QUESTION(lang), header: lang === "ko" ? "일요일" : "Sunday", multiSelect: false, options }] } } });
			}
			const results = messages.slice(last.index).filter((message) => message.role === "tool").length;
			const summary = lang === "ko" ? "주말 식단을 정했습니다." : "The dinners are planned.";
			return reply(request, summary, results === 1 ? { call: { name: "zgw_work_report", args: { kind: "waiting", command_seq: last.seq, summary, details: { instruction_done: true } } } } : {});
		},
	});
	if (existsSync(go)) throw new Error("the file that ends a step is there before the first step");
	console.log("fake model listening");
}

if (import.meta.main) {
	if (process.env.FAKE_MODEL_PORT) model();
	else if (process.env.ZGW_PORT) await gateway();
	else throw new Error("phone.ts starts this file");
}
