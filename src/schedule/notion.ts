/**
 * The schedule lives in one Notion database (API version 2025-09-03: pages belong to a data source).
 * Both the gateway (reminders) and the host CLI (the agent's hands) use this client.
 */

export const NOTION_VERSION = "2025-09-03";

export const PROP = {
	title: "이름",
	when: "일시",
	remind: "알림(분 전)",
	status: "상태",
	note: "메모",
} as const;

export const STATUS = { planned: "예정", done: "완료", cancelled: "취소" } as const;

export interface ScheduleEvent {
	id: string;
	title: string;
	/** ISO date-time with offset, or YYYY-MM-DD for an all-day event. */
	start: string;
	end: string | null;
	allDay: boolean;
	/** Minutes before start to remind; null means the default. */
	remindMinutes: number | null;
	status: string | null;
	note: string;
	url: string | null;
}

export interface EventInput {
	title?: string;
	start?: string;
	end?: string | null;
	remindMinutes?: number | null;
	status?: string;
	note?: string;
}

export class NotionError extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		message: string,
	) {
		super(`notion ${status} ${code}: ${message}`);
	}
}

type Json = Record<string, unknown>;

export class NotionSchedule {
	constructor(
		private readonly token: string,
		private readonly dataSourceId: string,
		private readonly baseUrl = "https://api.notion.com",
		private readonly fetchImpl: typeof fetch = fetch,
	) {}

	/** Events whose start falls in [from, to), ascending; cancelled ones are left out. */
	async list(from: Date, to: Date): Promise<ScheduleEvent[]> {
		const events: ScheduleEvent[] = [];
		let cursor: string | undefined;
		do {
			const body: Json = {
				filter: {
					and: [
						{ property: PROP.when, date: { on_or_after: from.toISOString() } },
						{ property: PROP.when, date: { before: to.toISOString() } },
					],
				},
				sorts: [{ property: PROP.when, direction: "ascending" }],
				page_size: 100,
				...(cursor ? { start_cursor: cursor } : {}),
			};
			const res = await notionRequest(this.fetchImpl, this.baseUrl, this.token, "POST", `/v1/data_sources/${this.dataSourceId}/query`, body);
			for (const page of (res.results as Json[] | undefined) ?? []) {
				const event = toEvent(page);
				if (event && event.status !== STATUS.cancelled) events.push(event);
			}
			cursor = res.has_more ? (res.next_cursor as string) : undefined;
		} while (cursor);
		return events;
	}

	async get(id: string): Promise<ScheduleEvent | null> {
		return toEvent(await notionRequest(this.fetchImpl, this.baseUrl, this.token, "GET", `/v1/pages/${id}`));
	}

	async add(input: EventInput & { title: string; start: string }): Promise<ScheduleEvent> {
		const page = await notionRequest(this.fetchImpl, this.baseUrl, this.token, "POST", "/v1/pages", {
			parent: { type: "data_source_id", data_source_id: this.dataSourceId },
			properties: toProperties({ status: STATUS.planned, ...input }),
		});
		return mustEvent(page);
	}

	async update(id: string, input: EventInput): Promise<ScheduleEvent> {
		let patch = input;
		// Notion replaces the whole date value; moving only the start keeps the event's length.
		if (input.start !== undefined && input.end === undefined) {
			const current = await this.get(id);
			patch = { ...input, end: shiftedEnd(current, input.start) };
		}
		const page = await notionRequest(this.fetchImpl, this.baseUrl, this.token, "PATCH", `/v1/pages/${id}`, { properties: toProperties(patch) });
		return mustEvent(page);
	}

	/** Moves the page to Notion's trash (recoverable there for 30 days). */
	async remove(id: string): Promise<void> {
		await notionRequest(this.fetchImpl, this.baseUrl, this.token, "PATCH", `/v1/pages/${id}`, { in_trash: true });
	}
}

/** Creates the schedule database under a page the integration can see; returns the ids to store. */
export async function createScheduleDatabase(
	token: string,
	parentPageId: string,
	baseUrl = "https://api.notion.com",
	fetchImpl: typeof fetch = fetch,
): Promise<{ databaseId: string; dataSourceId: string; url: string | null }> {
	const res = await notionRequest(fetchImpl, baseUrl, token, "POST", "/v1/databases", {
		parent: { type: "page_id", page_id: parentPageId },
		title: [{ type: "text", text: { content: "지그미니 일정" } }],
		initial_data_source: {
			properties: {
				[PROP.title]: { title: {} },
				[PROP.when]: { date: {} },
				[PROP.remind]: { number: { format: "number" } },
				[PROP.status]: {
					select: {
						options: [
							{ name: STATUS.planned, color: "blue" },
							{ name: STATUS.done, color: "green" },
							{ name: STATUS.cancelled, color: "gray" },
						],
					},
				},
				[PROP.note]: { rich_text: {} },
			},
		},
	});
	const sources = (res.data_sources as { id: string }[] | undefined) ?? [];
	const dataSourceId = sources[0]?.id;
	if (!dataSourceId) throw new NotionError(500, "no_data_source", "database created without a data source");
	return { databaseId: res.id as string, dataSourceId, url: (res.url as string | undefined) ?? null };
}

