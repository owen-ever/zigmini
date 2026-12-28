import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import type { OmoEvent } from "../../src/omo/client.ts";
import { Store } from "../../src/store.ts";
import { writeVoiceSetting } from "../../src/voice-setting.ts";
import { WorkRouter } from "../../src/work.ts";
import { WorkWatcher } from "../../src/work-watch.ts";
import { installedVersions, startHarness, type Harness } from "./harness.ts";

// The real engine, Hub, work router and work watcher; only the model is scripted. Main has an active goal and a work of its own runs. The
// engine's goal feature does not see that work, so it woke main by time alone, again and again, while main could only wait.
/** Time itself is under test: nothing announces that main stays asleep. The engine's first wake by time comes after 10 seconds. */
const WINDOW_MS = 45_000;
/** More model steps than the goal can use in the window. */
const WAKES = 200;
setDefaultTimeout(180_000);

type Step = { readonly name: string; readonly arguments: Readonly<Record<string, unknown>> } | { readonly park: string } | { readonly text: string };
type Entry = { readonly id: string; readonly type: string; readonly customType?: string; readonly timestamp?: string;
	readonly message?: { readonly role?: string; readonly toolName?: string; readonly isError?: boolean; readonly content?: unknown } };

const errors: unknown[] = [];
let h: Harness | undefined;
let db: Store | undefined;
let hub: Hub | undefined;
let router: WorkRouter | undefined;
let watcher: WorkWatcher | undefined;
let endpoint: ReturnType<typeof Bun.serve> | undefined;

beforeAll(async () => {
	const versions = installedVersions();
	console.log(`MAIN_GOAL_ENGINE omo=${versions.omo} senpi=${versions.senpi}`);
	endpoint = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		async fetch(req) {
			if (!router || !h) return new Response("fixture starting", { status: 503 });
			if (new URL(req.url).pathname === "/api/profile") return Response.json({ agentName: "Fixture" });
			return router.handleHttp(req, true, h.token);
		},
	});
	h = await startHarness({
		modelFixture: join(import.meta.dir, "../fixtures/agent-collaboration-gaps-model.ts"),
		workUrl: endpoint.url.origin,
		compactionSettings: { enabled: false, speculativeEnabled: false, idleCompactionEnabled: false },
		onEvent(event) {
			if (!router?.onEvent(event)) void hub?.onEvent(event).catch((error) => errors.push(error));
		},
	});
	const store = new Store(join(h.home, "main-goal-db"));
	db = store;
	const local = new Hub(store, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, {
		cwd: h.workDir, sessionDir: h.sessionDir, permissionPreset: "full-access", sttLanguage: "ko",
	}, () => {});
	hub = local;
	const watch = new WorkWatcher(store, {
		requestStatus: (workId, requestKey, instructions) => { router?.requestStatus(workId, requestKey, instructions); },
		alerted: (work) => { void local.notifyWorkUpdates(work.ownerConv); },
		changed: () => {},
		mainWaits: (convId, works) => local.setMainWaits(convId, works),
	});
	watcher = watch;
	router = new WorkRouter(store, h.omo, {
		sessionDir: h.sessionDir, permissionPreset: "full-access",
		onPublished: (event) => local.publishStored(event),
		onError: (error) => errors.push(error),
		onUpdate(work) {
			watch.schedule();
			void local.notifyWorkUpdates(work.ownerConv);
		},
		...watch.routerHooks(),
		async onHandedOver() {
			watch.evaluate();
			await local.mainWaitsHeard();
		},
	});
	local.attachOmo(h.omo);
	watch.beginObserving();
	await local.onOmoStatus("ready");
	await router.onStatus("ready");
	watch.resume();
}, 180_000);

afterAll(async () => {
	if (h) await fetch(`${h.fakeModelUrl}/__release-all`, { method: "POST", signal: AbortSignal.timeout(10_000) }).catch(() => undefined);
	watcher?.stop();
	router?.stop();
	try {
		await endpoint?.stop(true);
		await h?.stop();
	} finally {
		db?.close();
	}
	console.log("MAIN_GOAL_CLEANUP complete");
}, 120_000);

const control = (path: string, init?: RequestInit) => fetch(`${h!.fakeModelUrl}/${path}`, { ...init, signal: AbortSignal.timeout(60_000) });
const mainSession = async () => {
	const { sessions } = await h!.omo.command<{ sessions: { sessionId: string; sessionPath: string }[] }>("list_sessions", { include_workers: true });
	const found = sessions.find((session) => session.sessionPath === db!.getConversation("main")?.threadId);
	if (!found) throw new Error("main session was not opened");
	return found.sessionId;
};
const mainEntries = async (sessionId: string) => (await h!.omo.command<{ entries: Entry[] }>("get_entries", { sessionId })).entries;

