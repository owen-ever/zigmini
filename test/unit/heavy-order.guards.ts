import { expect } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type * as PublisherModule from "../../src/heavy-capacity-publisher.ts";
import type { CapacitySample } from "../../src/heavy-capacity.ts";
import type * as OrderModule from "../../src/heavy-order.ts";
import type * as QueueModule from "../../src/heavy-queue.ts";
import { appendDuration, commandKey, readWorkOrder, writeWorkOrder } from "../../src/heavy-schedule.ts";
import type { HeavyHolder, HeavySnapshot, HeavyWait } from "../../src/heavy-slots.ts";
import { heavySwitchFile } from "../../src/heavy-switch.ts";
import type * as StoreModule from "../../src/store.ts";
import { writeVoiceSetting } from "../../src/voice-setting.ts";
import type * as WorkModule from "../../src/work.ts";
import type * as BridgeModule from "../../host/omo-bridge/task-control.ts";
import type * as CapacityModule from "../../src/heavy-capacity.ts";
import type * as ScheduleModule from "../../src/heavy-schedule.ts";
import { GUARDS as QUEUE_GUARDS } from "./heavy-queue.guards.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Improvement 514 todo 22: main moves a work's heavy commands to the front when the operator asks in chat. Real Store,
// real WorkRouter, real capacity publisher and real slot files in a temp folder; only the engine and the sample are fakes.

