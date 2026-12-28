import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AuditLine } from "../../src/housekeeping/audit.ts";
import type { CleanResult } from "../../src/housekeeping/engine.ts";
import type { BoundCollector } from "../../src/housekeeping/types.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { fakeDeps, ROOTS } from "./gc.guards.ts";

// Mutation guard tests for improvement 683 (src/housekeeping/auto-clean.ts): the switch and period of the automatic clean of
// Cleanup's leftover update files, and the engine rule that an automatic clean never acts on a collector that confirms
// through main. The clock is a parameter: no test waits. Times are literal milliseconds so a mutated constant shows.

export interface Modules {
	readonly autoClean: typeof import("../../src/housekeeping/auto-clean.ts");
	readonly engine: typeof import("../../src/housekeeping/engine.ts");
	readonly registry: typeof import("../../src/housekeeping/registry.ts");
}

const FILE = "src/housekeeping/auto-clean.ts";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FILE, anchor: "export const AUTO_CLEAN_CHOICES", lines: 4 },
	{ file: FILE, anchor: "export const AUTO_CLEAN_DEFAULT", lines: 1 },
	...["function validDays", "function isTime", "export function parseAutoClean", "export function readAutoClean", "export function writeAutoClean",
		"export function nextRunAt", "export function parseAutoCleanUpdate", "export function applyAutoCleanUpdate", "export function autoCleanView",
		"export function createAutoClean"].map((anchor) => ({ file: FILE, anchor })),
	{ file: "src/housekeeping/engine.ts", anchor: "async clean(selection, actor) {" },
];

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const iso = (ms: number) => new Date(ms).toISOString();
const OFF = { enabled: false, days: 7, since: null, lastRunAt: null };
const NO_RESULT: CleanResult = { cleaned: [], failed: [], kept: [], missing: [] };
const URL_PATH = "http://127.0.0.1/api/housekeeping/auto-clean";

function withTemp(run: (file: string) => Promise<void> | void): Promise<void> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-auto-clean-"));
	return Promise.resolve()
		.then(() => run(join(dir, "data", "auto-clean.json")))
		.finally(() => rmSync(dir, { recursive: true, force: true }));
}

function saved(file: string): unknown {
	return JSON.parse(readFileSync(file, "utf8"));
}

interface Rig { readonly calls: { clean: number }; readonly logs: string[]; clock: number; running: boolean; result: () => Promise<CleanResult> }

function rig(m: Modules, file: string, start = NOW) {
	const state: Rig = { calls: { clean: 0 }, logs: [], clock: start, running: false, result: async () => NO_RESULT };
	const make = () => m.autoClean.createAutoClean({
		file, now: () => state.clock, updateRunning: async () => state.running,
		clean: () => { state.calls.clean++; return state.result(); },
		log: (line) => { state.logs.push(line); },
	});
	return { state, make };
}

