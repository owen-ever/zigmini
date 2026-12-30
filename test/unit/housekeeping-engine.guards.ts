import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AuditLine } from "../../src/housekeeping/audit.ts";
import type { CollectorReport, Housekeeping } from "../../src/housekeeping/engine.ts";
import type { TrashTools } from "../../src/housekeeping/trash.ts";
import type { ActResult, BoundCollector, Candidate, Trigger, Verdict } from "../../src/housekeeping/types.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for the housekeeping engine (plan housekeeping todos 1, 2 and 5): scan/clean/report, the audit
// log, the Trash executor, collector binding and the API adapters. Modules come in as a parameter so the mutation run
// can execute these guards against a mutated copy of src/.

export interface Modules {
	readonly engine: typeof import("../../src/housekeeping/engine.ts");
	readonly audit: typeof import("../../src/housekeeping/audit.ts");
	readonly trash: typeof import("../../src/housekeeping/trash.ts");
	readonly registry: typeof import("../../src/housekeeping/registry.ts");
	readonly api: typeof import("../../src/housekeeping/api.ts");
}

const HK = "src/housekeeping";
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: `${HK}/engine.ts`, anchor: "export function createHousekeeping" },
	{ file: `${HK}/audit.ts`, anchor: "export function createAudit" },
	{ file: `${HK}/trash.ts`, anchor: "function command(" },
	{ file: `${HK}/trash.ts`, anchor: "export async function moveToTrash" },
	{ file: `${HK}/registry.ts`, anchor: "export function bind" },
	...["function roleView", "export function view", "function oldCandidate", "export function gcView", "export function gcCleanResult",
		"export function parseSelection", "export function serialize", "export async function handleHousekeeping"].map((anchor) => ({ file: `${HK}/api.ts`, anchor })),
];

const NOW = 1_800_000_000_000;
const AT = new Date(NOW).toISOString();

interface FakeOptions {
	role?: BoundCollector["role"];
	triggers?: readonly Trigger[];
	confirmation?: BoundCollector["confirmation"];
	reversibility?: BoundCollector["reversibility"];
	items?: readonly Candidate[];
	verdicts?: Record<string, Verdict>;
	results?: Record<string, ActResult | Error>;
	findError?: string;
	judgeError?: string;
}

function candidate(collector: string, n: number, bytes: number | null = 10): Candidate {
	return { id: `${collector}:${n}`, collector, target: `/t/${collector}/${n}`, reason: "r", ageMs: n, bytes };
}

function fake(name: string, o: FakeOptions = {}) {
	const acted: string[] = [];
	const collector: BoundCollector = {
		name, role: o.role ?? "gc", triggers: o.triggers ?? ["start", "web_open"], confirmation: o.confirmation ?? "operator", reversibility: o.reversibility ?? "trash",
		async find() {
			if (o.findError) throw new Error(o.findError);
			return [...(o.items ?? [])];
		},
		async judge(c) {
			if (o.judgeError) throw new Error(o.judgeError);
			return o.verdicts?.[c.id] ?? { kind: "act", why: "rule", evidence: { id: c.id } };
		},
		async act(c) {
			acted.push(c.id);
			const result = o.results?.[c.id];
			if (result instanceof Error) throw result;
			return result ?? { ok: true, method: "trash" };
		},
	};
	return { collector, acted };
}

function engine(m: Modules, collectors: readonly BoundCollector[]) {
	const lines: AuditLine[] = [];
	const hk = m.engine.createHousekeeping({ collectors, audit: { append: (line) => lines.push(line) }, now: () => NOW });
	return { hk, lines };
}

const actLine = (fields: Partial<AuditLine>): AuditLine => ({ at: AT, trigger: null, actor: "operator", collector: "", id: null, target: null, verdict: "act",
	evidence: null, method: "trash", ok: true, ...fields });

function tools(over: Partial<TrashTools> & { bins?: readonly string[]; code?: number; stderr?: string; fail?: unknown } = {}) {
	const runs: (readonly string[])[] = [];
	const value: TrashTools = {
		env: over.env ?? {},
		exists: over.exists ?? ((bin) => (over.bins ?? []).includes(bin)),
		run: over.run ?? (async (argv) => {
			runs.push(argv);
			if (over.fail !== undefined) throw over.fail;
			return { code: over.code ?? 0, stderr: over.stderr ?? "" };
		}),
	};
	return { value, runs };
}

