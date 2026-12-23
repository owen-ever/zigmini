import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as gc from "../../src/gc.ts";
import type { GcEntry } from "../../src/gc.ts";
import { auditPath, createAudit, type AuditLine } from "../../src/housekeeping/audit.ts";
import { handleHousekeeping, serialize } from "../../src/housekeeping/api.ts";
import { createHousekeeping, type Housekeeping } from "../../src/housekeeping/engine.ts";
import * as housekeepingRegistry from "../../src/housekeeping/registry.ts";
import { registry, type RegistryDeps } from "../../src/housekeeping/registry.ts";
import * as housekeepingEngine from "../../src/housekeeping/engine.ts";
import * as attachmentCleanup from "../../src/housekeeping/collectors/attachment-cleanup.ts";
import { ManagedBindings } from "../../src/attachments/managed-binding.ts";
import { AttachmentService } from "../../src/attachments/service.ts";
import * as store from "../../src/store.ts";
import type { ReconcileItem } from "../../src/housekeeping/collectors/reconcile-work.ts";
import type { BoundCollector, Candidate } from "../../src/housekeeping/types.ts";
import { attachment, dbOf, input, MARK, message, settle, uuid, withRig } from "./event-key-lookups.guards.ts";
import { fakeDeps, ROOTS } from "./gc.guards.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

// Todo 5 of the housekeeping plan: /api/housekeeping, the /api/gc adapters and serialized scans and cleans.

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const file = (name: string, ageMs: number): GcEntry => ({ name, type: "file", mtimeMs: NOW - ageMs });
const dir = (name: string, ageMs: number): GcEntry => ({ name, type: "dir", mtimeMs: NOW - ageMs });
const backups = (count: number) => Array.from({ length: count }, (_, i) => file(`predeploy-${String(i).padStart(2, "0")}.sqlite`, (40 + i) * DAY));

const dirs: string[] = [];
afterEach(async () => {
	for (const d of dirs.splice(0)) removeOwnedTemp(d);
});
function temp(): string {
	const d = mkdtempSync(join(tmpdir(), "zgw-housekeeping-api-"));
	dirs.push(d);
	return d;
}

/** No daemons: an rpc daemon is stopped by the web_open scan and so is not listed, unlike the old read-only /api/gc. */
function world() {
	return {
		dirs: {
			[ROOTS.backups]: backups(12),
			[ROOTS.update]: [file("a.log", 9 * DAY)],
			[ROOTS.tmp]: [dir("zgw-a", 9 * DAY)],
			[ROOTS.omo]: [{ name: "current", type: "link" as const, mtimeMs: NOW }, dir("5.1.30-zgw", DAY), dir("5.1.19-zgw", 2 * DAY), dir("5.0.1", 9 * DAY)],
			[`${ROOTS.agents}/.trash`]: [dir("legacy-entry", 40 * DAY)],
		},
		links: { [`${ROOTS.omo}/current`]: "5.1.30-zgw" },
		units: [],
	};
}

const ITEM: ReconcileItem = { workId: "w1", title: "work", kind: "confirm", reason: "reconcile_confirm_no_report", status: "submitted", commandId: "c1", commandSeq: 1, evidence: { seq: 1 }, at: "2026-11-04T00:00:00.000Z" };

function deps(gcDeps = fakeDeps(world()), items: ReconcileItem[] = []): RegistryDeps {
	return {
		gc: { roots: ROOTS, deps: gcDeps },
		orphan: { kind: "checkout", tmp: "/t", user: "u", processes: () => [], exists: () => false, protectedPids: () => [], terminate: () => {} },
		worktree: { now: () => NOW, workRepos: () => [], unfinishedWorkCwds: () => [], git: async () => ({ code: 1, stdout: "" }), mtimeMs: () => null, usedByProcess: async () => null, trash: async () => ({ ok: false, method: "trash", error: "no" }) },
		docker: { installKind: "npm", run: async (args) => args[0] === "system" ? { code: 0, stdout: `{"Type":"Build Cache","Size":"1.5GB"}\n`, stderr: "" } : { code: 0, stdout: "", stderr: "" }, now: () => NOW },
		reconcile: { items: () => items },
	};
}