export const ROUTINE_PROP = { title: "이름", time: "시각", days: "요일", note: "메모", active: "사용" } as const;
/** Weekday option names in Notion, index = JS getUTCDay() (0 = Sunday). */
export const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

export interface RoutineRecord {
	id: string;
	title: string;
	time: string;
	days?: number[];
	note?: string;
	active: boolean;
	url?: string | null;
}

export interface RoutineInput {
	title?: string;
	time?: string;
	days?: number[] | null;
	note?: string;
	active?: boolean;
}

/** Repeating reminders ("매일 21시 …") kept in their own Notion database so the user can see and edit them. */
export class NotionRoutines {
	constructor(
		private readonly token: string,
		private readonly dataSourceId: string,
		private readonly baseUrl = "https://api.notion.com",
		private readonly fetchImpl: typeof fetch = fetch,
	) {}

	async list(includeInactive = false): Promise<RoutineRecord[]> {
		const out: RoutineRecord[] = [];
		let cursor: string | undefined;
		do {
			const res = await notionRequest(this.fetchImpl, this.baseUrl, this.token, "POST", `/v1/data_sources/${this.dataSourceId}/query`, {
				page_size: 100,
				...(cursor ? { start_cursor: cursor } : {}),
			});
			for (const page of (res.results as Json[] | undefined) ?? []) {
				const r = toRoutine(page);
				if (r && (includeInactive || r.active)) out.push(r);
			}
			cursor = res.has_more ? (res.next_cursor as string) : undefined;
		} while (cursor);
		return out;
	}

	async add(input: RoutineInput & { title: string; time: string }): Promise<RoutineRecord> {
		const page = await notionRequest(this.fetchImpl, this.baseUrl, this.token, "POST", "/v1/pages", {
			parent: { type: "data_source_id", data_source_id: this.dataSourceId },
			properties: toRoutineProperties({ active: true, ...input }),
		});
		return mustRoutine(page);
	}

	async update(id: string, input: RoutineInput): Promise<RoutineRecord> {
		return mustRoutine(await notionRequest(this.fetchImpl, this.baseUrl, this.token, "PATCH", `/v1/pages/${id}`, { properties: toRoutineProperties(input) }));
	}

	async remove(id: string): Promise<void> {
		await notionRequest(this.fetchImpl, this.baseUrl, this.token, "PATCH", `/v1/pages/${id}`, { in_trash: true });
	}
}

export async function createRoutinesDatabase(
	token: string,
	parentPageId: string,
	baseUrl = "https://api.notion.com",
	fetchImpl: typeof fetch = fetch,
): Promise<{ databaseId: string; dataSourceId: string; url: string | null }> {
	const res = await notionRequest(fetchImpl, baseUrl, token, "POST", "/v1/databases", {
		parent: { type: "page_id", page_id: parentPageId },
		title: [{ type: "text", text: { content: "지그미니 반복 알림" } }],
		initial_data_source: {
			properties: {
				[ROUTINE_PROP.title]: { title: {} },
				[ROUTINE_PROP.time]: { rich_text: {} },
				[ROUTINE_PROP.days]: { multi_select: { options: WEEKDAYS.map((name) => ({ name })) } },
				[ROUTINE_PROP.note]: { rich_text: {} },
				[ROUTINE_PROP.active]: { checkbox: {} },
			},
		},
	});
	const dataSourceId = ((res.data_sources as { id: string }[] | undefined) ?? [])[0]?.id;
	if (!dataSourceId) throw new NotionError(500, "no_data_source", "database created without a data source");
	return { databaseId: res.id as string, dataSourceId, url: (res.url as string | undefined) ?? null };
}

/** The page a database lives under (to put a sibling database next to it). */
export async function databaseParentPage(token: string, databaseId: string, baseUrl = "https://api.notion.com", fetchImpl: typeof fetch = fetch): Promise<string | null> {
	const res = await notionRequest(fetchImpl, baseUrl, token, "GET", `/v1/databases/${databaseId}`);
	const parent = res.parent as { type?: string; page_id?: string } | undefined;
	return parent?.type === "page_id" ? (parent.page_id ?? null) : null;
}

function toRoutineProperties(input: RoutineInput): Json {
	const props: Json = {};
	const text = (s: string) => (s ? [{ type: "text", text: { content: s } }] : []);
	if (input.title !== undefined) props[ROUTINE_PROP.title] = { title: text(input.title) };
	if (input.time !== undefined) props[ROUTINE_PROP.time] = { rich_text: text(input.time) };
	if (input.days !== undefined) props[ROUTINE_PROP.days] = { multi_select: (input.days ?? []).map((d) => ({ name: WEEKDAYS[d] })) };
	if (input.note !== undefined) props[ROUTINE_PROP.note] = { rich_text: text(input.note) };
	if (input.active !== undefined) props[ROUTINE_PROP.active] = { checkbox: input.active };
	return props;
}

