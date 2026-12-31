import type { Language } from "./cli/messages.ts";
import { isWindows } from "./runtime/platform.ts";
import { DEFAULT_UI_LANGUAGE } from "./ui-language.ts";

/**
 * Fixed text the gateway server writes for people (HTTP `message` fields, chat notices and errors, notifications,
 * gateway-answered commands), in English and Korean (improvement 253). The language is the gateway-wide UI language
 * (the install home's `language` file, src/ui-language.ts); main.ts sets the source once at startup. Machine values
 * (`error`/`code` fields, event types) never go through here. Text is chosen when it is made: a notice already stored
 * in the chat history keeps the language it was made in.
 */

export type { Language };
/** `windows`: the wording of a gateway on a Windows PC, for a text that names the Mac (improvement 700). */
export type Text = Readonly<Record<Language, string>> & { readonly windows?: Readonly<Record<Language, string>> };

let source: () => Language = () => DEFAULT_UI_LANGUAGE;
let platform: string = process.platform;

/** main.ts: read the saved UI language each time text is made. Tests set a fixed language and restore it after. */
export function setServerLanguage(next: () => Language): void {
	source = next;
}

/** Tests on a Mac drive the Windows wording with it, and restore the platform after. */
export function setServerPlatform(next: string): void {
	platform = next;
}

export function serverLanguage(): Language {
	return source();
}

/** The text in `lang`, with each `{name}` replaced by `values[name]`; an unknown placeholder stays as written. */
export function textIn(lang: Language, text: Text, values: Readonly<Record<string, string | number>> = {}): string {
	const wording = (isWindows(platform) && text.windows) || text;
	return wording[lang].replace(/\{(\w+)\}/g, (placeholder, name: string) => Object.hasOwn(values, name) ? String(values[name]) : placeholder);
}

export function say(text: Text, values: Readonly<Record<string, string | number>> = {}): string {
	return textIn(source(), text, values);
}

/** True when `value` is the text in any language (for a reader that must recognize text made earlier or elsewhere). */
export function isTextOf(value: string, text: Text): boolean {
	return value === text.en || value === text.ko;
}

/** The service watch's notices (src/cli/service-watch.ts), sent by the gateway after it brought a service back or gave up. */
export const SERVICE_NAMES: Readonly<Record<"gateway" | "bridge", Text>> = { gateway: { en: "Gateway", ko: "게이트웨이" }, bridge: { en: "Bridge", ko: "브리지" } };
export const SERVICE_WATCH_NOTICE: Readonly<Record<"restored" | "gave_up", { readonly title: Text; readonly note: Text }>> = {
	restored: { title: { en: "A stopped service is running again", ko: "꺼진 서비스를 다시 켰습니다" },
		note: { en: "{services}: macOS had lost the registration or another install had taken it, so it was registered again. Work in progress may have been cut off.", ko: "{services}의 실행 등록이 사라졌거나 다른 설치로 바뀌어 다시 등록했습니다. 진행 중이던 작업은 끊겼을 수 있습니다." } },
	gave_up: { title: { en: "Automatic service recovery stopped", ko: "서비스 자동 복구를 멈췄습니다" },
		note: { en: "{services}: the registration was lost again after {attempts} repairs. Check `zigmini status` in a terminal, then run `zigmini start`.", ko: "{services}를 {attempts}번 되살렸지만 실행 등록이 또 사라졌습니다. 터미널에서 `zigmini status`로 확인한 뒤 `zigmini start`를 실행하세요." } },
};