function setup(options: { gcDeps?: ReturnType<typeof fakeDeps>; items?: ReconcileItem[]; attachments?: RegistryDeps["attachments"] } = {}) {
	const gcDeps = options.gcDeps ?? fakeDeps(world());
	const home = temp();
	const audit = createAudit(auditPath(home));
	const collectors = registry({ ...deps(gcDeps, options.items), ...(options.attachments ? { attachments: options.attachments } : {}) });
	const housekeeping = serialize(createHousekeeping({ collectors, audit, now: () => NOW }));
	const ctx = { housekeeping, kind: "npm" as const, audit, collectors: collectors.map((c) => c.name) };
	const call = async (method: string, path: string, body?: unknown) => {
		const req = new Request(`http://127.0.0.1${path}`, { method, ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }) });
		const res = await handleHousekeeping(req, ctx);
		return res === null ? null : { status: res.status, body: await res.json() as any };
	};
	return { call, gcDeps, home, audit };
}

test("the registry keeps the six ported kinds first and appends the new collectors", () => {
	expect(registry(deps()).map((c) => c.name)).toEqual([
		"db-backup", "agent-trash", "omo-version", "update-file", "temp-dir", "rpc-daemon", "agent-file-trash", "agent-drafts",
		"orphan-test-process", "worktree", "docker-image", "docker-build-cache", "reconcile-work",
	]);
});

test("GET /api/gc deep-equals the base GcReport shape for a fixture home", async () => {
	const { call } = setup();
	const res = await call("GET", "/api/gc");
	const base = await gc.report(ROOTS, fakeDeps(world()));
	expect(base.total).toBe(6);
	expect(res).toEqual({ status: 200, body: JSON.parse(JSON.stringify(base)) });
});

test("POST /api/gc/clean takes the old {ids, kinds} body and answers the old shape", async () => {
	const { call, gcDeps } = setup();
	expect(await call("POST", "/api/gc/clean", {})).toEqual({ status: 400, body: { error: "selection_required" } });
	expect(await call("POST", "/api/gc/clean", { kinds: ["nope"] })).toEqual({ status: 400, body: { error: "selection_required" } });
	const res = await call("POST", "/api/gc/clean", { kinds: ["db-backup"], ids: ["gone"] });
	expect(res!.status).toBe(200);
	expect(res!.body.cleaned.map((c: gc.GcCandidate) => [c.kind, c.target])).toEqual([
		["db-backup", `${ROOTS.backups}/predeploy-10.sqlite`], ["db-backup", `${ROOTS.backups}/predeploy-11.sqlite`],
	]);
	expect(Object.keys(res!.body).sort()).toEqual(["cleaned", "failed", "missing"]);
	expect(res!.body.cleaned[0]).toEqual({ id: `db-backup:${ROOTS.backups}/predeploy-10.sqlite`, kind: "db-backup", target: `${ROOTS.backups}/predeploy-10.sqlite`, reason: expect.any(String), ageMs: 50 * DAY, bytes: 4096 });
	expect(res!.body.missing).toEqual(["gone"]);
	expect(gcDeps.removed).toEqual([`${ROOTS.backups}/predeploy-10.sqlite`, `${ROOTS.backups}/predeploy-11.sqlite`]);
});

test("GET /api/housekeeping scans at web_open and reports both roles", async () => {
	const { call } = setup({ items: [ITEM] });
	const res = await call("GET", "/api/housekeeping");
	expect(res!.status).toBe(200);
	const { kind, roles } = res!.body;
	expect(kind).toBe("npm");
	expect(roles.gc.total).toBe(6);
	expect(roles.gc.bytes).toBe(6 * 4096);
	expect(roles.gc.counts).toEqual({ "db-backup": 2, "agent-trash": 1, "omo-version": 1, "update-file": 1, "temp-dir": 1, "rpc-daemon": 0, "agent-file-trash": 0, "agent-drafts": 0, "orphan-test-process": 0, worktree: 0, "docker-image": 0, "docker-build-cache": 0 });
	expect(roles.gc.candidates[0]).toMatchObject({ collector: "db-backup", verdict: { kind: "act" }, confirmation: "operator", reversibility: "trash" });
	expect(roles.gc.kept).toEqual([{ id: "docker-build-cache", collector: "docker-build-cache", target: "docker build cache", why: "shared_with_other_projects", bytes: 1_500_000_000, reversibility: "irreversible" }]);
	expect(roles.reconcile.total).toBe(1);
	expect(roles.reconcile.counts).toEqual({ "reconcile-work": 1 });
	expect(roles.reconcile.candidates).toEqual([expect.objectContaining({ id: "reconcile:reconcile_confirm_no_report:c1", target: "w1", confirmation: "operator_via_main", reversibility: "state_reopen" })]);
	expect(roles.gc.collectors.find((c: { name: string }) => c.name === "db-backup")).toMatchObject({ trigger: "web_open", error: null });
});

