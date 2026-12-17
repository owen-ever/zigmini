import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_TOOL_CLIENT_HEADER, AGENT_TOOL_NONCE_HEADER } from "../../src/agent/tool-permissions.ts";
import { SCHEDULE_INPUT_LIMITS, SCHEDULED_RUNS_PATH, validateScheduleInput } from "../../src/schedule/api.ts";
import { SCHEDULE_LIMIT } from "../../src/schedule/run-types.ts";
import { MAX_RUNNING_SCRIPTS } from "../../src/schedule/runs.ts";
import * as i18n from "../../web/i18n.js";
import strings from "../../web/i18n/schedules.js";
import * as web from "../../web/schedules.js";
import { copyNotice } from "../../web/workid.js";
import { FakeDocument, type FakeEvent, FakeNode, type ToolGrantModule } from "./agent-tool-web.guards.ts";
import { dictionaryProblems } from "./i18n-dictionaries.ts";
import { appFunction, appFunctions } from "./settings-i18n-web.guards.ts";

// Improvement 477 todo 9: the "Scheduled runs" settings section (web/schedules.js). The rules are pure functions; the
// section is drawn into a fake document and talks to a scripted gateway: each `METHOD path` has a queue of answers, the
// last one repeats, and a path without a queue fails like a lost connection. Expected texts are read from the
// dictionary, never written out here.

const ROOT = join(import.meta.dir, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const { t } = i18n;
const TZ = "Asia/Seoul";
const LIMITS: web.Limits = { ...SCHEDULE_INPUT_LIMITS, maxSchedules: SCHEDULE_LIMIT, maxRunningScripts: MAX_RUNNING_SCRIPTS };
const VALID: web.FormValues = {
	name: "Mail check", contentKind: "script", content: "printf 'check the inbox\\n'", cadence: "daily", date: "", days: [], time: "09:00", cwd: "",
	scriptTimeoutS: "60", workLimitMin: "120",
};
const LIST = `GET ${SCHEDULED_RUNS_PATH}`;
const LANGS = ["en", "ko"] as const;

afterEach(() => i18n.setLanguage("en", null));

function schedule(patch: Partial<web.Schedule> = {}): web.Schedule {
	return {
		id: "s1", name: "Mail check", rule: { kind: "daily", time: "09:00" }, contentKind: "script", content: VALID.content, cwd: "/srv/work", scriptTimeoutS: 60,
		workLimitMin: 120, enabled: true, revision: 3, nextAt: "2026-12-18T00:00:00.000Z", recent: [], ...patch,
	};
}

function listing(schedules: readonly web.Schedule[] = [], patch: Partial<web.Listing> = {}): web.Listing {
	return { timeZone: TZ, limits: LIMITS, runningScripts: 0, defaultCwd: "/srv/default", schedules, ...patch };
}

const record = (state: string, patch: Partial<web.Occurrence> = {}): web.Occurrence => ({ dueAt: "2026-12-17T05:03:00.000Z", state, reason: null, workId: null, ...patch });

/** True when `text` is `template` with every {placeholder} filled. */
function filled(text: string, template: string): boolean {
	const pattern = template.split(/\{\w+\}/).map((piece) => piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".+");
	return new RegExp(`^${pattern}$`, "s").test(text) && !/\{\w+\}/.test(text);
}

interface Answer { readonly status: number; readonly body: unknown }
interface Call {
	readonly via: "owner" | "plain";
	readonly method: string;
	readonly path: string;
	readonly headers: Readonly<Record<string, string>>;
	readonly body: unknown;
	readonly disabledDuring: readonly string[];
}

const answer = (body: unknown, status = 200): Answer => ({ status, body });
const event = (target: FakeNode, type = "click"): FakeEvent => ({ type, target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } });

/**
 * A document whose focus moves as in a browser: focus() takes it unless the control is switched off or out of the page, and
 * a control that is taken out of the page loses it to the body.
 */
class FocusDocument {
	readonly body = new FakeNode("body");
	#focused: FakeNode | null = null;
	get activeElement(): FakeNode {
		return this.#focused?.isConnected ? this.#focused : this.body;
	}
	createElement(tagName: string): FakeNode {
		const node = new FakeNode(tagName);
		const mark = node.focus.bind(node);
		node.focus = () => {
			if (node.disabled || !node.isConnected) return;
			mark();
			this.#focused = node;
		};
		return node;
	}
}

function rig(script: Record<string, Answer[]>, titles: Readonly<Record<string, string>> = {}) {
	const document = new FocusDocument();
	const body = document.createElement("div");
	document.body.append(body);
	const calls: Call[] = [];
	const copied: string[] = [];
	const gates = new Map<string, Promise<void>>();
	const via = (kind: Call["via"]) => async (path: string, init: web.RequestInitLike = {}) => {
		const method = init.method ?? "GET";
		const key = `${method} ${path}`;
		calls.push({
			via: kind, method, path, headers: init.headers ?? {}, body: init.body === undefined ? null : JSON.parse(init.body) as unknown,
			disabledDuring: body.querySelectorAll("[data-action]").filter((node) => node.disabled).map((node) => node.getAttribute("data-action") ?? ""),
		});
		// No test sends this many requests: a page that reads in a loop fails here at once.
		if (calls.length > 100) throw new Error("request loop");
		const queue = script[key];
		if (queue === undefined) throw new TypeError(`connection lost: ${key}`);
		const next = queue.length > 1 ? queue.shift()! : queue[0]!;
		const gate = gates.get(key);
		gates.delete(key);
		await gate;
		return Response.json(next.body, { status: next.status });
	};
	/** Keeps the answer of the next `METHOD path` request back until the returned function is called. */
	const hold = (key: string): (() => void) => {
		const gate = Promise.withResolvers<void>();
		gates.set(key, gate.promise);
		return gate.resolve;
	};
	const panel = web.mountScheduledRuns({
		document, body, request: via("owner"), fetch: via("plain"), locale: () => "en-US", workTitle: (id) => titles[id] ?? null,
		copyWorkId: async (id) => { copied.push(id); return id !== "w-refused"; },
	});
	const sent = () => calls.filter((call) => call.method !== "GET").map((call) => [call.via, call.method, call.path, call.body]);
	return { document, body, calls, copied, panel, script, sent, hold };
}

function one(root: FakeNode, selector: string): FakeNode {
	const node = root.querySelector(selector);
	if (node === null) throw new Error(`missing ${selector}`);
	return node;
}

const row = (root: FakeNode, id: string) => one(root, `[data-schedule="${id}"]`);
const field = (form: FakeNode, name: string) => one(form, `[data-field="${name}"]`);
const actions = (root: FakeNode) => root.querySelectorAll("[data-action]").map((node) => node.getAttribute("data-action"));

/** A user's click: the control takes the focus, then its handler runs. */
async function press(node: FakeNode): Promise<void> {
	if (node.disabled) return;
	node.focus();
	await node.onclick?.call(node, event(node));
}

function choose(node: FakeNode, value: string): void {
	node.value = value;
	node.onchange?.call(node, event(node, "change"));
}

async function submit(form: FakeNode): Promise<FakeEvent> {
	const sent = event(form, "submit");
	const handler = (form as unknown as { onsubmit?: (ev: FakeEvent) => unknown }).onsubmit;
	if (typeof handler !== "function") throw new Error("form has no submit handler");
	await handler.call(form, sent);
	return sent;
}

async function filledAddForm(r: ReturnType<typeof rig>): Promise<FakeNode> {
	await press(one(r.body, '[data-action="add"]'));
	const form = one(r.body, '[data-part="form"]');
	field(form, "name").value = "Mail check";
	choose(field(form, "contentKind"), "script");
	field(form, "content").value = VALID.content;
	field(form, "time").value = "09:00";
	return form;
}

test("the page uses the gateway's path, and a new form starts as fixed text, every day, with the gateway's default limits", () => {
	expect(web.SCHEDULED_RUNS_PATH).toBe(SCHEDULED_RUNS_PATH);
	expect(web.emptyForm(LIMITS)).toEqual({
		name: "", contentKind: "text", content: "", cadence: "daily", date: "", days: [], time: "", cwd: "",
		scriptTimeoutS: String(SCHEDULE_INPUT_LIMITS.scriptTimeoutS.default), workLimitMin: String(SCHEDULE_INPUT_LIMITS.workLimitMin.default),
	});
});