export interface Modules {
	readonly work: typeof WorkModule;
	readonly store: typeof StoreModule;
	readonly order: typeof OrderModule;
	readonly queue: typeof QueueModule;
	readonly publisher: typeof PublisherModule;
	readonly bridge: typeof BridgeModule;
	readonly schedule: typeof ScheduleModule;
	readonly capacity: typeof CapacityModule;
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/heavy-order.ts", anchor: "export function orderRequest(" },
	{ file: "src/heavy-order.ts", anchor: "function isEntry(" },
	{ file: "src/heavy-order.ts", anchor: "function parse(" },
	{ file: "src/heavy-order.ts", anchor: "export class HeavyOrder {" },
	{ file: "src/heavy-queue.ts", anchor: "export function heavyQueue(" },
	{ file: "src/work.ts", anchor: 'if (request.operation === "heavy_order") {' },
	{ file: "src/work.ts", anchor: "private liveMainInputs(conv: string): StoredEvent[] {" },
	{ file: "src/work.ts", anchor: "if (error instanceof HeavyOrderError) return", lines: 1 },
	{ file: "host/omo-bridge/task-control.ts", anchor: "for (const { operation, ...tool } of [...SCHEDULE_TOOLS, HEAVY_ORDER_TOOL]) {", lines: 1 },
];

export const NOW = Date.parse("2026-12-22T09:00:00.000Z");
const MAIN = "/sessions/main.jsonl";
const AGENT = "/sessions/agent.jsonl";
const TOKEN = "heavy-order-token";
const G = 1024 ** 3;
const iso = (time: number) => new Date(time).toISOString();

/** 14 cores and 24 GiB with room in every measure; the counters move one interval per call. */
let cpuMs = 0;
function sample(): CapacitySample {
	cpuMs += 15_000 * 14;
	return { logicalCores: 14, cpu: { idleMs: cpuMs * 0.8, totalMs: cpuMs }, memBytes: 24 * G, pressureLevel: 1, availableBytes: 8 * G, swapUsedBytes: 2 * G, diskFreeBytes: 100 * G };
}

export function waiter(pid: number, session: string, extra: Partial<HeavyWait> = {}): HeavyWait {
	return { pid, kind: "test", command: `bun test ${pid}`, startedAt: iso(NOW - 60_000 + pid), session, root: null, ...extra };
}

type Identity = { role: string; conv?: string; workId?: string };
export type Rig = Awaited<ReturnType<typeof open>>;

/** A gateway in miniature: the store in `home`, the slot folder `home/heavy-slots` with the switch on and a published total. */
export async function open(m: Modules, home: string, withOrder = true) {
	const dir = join(home, "heavy-slots");
	mkdirSync(dir, { recursive: true });
	writeVoiceSetting(heavySwitchFile(dir), true);
	const store = new m.store.Store(join(home, "data"));
	if (!store.getConversation("main")) {
		store.createConversation("main", "main");
		store.setThread("main", MAIN);
		store.createConversation("agent-conv", "Agent", "agent-1");
		store.setThread("agent-conv", AGENT);
	}
	const identities = new Map<string, Identity>([[MAIN, { role: "main", conv: "main" }], [AGENT, { role: "main", conv: "agent-conv" }]]);
	const omo = {
		currentStatus: "ready",
		async command(type: string, params: Record<string, unknown> = {}) {
			if (type === "open_session") return { sessionId: `s:${String(params.sessionPath)}` };
			if (type === "list_sessions") return { sessions: [...identities.keys()].map((path) => ({ sessionId: `s:${path}`, sessionPath: path, status: "open" })) };
			if (type === "extension_request" && params.name === "zgw.work_identity") {
				const path = [...identities.keys()].find((p) => `s:${p}` === params.sessionId)!;
				return { ...identities.get(path), sessionPath: path, sessionId: params.sessionId };
			}
			return {};
		},
		send() {},
	};
	const r = { clock: NOW, snapshot: { holders: [], waiting: [], ended: [] } as HeavySnapshot, logs: [] as string[] };
	let order: InstanceType<Modules["order"]["HeavyOrder"]> | null = null;
	const publisher = new m.publisher.HeavyCapacityPublisher({
		dir, sample: async () => sample(), snapshot: () => r.snapshot, works: () => m.publisher.openWorks(store),
		priorities: () => order!.priorities(), now: () => r.clock, log: (line) => r.logs.push(line), platform: "darwin", pid: 4242,
		published: () => {}, every: () => () => {},
	});
	order = new m.order.HeavyOrder({ store, dir, snapshot: () => r.snapshot, publish: () => publisher.publishOrder(), now: () => r.clock, log: (line) => r.logs.push(line) });
	await publisher.tick();
	const router = new m.work.WorkRouter(store, omo as never, { sessionDir: "/sessions", permissionPreset: "read-only", onPublished() {}, onError() {}, ...(withOrder ? { heavyOrder: order } : {}) });
	await router.onStatus("ready");
	let calls = 0;
	let works = 0;
	return Object.assign(r, {
		dir, store, router, publisher, order: order!,
		identity: (path: string, value: Identity) => { identities.set(path, value); },
		/** POST /internal/work as the bridge sends it. */
		call: async (payload: Record<string, unknown>, source = MAIN) => {
			const body = { operation: "heavy_order", payload, sourceSessionPath: source, requestKey: JSON.stringify([source, `call-${++calls}`]) };
			const response = await router.handleHttp(new Request("http://127.0.0.1/internal/work", {
				method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body),
			}), true, TOKEN);
			return { status: response.status, body: await response.json() as Record<string, any> };
		},
		/** An open work of main whose session file has the header id `sess-<n>`. */
		work: (title: string, conv = "main") => {
			const n = ++works;
			const sessionPath = join(home, `work-${n}.jsonl`);
			writeFileSync(sessionPath, `${JSON.stringify({ type: "session", id: `sess-${n}` })}\n`);
			return store.createWork({ ownerConv: conv, title, goal: "goal", cwd: "/work", sessionPath, thinkingLevel: null,
				requestKey: `start-${n}`, sourceSessionPath: conv === "main" ? MAIN : AGENT, payload: { instructions: "i" } }).work;
		},
		end: (workId: string) => {
			const work = store.getWork(workId)!;
			store.recordWorkUpdate(workId, { sourceKey: `end-${workId}`, kind: "completed", commandSeq: work.latestCommandSeq, summary: "done", details: {} });
		},
		/** The operator writes in main's chat: a stored user message and the main input it starts. */
		userTurn: (text = "이 작업 먼저 돌려줘") => {
			const message = store.appendEvent("main", "message.user", { text });
			return { message: message.seq, input: store.appendEvent("main", "main.input", { origin: "user", input_ref: { message_seq: message.seq }, session_path: MAIN, handoff: null }) };
		},
		reportTurn: () => store.appendEvent("main", "main.input", { origin: "work_update", input_ref: { update_ids: ["u-1"], notification_id: "n-1" }, session_path: MAIN, handoff: null }),
		completeTurn: (carried: readonly number[] = []) => store.appendEvent("main", "turn.completed", carried.length ? { pending_input_seqs: carried } : {}),
		stored: () => store.getSetting(m.order.HEAVY_ORDER_SETTING),
		priorities: () => [...readWorkOrder(dir)].map(([pid, entry]) => [pid, entry.priority]),
		close: () => { router.stop(); store.close(); },
	});
}

export async function inHome(m: Modules, body: (r: Rig) => Promise<void>, withOrder = true): Promise<void> {
	const home = mkdtempSync(join(tmpdir(), "zgw-heavy-order-"));
	const r = await open(m, home, withOrder);
	try {
		await body(r);
	} finally {
		r.close();
		rmSync(home, { recursive: true, force: true });
	}
}

