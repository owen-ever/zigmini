#!/usr/bin/env bun
/**
 * 일정 관리 CLI (에이전트가 쓰는 손). 노션의 "지그미니 일정" 데이터베이스를 읽고 씁니다.
 *
 *   bun host/schedule/cli.ts setup <노션 페이지 URL 또는 id>   페이지 아래에 일정 DB를 만들고 schedule.json 에 기록
 *   bun host/schedule/cli.ts list [--from 2026-09-28] [--days 7]
 *   bun host/schedule/cli.ts add --title "치과" --start "2026-09-28 15:00" [--end "..."] [--remind 30] [--note "..."]
 *   bun host/schedule/cli.ts update <id> [--title ..] [--start ..] [--end ..] [--remind ..] [--note ..] [--status 예정|완료|취소]
 *   bun host/schedule/cli.ts done <id> | cancel <id> | delete <id>
 *
 * 시각은 "YYYY-MM-DD HH:MM"(ZGW_TIMEZONE, 기본 Asia/Seoul 기준) 또는 오프셋이 붙은 ISO, 날짜만 쓰면 종일 일정입니다.
 * --remind 는 시작 몇 분 전에 폰으로 알릴지(비우면 게이트웨이 기본값 10분, 음수면 알림 없음). 결과는 JSON 으로 출력합니다.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { createScheduleDatabase, type EventInput, NotionSchedule, notionId, STATUS } from "../../src/schedule/notion.ts";
import type { ScheduleConfig } from "../../src/schedule/reminders.ts";
import { utcOffset } from "../../src/schedule/reminders.ts";

const HOME = process.env.HOME ?? "";
const TOKEN_FILE = process.env.ZGW_NOTION_TOKEN_FILE ?? join(HOME, ".zigmini-gateway/secrets/notion-token");
const CONFIG_FILE = process.env.ZGW_SCHEDULE_FILE ?? join(HOME, ".zigmini-gateway/gateway-data/schedule.json");
const TIME_ZONE = process.env.ZGW_TIMEZONE ?? "Asia/Seoul";

function fail(message: string): never {
	console.error(message);
	process.exit(1);
}

function token(): string {
	const t = existsSync(TOKEN_FILE) ? readFileSync(TOKEN_FILE, "utf8").trim() : "";
	if (!t) fail(`노션 토큰이 없습니다: ${TOKEN_FILE}`);
	return t;
}

function schedule(): NotionSchedule {
	if (!existsSync(CONFIG_FILE)) fail(`일정 DB가 아직 없습니다. 먼저 setup 을 실행하세요 (${CONFIG_FILE})`);
	const cfg = JSON.parse(readFileSync(CONFIG_FILE, "utf8")) as ScheduleConfig;
	return new NotionSchedule(token(), cfg.dataSourceId);
}

/** "2026-09-28 15:00" -> "2026-09-28T15:00:00+09:00"; a bare date stays a date (all-day); ISO with offset passes through. */
export function toNotionTime(input: string, timeZone = TIME_ZONE): string {
	const s = input.trim();
	if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
	if (/[+-]\d{2}:\d{2}$|Z$/.test(s)) return s;
	const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
	if (!m) fail(`시각 형식을 모르겠습니다: ${input} (예: 2026-09-28 15:00)`);
	const local = `${m[1]}T${(m[2] as string).padStart(2, "0")}:${m[3]}:${m[4] ?? "00"}`;
	return `${local}${utcOffset(timeZone, Date.parse(`${local}Z`))}`;
}

function localDayStart(day: string): Date {
	return new Date(Date.parse(`${day}T00:00:00${utcOffset(TIME_ZONE, Date.parse(`${day}T12:00:00Z`))}`));
}

function eventInput(v: Record<string, string | undefined>): EventInput {
	const input: EventInput = {};
	if (v.title !== undefined) input.title = v.title;
	if (v.start !== undefined) input.start = toNotionTime(v.start);
	if (v.end !== undefined) input.end = v.end === "" ? null : toNotionTime(v.end);
	if (v.remind !== undefined) input.remindMinutes = v.remind === "" ? null : Number(v.remind);
	if (v.note !== undefined) input.note = v.note;
	if (v.status !== undefined) input.status = v.status;
	if (input.remindMinutes !== undefined && input.remindMinutes !== null && !Number.isFinite(input.remindMinutes)) fail("--remind 는 분 단위 숫자입니다.");
	return input;
}

const out = (value: unknown) => console.log(JSON.stringify(value, null, 2));

async function main(): Promise<void> {
	const { values, positionals } = parseArgs({
		args: Bun.argv.slice(2),
		allowPositionals: true,
		options: {
			title: { type: "string" },
			start: { type: "string" },
			end: { type: "string" },
			remind: { type: "string" },
			note: { type: "string" },
			status: { type: "string" },
			from: { type: "string" },
			days: { type: "string" },
		},
	});
	const [command, arg] = positionals;
	switch (command) {
		case "setup": {
			const parent = arg ? notionId(arg) : null;
			if (!parent) fail("노션 페이지 URL 또는 id 를 주세요.");
			if (existsSync(CONFIG_FILE)) fail(`이미 일정 DB가 있습니다: ${CONFIG_FILE}`);
			const created = await createScheduleDatabase(token(), parent);
			mkdirSync(dirname(CONFIG_FILE), { recursive: true });
			writeFileSync(CONFIG_FILE, `${JSON.stringify(created, null, 2)}\n`);
			out(created);
			return;
		}
		case "list": {
			const today = new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE }).format(new Date());
			const from = localDayStart(values.from ?? today);
			const days = Number(values.days ?? "7");
			out(await schedule().list(from, new Date(from.getTime() + days * 24 * 60 * 60 * 1000)));
			return;
		}
		case "add": {
			if (!values.title || !values.start) fail("add 에는 --title 과 --start 가 필요합니다.");
			const input = eventInput(values);
			out(await schedule().add({ ...input, title: values.title, start: input.start as string }));
			return;
		}
		case "update":
			if (!arg) fail("update <id>");
			out(await schedule().update(arg, eventInput(values)));
			return;
		case "done":
		case "cancel":
			if (!arg) fail(`${command} <id>`);
			out(await schedule().update(arg, { status: command === "done" ? STATUS.done : STATUS.cancelled }));
			return;
		case "delete":
			if (!arg) fail("delete <id>");
			await schedule().remove(arg);
			out({ deleted: arg });
			return;
		default:
			fail("사용법: setup | list | add | update | done | cancel | delete (파일 맨 위 설명 참고)");
	}
}

if (import.meta.main) await main();
