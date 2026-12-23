import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HeavySlotFolder } from "../../src/work-status.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Bug 653: a work card showed the time a heavy command joined the queue for its slot as the time it started. These guards
// take the whole path of that time: runHeavy (host/heavy-slot.ts) with an injected clock and slot folder, the slot files it
// writes, readHeavySlots, the work-status feed and the web's detail line. The tool is the only writer of the slot files, so
// the guards name no field a fix may add between them. They run unmutated in test/unit/heavy-start.test.ts and against
// seeded mutants in test/mutation/heavy-start.test.ts.

export interface Modules {
	readonly hs: typeof import("../../host/heavy-slot.ts");
	readonly slots: typeof import("../../src/heavy-slots.ts");
	readonly store: typeof import("../../src/store.ts");
	readonly status: typeof import("../../src/work-status.ts");
	readonly ws: typeof import("../../web/workstatus.js");
	readonly i18n: typeof import("../../web/i18n.js");
}

/**
 * The tool and the reader have their own suites (heavy-slot, heavy-slots); this one mutates how the reader works out the
 * claim time and what the card takes from it.
 */
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/heavy-slots.ts", anchor: "return deadline === null ? NO_RUN", lines: 1 },
	{ file: "src/work-status.ts", anchor: "function heavyOf(" },
];

const MIN = 60_000;
const T0 = Date.parse("2026-12-21T00:00:00.000Z");
const WAIT_MIN = 200;
const iso = (at: number) => new Date(at).toISOString();
const ALIVE = () => true;
const TOOL_PID = 4_002;

type Heavy = NonNullable<ReturnType<InstanceType<Modules["status"]["WorkStatusFeed"]>["refresh"]>["items"][number]["heavy"]>;

interface Scene {
	/** The heavy uses on the card of the work that ran the command, read from the slot folder `dir` at `now`. */
	card(dir: string, now: number): Heavy | undefined;
	/** The same card with the queue view of the folder, as src/main.ts connects it. */
	queuedCard(dir: string, now: number): Heavy | undefined;
	/** The heavy uses on the card of another work. */
	otherCard(dir: string, now: number): Heavy | undefined;
	/** The heavy uses on the card when the gateway has no slot source. */
	cardWithoutSource(): Heavy | undefined;
	/**
	 * Runs a real command through runHeavy, started at T0 and held back `waitMin` minutes by another run. Returns a copy of
	 * the slot folder that the command itself made, so it is the folder as it stood while the command ran. `whileWaiting`
	 * sees the live folder halfway through the wait.
	 */
	run(waitMin: number, limitMs?: number, whileWaiting?: (dir: string, now: number) => void): Promise<string>;
}

async function scene(m: Modules, body: (s: Scene) => Promise<void>): Promise<void> {
	const root = mkdtempSync(join(tmpdir(), "zgw-heavy-start-"));
	const store = new m.store.Store(join(root, "data"));
	try {
		if (!store.getConversation("main")) store.createConversation("main", "main");
		const work = (name: string) => store.createWork({
			ownerConv: "main", title: name, goal: name, cwd: root, sessionPath: join(root, `${name}.jsonl`), requestKey: name,
			sourceSessionPath: join(root, "main.jsonl"), payload: { instructions: name },
		}).work;
		const owner = work("owner");
		const other = work("other");
		const judge = { verdict: () => ({ state: "running" as const, reason: "test", since: T0, next: Infinity }), childModels: () => [] };
		const heavyOn = (id: string, source?: () => ReturnType<Modules["slots"]["readHeavySlots"]>, folder?: HeavySlotFolder) => {
			const feed = new m.status.WorkStatusFeed(store, { activity: () => ({ main: false, works: 0, state: "idle", rev: 1 }) }, judge, () => {}, source, folder);
			const item = feed.refresh().items.find((candidate) => candidate.id === id);
			ok(item, "the work has its card");
			return item.heavy;
		};
		const from = (dir: string, now: number) => () => m.slots.readHeavySlots(dir, ALIVE, now);
		await body({
			card: (dir, now) => heavyOn(owner.id, from(dir, now)),
			queuedCard: (dir, now) => heavyOn(owner.id, from(dir, now), { dir, now: () => now }),
			otherCard: (dir, now) => heavyOn(other.id, from(dir, now)),
			cardWithoutSource: () => heavyOn(owner.id),
			run: async (waitMin, limitMs, whileWaiting) => {
				const dir = join(root, "slots");
				const seen = join(root, "seen");
				let now = T0;
				const blocker = waitMin > 0 ? m.hs.tryAcquire(dir, "android", 4_001, ALIVE) : null;
				strictEqual(blocker !== null, waitMin > 0);
				let sleeps = 0;
				const status = await m.hs.runHeavy("android", ["/bin/cp", "-R", dir, seen], {
					dir, pid: TOOL_PID, alive: ALIVE, now: () => now, notice: () => {}, env: { PI_SESSION_FILE: owner.sessionPath },
					...(limitMs === undefined ? {} : { limitMs }),
					sleep: async () => {
						sleeps++;
						now += (waitMin / 2) * MIN;
						if (sleeps === 1) whileWaiting?.(dir, now);
						else blocker?.release();
						if (sleeps > 2) throw new Error("the command did not start after the slot was released");
					},
				});
				strictEqual(status, 0, "the command copied the slot folder");
				strictEqual(sleeps, waitMin > 0 ? 2 : 0);
				strictEqual(now, T0 + waitMin * MIN);
				return seen;
			},
		});
	} finally {
		store.close();
		rmSync(root, { recursive: true, force: true });
	}
}

