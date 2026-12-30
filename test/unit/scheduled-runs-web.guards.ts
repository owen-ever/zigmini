import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import { SCHEDULE_LIMIT } from "../../src/schedule/run-types.ts";
import type * as I18nModule from "../../web/i18n.js";
import type * as WebModule from "../../web/schedules.js";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { type FakeEvent, FakeNode } from "./agent-tool-web.guards.ts";

// Mutation guard tests for improvement 477 todo 12 part c (web/schedules.js, the "Scheduled runs" settings): the request
// bodies (camelCase fields, expectedRevision on a PUT, the script limit only for a script), the form check that sends
// nothing for an empty name, content or time, the words of each run state, the sentence of each refusal, the add button
// at the gateway's limit, the two-step delete and what run now tells. They take the modules as a parameter so the
// mutation run can execute them against a mutated copy. The page rig below is also the unit test's
// (scheduled-runs-web.test.ts), which holds LIMITS equal to the gateway's.

export interface Modules {
	readonly web: typeof WebModule;
	readonly i18n: typeof I18nModule;
}

export const PATH = "/api/settings/scheduled-runs";
export const TZ = "Asia/Seoul";
/** The gateway's limits (src/schedule/api.ts, run-types.ts, runs.ts); the unit test holds them equal. */
export const LIMITS: WebModule.Limits = {
	nameChars: 80, textChars: 8000, scriptBytes: 16 * 1024, scriptTimeoutS: { min: 5, max: 600, default: 60 }, workLimitMin: { min: 10, max: 1440, default: 120 },
	maxSchedules: SCHEDULE_LIMIT, maxRunningScripts: 4,
};
export const VALID: WebModule.FormValues = {
	name: "Mail check", contentKind: "script", content: "printf 'check the inbox\\n'", cadence: "daily", date: "", days: [], time: "09:00", cwd: "",
	scriptTimeoutS: "60", workLimitMin: "120",
};
export const LIST = `GET ${PATH}`;

export function schedule(patch: Partial<WebModule.Schedule> = {}): WebModule.Schedule {
	return {
		id: "s1", name: "Mail check", rule: { kind: "daily", time: "09:00" }, contentKind: "script", content: VALID.content, cwd: "/srv/work", scriptTimeoutS: 60,
		workLimitMin: 120, enabled: true, revision: 3, nextAt: "2026-12-18T00:00:00.000Z", recent: [], ...patch,
	};
}

export function listing(schedules: readonly WebModule.Schedule[] = [], patch: Partial<WebModule.Listing> = {}): WebModule.Listing {
	return { timeZone: TZ, limits: LIMITS, runningScripts: 0, defaultCwd: "/srv/default", schedules, ...patch };
}

export const record = (state: string, patch: Partial<WebModule.Occurrence> = {}): WebModule.Occurrence =>
	({ dueAt: "2026-12-17T05:03:00.000Z", state, reason: null, workId: null, ...patch });

export interface Answer { readonly status: number; readonly body: unknown }
export interface Call {
	readonly via: "owner" | "plain";
	readonly method: string;
	readonly path: string;
	readonly headers: Readonly<Record<string, string>>;
	readonly body: unknown;
	readonly disabledDuring: readonly string[];
}

export const answer = (body: unknown, status = 200): Answer => ({ status, body });
export const event = (target: FakeNode, type = "click"): FakeEvent => ({ type, target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } });

/**
 * A document whose focus moves as in a browser: focus() takes it unless the control is switched off or out of the page, and
 * a control that is taken out of the page or switched off loses it to the body, and does not get it back by itself.
 */
