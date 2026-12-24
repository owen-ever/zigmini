// Diagnostic only (bug 736). The real workflow (DAG) store, journal, scheduler, recovery and shutdown pause of the engine
// source with the gateway's patches; only the task manager and the lifecycle's revival answer are the stand-ins of
// test/fixtures/engine-source-workflow-children.ts. "old" and "new" are two hosts on one state folder. Each host has a store
// of its own that records what it writes, and the run file and the event journal are compared byte for byte as well.
// No model, no network, no engine process.
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { patchedSource } from "../../../../test/fixtures/engine-source.ts";
import { children, type Children, type Loose, ManualClock, PARENT, revivals, type Revivals, within } from "../../../../test/fixtures/engine-source-workflow-children.ts";
import { removeOwnedTemp } from "../../../../test/fixtures/owned-temp.ts";

const ROOT = join(import.meta.dir, "../../../..");
type Fn = (...args: any[]) => any;

const source = await patchedSource(join(ROOT, "src"), ROOT, "omo", "stop-session-work");
const tree = source.tree;
const DAG = "packages/senpi-task/src/dag";
const load = async (path: string, name: string): Promise<Fn> => {
	const value = (await import(join(tree, path)) as Loose)[name];
	if (typeof value !== "function") throw new Error(`engine_source_export_missing:${name}`);
	return value as Fn;
};
const m = {
	createDagFileStore: await load(`${DAG}/store.ts`, "createDagFileStore"),
	createDagManager: await load(`${DAG}/manager.ts`, "createDagManager"),
	createDagScheduler: await load(`${DAG}/scheduler.ts`, "createDagScheduler"),
	createDagRecovery: await load(`${DAG}/recovery.ts`, "createDagRecovery"),
	createDagRunReservations: await load(`${DAG}/run-reservations.ts`, "createDagRunReservations"),
	acquireDagRun: await load(`${DAG}/run-acquisition.ts`, "acquireDagRun"),
	holderProbeOf: await load(`${DAG}/run-lease.ts`, "holderProbeOf"),
	releaseDagRunLease: await load(`${DAG}/run-lease.ts`, "releaseDagRunLease"),
	createShutdownPause: await load("packages/omo-senpi/src/components/task/dag-runtime-shutdown.ts", "createShutdownPause"),
};
const eligibility = (await import(join(tree, `${DAG}/run-acquisition.ts`)) as Loose).dagRunEligibility as Record<string, Fn>;

const OLD = 736_001;
const NEW = 736_002;
const alive = new Set<number>([OLD, NEW]);
const isProcessAlive = (pid: number): boolean => alive.has(pid);
const DEFINITION = {
	key: "takeover-probe", name: "takeover probe",
	nodes: [{ id: "cut", prompt: "first prompt", category: "quick" }, { id: "after", prompt: "then this", category: "quick", dependsOn: ["cut"] }],
};
const settle = async (): Promise<void> => { for (let turn = 0; turn < 3; turn++) await new Promise<void>((resolve) => setImmediate(resolve)); };

interface Write { readonly host: string; readonly phase: string; readonly op: string; readonly what: string }
function world() {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "bug736-source-")));
	const writes: Write[] = [];
	let phase = "run";
	const store = (host: string) => {
		const base = m.createDagFileStore({ project_dir: dir, task: { state_dir: join(dir, "tasks") } }) as Record<string, Fn> & { paths: Record<string, Fn> };
		return {
			...base,
			appendEvent(event: Loose) { base.appendEvent!(event); writes.push({ host, phase, op: "event", what: `${String(event.type)}#${String(event.seq)}` }); },
			writeCheckpoint(runId: string, checkpoint: Loose) { base.writeCheckpoint!(runId, checkpoint); writes.push({ host, phase, op: "run-file", what: `${String(checkpoint.status)}#${String(checkpoint.checkpointSeq)}` }); },
			writeResult(runId: string, nodeId: string, result: string) { writes.push({ host, phase, op: "result", what: nodeId }); return base.writeResult!(runId, nodeId, result); },
			writeKey(record: Loose) { writes.push({ host, phase, op: "key", what: String(record.runKey) }); return base.writeKey!(record); },
		};
	};
	const reader = store("reader");
	const files = (runId: string) => ({ run: readFileSync(reader.paths.run!(runId), "utf8"), events: readFileSync(reader.paths.event!(runId), "utf8") });
	return {
		dir, store,
		phase(name: string) { phase = name; },
		/** What `host` wrote in the phases from `since` on. */
		writes(host: string, since: string) {
			const from = writes.findIndex((write) => write.phase === since);
			return from < 0 ? [] : writes.slice(from).filter((write) => write.host === host).map((write) => `${write.phase}:${write.op}:${write.what}`);
		},
		print(runId: string) {
			const hash = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 12);
			const { run, events } = files(runId);
			return `${hash(run)}/${hash(events)}`;
		},
		state(runId: string) {
			const { run, events } = files(runId);
			const record = JSON.parse(run) as Loose & { nodes: { id: string; state: string; error?: { code: string } }[] };
			const lines = events.trimEnd().split("\n").map((line) => JSON.parse(line) as Loose);
			const last = lines.at(-1)!;
			return {
				status: record.status, lease: record.leaseHolderPid ?? null, previous: record.previousLeaseHolderPid ?? null, seq: record.checkpointSeq,
				nodes: record.nodes.map((node) => [node.id, node.state, node.error?.code].filter(Boolean).join(":")),
				events: lines.length, last: [last.type, last.reason].filter(Boolean).join(":"),
			};
		},
	};
}
type World = ReturnType<typeof world>;