test("form validation names the first field that is wrong and builds no body", () => {
	const cases: readonly (readonly [Partial<web.FormValues>, web.FormField, web.FormErrorCode])[] = [
		[{ name: "" }, "name", "name_required"], [{ name: "   " }, "name", "name_required"], [{ name: "n".repeat(LIMITS.nameChars + 1) }, "name", "name_too_long"],
		[{ content: "" }, "content", "content_required"], [{ content: " \n\t" }, "content", "content_required"],
		[{ contentKind: "text", content: "x".repeat(LIMITS.textChars + 1) }, "content", "content_too_long"],
		[{ content: "x".repeat(LIMITS.scriptBytes + 1) }, "content", "content_too_long"],
		// A script is measured in UTF-8 bytes: these Hangul syllables are three bytes each and pass the limit by two bytes.
		[{ content: "가".repeat(Math.floor(LIMITS.scriptBytes / 3) + 1) }, "content", "content_too_long"],
		[{ cadence: "once", date: "" }, "date", "date_required"], [{ cadence: "once", date: "2026-2-3" }, "date", "date_required"],
		[{ cadence: "weekly", days: [] }, "days", "days_required"],
		[{ time: "" }, "time", "time_required"], [{ time: "9:00" }, "time", "time_required"], [{ time: "24:00" }, "time", "time_required"],
		...["4", "601", "60.5", "", "abc"].map((value) => [{ scriptTimeoutS: value }, "scriptTimeoutS", "script_timeout_range"] as const),
		...["9", "1441", "12.5", "", "ten"].map((value) => [{ workLimitMin: value }, "workLimitMin", "work_limit_range"] as const),
	];
	for (const [patch, name, code] of cases) expect(web.validateForm({ ...VALID, ...patch }, LIMITS), JSON.stringify(patch).slice(0, 60)).toEqual({ ok: false, field: name, code });
	// The fields are checked in the order of the form, so the focus goes to the first problem.
	expect(web.validateForm({ ...VALID, name: "", content: "", time: "", workLimitMin: "" }, LIMITS)).toEqual({ ok: false, field: "name", code: "name_required" });
	expect(web.validateForm({ ...VALID, content: "", time: "", workLimitMin: "" }, LIMITS)).toEqual({ ok: false, field: "content", code: "content_required" });
	expect(web.validateForm({ ...VALID, cadence: "once", date: "", time: "" }, LIMITS)).toEqual({ ok: false, field: "date", code: "date_required" });
	expect(web.validateForm({ ...VALID, time: "", scriptTimeoutS: "", workLimitMin: "" }, LIMITS)).toEqual({ ok: false, field: "time", code: "time_required" });
	expect(web.validateForm({ ...VALID, scriptTimeoutS: "", workLimitMin: "" }, LIMITS)).toEqual({ ok: false, field: "scriptTimeoutS", code: "script_timeout_range" });
	// A field the form does not show is not checked: the script limit of a fixed text, the date and weekdays of another cadence.
	expect(web.validateForm({ ...VALID, contentKind: "text", scriptTimeoutS: "abc" }, LIMITS).ok).toBe(true);
	expect(web.validateForm({ ...VALID, cadence: "daily", date: "not a date", days: [] }, LIMITS).ok).toBe(true);
	const atTheLimit: readonly Partial<web.FormValues>[] = [
		{ name: "n".repeat(LIMITS.nameChars) }, { contentKind: "text", content: "x".repeat(LIMITS.textChars) }, { content: "x".repeat(LIMITS.scriptBytes) },
		{ scriptTimeoutS: String(LIMITS.scriptTimeoutS.min) }, { scriptTimeoutS: String(LIMITS.scriptTimeoutS.max) },
		{ workLimitMin: String(LIMITS.workLimitMin.min) }, { workLimitMin: String(LIMITS.workLimitMin.max) }, { time: "00:00" }, { time: "23:59" },
		// The same Hangul text is short enough as a fixed text, which is measured in characters.
		{ contentKind: "text", content: "가".repeat(Math.floor(LIMITS.scriptBytes / 3) + 1) },
	];
	for (const patch of atTheLimit) expect(web.validateForm({ ...VALID, ...patch }, LIMITS).ok, JSON.stringify(patch).slice(0, 60)).toBe(true);
});

test("a valid form becomes the body the gateway's own check accepts", () => {
	const now = Date.parse("2026-12-17T08:00:00+09:00");
	const check = (form: web.FormValues) => {
		const built = web.validateForm(form, LIMITS);
		if (!built.ok) throw new Error(`form refused: ${built.code}`);
		const read = validateScheduleInput(built.body, now, TZ, { omoCwd: tmpdir() });
		return { body: built.body, server: read.ok ? read.value : read.code };
	};
	const text = check({ ...VALID, name: "  Morning brief  ", contentKind: "text", content: "Summarize the open works.", scriptTimeoutS: "not shown" });
	// A fixed text sends no script limit (the gateway keeps its default), and an empty folder means the gateway's default folder.
	expect(text.body).toEqual({ name: "Morning brief", rule: { kind: "daily", time: "09:00" }, contentKind: "text", content: "Summarize the open works.", cwd: "", workLimitMin: 120 });
	expect(text.server).toMatchObject({ name: "Morning brief", contentKind: "text", scriptTimeoutS: LIMITS.scriptTimeoutS.default, workLimitMin: 120, cwd: tmpdir(), enabled: true });
	const weekly = check({ ...VALID, cadence: "weekly", days: [5, 1, 0], time: "18:30", cwd: `  ${tmpdir()}  `, scriptTimeoutS: "5", workLimitMin: "1440" });
	expect(weekly.body).toEqual({
		name: "Mail check", rule: { kind: "weekly", days: [0, 1, 5], time: "18:30" }, contentKind: "script", content: VALID.content, cwd: tmpdir(), scriptTimeoutS: 5, workLimitMin: 1440,
	});
	expect(weekly.server).toMatchObject({ rule: { kind: "weekly", days: [0, 1, 5], time: "18:30" }, scriptTimeoutS: 5, workLimitMin: 1440 });
	// The date and weekdays of a cadence that is not chosen stay out of the rule.
	const once = check({ ...VALID, cadence: "once", date: "2026-12-24", days: [2] });
	expect(once.body.rule).toEqual({ kind: "once", date: "2026-12-24", time: "09:00" });
	expect(once.server).toMatchObject({ rule: { kind: "once", date: "2026-12-24", time: "09:00" } });
});

test("a saved schedule fills the form again, with the default folder shown as empty", () => {
	expect(web.formOf(schedule({ rule: { kind: "weekly", days: [1, 3], time: "18:30" }, cwd: "/srv/work", scriptTimeoutS: 30, workLimitMin: 45 }), "/srv/default")).toEqual({
		name: "Mail check", contentKind: "script", content: VALID.content, cadence: "weekly", date: "", days: [1, 3], time: "18:30", cwd: "/srv/work", scriptTimeoutS: "30", workLimitMin: "45",
	});
	expect(web.formOf(schedule({ rule: { kind: "once", date: "2026-12-24", time: "07:05" }, contentKind: "text", content: "Brief me.", cwd: "/srv/default" }), "/srv/default"))
		.toMatchObject({ contentKind: "text", content: "Brief me.", cadence: "once", date: "2026-12-24", days: [], time: "07:05", cwd: "" });
	const again = web.validateForm(web.formOf(schedule({ rule: { kind: "weekly", days: [1, 3], time: "18:30" } }), "/srv/default"), LIMITS);
	expect(again.ok && again.body.rule).toEqual({ kind: "weekly", days: [1, 3], time: "18:30" });
});

test("the cadence line names the rule in the UI language, weekdays in Monday-first order", () => {
	expect(web.WEEKDAYS).toEqual([1, 2, 3, 4, 5, 6, 0]);
	// A rule kind of a newer gateway shows as it is.
	expect(web.ruleSummary({ kind: "monthly", time: "09:00" } as unknown as web.ScheduleRule)).toBe("monthly");
	for (const lang of LANGS) {
		i18n.setLanguage(lang, null);
		expect(web.ruleSummary({ kind: "daily", time: "09:00" })).toBe(t("schedules.rule.daily", { time: "09:00" }));
		expect(web.ruleSummary({ kind: "once", date: "2026-12-24", time: "07:05" })).toBe(t("schedules.rule.once", { date: "2026-12-24", time: "07:05" }));
		const days = [1, 3, 0].map((day) => t(`schedules.day.${day}`)).join(", ");
		expect(web.ruleSummary({ kind: "weekly", days: [0, 3, 1], time: "18:30" })).toBe(t("schedules.rule.weekly", { days, time: "18:30" }));
		expect(new Set(web.WEEKDAYS.map((day) => t(`schedules.day.${day}`))).size).toBe(7);
	}
});

