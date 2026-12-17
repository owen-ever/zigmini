import type { Language } from "./cli/messages.ts";
import { DEFAULT_UI_LANGUAGE } from "./ui-language.ts";

/**
 * Fixed text the gateway server writes for people (HTTP `message` fields, chat notices and errors, notifications,
 * gateway-answered commands), in English and Korean (improvement 253). The language is the gateway-wide UI language
 * (the install home's `language` file, src/ui-language.ts); main.ts sets the source once at startup. Machine values
 * (`error`/`code` fields, event types) never go through here. Text is chosen when it is made: a notice already stored
 * in the chat history keeps the language it was made in.
 */

export type { Language };
export type Text = Readonly<Record<Language, string>>;

let source: () => Language = () => DEFAULT_UI_LANGUAGE;

/** main.ts: read the saved UI language each time text is made. Tests set a fixed language and restore it after. */
export function setServerLanguage(next: () => Language): void {
	source = next;
}

export function serverLanguage(): Language {
	return source();
}

/** The text in `lang`, with each `{name}` replaced by `values[name]`; an unknown placeholder stays as written. */
export function textIn(lang: Language, text: Text, values: Readonly<Record<string, string | number>> = {}): string {
	return text[lang].replace(/\{(\w+)\}/g, (placeholder, name: string) => Object.hasOwn(values, name) ? String(values[name]) : placeholder);
}

export function say(text: Text, values: Readonly<Record<string, string | number>> = {}): string {
	return textIn(source(), text, values);
}

/** True when `value` is the text in any language (for a reader that must recognize text made earlier or elsewhere). */
export function isTextOf(value: string, text: Text): boolean {
	return value === text.en || value === text.ko;
}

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