/** The old host as dag-scheduler-registry.ts starts a run: the lease is taken before the scheduler's first admission. */
async function startOld(w: World, kids: Children, clock: ManualClock) {
	const store = w.store("old");
	const reservations = m.createDagRunReservations();
	const manager = m.createDagManager({ store });
	const { snapshot } = await manager.start({ definition: DEFINITION, parentSessionId: PARENT, rootSessionId: PARENT });
	const runId = String(snapshot.runId);
	const timers: (() => void)[] = [];
	const scheduleRetry = (callback: () => void, ms: number) => { timers.push(callback); return clock.schedule(callback, ms); };
	const probe = m.holderProbeOf({ taskManager: kids.manager, hostPid: OLD, isProcessAlive });
	const acquired = m.acquireDagRun(store, runId, { operation: "start", probe, reservations, eligible: eligibility.freshStart!(PARENT) });
	if (acquired.kind !== "acquired") throw new Error(`old host start:${String(acquired.kind)}`);
	const scheduler = m.createDagScheduler({ store, taskManager: kids.manager, reservations, now: clock.now, hostPid: OLD, isProcessAlive, scheduleRetry, initialRecord: acquired.record });
	const running = scheduler.run() as Promise<Loose>;
	acquired.reservation?.release();
	void running.catch(() => {});
	const schedulers = new Map([[runId, { scheduler, running }]]);
	const recovery = m.createDagRecovery({
		store, taskManager: kids.manager, hostPid: OLD, isProcessAlive, isRunHeldInProcess: (id: string) => schedulers.get(id)?.running !== undefined,
		pendingRevivals: revivals().port, reservations,
	});
	/** The session's committed shutdown as dag-runtime.ts wires it (createShutdownPause): retire, then the pause write. */
	const fold = m.createShutdownPause({
		sweeps: { close: async () => {} }, reservations, schedulers, recovery, sessionId: () => PARENT,
		sessionRuns: (sessionId: string) => (manager.list(sessionId) as Loose[]).map((run) => run.runId),
	}) as () => Promise<void>;
	/** What may still run in the old process after the fold: a retry timer whose cancel came too late, and a lease release. */
	const leftovers = async (): Promise<void> => {
		for (const callback of timers) callback();
		while (clock.armed() > 0) clock.fire();
		m.releaseDagRunLease(store, runId, OLD);
		await scheduler.whenIdle();
		await settle();
	};
	return { store, runId, scheduler, fold, leftovers };
}

function newHost(w: World, kids: Children, owed: Revivals) {
	const store = w.store("new");
	const recovery = m.createDagRecovery({
		store, taskManager: kids.manager, hostPid: NEW, isProcessAlive, isRunHeldInProcess: () => false, pendingRevivals: owed.port,
		reservations: m.createDagRunReservations(),
	});
	const installed: (Loose & { settled: Promise<Loose> })[] = [];
	const sweep = async (): Promise<string[]> => {
		const adopt = (run: Loose & { settled: Promise<Loose>; release(): void }) => { installed.push(run); run.release(); };
		const outcomes = await within("the new host's recovery", recovery.installPausedRuns(PARENT, adopt) as Promise<Loose[]>);
		return outcomes.map((outcome) => [outcome.kind, outcome.reason, outcome.holderPid].filter((part) => part !== undefined).join(":"));
	};
	return { sweep, installed };
}

const starts = (kids: Children) => Object.fromEntries(["cut", "after"].map((node) => [node, kids.startsOf(node).length]));

async function probe(name: string, run: (w: World, say: (label: string, value: unknown) => void) => Promise<void>): Promise<void> {
	const w = world();
	const say = (label: string, value: unknown) => console.log(`SOURCE ${name} | ${label} | ${JSON.stringify(value)}`);
	try {
		await run(w, say);
	} catch (error) {
		console.log(`SOURCE ${name} | INCOMPLETE | ${String(error instanceof Error ? error.message : error).replaceAll(process.env.HOME ?? "\0", "~").split("\n")[0]!.slice(0, 240)}`);
	} finally {
		alive.add(OLD);
		const records = readdirSync(w.dir, { recursive: true, encoding: "utf8" }).filter((path) => (path.endsWith(".jsonl") && path.includes("session")) || path.includes("usage"));
		if (records.length > 0) console.log(`SOURCE ${name} | KEPT | ${w.dir.split("/").at(-1)} holds ${records.length} session or usage records`);
		else removeOwnedTemp(w.dir);
	}
}