test("the next run is shown in the gateway's time zone, and a schedule that is off or has no next time says so", () => {
	const next = "2026-12-18T00:00:00.000Z";
	const seoul = web.nextRunText(schedule({ nextAt: next }), "en-US", "Asia/Seoul");
	const newYork = web.nextRunText(schedule({ nextAt: next }), "en-US", "America/New_York");
	// 00:00 UTC on the 18th is 09:00 on the 18th in Seoul and 19:00 on the 17th in New York.
	expect([seoul.includes("09:00"), seoul.includes("12/18"), newYork.includes("19:00"), newYork.includes("12/17")]).toEqual([true, true, true, true]);
	expect(filled(seoul, strings.en["schedules.next.at"]!)).toBe(true);
	expect(web.nextRunText(schedule({ nextAt: null }), "en-US", TZ)).toBe(t("schedules.next.none"));
	// Off wins: the gateway sends no next time for a schedule that is off.
	expect(web.nextRunText(schedule({ enabled: false, nextAt: null }), "en-US", TZ)).toBe(t("schedules.next.off"));
	expect(web.nextRunText(schedule({ enabled: false, nextAt: next }), "en-US", TZ)).toBe(t("schedules.next.off"));
	i18n.setLanguage("ko", null);
	expect(filled(web.nextRunText(schedule({ nextAt: next }), "ko-KR", "Asia/Seoul"), strings.ko["schedules.next.at"]!)).toBe(true);
});

test("each run state has its words, a failure names its reason, and an unknown state or reason shows as it is", () => {
	const reasons: readonly (readonly [string, string, string])[] = [
		["script_exit:3", "script_exit", "3"], ["script_timeout", "script_timeout", ""], ["output_too_large", "output_too_large", ""], ["secret_found", "secret_found", ""],
		["script_spawn:ENOENT", "script_spawn", "ENOENT"], ["script_stopped", "script_stopped", ""], ["interrupted", "interrupted", ""], ["cwd_missing", "cwd_missing", ""],
		["admission_timeout", "admission_timeout", ""], ["request_key_conflict", "request_key_conflict", ""],
	];
	for (const lang of LANGS) {
		i18n.setLanguage(lang, null);
		for (const state of ["started", "missed", "skipped_overlap", "skipped_empty", "running"]) expect(web.stateText(record(state)), `${lang}:${state}`).toBe(strings[lang][`schedules.state.${state}`]!);
		for (const [reason, key, detail] of reasons) {
			expect(web.stateText(record("failed", { reason })), `${lang}:${reason}`).toBe(t("schedules.state.failed", { reason: t(`schedules.reason.${key}`, { detail }) }));
			expect(strings[lang][`schedules.reason.${key}`], `${lang}:${key}`).toBeTruthy();
		}
		expect(web.stateText(record("failed", { reason: "weird_new:7" }))).toBe(t("schedules.state.failed", { reason: "weird_new:7" }));
		expect(web.stateText(record("failed"))).toBe(t("schedules.state.failed", { reason: t("schedules.reason.none") }));
		expect(web.stateText(record("paused"))).toBe("paused");
		// A skip keeps its own words whatever blocked it.
		expect(web.stateText(record("skipped_overlap", { reason: "blocked_by:w1" }))).toBe(strings[lang]["schedules.state.skipped_overlap"]!);
	}
	const words = ["started", "missed", "skipped_overlap", "skipped_empty", "running", "failed"].map((state) => web.stateText(record(state, { reason: "script_timeout" })));
	expect(new Set(words).size).toBe(6);
});

test("every refusal of the gateway has its own sentence with the limits filled in, and an unknown one shows its code", () => {
	const own = ["name_required", "name_too_long", "content_required", "content_too_long", "invalid_rule", "once_in_past", "cwd_not_directory", "invalid_limit", "schedule_limit",
		"not_found", "revision_conflict", "test_running", "scripts_busy", "maintenance_held", "session_rotating"];
	const invalid = ["invalid_body", "invalid_content_kind", "revision_required"];
	for (const lang of LANGS) {
		i18n.setLanguage(lang, null);
		const seen = new Set<string>();
		for (const code of own) {
			const text = web.errorText(400, { error: code }, LIMITS);
			expect(filled(text, strings[lang][`schedules.error.${code}`]!), `${lang}:${code}`).toBe(true);
			seen.add(text);
		}
		for (const code of invalid) {
			const text = web.errorText(400, { error: code }, LIMITS);
			expect([filled(text, strings[lang]["schedules.error.invalid_request"]!), text.includes(code)], `${lang}:${code}`).toEqual([true, true]);
			seen.add(text);
		}
		expect(seen.size).toBe(own.length + invalid.length);
		// The numbers come from the gateway's limits, not from the dictionary.
		expect([web.errorText(400, { error: "name_too_long" }, LIMITS).includes(String(LIMITS.nameChars)), web.errorText(409, { error: "schedule_limit" }, LIMITS).includes(String(LIMITS.maxSchedules)),
			web.errorText(409, { error: "scripts_busy" }, LIMITS).includes(String(LIMITS.maxRunningScripts))]).toEqual([true, true, true]);
		expect(web.errorText(409, { error: "schedule_limit" }, { ...LIMITS, maxSchedules: 7 }).includes("7")).toBe(true);
		const secret = web.errorText(400, { error: "secret_in_script", findings: [{ kind: "token", count: 2 }, { kind: "private_key", count: 1 }] }, LIMITS);
		expect(secret.startsWith(t("schedules.error.secret_in_script"))).toBe(true);
		expect(secret.endsWith(t("schedules.error.findings", { found: [t("schedules.finding", { kind: "token", count: 2 }), t("schedules.finding", { kind: "private_key", count: 1 })].join(", ") }))).toBe(true);
		expect(web.errorText(400, { error: "secret_in_script" }, LIMITS)).toBe(t("schedules.error.secret_in_script"));
		expect(web.errorText(403, { error: "page_nonce_invalid" }, LIMITS)).toBe(t("schedules.error.forbidden", { code: "page_nonce_invalid" }));
		expect(web.errorText(403, null, LIMITS)).toBe(t("schedules.error.forbidden", { code: "403" }));
		expect(web.errorText(0, null, LIMITS)).toBe(t("schedules.error.offline"));
		expect(web.errorText(400, { error: "brand_new_code" }, LIMITS)).toBe(t("schedules.error.other", { code: "brand_new_code" }));
		expect(web.errorText(500, null, LIMITS)).toBe(t("schedules.error.other", { code: "500" }));
		expect(web.errorText(500, { error: 12 }, LIMITS)).toBe(t("schedules.error.other", { code: "500" }));
		// Before the first list was read there are no limits to fill in.
		expect(web.errorText(500, { error: "boom" }, null)).toBe(t("schedules.error.other", { code: "boom" }));
		expect(web.errorText(400, { error: "content_too_long" }, LIMITS)).toBe(t("schedules.error.content_too_long", { textMax: LIMITS.textChars, scriptKib: LIMITS.scriptBytes / 1024 }));
	}
});

test("a test run reads as output, as no output, or as a failure with its reason and what the script wrote to stderr", () => {
	for (const lang of LANGS) {
		i18n.setLanguage(lang, null);
		const base = { reason: null, stderrHead: null, stderrFindings: [], findings: [], durationMs: 420 };
		expect(web.testView({ ...base, kind: "output", text: "check the inbox" }))
			.toEqual({ headline: t("schedules.test.output"), error: false, text: "check the inbox", note: t("schedules.test.outputNote") });
		expect(web.testView({ ...base, kind: "empty", text: null })).toEqual({ headline: t("schedules.test.empty"), error: false, text: null, note: t("schedules.test.emptyNote") });
		expect(web.testView({ ...base, kind: "failed", text: null, reason: "script_exit:2", stderrHead: "no such file\n" }))
			.toEqual({ headline: t("schedules.state.failed", { reason: t("schedules.reason.script_exit", { detail: "2" }) }), error: true, text: "no such file\n", note: null });
		expect(web.testView({ ...base, kind: "failed", text: null, reason: "script_timeout", stderrHead: "" }))
			.toEqual({ headline: t("schedules.state.failed", { reason: t("schedules.reason.script_timeout") }), error: true, text: null, note: null });
		// A secret is shown as kinds and counts only: found in the output, or in stderr, whose text the gateway then withholds.
		const found = t("schedules.finding", { kind: "token", count: 2 });
		expect(web.testView({ ...base, kind: "failed", text: null, reason: "secret_found", findings: [{ kind: "token", count: 2 }] }).note).toBe(t("schedules.test.findings", { found }));
		expect(web.testView({ ...base, kind: "failed", text: null, reason: "script_exit:1", stderrFindings: [{ kind: "token", count: 2 }] }))
			.toMatchObject({ error: true, text: null, note: t("schedules.test.stderrHidden", { found }) });
	}
});

test("the unfinished work that made the latest run skip is found from the newest record only", () => {
	const blocked = record("skipped_overlap", { reason: "blocked_by:w-9" });
	expect(web.blockingWork(schedule({ recent: [blocked, record("started", { workId: "w-9" })] }))).toBe("w-9");
	// A script of the earlier run that is still going is not a work.
	expect(web.blockingWork(schedule({ recent: [record("skipped_overlap", { reason: "blocked_by_script:2026-12-17T00:00:00.000Z" })] }))).toBeNull();
	expect(web.blockingWork(schedule({ recent: [record("skipped_overlap")] }))).toBeNull();
	// Once a later run was recorded, the earlier skip no longer counts.
	expect(web.blockingWork(schedule({ recent: [record("started", { workId: "w-10" }), blocked] }))).toBeNull();
	expect(web.blockingWork(schedule({ recent: [record("failed", { reason: "blocked_by:w-9" })] }))).toBeNull();
	expect(web.blockingWork(schedule())).toBeNull();
});