function mustRoutine(page: Json): RoutineRecord {
	const r = toRoutine(page);
	if (!r) throw new NotionError(500, "bad_page", "Notion returned a routine page without a time");
	return r;
}

function toRoutine(page: Json): RoutineRecord | null {
	if (page.in_trash || page.archived) return null;
	const props = (page.properties as Record<string, Json> | undefined) ?? {};
	const time = plain(props[ROUTINE_PROP.time]?.rich_text).trim();
	if (!time) return null;
	const names = ((props[ROUTINE_PROP.days]?.multi_select as { name?: string }[] | undefined) ?? []).map((o) => o.name);
	const days = names.map((n) => WEEKDAYS.indexOf(n as (typeof WEEKDAYS)[number])).filter((d) => d >= 0);
	const note = plain(props[ROUTINE_PROP.note]?.rich_text);
	return {
		id: page.id as string,
		title: plain(props[ROUTINE_PROP.title]?.title) || "(제목 없음)",
		time,
		...(days.length ? { days } : {}),
		...(note ? { note } : {}),
		active: props[ROUTINE_PROP.active]?.checkbox === true,
		url: (page.url as string | undefined) ?? null,
	};
}

/** Accepts a bare id, a dashed id, or a Notion page URL, and returns the 32-hex id. */
export function notionId(input: string): string | null {
	const hex = input.replace(/-/g, "").match(/[0-9a-f]{32}(?![0-9a-f])/i);
	return hex ? hex[0].toLowerCase() : null;
}

async function notionRequest(fetchImpl: typeof fetch, baseUrl: string, token: string, method: string, path: string, body?: unknown): Promise<Json> {
	for (let attempt = 0; ; attempt++) {
		const res = await fetchImpl(`${baseUrl}${path}`, {
			method,
			headers: {
				authorization: `Bearer ${token}`,
				"notion-version": NOTION_VERSION,
				...(body === undefined ? {} : { "content-type": "application/json" }),
			},
			body: body === undefined ? undefined : JSON.stringify(body),
		});
		const json = (await res.json().catch(() => ({}))) as Json;
		if (res.ok) return json;
		if ((res.status === 429 || res.status >= 500) && attempt < 2) {
			const wait = Number(res.headers.get("retry-after")) || attempt + 1;
			await Bun.sleep(Math.min(wait, 10) * 1000);
			continue;
		}
		throw new NotionError(res.status, String(json.code ?? "http_error"), String(json.message ?? res.statusText));
	}
}

function toProperties(input: EventInput): Json {
	const props: Json = {};
	if (input.title !== undefined) props[PROP.title] = { title: [{ type: "text", text: { content: input.title } }] };
	if (input.start !== undefined) props[PROP.when] = { date: { start: input.start, end: input.end ?? null } };
	if (input.remindMinutes !== undefined) props[PROP.remind] = { number: input.remindMinutes };
	if (input.status !== undefined) props[PROP.status] = { select: { name: input.status } };
	if (input.note !== undefined) props[PROP.note] = { rich_text: input.note ? [{ type: "text", text: { content: input.note } }] : [] };
	return props;
}

function shiftedEnd(current: ScheduleEvent | null, newStart: string): string | null {
	if (!current?.end || current.allDay || !newStart.includes("T")) return null;
	const length = Date.parse(current.end) - Date.parse(current.start);
	const start = Date.parse(newStart);
	if (!Number.isFinite(length) || !Number.isFinite(start)) return null;
	return withOffsetOf(newStart, start + length);
}

/** Formats `ms` in the same UTC offset as `like` (e.g. +09:00), so Notion shows the local time. */
function withOffsetOf(like: string, ms: number): string {
	const m = /([+-])(\d{2}):(\d{2})$/.exec(like);
	if (!m) return new Date(ms).toISOString();
	const offsetMin = (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
	return `${new Date(ms + offsetMin * 60_000).toISOString().slice(0, 19)}${m[0]}`;
}

function mustEvent(page: Json): ScheduleEvent {
	const event = toEvent(page);
	if (!event) throw new NotionError(500, "bad_page", "Notion returned a page without a date");
	return event;
}

function plain(rich: unknown): string {
	return Array.isArray(rich) ? rich.map((r) => (r as { plain_text?: string }).plain_text ?? "").join("") : "";
}

function toEvent(page: Json): ScheduleEvent | null {
	if (page.in_trash || page.archived) return null;
	const props = (page.properties as Record<string, Json> | undefined) ?? {};
	const date = (props[PROP.when]?.date as { start?: string; end?: string | null } | null | undefined) ?? null;
	if (!date?.start) return null;
	const remind = props[PROP.remind]?.number;
	return {
		id: page.id as string,
		title: plain(props[PROP.title]?.title) || "(제목 없음)",
		start: date.start,
		end: date.end ?? null,
		allDay: !date.start.includes("T"),
		remindMinutes: typeof remind === "number" ? remind : null,
		status: ((props[PROP.status]?.select as { name?: string } | null | undefined)?.name ?? null) as string | null,
		note: plain(props[PROP.note]?.rich_text),
		url: (page.url as string | undefined) ?? null,
	};
}
