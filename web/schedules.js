// allow: SIZE_OK - one settings section: its rules and the mount that draws them stay in one module, like web/accounts.js.
// Improvement 477 todo 9: the "Scheduled runs" settings section of the web UI, over the gateway's settings API
// (src/schedule/api.ts). The rules are pure functions (what a form may send, how a rule, a run and a refusal read);
// mountScheduledRuns binds them to the page with the document and the fetches app.js hands in, so
// test/unit/scheduled-runs-web.test.ts drives everything without a browser.
import { ask } from "./accounts.js";
import { onLanguageChange, registerStrings, sentenceOf, t } from "./i18n.js";
import strings from "./i18n/schedules.js";
import { keep } from "./motion.js";
import { copyNotice } from "./workid.js";

registerStrings(strings);

// Repeats src/schedule/api.ts, which the page cannot import; the test holds the two equal.
export const SCHEDULED_RUNS_PATH = "/api/settings/scheduled-runs";
/** The weekday boxes in the order they are shown, Monday first; the values are the gateway's (0 = Sunday). */
export const WEEKDAYS = Object.freeze([1, 2, 3, 4, 5, 6, 0]);

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const BLOCKED_BY = "blocked_by:";
const INVALID_REQUEST_CODES = ["invalid_body", "invalid_content_kind", "revision_required"];
const STALE_LIST_CODES = ["revision_conflict", "not_found"];
const TEST_RUNNING = null;
/** The note under the kind select that says what the gateway cannot run; the select's aria-describedby names it. One form is open at a time. */
const KIND_NOTE_ID = "schedule-kind-note";

export function emptyForm(limits) {
	return {
		name: "", contentKind: "text", content: "", cadence: "daily", date: "", days: [], time: "", cwd: "",
		scriptTimeoutS: String(limits.scriptTimeoutS.default), workLimitMin: String(limits.workLimitMin.default),
	};
}

/** A saved schedule as form values. The gateway's default folder reads as an empty field, as it was typed. */
export function formOf(schedule, defaultCwd) {
	const { rule } = schedule;
	return {
		name: schedule.name, contentKind: schedule.contentKind, content: schedule.content, cadence: rule.kind, date: rule.kind === "once" ? rule.date : "",
		days: rule.kind === "weekly" ? [...rule.days] : [], time: rule.time, cwd: schedule.cwd === defaultCwd ? "" : schedule.cwd,
		scriptTimeoutS: String(schedule.scriptTimeoutS), workLimitMin: String(schedule.workLimitMin),
	};
}

function wholeNumber(text, range) {
	const value = Number(text);
	return /^\d+$/.test(text.trim()) && value >= range.min && value <= range.max ? value : null;
}

function ruleOf(form) {
	switch (form.cadence) {
		case "once":
			return { kind: "once", date: form.date, time: form.time };
		case "weekly":
			return { kind: "weekly", days: [...new Set(form.days)].sort((a, b) => a - b), time: form.time };
		default:
			return { kind: "daily", time: form.time };
	}
}

/**
 * The request body of a form, or the first field that cannot be sent, in the order the form shows its fields. A field the
 * form hides (the script limit of a fixed text, the date or weekdays of another cadence) is not checked. A fixed text is
 * measured in characters and a script in UTF-8 bytes, as the gateway measures them.
 */
export function validateForm(form, limits) {
	const refuse = (field, code) => ({ ok: false, field, code });
	const name = form.name.trim();
	if (name === "") return refuse("name", "name_required");
	if (name.length > limits.nameChars) return refuse("name", "name_too_long");
	const script = form.contentKind === "script";
	if (form.content.trim() === "") return refuse("content", "content_required");
	const size = script ? new TextEncoder().encode(form.content).length : form.content.length;
	if (size > (script ? limits.scriptBytes : limits.textChars)) return refuse("content", "content_too_long");
	if (form.cadence === "once" && !DATE.test(form.date)) return refuse("date", "date_required");
	if (form.cadence === "weekly" && form.days.length === 0) return refuse("days", "days_required");
	if (!TIME.test(form.time)) return refuse("time", "time_required");
	const scriptTimeoutS = script ? wholeNumber(form.scriptTimeoutS, limits.scriptTimeoutS) : undefined;
	if (scriptTimeoutS === null) return refuse("scriptTimeoutS", "script_timeout_range");
	const workLimitMin = wholeNumber(form.workLimitMin, limits.workLimitMin);
	if (workLimitMin === null) return refuse("workLimitMin", "work_limit_range");
	return { ok: true, body: { name, rule: ruleOf(form), contentKind: form.contentKind, content: form.content, cwd: form.cwd.trim(), ...(script ? { scriptTimeoutS } : {}), workLimitMin } };
}