/** Two works with one waiter each; B asked for its slot later, so it is second without an adjustment. */
function twoWaiting(r: Rig) {
	const a = r.work("A 작업");
	const b = r.work("B 작업");
	r.snapshot = { holders: [], waiting: [waiter(11, basename(a.sessionPath)), waiter(12, basename(b.sessionPath))], ended: [] };
	return { a, b };
}

const OWN: readonly Guard<Modules>[] = [
	{ name: "guards B: a work id with spaces around it adjusts that work", run: (m) => inHome(m, async (r) => {
		const { b } = twoWaiting(r);
		r.userTurn();
		expect((await r.call({ action: "front", work_id: ` ${b.id} ` })).status).toBe(200);
		expect(JSON.parse(r.stored()!).map((entry: { work: string }) => entry.work)).toEqual([b.id]);
	}) },
	{ name: "guards B: a gateway without the order service answers 503 heavy_order_unavailable", run: (m) => inHome(m, async (r) => {
		const work = r.work("작업");
		r.userTurn();
		expect(await r.call({ action: "front", work_id: work.id })).toEqual({ status: 503, body: { error: "heavy_order_unavailable" } });
	}, false) },
	{ name: "an operator turn stores the entry, publishes the priority and answers with the queue", run: (m) => inHome(m, async (r) => {
		const { a, b } = twoWaiting(r);
		const { message } = r.userTurn();
		const answer = await r.call({ action: "front", work_id: b.id });
		expect(answer.status).toBe(200);
		expect(JSON.parse(r.stored()!)).toEqual([{ work: b.id, messageSeq: message, at: iso(NOW) }]);
		expect(r.priorities()).toEqual([[11, null], [12, 0]]);
		expect(answer.body).toEqual({ action: "front", work_id: b.id, prioritized: true, queue: [
			{ pid: 12, kind: "test", command: "bun test 12", work_id: b.id, title: "B 작업", position: 1, expected_start: iso(NOW), prioritized: true },
			{ pid: 11, kind: "test", command: "bun test 11", work_id: a.id, title: "A 작업", position: 2, expected_start: iso(NOW), prioritized: false },
		] });
		expect(r.logs.filter((line) => line.includes("operator order"))).toEqual([`heavy slots: operator order front work ${b.id} (message ${message})`]);
	}) },
	{ name: "a turn started only by a work report is refused and stores nothing", run: (m) => inHome(m, async (r) => {
		const { b } = twoWaiting(r);
		r.reportTurn();
		expect(await r.call({ action: "front", work_id: b.id })).toEqual({ status: 403, body: { error: "operator_message_required" } });
		r.publisher.publishOrder();
		expect([r.stored(), r.priorities()]).toEqual([null, [[11, null], [12, null]]]);
	}) },
	{ name: "an operator message carried over from a completed turn counts only once main consumed it", run: (m) => inHome(m, async (r) => {
		const { b } = twoWaiting(r);
		const { input } = r.userTurn();
		r.completeTurn([input.seq]);
		r.reportTurn();
		expect(await r.call({ action: "front", work_id: b.id })).toEqual({ status: 403, body: { error: "operator_message_required" } });
		expect(r.stored()).toBeNull();
		r.store.appendEvent("main", "main.input.consumed", { input_seq: input.seq });
		expect((await r.call({ action: "front", work_id: b.id })).status).toBe(200);
	}) },
	{ name: "the later request goes first and a repeated request moves the work back to the front", run: (m) => inHome(m, async (r) => {
		const { a, b } = twoWaiting(r);
		r.userTurn();
		expect((await r.call({ action: "front", work_id: a.id })).status).toBe(200);
		expect((await r.call({ action: "front", work_id: b.id })).status).toBe(200);
		expect([...r.order.priorities()]).toEqual([[b.id, 0], [a.id, 1]]);
		expect(r.priorities()).toEqual([[11, 1], [12, 0]]);
		const again = await r.call({ action: "front", work_id: a.id });
		expect([...r.order.priorities()]).toEqual([[a.id, 0], [b.id, 1]]);
		expect(again.body.queue.map((item: { pid: number; position: number }) => [item.pid, item.position])).toEqual([[11, 1], [12, 2]]);
	}) },
	{ name: "a sub-task's waiter of the adjusted work gets the priority", run: (m) => inHome(m, async (r) => {
		const { a, b } = twoWaiting(r);
		const index = Number(basename(b.sessionPath).match(/\d+/)![0]);
		r.snapshot = { ...r.snapshot, waiting: [...r.snapshot.waiting, waiter(13, "child.jsonl", { root: `sess-${index}` })] };
		r.userTurn();
		const answer = await r.call({ action: "front", work_id: b.id });
		expect(r.priorities()).toEqual([[11, null], [12, 0], [13, 0]]);
		expect(answer.body.queue.map((item: { pid: number; work_id: string; prioritized: boolean }) => [item.pid, item.work_id, item.prioritized]))
			.toEqual([[12, b.id, true], [13, b.id, true], [11, a.id, false]]);
	}) },
	{ name: "the entry of an ended work is gone and the ended work cannot be adjusted", run: (m) => inHome(m, async (r) => {
		const { a, b } = twoWaiting(r);
		r.userTurn();
		await r.call({ action: "front", work_id: a.id });
		await r.call({ action: "front", work_id: b.id });
		r.end(a.id);
		expect([...r.order.priorities()]).toEqual([[b.id, 0]]);
		expect(JSON.parse(r.stored()!).map((entry: { work: string }) => entry.work)).toEqual([b.id]);
		expect(await r.call({ action: "front", work_id: a.id })).toEqual({ status: 404, body: { error: "not_found" } });
	}) },
	{ name: "clear removes the entry and publishes the plain order at once", run: (m) => inHome(m, async (r) => {
		const { b } = twoWaiting(r);
		r.userTurn();
		await r.call({ action: "front", work_id: b.id });
		const cleared = await r.call({ action: "clear", work_id: b.id });
		expect(cleared.status).toBe(200);
		expect([cleared.body.prioritized, JSON.parse(r.stored()!), r.priorities()]).toEqual([false, [], [[11, null], [12, null]]]);
		expect(cleared.body.queue.map((item: { pid: number; position: number; prioritized: boolean }) => [item.pid, item.position, item.prioritized]))
			.toEqual([[11, 1, false], [12, 2, false]]);
	}) },
	{ name: "a work session and a registered agent's conversation are refused", run: (m) => inHome(m, async (r) => {
		const { b } = twoWaiting(r);
		r.identity(b.sessionPath, { role: "work", workId: b.id, conv: "main" });
		r.userTurn();
		expect(await r.call({ action: "front", work_id: b.id }, AGENT)).toEqual({ status: 403, body: { error: "role_forbidden" } });
		expect(await r.call({ action: "front", work_id: b.id }, b.sessionPath)).toEqual({ status: 403, body: { error: "role_forbidden" } });
		expect(r.stored()).toBeNull();
	}) },
	{ name: "an unknown action or a missing work id is 400 and an unknown work is 404, with nothing stored", run: (m) => inHome(m, async (r) => {
		r.userTurn();
		for (const payload of [{ action: "first", work_id: "w" }, { action: "front" }, { action: "clear", work_id: " " }, { work_id: "w" }]) {
			expect(await r.call(payload)).toEqual({ status: 400, body: { error: "invalid_heavy_order" } });
		}
		expect(await r.call({ action: "front", work_id: "no-such-work" })).toEqual({ status: 404, body: { error: "not_found" } });
		expect(r.stored()).toBeNull();
	}) },
	{ name: "with the heavy-slot switch off the call is 409 and nothing is stored", run: (m) => inHome(m, async (r) => {
		const work = r.work("작업");
		writeVoiceSetting(heavySwitchFile(r.dir), false);
		r.userTurn();
		expect(await r.call({ action: "front", work_id: work.id })).toEqual({ status: 409, body: { error: "heavy_slots_off" } });
		expect(r.stored()).toBeNull();
	}) },
	{ name: "a broken settings value reads as no entries and the next request replaces it", run: (m) => inHome(m, async (r) => {
		const work = r.work("작업");
		for (const broken of ["{oops", JSON.stringify({ work: work.id }), JSON.stringify([{ work: work.id, messageSeq: "1", at: "x" }]),
			JSON.stringify([{ work: work.id, messageSeq: 1 }]), JSON.stringify([null])]) {
			r.store.setSetting(m.order.HEAVY_ORDER_SETTING, broken);
			expect([...r.order.priorities()]).toEqual([]);
		}
		const { message } = r.userTurn();
		expect((await r.call({ action: "front", work_id: work.id })).status).toBe(200);
		expect(JSON.parse(r.stored()!)).toEqual([{ work: work.id, messageSeq: message, at: iso(NOW) }]);
	}) },
	{ name: "the tool is registered only for the gateway's own main conversation", run: (m) => {
		const names = (sessionKind: string, sessionContext: Record<string, string>) => {
			const registered: { name: string; parameters: unknown }[] = [];
			m.bridge.default({ sessionKind, sessionContext, rpc: { handle() {}, emit() {} }, events: { on() { return () => {}; } },
				on() {}, registerTool(tool: { name: string; parameters: unknown }) { registered.push(tool); }, appendEntry() {} } as never);
			return registered;
		};
		const main = names("interactive", { zgw_role: "main", zgw_conv: "main" }).find((tool) => tool.name === "zgw_heavy_order");
		expect(main?.parameters).toEqual({ type: "object", additionalProperties: false, required: ["action", "work_id"], properties: {
			action: { type: "string", enum: ["front", "clear"] }, work_id: { type: "string", minLength: 1 },
		} });
		expect(names("interactive", { zgw_role: "main", zgw_conv: "agent-conv" }).map((tool) => tool.name)).not.toContain("zgw_heavy_order");
		expect(names("worker", { zgw_role: "work", zgw_work: "w1" }).map((tool) => tool.name)).not.toContain("zgw_heavy_order");
	} },
	{ name: "the queue view ranks with the operator order and plays the slots forward", run: (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-heavy-queue-"));
		try {
			const command = "bun run test:all";
			for (const at of [1, 2]) appendDuration(dir, { v: 1, kind: "test", key: commandKey(command)!, ms: 30 * 60_000, waitMs: 0, exit: 0, at: iso(NOW - at * 86_400_000) });
			const running: HeavyHolder = { pid: 5, kind: "test", slots: ["test-1", "total-1"], command, startedAt: iso(NOW - 600_000), session: null, root: null, claimedAt: iso(NOW - 600_000), inputChangedAt: null, deadline: null };
			const untold: HeavyHolder = { ...running, pid: 6, kind: "android", slots: ["android-1", "total-2"], command: null };
			const first = waiter(21, "x.jsonl", { command });
			const second = waiter(22, "y.jsonl", { command });
			const third = waiter(23, "z.jsonl", { command });
			writeWorkOrder(dir, new Map([[23, { startedAt: Date.parse(third.startedAt!), createdAt: null, priority: 0 }],
				[22, { startedAt: Date.parse(second.startedAt!) + 1, createdAt: null, priority: 0 }]]));
			const open = m.queue.heavyQueue(dir, { holders: [running], waiting: [first, second, third], ended: [] }, NOW);
			expect(open.total).toBe(2);
			expect([...open.ends]).toEqual([[5, NOW + 20 * 60_000]]);
			expect(open.waiting.map((item) => [item.wait.pid, item.position, item.expectedStart, item.prioritized])).toEqual([
				[23, 1, NOW, true], [21, 2, NOW + 20 * 60_000, false], [22, 3, NOW + 30 * 60_000, false],
			]);
			expect(open.waiting[1]!.basis).toEqual({ runs: 2 });
			const full = m.queue.heavyQueue(dir, { holders: [running, untold], waiting: [first, second, third], ended: [] }, NOW);
			expect([...full.ends]).toEqual([[5, NOW + 20 * 60_000], [6, null]]);
			expect(full.waiting.map((item) => [item.wait.pid, item.expectedStart])).toEqual([[23, NOW + 20 * 60_000], [21, NOW + 50 * 60_000], [22, NOW + 80 * 60_000]]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
];

// The suite also mutates src/heavy-queue.ts: the queue view's own guards run here too (they read the same modules).
export const GUARDS: readonly Guard<Modules>[] = [...OWN, ...QUEUE_GUARDS];

/** Imports the modules the guards test from a mutant tree (runMutant runs it in the child process). */
export const load = async (src: string, root: string): Promise<Modules> => ({
	schedule: await import(join(src, "heavy-schedule.ts")),
	capacity: await import(join(src, "heavy-capacity.ts")),
	work: await import(join(src, "work.ts")),
	store: await import(join(src, "store.ts")),
	order: await import(join(src, "heavy-order.ts")),
	queue: await import(join(src, "heavy-queue.ts")),
	publisher: await import(join(src, "heavy-capacity-publisher.ts")),
	bridge: await import(join(root, "host/omo-bridge/task-control.ts")),
});

/** The bytes of a slot-folder file, or null. */
export function fileText(path: string): string | null {
	try {
		return readFileSync(path, "utf8");
	} catch {
		return null;
	}
}