/** The owner writes `phase` to main, which answers with `steps`; every later turn looks at the works and says that it still waits. */
async function ask(phase: string, steps: readonly Step[], works: Readonly<Record<string, readonly Step[]>> = {}): Promise<{ readonly sessionId: string; readonly end: OmoEvent }> {
	const waits: Step[] = Array.from({ length: WAKES }, (_, index): Step[] => [{ name: "zgw_work_list", arguments: {} }, { text: `${phase} still waits, look ${index}` }]).flat();
	expect((await control("__script", { method: "POST", body: JSON.stringify({ [`main:${phase}`]: [...steps, ...waits], ...works }) })).ok).toBe(true);
	const from = h!.events.length;
	await hub!.sendText("main", phase, { channel: "web", adapter: "main-goal" }, "owner");
	const sessionId = await mainSession();
	const end = await h!.waitForEvent(`end of the turn of ${phase}`, (event) => event.sessionId === sessionId && event.type === "agent_end"
		&& h!.events.indexOf(event) >= from, 60_000);
	return { sessionId, end };
}

const startWork = (mark: string): Step => ({ name: "zgw_work_start", arguments: { title: mark, goal: mark, cwd: h!.workDir, instructions: mark } });
const setGoal: Step = { name: "create_goal", arguments: { objective: "Finish what the owner asked for" } };

/**
 * The turns that the goal alone started in main: `inWindow` since this call, `sinceEnd` since the end of the owner's turn. The engine can go on
 * in the same moment in which that turn ends, before this call.
 */
async function wakesByGoal(label: string, sessionId: string, from: OmoEvent): Promise<{ readonly inWindow: number; readonly sinceEnd: number }> {
	const known = new Set((await mainEntries(sessionId)).map((entry) => entry.id));
	const startedAt = Date.now();
	await Bun.sleep(WINDOW_MS);
	const wakes = (await mainEntries(sessionId)).filter((entry) => !known.has(entry.id) && entry.type === "custom_message" && entry.customType === "goal-continuation");
	const after = h!.events.slice(h!.events.indexOf(from) + 1).filter((event) => event.sessionId === sessionId);
	const turns = after.filter((event) => event.type === "agent_start").length;
	// What each of these turns read first: the custom type of the message that started it, or its role.
	const starts = after.flatMap((event, index) => event.type !== "agent_start" ? [] : [after.slice(index).find((next) => next.type === "message_start")?.message as { role?: string; customType?: string } | undefined]);
	console.log(`MAIN_GOAL ${label} window_s=${WINDOW_MS / 1000} goal_wakes=${wakes.length} main_turns=${turns} started_by=${starts.slice(0, 20).map((message) => message?.customType ?? message?.role ?? "nothing").join(",")} ` +
		`at_s=${wakes.slice(0, 20).map((entry) => ((Date.parse(entry.timestamp ?? "") - startedAt) / 1000).toFixed(1)).join(",")} works=${db!.openWorks("main").map((work) => work.status).join(",")}`);
	return { inWindow: wakes.length, sinceEnd: starts.filter((message) => message?.customType === "goal-continuation").length };
}

test("a goal that is left when the owner turns automatic continuation off wakes main no more, and main can still end it", async () => {
	const off = join(h!.home, "gateway-data", "main-goal");
	const set = await ask("Q1GOALOFF", [setGoal, { text: "Goal set" }]);
	writeVoiceSetting(off, false);
	const wakes = await wakesByGoal("switched_off", set.sessionId, set.end);
	const { sessionId } = await ask("Q2GOALEND", [{ name: "update_goal", arguments: { status: "complete" } }, { text: "Goal ended" }]);
	const ended = (await mainEntries(sessionId)).filter((entry) => entry.message?.role === "toolResult" && entry.message.toolName === "update_goal").at(-1);
	console.log(`MAIN_GOAL switched_off update_goal_error=${ended?.message?.isError} answer=${JSON.stringify(ended?.message?.content).slice(0, 160)}`);
	writeVoiceSetting(off, true);
	expect(errors).toEqual([]);
	expect(ended?.message?.isError).toBe(false);
	// The goal went on once right after the turn that set it, before the switch was off.
	expect(wakes.inWindow).toBe(0);
});

test("a goal does not wake main by time while its own work runs", async () => {
	const { sessionId, end } = await ask("Q3GOALWAIT", [setGoal, startWork("QUIETWORK"), { text: "Handed over" }], { "*:QUIETWORK": [{ park: "quiet-work" }] });
	expect((await control("__parked/quiet-work")).ok).toBe(true);
	const wakes = await wakesByGoal("quiet_work", sessionId, end);
	expect(errors).toEqual([]);
	expect(db!.openWorks("main").map((work) => work.status)).toEqual(["running"]);
	expect(wakes.sinceEnd).toBe(0);
});

test("after a progress report main takes one turn, and the goal adds none", async () => {
	const { sessionId, end } = await ask("Q4GOALREPORT", [startWork("REPORTWORK"), { text: "Handed over" }], { "*:REPORTWORK": [
		{ name: "zgw_work_report", arguments: { kind: "progress", command_seq: 1, summary: "Half done", details: {} } }, { park: "report-work" }] });
	expect((await control("__parked/report-work")).ok).toBe(true);
	const wakes = await wakesByGoal("progress_report", sessionId, end);
	expect(errors).toEqual([]);
	expect(db!.openWorks("main").map((work) => work.status)).toEqual(["running", "running"]);
	expect(wakes.sinceEnd).toBe(0);
});