async function call(api: { handle(req: Request): Promise<Response | null> }, method: string, body?: string, path = URL_PATH): Promise<{ status: number; body: unknown } | null> {
	const res = await api.handle(new Request(path, { method, ...(body === undefined ? {} : { body, headers: { "content-type": "application/json" } }) }));
	return res === null ? null : { status: res.status, body: await res.json() };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "a-missing-or-unreadable-setting-is-off-with-a-seven-day-period", run: (m) => withTemp((file) => {
		deepStrictEqual(m.autoClean.readAutoClean(file), OFF);
		m.autoClean.writeAutoClean(file, { enabled: true, days: 3, since: iso(NOW), lastRunAt: null });
		writeFileSync(file, "not json");
		deepStrictEqual(m.autoClean.readAutoClean(file), OFF);
		deepStrictEqual(m.autoClean.autoCleanView(m.autoClean.readAutoClean(file)), { enabled: false, days: 7, choices: [1, 7, 30], min: 1, max: 365, lastRunAt: null, nextRunAt: null });
	}) },
	{ name: "a-saved-setting-needs-a-boolean-switch-whole-days-1-to-365-and-a-start-when-on", run: (m) => {
		const parse = m.autoClean.parseAutoClean;
		deepStrictEqual(parse({ enabled: true, days: 1, since: iso(NOW), lastRunAt: iso(NOW + DAY) }), { enabled: true, days: 1, since: iso(NOW), lastRunAt: iso(NOW + DAY) });
		deepStrictEqual(parse({ enabled: true, days: 365, since: iso(NOW), lastRunAt: null }), { enabled: true, days: 365, since: iso(NOW), lastRunAt: null });
		deepStrictEqual(parse({ enabled: false, days: 30, since: null, lastRunAt: "not a time" }), { enabled: false, days: 30, since: null, lastRunAt: null });
		for (const bad of [null, [], "x", { enabled: true, days: 0, since: iso(NOW) }, { enabled: true, days: 366, since: iso(NOW) }, { enabled: true, days: 2.5, since: iso(NOW) },
			{ enabled: true, days: "7", since: iso(NOW) }, { enabled: "yes", days: 7, since: iso(NOW) }, { enabled: true, days: 7, since: null }, { enabled: true, days: 7, since: "soon" }]) {
			deepStrictEqual(parse(bad), OFF, JSON.stringify(bad));
		}
	} },
	{ name: "updates-need-a-known-field-a-boolean-switch-or-whole-days-from-1-to-365", run: (m) => {
		const parse = m.autoClean.parseAutoCleanUpdate;
		for (const body of [null, [], "x", {}, { other: 1 }]) strictEqual(parse(body), "setting_required", JSON.stringify(body));
		strictEqual(parse({ enabled: "on" }), "enabled_not_boolean");
		strictEqual(parse({ enabled: true, days: "7" }), "days_not_integer");
		for (const days of [null, "7", 2.5, Number.NaN]) strictEqual(parse({ days }), "days_not_integer", String(days));
		for (const days of [0, -1, 366]) strictEqual(parse({ days }), "days_out_of_range", String(days));
		deepStrictEqual(parse({ days: 1 }), { days: 1 });
		deepStrictEqual(parse({ days: 365 }), { days: 365 });
		deepStrictEqual(parse({ enabled: true }), { enabled: true });
		deepStrictEqual(parse({ enabled: false, days: 30 }), { enabled: false, days: 30 });
	} },
	{ name: "turning-on-starts-the-period-now-turning-off-forgets-it-a-new-period-keeps-both-times", run: (m) => {
		const apply = m.autoClean.applyAutoCleanUpdate;
		deepStrictEqual(apply(OFF, { enabled: true }, NOW), { enabled: true, days: 7, since: iso(NOW), lastRunAt: null });
		const on = { enabled: true, days: 7, since: iso(NOW), lastRunAt: iso(NOW + 7 * DAY) };
		deepStrictEqual(apply(on, { days: 30 }, NOW + 9 * DAY), { ...on, days: 30 });
		deepStrictEqual(apply(on, { enabled: true }, NOW + 9 * DAY), on);
		deepStrictEqual(apply(on, { enabled: false }, NOW + 9 * DAY), { enabled: false, days: 7, since: null, lastRunAt: iso(NOW + 7 * DAY) });
		deepStrictEqual(apply({ ...OFF, days: 30, lastRunAt: iso(NOW) }, { enabled: true }, NOW + DAY), { enabled: true, days: 30, since: iso(NOW + DAY), lastRunAt: iso(NOW) });
	} },
	{ name: "the-next-run-is-one-period-after-the-later-of-the-start-and-the-last-run", run: (m) => {
		const next = m.autoClean.nextRunAt;
		strictEqual(next({ enabled: true, days: 7, since: iso(NOW), lastRunAt: null }), NOW + 7 * DAY);
		strictEqual(next({ enabled: true, days: 1, since: iso(NOW), lastRunAt: iso(NOW + 2 * DAY) }), NOW + 3 * DAY);
		strictEqual(next({ enabled: true, days: 30, since: iso(NOW + 5 * DAY), lastRunAt: iso(NOW) }), NOW + 35 * DAY);
		strictEqual(next({ ...OFF, lastRunAt: iso(NOW) }), null);
		// Off with a start, and on without one, have no next run either.
		strictEqual(next({ enabled: false, days: 7, since: iso(NOW), lastRunAt: null }), null);
		strictEqual(next({ enabled: true, days: 7, since: null, lastRunAt: null }), null);
		deepStrictEqual(m.autoClean.autoCleanView({ enabled: true, days: 30, since: iso(NOW), lastRunAt: iso(NOW + DAY) }),
			{ enabled: true, days: 30, choices: [1, 7, 30], min: 1, max: 365, lastRunAt: iso(NOW + DAY), nextRunAt: iso(NOW + 31 * DAY) });
	} },
	{ name: "a-check-cleans-only-when-on-and-due-never-during-an-update-and-a-restart-keeps-the-period", run: (m) => withTemp(async (file) => {
		const { state, make } = rig(m, file);
		let auto = make();
		strictEqual(await auto.tick(), "off");
		m.autoClean.writeAutoClean(file, { enabled: true, days: 7, since: iso(NOW), lastRunAt: null });
		state.clock = NOW + 7 * DAY - 1;
		strictEqual(await auto.tick(), "not_due");
		state.clock = NOW + 7 * DAY;
		state.running = true;
		strictEqual(await auto.tick(), "update_running");
		strictEqual(state.calls.clean, 0);
		deepStrictEqual(saved(file), { enabled: true, days: 7, since: iso(NOW), lastRunAt: null });
		state.running = false;
		strictEqual(await auto.tick(), "ran");
		strictEqual(state.calls.clean, 1);
		deepStrictEqual(saved(file), { enabled: true, days: 7, since: iso(NOW), lastRunAt: iso(NOW + 7 * DAY) });
		state.clock = NOW + 7 * DAY + 1;
		strictEqual(await auto.tick(), "not_due");
		auto = make();
		state.clock = NOW + 14 * DAY - 1;
		strictEqual(await auto.tick(), "not_due");
		state.clock = NOW + 14 * DAY;
		strictEqual(await auto.tick(), "ran");
		strictEqual(state.calls.clean, 2);
		ok(state.logs.every((line) => line === "auto-clean: 0 cleaned, 0 failed, 0 kept"), state.logs.join("|"));
	}) },
	{ name: "bug-835-two-checks-while-the-update-helper-is-asked-clean-once-and-an-update-frees-the-next-check", run: (m) => withTemp(async (file) => {
		m.autoClean.writeAutoClean(file, { enabled: true, days: 1, since: iso(NOW), lastRunAt: null });
		let cleans = 0, answer = Promise.withResolvers<boolean>();
		const auto = m.autoClean.createAutoClean({ file, now: () => NOW + DAY, updateRunning: () => answer.promise, clean: async () => { cleans++; return NO_RESULT; }, log: () => {} });
		const first = auto.tick();
		strictEqual(await auto.tick(), "busy");
		answer.resolve(true);
		strictEqual(await first, "update_running");
		strictEqual(cleans, 0);
		answer = Promise.withResolvers();
		answer.resolve(false);
		strictEqual(await auto.tick(), "ran");
		strictEqual(cleans, 1);
	}) },
	{ name: "a-run-still-going-makes-a-second-check-wait-and-a-failing-run-waits-a-period-too", run: (m) => withTemp(async (file) => {
		const { state, make } = rig(m, file, NOW + DAY);
		const auto = make();
		m.autoClean.writeAutoClean(file, { enabled: true, days: 1, since: iso(NOW), lastRunAt: null });
		let finish: (result: CleanResult) => void = () => undefined;
		state.result = () => new Promise<CleanResult>((resolve) => { finish = resolve; });
		const first = auto.tick();
		strictEqual(await auto.tick(), "busy");
		m.autoClean.writeAutoClean(file, { enabled: true, days: 30, since: iso(NOW), lastRunAt: null });
		finish({ ...NO_RESULT, cleaned: [{ id: "a", collector: "update-file", target: "/a", reason: "r", ageMs: 1, bytes: 1 }] });
		strictEqual(await first, "ran");
		strictEqual(state.calls.clean, 1);
		deepStrictEqual(saved(file), { enabled: true, days: 30, since: iso(NOW), lastRunAt: iso(NOW + DAY) });
		deepStrictEqual(state.logs, ["auto-clean: 1 cleaned, 0 failed, 0 kept"]);
		state.clock = NOW + 31 * DAY;
		state.result = async () => { throw new Error("boom"); };
		strictEqual(await auto.tick(), "failed");
		deepStrictEqual(saved(file), { enabled: true, days: 30, since: iso(NOW), lastRunAt: iso(NOW + 31 * DAY) });
		strictEqual(state.logs[1], "auto-clean failed: boom");
		state.clock = NOW + 31 * DAY + 1;
		strictEqual(await auto.tick(), "not_due");
		strictEqual(state.calls.clean, 2);
	}) },
	{ name: "the-api-reads-saves-only-valid-changes-and-answers-bad-ones-with-the-limits", run: (m) => withTemp(async (file) => {
		const { state, make } = rig(m, file);
		const auto = make();
		const view = (over: Record<string, unknown>) => ({ enabled: false, days: 7, choices: [1, 7, 30], min: 1, max: 365, lastRunAt: null, nextRunAt: null, ...over });
		deepStrictEqual(await call(auto, "GET"), { status: 200, body: view({}) });
		deepStrictEqual(await call(auto, "PUT", JSON.stringify({ enabled: true })), { status: 200, body: view({ enabled: true, nextRunAt: iso(NOW + 7 * DAY) }) });
		const before = saved(file);
		deepStrictEqual(before, { enabled: true, days: 7, since: iso(NOW), lastRunAt: null });
		deepStrictEqual(await call(auto, "PUT", JSON.stringify({ days: 366 })), { status: 400, body: { error: "days_out_of_range", min: 1, max: 365 } });
		deepStrictEqual(await call(auto, "PUT", JSON.stringify({ days: "7" })), { status: 400, body: { error: "days_not_integer", min: 1, max: 365 } });
		deepStrictEqual(await call(auto, "PUT", JSON.stringify({ enabled: 1 })), { status: 400, body: { error: "enabled_not_boolean", min: 1, max: 365 } });
		deepStrictEqual(await call(auto, "PUT", "x"), { status: 400, body: { error: "setting_required", min: 1, max: 365 } });
		deepStrictEqual(saved(file), before);
		state.clock = NOW + DAY;
		deepStrictEqual(await call(auto, "PUT", JSON.stringify({ days: 30 })), { status: 200, body: view({ enabled: true, days: 30, nextRunAt: iso(NOW + 30 * DAY) }) });
		deepStrictEqual(await call(auto, "GET"), { status: 200, body: view({ enabled: true, days: 30, nextRunAt: iso(NOW + 30 * DAY) }) });
		strictEqual(await call(auto, "POST", "{}"), null);
		strictEqual(await call(auto, "GET", undefined, "http://127.0.0.1/api/housekeeping"), null);
		strictEqual(state.calls.clean, 0);
	}) },
	{ name: "an-automatic-run-trashes-only-leftover-update-files-with-auto-audit-lines", run: (m) => withTemp(async (file) => {
		const update = ROOTS.update;
		const old = (name: string, days: number) => ({ name, type: "file" as const, mtimeMs: NOW - days * DAY });
		const deps = fakeDeps({
			dirs: {
				[update]: [old("prev-1.0.0.tgz", 40), old("prev-1.1.0.tgz", 30), old("prev-1.2.0.tgz", 1), old("target-1.1.0.tgz", 30), old("target-1.2.0.tgz", 1),
					old("update-old.log", 10), old("update-new.log", 1), old("state.json", 1)],
				[ROOTS.backups]: Array.from({ length: 12 }, (_, i) => old(`b${String(i).padStart(2, "0")}.sqlite`, 40 + i)),
			},
			texts: { [join(update, "state.json")]: JSON.stringify({ id: "u1", from: "1.1.0", to: "1.2.0", phase: "done", at: iso(NOW - DAY), result: { ok: true, rolledBack: false } }) },
		});
		const lines: AuditLine[] = [];
		const viaMainActs: string[] = [];
		const viaMain: BoundCollector = {
			name: "via-main", role: "reconcile", triggers: [], confirmation: "operator_via_main", reversibility: "state_reopen",
			find: async () => [{ id: "via-main:1", collector: "via-main", target: "w1", reason: "r", ageMs: null, bytes: null }],
			judge: async () => ({ kind: "act", why: "rule", evidence: {} }),
			act: async (c) => { viaMainActs.push(c.id); return { ok: true, method: "state" }; },
		};
		const ctx = { roots: ROOTS, deps };
		const housekeeping = m.engine.createHousekeeping({ collectors: [...m.registry.GC_COLLECTORS.map((c) => m.registry.bind(c, ctx)), viaMain],
			audit: { append: (line) => { lines.push(line); } }, now: () => NOW });
		const { state, make } = rig(m, file, NOW + DAY);
		state.result = () => housekeeping.clean({ collectors: [m.autoClean.AUTO_CLEAN_COLLECTOR] }, "auto");
		m.autoClean.writeAutoClean(file, { enabled: true, days: 1, since: iso(NOW), lastRunAt: null });
		strictEqual(await make().tick(), "ran");
		const moved = ["prev-1.0.0.tgz", "prev-1.1.0.tgz", "target-1.1.0.tgz", "target-1.2.0.tgz", "update-old.log"].map((name) => join(update, name));
		deepStrictEqual([...deps.removed].sort(), moved);
		const acts = lines.filter((line) => line.verdict === "act");
		deepStrictEqual(acts.map((line) => [line.actor, line.trigger, line.collector, line.ok, line.method]), moved.map(() => ["auto", null, "update-file", true, "trash"]));
		deepStrictEqual(state.logs, ["auto-clean: 5 cleaned, 0 failed, 0 kept"]);
		const refused = await housekeeping.clean({ collectors: ["via-main"] }, "auto");
		deepStrictEqual(refused.failed, [{ id: "via-main:1", error: "confirm_through_main" }]);
		deepStrictEqual(lines.filter((line) => line.collector === "via-main").map((line) => [line.actor, line.verdict, line.ok, line.method]), [["auto", "act", false, null]]);
		// Only an id that names no candidate is answered as missing.
		const named = await housekeeping.clean({ ids: ["via-main:1", "gone"] }, "auto");
		deepStrictEqual([named.failed.map((entry) => entry.id), named.missing], [["via-main:1"], ["gone"]]);
		deepStrictEqual(viaMainActs, []);
		const reconciled = await housekeeping.clean({ collectors: ["via-main"] }, "reconcile");
		deepStrictEqual(reconciled.cleaned.map((c) => c.id), ["via-main:1"]);
		deepStrictEqual(viaMainActs, ["via-main:1"]);
	}) },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	autoClean: await import(join(src, "housekeeping/auto-clean.ts")),
	engine: await import(join(src, "housekeeping/engine.ts")),
	registry: await import(join(src, "housekeeping/registry.ts")),
});