test("?trigger=doctor runs the doctor scan; any other trigger value is 400 bad_trigger", async () => {
	const { call } = setup({ items: [ITEM] });
	const res = await call("GET", "/api/housekeeping?trigger=doctor");
	expect(res!.body.roles.gc.collectors.find((c: { name: string }) => c.name === "worktree").trigger).toBe("doctor");
	// reconcile-work has no doctor trigger: never scanned yet.
	expect(res!.body.roles.reconcile.collectors).toEqual([{ name: "reconcile-work", confirmation: "operator_via_main", reversibility: "state_reopen", scannedAt: null, trigger: null, error: null }]);
	expect(res!.body.roles.reconcile.total).toBe(0);
	for (const bad of ["start", "web_open", "", "x"]) expect(await call("GET", `/api/housekeeping?trigger=${bad}`)).toEqual({ status: 400, body: { error: "bad_trigger" } });
});

test("POST /api/housekeeping/clean validates the body and cleans only the picked ids", async () => {
	const { call, gcDeps } = setup({ items: [ITEM] });
	for (const body of [{}, { ids: [] }, { ids: [1] }, { collectors: "db-backup" }, null, "not json", []]) {
		expect(await call("POST", "/api/housekeeping/clean", body)).toEqual({ status: 400, body: { error: "selection_required" } });
	}
	expect(await call("POST", "/api/housekeeping/clean", { collectors: ["nope"] })).toEqual({ status: 400, body: { error: "unknown_collector" } });
	const id = `db-backup:${ROOTS.backups}/predeploy-11.sqlite`;
	const res = await call("POST", "/api/housekeeping/clean", { ids: [id, "reconcile:reconcile_confirm_no_report:c1"] });
	expect(res!.status).toBe(200);
	expect(res!.body.cleaned.map((c: Candidate) => c.id)).toEqual([id]);
	expect(res!.body.failed).toEqual([{ id: "reconcile:reconcile_confirm_no_report:c1", error: "confirm_through_main" }]);
	expect(gcDeps.removed).toEqual([`${ROOTS.backups}/predeploy-11.sqlite`]);
	const cache = await call("POST", "/api/housekeeping/clean", { collectors: ["docker-build-cache"] });
	expect(cache!.body).toEqual({ cleaned: [], failed: [], kept: [{ id: "docker-build-cache", why: "shared_with_other_projects" }], missing: [] });
});

test("GET /api/housekeeping/audit returns the last N lines, default 100, capped at 1000", async () => {
	const { call, home } = setup();
	const file = auditPath(home);
	mkdirSync(dirname(file), { recursive: true });
	const line = (i: number): AuditLine => ({ at: `t${i}`, trigger: null, actor: "operator", collector: "db-backup", id: `i${i}`, target: null, verdict: "act", evidence: null, method: "trash", ok: true });
	writeFileSync(file, Array.from({ length: 1005 }, (_, i) => JSON.stringify(line(i))).join("\n") + "\n");
	const all = await call("GET", "/api/housekeeping/audit?limit=5000");
	expect(all!.body.lines).toHaveLength(1000);
	expect(all!.body.lines.at(-1).id).toBe("i1004");
	expect((await call("GET", "/api/housekeeping/audit"))!.body.lines).toHaveLength(100);
	expect((await call("GET", "/api/housekeeping/audit?limit=3"))!.body.lines.map((l: AuditLine) => l.id)).toEqual(["i1002", "i1003", "i1004"]);
	for (const bad of ["0", "-1", "abc", "1.5", ""]) expect(await call("GET", `/api/housekeeping/audit?limit=${bad}`)).toEqual({ status: 400, body: { error: "bad_limit" } });
});

test("other paths and methods are not handled", async () => {
	const { call } = setup();
	expect(await call("GET", "/api/other")).toBeNull();
	expect(await call("POST", "/api/housekeeping")).toBeNull();
	expect(await call("GET", "/api/housekeeping/clean")).toBeNull();
});

function deferred() {
	let resolve!: () => void;
	const promise = new Promise<void>((r) => { resolve = r; });
	return { promise, resolve };
}

