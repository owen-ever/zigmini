import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildEngineClone, engineDescription } from "../fixtures/agent-tool-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import type { OmoClient } from "../../src/omo/client.ts";
import { Store, type WorkItem } from "../../src/store.ts";
import { WorkRouter } from "../../src/work.ts";
import { WorkWatcher } from "../../src/work-watch.ts";
import { FAKE_MODEL, FAKE_PROVIDER, type Harness, startHarness } from "./harness.ts";

// Agent isolation todo 18 on the real engine: a work's Stop (cancel, interrupt mode) ends the work only after the engine's receipts
// say every execution the work session owns (its background shell, its command watch, its detached eval cell) stopped, and a
// state read after them shows nothing running or owned. A stop that fails, a lost answer or elapsed time never closes it, a
// late success never reopens it, and another work's executions are never touched.
setDefaultTimeout(240_000);

const MODEL = join(import.meta.dir, "../fixtures/work-stop-model.ts");
let temp = "";
let h: Harness;
let store: Store;
let router: WorkRouter;
let watcher: WorkWatcher;
const changes = new EventEmitter();
const errors: unknown[] = [];
const alerts: string[] = [];
const transitions: { workId: string; status: string; alive: Record<string, boolean> }[] = [];
const dirs = new Map<string, string>();
let dropInterruptAnswers = false;
const mainPath = () => join(h.sessionDir, "t18-main.jsonl");

function pid(file: string): number | null {
	return existsSync(file) ? Number(readFileSync(file, "utf8").trim()) : null;
}
function alive(file: string): boolean {
	const id = pid(file);
	if (id === null) return false;
	try {
		process.kill(id, 0);
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
		throw error;
	}
}
const JOBS = ["bg", "mon", "block"] as const;
const liveness = (dir: string) => Object.fromEntries(JOBS.map((job) => [job, alive(join(dir, `${job}.pid`))]));

/** Records each work's status changes (the router's updates and the watcher's closures) with which of its jobs were alive then. */
function track(): void {
	for (const [id, dir] of dirs) {
		const status = store.getWork(id)?.status;
		if (status === undefined || transitions.filter((t) => t.workId === id).at(-1)?.status === status) continue;
		transitions.push({ workId: id, status, alive: liveness(dir) });
	}
}

function signal(label: string, predicate: () => boolean, ms = 120_000): Promise<void> {
	if (predicate()) return Promise.resolve();
	return new Promise((resolve, reject) => {
		const listener = () => {
			if (!predicate()) return;
			clearTimeout(timer);
			changes.off("change", listener);
			resolve();
		};
		const timer = setTimeout(() => {
			changes.off("change", listener);
			const model = existsSync(h.fakeModelLog) ? readFileSync(h.fakeModelLog, "utf8").split("\n").filter((line) => line.includes("\"t18\"")).slice(-6) : [];
			const works = [...dirs.keys()].map((id) => {
				const work = store.getWork(id);
				return work ? { id: work.title, status: work.status, reason: work.statusReason, verdict: watcher.verdict(work).reason, children: watcher.children(id),
					commands: store["listWorkCommands"](id).map((c) => `${c.kind}:${c.delivery}`), receipts: receiptOf(work) } : null;
			});
			reject(new Error(`todo 18 signal timed out: ${label}; errors ${errors.map(String).join(" | ")}; works ${JSON.stringify(works)}; model ${model.join(" | ")}`));
		}, ms);
		changes.on("change", listener);
	});
}

beforeAll(async () => {
	temp = mkdtempSync(join(tmpdir(), "zgw-t18-work-"));
	const engine = buildEngineClone(temp);
	console.log(`T18_CONTRACT_ENGINE ${engineDescription()}`);
	h = await startHarness({
		modelFixture: MODEL, omoBin: join(engine, "node_modules/.bin/omo"),
		inheritedEnv: { ...process.env, SENPI_CODEMODE_FOREGROUND_SECONDS: "1" },
		omoConfig: { categories: { quick: { model: `${FAKE_PROVIDER}/${FAKE_MODEL}` } } },
		extensions: [join(import.meta.dir, "../fixtures/t18-failing-source.ts")],
		onEvent(event) {
			router?.onEvent(event);
			changes.emit("change");
		},
	});
	store = new Store(join(h.home, "t18-db"));
	watcher = new WorkWatcher(store, {
		requestStatus() {},
		alerted: (work) => { alerts.push(work.id); changes.emit("change"); },
		changed: () => { track(); changes.emit("change"); },
	});
	const omo = h.omo;
	const proxy = new Proxy(omo, {
		get(target, prop) {
			if (prop === "command") return <T>(type: string, params?: Record<string, unknown>): Promise<T> => {
				const sent = target.command<T>(type, params);
				// A lost answer: the engine gets and runs the command; its answer never reaches the gateway.
				return type === "interrupt" && dropInterruptAnswers ? new Promise<T>(() => {}) : sent;
			};
			const value: unknown = Reflect.get(target, prop, target);
			return typeof value === "function" ? value.bind(target) : value;
		},
	}) as OmoClient;
	router = new WorkRouter(store, proxy, {
		sessionDir: h.sessionDir, permissionPreset: "full-access", ackTimeoutMs: 5_000, onPublished() {},
		onUpdate: () => { track(); changes.emit("change"); },
		onError: (error) => { errors.push(error); changes.emit("change"); },
		// Bug 636: the same watcher hooks the gateway wires in src/main.ts.
		...watcher.routerHooks(),
	});
	store.createConversation("main", "main");
	store.setThread("main", mainPath());
	watcher.beginObserving();
	await router.onStatus("ready");
	watcher.resume();
}, 240_000);