test("opening the settings reads the list with the plain fetch and shows the time zone note, the empty line and the add button", async () => {
	const r = rig({ [LIST]: [answer(listing())] });
	expect(r.body.children).toEqual([]);
	await r.panel.start();
	expect(r.calls.map((call) => [call.via, call.method, call.path])).toEqual([["plain", "GET", SCHEDULED_RUNS_PATH]]);
	expect(one(r.body, '[data-part="note"]').textContent).toBe(t("schedules.note", { tz: TZ }));
	expect(one(r.body, '[data-part="note"]').textContent.includes(TZ)).toBe(true);
	const empty = one(r.body, '[data-part="empty"]');
	expect([empty.tagName, empty.textContent, one(r.body, '[data-part="list"]').children.length]).toEqual(["li", t("schedules.empty"), 1]);
	const add = one(r.body, '[data-action="add"]');
	expect([add.tagName, add.type, add.disabled, add.textContent]).toEqual(["button", "button", false, t("schedules.add")]);
	expect(r.body.querySelectorAll('form, input, [data-part="confirm"], [data-part="result"], [data-part="limit"], [data-part="failure"]')).toEqual([]);
	expect(actions(r.body)).toEqual(["add"]);
});

test("a schedule row shows its name, cadence and next run, its switch and its actions; a skipped run names the work that is not finished", async () => {
	const page = listing([
		schedule({ recent: [record("skipped_overlap", { reason: "blocked_by:w-9" })] }),
		schedule({ id: "s2", name: "Year end note", rule: { kind: "once", date: "2026-12-31", time: "23:00" }, contentKind: "text", content: "Write the note.", enabled: false, nextAt: null,
			recent: [record("skipped_overlap", { reason: "blocked_by:w-gone" })] }),
		schedule({ id: "s3", name: "Quiet one", rule: { kind: "weekly", days: [1, 5], time: "07:30" } }),
	]);
	const r = rig({ [LIST]: [answer(page)] }, { "w-9": "Scheduled: Mail check" });
	await r.panel.start();
	const list = one(r.body, '[data-part="list"]');
	expect(list.children.map((item) => item.getAttribute("data-schedule"))).toEqual(["s1", "s2", "s3"]);
	expect(r.body.querySelectorAll('[data-part="empty"]')).toEqual([]);
	const first = row(r.body, "s1");
	expect([one(first, ".device-name").textContent, one(first, ".device-sub").textContent])
		.toEqual(["Mail check", `${web.ruleSummary(page.schedules[0]!.rule)} · ${web.nextRunText(page.schedules[0]!, "en-US", TZ)}`]);
	const sw = one(first, '[data-action="toggle"]');
	expect([sw.tagName, sw.type, sw.getAttribute("role"), sw.getAttribute("aria-checked"), sw.getAttribute("aria-label"), sw.classList.contains("switch")])
		.toEqual(["button", "button", "switch", "true", t("schedules.toggle", { name: "Mail check" }), true]);
	expect(actions(first)).toEqual(["toggle", "edit", "test", "run", "recent", "delete"]);
	expect(first.querySelectorAll(".text-btn").map((node) => node.textContent))
		.toEqual([t("schedules.action.edit"), t("schedules.action.test"), t("schedules.action.run"), t("schedules.action.recent"), t("schedules.action.delete")]);
	// The work's title when the page knows the work, its id otherwise.
	expect(one(first, '[data-part="blocked"]').textContent).toBe(t("schedules.blocked", { title: "Scheduled: Mail check" }));
	const second = row(r.body, "s2");
	expect(one(second, '[data-part="blocked"]').textContent).toBe(t("schedules.blocked", { title: "w-gone" }));
	expect([one(second, '[data-action="toggle"]').getAttribute("aria-checked"), one(second, ".device-sub").textContent])
		.toEqual(["false", `${t("schedules.rule.once", { date: "2026-12-31", time: "23:00" })} · ${t("schedules.next.off")}`]);
	expect(row(r.body, "s3").querySelectorAll('[data-part="blocked"], [data-part="recent"], [data-part="result"], [data-part="confirm"]')).toEqual([]);
});

test("adding a schedule sends the form through the owner request as JSON, then reads the list again and closes the form", async () => {
	const saved = schedule();
	const r = rig({ [LIST]: [answer(listing()), answer(listing([saved]))], [`POST ${SCHEDULED_RUNS_PATH}`]: [answer({ schedule: saved }, 201)] });
	await r.panel.start();
	await press(one(r.body, '[data-action="add"]'));
	const form = one(r.body, '[data-part="form"]');
	expect([field(form, "contentKind").value, field(form, "cadence").value, field(form, "time").type, field(form, "date").type, field(form, "name").focused])
		.toEqual(["text", "daily", "time", "date", true]);
	expect(["date", "days", "scriptTimeoutS"].map((name) => one(form, `[data-row="${name}"]`).hidden)).toEqual([true, true, true]);
	const host = form.parentNode!;
	// The page checks the form itself, so the browser's own bubbles stay off; the folder is a path, not prose.
	expect([host.hidden, form.noValidate, field(form, "cwd").placeholder, field(form, "cwd").spellcheck, field(form, "name").getAttribute("maxlength")])
		.toEqual([false, true, "/srv/default", false, String(LIMITS.nameChars)]);
	expect(field(form, "contentKind").children.map((option) => [option.value, option.textContent])).toEqual([["text", t("schedules.field.kind.text")], ["script", t("schedules.field.kind.script")]]);
	expect(field(form, "cadence").children.map((option) => option.value)).toEqual(["once", "daily", "weekly"]);
	expect(form.querySelectorAll("[data-day]").map((box) => [box.type, box.getAttribute("data-day"), box.checked])).toEqual(web.WEEKDAYS.map((day) => ["checkbox", String(day), false]));
	choose(field(form, "contentKind"), "script");
	expect([one(form, '[data-row="scriptTimeoutS"]').hidden, field(form, "content").classList.contains("pe-mono"), field(form, "content").spellcheck, field(form, "scriptTimeoutS").value])
		.toEqual([false, true, false, String(LIMITS.scriptTimeoutS.default)]);
	choose(field(form, "cadence"), "weekly");
	expect(["date", "days"].map((name) => one(form, `[data-row="${name}"]`).hidden)).toEqual([true, false]);
	choose(field(form, "cadence"), "once");
	expect(["date", "days"].map((name) => one(form, `[data-row="${name}"]`).hidden)).toEqual([false, true]);
	choose(field(form, "cadence"), "weekly");
	field(form, "name").value = "Mail check";
	field(form, "content").value = VALID.content;
	one(form, '[data-day="3"]').click();
	one(form, '[data-day="1"]').click();
	field(form, "time").value = "09:00";
	field(form, "workLimitMin").value = "45";
	const sent = await submit(form);
	expect(sent.defaultPrevented).toBe(true);
	const post = r.calls.find((call) => call.method === "POST")!;
	expect([post.via, post.path, post.headers["content-type"]]).toEqual(["owner", SCHEDULED_RUNS_PATH, "application/json"]);
	expect(post.body).toEqual({
		name: "Mail check", rule: { kind: "weekly", days: [1, 3], time: "09:00" }, contentKind: "script", content: VALID.content, cwd: "", scriptTimeoutS: LIMITS.scriptTimeoutS.default, workLimitMin: 45,
	});
	// The save button is off while the request is on its way, so a second press cannot send it twice.
	expect(post.disabledDuring.includes("save")).toBe(true);
	expect(r.calls.map((call) => `${call.via} ${call.method}`)).toEqual(["plain GET", "owner POST", "plain GET"]);
	// The closed form leaves no empty box behind, and the focus it held goes to the add button.
	expect([r.body.querySelectorAll('[data-part="form"]'), host.hidden, row(r.body, "s1").getAttribute("data-schedule"), one(r.body, '[data-action="add"]').disabled,
		r.document.activeElement === one(r.body, '[data-action="add"]')]).toEqual([[], true, "s1", false, true]);
});