/** The one held use of a card; the card waits for nothing. */
function held(heavy: Heavy | undefined): Heavy["holding"][number] {
	ok(heavy, "the card shows its heavy use");
	deepStrictEqual(heavy.waiting, []);
	strictEqual(heavy.holding.length, 1);
	const [use] = heavy.holding;
	ok(use);
	strictEqual(use.kind, "android");
	deepStrictEqual(use.slots, ["android-1", "total-1"]);
	return use;
}

/** The web's line for a held use that says `when`, or no time at all for null. */
const holdingLine = (m: Modules, use: Heavy["holding"][number], when: string | null) =>
	m.i18n.t("workstatus.heavy.holding", { detail: ["android-1, total-1", use.command, when].filter(Boolean).join(" · ") });

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a run that waited 200 minutes shows the time it began, with the limit of its kind or its own", run: async (m) => {
		for (const limitMs of [undefined, 45 * MIN]) await scene(m, async (s) => {
			const dir = await s.run(WAIT_MIN, limitMs);
			const began = T0 + WAIT_MIN * MIN;
			strictEqual(held(s.card(dir, began + MIN)).startedAt, iso(began), "the card's start time is when the command began");
		});
	} },
	{ name: "the web says 1 minute ago for a run that waited 200 minutes and began 1 minute ago", run: (m) => scene(m, async (s) => {
		const dir = await s.run(WAIT_MIN);
		const now = T0 + (WAIT_MIN + 1) * MIN;
		const heavy = s.card(dir, now);
		deepStrictEqual(m.ws.heavyLines(heavy, now), [holdingLine(m, held(heavy), m.i18n.t("workstatus.time.minutes", { count: 1 }))]);
	}) },
	{ name: "a holder without a readable run record shows no start time", run: (m) => scene(m, async (s) => {
		// An older copy of the tool writes no run.json. Its info.json has only the time it joined the queue, and nothing says
		// whether it waited, so the gateway does not know when the command began.
		const dir = await s.run(WAIT_MIN);
		const now = T0 + (WAIT_MIN + 1) * MIN;
		strictEqual("expectedEndAt" in held(s.queuedCard(dir, now)), true, "a run with a known start says when it is expected to end, or that this is not known");
		for (const [label, text] of [["missing", null], ["half-written", '{"v":1,"limitMs":18']] as const) {
			const old = `${dir}-${label}`;
			cpSync(dir, old, { recursive: true });
			for (const slot of ["android-1", "total-1"]) {
				const file = join(old, slot, "run.json");
				rmSync(file);
				if (text !== null) writeFileSync(file, text);
			}
			const heavy = s.card(old, now);
			const use = held(heavy);
			strictEqual(use.startedAt, null, `run.json ${label}: the card has no start time`);
			strictEqual("expectedEndAt" in held(s.queuedCard(old, now)), false, `run.json ${label}: without a start nothing is said about the end`);
			deepStrictEqual(m.ws.heavyLines(heavy, now), [holdingLine(m, use, null)], `run.json ${label}: the line has no time`);
		}
	}) },
	{ name: "a run that did not wait shows the time it was called, as before", run: (m) => scene(m, async (s) => {
		const dir = await s.run(0);
		const now = T0 + MIN;
		const heavy = s.card(dir, now);
		const use = held(heavy);
		strictEqual(use.startedAt, iso(T0));
		deepStrictEqual(m.ws.heavyLines(heavy, now), [holdingLine(m, use, m.i18n.t("workstatus.time.minutes", { count: 1 }))]);
	}) },
	{ name: "a waiting use shows when the wait began", run: (m) => scene(m, async (s) => {
		let checked = false;
		await s.run(WAIT_MIN, undefined, (dir, now) => {
			const heavy = s.card(dir, now);
			ok(heavy, "the card shows the wait");
			deepStrictEqual(heavy.holding, [], "the slot belongs to the other run");
			deepStrictEqual(heavy.waiting.map(({ kind, startedAt }) => ({ kind, startedAt })), [{ kind: "android", startedAt: iso(T0) }]);
			deepStrictEqual(m.ws.heavyLines(heavy, now), [m.i18n.t("workstatus.heavy.waiting", {
				detail: ["android", heavy.waiting[0]?.command, m.i18n.t("workstatus.time.hours", { count: 1 })].join(" · "),
			})]);
			checked = true;
		});
		ok(checked, "the card was read during the wait");
	}) },
	{ name: "a card without a use of its own, or without a slot source, has no heavy field", run: (m) => scene(m, async (s) => {
		const dir = await s.run(0);
		ok(s.card(dir, T0 + MIN));
		strictEqual(s.otherCard(dir, T0 + MIN), undefined);
		strictEqual(s.cardWithoutSource(), undefined);
	}) },
];

export const load = async (src: string, root: string): Promise<Modules> => ({
	hs: await import(join(root, "host/heavy-slot.ts")),
	slots: await import(join(src, "heavy-slots.ts")),
	store: await import(join(src, "store.ts")),
	status: await import(join(src, "work-status.ts")),
	ws: await import(join(root, "web/workstatus.js")),
	i18n: await import(join(root, "web/i18n.js")),
});