const series = JSON.parse(readFileSync(join(ROOT, "host/omo-check/source/series.json"), "utf8")) as { omo: string; senpi: string; patches: unknown[] };
console.log(`SOURCE engine | ${JSON.stringify({ omo: series.omo, senpi: series.senpi, patches: series.patches.length, old: OLD, new: NEW })}`);

await probe("retry-timer", async (w, say) => {
	const kids = children({ cut: ["expired", "completed"] });
	const clock = new ManualClock();
	const old = await startOld(w, kids, clock);
	await within("the first backoff", clock.whenScheduled(1));
	say("backoff armed in the old host", { ...w.state(old.runId), armedTimers: clock.armed(), starts: starts(kids) });
	await within("the fold", old.fold());
	w.phase("after-fold");
	const folded = w.print(old.runId);
	say("fold", { ...w.state(old.runId), armedTimers: clock.armed() });
	await old.leftovers();
	say("late retry timer and lease release in the old host", { oldWrites: w.writes("old", "after-fold"), filesUnchanged: folded === w.print(old.runId), starts: starts(kids) });
	const fresh = newHost(w, kids, revivals());
	say("new host's recovery while the old host lives", { outcomes: await fresh.sweep(), ...w.state(old.runId) });
	alive.delete(OLD);
	w.phase("after-old-exit");
	say("new host's recovery after the old host is gone", { outcomes: await fresh.sweep() });
	await within("the end of the run", fresh.installed[0]!.settled);
	await old.leftovers();
	say("end", { ...w.state(old.runId), starts: starts(kids), oldWritesSinceFold: w.writes("old", "after-fold"), newWrites: w.writes("new", "after-fold").length });
});

await probe("late-child", async (w, say) => {
	const kids = children({ cut: ["hang"] });
	const old = await startOld(w, kids, new ManualClock());
	await within("the child's start", kids.whenStarted(1));
	const taskId = kids.starts[0]!.taskId;
	await within("the fold", old.fold());
	w.phase("after-fold");
	const folded = w.print(old.runId);
	say("fold", w.state(old.runId));
	// The child ends in the old process: its own waiter for the child resolves there.
	kids.end(taskId, { status: "completed", final_response: "late" });
	await within("the old host's waiter", (kids.manager as { waitFor(id: string): Promise<unknown> }).waitFor(taskId));
	await old.leftovers();
	say("child ended after the fold, in the old host", { oldWrites: w.writes("old", "after-fold"), filesUnchanged: folded === w.print(old.runId), ...w.state(old.runId) });
	const fresh = newHost(w, kids, revivals());
	say("new host's recovery while the old host lives", { outcomes: await fresh.sweep(), status: w.state(old.runId).status });
	alive.delete(OLD);
	w.phase("after-old-exit");
	say("new host's recovery after the old host is gone", { outcomes: await fresh.sweep() });
	await within("the end of the run", fresh.installed[0]!.settled);
	say("end", { ...w.state(old.runId), starts: starts(kids), oldWritesSinceFold: w.writes("old", "after-fold") });
});

// What a take-over at once would meet: the mark is taken off the run file while the old host lives and still runs the child.
for (const owed of [true, false]) {
	await probe(`takeover-old-alive-${owed ? "revival-owed" : "no-revival"}`, async (w, say) => {
		const kids = children({ cut: ["hang"] });
		const old = await startOld(w, kids, new ManualClock());
		await within("the child's start", kids.whenStarted(1));
		const taskId = kids.starts[0]!.taskId;
		await within("the fold", old.fold());
		w.phase("after-fold");
		const sim = w.store("release-sim");
		sim.withRunLock!(old.runId, () => {
			const { previousLeaseHolderPid: _mark, ...released } = sim.readCheckpoint!(old.runId) as Loose;
			sim.writeCheckpoint(old.runId, released);
		});
		const lifecycle = revivals();
		if (owed) lifecycle.owed.add(taskId);
		const fresh = newHost(w, kids, lifecycle);
		w.phase("takeover");
		say("new host's recovery, old host alive, mark removed", { outcomes: await fresh.sweep(), ...w.state(old.runId), starts: starts(kids) });
		const taken = w.print(old.runId);
		await old.leftovers();
		say("old host's leftovers after the take-over", { oldWrites: w.writes("old", "after-fold"), filesUnchanged: taken === w.print(old.runId) });
		kids.end(taskId, { status: "completed", final_response: "late" });
		lifecycle.owed.delete(taskId);
		lifecycle.pass();
		if (fresh.installed.length > 0) await within("the end of the run", fresh.installed[0]!.settled);
		await old.leftovers();
		say("end", { ...w.state(old.runId), starts: starts(kids), oldWritesSinceFold: w.writes("old", "after-fold") });
	});
}
