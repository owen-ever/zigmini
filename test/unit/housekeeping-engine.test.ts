import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { auditPath, createAudit, type AuditLine } from "../../src/housekeeping/audit.ts";
import { createHousekeeping } from "../../src/housekeeping/engine.ts";
import { bind, GC_COLLECTORS } from "../../src/housekeeping/registry.ts";
import type { ActResult, Candidate, Collector, Confirmation, Trigger, Verdict } from "../../src/housekeeping/types.ts";

const AT = Date.UTC(2026, 10, 4, 7, 0, 0);
const dirs: string[] = [];

afterEach(async () => {
	for (const dir of dirs.splice(0)) {
		// Test folders go to the macOS Trash where it exists; CI (no trash command) removes them.
		if (existsSync("/usr/bin/trash")) {
			const code = await Bun.spawn(["/usr/bin/trash", dir], { stdout: "ignore", stderr: "ignore" }).exited;
			if (code === 0) continue;
		}
		rmSync(dir, { recursive: true, force: true });
	}
});

function temp(): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-housekeeping-"));
	dirs.push(dir);
	return dir;
}

interface Fake {
	items: Candidate[];
	verdict: (c: Candidate) => Verdict;
	acts: string[];
	result: (c: Candidate) => ActResult;
	finds: number;
}

function candidate(collector: string, n: number): Candidate {
	return { id: `${collector}:${n}`, collector, target: `/fake/${collector}/${n}`, reason: "old", ageMs: n, bytes: 10 * n };
}

function fake(name: string, confirmation: Confirmation, opts: { triggers?: Trigger[]; count?: number; find?: () => Promise<Candidate[]>; judge?: (c: Candidate) => Promise<Verdict> } = {}): { collector: Collector<Fake>; deps: Fake } {
	const deps: Fake = {
		items: Array.from({ length: opts.count ?? 1 }, (_, i) => candidate(name, i + 1)),
		verdict: () => ({ kind: "act", why: "rule_holds", evidence: { rule: name } }),
		acts: [],
		result: () => ({ ok: true, method: "sigterm" }),
		finds: 0,
	};
	const collector: Collector<Fake> = {
		name,
		role: "gc",
		triggers: opts.triggers ?? ["start", "web_open"],
		confirmation,
		reversibility: "process_none",
		async find(d) {
			d.finds += 1;
			return opts.find ? opts.find() : d.items.map((c) => ({ ...c }));
		},
		async judge(c, d) {
			return opts.judge ? opts.judge(c) : d.verdict(c);
		},
		async act(c, d) {
			d.acts.push(c.id);
			return d.result(c);
		},
	};
	return { collector, deps };
}

function memoryAudit(): { lines: AuditLine[]; append(line: AuditLine): void } {
	const lines: AuditLine[] = [];
	return { lines, append: (line) => void lines.push(line) };
}

function engine(fakes: { collector: Collector<Fake>; deps: Fake }[], audit = memoryAudit()) {
	return { hk: createHousekeeping({ collectors: fakes.map((f) => bind(f.collector, f.deps)), audit, now: () => AT }), audit };
}

test("an auto collector is acted on at scan and audited once", async () => {
	const auto = fake("auto-kind", "auto");
	const { hk, audit } = engine([auto]);
	const scanned = await hk.scan("start");
	expect(auto.deps.acts).toEqual(["auto-kind:1"]);
	expect(audit.lines).toEqual([
		{ at: new Date(AT).toISOString(), trigger: "start", actor: "auto", collector: "auto-kind", id: "auto-kind:1", target: "/fake/auto-kind/1", verdict: "act", evidence: { rule: "auto-kind" }, method: "sigterm", ok: true },
	]);
	expect(scanned).toHaveLength(1);
	expect(scanned[0]?.items[0]?.result).toEqual({ ok: true, method: "sigterm" });
});

test("an operator collector is never acted on at scan, only listed", async () => {
	const op = fake("op-kind", "operator", { count: 2 });
	const { hk, audit } = engine([op]);
	const [entry] = await hk.scan("web_open");
	expect(op.deps.acts).toEqual([]);
	expect(audit.lines).toEqual([]);
	expect(entry?.items.map((i) => [i.candidate.id, i.verdict.kind, i.result])).toEqual([
		["op-kind:1", "act", undefined],
		["op-kind:2", "act", undefined],
	]);
});

test("operator_via_main collectors are never acted on at scan", async () => {
	const via = fake("via-main", "operator_via_main");
	const { hk, audit } = engine([via]);
	await hk.scan("start");
	expect(via.deps.acts).toEqual([]);
	expect(audit.lines).toEqual([]);
});