test("saving with an empty time shows the error at the field and sends nothing; the corrected form is sent", async () => {
	const r = rig({ [LIST]: [answer(listing())], [`POST ${SCHEDULED_RUNS_PATH}`]: [answer({ schedule: schedule() }, 201)] });
	await r.panel.start();
	const form = await filledAddForm(r);
	field(form, "time").value = "";
	const sent = await submit(form);
	const error = one(form, '[data-part="form-error"]');
	expect([sent.defaultPrevented, error.textContent, error.getAttribute("role"), field(form, "time").getAttribute("aria-invalid"), field(form, "time").focused, r.sent()])
		.toEqual([true, t("schedules.error.time_required"), "alert", "true", true, []]);
	field(form, "time").value = "09:00";
	field(form, "name").value = " ";
	await submit(form);
	expect([error.textContent, field(form, "name").getAttribute("aria-invalid"), field(form, "time").getAttribute("aria-invalid"), r.sent()])
		.toEqual([t("schedules.error.name_required"), "true", null, []]);
	field(form, "name").value = "Mail check";
	// A weekly rule without a day: the first weekday box is marked and takes the focus.
	choose(field(form, "cadence"), "weekly");
	await submit(form);
	expect([error.textContent, form.querySelectorAll("[data-day]").filter((box) => box.getAttribute("aria-invalid") === "true").map((box) => box.getAttribute("data-day")),
		r.document.activeElement === one(form, '[data-day="1"]'), r.sent()]).toEqual([t("schedules.error.days_required"), ["1"], true, []]);
	one(form, '[data-day="4"]').click();
	await submit(form);
	expect(r.sent().map((call) => [call[0], call[1], call[2]])).toEqual([["owner", "POST", SCHEDULED_RUNS_PATH]]);
});

test("a refused save keeps the form and what was typed and shows the gateway's reason; cancel closes it without a request", async () => {
	const r = rig({ [LIST]: [answer(listing())], [`POST ${SCHEDULED_RUNS_PATH}`]: [answer({ error: "once_in_past" }, 400), answer({ error: "secret_in_script", findings: [{ kind: "token", count: 1 }] }, 400)] });
	await r.panel.start();
	const form = await filledAddForm(r);
	choose(field(form, "cadence"), "once");
	field(form, "date").value = "2026-01-01";
	await submit(form);
	const error = one(r.body, '[data-part="form-error"]');
	expect([error.textContent, one(r.body, '[data-part="form"]') === form, field(form, "name").value, field(form, "date").value, one(form, '[data-action="save"]').disabled])
		.toEqual([web.errorText(400, { error: "once_in_past" }, LIMITS), true, "Mail check", "2026-01-01", false]);
	await submit(form);
	expect(error.textContent).toBe(web.errorText(400, { error: "secret_in_script", findings: [{ kind: "token", count: 1 }] }, LIMITS));
	const before = r.calls.length;
	await press(one(form, '[data-action="cancel"]'));
	expect([r.body.querySelectorAll('[data-part="form"]'), r.calls.length, one(r.body, '[data-action="add"]').focused]).toEqual([[], before, true]);
	await press(one(r.body, '[data-action="add"]'));
	expect([field(one(r.body, '[data-part="form"]'), "name").value, r.body.querySelectorAll('[data-part="form-error"]').map((node) => node.textContent)]).toEqual(["", [""]]);
});

test("editing opens the form with the schedule's name and saved values and sends them with the revision it was opened from", async () => {
	const saved = schedule({ rule: { kind: "weekly", days: [1, 3], time: "18:30" }, cwd: "/srv/work", scriptTimeoutS: 30, workLimitMin: 45 });
	const path = `${SCHEDULED_RUNS_PATH}/s1`;
	const r = rig({
		[LIST]: [answer(listing([saved])), answer(listing([{ ...saved, revision: 4, name: "Changed elsewhere" }])), answer(listing([{ ...saved, revision: 5, name: "Mail and calendar" }]))],
		[`PUT ${path}`]: [answer({ error: "revision_conflict" }, 409), answer({ schedule: { ...saved, revision: 5 } })],
		[`POST ${path}/test`]: [answer({ kind: "output", text: "old output", reason: null, stderrHead: null, stderrFindings: [], findings: [], durationMs: 5 })],
	});
	await r.panel.start();
	await press(one(row(r.body, "s1"), '[data-action="test"]'));
	expect(row(r.body, "s1").querySelectorAll('[data-part="result"]').length).toBe(1);
	await press(one(row(r.body, "s1"), '[data-action="edit"]'));
	const form = one(r.body, '[data-part="form"]');
	expect([one(form, '[data-part="form-title"]').textContent, form.getAttribute("aria-label")]).toEqual([t("schedules.form.edit", { name: "Mail check" }), t("schedules.form.edit", { name: "Mail check" })]);
	expect(["name", "contentKind", "content", "cadence", "time", "cwd", "scriptTimeoutS", "workLimitMin"].map((name) => field(form, name).value))
		.toEqual(["Mail check", "script", VALID.content, "weekly", "18:30", "/srv/work", "30", "45"]);
	expect(form.querySelectorAll("[data-day]").filter((box) => box.checked).map((box) => box.getAttribute("data-day"))).toEqual(["1", "3"]);
	// The edited row keeps only its switch, switched off; Save and Cancel are the form's, and no second form opens.
	expect([actions(row(r.body, "s1")), one(row(r.body, "s1"), '[data-action="toggle"]').disabled, one(r.body, '[data-action="add"]').disabled, actions(form)]).toEqual([["toggle"], true, true, ["save", "cancel"]]);
	field(form, "name").value = "Mail and calendar";
	await submit(form);
	const first = r.calls.find((call) => call.method === "PUT")!;
	expect([first.via, first.path, first.headers["content-type"]]).toEqual(["owner", path, "application/json"]);
	expect(first.body).toEqual({
		expectedRevision: 3, name: "Mail and calendar", rule: { kind: "weekly", days: [1, 3], time: "18:30" }, contentKind: "script", content: VALID.content, cwd: "/srv/work",
		scriptTimeoutS: 30, workLimitMin: 45,
	});
	// A change made elsewhere: the list is read again, the form and its text stay, and the next save names the new revision.
	expect([one(form, '[data-part="form-error"]').textContent, one(row(r.body, "s1"), ".device-name").textContent, field(form, "name").value, one(r.body, '[data-part="form"]') === form])
		.toEqual([web.errorText(409, { error: "revision_conflict" }, LIMITS), "Changed elsewhere", "Mail and calendar", true]);
	await submit(form);
	const puts = r.calls.filter((call) => call.method === "PUT").map((call) => (call.body as { expectedRevision: number }).expectedRevision);
	// The saved content may give something else than the earlier test run showed, so its result box is gone. The focus is back on Edit.
	expect([puts, r.body.querySelectorAll('[data-part="form"]'), one(row(r.body, "s1"), ".device-name").textContent, actions(row(r.body, "s1")),
		row(r.body, "s1").querySelectorAll('[data-part="result"]'), r.document.activeElement === one(row(r.body, "s1"), '[data-action="edit"]')])
		.toEqual([[3, 4], [], "Mail and calendar", ["toggle", "edit", "test", "run", "recent", "delete"], [], true]);
});

test("the switch sends the whole schedule with its revision and the other state, and a refusal stays on the row", async () => {
	const on = schedule();
	const path = `${SCHEDULED_RUNS_PATH}/s1`;
	const r = rig({ [LIST]: [answer(listing([on])), answer(listing([{ ...on, enabled: false, revision: 4, nextAt: null }]))], [`PUT ${path}`]: [answer({ schedule: {} }), answer({ error: "once_in_past" }, 400)] });
	await r.panel.start();
	await press(one(row(r.body, "s1"), '[data-action="toggle"]'));
	const put = r.calls.find((call) => call.method === "PUT")!;
	expect([put.via, put.path, put.disabledDuring]).toEqual(["owner", path, ["toggle", "edit", "test", "run", "recent", "delete"]]);
	expect(put.body).toEqual({
		expectedRevision: 3, name: "Mail check", rule: { kind: "daily", time: "09:00" }, contentKind: "script", content: VALID.content, cwd: "/srv/work", scriptTimeoutS: 60, workLimitMin: 120,
		enabled: false,
	});
	expect([one(row(r.body, "s1"), '[data-action="toggle"]').getAttribute("aria-checked"), one(row(r.body, "s1"), '[data-action="toggle"]').disabled]).toEqual(["false", false]);
	// Turning it on again is refused: the row says why and the switch stays as the gateway has it.
	await press(one(row(r.body, "s1"), '[data-action="toggle"]'));
	const again = r.calls.filter((call) => call.method === "PUT")[1]!;
	expect((again.body as { expectedRevision: number; enabled: boolean })).toMatchObject({ expectedRevision: 4, enabled: true });
	const note = one(row(r.body, "s1"), '[data-part="item-note"]');
	expect([note.textContent, note.getAttribute("role"), note.classList.contains("error"), one(row(r.body, "s1"), '[data-action="toggle"]').getAttribute("aria-checked")])
		.toEqual([web.errorText(400, { error: "once_in_past" }, LIMITS), "status", true, "false"]);
});