afterAll(async () => {
	for (const dir of dirs.values()) {
		for (const job of JOBS) {
			const id = pid(join(dir, `${job}.pid`));
			if (id === null) continue;
			try { process.kill(id, "SIGKILL"); } catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
			}
		}
	}
	await fetch(`${h?.fakeModelUrl}/__control/release`, { method: "POST" }).catch(() => undefined);
	watcher?.stop();
	router?.stop();
	store?.close();
	await h?.stop();
	if (temp) removeOwnedTemp(temp);
}, 240_000);

type Lifecycle = { state?: string; waitingOn?: { background?: { source: string; activeCount: number }[] } };
async function sessionOf(work: WorkItem): Promise<string> {
	const { sessions } = await h.omo.command<{ sessions: { sessionId: string; sessionPath: string; status: string }[] }>("list_sessions", { include_workers: true });
	const found = sessions.find((s) => s.status === "open" && s.sessionPath === work.sessionPath)?.sessionId;
	if (!found) throw new Error(`work_session_missing:${work.id}`);
	return found;
}
async function lifecycleOf(work: WorkItem): Promise<Lifecycle> {
	return (await h.omo.command<{ lifecycle: Lifecycle }>("get_state", { sessionId: await sessionOf(work) })).lifecycle;
}

async function start(label: string, mode: "hold" | "idle" | "block" | "time" | "task"): Promise<WorkItem> {
	const dir = join(h.workDir, label);
	mkdirSync(dir, { recursive: true });
	const { work } = store.createWork({ ownerConv: "main", title: label, goal: label, cwd: h.workDir,
		sessionPath: join(h.sessionDir, `t18-${label}.jsonl`), requestKey: `t18-${label}-start`, sourceSessionPath: mainPath(),
		payload: { instructions: `WSTOP ${mode} ${dir} WSTOP_END` } });
	dirs.set(work.id, dir);
	await router.dispatch(work.id);
	const started = mode === "block" ? ["bg", "mon", "block"] : ["bg", "mon"];
	if (mode === "hold") {
		let entered = false;
		void fetch(`${h.fakeModelUrl}/__control/entered/${label}`).then(() => { entered = true; changes.emit("change"); });
		await signal(`${label} held turn`, () => entered);
	}
	await signal(`${label} jobs live`, () => started.every((job) => alive(join(dir, `${job}.pid`))));
	if (mode === "task") {
		let entered = false;
		void fetch(`${h.fakeModelUrl}/__control/entered/child-${label}`).then(() => { entered = true; changes.emit("change"); });
		await signal(`${label} child task running`, () => entered && watcher.children(work.id) === 1);
	}
	if (mode === "time") await signal(`${label} child task finished and counted`, () => watcher.children(work.id) === 0);
	if (mode !== "hold" && mode !== "task") {
		await signal(`${label} run ended with its background live`, () => store.getWork(work.id)?.status !== "submitted" && watcher.verdict(work).reason !== "active");
		expect((await lifecycleOf(work)).state).toBe("waiting_background");
	}
	return work;
}

async function cancel(work: WorkItem, key: string): Promise<void> {
	store.addWorkCommand(work.id, { kind: "cancel", requestKey: key, sourceSessionPath: mainPath(), payload: { reason: "stop", mode: "interrupt" } });
	await router.dispatch(work.id);
}
const receiptOf = (work: WorkItem) => store["listWorkUpdates"](work.id).filter((u) => u.sourceKey.startsWith("owned-stop:")).map((u) => u.details as {
	stopped: { kind: string; id: string }[]; failed: { kind: string; id: string; reason: string }[] });
const closes = (work: WorkItem) => store["listWorkUpdates"](work.id).filter((u) => u.sourceKey.startsWith("cancel-stopped:")).length;
const cancelled = (work: WorkItem) => transitions.filter((t) => t.workId === work.id && t.status === "cancelled");