test("scan runs only collectors whose triggers include the trigger", async () => {
	const doctorOnly = fake("doctor-only", "auto", { triggers: ["doctor"] });
	const startOnly = fake("start-only", "auto", { triggers: ["start"] });
	const { hk } = engine([doctorOnly, startOnly]);
	const scanned = await hk.scan("start");
	expect(scanned.map((e) => e.name)).toEqual(["start-only"]);
	expect(doctorOnly.deps.finds).toBe(0);
	expect(doctorOnly.deps.acts).toEqual([]);
	expect(startOnly.deps.acts).toEqual(["start-only:1"]);
	await hk.scan("doctor");
	expect(doctorOnly.deps.acts).toEqual(["doctor-only:1"]);
});

test("clean re-judges and skips a candidate whose verdict turned keep", async () => {
	const op = fake("op-kind", "operator", { count: 2 });
	const { hk, audit } = engine([op]);
	await hk.scan("web_open");
	op.deps.verdict = (c) => (c.id === "op-kind:1" ? { kind: "keep", why: "now_in_use" } : { kind: "act", why: "rule_holds", evidence: { rule: "op" } });
	const result = await hk.clean({ ids: ["op-kind:1", "op-kind:2"] }, "operator");
	expect(op.deps.acts).toEqual(["op-kind:2"]);
	expect(result.kept).toEqual([{ id: "op-kind:1", why: "now_in_use" }]);
	expect(result.cleaned.map((c) => c.id)).toEqual(["op-kind:2"]);
	expect(audit.lines.map((l) => [l.id, l.actor, l.trigger, l.verdict, l.ok])).toEqual([["op-kind:2", "operator", null, "act", true]]);
});

test("clean does not act on a confirm verdict", async () => {
	const op = fake("op-kind", "operator");
	op.deps.verdict = () => ({ kind: "confirm", why: "ambiguous", evidence: {} });
	const { hk, audit } = engine([op]);
	const result = await hk.clean({ ids: ["op-kind:1"] }, "operator");
	expect(op.deps.acts).toEqual([]);
	expect(result.kept).toEqual([{ id: "op-kind:1", why: "ambiguous" }]);
	expect(audit.lines).toEqual([]);
});

test("clean reports ids that are no longer found as missing", async () => {
	const op = fake("op-kind", "operator");
	const { hk, audit } = engine([op]);
	const result = await hk.clean({ ids: ["op-kind:1", "op-kind:9"] }, "operator");
	expect(result.missing).toEqual(["op-kind:9"]);
	expect(result.cleaned.map((c) => c.id)).toEqual(["op-kind:1"]);
	expect(audit.lines).toHaveLength(1);
});

test("clean by collector name acts on every candidate of that collector only", async () => {
	const a = fake("a-kind", "operator", { count: 2 });
	const b = fake("b-kind", "operator");
	const { hk } = engine([a, b]);
	const result = await hk.clean({ collectors: ["a-kind"] }, "operator");
	expect(a.deps.acts).toEqual(["a-kind:1", "a-kind:2"]);
	expect(b.deps.acts).toEqual([]);
	expect(result.missing).toEqual([]);
});

test("an operator pick of an operator_via_main candidate fails with confirm_through_main", async () => {
	const via = fake("via-main", "operator_via_main");
	const { hk, audit } = engine([via]);
	const result = await hk.clean({ ids: ["via-main:1"] }, "operator");
	expect(via.deps.acts).toEqual([]);
	expect(result.failed).toEqual([{ id: "via-main:1", error: "confirm_through_main" }]);
	expect(audit.lines.map((l) => [l.id, l.ok, l.error])).toEqual([["via-main:1", false, "confirm_through_main"]]);
});

test("a throwing collector is isolated and leaves one audit error line", async () => {
	const broken = fake("broken-find", "auto", { find: async () => { throw new Error("ps failed"); } });
	const badJudge = fake("broken-judge", "auto", { judge: async () => { throw new Error("stat failed"); } });
	const good = fake("good-kind", "auto");
	const { hk, audit } = engine([broken, badJudge, good]);
	const scanned = await hk.scan("start");
	expect(good.deps.acts).toEqual(["good-kind:1"]);
	expect(badJudge.deps.acts).toEqual([]);
	expect(scanned.map((e) => [e.name, e.items.length, e.error])).toEqual([
		["broken-find", 0, "ps failed"],
		["broken-judge", 0, "stat failed"],
		["good-kind", 1, null],
	]);
	const errors = audit.lines.filter((l) => l.verdict === "error");
	expect(errors.map((l) => [l.collector, l.id, l.ok, l.error, l.trigger])).toEqual([
		["broken-find", null, false, "ps failed", "start"],
		["broken-judge", null, false, "stat failed", "start"],
	]);
	expect(audit.lines).toHaveLength(3);
});