test("a test run shows what the content gives: the output, no output, or the failure; the row's actions are off while it runs", async () => {
	const path = `${SCHEDULED_RUNS_PATH}/s1/test`;
	const base = { reason: null, stderrHead: null, stderrFindings: [], findings: [], durationMs: 12 };
	const r = rig({
		[LIST]: [answer(listing([schedule(), schedule({ id: "s2", name: "Other" })]))],
		[`POST ${path}`]: [answer({ ...base, kind: "output", text: "check the inbox" }), answer({ ...base, kind: "empty", text: null }),
			answer({ ...base, kind: "failed", text: null, reason: "script_exit:2", stderrHead: "no such file" }), answer({ error: "test_running" }, 409)],
	});
	await r.panel.start();
	const test = () => press(one(row(r.body, "s1"), '[data-action="test"]'));
	await test();
	const post = r.calls.find((call) => call.method === "POST")!;
	// Only this row waits: the other row and the add button stay usable.
	expect([post.via, post.path, post.body, post.disabledDuring]).toEqual(["owner", path, null, ["toggle", "edit", "test", "run", "recent", "delete"]]);
	let box = one(row(r.body, "s1"), '[data-part="result"]');
	expect([box.getAttribute("role"), box.children.map((node) => [node.tagName, node.textContent])])
		.toEqual(["status", [["p", t("schedules.test.output")], ["pre", "check the inbox"], ["p", t("schedules.test.outputNote")]]]);
	expect(row(r.body, "s2").querySelectorAll('[data-part="result"]')).toEqual([]);
	await test();
	box = one(row(r.body, "s1"), '[data-part="result"]');
	expect(box.children.map((node) => [node.tagName, node.textContent])).toEqual([["p", t("schedules.test.empty")], ["p", t("schedules.test.emptyNote")]]);
	await test();
	box = one(row(r.body, "s1"), '[data-part="result"]');
	expect(box.children.map((node) => [node.tagName, node.textContent, node.classList.contains("error")]))
		.toEqual([["p", t("schedules.state.failed", { reason: t("schedules.reason.script_exit", { detail: "2" }) }), true], ["pre", "no such file", false]]);
	await test();
	const refused = one(row(r.body, "s1"), '[data-part="item-note"]');
	expect([row(r.body, "s1").querySelectorAll('[data-part="result"]'), refused.textContent, refused.classList.contains("error"), r.calls.filter((call) => call.method === "GET").length])
		.toEqual([[], web.errorText(409, { error: "test_running" }, LIMITS), true, 1]);
});

test("run now tells what the gateway did with the run and reads the list again; a refusal is told on the row", async () => {
	const path = `${SCHEDULED_RUNS_PATH}/s1/run`;
	const started = schedule({ recent: [record("started", { workId: "w-1" })] });
	const r = rig({
		[LIST]: [answer(listing([schedule()])), answer(listing([started]))],
		[`POST ${path}`]: [answer({ claim: "claimed" }), answer({ claim: "overlap" }), answer({ error: "scripts_busy" }, 409), answer({ error: "maintenance_held" }, 503)],
	});
	await r.panel.start();
	const run = () => press(one(row(r.body, "s1"), '[data-action="run"]'));
	const note = () => one(row(r.body, "s1"), '[data-part="item-note"]');
	await run();
	const post = r.calls.find((call) => call.method === "POST")!;
	expect([post.via, post.path, post.body]).toEqual(["owner", path, null]);
	expect([note().textContent, note().classList.contains("error"), r.calls.filter((call) => call.method === "GET").length]).toEqual([t("schedules.run.claimed"), false, 2]);
	await run();
	expect(note().textContent).toBe(t("schedules.run.overlap"));
	await run();
	expect([note().textContent, note().classList.contains("error")]).toEqual([web.errorText(409, { error: "scripts_busy" }, LIMITS), true]);
	await run();
	expect(note().textContent).toBe(web.errorText(503, { error: "maintenance_held" }, LIMITS));
	expect(new Set([t("schedules.run.claimed"), t("schedules.run.overlap"), t("schedules.run.exists")]).size).toBe(3);
});

test("deleting asks first: the confirmation takes the focus on Keep, Keep sends nothing, and only the confirmation deletes", async () => {
	const path = `${SCHEDULED_RUNS_PATH}/s1`;
	const r = rig({ [LIST]: [answer(listing([schedule(), schedule({ id: "s2", name: "Other" })])), answer(listing([schedule({ id: "s2", name: "Other" })]))], [`DELETE ${path}`]: [answer({ deleted: "s1" })] });
	await r.panel.start();
	await press(one(row(r.body, "s1"), '[data-action="delete"]'));
	const box = one(row(r.body, "s1"), '[data-part="confirm"]');
	const [yes, keep] = [one(box, '[data-action="confirm-delete"]'), one(box, '[data-action="keep"]')];
	expect([one(box, "p").textContent, yes.textContent, yes.classList.contains("danger"), keep.textContent, keep.focused, r.sent()])
		.toEqual([t("schedules.delete.text", { name: "Mail check" }), t("schedules.delete.confirm"), true, t("schedules.keep"), true, []]);
	expect(row(r.body, "s2").querySelectorAll('[data-part="confirm"]')).toEqual([]);
	await press(keep);
	expect([r.body.querySelectorAll('[data-part="confirm"]'), r.sent(), one(row(r.body, "s1"), '[data-action="delete"]').focused]).toEqual([[], [], true]);
	await press(one(row(r.body, "s1"), '[data-action="delete"]'));
	await press(one(row(r.body, "s1"), '[data-action="confirm-delete"]'));
	expect(r.sent()).toEqual([["owner", "DELETE", path, null]]);
	// The confirmation stays, switched off, while the request runs.
	expect(r.calls.find((call) => call.method === "DELETE")!.disabledDuring).toEqual(["toggle", "edit", "test", "run", "recent", "delete", "confirm-delete", "keep"]);
	expect([one(r.body, '[data-part="list"]').children.map((item) => item.getAttribute("data-schedule")), r.body.querySelectorAll('[data-part="confirm"]'),
		r.document.activeElement === one(r.body, '[data-action="add"]')]).toEqual([["s2"], [], true]);
});

test("a delete the gateway refuses is told under the confirmation, which stays for another try; a schedule that is already gone just leaves the list", async () => {
	const path = `${SCHEDULED_RUNS_PATH}/s1`;
	const r = rig({ [LIST]: [answer(listing([schedule()])), answer(listing())], [`DELETE ${path}`]: [answer({ error: "internal" }, 500), answer({ error: "not_found" }, 404)] });
	await r.panel.start();
	await press(one(row(r.body, "s1"), '[data-action="delete"]'));
	await press(one(row(r.body, "s1"), '[data-action="confirm-delete"]'));
	const note = one(row(r.body, "s1"), '[data-part="item-note"]');
	expect([note.textContent, note.classList.contains("error"), r.calls.filter((call) => call.method === "GET").length, r.document.activeElement === one(row(r.body, "s1"), '[data-action="confirm-delete"]')])
		.toEqual([web.errorText(500, { error: "internal" }, LIMITS), true, 1, true]);
	await press(one(row(r.body, "s1"), '[data-action="confirm-delete"]'));
	expect([r.body.querySelectorAll("[data-schedule]"), r.body.querySelectorAll('[data-part="item-note"]'), one(r.body, '[data-part="empty"]').textContent]).toEqual([[], [], t("schedules.empty")]);
});

test("the recent button opens the last runs with their words, and a run that made a work offers its id for copying", async () => {
	const runs = [record("started", { dueAt: "2026-12-17T05:03:00.000Z", workId: "w-1" }), record("skipped_empty", { dueAt: "2026-12-17T00:00:00.000Z" }),
		record("failed", { dueAt: "2026-12-16T00:00:00.000Z", reason: "script_timeout" }), record("started", { dueAt: "2026-12-15T00:00:00.000Z", workId: "w-refused" })];
	const r = rig({ [LIST]: [answer(listing([schedule({ recent: runs }), schedule({ id: "s2", name: "Never ran" })]))] });
	await r.panel.start();
	const toggle = () => one(row(r.body, "s1"), '[data-action="recent"]');
	expect([toggle().getAttribute("aria-expanded"), row(r.body, "s1").querySelectorAll('[data-part="recent"]')]).toEqual(["false", []]);
	await press(toggle());
	const list = one(row(r.body, "s1"), '[data-part="recent"]');
	expect([toggle().getAttribute("aria-expanded"), list.tagName, list.children.length]).toEqual(["true", "ul", 4]);
	const lines = list.children.map((item) => one(item, ".device-sub").textContent);
	// 05:03 UTC is 14:03 in the gateway's zone; each line ends with the state's words.
	expect([lines[0]!.includes("14:03"), lines.map((line, at) => line.endsWith(web.stateText(runs[at]!)))]).toEqual([true, [true, true, true, true]]);
	expect(list.children.map((item) => item.querySelectorAll('[data-action="copy-work"]').map((node) => node.textContent))).toEqual([[t("schedules.recent.copy")], [], [], [t("schedules.recent.copy")]]);
	await press(one(list.children[0]!, '[data-action="copy-work"]'));
	expect([r.copied, one(row(r.body, "s1"), '[data-part="item-note"]').textContent, one(row(r.body, "s1"), '[data-part="item-note"]').classList.contains("error")])
		.toEqual([["w-1"], copyNotice({ id: "w-1", ok: true }), false]);
	// A copy the browser refused shows the id, so it can be selected by hand.
	await press(one(one(row(r.body, "s1"), '[data-part="recent"]').children[3]!, '[data-action="copy-work"]'));
	expect([one(row(r.body, "s1"), '[data-part="item-note"]').textContent, one(row(r.body, "s1"), '[data-part="item-note"]').classList.contains("error")]).toEqual([copyNotice({ id: "w-refused", ok: false }), true]);
	toggle().focus();
	await r.panel.reload();
	// A redraw replaces the row's nodes; the control at the same place takes the focus the replaced one had.
	expect([row(r.body, "s1").querySelectorAll('[data-part="recent"]').length, r.document.activeElement === toggle()]).toEqual([1, true]);
	await press(toggle());
	expect([toggle().getAttribute("aria-expanded"), row(r.body, "s1").querySelectorAll('[data-part="recent"]')]).toEqual(["false", []]);
	await press(one(row(r.body, "s2"), '[data-action="recent"]'));
	expect(one(row(r.body, "s2"), '[data-part="recent"]').children.map((item) => item.textContent)).toEqual([t("schedules.recent.none")]);
	expect(r.sent()).toEqual([]);
});