test("T18-H Stop of a running work: one cancelled transition, after every owned execution's receipt and a quiet state read", async () => {
	const work = await start("h", "hold");
	const other = await start("a-other", "idle");
	const hSession = await sessionOf(work);
	const fromStop = h.events.length;
	await cancel(work, "t18-h-cancel");
	await signal("h cancelled", () => store.getWork(work.id)?.status === "cancelled");
	const [receipt] = receiptOf(work);
	expect(receipt?.failed).toEqual([]);
	// The running turn's abort already ends that turn's eval cell, so the session Stop may find no live cell; the quiet state read that
	// closed the work shows none is left either way.
	const kinds = receipt?.stopped.map((item) => item.kind) ?? [];
	expect(kinds.filter((kind) => kind === "bash" || kind === "terminal").length).toBeGreaterThanOrEqual(2);
	expect(cancelled(work)).toEqual([{ workId: work.id, status: "cancelled", alive: { bg: false, mon: false, block: false } }]);
	expect(closes(work)).toBe(1);
	expect(store.getWork(work.id)?.statusReason).toBe("cancel_stopped");
	// QA-T18-A: the other work's shell and watch were not touched and it still waits on them.
	expect(liveness(dirs.get(other.id) ?? "")).toMatchObject({ bg: true, mon: true });
	expect((await lifecycleOf(other)).state).toBe("waiting_background");
	console.log(`T18_CONTRACT_EVIDENCE ${JSON.stringify({ case: "H", receipt, transitions: cancelled(work), closes: closes(work), other: liveness(dirs.get(other.id) ?? "") })}`);

	// QA-T18-F late result: a success reported on the cancel command after the close does not reopen the work.
	const command = store["listWorkCommands"](work.id).at(-1);
	store.recordWorkUpdate(work.id, { sourceKey: "t18-late-success", kind: "completed", commandSeq: command?.seq ?? null, summary: "late success", details: {} });
	expect(store.getWork(work.id)?.status).toBe("cancelled");

	// QA-T18-F duplicate Stop: a second Stop of the cancelled work adds no transition and no second close.
	await cancel(work, "t18-h-cancel-again").catch(() => undefined);
	watcher.evaluate();
	expect(cancelled(work)).toHaveLength(1);
	expect(closes(work)).toBe(1);
	await cancel(other, "t18-other-cancel");
	await signal("other cancelled", () => store.getWork(other.id)?.status === "cancelled");
	// Attempt 3 (verifier F-WORKWAKE): the stopped work started no turn after its Stop (nothing was sent to it since).
	expect(h.events.slice(fromStop).filter((e) => e.sessionId === hSession && e.type === "agent_start").length).toBe(0);
});

test("T18-H a later instruct to a stopped work runs: the Stop holds automatic turns, never the controlling instruct", async () => {
	const work = await start("again", "hold");
	const sid = await sessionOf(work);
	const fromStop = h.events.length;
	const turns = () => h.events.slice(fromStop).filter((e) => e.sessionId === sid && e.type === "agent_start").length;
	const ends = () => h.events.slice(fromStop).filter((e) => e.sessionId === sid && e.type === "agent_end").length;
	await cancel(work, "t18-again-cancel");
	await signal("again cancelled", () => store.getWork(work.id)?.status === "cancelled");
	// The engine holds the stopped session's automatic turns after the Stop (one Stop state).
	expect((await lifecycleOf(work)).state).toBe("paused");
	const ran = () => existsSync(h.fakeModelLog) && readFileSync(h.fakeModelLog, "utf8").split("\n").some((line) => line.includes('"t18":"again","mode":"again"'));
	expect(ran()).toBe(false);
	// main's next instruct is the work's owner input: it reaches the model once and the work runs again.
	const next = store.addWorkCommand(work.id, { kind: "instruct", requestKey: "t18-again-next", sourceSessionPath: mainPath(), payload: { instructions: "WSTOP_AGAIN again" } });
	await router.dispatch(work.id);
	await signal("the later instruct reached the model", ran);
	// Attempt 3 (verifier F-WORKWAKE): from the Stop to the end of main's instruct the work session started exactly one turn, the
	// instruct's (the stopped turn's own end is the first agent_end); no exit notice ran a turn of its own, before or after the release.
	await signal("the instruct's turn was seen and every turn started since the Stop ended", () => turns() >= 1 && ends() >= turns() + 1);
	expect(turns()).toBe(1);
	expect(store.getWorkCommand(next.id)?.delivery).toBe("accepted");
	console.log(`T18_CONTRACT_EVIDENCE ${JSON.stringify({ case: "H later instruct", ran: ran(), delivery: store.getWorkCommand(next.id)?.delivery })}`);
});