/** Improvement 477: the scheduled-run loop's work title, goal and preface, and its phone notices (src/schedule/runs.ts). */
export const SCHEDULED_RUN_TITLE: Text = { en: "Scheduled: {name}", ko: "예약: {name}" };
export const SCHEDULED_RUN_GOAL: Text = { en: "Scheduled run of {name} ({local})", ko: "{name} 예약 실행 ({local})" };
export const SCHEDULED_RUN_PREFACE: Text = {
	en: "This work is a scheduled run. Schedule {name}, due {local}, time limit {minutes} minutes. The instruction below is the text the schedule's script or fixed instruction produced. Nobody may be watching, so report the result briefly in a work report.",
	ko: "이 작업은 예약 실행입니다. 예약 이름 {name}, 예정 시각 {local}, 실행 시간 상한 {minutes}분. 아래 지시는 예약의 스크립트나 고정 지시문이 낸 글입니다. 사람이 지켜보지 않을 수 있으니 결과를 작업 보고로 짧게 보고하세요.",
};
export const SCHEDULED_RUN_NOTICE: Readonly<Record<"missed" | "failed" | "interrupted" | "blocked" | "timeout", { readonly title: Text; readonly note: Text }>> = {
	missed: { title: { en: "Scheduled run missed: {name}", ko: "예약 실행을 놓쳤습니다: {name}" },
		note: { en: "More than 30 minutes passed after {local}, so this run was skipped.", ko: "예정 시각 {local}에서 30분이 넘게 지나 이번 실행을 건너뛰었습니다." } },
	failed: { title: { en: "Scheduled run failed: {name}", ko: "예약 실행 실패: {name}" },
		note: { en: "The run due {local} ended without a work ({reason}).", ko: "{local} 예정 실행이 작업 없이 끝났습니다 ({reason})." } },
	interrupted: { title: { en: "Scheduled run interrupted: {name}", ko: "예약 실행이 중단되었습니다: {name}" },
		note: { en: "The gateway stopped while the run due {local} was going, so it will not run again.", ko: "{local} 예정 실행 도중 게이트웨이가 멈춰서 다시 실행하지 않습니다." } },
	blocked: { title: { en: "Scheduled run skipped: {name}", ko: "예약 실행을 건너뛰었습니다: {name}" },
		note: { en: "The previous work has not finished, so this run was skipped. Previous work: {work}", ko: "앞 작업이 끝나지 않아 이번 실행을 건너뛰었습니다. 앞 작업: {work}" } },
	timeout: { title: { en: "Scheduled work over its time limit: {work}", ko: "예약 작업 시간 초과: {work}" },
		note: { en: "The time limit of {minutes} minutes passed, so the work was asked to stop.", ko: "실행 시간 상한 {minutes}분이 지나 작업에 멈추라고 요청했습니다." } },
};
export const SCHEDULED_RUN_SECRETS: Text = { en: " Secret-looking text: {summary}.", ko: " 비밀 값으로 보이는 글: {summary}." };

/** Bug 975: the words of the phone alerts of inbox cards (src/card-notices.ts). A lock screen may show them. */
export const CARD_NOTICE = {
	title: { en: "An answer is needed", ko: "답변이 필요합니다" },
	answer: { en: "Answer it in the inbox.", ko: "확인함에서 답해 주세요." },
	permission: { en: "The agent waits until you allow or deny it.", ko: "허용하거나 거절할 때까지 에이전트가 기다립니다." },
	repository: { en: "Repository: {repository}", ko: "저장소: {repository}" },
	found: { en: "Found: {summary}", ko: "찾은 것: {summary}" },
	unchecked: { en: "The security check couldn't finish.", ko: "보안검사를 끝내지 못했습니다." },
	not_sent: { en: "It wasn't sent. Choose whether to send it.", ko: "아직 보내지 않았습니다. 보낼지 골라 주세요." },
	agent: { en: "Agent: {agent}", ko: "에이전트: {agent}" },
	agent_tool: { en: "Agent: {agent}\nTool: {tool}", ko: "에이전트: {agent}\n도구: {tool}" },
} as const satisfies Readonly<Record<string, Text>>;
/** The titles of the cards that store none; the web page and the app make theirs from the kind of the card. */
export const CARD_NOTICE_TITLE = {
	tool: { en: "Tool access request", ko: "도구 사용 허가" },
	wider_tool: { en: "Wider tool access request", ko: "도구 권한 범위 넓히기" },
	known_tools: { en: "Confirm existing permissions", ko: "기존 도구 권한 확인" },
	file_transfer: { en: "Share a file with another agent?", ko: "다른 에이전트에게 파일을 넘길까요?" },
	file_review: { en: "File read review", ko: "파일 읽기 검토" },
	held_message: { en: "Security check of the message", ko: "메시지 보안 확인" },
	held_answer: { en: "Security check of the answer", ko: "답변 보안 확인" },
} as const satisfies Readonly<Record<string, Text>>;
/** The tools an agent can ask for, named as on the web card (web/i18n/decisions.js). */
export const TOOL_NAMES: Readonly<Record<string, Text>> = {
	zgw_aside: { en: "Aside browser control", ko: "Aside 브라우저 제어" },
	web_search: { en: "Web search", ko: "웹 검색" },
	webfetch: { en: "Web page fetch", ko: "웹 페이지 가져오기" },
	read: { en: "Read the knowledge folder", ko: "지식 폴더 읽기" },
	write: { en: "Write files in the knowledge folder", ko: "지식 폴더에 파일 쓰기" },
	edit: { en: "Edit files in the knowledge folder", ko: "지식 폴더 파일 고치기" },
	zgw_agent_history_search: { en: "Conversation history search", ko: "대화 기록 검색" },
	thread_close: { en: "Close session", ko: "세션 닫기" },
	thread_archive: { en: "Archive session", ko: "세션 보관" },
};

