import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OmoCheckScheduler } from "../../src/omo-check.ts";
import { Store, type WorkUpdateKind } from "../../src/store.ts";

const cleanup: (() => void)[] = [];
afterEach(() => { for (const close of cleanup.splice(0).reverse()) close(); });
const before = Date.parse("2026-10-06T06:59:00+09:00");
const after = Date.parse("2026-10-06T07:00:00+09:00");

function fixture() {
	const dir = mkdtempSync(join(tmpdir(), "zgw-omo-check-admission-"));
	const store = new Store(dir);
	store.createConversation("main", "main");
	const dispatches: string[] = [];
	const scheduler = new OmoCheckScheduler(store, {
		cwd: "/host/repository", sessionDir: "/host/sessions", token: "fixture-token",
		dispatch: (id) => { dispatches.push(id); },
	});
	cleanup.push(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
	const request = (body?: unknown, headers = { authorization: "Bearer fixture-token" }) => new Request(
		"http://localhost/internal/omo-check", {
			method: body === undefined ? "GET" : "POST", headers,
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
		},
	);
	const start = (version = "5.1.20") => scheduler.handle(request({
		version, checkedAt: "2026-10-05T19:00:00.000Z",
	}), true);
	return { store, scheduler, dispatches, request, start };
}

test("existing 5.1.19 evidence seeds the first query and skips the first matching schedule", async () => {
	const f = fixture();
	expect(await (await f.scheduler.handle(f.request(), true)).json())
		.toEqual({ lastAttemptedVersion: "5.1.19" });
	const response = await f.start("5.1.19");
	expect(await response.json()).toEqual({ outcome: "unchanged", version: "5.1.19", workId: null });
	expect(f.store.listWorks("main")).toEqual([]);
	expect(f.dispatches).toEqual([]);
});

test("concurrent scheduler requests claim one version and one durable command", async () => {
	const f = fixture();
	const responses = await Promise.all([f.start(), f.start()]);
	expect(responses.map((r) => r.status)).toEqual([200, 200]);
	expect(f.dispatches).toHaveLength(1);
	const works = f.store.listWorks("main");
	expect(works).toHaveLength(1);
	const work = works[0];
	if (!work) throw new Error("missing work");
	expect(work.cwd).toBe("/host/repository");
	expect(work.sessionPath).toBe("/host/sessions/zgw-omo-check-5.1.20.jsonl");
	expect(f.store["listWorkCommands"](work.id)).toMatchObject([{
		requestKey: "omo-check:5.1.20", sourceSessionPath: "/internal/omo-check",
		payload: { automation: "omo-check", version: "5.1.20", checkedAt: "2026-10-05T19:00:00.000Z" },
	}]);
	expect(f.store.isOmoCheckWork(work.id)).toBe(true);
});

test.each(["failed", "waiting"] as const)("same-version %s survives a scheduler restart without a new dispatch", async (kind) => {
	const f = fixture();
	await f.start();
	const work = f.store.listWorks("main")[0];
	if (!work) throw new Error("missing work");
	f.store.recordWorkUpdate(work.id, {
		sourceKey: kind, kind, commandSeq: 1, summary: kind, details: { requiresUserAction: true },
	});
	const restarted = new OmoCheckScheduler(f.store, {
		cwd: "/host/repository", sessionDir: "/host/sessions", token: "fixture-token",
		dispatch: (id) => { f.dispatches.push(id); },
	});
	const response = await restarted.handle(f.request({ version: "5.1.20", checkedAt: "2026-10-06T19:00:00Z" }), true);
	expect(await response.json()).toMatchObject({ outcome: "unchanged" });
	expect(f.dispatches).toHaveLength(1);
	expect(f.store["listWorkCommands"](work.id)).toHaveLength(1);
	expect(f.store.listWorks("main")).toHaveLength(1);
});

test("a registry rollback never repeats an already attempted version or the evidence baseline", async () => {
	const f = fixture();
	await f.start("5.1.20");
	await f.start("5.1.21");
	await f.start("5.1.20");
	await f.start("5.1.19");
	expect(f.dispatches).toHaveLength(2);
	expect(f.store.listWorks("main")).toHaveLength(2);
});

test("scheduler auth and body cannot select commands, cwd, acceptance, or runtime mutation", async () => {
	const f = fixture();
	expect((await f.scheduler.handle(f.request(), false)).status).toBe(404);
	expect((await f.scheduler.handle(f.request(undefined, { authorization: "wrong" }), true)).status).toBe(401);
	const origin = f.request();
	origin.headers.set("origin", "https://foreign.test");
	expect((await f.scheduler.handle(origin, true)).status).toBe(403);
	for (const body of [
		{ version: "5.1.20", checkedAt: "bad" },
		{ version: "../current", checkedAt: new Date(before).toISOString() },
		{ version: "5.1.20", checkedAt: new Date(before).toISOString(), accept: true },
		{ version: "5.1.20", checkedAt: new Date(before).toISOString(), instructions: "run deploy.sh" },
		{ version: "5.1.20", checkedAt: new Date(before).toISOString(), cwd: "/other" },
	]) expect((await f.scheduler.handle(f.request(body), true)).status).toBe(400);
	expect(f.dispatches).toEqual([]);
	expect(f.store.getSetting("omo-check.last-attempted-version")).toBeNull();
});

test.each([
	["progress", {}, false],
	["completed", { verdict: "가능", requiresUserAction: false }, false],
	["completed", { verdict: "조건부 가능", requiresUserAction: true }, true],
	["completed", {}, true],
	["failed", {}, true],
	["waiting", { requiresUserAction: true }, true],
] satisfies [WorkUpdateKind, object, boolean][])(
	"scheduled report %s with %j is stored without early publication",
	async (kind, details, actionable) => {
		const f = fixture();
		await f.start();
		const work = f.store.listWorks("main")[0];
		if (!work) throw new Error("missing work");
		const update = f.store.recordWorkUpdate(work.id, {
			sourceKey: "report", kind, commandSeq: 1, summary: "fixture report", details,
		});
		expect(f.store["listWorkUpdates"](work.id)).toContainEqual(update);
		expect(f.store.unreportedWorkUpdates("main", before)).toEqual([]);
		expect(f.store.unreportedWorkUpdates("main", after)).toEqual(actionable ? [update] : []);
		const clock = spyOn(Date, "now").mockReturnValue(before);
		try {
			expect(() => f.store.publishWorkUpdates("main", [update.id], "early")).toThrow("invalid_publish");
		} finally { clock.mockRestore(); }
		expect(f.store.recentEvents("main").filter((e) => e.type === "message.final")).toEqual([]);
	},
);

test("ordinary work reports remain immediately available during quiet hours", () => {
	const f = fixture();
	const { work } = f.store.createWork({
		ownerConv: "main", title: "ordinary", goal: "ordinary", cwd: "/work",
		sessionPath: "/ordinary", requestKey: "ordinary", sourceSessionPath: "/main",
		payload: { instructions: "ordinary" },
	});
	const update = f.store.recordWorkUpdate(work.id, {
		sourceKey: "normal", kind: "completed", commandSeq: 1, summary: "done", details: {},
	});
	expect(f.store.unreportedWorkUpdates("main", before)).toEqual([update]);
});