/** "Every day at 09:00". A rule kind of a newer gateway shows as it is. */
export function ruleSummary(rule) {
	switch (rule.kind) {
		case "once":
			return t("schedules.rule.once", { date: rule.date, time: rule.time });
		case "daily":
			return t("schedules.rule.daily", { time: rule.time });
		case "weekly":
			return t("schedules.rule.weekly", { days: WEEKDAYS.filter((day) => rule.days.includes(day)).map((day) => t(`schedules.day.${day}`)).join(", "), time: rule.time });
		default:
			return String(rule.kind);
	}
}

/** An instant in the gateway's time zone: the schedules run by that clock, whatever zone the browser is in. */
function whenText(iso, locale, timeZone) {
	return new Date(iso).toLocaleString(locale, { timeZone, month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

export function nextRunText(schedule, locale, timeZone) {
	if (!schedule.enabled) return t("schedules.next.off");
	if (schedule.nextAt === null) return t("schedules.next.none");
	return t("schedules.next.at", { time: whenText(schedule.nextAt, locale, timeZone) });
}

/** A reason code reads as words; what follows its colon (an exit code, a spawn error) is the detail. An unknown code shows as it is. */
function reasonText(reason) {
	if (reason === null) return t("schedules.reason.none");
	const [code, ...detail] = reason.split(":");
	const key = `schedules.reason.${code}`;
	const text = t(key, { detail: detail.join(":") });
	return text === key ? reason : text;
}

export function stateText(occurrence) {
	if (occurrence.state === "failed") return t("schedules.state.failed", { reason: reasonText(occurrence.reason) });
	const key = `schedules.state.${occurrence.state}`;
	const text = t(key);
	return text === key ? occurrence.state : text;
}

function limitParams(limits) {
	if (limits === null) return {};
	return {
		nameMax: limits.nameChars, textMax: limits.textChars, scriptKib: limits.scriptBytes / 1024, scriptMin: limits.scriptTimeoutS.min, scriptMax: limits.scriptTimeoutS.max,
		workMin: limits.workLimitMin.min, workMax: limits.workLimitMin.max, max: limits.maxSchedules, running: limits.maxRunningScripts,
	};
}

/** Secret findings as kinds and counts; the gateway never sends the value. */
function foundText(findings) {
	return findings.map(({ kind, count }) => t("schedules.finding", { kind, count })).join(", ");
}

/** The sentence of a refused or failed request; `limits` is null before the first list was read. */
export function errorText(status, body, limits) {
	if (status === 0) return t("schedules.error.offline");
	const code = typeof body?.error === "string" ? body.error : String(status);
	if (status === 403) return t("schedules.error.forbidden", { code });
	const key = `schedules.error.${INVALID_REQUEST_CODES.includes(code) ? "invalid_request" : code}`;
	const text = t(key, { ...limitParams(limits), code });
	if (text === key) return t("schedules.error.other", { code });
	const findings = code === "secret_in_script" && Array.isArray(body.findings) ? body.findings : [];
	return findings.length === 0 ? text : `${text} ${t("schedules.error.findings", { found: foundText(findings) })}`;
}

export function testView(result) {
	switch (result.kind) {
		case "output":
			return { headline: t("schedules.test.output"), error: false, text: result.text, note: t("schedules.test.outputNote") };
		case "empty":
			return { headline: t("schedules.test.empty"), error: false, text: null, note: t("schedules.test.emptyNote") };
		default: {
			// The gateway withholds a stderr text that looks like it holds a secret and sends its kinds and counts instead.
			const withheld = result.stderrFindings.length > 0;
			const found = withheld ? result.stderrFindings : result.findings;
			const note = found.length === 0 ? null : t(withheld ? "schedules.test.stderrHidden" : "schedules.test.findings", { found: foundText(found) });
			return { headline: t("schedules.state.failed", { reason: reasonText(result.reason) }), error: true, text: result.stderrHead || null, note };
		}
	}
}

/** The id of the unfinished work that made the latest run skip, or null. `recent` is newest first. */
export function blockingWork(schedule) {
	const [latest] = schedule.recent;
	return latest?.state === "skipped_overlap" && latest.reason?.startsWith(BLOCKED_BY) ? latest.reason.slice(BLOCKED_BY.length) : null;
}

/**
 * The settings section. `deps.fetch` reads the list (every trusted caller may); `deps.request` sends a change with the
 * page's owner proof, which the gateway needs for every change.
 */
export function mountScheduledRuns(deps) {
	const doc = deps.document;
	const s = { mode: "idle", listing: null, failure: "", reading: null, form: null, confirm: null, pending: new Set(), results: new Map(), notes: new Map(), recent: new Set() };

	function make(tag, className, text) {
		const node = doc.createElement(tag);
		if (className) node.className = className;
		if (text !== undefined) node.textContent = text;
		return node;
	}

	function part(node, name) {
		node.setAttribute("data-part", name);
		return node;
	}

	function button(action, label, className = "text-btn") {
		const node = make("button", className, label);
		node.type = "button";
		node.setAttribute("data-action", action);
		return node;
	}

	// The list is redrawn on every change. The form lives beside it, so a redraw never takes a field out of the page while
	// the user types in it: an input method would lose the syllable it is composing.
	const view = part(make("div", "schedules-body"), "view");
	const formHost = part(make("div"), "form-host");

	const owner = (node) => node.closest("[data-schedule]")?.getAttribute("data-schedule") ?? null;
	const place = (node) => [owner(node), node.getAttribute("data-action"), node.getAttribute("data-work")].join("\n");
	const control = (id, action) => [...deps.body.querySelectorAll(`[data-action="${action}"]`)].find((node) => owner(node) === id);
	const atPlace = (from) => [...view.querySelectorAll("[data-action]")].find((node) => place(node) === from);
	const find = (id) => s.listing.schedules.find((schedule) => schedule.id === id);
	const refusal = (reply) => errorText(reply.status, reply.body, s.listing?.limits ?? null);
	const itemPath = (id, action = "") => `/${encodeURIComponent(id)}${action}`;
	const send = (method, path, body) => ask(deps.request, `${SCHEDULED_RUNS_PATH}${path}`,
		{ method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });

	function note(id, text, error) {
		s.notes.set(id, { text, error });
	}

	/** The place of the list's control that has the focus, or null while the focus is anywhere else on the page. */
	function focusedPlace() {
		let at = doc.activeElement;
		while (at && at !== view) at = at.parentNode;
		return at === view ? place(doc.activeElement) : null;
	}

	/** After a request: a focus that was lost with its control (the page's body has it) goes to `node`; one the user moved stays. */
	function regain(node) {
		if (doc.activeElement === doc.body) node?.focus();
	}

	/** One request per schedule at a time: its controls are off while it runs, which takes the focus from the pressed one. */
	async function busy(id, run) {
		if (s.pending.has(id)) return;
		const from = focusedPlace();
		s.pending.add(id);
		render();
		try {
			await run();
		} finally {
			s.pending.delete(id);
			render();
			if (from !== null) regain(atPlace(from));
		}
	}

	async function load() {
		if (s.mode === "idle") show("loading");
		const turn = (s.reading = {});
		const reply = await ask(deps.fetch, SCHEDULED_RUNS_PATH, { cache: "no-store" });
		// Only the newest read counts: change events can arrive faster than the answers.
		if (turn !== s.reading) return;
		if (reply.status !== 200) {
			s.failure = refusal(reply);
			return show("failed");
		}
		s.listing = reply.body;
		const ids = new Set(s.listing.schedules.map((schedule) => schedule.id));
		if (s.form !== null && s.form.id !== null && !ids.has(s.form.id)) s.form = null;
		// An open form follows what this answer says the gateway cannot run (improvement 700).
		s.form?.showSupport();
		for (const kept of [s.results, s.notes, s.recent]) for (const id of [...kept.keys()]) if (!ids.has(id)) kept.delete(id);
		show("full");
	}

	async function start() {
		s.notes.clear();
		s.results.clear();
		s.confirm = null;
		await load();
	}

	const toggle = (schedule) => busy(schedule.id, async () => {
		const { name, rule, contentKind, content, cwd, scriptTimeoutS, workLimitMin } = schedule;
		const reply = await send("PUT", itemPath(schedule.id), { expectedRevision: schedule.revision, name, rule, contentKind, content, cwd, scriptTimeoutS, workLimitMin, enabled: !schedule.enabled });
		if (reply.status === 200) s.notes.delete(schedule.id);
		else note(schedule.id, refusal(reply), true);
		if (reply.status === 200 || STALE_LIST_CODES.includes(reply.body?.error)) await load();
	});

	const testRun = (schedule) => busy(schedule.id, async () => {
		s.notes.delete(schedule.id);
		s.results.set(schedule.id, TEST_RUNNING);
		render();
		const reply = await send("POST", itemPath(schedule.id, "/test"));
		if (reply.status === 200) return s.results.set(schedule.id, reply.body);
		s.results.delete(schedule.id);
		note(schedule.id, refusal(reply), true);
	});

	const runNow = (schedule) => busy(schedule.id, async () => {
		const reply = await send("POST", itemPath(schedule.id, "/run"));
		if (reply.status !== 200) return note(schedule.id, refusal(reply), true);
		note(schedule.id, t(`schedules.run.${reply.body.claim}`), reply.body.claim !== "claimed");
		await load();
	});

	// The confirmation stays through the request: a refusal is told under it, and its button is there for another try.
	const remove = (schedule) => busy(schedule.id, async () => {
		const reply = await send("DELETE", itemPath(schedule.id));
		if (reply.status !== 200 && reply.body?.error !== "not_found") return note(schedule.id, refusal(reply), true);
		await load();
		regain(control(null, "add"));
	});

	async function copyWork(id, workId) {
		const ok = await deps.copyWorkId(workId);
		note(id, copyNotice({ id: workId, ok }), !ok);
		render();
	}

	function askDelete(id) {
		s.confirm = id;
		render();
		control(id, "keep")?.focus();
	}

	function toggleRecent(id) {
		if (!s.recent.delete(id)) s.recent.add(id);
		render();
	}

	function openForm(schedule) {
		s.confirm = null;
		s.form = schedule === null ? buildForm(null, emptyForm(s.listing.limits), null) : buildForm(schedule.id, formOf(schedule, s.listing.defaultCwd), schedule.revision);
		render();
		s.form.fields.name.focus();
	}

	function closeForm() {
		const { id } = s.form;
		s.form = null;
		render();
		control(id, id === null ? "add" : "edit")?.focus();
	}

	async function saveForm() {
		const form = s.form;
		if (form.saving) return;
		const { limits } = s.listing;
		for (const field of Object.values(form.fields)) field.removeAttribute("aria-invalid");
		const check = validateForm(form.read(), limits);
		if (!check.ok) {
			form.error.textContent = t(`schedules.error.${check.code}`, limitParams(limits));
			form.fields[check.field].setAttribute("aria-invalid", "true");
			form.fields[check.field].focus();
			return;
		}
		form.error.textContent = "";
		form.saving = true;
		form.save.disabled = true;
		// An edit names the revision the form was opened from, so a change made elsewhere in the meantime is not overwritten unseen.
		const reply = form.id === null ? await send("POST", "", check.body) : await send("PUT", itemPath(form.id), { expectedRevision: form.revision, ...check.body });
		form.saving = false;
		form.save.disabled = false;
		if (reply.status === 200 || reply.status === 201) {
			// Cancel may have closed this form while the request was on its way, and another may be open by now: that one stays.
			const open = s.form === form;
			if (open) s.form = null;
			s.results.delete(form.id);
			await load();
			if (open) regain(control(form.id, form.id === null ? "add" : "edit"));
			return;
		}
		form.error.textContent = refusal(reply);
		if (!STALE_LIST_CODES.includes(reply.body?.error)) return;
		// The list is read again; a schedule that still exists gets its new revision, so the user can check it and save again.
		await load();
		if (s.form === form) form.revision = find(form.id).revision;
	}

	function buildForm(id, values, revision) {
		const { limits, defaultCwd } = s.listing;
		const title = id === null ? t("schedules.add") : t("schedules.form.edit", { name: find(id).name });
		const node = part(make("form", "schedule-form"), "form");
		node.noValidate = true;
		node.setAttribute("aria-label", title);
		const fields = {};
		const rows = {};
		const labelled = (name, field, text) => {
			field.setAttribute("data-field", name);
			const row = make("label", "schedule-field");
			row.setAttribute("data-row", name);
			const label = make("span", "", text);
			row.append(label, field);
			fields[name] = field;
			rows[name] = { row, label };
			return row;
		};
		const input = (type, value, className = "access-input") => {
			const field = make("input", className);
			field.type = type;
			field.value = value;
			return field;
		};
		const choice = (value, text) => {
			const option = make("option", "", text);
			option.value = value;
			return option;
		};
		const select = (value, choices) => {
			const field = make("select", "access-input");
			field.append(...choices);
			field.value = value;
			return field;
		};
		const number = (value, range) => {
			const field = input("number", value);
			field.setAttribute("min", String(range.min));
			field.setAttribute("max", String(range.max));
			return field;
		};
		const name = input("text", values.name);
		name.setAttribute("maxlength", String(limits.nameChars));
		name.setAttribute("autocomplete", "off");
		const content = make("textarea", "pe-textarea");
		content.value = values.content;
		content.rows = 6;
		const contentNote = make("p", "update-note");
		const cwd = input("text", values.cwd);
		cwd.placeholder = defaultCwd;
		cwd.spellcheck = false;
		cwd.setAttribute("autocomplete", "off");
		const dayBoxes = WEEKDAYS.map((day) => {
			const box = input("checkbox", String(day), "");
			box.checked = values.days.includes(day);
			box.setAttribute("data-day", String(day));
			return box;
		});
		const dayRow = make("div", "update-buttons");
		for (const box of dayBoxes) {
			const wrap = make("label", "text-btn schedule-day");
			wrap.append(box, make("span", "", t(`schedules.day.${box.value}`)));
			dayRow.append(wrap);
		}
		const days = make("div", "schedule-field");
		days.setAttribute("data-row", "days");
		days.setAttribute("role", "group");
		days.setAttribute("aria-label", t("schedules.field.days"));
		days.append(make("span", "", t("schedules.field.days")), dayRow);
		const error = part(make("p", "enroll-message error"), "form-error");
		error.setAttribute("role", "alert");
		const save = button("save", t("schedules.save"), "update-run");
		save.type = "submit";
		const cancel = button("cancel", t("schedules.cancel"));
		cancel.onclick = () => closeForm();
		const buttons = make("div", "update-buttons");
		buttons.append(save, cancel);
		const cadences = ["once", "daily", "weekly"].map((cadence) => choice(cadence, t(`schedules.field.cadence.${cadence}`)));
		// Improvement 700: where the gateway cannot run a script, that kind cannot be chosen and the gateway's sentence stands under the
		// select. The list answer decides (`unsupported.script`), so an open form follows each read of the list, also one after an update.
		const scriptChoice = choice("script", t("schedules.field.kind.script"));
		const kindNote = part(make("p", "update-note"), "kind-note");
		kindNote.setAttribute("id", KIND_NOTE_ID);
		const showSupport = () => {
			const reason = sentenceOf(s.listing.unsupported?.script);
			scriptChoice.disabled = reason !== null;
			kindNote.textContent = reason ?? "";
			kindNote.hidden = reason === null;
			if (reason === null) fields.contentKind.removeAttribute("aria-describedby");
			else fields.contentKind.setAttribute("aria-describedby", KIND_NOTE_ID);
		};
		node.append(
			part(make("p", "update-line", title), "form-title"),
			labelled("name", name, t("schedules.field.name")),
			labelled("contentKind", select(values.contentKind, [choice("text", t("schedules.field.kind.text")), scriptChoice]), t("schedules.field.kind")), kindNote,
			labelled("content", content, ""), contentNote,
			labelled("cadence", select(values.cadence, cadences), t("schedules.field.cadence")),
			labelled("date", input("date", values.date), t("schedules.field.date")),
			labelled("time", input("time", values.time), t("schedules.field.time")), days,
			labelled("cwd", cwd, t("schedules.field.cwd")),
			labelled("scriptTimeoutS", number(values.scriptTimeoutS, limits.scriptTimeoutS), t("schedules.field.scriptTimeout", limitParams(limits))),
			labelled("workLimitMin", number(values.workLimitMin, limits.workLimitMin), t("schedules.field.workLimit", limitParams(limits))),
			error, buttons,
		);
		const showUsedFields = () => {
			const script = fields.contentKind.value === "script";
			rows.content.label.textContent = t(script ? "schedules.field.script" : "schedules.field.text");
			contentNote.textContent = t(script ? "schedules.field.scriptNote" : "schedules.field.textNote");
			content.classList.toggle("pe-mono", script);
			content.spellcheck = !script;
			rows.scriptTimeoutS.row.hidden = !script;
			rows.date.row.hidden = fields.cadence.value !== "once";
			days.hidden = fields.cadence.value !== "weekly";
		};
		fields.contentKind.onchange = showUsedFields;
		fields.cadence.onchange = showUsedFields;
		showUsedFields();
		showSupport();
		node.onsubmit = (ev) => {
			ev.preventDefault();
			return saveForm();
		};
		const read = () => ({
			name: name.value, contentKind: fields.contentKind.value, content: content.value, cadence: fields.cadence.value, date: fields.date.value,
			days: dayBoxes.filter((box) => box.checked).map((box) => Number(box.value)), time: fields.time.value, cwd: cwd.value,
			scriptTimeoutS: fields.scriptTimeoutS.value, workLimitMin: fields.workLimitMin.value,
		});
		// A wrong weekday choice is marked and focused at the first box.
		return { id, revision, node, fields: { ...fields, days: dayBoxes[0] }, error, save, read, showSupport, saving: false };
	}

	function confirmBox(schedule) {
		const box = part(make("div", "inbox-dismiss mode-cancel"), "confirm");
		const yes = button("confirm-delete", t("schedules.delete.confirm"), "text-btn danger");
		yes.onclick = () => remove(schedule);
		const keep = button("keep", t("schedules.keep"));
		keep.onclick = () => {
			s.confirm = null;
			render();
			control(schedule.id, "delete")?.focus();
		};
		yes.disabled = s.pending.has(schedule.id);
		keep.disabled = yes.disabled;
		box.append(make("p", "inbox-dismiss-text", t("schedules.delete.text", { name: schedule.name })), yes, keep);
		return box;
	}

	function resultBox(result) {
		const box = part(make("div", "update-ask"), "result");
		box.setAttribute("role", "status");
		if (result === TEST_RUNNING) {
			box.append(make("p", "update-note", t("schedules.test.running")));
			return box;
		}
		const shown = testView(result);
		box.append(make("p", shown.error ? "enroll-message error" : "update-line", shown.headline));
		if (shown.text !== null) box.append(make("pre", "update-ask-text", shown.text));
		if (shown.note !== null) box.append(make("p", "update-note", shown.note));
		return box;
	}

	function recentList(schedule) {
		const list = part(make("ul", "device-list"), "recent");
		if (schedule.recent.length === 0) list.append(make("li", "device-sub", t("schedules.recent.none")));
		for (const run of schedule.recent) {
			const row = make("li", "schedule-record");
			const main = make("div", "device-main");
			main.append(make("span", "device-sub", `${whenText(run.dueAt, deps.locale(), s.listing.timeZone)} \u00b7 ${stateText(run)}`));
			row.append(main);
			if (run.workId !== null) {
				const copy = button("copy-work", t("schedules.recent.copy"));
				copy.setAttribute("data-work", run.workId);
				copy.onclick = () => copyWork(schedule.id, run.workId);
				row.append(copy);
			}
			list.append(row);
		}
		return list;
	}

	/**
	 * One schedule's row. `el` is the row it has on the page, when it has one: the row, its head and its switch stay, so the
	 * switch slides to a new value (web/DESIGN.md 6), and the rest of the row is built anew.
	 */
	function item(schedule, el = make("li", "schedule-item")) {
		el.setAttribute("data-schedule", schedule.id);
		const editing = s.form?.id === schedule.id;
		const waiting = s.pending.has(schedule.id);
		const head = el.querySelector(".schedule-head") ?? make("div", "schedule-head");
		const main = make("div", "device-main");
		main.append(make("span", "device-name", schedule.name),
			make("span", "device-sub", `${ruleSummary(schedule.rule)} \u00b7 ${nextRunText(schedule, deps.locale(), s.listing.timeZone)}`));
		const sw = head.querySelector(".switch") ?? button("toggle", "", "switch");
		sw.setAttribute("role", "switch");
		sw.setAttribute("aria-checked", String(schedule.enabled));
		sw.setAttribute("aria-label", t("schedules.toggle", { name: schedule.name }));
		sw.disabled = waiting || editing;
		sw.onclick = () => toggle(schedule);
		keep(head, [main, sw]);
		const parts = [head];
		const blocker = blockingWork(schedule);
		if (blocker !== null) parts.push(part(make("p", "enroll-message schedule-blocked", t("schedules.blocked", { title: deps.workTitle(blocker) ?? blocker })), "blocked"));
		// The row being edited keeps only its head: its form, below the list, has the Save and Cancel.
		if (editing) {
			keep(el, parts);
			return el;
		}
		const actions = make("div", "update-buttons");
		const action = (name, run) => {
			const node = button(name, t(`schedules.action.${name}`), name === "delete" ? "text-btn danger" : "text-btn");
			node.disabled = waiting;
			node.onclick = run;
			actions.append(node);
			return node;
		};
		action("edit", () => openForm(schedule)).disabled = waiting || s.form !== null;
		action("test", () => testRun(schedule));
		action("run", () => runNow(schedule));
		action("recent", () => toggleRecent(schedule.id)).setAttribute("aria-expanded", String(s.recent.has(schedule.id)));
		action("delete", () => askDelete(schedule.id));
		parts.push(actions);
		if (s.confirm === schedule.id) parts.push(confirmBox(schedule));
		const result = s.results.get(schedule.id);
		if (result !== undefined) parts.push(resultBox(result));
		const noted = s.notes.get(schedule.id);
		if (noted) {
			const line = part(make("p", noted.error ? "enroll-message error" : "enroll-message", noted.text), "item-note");
			line.setAttribute("role", "status");
			parts.push(line);
		}
		if (s.recent.has(schedule.id)) parts.push(recentList(schedule));
		keep(el, parts);
		return el;
	}

	function full() {
		const { schedules, limits, timeZone } = s.listing;
		// The list and the rows of the schedules are the ones on the page, so that a switch in them can slide (item).
		const list = view.querySelector('[data-part="list"]') ?? part(make("ul", "device-list"), "list");
		const shown = new Map([...list.children].map((row) => [row.getAttribute("data-schedule"), row]));
		keep(list, schedules.length === 0 ? [part(make("li", "device-empty", t("schedules.empty")), "empty")] : schedules.map((schedule) => item(schedule, shown.get(schedule.id))));
		const atLimit = schedules.length >= limits.maxSchedules;
		const add = button("add", t("schedules.add"), "update-run");
		add.disabled = atLimit || s.form !== null;
		add.onclick = () => openForm(null);
		const nodes = [part(make("p", "update-note", t("schedules.note", { tz: timeZone })), "note"), list, add];
		if (atLimit) nodes.push(part(make("p", "update-note", t("schedules.limit", { max: limits.maxSchedules })), "limit"));
		return nodes;
	}

	function failed() {
		const line = part(make("p", "enroll-message error", s.failure), "failure");
		line.setAttribute("role", "status");
		const retry = button("retry", t("schedules.retry"));
		retry.onclick = async () => {
			await load();
			regain(control(null, "add"));
		};
		return [line, retry];
	}

	function draw() {
		if (s.mode === "loading") return [part(make("p", "update-note", t("schedules.loading")), "loading")];
		return s.mode === "failed" ? failed() : full();
	}

	function show(mode) {
		s.mode = mode;
		render();
	}

	/**
	 * A redraw builds the list's nodes anew, except the list itself, the rows of the schedules and their switches (item); the
	 * control at the same place gets the focus a replaced one had.
	 */
	function render() {
		if (s.mode === "idle") return;
		if (!view.isConnected) deps.body.replaceChildren(view, formHost);
		const from = focusedPlace();
		keep(view, draw());
		// An open form stays through a list that could not be read: what was typed is still there to save.
		const form = s.form?.node ?? null;
		if (formHost.firstChild !== form) formHost.replaceChildren(...(form === null ? [] : [form]));
		formHost.hidden = form === null;
		if (from !== null) atPlace(from)?.focus();
	}

	// The form's labels were written in the old language: it is built again from what it holds, as the same form, so a save
	// that is on its way still ends on it.
	const unmount = onLanguageChange(() => {
		const form = s.form;
		if (form !== null) {
			Object.assign(form, buildForm(form.id, form.read(), form.revision), { saving: form.saving });
			form.save.disabled = form.saving;
		}
		render();
	});
	return { start, reload: load, unmount };
}