test("every act writes exactly one audit line, ok or not", async () => {
	const op = fake("op-kind", "operator", { count: 3 });
	op.deps.result = (c) => {
		if (c.id === "op-kind:2") return { ok: false, method: "trash", error: "trash_exit_1" };
		if (c.id === "op-kind:3") throw new Error("boom");
		return { ok: true, method: "trash" };
	};
	const { hk, audit } = engine([op]);
	const result = await hk.clean({ collectors: ["op-kind"] }, "operator");
	expect(op.deps.acts).toEqual(["op-kind:1", "op-kind:2", "op-kind:3"]);
	expect(audit.lines.map((l) => [l.id, l.method, l.ok, l.error])).toEqual([
		["op-kind:1", "trash", true, undefined],
		["op-kind:2", "trash", false, "trash_exit_1"],
		["op-kind:3", null, false, "boom"],
	]);
	expect(result.cleaned.map((c) => c.id)).toEqual(["op-kind:1"]);
	expect(result.failed).toEqual([
		{ id: "op-kind:2", error: "trash_exit_1" },
		{ id: "op-kind:3", error: "boom" },
	]);
});

test("report keeps the latest scan of every collector, any trigger", async () => {
	const op = fake("op-kind", "operator", { triggers: ["web_open"] });
	const auto = fake("auto-kind", "auto", { triggers: ["start"] });
	const { hk } = engine([op, auto]);
	expect(hk.report().map((e) => [e.name, e.scannedAt, e.trigger, e.items.length])).toEqual([
		["op-kind", null, null, 0],
		["auto-kind", null, null, 0],
	]);
	await hk.scan("start");
	await hk.scan("web_open");
	op.deps.items = [];
	await hk.scan("web_open");
	const report = hk.report();
	expect(report.map((e) => [e.name, e.role, e.confirmation, e.reversibility, e.scannedAt, e.trigger, e.items.length])).toEqual([
		["op-kind", "gc", "operator", "process_none", new Date(AT).toISOString(), "web_open", 0],
		["auto-kind", "gc", "auto", "process_none", new Date(AT).toISOString(), "start", 1],
	]);
});

test("collector names must be unique", () => {
	const a = fake("same", "auto");
	const b = fake("same", "operator");
	expect(() => engine([a, b])).toThrow("duplicate_collector:same");
});

test("GC_COLLECTORS holds the six ported gc kinds, then the agent file kinds, and bind keeps the static properties", () => {
	const deps = { now: () => AT, list: () => null, size: () => null, readlink: () => null, readText: () => null, commands: () => null, openBy: () => null, rpcUnits: () => null, remove: () => {}, terminate: () => {} };
	const roots = { kind: "npm" as const, home: "/h", backups: "/h/b", omo: "/h/o", update: "/h/u", tmp: "/h/t", agents: "/h/a" };
	expect(GC_COLLECTORS.map((c) => bind(c, { roots, deps }).name)).toEqual(["db-backup", "agent-trash", "omo-version", "update-file", "temp-dir", "rpc-daemon", "agent-file-trash", "agent-drafts"]);
	const f = fake("x", "operator", { triggers: ["doctor"] });
	const bound = bind(f.collector, f.deps);
	expect([bound.name, bound.role, bound.triggers, bound.confirmation, bound.reversibility]).toEqual(["x", "gc", ["doctor"], "operator", "process_none"]);
});

test("the audit file appends JSON lines under <home>/logs and tails the last N", () => {
	const home = temp();
	const file = auditPath(home);
	expect(file).toBe(join(home, "logs", "housekeeping.jsonl"));
	const audit = createAudit(file);
	expect(audit.tail(10)).toEqual([]);
	const line = (n: number): AuditLine => ({ at: new Date(AT + n).toISOString(), trigger: "start", actor: "auto", collector: "c", id: `c:${n}`, target: `/t/${n}`, verdict: "act", evidence: { n }, method: "sigterm", ok: true });
	for (let n = 0; n < 5; n++) audit.append(line(n));
	expect(audit.tail(2)).toEqual([line(3), line(4)]);
	expect(audit.tail()).toHaveLength(5);
	expect(createAudit(file).tail(1)).toEqual([line(4)]);
});

test("audit tail skips unreadable lines and caps the limit at 1000", () => {
	const home = temp();
	const file = auditPath(home);
	const audit = createAudit(file);
	audit.append({ at: "x", trigger: null, actor: "operator", collector: "c", id: "c:0", target: "/t", verdict: "act", evidence: null, method: "trash", ok: true });
	writeFileSync(file, "not json\n", { flag: "a" });
	expect(audit.tail(10).map((l) => l.id)).toEqual(["c:0"]);
	const many = Array.from({ length: 1005 }, (_, n) => JSON.stringify({ id: `m:${n}` })).join("\n");
	writeFileSync(file, `${many}\n`);
	expect(audit.tail(5000)).toHaveLength(1000);
	expect(audit.tail(0)).toEqual([]);
});