test("T18-F a stop that cannot end an execution: the work is reported broken and never closes as cancelled", async () => {
	// The eval cell blocks its worker in a synchronous child; the engine's eval stop really ends that child. The injected fixture
	// source (test/fixtures/t18-failing-source.ts) answers with an execution it could not end.
	const work = await start("f-block", "block");
	await cancel(work, "t18-block-cancel");
	await signal("block receipt", () => receiptOf(work).length === 1);
	const [receipt] = receiptOf(work);
	expect(receipt?.stopped.some((item) => item.kind === "eval")).toBe(true);
	expect(alive(join(dirs.get(work.id) ?? "", "block.pid"))).toBe(false);
	expect(receipt?.failed).toEqual([{ kind: "fixture", id: "fixture-holdout", reason: "fixture: this execution survived the stop" }]);
	await signal("block alert", () => alerts.includes(work.id));
	expect(watcher.verdict(store.getWork(work.id) ?? work)).toMatchObject({ state: "broken", reason: "cancel_stop_failed" });
	await router.reconcile(work.id);
	watcher.evaluate();
	expect(store.getWork(work.id)?.status).not.toBe("cancelled");
	expect(closes(work)).toBe(0);
	console.log(`T18_CONTRACT_EVIDENCE ${JSON.stringify({ case: "F failed termination", receipt, verdict: watcher.verdict(store.getWork(work.id) ?? work), alive: liveness(dirs.get(work.id) ?? "") })}`);
});

test("T18-F a lost Stop answer: the engine ran the Stop but without its receipt the watcher never closes the work", async () => {
	const work = await start("f-lost", "idle");
	const dir = dirs.get(work.id) ?? "";
	dropInterruptAnswers = true;
	try {
		await cancel(work, "t18-lost-cancel");
	} finally {
		dropInterruptAnswers = false;
	}
	await signal("engine stopped the jobs", () => !alive(join(dir, "bg.pid")) && !alive(join(dir, "mon.pid")));
	await router.reconcile(work.id);
	watcher.evaluate();
	expect(receiptOf(work)).toEqual([]);
	expect(closes(work)).toBe(0);
	console.log(`T18_CONTRACT_EVIDENCE ${JSON.stringify({ case: "F lost answer", commands: store["listWorkCommands"](work.id).map((c) => `${c.kind}:${c.delivery}`),
		work: { status: store.getWork(work.id)?.status, reason: store.getWork(work.id)?.statusReason }, verdict: watcher.verdict(store.getWork(work.id) ?? work), transitions: transitions.filter((t) => t.workId === work.id) })}`);
	// Any closure (housekeeping's state read after the lost answer) came only after every owned execution had ended. Sending the interrupt
	// marks the work unknown (interrupt_unconfirmed, src/work.ts transmit) while its executions still run, so only closures are checked;
	// work 567c0b80's watcher judges again on every lifecycle state change and so can record that earlier transition.
	for (const transition of transitions.filter((t) => t.workId === work.id && ["cancelled", "failed", "completed"].includes(t.status))) {
		expect(transition.alive).toEqual({ bg: false, mon: false, block: false });
	}
});

test("T18-A elapsed time never confirms a Stop: a work with a known child count closes only after its executions really ended", async () => {
	const work = await start("a-time", "time");
	await cancel(work, "t18-time-cancel");
	await signal("a-time cancelled", () => store.getWork(work.id)?.status === "cancelled");
	expect(cancelled(work)).toEqual([{ workId: work.id, status: "cancelled", alive: { bg: false, mon: false, block: false } }]);
	expect(receiptOf(work)[0]?.failed).toEqual([]);
	console.log(`T18_CONTRACT_EVIDENCE ${JSON.stringify({ case: "A elapsed time", receipt: receiptOf(work)[0], transitions: cancelled(work) })}`);
});

test("T18-H Stop of a work with a running child task: the child is cancelled with a receipt before the work closes", async () => {
	const work = await start("h-task", "task");
	await cancel(work, "t18-task-cancel");
	await signal("h-task cancelled", () => store.getWork(work.id)?.status === "cancelled");
	const [receipt] = receiptOf(work);
	expect(receipt?.failed).toEqual([]);
	expect(receipt?.stopped.map((item) => item.kind)).toContain("task");
	expect(watcher.children(work.id)).toBeNull();
	expect(cancelled(work)).toEqual([{ workId: work.id, status: "cancelled", alive: { bg: false, mon: false, block: false } }]);
	console.log(`T18_CONTRACT_EVIDENCE ${JSON.stringify({ case: "H child task", receipt, transitions: cancelled(work) })}`);
});