function report(name: string, role: BoundCollector["role"], items: CollectorReport["items"], extra: Partial<CollectorReport> = {}): CollectorReport {
	return { name, role, confirmation: "operator", reversibility: "trash", scannedAt: AT, trigger: "web_open", items, error: null, ...extra };
}

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
	return { promise, resolve, reject };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "scan-acts-only-on-auto-act-verdicts-of-matching-triggers-with-one-audit-line-each", run: async (m) => {
		const items = [candidate("auto", 1), candidate("auto", 2), candidate("auto", 3)];
		const auto = fake("auto", { confirmation: "auto", reversibility: "process_none", items, results: { "auto:1": { ok: true, method: "sigterm" } },
			verdicts: { "auto:2": { kind: "keep", why: "live" }, "auto:3": { kind: "confirm", why: "ask", evidence: {} } } });
		const operator = fake("operator", { items: [candidate("operator", 1)] });
		const doctorOnly = fake("doctor-only", { confirmation: "auto", triggers: ["doctor"], items: [candidate("doctor-only", 1)] });
		const { hk, lines } = engine(m, [auto.collector, operator.collector, doctorOnly.collector]);
		const out = await hk.scan("start");
		deepStrictEqual(out.map((r) => r.name), ["auto", "operator"]);
		deepStrictEqual([auto.acted, operator.acted, doctorOnly.acted], [["auto:1"], [], []]);
		deepStrictEqual(lines, [actLine({ trigger: "start", actor: "auto", collector: "auto", id: "auto:1", target: "/t/auto/1", evidence: { id: "auto:1" }, method: "sigterm" })]);
		deepStrictEqual(out[0]!.items.map((i) => "result" in i), [true, false, false]);
		deepStrictEqual(out[0]!.items[0]!.result, { ok: true, method: "sigterm" });
		deepStrictEqual({ ...out[0]!, items: [] }, { name: "auto", role: "gc", confirmation: "auto", reversibility: "process_none", scannedAt: AT, trigger: "start", items: [], error: null });
		const reported = hk.report();
		deepStrictEqual(reported.map((r) => [r.name, r.scannedAt, r.trigger, r.items.length]), [["auto", AT, "start", 3], ["operator", AT, "start", 1], ["doctor-only", null, null, 0]]);
		deepStrictEqual(reported[2], { name: "doctor-only", role: "gc", confirmation: "auto", reversibility: "trash", scannedAt: null, trigger: null, items: [], error: null });
	} },
	{ name: "audit-keeps-collectors-log-each-keep-once-per-reason-change-and-forget-items-that-left", run: async (m) => {
		// Given an automatic collector that audits keeps, whose keep reasons change between scans, beside one that does not.
		const verdicts: Record<string, Verdict> = { "k:1": { kind: "keep", why: "busy" }, "k:2": { kind: "keep", why: "dirty" } };
		const items: Candidate[] = [{ ...candidate("k", 1), details: { branch: "feat/a" } }, candidate("k", 2)];
		const keeps = fake("k", { confirmation: "auto", items, verdicts });
		const bound = m.registry.bind({ ...keeps.collector, auditKeeps: true, find: () => keeps.collector.find(), judge: (c) => keeps.collector.judge(c), act: (c) => keeps.collector.act(c) }, null);
		strictEqual(bound.auditKeeps, true);
		strictEqual("auditKeeps" in m.registry.bind({ ...keeps.collector, find: () => keeps.collector.find(), judge: (c) => keeps.collector.judge(c), act: (c) => keeps.collector.act(c) }, null), false);
		const quiet = fake("quiet", { confirmation: "auto", items: [candidate("quiet", 1)], verdicts: { "quiet:1": { kind: "keep", why: "busy" } } });
		const { hk, lines } = engine(m, [bound, quiet.collector]);
		const keepLine = (id: string, target: string, why: string, trigger: Trigger, extra: Record<string, unknown> = {}): AuditLine =>
			({ at: AT, trigger, actor: "auto", collector: "k", id, target, verdict: "keep", evidence: { why, ...extra }, method: null, ok: true });
		// When the same verdicts repeat, only the first scan writes; a changed reason writes again; a gone item is forgotten.
		await hk.scan("start");
		await hk.scan("web_open");
		deepStrictEqual(lines, [keepLine("k:1", "/t/k/1", "busy", "start", { branch: "feat/a" }), keepLine("k:2", "/t/k/2", "dirty", "start")]);
		verdicts["k:1"] = { kind: "keep", why: "locked" };
		items.pop();
		await hk.scan("web_open");
		deepStrictEqual(lines.slice(2), [keepLine("k:1", "/t/k/1", "locked", "web_open", { branch: "feat/a" })]);
		items.push(candidate("k", 2));
		await hk.scan("start");
		deepStrictEqual(lines.slice(3), [keepLine("k:2", "/t/k/2", "dirty", "start")]);
		// An act verdict leaves the keep list: a later keep with the old reason is written again.
		verdicts["k:2"] = { kind: "act", why: "rule", evidence: {} };
		keeps.collector.act = async () => ({ ok: false, method: "trash", error: "x" });
		await hk.scan("start");
		verdicts["k:2"] = { kind: "keep", why: "dirty" };
		await hk.scan("start");
		deepStrictEqual(lines.slice(4).map((l) => [l.verdict, l.id, l.evidence?.why]), [["act", "k:2", undefined], ["keep", "k:2", "dirty"]]);
		// A throwing find writes its error line and keeps the remembered reasons.
		const failing = fake("k", { confirmation: "auto", findError: "boom" });
		const withError = engine(m, [{ ...failing.collector, auditKeeps: true }]);
		await withError.hk.scan("start");
		deepStrictEqual(withError.lines.map((l) => l.verdict), ["error"]);
	} },
	{ name: "a-failed-or-throwing-act-is-audited-once-with-its-error", run: async (m) => {
		const items = [candidate("auto", 1), candidate("auto", 2)];
		const auto = fake("auto", { confirmation: "auto", items, results: { "auto:1": { ok: false, method: "sigterm", error: "EPERM" }, "auto:2": new Error("boom") } });
		const { hk, lines } = engine(m, [auto.collector]);
		const [entry] = await hk.scan("web_open");
		deepStrictEqual(entry!.items.map((i) => i.result), [{ ok: false, method: "sigterm", error: "EPERM" }, { ok: false, method: null, error: "boom" }]);
		deepStrictEqual(lines, [
			actLine({ trigger: "web_open", actor: "auto", collector: "auto", id: "auto:1", target: "/t/auto/1", evidence: { id: "auto:1" }, method: "sigterm", ok: false, error: "EPERM" }),
			actLine({ trigger: "web_open", actor: "auto", collector: "auto", id: "auto:2", target: "/t/auto/2", evidence: { id: "auto:2" }, method: null, ok: false, error: "boom" }),
		]);
	} },
	{ name: "a-throwing-find-or-judge-is-isolated-with-one-error-line", run: async (m) => {
		const broken = fake("broken", { confirmation: "auto", findError: "ps failed", items: [candidate("broken", 1)] });
		const judging = fake("judging", { confirmation: "auto", judgeError: "stat failed", items: [candidate("judging", 1)] });
		const fine = fake("fine", { confirmation: "auto", items: [candidate("fine", 1)] });
		const { hk, lines } = engine(m, [broken.collector, judging.collector, fine.collector]);
		const out = await hk.scan("start");
		deepStrictEqual(out.map((r) => [r.name, r.items.length, r.error]), [["broken", 0, "ps failed"], ["judging", 0, "stat failed"], ["fine", 1, null]]);
		deepStrictEqual([broken.acted, judging.acted, fine.acted], [[], [], ["fine:1"]]);
		const error = (collector: string, text: string): AuditLine => ({ at: AT, trigger: "start", actor: "auto", collector, id: null, target: null, verdict: "error", evidence: null, method: null, ok: false, error: text });
		deepStrictEqual(lines.slice(0, 2), [error("broken", "ps failed"), error("judging", "stat failed")]);
		strictEqual(lines.length, 3);
		const cleaned = await hk.clean({ collectors: ["broken"] }, "operator");
		deepStrictEqual(cleaned, { cleaned: [], failed: [], kept: [], missing: [] });
		deepStrictEqual(lines.slice(3), [{ ...error("broken", "ps failed"), trigger: null, actor: "operator" }, { ...error("judging", "stat failed"), trigger: null, actor: "operator" }]);
	} },
	{ name: "clean-re-judges-acts-only-on-picks-and-reports-kept-failed-and-missing", run: async (m) => {
		const verdicts: Record<string, Verdict> = {};
		const items = [candidate("op", 1), candidate("op", 2), candidate("op", 3), candidate("op", 4)];
		const op = fake("op", { items, verdicts, results: { "op:3": { ok: false, method: "trash" }, "op:4": { ok: false, method: "trash", error: "busy" } } });
		const other = fake("other", { items: [candidate("other", 1)] });
		const { hk, lines } = engine(m, [op.collector, other.collector]);
		await hk.scan("web_open");
		deepStrictEqual([op.acted, lines], [[], []]);
		verdicts["op:2"] = { kind: "keep", why: "now_in_use" };
		const result = await hk.clean({ ids: ["op:1", "op:2", "op:3", "op:4", "gone"] }, "operator");
		deepStrictEqual(result, { cleaned: [items[0]], failed: [{ id: "op:3", error: "act_failed" }, { id: "op:4", error: "busy" }], kept: [{ id: "op:2", why: "now_in_use" }], missing: ["gone"] });
		deepStrictEqual([op.acted, other.acted], [["op:1", "op:3", "op:4"], []]);
		deepStrictEqual(lines[0], actLine({ collector: "op", id: "op:1", target: "/t/op/1", evidence: { id: "op:1" } }));
		strictEqual(lines.length, 3);
		const byName = await hk.clean({ collectors: ["other"] }, "operator");
		deepStrictEqual([byName.cleaned.map((c) => c.id), byName.missing, other.acted], [["other:1"], [], ["other:1"]]);
		deepStrictEqual(await hk.clean({}, "operator"), { cleaned: [], failed: [], kept: [], missing: [] });
	} },
	{ name: "bug896-clean-reports-an-act-that-kept-its-item-as-kept-not-failed", run: async (m) => {
		const items = [candidate("op", 1), candidate("op", 2), candidate("op", 3)];
		const op = fake("op", { items, results: { "op:1": { ok: false, method: "trash", error: "kept:no_longer_a_candidate" }, "op:2": { ok: false, method: "trash", error: "was not kept:x" } } });
		const { hk, lines } = engine(m, [op.collector]);
		deepStrictEqual(await hk.clean({ collectors: ["op"] }, "operator"),
			{ cleaned: [items[2]], failed: [{ id: "op:2", error: "was not kept:x" }], kept: [{ id: "op:1", why: "no_longer_a_candidate" }], missing: [] });
		deepStrictEqual(lines[0], actLine({ collector: "op", id: "op:1", target: "/t/op/1", evidence: { id: "op:1" }, ok: false, error: "kept:no_longer_a_candidate" }));
		strictEqual(lines.length, 3);
	} },
	{ name: "operator-picks-of-reconcile-collectors-confirm-through-main", run: async (m) => {
		const item = candidate("reconcile-work", 1, null);
		const rec = fake("reconcile-work", { role: "reconcile", confirmation: "operator_via_main", reversibility: "state_reopen", items: [item] });
		const { hk, lines } = engine(m, [rec.collector]);
		const result = await hk.clean({ ids: [item.id] }, "operator");
		deepStrictEqual(result, { cleaned: [], failed: [{ id: item.id, error: "confirm_through_main" }], kept: [], missing: [] });
		deepStrictEqual(rec.acted, []);
		deepStrictEqual(lines, [actLine({ collector: "reconcile-work", id: item.id, target: item.target, evidence: { id: item.id }, method: null, ok: false, error: "confirm_through_main" })]);
		const byReconcile = await hk.clean({ ids: [item.id] }, "reconcile");
		deepStrictEqual([byReconcile.cleaned, rec.acted], [[item], [item.id]]);
		strictEqual(lines.at(-1)?.actor, "reconcile");
	} },
	{ name: "duplicate-collector-names-are-rejected", run: (m) => {
		throws(() => engine(m, [fake("a").collector, fake("b").collector, fake("a").collector]), /^Error: duplicate_collector:a$/);
		strictEqual(engine(m, [fake("a").collector, fake("b").collector]).hk.report().length, 2);
	} },
	{ name: "audit-appends-json-lines-and-tails-within-bounds", run: (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-hk-audit-"));
		try {
			strictEqual(m.audit.auditPath("/h"), "/h/logs/housekeeping.jsonl");
			const file = join(dir, "a", "b", "housekeeping.jsonl");
			const log = m.audit.createAudit(file);
			deepStrictEqual(log.tail(), []);
			const line = (n: number) => actLine({ collector: "c", id: String(n) });
			for (let n = 0; n < 3; n++) log.append(line(n));
			writeFileSync(file, `${"\n"}not json\n   \n${JSON.stringify(line(3))}\n`, { flag: "a" });
			deepStrictEqual(log.tail(), [0, 1, 2, 3].map(line));
			deepStrictEqual(log.tail(2), [line(2), line(3)]);
			deepStrictEqual(log.tail(1.9), [line(3)]);
			deepStrictEqual([log.tail(0), log.tail(-5)], [[], []]);
			for (let n = 4; n < 1003; n++) log.append(line(n));
			const capped = log.tail(5000);
			deepStrictEqual([capped.length, capped[0]?.id, capped.at(-1)?.id], [1000, "3", "1002"]);
			strictEqual(log.tail().length, 100);
			throws(() => m.audit.createAudit(dir).tail());
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "trash-picks-the-command-in-order-and-passes-the-path-as-one-argument", run: async (m) => {
		const path = "/q/x y/'quote\".txt";
		const fakeBin = tools({ env: { ZGW_TRASH_BIN: "/fake/trash" }, bins: [m.trash.TRASH_BIN] });
		deepStrictEqual(await m.trash.moveToTrash(path, "temp-dir", fakeBin.value), { ok: true, method: "trash" });
		deepStrictEqual(fakeBin.runs, [["/fake/trash", path]]);
		const empty = tools({ env: { ZGW_TRASH_BIN: "" }, bins: [m.trash.TRASH_BIN, m.trash.OSASCRIPT_BIN] });
		await m.trash.moveToTrash(path, "temp-dir", empty.value);
		deepStrictEqual(empty.runs, [[m.trash.TRASH_BIN, path]]);
		const finder = tools({ bins: [m.trash.OSASCRIPT_BIN] });
		await m.trash.moveToTrash(path, "temp-dir", finder.value);
		deepStrictEqual(finder.runs, [[m.trash.OSASCRIPT_BIN, "-e", "on run argv", "-e", "tell application \"Finder\" to delete (POSIX file (item 1 of argv))", "-e", "end run", path]]);
	} },
	{ name: "trash-rejects-unsafe-paths-and-reports-command-failures", run: async (m) => {
		for (const bad of ["relative/file", "/a/../b", "/a/b/.."]) {
			const t = tools({ bins: [m.trash.TRASH_BIN] });
			deepStrictEqual(await m.trash.moveToTrash(bad, "db-backup", t.value), { ok: false, method: "trash", error: "path_rejected" }, bad);
			deepStrictEqual(t.runs, []);
		}
		// Improvement 700: a Windows path takes the Windows branch (windows-update.guards.ts watches the rest of it).
		deepStrictEqual(await m.trash.moveToTrash("C:\\a", "db-backup", tools().value, "win32"), { ok: true, method: "trash" });
		deepStrictEqual(await m.trash.moveToTrash("/a/..b", "x", tools({ bins: [m.trash.TRASH_BIN] }).value), { ok: true, method: "trash" });
		deepStrictEqual(await m.trash.moveToTrash("/a", "x", tools({ bins: [m.trash.TRASH_BIN], code: 1, stderr: "nope" }).value), { ok: false, method: "trash", error: "trash_exit_1: nope" });
		deepStrictEqual(await m.trash.moveToTrash("/a", "x", tools({ bins: [m.trash.TRASH_BIN], code: 2 }).value), { ok: false, method: "trash", error: "trash_exit_2" });
		deepStrictEqual(await m.trash.moveToTrash("/a", "x", tools({ bins: [m.trash.TRASH_BIN], fail: new Error("spawn failed") }).value), { ok: false, method: "trash", error: "spawn failed" });
		deepStrictEqual(await m.trash.moveToTrash("/a", "x", tools({ bins: [m.trash.TRASH_BIN], fail: "raw" }).value), { ok: false, method: "trash", error: "raw" });
	} },
	{ name: "without-trash-commands-only-db-backup-is-deleted-for-good", run: async (m) => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-hk-trash-"));
		try {
			const target = join(dir, "backup");
			mkdirSync(target);
			writeFileSync(join(target, "a.sqlite"), "x");
			deepStrictEqual(await m.trash.moveToTrash(target, "temp-dir", tools().value), { ok: false, method: "trash", error: "no_macos_trash" });
			deepStrictEqual(await m.trash.moveToTrash(target, undefined, tools().value), { ok: false, method: "trash", error: "no_macos_trash" });
			ok(existsSync(target));
			deepStrictEqual(await m.trash.moveToTrash(target, "db-backup", tools().value), { ok: true, method: "deleted", why: "no_macos_trash" });
			ok(!existsSync(target));
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	} },
	{ name: "bind-applies-the-dependencies-to-every-collector-call", run: async (m) => {
		const seen: unknown[] = [];
		const deps = { token: 7 };
		const c = candidate("x", 1);
		const bound = m.registry.bind({ name: "x", role: "reconcile", triggers: ["doctor"], confirmation: "operator_via_main", reversibility: "state_reopen",
			async find(d) { seen.push(["find", d]); return [c]; },
			async judge(cc, d) { seen.push(["judge", cc, d]); return { kind: "keep", why: "w" }; },
			async act(cc, d) { seen.push(["act", cc, d]); return { ok: true, method: "state" }; } }, deps);
		deepStrictEqual([bound.name, bound.role, bound.triggers, bound.confirmation, bound.reversibility], ["x", "reconcile", ["doctor"], "operator_via_main", "state_reopen"]);
		deepStrictEqual([await bound.find(), await bound.judge(c), await bound.act(c)], [[c], { kind: "keep", why: "w" }, { ok: true, method: "state" }]);
		deepStrictEqual(seen, [["find", deps], ["judge", c, deps], ["act", c, deps]]);
	} },
	{ name: "view-splits-roles-and-lists-open-verdicts-kept-and-totals", run: (m) => {
		const act = (id: string): Verdict => ({ kind: "act", why: "rule", evidence: { id } });
		const a = candidate("db-backup", 1, 100), b = candidate("db-backup", 2, null), done = candidate("db-backup", 3, 5), kept = candidate("db-backup", 4, 7);
		const r = candidate("reconcile-work", 1, null);
		const reports = [
			report("db-backup", "gc", [{ candidate: a, verdict: act("a") }, { candidate: b, verdict: { kind: "confirm", why: "ask", evidence: {} } },
				{ candidate: done, verdict: act("d"), result: { ok: true, method: "trash" } }, { candidate: kept, verdict: { kind: "keep", why: "young" } }]),
			report("reconcile-work", "reconcile", [{ candidate: r, verdict: act("r") }], { confirmation: "operator_via_main", reversibility: "state_reopen", error: "e" }),
		];
		const v = m.api.view("npm", reports);
		strictEqual(v.kind, "npm");
		deepStrictEqual(v.roles.gc, {
			total: 2, bytes: 100, counts: { "db-backup": 2 },
			candidates: [{ ...a, verdict: act("a"), confirmation: "operator", reversibility: "trash" }, { ...b, verdict: { kind: "confirm", why: "ask", evidence: {} }, confirmation: "operator", reversibility: "trash" }],
			kept: [{ id: kept.id, collector: "db-backup", target: kept.target, why: "young", bytes: 7, reversibility: "trash" }],
			collectors: [{ name: "db-backup", confirmation: "operator", reversibility: "trash", scannedAt: AT, trigger: "web_open", error: null }],
		});
		deepStrictEqual([v.roles.reconcile.total, v.roles.reconcile.counts, v.roles.reconcile.collectors[0]?.error], [1, { "reconcile-work": 1 }, "e"]);
	} },
	{ name: "old-gc-shapes-keep-the-six-kinds-and-report-kept-as-failed", run: (m) => {
		const daemon: Candidate = { ...candidate("rpc-daemon", 1, 2048), ageMs: null, details: { pids: [700, 701] } };
		const reports = [report("rpc-daemon", "gc", [{ candidate: daemon, verdict: { kind: "act", why: "x", evidence: {} } }]),
			report("db-backup", "gc", [{ candidate: candidate("db-backup", 5, null), verdict: { kind: "confirm", why: "x", evidence: {} } }]),
			report("worktree", "gc", [{ candidate: candidate("worktree", 1, 9), verdict: { kind: "act", why: "x", evidence: {} } }])];
		const old = m.api.gcView(m.api.view("npm", reports));
		deepStrictEqual(old, { kind: "npm", total: 2, bytes: 2048, counts: { "db-backup": 1, "omo-version": 0, "update-file": 0, "temp-dir": 0, "rpc-daemon": 1, "agent-trash": 0, "agent-file-trash": 0, "agent-drafts": 0 },
			candidates: [{ id: daemon.id, kind: "rpc-daemon", target: daemon.target, reason: "r", ageMs: 0, bytes: 2048, pids: [700, 701] },
				{ id: "db-backup:5", kind: "db-backup", target: "/t/db-backup/5", reason: "r", ageMs: 5, bytes: null }] });
		const plain = candidate("db-backup", 3, null);
		deepStrictEqual(m.api.gcCleanResult({ cleaned: [plain], failed: [{ id: "f", error: "busy" }], kept: [{ id: "k", why: "young" }], missing: ["m"] }),
			{ cleaned: [{ id: plain.id, kind: "db-backup", target: plain.target, reason: "r", ageMs: 3, bytes: null }], failed: [{ id: "f", error: "busy" }, { id: "k", error: "kept:young" }], missing: ["m"] });
	} },
	{ name: "selection-needs-strings-and-known-collectors", run: (m) => {
		const names = ["db-backup", "worktree"];
		for (const body of [null, "x", 3, [], {}, { ids: [] }, { ids: [], collectors: [] }, { ids: "a" }, { collectors: "db-backup" }, { ids: [1] }, { collectors: [2] }]) {
			strictEqual(m.api.parseSelection(body, names), "selection_required", JSON.stringify(body));
		}
		strictEqual(m.api.parseSelection({ collectors: ["bogus"] }, names), "unknown_collector");
		strictEqual(m.api.parseSelection({ ids: ["a"], collectors: ["db-backup", "bogus"] }, names), "unknown_collector");
		deepStrictEqual(m.api.parseSelection({ ids: ["a"] }, names), { ids: ["a"], collectors: [] });
		deepStrictEqual(m.api.parseSelection({ collectors: ["worktree"] }, names), { ids: [], collectors: ["worktree"] });
	} },
	{ name: "serialize-runs-one-at-a-time-and-joins-a-queued-scan-of-the-same-trigger", run: async (m) => {
		const calls: string[] = [];
		const gates = new Map<string, ReturnType<typeof deferred<CollectorReport[]>>>();
		const started = new Map<string, ReturnType<typeof deferred<void>>>();
		const gate = (key: string) => { if (!gates.has(key)) { gates.set(key, deferred()); started.set(key, deferred()); } return key; };
		for (const key of ["scan:start:0", "scan:doctor:1", "scan:start:2"]) gate(key);
		let n = 0;
		const inner: Housekeeping = {
			scan(trigger) { const key = gate(`scan:${trigger}:${n++}`); calls.push(key); started.get(key)!.resolve(); return gates.get(key)!.promise; },
			async clean(selection, actor) { calls.push(`clean:${actor}:${selection.ids?.join(",")}`); return { cleaned: [], failed: [], kept: [], missing: [] }; },
			report: () => [report("r", "gc", [])],
		};
		const s = m.api.serialize(inner);
		const first = s.scan("start");
		strictEqual(s.scan("start"), first, "a queued scan of the same trigger is joined");
		const doctor = s.scan("doctor");
		await started.get("scan:start:0")!.promise;
		const again = s.scan("start");
		ok(again !== first, "a started scan is not joined");
		const cleaned = s.clean({ ids: ["x"] }, "operator");
		deepStrictEqual(calls, ["scan:start:0"]);
		gates.get("scan:start:0")!.reject(new Error("scan failed"));
		await rejects(first, /scan failed/);
		await started.get("scan:doctor:1")!.promise;
		deepStrictEqual(calls, ["scan:start:0", "scan:doctor:1"]);
		gates.get("scan:doctor:1")!.resolve([]);
		await doctor;
		await started.get("scan:start:2")!.promise;
		gates.get("scan:start:2")!.resolve([]);
		await again;
		await cleaned;
		deepStrictEqual(calls, ["scan:start:0", "scan:doctor:1", "scan:start:2", "clean:operator:x"]);
		deepStrictEqual(s.report().map((r) => r.name), ["r"]);
	} },
	{ name: "http-routes-validate-input-and-call-the-engine", run: async (m) => {
		const calls: unknown[] = [];
		const items = [{ candidate: candidate("db-backup", 1, 4), verdict: { kind: "act", why: "x", evidence: {} } as Verdict }];
		const housekeeping: Housekeeping = {
			async scan(trigger) { calls.push(["scan", trigger]); return []; },
			async clean(selection, actor) { calls.push(["clean", selection, actor]); return { cleaned: [], failed: [], kept: [{ id: "k", why: "w" }], missing: [] }; },
			report: () => [report("db-backup", "gc", items)],
		};
		const tails: unknown[] = [];
		const api = { housekeeping, kind: "npm" as const, collectors: ["db-backup"], audit: { tail: (limit?: number) => { tails.push(limit); return []; } } };
		const call = async (method: string, path: string, body?: unknown) => {
			const res = await m.api.handleHousekeeping(new Request(`http://x${path}`, { method, ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }) }), api);
			return res === null ? null : { status: res.status, json: await res.json() as unknown };
		};
		deepStrictEqual(await call("GET", "/api/housekeeping"), { status: 200, json: JSON.parse(JSON.stringify(m.api.view("npm", housekeeping.report()))) });
		await call("GET", "/api/housekeeping?trigger=doctor");
		deepStrictEqual(await call("GET", "/api/housekeeping?trigger=start"), { status: 400, json: { error: "bad_trigger" } });
		deepStrictEqual(calls.splice(0), [["scan", "web_open"], ["scan", "doctor"]]);
		deepStrictEqual(await call("POST", "/api/housekeeping/clean", {}), { status: 400, json: { error: "selection_required" } });
		deepStrictEqual(await call("POST", "/api/housekeeping/clean", "{"), { status: 400, json: { error: "selection_required" } });
		deepStrictEqual(await call("POST", "/api/housekeeping/clean", { collectors: ["worktree"] }), { status: 400, json: { error: "unknown_collector" } });
		deepStrictEqual(await call("POST", "/api/housekeeping/clean", { ids: ["a"] }), { status: 200, json: { cleaned: [], failed: [], kept: [{ id: "k", why: "w" }], missing: [] } });
		deepStrictEqual(calls.splice(0), [["clean", { ids: ["a"], collectors: [] }, "operator"]]);
		for (const limit of ["0", "-1", "abc", "01"]) deepStrictEqual(await call("GET", `/api/housekeeping/audit?limit=${limit}`), { status: 400, json: { error: "bad_limit" } }, limit);
		for (const path of ["/api/housekeeping/audit", "/api/housekeeping/audit?limit=1", "/api/housekeeping/audit?limit=5", "/api/housekeeping/audit?limit=1000", "/api/housekeeping/audit?limit=1001"]) {
			deepStrictEqual(await call("GET", path), { status: 200, json: { lines: [] } });
		}
		deepStrictEqual(tails, [100, 1, 5, 1000, 1000]);
		const old = await call("GET", "/api/gc");
		deepStrictEqual(old, { status: 200, json: JSON.parse(JSON.stringify(m.api.gcView(m.api.view("npm", housekeeping.report())))) });
		deepStrictEqual(await call("POST", "/api/gc/clean", { kinds: ["db-backup"] }), { status: 200, json: { cleaned: [], failed: [{ id: "k", error: "kept:w" }], missing: [] } });
		deepStrictEqual(await call("POST", "/api/gc/clean", { kinds: [] }), { status: 400, json: { error: "selection_required" } });
		deepStrictEqual(calls, [["scan", "web_open"], ["clean", { ids: [], collectors: ["db-backup"] }, "operator"]]);
		for (const [method, path] of [["POST", "/api/housekeeping"], ["GET", "/api/housekeeping/clean"], ["POST", "/api/housekeeping/audit"], ["POST", "/api/gc"], ["GET", "/api/gc/clean"], ["GET", "/api/other"]]) {
			strictEqual(await call(method!, path!, method === "POST" ? {} : undefined), null, `${method} ${path}`);
		}
	} },
];

export const load = async (src: string, _root: string): Promise<Modules> => ({
	engine: await import(join(src, "housekeeping/engine.ts")),
	audit: await import(join(src, "housekeeping/audit.ts")),
	trash: await import(join(src, "housekeeping/trash.ts")),
	registry: await import(join(src, "housekeeping/registry.ts")),
	api: await import(join(src, "housekeeping/api.ts")),
});
