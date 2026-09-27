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
 * 매일(또는 특정 요일) 같은 시각 반복 알림. 노션의 "지그미니 반복 알림" DB에 있고, 게이트웨이가 1분마다 읽습니다:
 *   bun host/schedule/cli.ts routine-setup                  일정 DB 옆(같은 부모 페이지)에 반복 알림 DB를 만듦
 *   bun host/schedule/cli.ts routine-list [--all]           --all 이면 꺼 둔 것도
 *   bun host/schedule/cli.ts routine-add --time 21:00 --title "외국어 공부할 시간" [--note "..."] [--days 1,3,5]   (0=일 … 6=토, 비우면 매일)
 *   bun host/schedule/cli.ts routine-update <id> [--time ..] [--title ..] [--note ..] [--days ..]
 *   bun host/schedule/cli.ts routine-on <id> | routine-off <id> | routine-remove <id>
 *   bun host/schedule/cli.ts routine-test <id>              지금 바로 한 번 폰으로 보내 보기
 *
 * 시각은 "YYYY-MM-DD HH:MM"(ZGW_TIMEZONE, 기본 Asia/Seoul 기준) 또는 오프셋이 붙은 ISO, 날짜만 쓰면 종일 일정입니다.
 * --remind 는 시작 몇 분 전에 폰으로 알릴지(비우면 게이트웨이 기본값 10분, 음수면 알림 없음). 결과는 JSON 으로 출력합니다.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import {
	createRoutinesDatabase,
	createScheduleDatabase,
	databaseParentPage,
	type EventInput,
	NotionRoutines,
	NotionSchedule,
	notionId,
	type RoutineInput,
	STATUS,
} from "../../src/schedule/notion.ts";
import type { ScheduleConfig } from "../../src/schedule/reminders.ts";
import { utcOffset } from "../../src/schedule/reminders.ts";

const HOME = process.env.HOME ?? "";
const TOKEN_FILE = process.env.ZGW_NOTION_TOKEN_FILE ?? join(HOME, ".zigmini-gateway/secrets/notion-token");
const CONFIG_FILE = process.env.ZGW_SCHEDULE_FILE ?? join(HOME, ".zigmini-gateway/gateway-data/schedule.json");
const TIME_ZONE = process.env.ZGW_TIMEZONE ?? "Asia/Seoul";
const GATEWAY = process.env.ZGW_TRUSTED_URL ?? "http://127.0.0.1:8700";

function readConfig(): ScheduleConfig {
	if (!existsSync(CONFIG_FILE)) fail(`일정 DB가 아직 없습니다. 먼저 setup 을 실행하세요 (${CONFIG_FILE})`);
	return JSON.parse(readFileSync(CONFIG_FILE, "utf8")) as ScheduleConfig;
}

function routines(): NotionRoutines {
	const ds = readConfig().routines?.dataSourceId;
	if (!ds) fail("반복 알림 DB가 아직 없습니다. 먼저 routine-setup 을 실행하세요.");
	return new NotionRoutines(token(), ds);
}

function routineInput(v: Record<string, string | boolean | undefined>): RoutineInput {
	const input: RoutineInput = {};
	if (typeof v.time === "string") {
		if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(v.time)) fail("--time 은 24시간 HH:MM 입니다 (예: 21:00).");
		input.time = v.time;
	}
	if (typeof v.title === "string") input.title = v.title;
	if (typeof v.note === "string") input.note = v.note;
	if (typeof v.days === "string") {
		const days = v.days === "" ? [] : v.days.split(",").map(Number);
		if (days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) fail("--days 는 0(일)~6(토) 숫자를 쉼표로 이은 것입니다. 비우면 매일.");
		input.days = days;
	}
	return input;
}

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
	return new NotionSchedule(token(), readConfig().dataSourceId);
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

function eventInput(v: Record<string, string | boolean | undefined>): EventInput {
	const input: EventInput = {};
	if (typeof v.title === "string") input.title = v.title;
	if (typeof v.start === "string") input.start = toNotionTime(v.start);
	if (typeof v.end === "string") input.end = v.end === "" ? null : toNotionTime(v.end);
	if (typeof v.remind === "string") input.remindMinutes = v.remind === "" ? null : Number(v.remind);
	if (typeof v.note === "string") input.note = v.note;
	if (typeof v.status === "string") input.status = v.status;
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
			time: { type: "string" },
			all: { type: "boolean" },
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
		case "routine-setup": {
			const cfg = readConfig();
			if (cfg.routines) fail("이미 반복 알림 DB가 있습니다.");
			const parent = await databaseParentPage(token(), cfg.databaseId);
			if (!parent) fail("일정 DB의 부모 페이지를 찾지 못했습니다.");
			const created = await createRoutinesDatabase(token(), parent);
			writeFileSync(CONFIG_FILE, `${JSON.stringify({ ...cfg, routines: created }, null, 2)}\n`);
			out(created);
			return;
		}
		case "routine-list":
			out(await routines().list(values.all === true));
			return;
		case "routine-add": {
			if (!values.time || !values.title) fail("routine-add 에는 --time HH:MM 과 --title 이 필요합니다.");
			const input = routineInput(values);
			out(await routines().add({ ...input, title: values.title, time: input.time as string }));
			return;
		}
		case "routine-update":
			if (!arg) fail("routine-update <id>");
			out(await routines().update(arg, routineInput(values)));
			return;
		case "routine-on":
		case "routine-off":
			if (!arg) fail(`${command} <id>`);
			out(await routines().update(arg, { active: command === "routine-on" }));
			return;
		case "routine-remove":
			if (!arg) fail("routine-remove <id>");
			await routines().remove(arg);
			out({ removed: arg });
			return;
		case "routine-test": {
			if (!arg) fail("routine-test <id>");
			const res = await fetch(`${GATEWAY}/api/routines/${encodeURIComponent(arg)}/test`, { method: "POST" });
			const body = await res.json().catch(() => ({}));
			if (!res.ok) fail(`테스트 알림 실패 (${res.status}): ${JSON.stringify(body)}`);
			out(body);
			return;
		}
		default:
			fail("사용법: setup | list | add | update | done | cancel | delete | routine-setup | routine-list | routine-add | routine-update | routine-on | routine-off | routine-remove | routine-test (파일 맨 위 설명 참고)");
	}
}

if (import.meta.main) await main();