export class FocusDocument {
	readonly body = new FakeNode("body");
	#focused: FakeNode | null = null;
	get activeElement(): FakeNode {
		return this.#focused?.isConnected ? this.#focused : this.body;
	}
	createElement(tagName: string): FakeNode {
		const node = new FakeNode(tagName);
		const mark = node.focus.bind(node);
		let off = false;
		Object.defineProperty(node, "disabled", { get: () => off, set: (value: boolean) => {
			off = value;
			if (off && this.#focused === node) this.#focused = null;
		} });
		node.focus = () => {
			if (node.disabled || !node.isConnected) return;
			mark();
			this.#focused = node;
		};
		return node;
	}
}

const mounted: (() => void)[] = [];

/** Takes off every view rig() drew: a view left behind redraws on each language change of every later test in the process. */
export function unmountRigs(): void {
	for (const unmount of mounted.splice(0)) unmount();
}

/**
 * The section drawn into a fake document over a scripted gateway: each `METHOD path` has a queue of answers, the last one
 * repeats, and a path without a queue fails like a lost connection.
 */
export function rig(web: Modules["web"], script: Record<string, Answer[]>, titles: Readonly<Record<string, string>> = {}) {
	const document = new FocusDocument();
	const body = document.createElement("div");
	document.body.append(body);
	const calls: Call[] = [];
	const copied: string[] = [];
	const gates = new Map<string, Promise<void>>();
	const via = (kind: Call["via"]) => async (path: string, init: WebModule.RequestInitLike = {}) => {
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
	mounted.push(() => panel.unmount());
	const sent = () => calls.filter((call) => call.method !== "GET").map((call) => [call.via, call.method, call.path, call.body]);
	const reads = () => calls.filter((call) => call.method === "GET").length;
	return { document, body, calls, copied, panel, script, sent, reads, hold };
}

export function one(root: FakeNode, selector: string): FakeNode {
	const node = root.querySelector(selector);
	if (node === null) throw new Error(`missing ${selector}`);
	return node;
}

export const row = (root: FakeNode, id: string) => one(root, `[data-schedule="${id}"]`);
export const field = (form: FakeNode, name: string) => one(form, `[data-field="${name}"]`);
export const actions = (root: FakeNode) => root.querySelectorAll("[data-action]").map((node) => node.getAttribute("data-action"));

/** A user's click: the control takes the focus, then its handler runs. */
export async function press(node: FakeNode): Promise<void> {
	if (node.disabled) return;
	node.focus();
	await node.onclick?.call(node, event(node));
}

export function choose(node: FakeNode, value: string): void {
	node.value = value;
	node.onchange?.call(node, event(node, "change"));
}

export async function submit(form: FakeNode): Promise<FakeEvent> {
	const sent = event(form, "submit");
	const handler = (form as unknown as { onsubmit?: (ev: FakeEvent) => unknown }).onsubmit;
	if (typeof handler !== "function") throw new Error("form has no submit handler");
	await handler.call(form, sent);
	return sent;
}

export async function filledAddForm(r: ReturnType<typeof rig>): Promise<FakeNode> {
	await press(one(r.body, '[data-action="add"]'));
	const form = one(r.body, '[data-part="form"]');
	field(form, "name").value = "Mail check";
	choose(field(form, "contentKind"), "script");
	field(form, "content").value = VALID.content;
	field(form, "time").value = "09:00";
	return form;
}

// Improvement 700: a gateway that cannot run scripts says so with a sentence in both UI languages; the guards run in English.
export const NO_SCRIPTS = { en: "Scripts are not supported here yet.", ko: "여기서는 스크립트를 아직 지원하지 않습니다." };

/** The kind select of a form: its value, each choice with whether it is off, the note shown under it, and the element the select says describes it. */
export function kindOf(form: FakeNode) {
	const select = field(form, "contentKind");
	const note = one(form, '[data-part="kind-note"]');
	return { value: select.value, choices: select.children.map((choice) => [choice.value, choice.disabled]), note: note.hidden ? null : note.textContent,
		describedBy: select.getAttribute("aria-describedby") };
}

const refused = (field: WebModule.FormField, code: WebModule.FormErrorCode) => ({ ok: false, field, code });
const note = (root: FakeNode) => root.querySelectorAll('[data-part="item-note"]').map((node) => [node.textContent, node.classList.contains("error")]);

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "an empty or blank name, content or time is refused at its field before any body, in the order the form shows them", run: ({ web }) => {
		const check = (patch: Partial<WebModule.FormValues>) => web.validateForm({ ...VALID, ...patch }, LIMITS);
		deepStrictEqual([check({ name: "" }), check({ name: "   " })], [refused("name", "name_required"), refused("name", "name_required")]);
		deepStrictEqual([check({ content: "" }), check({ content: " \n\t" })], [refused("content", "content_required"), refused("content", "content_required")]);
		deepStrictEqual(["", "9:00", "24:00", "12:60"].map((time) => check({ time })), Array(4).fill(refused("time", "time_required")));
		deepStrictEqual(check({ name: "", content: "", time: "", workLimitMin: "" }), refused("name", "name_required"));
		deepStrictEqual(check({ content: "", time: "", workLimitMin: "" }), refused("content", "content_required"));
		deepStrictEqual(check({ time: "", scriptTimeoutS: "", workLimitMin: "" }), refused("time", "time_required"));
		deepStrictEqual([check({}).ok, check({ time: "00:00" }).ok, check({ time: "23:59" }).ok], [true, true, true]);
	} },
	{ name: "the limits take the value at the limit and refuse one over; a script is measured in UTF-8 bytes, a fixed text in characters", run: ({ web }) => {
		const check = (patch: Partial<WebModule.FormValues>) => web.validateForm({ ...VALID, ...patch }, LIMITS);
		const hangul = "가".repeat(Math.floor(LIMITS.scriptBytes / 3) + 1);
		deepStrictEqual([check({ name: "n".repeat(LIMITS.nameChars) }).ok, check({ name: "n".repeat(LIMITS.nameChars + 1) })], [true, refused("name", "name_too_long")]);
		deepStrictEqual([check({ contentKind: "text", content: "x".repeat(LIMITS.textChars) }).ok, check({ contentKind: "text", content: "x".repeat(LIMITS.textChars + 1) })],
			[true, refused("content", "content_too_long")]);
		deepStrictEqual([check({ content: "x".repeat(LIMITS.scriptBytes) }).ok, check({ content: "x".repeat(LIMITS.scriptBytes + 1) }), check({ content: hangul }),
			check({ contentKind: "text", content: hangul }).ok], [true, refused("content", "content_too_long"), refused("content", "content_too_long"), true]);
		const { scriptTimeoutS: s, workLimitMin: w } = LIMITS;
		deepStrictEqual([s.min, s.max].map((n) => check({ scriptTimeoutS: String(n) }).ok), [true, true]);
		deepStrictEqual(["4", "601", "60.5", "", "abc"].map((value) => check({ scriptTimeoutS: value })), Array(5).fill(refused("scriptTimeoutS", "script_timeout_range")));
		deepStrictEqual([w.min, w.max].map((n) => check({ workLimitMin: String(n) }).ok), [true, true]);
		deepStrictEqual(["9", "1441", "12.5", "", "ten"].map((value) => check({ workLimitMin: value })), Array(5).fill(refused("workLimitMin", "work_limit_range")));
		// The script limit of a fixed text is hidden, so it is not checked.
		strictEqual(check({ contentKind: "text", scriptTimeoutS: "abc" }).ok, true);
	} },
	{ name: "a date is needed only for once and a weekday only for weekly", run: ({ web }) => {
		const check = (patch: Partial<WebModule.FormValues>) => web.validateForm({ ...VALID, ...patch }, LIMITS);
		deepStrictEqual([check({ cadence: "once", date: "" }), check({ cadence: "once", date: "2026-2-3" }), check({ cadence: "once", date: "2026-12-24" }).ok],
			[refused("date", "date_required"), refused("date", "date_required"), true]);
		deepStrictEqual([check({ cadence: "weekly", days: [] }), check({ cadence: "weekly", days: [3] }).ok], [refused("days", "days_required"), true]);
		deepStrictEqual([check({ cadence: "daily", date: "not a date", days: [] }).ok, check({ cadence: "once", date: "2026-12-24", days: [] }).ok], [true, true]);
	} },
	{ name: "the body has the gateway's camelCase fields, the rule of the chosen cadence, a trimmed name and folder, and the script limit only for a script", run: ({ web }) => {
		const body = (patch: Partial<WebModule.FormValues>) => {
			const built = web.validateForm({ ...VALID, ...patch }, LIMITS);
			if (!built.ok) throw new Error(`form refused: ${built.code}`);
			return built.body;
		};
		const text = body({ name: "  Morning brief  ", contentKind: "text", content: "Summarize.", cwd: "  /srv/x  ", scriptTimeoutS: "not shown" });
		deepStrictEqual(text, { name: "Morning brief", rule: { kind: "daily", time: "09:00" }, contentKind: "text", content: "Summarize.", cwd: "/srv/x", workLimitMin: 120 });
		strictEqual("scriptTimeoutS" in text, false);
		deepStrictEqual(body({ cadence: "weekly", days: [5, 1, 0, 1], date: "2026-12-24", time: "18:30", scriptTimeoutS: "5", workLimitMin: "1440" }), {
			name: "Mail check", rule: { kind: "weekly", days: [0, 1, 5], time: "18:30" }, contentKind: "script", content: VALID.content, cwd: "", scriptTimeoutS: 5, workLimitMin: 1440,
		});
		deepStrictEqual(body({ cadence: "once", date: "2026-12-24", days: [2] }).rule, { kind: "once", date: "2026-12-24", time: "09:00" });
		deepStrictEqual(body({ cadence: "daily", date: "2026-12-24", days: [2] }).rule, { kind: "daily", time: "09:00" });
	} },
	{ name: "each run state has its own words, a failure names its reason, and an unknown state or reason shows as it is", run: ({ web, i18n: { t } }) => {
		const states = ["started", "missed", "skipped_overlap", "skipped_empty", "running"];
		deepStrictEqual(states.map((state) => web.stateText(record(state))), states.map((state) => t(`schedules.state.${state}`)));
		ok(states.every((state) => web.stateText(record(state)) !== state));
		const failed = (reason: string) => t("schedules.state.failed", { reason });
		deepStrictEqual([web.stateText(record("failed", { reason: "script_exit:3" })), web.stateText(record("failed", { reason: "script_spawn:E:X" })),
			web.stateText(record("failed", { reason: "script_timeout" }))],
		[failed(t("schedules.reason.script_exit", { detail: "3" })), failed(t("schedules.reason.script_spawn", { detail: "E:X" })), failed(t("schedules.reason.script_timeout"))]);
		deepStrictEqual([web.stateText(record("failed")), web.stateText(record("failed", { reason: "weird_new:7" })), web.stateText(record("paused"))],
			[failed(t("schedules.reason.none")), failed("weird_new:7"), "paused"]);
		strictEqual(web.stateText(record("skipped_overlap", { reason: "blocked_by:w1" })), t("schedules.state.skipped_overlap"));
	} },
	{ name: "a refusal reads as its own sentence with the gateway's limits filled in; offline, owner proof and unknown codes have theirs", run: ({ web, i18n: { t } }) => {
		const params = { nameMax: 80, textMax: 8000, scriptKib: 16, scriptMin: 5, scriptMax: 600, workMin: 10, workMax: 1440, max: SCHEDULE_LIMIT, running: 4 };
		for (const code of ["name_too_long", "content_too_long", "invalid_limit", "schedule_limit", "scripts_busy", "revision_conflict", "not_found"]) {
			strictEqual(web.errorText(400, { error: code }, LIMITS), t(`schedules.error.${code}`, { ...params, code }), code);
		}
		ok(web.errorText(409, { error: "schedule_limit" }, LIMITS).includes(String(SCHEDULE_LIMIT)));
		deepStrictEqual(["invalid_body", "invalid_content_kind", "revision_required"].map((code) => web.errorText(400, { error: code }, LIMITS)),
			["invalid_body", "invalid_content_kind", "revision_required"].map((code) => t("schedules.error.invalid_request", { ...params, code })));
		deepStrictEqual([web.errorText(0, null, LIMITS), web.errorText(403, { error: "page_nonce_invalid" }, LIMITS), web.errorText(403, null, LIMITS)],
			[t("schedules.error.offline"), t("schedules.error.forbidden", { code: "page_nonce_invalid" }), t("schedules.error.forbidden", { code: "403" })]);
		deepStrictEqual([web.errorText(404, { error: "not_found" }, LIMITS), web.errorText(400, { error: "brand_new" }, LIMITS), web.errorText(500, { error: 12 }, LIMITS),
			web.errorText(500, { error: "boom" }, null)],
		[t("schedules.error.not_found", { ...params, code: "not_found" }), t("schedules.error.other", { code: "brand_new" }), t("schedules.error.other", { code: "500" }),
			t("schedules.error.other", { code: "boom" })]);
		const findings = [{ kind: "token", count: 2 }, { kind: "private_key", count: 1 }];
		const found = findings.map((finding) => t("schedules.finding", finding)).join(", ");
		deepStrictEqual([web.errorText(400, { error: "secret_in_script", findings }, LIMITS), web.errorText(400, { error: "secret_in_script" }, LIMITS),
			web.errorText(400, { error: "once_in_past", findings }, LIMITS)],
		[`${t("schedules.error.secret_in_script", params)} ${t("schedules.error.findings", { found })}`, t("schedules.error.secret_in_script", params),
			t("schedules.error.once_in_past", params)]);
	} },
	{ name: "the switch sends the whole schedule with expectedRevision and the other state, and reads the list after a success or a stale list only", run: async ({ web }) => {
		const on = schedule();
		const path = `${PATH}/s1`;
		const r = rig(web, {
			[LIST]: [answer(listing([on])), answer(listing([{ ...on, enabled: false, revision: 4, nextAt: null }]))],
			[`PUT ${path}`]: [answer({ schedule: {} }), answer({ error: "once_in_past" }, 400), answer({ error: "revision_conflict" }, 409)],
		});
		await r.panel.start();
		await press(one(row(r.body, "s1"), '[data-action="toggle"]'));
		const put = r.calls.find((call) => call.method === "PUT")!;
		deepStrictEqual([put.via, put.path, put.headers["content-type"]], ["owner", path, "application/json"]);
		deepStrictEqual(put.body, {
			expectedRevision: 3, name: "Mail check", rule: { kind: "daily", time: "09:00" }, contentKind: "script", content: VALID.content, cwd: "/srv/work",
			scriptTimeoutS: 60, workLimitMin: 120, enabled: false,
		});
		deepStrictEqual([r.reads(), one(row(r.body, "s1"), '[data-action="toggle"]').getAttribute("aria-checked"), note(r.body)], [2, "false", []]);
		await press(one(row(r.body, "s1"), '[data-action="toggle"]'));
		deepStrictEqual([(r.calls.filter((call) => call.method === "PUT")[1]!.body as { enabled: boolean; expectedRevision: number }).enabled, r.reads(), note(r.body)],
			[true, 2, [[web.errorText(400, { error: "once_in_past" }, LIMITS), true]]]);
		await press(one(row(r.body, "s1"), '[data-action="toggle"]'));
		deepStrictEqual([r.reads(), note(r.body)], [3, [[web.errorText(409, { error: "revision_conflict" }, LIMITS), true]]]);
	} },
	{ name: "a schedule keeps its row and its switch through every draw, so the switch slides to its new value; after a refusal the same switch still has the old one", run: async ({ web }) => {
		const on = schedule(), other = schedule({ id: "s2", name: "Other", enabled: false });
		const r = rig(web, {
			[LIST]: [answer(listing([on, other])), answer(listing([{ ...on, enabled: false, revision: 4 }, other])), answer(listing([schedule({ id: "s3", name: "New" }), other])), answer(listing()), answer(listing([other]))],
			[`PUT ${PATH}/s1`]: [answer({ schedule: {} }), answer({ error: "once_in_past" }, 400)],
		});
		await r.panel.start();
		const list = one(r.body, '[data-part="list"]');
		const parts = (id: string) => [row(r.body, id), one(row(r.body, id), ".schedule-head"), one(row(r.body, id), ".switch")];
		const first = parts("s1"), second = parts("s2"), sw = first[2]!;
		const same = (id: string, before: readonly FakeNode[]) => one(r.body, '[data-part="list"]') === list && parts(id).every((part, at) => part === before[at]);
		/** What takes an element out of the page ends its move: nothing may do that to the list, to a row or to a switch that stays. */
		const taken: string[] = [];
		for (const box of [list.parentNode!, list, ...first.slice(0, 2)]) {
			const remove = box.removeChild;
			box.removeChild = (node) => {
				if ([list, ...first].includes(node)) taken.push(node.className);
				remove.call(box, node);
			};
		}
		deepStrictEqual([sw.getAttribute("aria-checked"), sw.getAttribute("role")], ["true", "switch"]);
		const wait = r.hold(`PUT ${PATH}/s1`), saving = press(sw);
		// While it is saved the switch is off for a press and shows the value the gateway has.
		deepStrictEqual([same("s1", first), sw.disabled, sw.getAttribute("aria-checked")], [true, true, "true"]);
		wait();
		await saving;
		deepStrictEqual([same("s1", first), same("s2", second), sw.disabled, sw.getAttribute("aria-checked")], [true, true, false, "false"]);
		await press(sw);
		deepStrictEqual([same("s1", first), sw.disabled, sw.getAttribute("aria-checked"), note(row(r.body, "s1")).length], [true, false, "false", 1]);
		// The row being edited keeps its head alone, with the switch off for a press; what stood under the head comes back with Cancel.
		await press(one(row(r.body, "s1"), '[data-action="edit"]'));
		deepStrictEqual([same("s1", first), sw.disabled, first[0]!.children.map((part) => part.className)], [true, true, ["schedule-head"]]);
		await press(one(r.body, '[data-action="cancel"]'));
		deepStrictEqual([same("s1", first), sw.disabled, first[0]!.children.length, first[1]!.children.map((part) => part.className), taken], [true, false, 3, ["device-main", "switch"], []]);
		// Another schedule in its place has a row of its own; the one behind it stays. An empty list has no row, and the next one is new.
		await r.panel.reload();
		deepStrictEqual([list.children.map((item) => item.getAttribute("data-schedule")), row(r.body, "s3") === first[0], same("s2", second)], [["s3", "s2"], false, true]);
		await r.panel.reload();
		deepStrictEqual(list.children.map((item) => item.getAttribute("data-part")), ["empty"]);
		await r.panel.reload();
		deepStrictEqual([list.children.map((item) => item.getAttribute("data-schedule")), row(r.body, "s2") === second[0]], [["s2"], false]);
	} },
	{ name: "an invalid form sends nothing and marks its field; a new schedule is POSTed and an edit PUT with the revision it was opened from", run: async ({ web, i18n: { t } }) => {
		const saved = schedule();
		const r = rig(web, { [LIST]: [answer(listing()), answer(listing([saved]))], [`POST ${PATH}`]: [answer({ schedule: saved }, 201)] });
		await r.panel.start();
		const form = await filledAddForm(r);
		field(form, "time").value = "";
		await submit(form);
		deepStrictEqual([one(form, '[data-part="form-error"]').textContent, field(form, "time").getAttribute("aria-invalid"), r.document.activeElement === field(form, "time"), r.sent()],
			[t("schedules.error.time_required"), "true", true, []]);
		field(form, "time").value = "09:00";
		await submit(form);
		const post = r.calls.find((call) => call.method === "POST")!;
		deepStrictEqual([post.via, post.path, post.headers["content-type"], post.disabledDuring.includes("save")], ["owner", PATH, "application/json", true]);
		deepStrictEqual(post.body, { name: "Mail check", rule: { kind: "daily", time: "09:00" }, contentKind: "script", content: VALID.content, cwd: "", scriptTimeoutS: 60, workLimitMin: 120 });
		deepStrictEqual([r.body.querySelectorAll('[data-part="form"]').length, r.document.activeElement === one(r.body, '[data-action="add"]')], [0, true]);
		const path = `${PATH}/s1`;
		const e = rig(web, {
			[LIST]: [answer(listing([saved])), answer(listing([{ ...saved, revision: 4 }])), answer(listing([{ ...saved, revision: 5, name: "Renamed" }]))],
			[`PUT ${path}`]: [answer({ error: "revision_conflict" }, 409), answer({ schedule: saved })],
		});
		await e.panel.start();
		await press(one(row(e.body, "s1"), '[data-action="edit"]'));
		const edit = one(e.body, '[data-part="form"]');
		field(edit, "name").value = "Renamed";
		await submit(edit);
		deepStrictEqual([one(edit, '[data-part="form-error"]').textContent, e.body.querySelectorAll('[data-part="form"]').length],
			[web.errorText(409, { error: "revision_conflict" }, LIMITS), 1]);
		await submit(edit);
		const puts = e.calls.filter((call) => call.method === "PUT");
		deepStrictEqual(puts[0]!.body, { expectedRevision: 3, name: "Renamed", rule: { kind: "daily", time: "09:00" }, contentKind: "script", content: VALID.content,
			cwd: "/srv/work", scriptTimeoutS: 60, workLimitMin: 120 });
		deepStrictEqual([puts.map((call) => (call.body as { expectedRevision: number }).expectedRevision), puts[0]!.headers["content-type"], e.body.querySelectorAll('[data-part="form"]').length,
			e.document.activeElement === one(row(e.body, "s1"), '[data-action="edit"]')], [[3, 4], "application/json", 0, true]);
	} },
	{ name: "a refused save keeps the form for another try without reading the list, and a save on its way is not sent twice", run: async ({ web }) => {
		const r = rig(web, { [LIST]: [answer(listing())], [`POST ${PATH}`]: [answer({ error: "once_in_past" }, 400)] });
		await r.panel.start();
		const form = await filledAddForm(r);
		const release = r.hold(`POST ${PATH}`);
		const saving = submit(form);
		await submit(form);
		strictEqual(r.sent().length, 1);
		release();
		await saving;
		deepStrictEqual([one(form, '[data-part="form-error"]').textContent, one(form, '[data-action="save"]').disabled, r.body.querySelectorAll('[data-part="form"]').length, r.reads()],
			[web.errorText(400, { error: "once_in_past" }, LIMITS), false, 1, 1]);
		await submit(form);
		strictEqual(r.sent().length, 2);
	} },
	{ name: "run now tells what the gateway did: claimed reads as done, overlap as a warning, both read the list again; a refusal is told without a read", run: async ({ web, i18n: { t } }) => {
		const path = `${PATH}/s1/run`;
		const r = rig(web, {
			[LIST]: [answer(listing([schedule()]))],
			[`POST ${path}`]: [answer({ claim: "claimed" }), answer({ claim: "overlap" }), answer({ error: "scripts_busy" }, 409)],
		});
		await r.panel.start();
		const run = () => press(one(row(r.body, "s1"), '[data-action="run"]'));
		await run();
		const post = r.calls.find((call) => call.method === "POST")!;
		deepStrictEqual([post.via, post.path, post.body, post.headers], ["owner", path, null, {}]);
		deepStrictEqual([note(r.body), r.reads()], [[[t("schedules.run.claimed"), false]], 2]);
		await run();
		deepStrictEqual([note(r.body), r.reads()], [[[t("schedules.run.overlap"), true]], 3]);
		await run();
		deepStrictEqual([note(r.body), r.reads()], [[[web.errorText(409, { error: "scripts_busy" }, LIMITS), true]], 3]);
	} },
	{ name: "delete asks first on its own row; only the confirmation sends; a refusal stays under it; a delete or an already gone schedule reads the list", run: async ({ web }) => {
		const other = schedule({ id: "s2", name: "Other" });
		const r = rig(web, {
			[LIST]: [answer(listing([schedule(), other])), answer(listing([other])), answer(listing())],
			[`DELETE ${PATH}/s1`]: [answer({ error: "internal" }, 500), answer({ error: "not_found" }, 404)], [`DELETE ${PATH}/s2`]: [answer({ deleted: "s2" })],
		});
		await r.panel.start();
		strictEqual(r.body.querySelectorAll('[data-part="confirm"]').length, 0);
		await press(one(row(r.body, "s1"), '[data-action="delete"]'));
		deepStrictEqual([row(r.body, "s1").querySelectorAll('[data-part="confirm"]').length, row(r.body, "s2").querySelectorAll('[data-part="confirm"]').length, r.sent(),
			r.document.activeElement === one(row(r.body, "s1"), '[data-action="keep"]')], [1, 0, [], true]);
		await press(one(row(r.body, "s1"), '[data-action="keep"]'));
		deepStrictEqual([r.body.querySelectorAll('[data-part="confirm"]').length, r.sent()], [0, []]);
		await press(one(row(r.body, "s1"), '[data-action="delete"]'));
		await press(one(row(r.body, "s1"), '[data-action="confirm-delete"]'));
		deepStrictEqual([r.sent(), r.reads(), note(row(r.body, "s1")), row(r.body, "s1").querySelectorAll('[data-part="confirm"]').length],
			[[["owner", "DELETE", `${PATH}/s1`, null]], 1, [[web.errorText(500, { error: "internal" }, LIMITS), true]], 1]);
		await press(one(row(r.body, "s1"), '[data-action="confirm-delete"]'));
		deepStrictEqual([r.reads(), r.body.querySelectorAll("[data-schedule]").map((node) => node.getAttribute("data-schedule")), note(r.body),
			r.document.activeElement === one(r.body, '[data-action="add"]')], [2, ["s2"], [], true]);
		await press(one(row(r.body, "s2"), '[data-action="delete"]'));
		await press(one(row(r.body, "s2"), '[data-action="confirm-delete"]'));
		deepStrictEqual([r.reads(), r.body.querySelectorAll("[data-schedule]").length, note(r.body)], [3, 0, []]);
	} },
	{ name: "the add button is off at the gateway's limit with a line saying so, on one below it, and off while a form is open; an empty list says it is empty", run: async ({ web, i18n: { t } }) => {
		const full = Array.from({ length: LIMITS.maxSchedules }, (_, at) => schedule({ id: `s${at}`, name: `Run ${at}` }));
		const r = rig(web, { [LIST]: [answer(listing(full)), answer(listing(full.slice(1))), answer(listing())] });
		await r.panel.start();
		const add = () => one(r.body, '[data-action="add"]');
		const lines = () => r.body.querySelectorAll('[data-part="limit"], [data-part="empty"]').map((node) => node.textContent);
		deepStrictEqual([add().disabled, lines()], [true, [t("schedules.limit", { max: LIMITS.maxSchedules })]]);
		await r.panel.reload();
		deepStrictEqual([add().disabled, lines()], [false, []]);
		await press(add());
		strictEqual(add().disabled, true);
		await press(one(r.body, '[data-action="cancel"]'));
		await r.panel.reload();
		deepStrictEqual([add().disabled, lines()], [false, [t("schedules.empty")]]);
	} },
	// Improvement 700: the form blocks the script kind only by the sentence of the list answer (`unsupported.script`).
	{ name: "a gateway sentence reads in the page's language, and anything that is not a sentence in both languages is none", run: ({ i18n }) => {
		try {
			deepStrictEqual([i18n.setLanguage("ko", null), i18n.sentenceOf(NO_SCRIPTS)], [true, NO_SCRIPTS.ko]);
			deepStrictEqual([i18n.setLanguage("en", null), i18n.sentenceOf(NO_SCRIPTS)], [true, NO_SCRIPTS.en]);
			for (const text of [null, undefined, "", NO_SCRIPTS.en, 0, true, [], {}, { en: NO_SCRIPTS.en }, { ko: NO_SCRIPTS.ko }, { en: NO_SCRIPTS.en, ko: "" }, { en: "", ko: NO_SCRIPTS.ko },
				{ en: 1, ko: NO_SCRIPTS.ko }, { en: NO_SCRIPTS.en, ko: null }]) strictEqual(i18n.sentenceOf(text), null, JSON.stringify(text));
		} finally {
			i18n.setLanguage("en", null);
		}
	} },
	{ name: "where the gateway cannot run scripts the script kind is off with its sentence under the select and a new form starts as text; elsewhere the form is as before", run: async ({ web }) => {
		const r = rig(web, { [LIST]: [answer(listing([], { unsupported: { script: NO_SCRIPTS } }))] });
		await r.panel.start();
		await press(one(r.body, '[data-action="add"]'));
		const form = one(r.body, '[data-part="form"]');
		deepStrictEqual(kindOf(form), { value: "text", choices: [["text", false], ["script", true]], note: NO_SCRIPTS.en, describedBy: "schedule-kind-note" });
		// The note is the element the select names: a muted line right under the select's row.
		const note = one(form, '[data-part="kind-note"]');
		deepStrictEqual([note.id, note.className, form.children.indexOf(note) - form.children.indexOf(one(form, '[data-row="contentKind"]'))], ["schedule-kind-note", "update-note", 1]);
		const free = rig(web, { [LIST]: [answer(listing())] });
		await free.panel.start();
		await press(one(free.body, '[data-action="add"]'));
		deepStrictEqual(kindOf(one(free.body, '[data-part="form"]')), { value: "text", choices: [["text", false], ["script", false]], note: null, describedBy: null });
	} },
	{ name: "an existing script schedule still opens for editing where scripts cannot run, keeps its kind and says the sentence", run: async ({ web }) => {
		const r = rig(web, { [LIST]: [answer(listing([schedule()], { unsupported: { script: NO_SCRIPTS } }))] });
		await r.panel.start();
		await press(one(row(r.body, "s1"), '[data-action="edit"]'));
		const form = one(r.body, '[data-part="form"]');
		deepStrictEqual([kindOf(form), field(form, "content").value, one(form, '[data-row="scriptTimeoutS"]').hidden],
			[{ value: "script", choices: [["text", false], ["script", true]], note: NO_SCRIPTS.en, describedBy: "schedule-kind-note" }, VALID.content, false]);
	} },
	{ name: "an open form follows the list: a read without the sentence opens the script kind and keeps what was typed, and a language change says the sentence in the new language", run: async ({ web, i18n }) => {
		const blocked = answer(listing([], { unsupported: { script: NO_SCRIPTS } }));
		const r = rig(web, { [LIST]: [blocked, answer(listing()), blocked] });
		await r.panel.start();
		await press(one(r.body, '[data-action="add"]'));
		const form = one(r.body, '[data-part="form"]');
		field(form, "name").value = "typed before the update";
		// The gateway was updated and no longer sends the sentence: the same form opens the kind, without a reload of the page.
		await r.panel.reload();
		deepStrictEqual([one(r.body, '[data-part="form"]') === form, field(form, "name").value, kindOf(form)],
			[true, "typed before the update", { value: "text", choices: [["text", false], ["script", false]], note: null, describedBy: null }]);
		await r.panel.reload();
		deepStrictEqual([kindOf(form).choices, kindOf(form).note], [[["text", false], ["script", true]], NO_SCRIPTS.en]);
		try {
			i18n.setLanguage("ko", null);
			const again = one(r.body, '[data-part="form"]');
			deepStrictEqual([field(again, "name").value, kindOf(again).note, kindOf(again).choices], ["typed before the update", NO_SCRIPTS.ko, [["text", false], ["script", true]]]);
		} finally {
			i18n.setLanguage("en", null);
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "web/schedules.js", anchor: "function wholeNumber(" },
	{ file: "web/schedules.js", anchor: "function ruleOf(" },
	{ file: "web/schedules.js", anchor: "export function validateForm(" },
	{ file: "web/schedules.js", anchor: "function reasonText(" },
	{ file: "web/schedules.js", anchor: "export function stateText(" },
	{ file: "web/schedules.js", anchor: "function limitParams(" },
	{ file: "web/schedules.js", anchor: "export function errorText(" },
	{ file: "web/schedules.js", anchor: "const send = (method, path, body) =>", lines: 2 },
	{ file: "web/schedules.js", anchor: "const toggle = (schedule) =>" },
	{ file: "web/schedules.js", anchor: "const runNow = (schedule) =>" },
	{ file: "web/schedules.js", anchor: "const remove = (schedule) =>" },
	{ file: "web/schedules.js", anchor: "function askDelete(" },
	{ file: "web/schedules.js", anchor: "async function saveForm(" },
	{ file: "web/schedules.js", anchor: "function confirmBox(" },
	{ file: "web/schedules.js", anchor: "if (s.confirm === schedule.id)", lines: 1 },
	{ file: "web/schedules.js", anchor: 'const sw = head.querySelector(".switch")', lines: 7 },
	{ file: "web/schedules.js", anchor: 'const head = el.querySelector(".schedule-head")', lines: 1 },
	{ file: "web/schedules.js", anchor: "const editing = s.form?.id === schedule.id;", lines: 1 },
	{ file: "web/schedules.js", anchor: "function full(" },
	{ file: "web/schedules.js", anchor: "const showSupport = () => {" },
	{ file: "web/i18n.js", anchor: "export function sentenceOf(" },
];

/** Imports what the guards test from a mutant tree the suite prepared (runGuardsInChild runs it in the child process). */
export const load = async (_src: string, root: string): Promise<Modules> => ({
	i18n: await import(join(root, "web/i18n.js")) as Modules["i18n"],
	web: await import(join(root, "web/schedules.js")) as Modules["web"],
});
