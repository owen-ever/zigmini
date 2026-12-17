import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AGENT_TOOL_CLIENT_HEADER, AGENT_TOOL_NONCE_HEADER, AgentToolClients } from "../../src/agent/tool-permissions.ts";
import { SCHEDULED_RUNS_PATH, ScheduledRunsApi, validateScheduleInput } from "../../src/schedule/api.ts";
import { ScheduledRunLoop } from "../../src/schedule/runs.ts";
import type { ContentInput, ContentResult } from "../../src/schedule/script-runner.ts";
import { Store } from "../../src/store.ts";

/**
 * Improvement 477 todo 7: the settings API for scheduled runs. Real Store, real loop and real web owner check
 * (AgentToolClients); only the content runner, the admission gate and dispatch are fakes the test controls.
 */

const TZ = "Asia/Seoul";
const ORIGIN = "http://127.0.0.1:18765";
const HOST = "127.0.0.1:18765";
const START = Date.parse("2026-12-17T08:00:00+09:00");

const dirs: string[] = [];
const stores: Store[] = [];
afterEach(() => {
	for (const store of stores.splice(0)) store.close();
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface PendingRun {
	readonly input: ContentInput;
	readonly resolve: (result: ContentResult) => void;
}

class Harness {
	readonly dir = mkdtempSync(join(tmpdir(), "zgw-sched-api-"));
	readonly cwd = mkdtempSync(join(tmpdir(), "zgw-sched-api-cwd-"));
	readonly store: Store;
	readonly runs: PendingRun[] = [];
	private readonly runWaiters: ((run: PendingRun) => void)[] = [];
	readonly published: unknown[] = [];
	readonly dispatched: string[] = [];
	readonly clients = new AgentToolClients({ webOrigins: [ORIGIN], generation: "gen-test", currentDevice: () => null, deviceRevision: () => "r" });
	readonly loop: ScheduledRunLoop;
	readonly api: ScheduledRunsApi;
	now = START;
	cookie = "";
	nonce = "";

	constructor() {
		dirs.push(this.dir, this.cwd);
		this.store = new Store(this.dir);
		stores.push(this.store);
		const runContent = (input: ContentInput) => new Promise<ContentResult>((resolve) => {
			const run = { input, resolve };
			this.runs.push(run);
			this.runWaiters.shift()?.(run);
		});
		const publish = (event: unknown) => { this.published.push(event); };
		this.loop = new ScheduledRunLoop({
			store: this.store, timeZone: TZ, sessionDir: "/sessions", slot: "a", clock: () => this.now, runContent,
			admit: (operation) => operation(), dispatch: (workId) => { this.dispatched.push(workId); },
			notify: () => {}, publish,
		});
		this.api = new ScheduledRunsApi({
			store: this.store, loop: this.loop, runContent, timeZone: TZ, defaultCwd: this.cwd, clock: () => this.now, publish,
			owner: (req, trusted) => this.clients.principal(req, { trusted, device: null }),
		});
	}

	/** The web page's owner identity: the HttpOnly cookie and a page nonce, as the browser gets them. */
	async signIn(): Promise<void> {
		const issued = this.clients.issue(new Request(`${ORIGIN}/api/agent-tool-client`, { method: "POST", headers: this.webHeaders() }), { trusted: true, device: null });
		this.cookie = (issued.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
		this.nonce = ((await issued.json()) as { pageNonce: string }).pageNonce;
	}

	/** Resolves with the next content run; subscribe before the request that starts it. */
	nextRun(): Promise<PendingRun> {
		return new Promise((resolve) => { this.runWaiters.push(resolve); });
	}

	private webHeaders(): Record<string, string> {
		return { host: HOST, origin: ORIGIN, [AGENT_TOOL_CLIENT_HEADER]: "1", "content-type": "application/json",
			...(this.cookie ? { cookie: this.cookie } : {}), ...(this.nonce ? { [AGENT_TOOL_NONCE_HEADER]: this.nonce } : {}) };
	}

	async call(method: string, path: string, body?: unknown, options: { trusted?: boolean; owner?: boolean; raw?: boolean } = {}): Promise<{ status: number; body: any }> {
		const headers = options.owner === false ? { host: HOST, origin: ORIGIN, "content-type": "application/json" } : this.webHeaders();
		const sent = body === undefined ? {} : { body: options.raw ? String(body) : JSON.stringify(body) };
		const req = new Request(`${ORIGIN}${SCHEDULED_RUNS_PATH}${path}`, { method, headers, ...sent });
		const response = await this.api.handle(req, new URL(req.url), options.trusted ?? true);
		if (!response) throw new Error(`no route for ${method} ${path}`);
		return { status: response.status, body: await response.json() };
	}

	input(fields: Record<string, unknown> = {}): Record<string, unknown> {
		return { name: "Mail check", rule: { kind: "daily", time: "09:00" }, contentKind: "text", content: "Check the mail", ...fields };
	}
}

async function signedIn(): Promise<Harness> {
	const h = new Harness();
	await h.signIn();
	expect(h.cookie).toStartWith("zigmini_agent_tool=");
	expect(h.nonce).not.toBe("");
	return h;
}

const updates = (h: Harness) => h.published.filter((event) => (event as { type: string }).type === "scheduled-runs.updated").length;

test("create, list, edit, test, run and delete a schedule", async () => {
	const h = await signedIn();
	const created = await h.call("POST", "", h.input({ cwd: "" }));
	expect(created.status).toBe(201);
	const id = created.body.schedule.id as string;
	expect(created.body.schedule).toMatchObject({ name: "Mail check", contentKind: "text", cwd: h.cwd, scriptTimeoutS: 60, workLimitMin: 120, enabled: true, createdBy: "web", revision: 1 });
	expect(updates(h)).toBe(1);

	const listed = await h.call("GET", "");
	expect(listed.status).toBe(200);
	expect(listed.body).toMatchObject({ timeZone: TZ, defaultCwd: h.cwd, runningScripts: 0 });
	expect(listed.body.limits.maxSchedules).toBe(50);
	expect(listed.body.schedules).toHaveLength(1);
	expect(listed.body.schedules[0]).toMatchObject({ id, content: "Check the mail", nextAt: "2026-12-17T00:00:00.000Z", recent: [] });

	const edited = await h.call("PUT", `/${id}`, { ...h.input({ name: "Morning mail", contentKind: "script", content: "printf 'hi\\n'\n" }), expectedRevision: 1 });
	expect(edited.status).toBe(200);
	expect(edited.body.schedule).toMatchObject({ name: "Morning mail", contentKind: "script", revision: 2 });
	expect(updates(h)).toBe(2);

	const started = h.nextRun();
	const testing = h.call("POST", `/${id}/test`);
	expect((await started).input).toMatchObject({ contentKind: "script", content: "printf 'hi\\n'\n", cwd: h.cwd, timeoutS: 60 });
	h.runs[0]?.resolve({ kind: "output", text: "hi\n" });
	const tested = await testing;
	expect(tested.status).toBe(200);
	expect(tested.body).toMatchObject({ kind: "output", text: "hi\n", reason: null, stderrHead: null, findings: [], stderrFindings: [] });
	expect(typeof tested.body.durationMs).toBe("number");
	expect(h.store.recentScheduledOccurrences(id, 5)).toHaveLength(0);
	expect(h.dispatched).toHaveLength(0);

	const ran = await h.call("POST", `/${id}/run`);
	expect(ran).toEqual({ status: 200, body: { claim: "claimed" } });
	const occurrence = h.store.recentScheduledOccurrences(id, 5)[0];
	expect(occurrence).toMatchObject({ source: "manual", dueAt: new Date(START).toISOString(), state: "running" });
	expect(h.runs).toHaveLength(2);
	h.runs[1]?.resolve({ kind: "empty" });
	await h.loop.idle();

	const recent = await h.call("GET", "");
	expect(recent.body.schedules[0].recent[0]).toMatchObject({ source: "manual", state: "skipped_empty" });

	const deleted = await h.call("DELETE", `/${id}`);
	expect(deleted).toEqual({ status: 200, body: { deleted: id } });
	expect((await h.call("GET", "")).body.schedules).toHaveLength(0);
	expect(updates(h)).toBeGreaterThanOrEqual(3);
});

test("a manual run of a once schedule keeps it on", async () => {
	const h = await signedIn();
	const created = await h.call("POST", "", h.input({ rule: { kind: "once", date: "2026-12-18", time: "09:00" } }));
	const id = created.body.schedule.id as string;
	expect((await h.call("POST", `/${id}/run`)).body).toEqual({ claim: "claimed" });
	expect(h.store.getScheduledRun(id)?.enabled).toBe(true);
});

test("a second run while the first is still running answers exists or overlap", async () => {
	const h = await signedIn();
	const id = (await h.call("POST", "", h.input(SCRIPT))).body.schedule.id as string;
	expect((await h.call("POST", `/${id}/run`)).body).toEqual({ claim: "claimed" });
	expect((await h.call("POST", `/${id}/run`)).body).toEqual({ claim: "exists" });
	h.now += 1000;
	expect((await h.call("POST", `/${id}/run`)).body).toEqual({ claim: "overlap" });
	expect(h.runs).toHaveLength(1);
	expect(h.loop.scriptsRunning).toBe(1);
	h.runs[0]?.resolve({ kind: "empty" });
	await h.loop.idle();
	expect(h.loop.scriptsRunning).toBe(0);
});

test("every route answers 403 when the request did not come in on the Mac's web port", async () => {
	const h = await signedIn();
	const id = (await h.call("POST", "", h.input())).body.schedule.id as string;
	const routes: [string, string, unknown?][] = [["GET", ""], ["POST", "", h.input()], ["PUT", `/${id}`, { ...h.input(), expectedRevision: 1 }],
		["DELETE", `/${id}`], ["POST", `/${id}/run`], ["POST", `/${id}/test`]];
	for (const [method, path, body] of routes) {
		const answer = await h.call(method, path, body, { trusted: false });
		expect({ method, path, status: answer.status }).toEqual({ method, path, status: 403 });
	}
	expect(h.store.listScheduledRuns()).toHaveLength(1);
	expect(h.runs).toHaveLength(0);
});

test("a local process without the web cookie and page nonce cannot change schedules", async () => {
	const h = await signedIn();
	const refused = await h.call("POST", "", h.input(), { owner: false });
	expect(refused.status).toBe(403);
	expect(h.store.listScheduledRuns()).toHaveLength(0);
	const id = (await h.call("POST", "", h.input())).body.schedule.id as string;
	for (const [method, path, body] of [["PUT", `/${id}`, { ...h.input({ name: "x" }), expectedRevision: 1 }], ["DELETE", `/${id}`], ["POST", `/${id}/run`], ["POST", `/${id}/test`]] as const) {
		expect((await h.call(method, path, body, { owner: false })).status).toBe(403);
	}
	expect(h.store.getScheduledRun(id)).toMatchObject({ name: "Mail check", revision: 1 });
	expect(h.runs).toHaveLength(0);
	expect((await h.call("GET", "", undefined, { owner: false })).status).toBe(200);
});

test("bad input is refused with the plan's error codes and nothing is saved", async () => {
	const h = await signedIn();
	const cases: [Record<string, unknown>, string][] = [
		[h.input({ rule: { kind: "once", date: "2026-12-17", time: "07:59" } }), "once_in_past"],
		[h.input({ rule: { kind: "daily", time: "9:00" } }), "invalid_rule"],
		[h.input({ cwd: join(h.cwd, "missing") }), "cwd_not_directory"],
		[h.input({ cwd: "relative/dir" }), "cwd_not_directory"],
		[h.input({ name: "  " }), "name_required"],
		[h.input({ name: "n".repeat(81) }), "name_too_long"],
		[h.input({ content: "x".repeat(8001) }), "content_too_long"],
		[h.input({ contentKind: "script", content: "x".repeat(17 * 1024) }), "content_too_long"],
		[h.input({ scriptTimeoutS: 4 }), "invalid_limit"],
		[h.input({ workLimitMin: 1441 }), "invalid_limit"],
		[h.input({ scriptTimeoutS: 6.5 }), "invalid_limit"],
	];
	for (const [input, code] of cases) {
		const answer = await h.call("POST", "", input);
		expect({ code, status: answer.status, error: answer.body.error }).toEqual({ code, status: 400, error: code });
	}
	expect(h.store.listScheduledRuns()).toHaveLength(0);
});

test("a script holding a secret is refused with kinds and counts only", async () => {
	const h = await signedIn();
	const secret = ["gh", "p_", "Zq8RtX2mLk9VwB4nYc7HdJ3fGs6PaE1uKo5T"].join("");
	const answer = await h.call("POST", "", h.input({ contentKind: "script", content: `curl -H 'Authorization: token ${secret}' https://example.com\n` }));
	expect(answer.status).toBe(400);
	expect(answer.body).toEqual({ error: "secret_in_script", findings: [{ kind: "token", count: 1 }] });
	expect(JSON.stringify(answer.body)).not.toContain(secret);
	expect(h.store.listScheduledRuns()).toHaveLength(0);
});

test("an edit from an old revision gets 409 and an unknown id gets 404", async () => {
	const h = await signedIn();
	const id = (await h.call("POST", "", h.input())).body.schedule.id as string;
	expect((await h.call("PUT", `/${id}`, { ...h.input({ name: "One" }), expectedRevision: 1 })).status).toBe(200);
	const stale = await h.call("PUT", `/${id}`, { ...h.input({ name: "Two" }), expectedRevision: 1 });
	expect(stale).toEqual({ status: 409, body: { error: "revision_conflict" } });
	expect(h.store.getScheduledRun(id)?.name).toBe("One");
	for (const [method, path, body] of [["PUT", "/nope", { ...h.input(), expectedRevision: 1 }], ["DELETE", "/nope"], ["POST", "/nope/run"], ["POST", "/nope/test"]] as const) {
		expect(await h.call(method, path, body)).toEqual({ status: 404, body: { error: "not_found" } });
	}
});

test("a second test run of the same schedule while one runs gets 409 test_running", async () => {
	const h = await signedIn();
	const id = (await h.call("POST", "", h.input({ contentKind: "script", content: "sleep 1\n" }))).body.schedule.id as string;
	const firstStarted = h.nextRun();
	const first = h.call("POST", `/${id}/test`);
	await firstStarted;
	expect(await h.call("POST", `/${id}/test`)).toEqual({ status: 409, body: { error: "test_running" } });
	h.runs[0]?.resolve({ kind: "failed", reason: "script_exit:2", stderrHead: "boom" });
	expect((await first).body).toMatchObject({ kind: "failed", text: null, reason: "script_exit:2", stderrHead: "boom" });
	const againStarted = h.nextRun();
	const again = h.call("POST", `/${id}/test`);
	(await againStarted).resolve({ kind: "empty" });
	expect((await again).status).toBe(200);
});

test("validateScheduleInput fills the defaults for todo 8", () => {
	const dir = mkdtempSync(join(tmpdir(), "zgw-sched-api-v-"));
	dirs.push(dir);
	const check = validateScheduleInput({ name: " Daily ", rule: { kind: "weekly", days: [5, 1], time: "07:30" }, contentKind: "script", content: "echo ok" }, START, TZ, { omoCwd: dir });
	expect(check).toEqual({ ok: true, value: { name: "Daily", rule: { kind: "weekly", days: [1, 5], time: "07:30" }, contentKind: "script", content: "echo ok",
		cwd: dir, scriptTimeoutS: 60, workLimitMin: 120, enabled: true } });
});

const SCRIPT = { contentKind: "script", content: "printf 'hi\\n'\n" };

async function scriptSchedules(h: Harness, count: number): Promise<string[]> {
	const ids: string[] = [];
	for (let i = 0; i < count; i++) ids.push((await h.call("POST", "", h.input({ ...SCRIPT, name: `Script ${i}` }))).body.schedule.id as string);
	return ids;
}

test("six script runs and tests asked at once start at most four; the rest get scripts_busy and every slot comes back", async () => {
	const h = await signedIn();
	const ids = await scriptSchedules(h, 6);
	const firstFour = [h.nextRun(), h.nextRun(), h.nextRun(), h.nextRun()];
	const calls = ids.map((id, i) => h.call("POST", `/${id}/${i % 2 === 0 ? "run" : "test"}`));
	await Promise.all(firstFour);
	await Promise.all(calls.filter((_, i) => i % 2 === 0));
	for (const run of h.runs) run.resolve({ kind: "empty" });
	const answers = await Promise.all(calls);
	await h.loop.idle();
	expect(h.runs).toHaveLength(4);
	expect(answers.filter((a) => a.status === 409 && a.body.error === "scripts_busy")).toHaveLength(2);
	expect(answers.filter((a) => a.status === 200)).toHaveLength(4);
	expect(h.loop.scriptsRunning).toBe(0);
	expect((await h.call("GET", "")).body.runningScripts).toBe(0);
});

test("a script test takes one of the four slots; a text test needs none", async () => {
	const h = await signedIn();
	const ids = await scriptSchedules(h, 5);
	const tests = ids.slice(0, 4).map((id) => h.call("POST", `/${id}/test`));
	expect(h.loop.scriptsRunning).toBe(4);
	expect(await h.call("POST", `/${ids[4]}/run`)).toEqual({ status: 409, body: { error: "scripts_busy" } });
	expect(await h.call("POST", `/${ids[4]}/test`)).toEqual({ status: 409, body: { error: "scripts_busy" } });
	const textId = (await h.call("POST", "", h.input({ name: "Text" }))).body.schedule.id as string;
	const textStarted = h.nextRun();
	const textTest = h.call("POST", `/${textId}/test`);
	(await textStarted).resolve({ kind: "output", text: "Check the mail" });
	expect((await textTest).body).toMatchObject({ kind: "output", text: "Check the mail" });
	for (const run of h.runs.slice(0, 4)) run.resolve({ kind: "empty" });
	await Promise.all(tests);
	expect(h.loop.scriptsRunning).toBe(0);
	expect(h.store.recentScheduledOccurrences(ids[4]!, 5)).toHaveLength(0);
});

test("the timer path waits for a free slot while four manual scripts run", async () => {
	const h = await signedIn();
	const ids = await scriptSchedules(h, 5);
	for (const id of ids.slice(0, 4)) expect((await h.call("POST", `/${id}/run`)).body).toEqual({ claim: "claimed" });
	const timerRuns = () => ids.filter((id) => h.store.recentScheduledOccurrences(id, 5).some((o) => o.source === "timer" && o.state === "running")).length;
	h.now = Date.parse("2026-12-17T09:00:00+09:00");
	await h.loop.tick(h.now);
	expect(h.runs).toHaveLength(4);
	expect(timerRuns()).toBe(0);
	for (const run of h.runs) run.resolve({ kind: "empty" });
	await h.loop.idle();
	expect(h.loop.scriptsRunning).toBe(0);
	await h.loop.tick(h.now + 60_000);
	expect(timerRuns()).toBe(4);
	expect(h.loop.scriptsRunning).toBe(4);
	for (const run of h.runs.slice(4)) run.resolve({ kind: "empty" });
	await h.loop.idle();
	await h.loop.tick(h.now + 120_000);
	expect(h.runs).toHaveLength(9);
	expect(h.loop.scriptsRunning).toBe(1);
	h.runs[8]?.resolve({ kind: "empty" });
	await h.loop.idle();
	expect(h.loop.scriptsRunning).toBe(0);
	expect(ids.every((id) => h.store.recentScheduledOccurrences(id, 5).some((o) => o.source === "timer"))).toBe(true);
});

test("a body that is not a JSON object answers 400 invalid_body and saves nothing", async () => {
	const h = await signedIn();
	for (const raw of ["[1,2]", "\"text\"", "42", "null", "not json"]) {
		expect({ raw, answer: await h.call("POST", "", raw, { raw: true }) }).toEqual({ raw, answer: { status: 400, body: { error: "invalid_body" } } });
	}
	expect(h.store.listScheduledRuns()).toHaveLength(0);
	const id = (await h.call("POST", "", h.input())).body.schedule.id as string;
	for (const raw of ["[]", "not json"]) {
		expect(await h.call("PUT", `/${id}`, raw, { raw: true })).toEqual({ status: 400, body: { error: "invalid_body" } });
	}
	expect(h.store.getScheduledRun(id)?.revision).toBe(1);
	expect(validateScheduleInput([], START, TZ, { omoCwd: h.cwd })).toEqual({ ok: false, code: "invalid_body" });
});