test("serialize never runs two scans or cleans at once and joins a queued scan of the same trigger", async () => {
	const log: string[] = [];
	const gates = [deferred(), deferred()];
	let finds = 0;
	const collector: BoundCollector = {
		name: "slow", role: "gc", triggers: ["web_open", "work_event"], confirmation: "operator", reversibility: "trash",
		async find() {
			const n = finds++;
			log.push(`start${n}`);
			if (n < gates.length) await gates[n]!.promise;
			log.push(`end${n}`);
			return [];
		},
		judge: async () => ({ kind: "keep", why: "x" }),
		act: async () => ({ ok: true, method: "trash" }),
	};
	const hk: Housekeeping = serialize(createHousekeeping({ collectors: [collector], audit: { append() {} }, now: () => NOW }));
	const first = hk.scan("web_open");
	const second = hk.scan("work_event");
	const joined = hk.scan("work_event");
	const cleaning = hk.clean({ collectors: ["slow"] }, "operator");
	expect(joined).toBe(second);
	await Promise.resolve();
	expect(log).toEqual(["start0"]);
	gates[0]!.resolve();
	await first;
	gates[1]!.resolve();
	await Promise.all([second, joined, cleaning]);
	expect(log).toEqual(["start0", "end0", "start1", "end1", "start2", "end2"]);
	expect(finds).toBe(3);
});

test("a failing scan does not block the next queued call", async () => {
	let n = 0;
	const collector: BoundCollector = {
		name: "c", role: "gc", triggers: ["web_open"], confirmation: "operator", reversibility: "trash",
		find: async () => [], judge: async () => ({ kind: "keep", why: "x" }), act: async () => ({ ok: true, method: "trash" }),
	};
	const base = createHousekeeping({ collectors: [collector], audit: { append() {} }, now: () => NOW });
	const hk = serialize({ ...base, scan: async (t) => { if (n++ === 0) throw new Error("boom"); return base.scan(t); } });
	await expect(hk.scan("web_open")).rejects.toThrow("boom");
	expect(await hk.scan("web_open")).toHaveLength(1);
});

// Bug 702: the size of the conversation that stopped the operator's gateway for minutes when the web settings opened. Every record
// that belongs to no attachment is broken on disk, so reading a single one of them fails the scan at once, whatever the Mac's load.
test("GET /api/housekeeping over 180,000 records reads none of the 10,000 deliveries that belong to no attachment", async () => {
	await withRig({ store, engine: housekeepingEngine, registry: housekeepingRegistry, cleanup: attachmentCleanup }, async (rig) => {
		const free = attachment(rig.store, uuid(1));
		const open = message(rig.store), done = message(rig.store);
		const waiting = attachment(rig.store, uuid(2), [{ seq: open }]), settled = attachment(rig.store, uuid(3), [{ seq: done }]);
		input(rig.store, open);
		settle(rig.store, "main.input.ack", input(rig.store, done));
		dbOf(rig.store).exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<180000), base(seq) AS (SELECT max(seq) FROM events)
			INSERT INTO events (conv,type,data,ts) SELECT 'main', CASE i%18 WHEN 0 THEN 'main.input' WHEN 1 THEN 'main.input.ack' WHEN 17 THEN 'message.user' ELSE 'progress.update' END,
				CASE i%18 WHEN 0 THEN json_object('pad','${MARK}','origin','user','input_ref',json_object('message_seq',seq+i-1)) WHEN 1 THEN json_object('pad','${MARK}','input_seq',seq+i-1)
					ELSE json_object('pad','${MARK}','text','x') END, '2026-12-23' FROM n, base`);
		expect(rig.reopen()).toBe(180_000);
		const service = new AttachmentService({ store: rig.store, runtimeHome: temp(), selector: null, helper: null, bindings: new ManagedBindings(rig.store), emit: () => {}, agentExists: () => true });
		const res = await setup({ attachments: service.housekeeping }).call("GET", "/api/housekeeping");
		expect(res!.status).toBe(200);
		const { candidates, kept, collectors } = res!.body.roles.gc;
		expect(collectors.filter((c: { error: string | null }) => c.error !== null)).toEqual([]);
		const ids = (rows: { id: string; collector: string }[]) => rows.filter((row) => row.collector === "attachment-cleanup").map((row) => row.id);
		expect(ids(candidates)).toEqual([`attachment-cleanup:${free}`, `attachment-cleanup:${settled}`]);
		expect(ids(kept)).toEqual([`attachment-cleanup:${waiting}`]);
	});
}, 60_000);