test("at the gateway's limit the add button is off and a line says why", async () => {
	const full = Array.from({ length: LIMITS.maxSchedules }, (_, at) => schedule({ id: `s${at}`, name: `Run ${at}` }));
	const r = rig({ [LIST]: [answer(listing(full)), answer(listing(full.slice(1)))] });
	await r.panel.start();
	const limit = one(r.body, '[data-part="limit"]');
	expect([one(r.body, '[data-action="add"]').disabled, limit.textContent, limit.textContent.includes(String(LIMITS.maxSchedules))]).toEqual([true, t("schedules.limit", { max: LIMITS.maxSchedules }), true]);
	await press(one(r.body, '[data-action="add"]'));
	expect(r.body.querySelectorAll('[data-part="form"]')).toEqual([]);
	await r.panel.reload();
	expect([one(r.body, '[data-action="add"]').disabled, r.body.querySelectorAll('[data-part="limit"]')]).toEqual([false, []]);
});

test("a list that cannot be read shows the reason and Retry, and Retry reads it again", async () => {
	const r = rig({ [LIST]: [answer({ error: "forbidden" }, 403), answer(listing([schedule()]))] });
	const starting = r.panel.start();
	expect(one(r.body, '[data-part="loading"]').textContent).toBe(t("schedules.loading"));
	await starting;
	const failure = one(r.body, '[data-part="failure"]');
	expect([failure.textContent, failure.getAttribute("role"), failure.classList.contains("error"), actions(r.body)]).toEqual([web.errorText(403, { error: "forbidden" }, null), "status", true, ["retry"]]);
	expect(one(r.body, '[data-action="retry"]').textContent).toBe(t("schedules.retry"));
	await press(one(r.body, '[data-action="retry"]'));
	// Retry is gone with the failure line: the focus it held goes to the add button.
	expect([r.body.querySelectorAll('[data-part="failure"]'), row(r.body, "s1").getAttribute("data-schedule"), r.document.activeElement === one(r.body, '[data-action="add"]')]).toEqual([[], "s1", true]);
	const offline = rig({});
	await offline.panel.start();
	expect(one(offline.body, '[data-part="failure"]').textContent).toBe(t("schedules.error.offline"));
});

test("the gateway's change event redraws the list and leaves an open form in place beside it; a row that is gone takes its form with it", async () => {
	const r = rig({ [LIST]: [answer(listing([schedule()])), answer(listing([schedule({ name: "Renamed" }), schedule({ id: "s2", name: "New one" })])), answer(listing([schedule({ id: "s2", name: "New one" })])), answer(listing([]))] });
	await r.panel.start();
	await press(one(r.body, '[data-action="add"]'));
	const form = one(r.body, '[data-part="form"]');
	field(form, "name").value = "Half typed";
	const [view, formHost] = [one(r.body, '[data-part="view"]'), form.parentNode];
	await r.panel.reload();
	// The form is outside the part that is redrawn: a field being typed in is never taken out of the page.
	expect([one(r.body, '[data-part="list"]').children.map((item) => one(item, ".device-name").textContent), one(r.body, '[data-part="form"]') === form, form.parentNode === formHost,
		view.querySelectorAll('[data-part="form"]'), field(form, "name").value]).toEqual([["Renamed", "New one"], true, true, [], "Half typed"]);
	// The edited row is deleted elsewhere: its form goes with it and the add button works again.
	await press(one(form, '[data-action="cancel"]'));
	await press(one(row(r.body, "s1"), '[data-action="edit"]'));
	expect(r.body.querySelectorAll('[data-part="form"]').length).toBe(1);
	await r.panel.reload();
	expect([r.body.querySelectorAll('[data-part="form"]'), r.body.querySelectorAll('[data-schedule="s1"]'), one(r.body, '[data-action="add"]').disabled]).toEqual([[], [], false]);
	i18n.setLanguage("ko", null);
	await r.panel.reload();
	expect([one(r.body, '[data-part="empty"]').textContent, one(r.body, '[data-action="add"]').textContent]).toEqual([strings.ko["schedules.empty"]!, strings.ko["schedules.add"]!]);
});

test("an older read that answers late does not replace what a newer one showed", async () => {
	const r = rig({ [LIST]: [answer(listing()), answer(listing([schedule({ name: "Old" })])), answer(listing([schedule({ name: "New" })]))] });
	await r.panel.start();
	const release = r.hold(LIST);
	const older = r.panel.reload();
	await r.panel.reload();
	release();
	await older;
	expect(one(row(r.body, "s1"), ".device-name").textContent).toBe("New");
});

test("a request gives the focus back to the control that was pressed unless the user moved it meanwhile, and a redraw never takes it from outside the list", async () => {
	const path = `${SCHEDULED_RUNS_PATH}/s1`;
	const r = rig({
		[LIST]: [answer(listing([schedule(), schedule({ id: "s2", name: "Other" })]))], [`PUT ${path}`]: [answer({ error: "once_in_past" }, 400)],
		[`POST ${path}/test`]: [answer({ error: "test_running" }, 409)],
	});
	await r.panel.start();
	const at = (id: string, action: string) => one(row(r.body, id), `[data-action="${action}"]`);
	// The pressed switch is switched off while its request runs, which drops the focus to the page; afterwards it has it again.
	const answerPut = r.hold(`PUT ${path}`);
	const toggling = press(at("s1", "toggle"));
	expect(r.document.activeElement === r.document.body).toBe(true);
	answerPut();
	await toggling;
	expect(r.document.activeElement === at("s1", "toggle")).toBe(true);
	// The user went on to another row while the test ran: the focus stays there.
	const answerTest = r.hold(`POST ${path}/test`);
	const testing = press(at("s1", "test"));
	at("s2", "recent").focus();
	answerTest();
	await testing;
	expect(r.document.activeElement === at("s2", "recent")).toBe(true);
	// A control elsewhere on the page with the same action name keeps its focus through a redraw.
	const outside = r.document.createElement("button");
	outside.setAttribute("data-action", "add");
	r.document.body.append(outside);
	outside.focus();
	await r.panel.reload();
	expect(r.document.activeElement === outside).toBe(true);
});

test("a save that is on its way is not sent twice and closes only its own form", async () => {
	const saved = schedule();
	const r = rig({ [LIST]: [answer(listing()), answer(listing([saved]))], [`POST ${SCHEDULED_RUNS_PATH}`]: [answer({ schedule: saved }, 201)] });
	await r.panel.start();
	const form = await filledAddForm(r);
	const answerPost = r.hold(`POST ${SCHEDULED_RUNS_PATH}`);
	const saving = submit(form);
	await submit(form);
	expect(r.sent().length).toBe(1);
	// Cancel closes the form, and the user starts another one before the gateway has answered the first.
	await press(one(form, '[data-action="cancel"]'));
	await press(one(r.body, '[data-action="add"]'));
	const other = one(r.body, '[data-part="form"]');
	field(other, "name").value = "Another";
	answerPost();
	await saving;
	expect([one(r.body, '[data-part="form"]') === other, field(other, "name").value, row(r.body, "s1").getAttribute("data-schedule"), r.document.activeElement === field(other, "name")])
		.toEqual([true, "Another", "s1", true]);
});