/** Improvement 477 todo 8: the confirm card main's schedule proposal opens (src/schedule/proposals.ts). */
export const SCHEDULE_PROPOSAL_TITLE: Readonly<Record<"create" | "update" | "delete" | "enable" | "disable", Text>> = {
	create: { en: "Make this a scheduled run?", ko: "예약 작업으로 만들까요?" },
	update: { en: "Change this scheduled run?", ko: "예약을 바꿀까요?" },
	delete: { en: "Delete this scheduled run?", ko: "예약을 지울까요?" },
	enable: { en: "Turn this scheduled run on?", ko: "예약을 켤까요?" },
	disable: { en: "Turn this scheduled run off?", ko: "예약을 끌까요?" },
};
export const SCHEDULE_PROPOSAL_FIELDS: Readonly<Record<"name" | "rule" | "kind" | "cwd" | "scriptTimeout" | "workLimit", Text>> = {
	name: { en: "Name: {value}", ko: "이름: {value}" },
	rule: { en: "When: {value} (time zone {zone})", ko: "주기: {value} (시간대 {zone})" },
	kind: { en: "Content: {value}", ko: "내용 종류: {value}" },
	cwd: { en: "Work folder: {value}", ko: "작업 폴더: {value}" },
	scriptTimeout: { en: "Script time limit: {value} seconds", ko: "스크립트 시간 상한: {value}초" },
	workLimit: { en: "Work time limit: {value} minutes", ko: "작업 시간 상한: {value}분" },
};
export const SCHEDULE_PROPOSAL_KIND: Readonly<Record<"script" | "text", Text>> = {
	script: { en: "script", ko: "스크립트" },
	text: { en: "fixed instruction", ko: "고정 지시문" },
};
export const SCHEDULE_PROPOSAL_RULE: Readonly<Record<"once" | "daily" | "weekly", Text>> = {
	once: { en: "once, {date} {time}", ko: "한 번만, {date} {time}" },
	daily: { en: "every day {time}", ko: "매일 {time}" },
	weekly: { en: "every week on {days} {time}", ko: "매주 {days} {time}" },
};
export const SCHEDULE_PROPOSAL_WEEKDAYS: Text = { en: "Sun,Mon,Tue,Wed,Thu,Fri,Sat", ko: "일,월,화,수,목,금,토" };
export const SCHEDULE_PROPOSAL_WARNING: Readonly<Record<"script" | "text", Text>> = {
	script: { en: "If you allow this, the script runs at each set time with nobody watching, with this Mac user's permissions. Its output becomes the instruction of a new work.",
		ko: "허가하면 이 스크립트가 사람 없이 정해 둔 시각마다 이 맥 사용자 권한으로 실행됩니다. 출력은 새 작업의 지시가 됩니다." },
	text: { en: "If you allow this, this instruction starts a new work at each set time with nobody watching.",
		ko: "허가하면 정해 둔 시각마다 사람 없이 이 지시문으로 새 작업이 시작됩니다." },
};