test("a language change writes an open form again in the new language with what was typed, and a save that is on its way ends on it", async () => {
	const r = rig({ [LIST]: [answer(listing())], [`POST ${SCHEDULED_RUNS_PATH}`]: [answer({ error: "once_in_past" }, 400)] });
	await r.panel.start();
	const form = await filledAddForm(r);
	const answerPost = r.hold(`POST ${SCHEDULED_RUNS_PATH}`);
	const saving = submit(form);
	i18n.setLanguage("ko", null);
	const again = one(r.body, '[data-part="form"]');
	expect([again === form, one(again, '[data-part="form-title"]').textContent, field(again, "name").value, field(again, "contentKind").value, field(again, "time").value, one(again, '[data-action="save"]').disabled])
		.toEqual([false, strings.ko["schedules.add"]!, "Mail check", "script", "09:00", true]);
	answerPost();
	await saving;
	expect([one(again, '[data-part="form-error"]').textContent, one(again, '[data-action="save"]').disabled, r.sent().length]).toEqual([web.errorText(400, { error: "once_in_past" }, LIMITS), false, 1]);
});

test("the settings hold the Scheduled runs section right after Main conversation and right before Cleanup, drawn by web/schedules.js", () => {
	const html = read("web/index.html");
	expect(html).toContain('<section class="settings-section" id="scheduled-runs-settings" aria-labelledby="scheduled-runs-title">');
	expect(html).toContain('<div class="section-label"><span id="scheduled-runs-title" data-i18n="schedules.title">Scheduled runs</span></div>');
	expect(html).toContain('<div class="schedules-body" id="scheduled-runs-body"></div>');
	expect(html).toMatch(/id="main-goal-settings"(?:(?!<section )[\s\S])*<\/section>\s*<section class="settings-section" id="scheduled-runs-settings"(?:(?!<section )[\s\S])*<\/section>\s*<section class="settings-section gc" id="gc"/);
	expect([strings.en["schedules.title"], strings.ko["schedules.title"]]).toEqual(["Scheduled runs", "예약 실행"]);
});

test("app.js mounts the section with the owner request, reads it when the settings open and again on the gateway's change event while they are open", () => {
	const app = read("web/app.js");
	expect(app).toMatch(/^import \{ mountScheduledRuns \} from "\.\/schedules\.js";$/m);
	expect(app).toMatch(/const scheduledRuns = mountScheduledRuns\(\{\n\tdocument, body: \$\("scheduled-runs-body"\), request: accountsRequest, fetch: \(path, init\) => fetch\(path, init\), locale: uiLocale,/);
	expect(app.indexOf("const scheduledRuns = mountScheduledRuns(")).toBeGreaterThan(app.indexOf("const accountsRequest = "));
	expect(appFunction(app, "openSettings")).toContain("void scheduledRuns.start();");
	expect(app).toMatch(/case "scheduled-runs\.updated":\n\t\t\tif \(settings\.open\) void scheduledRuns\.reload\(\);\n\t\t\treturn;/);
});

test("a schedule change leaves the page with this page's owner proof, and an expired session is renewed once and the change sent again", async () => {
	const app = read("web/app.js");
	const decisions = (await import("../../web/decisions.js")) as unknown as ToolGrantModule;
	const wire: { url: string; method: string; headers: Record<string, string> }[] = [];
	const answers: Response[] = [];
	let issued = 0;
	const fetch = async (url: string, init: { method?: string; headers?: Record<string, string> } = {}) => {
		wire.push({ url, method: init.method ?? "GET", headers: { ...(init.headers ?? {}) } });
		if (url === decisions.AGENT_TOOL_CLIENT_PATH) return Response.json({ client: "web", pageNonce: `nonce-${++issued}`, generation: "g1" });
		if (init.method === undefined || init.method === "GET") return Response.json(listing([schedule()]));
		return answers.shift() ?? Response.json({ claim: "claimed" });
	};
	const { macOwnerFetch } = appFunctions<{ macOwnerFetch(send: (owner: Record<string, string>) => Promise<Response>): Promise<Response> }>(app, ["macOwnerFetch", "ensureAgentToolClient"], {
		fetch, AbortSignal, agentToolClient: null, agentToolClientPromise: null, agentToolClientRefused: false, AGENT_TOOL_CLIENT_PATH: decisions.AGENT_TOOL_CLIENT_PATH,
		AGENT_TOOL_CLIENT_HEADER, interpretClientIssue: decisions.interpretClientIssue, ownerHeaders: decisions.ownerHeaders, clientExpired: decisions.clientExpired,
	});
	// The one line of app.js that every Mac-only settings request goes through, run as it is written.
	const source = /^const accountsRequest = (.+);$/m.exec(app)?.[1];
	if (source === undefined) throw new Error("accountsRequest not found in app.js");
	const accountsRequest = new Function("macOwnerFetch", "fetch", `return ${source};`)(macOwnerFetch, fetch) as web.Send;
	const document = new FakeDocument();
	const body = document.createElement("div");
	document.body.append(body);
	const panel = web.mountScheduledRuns({ document, body, request: accountsRequest, fetch: (path, init) => fetch(path, init), locale: () => "en-US", workTitle: () => null, copyWorkId: async () => true });
	await panel.start();
	// Reading the list needs no owner proof and asks for no session.
	expect(wire.map((call) => [call.method, call.url, Object.keys(call.headers)])).toEqual([["GET", SCHEDULED_RUNS_PATH, []]]);
	wire.length = 0;
	await press(one(row(body, "s1"), '[data-action="run"]'));
	// The header names are the gateway's own (src/agent/tool-permissions.ts), so the page sends what the owner check reads.
	const proof = (nonce: string) => ({ [AGENT_TOOL_CLIENT_HEADER]: "1", [AGENT_TOOL_NONCE_HEADER]: nonce });
	expect(wire.slice(0, 2).map((call) => [call.method, call.url])).toEqual([["POST", decisions.AGENT_TOOL_CLIENT_PATH], ["POST", `${SCHEDULED_RUNS_PATH}/s1/run`]]);
	expect(wire[1]!.headers).toMatchObject(proof("nonce-1"));
	// The gateway restarted and no longer knows the session: one new session, then the same change again.
	wire.length = 0;
	answers.push(Response.json({ error: "page_nonce_invalid" }, { status: 403 }));
	await press(one(row(body, "s1"), '[data-action="toggle"]'));
	const changes = wire.filter((call) => call.url !== SCHEDULED_RUNS_PATH);
	expect(changes.map((call) => [call.method, call.url])).toEqual([["PUT", `${SCHEDULED_RUNS_PATH}/s1`], ["POST", decisions.AGENT_TOOL_CLIENT_PATH], ["PUT", `${SCHEDULED_RUNS_PATH}/s1`]]);
	expect([changes[0]!.headers, changes[2]!.headers]).toMatchObject([{ ...proof("nonce-1"), "content-type": "application/json" }, { ...proof("nonce-2"), "content-type": "application/json" }]);
	expect(body.querySelectorAll('[data-part="item-note"]')).toEqual([]);
});

test("the stylesheet hides the form rows the page hides and keeps the 44px targets of the section at phone width", () => {
	const css = read("web/style.css");
	// A class that sets display would otherwise keep a hidden row on screen.
	expect(css).toContain(".schedule-field[hidden] { display: none; }");
	const rule = "#scheduled-runs-settings .text-btn, #scheduled-runs-settings .update-run, #scheduled-runs-settings .gc-all, #scheduled-runs-settings .access-input, .schedule-head { min-height: 44px; }";
	const at = css.indexOf(rule);
	const media = css.lastIndexOf("@media (max-width: 640px)", at);
	expect([at > 0, media > 0, css.slice(media, at).includes("\n}\n")]).toEqual([true, true, false]);
});

test("the schedules dictionary has the same keys and placeholders in English and Korean and uses no long dash", () => {
	expect(dictionaryProblems(strings)).toEqual([]);
	const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
	for (const key of Object.keys(strings.en)) expect(names(strings.ko[key]!), key).toEqual(names(strings.en[key]!));
	expect(Object.keys(strings.en).filter((key) => !key.startsWith("schedules."))).toEqual([]);
	for (const lang of LANGS) expect(Object.entries(strings[lang]).filter(([, text]) => /[\u2013\u2014]/.test(text)).map(([key]) => key), lang).toEqual([]);
	expect(Object.entries(strings.en).filter(([, text]) => /[\uAC00-\uD7A3]/.test(text)).map(([key]) => key)).toEqual([]);
	for (const code of ["name_required", "name_too_long", "content_required", "content_too_long", "date_required", "days_required", "time_required", "script_timeout_range", "work_limit_range"]) {
		expect([strings.en[`schedules.error.${code}`], strings.ko[`schedules.error.${code}`]].every(Boolean), code).toBe(true);
	}
});

test("web/schedules.d.ts declares every export of web/schedules.js", () => {
	const types = read("web/schedules.d.ts");
	for (const name of Object.keys(web)) expect(types).toMatch(new RegExp(`export (?:const|function) ${name}\\b`));
});
