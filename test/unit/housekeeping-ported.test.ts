import { expect, test } from "bun:test";
import type { AuditLine } from "../../src/housekeeping/audit.ts";
import { createHousekeeping } from "../../src/housekeeping/engine.ts";
import { bind, GC_COLLECTORS } from "../../src/housekeeping/registry.ts";
import type { GcContext } from "../../src/housekeeping/collectors/shared.ts";
import * as gc from "../../src/gc.ts";
import type { GcEntry } from "../../src/gc.ts";
import { fakeDeps, ROOTS } from "./gc.guards.ts";

// Todo 3 of the housekeeping plan: the six existing cleanup kinds run as collectors of the engine.

const DAY = 86_400_000;
const gcRegistry = (deps: { gc: GcContext }) => GC_COLLECTORS.map((c) => bind(c, deps.gc));
const NOW = 1_800_000_000_000;
const file = (name: string, ageMs: number): GcEntry => ({ name, type: "file", mtimeMs: NOW - ageMs });
const dir = (name: string, ageMs: number): GcEntry => ({ name, type: "dir", mtimeMs: NOW - ageMs });
const backups = (count: number) => Array.from({ length: count }, (_, i) => file(`predeploy-${String(i).padStart(2, "0")}.sqlite`, (40 + i) * DAY));

function world(units: Parameters<typeof fakeDeps>[0]["units"] = [{ version: "5.1.10-zgw", verdict: "stop", pids: [700, 701], ageMs: DAY, rssKb: 2 }]) {
	return {
		dirs: {
			[ROOTS.backups]: backups(12),
			[ROOTS.update]: [file("a.log", 9 * DAY)],
			[ROOTS.tmp]: [dir("zgw-a", 9 * DAY)],
			[ROOTS.omo]: [{ name: "current", type: "link" as const, mtimeMs: NOW }, dir("5.1.30-zgw", DAY), dir("5.1.19-zgw", 2 * DAY), dir("5.0.1", 9 * DAY)],
			[`${ROOTS.agents}/.trash`]: [dir("legacy-entry", 40 * DAY)],
		},
		links: { [`${ROOTS.omo}/current`]: "5.1.30-zgw" },
		units,
	};
}

function engine(deps = fakeDeps(world())) {
	const lines: AuditLine[] = [];
	const hk = createHousekeeping({ collectors: gcRegistry({ gc: { roots: ROOTS, deps } }), audit: { append: (line) => void lines.push(line) }, now: () => NOW });
	return { hk, deps, lines };
}

test("the registry holds the six ported kinds in report order, then the agent file kinds, with the plan's static properties", () => {
	const { hk } = engine();
	expect(hk.report().map((c) => [c.name, c.role, c.confirmation, c.reversibility])).toEqual([
		["db-backup", "gc", "operator", "trash"],
		["agent-trash", "gc", "operator", "trash"],
		["omo-version", "gc", "operator", "trash"],
		["update-file", "gc", "operator", "trash"],
		["temp-dir", "gc", "operator", "trash"],
		["rpc-daemon", "gc", "auto", "process_none"],
		["agent-file-trash", "gc", "operator", "trash"],
		["agent-drafts", "gc", "operator", "trash"],
	]);
	const bound = gcRegistry({ gc: { roots: ROOTS, deps: fakeDeps({}) } });
	// Bugs 62 and 704: only the daemons are looked at again and again.
	for (const c of bound) expect([...c.triggers].sort()).toEqual((["daemon_look", "doctor", "start", "update_end", "web_open"] as const).filter((trigger) => trigger !== "daemon_look" || c.name === "rpc-daemon"));
});

test("scan(start) sends SIGTERM to an old rpc daemon without a selection and audits it", async () => {
	const { hk, deps, lines } = engine();
	await hk.scan("start");
	expect(deps.terminated).toEqual([700, 701]);
	expect(lines.map((l) => [l.collector, l.id, l.actor, l.trigger, l.method, l.ok])).toEqual([["rpc-daemon", "rpc-daemon:5.1.10-zgw:700", "auto", "start", "sigterm", true]]);
});

test("scan never acts on db-backup or the other operator kinds; they are only listed", async () => {
	const { hk, deps } = engine();
	const scanned = await hk.scan("web_open");
	expect(deps.removed).toEqual([]);
	const backup = scanned.find((c) => c.name === "db-backup")!;
	expect(backup.items.map((i) => [i.candidate.id, i.verdict.kind, i.result])).toEqual([
		[`db-backup:${ROOTS.backups}/predeploy-10.sqlite`, "act", undefined],
		[`db-backup:${ROOTS.backups}/predeploy-11.sqlite`, "act", undefined],
	]);
});

test("collectors find the same candidates as the base findCandidates for a fixture home", async () => {
	const { hk } = engine(fakeDeps(world()));
	const scanned = await hk.scan("doctor");
	const fromCollectors = scanned.flatMap((c) => c.items.map((i) => [i.candidate.id, i.candidate.collector, i.candidate.target, i.candidate.bytes])).sort();
	const base = (await gc.findCandidates(ROOTS, fakeDeps(world()))).map((c) => [c.id, c.kind, c.target, c.bytes]).sort();
	expect(base).toHaveLength(7);
	expect(fromCollectors).toEqual(base);
});

test("an operator clean re-judges: a backup that is no longer old enough is kept, a picked one goes to the trash", async () => {
	const deps = fakeDeps(world());
	const { hk, lines } = engine(deps);
	await hk.scan("web_open");
	const result = await hk.clean({ ids: [`db-backup:${ROOTS.backups}/predeploy-11.sqlite`] }, "operator");
	expect(deps.removed).toEqual([`${ROOTS.backups}/predeploy-11.sqlite`]);
	expect(result.cleaned.map((c) => c.id)).toEqual([`db-backup:${ROOTS.backups}/predeploy-11.sqlite`]);
	expect(lines.filter((l) => l.actor === "operator").map((l) => [l.collector, l.method, l.ok])).toEqual([["db-backup", "trash", true]]);
	const candidate = { id: `db-backup:${ROOTS.backups}/gone.sqlite`, collector: "db-backup", target: `${ROOTS.backups}/gone.sqlite`, reason: "", ageMs: null, bytes: null };
	const backup = gcRegistry({ gc: { roots: ROOTS, deps } }).find((c) => c.name === "db-backup")!;
	expect((await backup.judge(candidate)).kind).toBe("keep");
});

test("a checkout lists DB backups only, and the trash method reported by remove reaches the audit", async () => {
	const deps = { ...fakeDeps(world()), remove: () => ({ ok: true, method: "deleted" as const, why: "no_macos_trash" }) };
	const lines: AuditLine[] = [];
	const hk = createHousekeeping({ collectors: gcRegistry({ gc: { roots: { ...ROOTS, kind: "checkout" }, deps } }), audit: { append: (line) => void lines.push(line) }, now: () => NOW });
	const scanned = await hk.scan("start");
	expect(scanned.filter((c) => c.items.length > 0).map((c) => c.name)).toEqual(["db-backup"]);
	expect(deps.terminated).toEqual([]);
	await hk.clean({ collectors: ["db-backup"] }, "operator");
	expect(lines.map((l) => [l.collector, l.method, l.ok])).toEqual([["db-backup", "deleted", true], ["db-backup", "deleted", true]]);
});

test("an unreadable current link makes omo-version list nothing", async () => {
	const { hk } = engine(fakeDeps({ ...world(), links: {} }));
	const scanned = await hk.scan("web_open");
	expect(scanned.find((c) => c.name === "omo-version")!.items).toEqual([]);
});

test("an rpc daemon whose verdict changed before the act is kept and not signalled", async () => {
	const deps = fakeDeps(world());
	const daemon = gcRegistry({ gc: { roots: ROOTS, deps } }).find((c) => c.name === "rpc-daemon")!;
	const [found] = await daemon.find();
	const changed = gcRegistry({ gc: { roots: ROOTS, deps: fakeDeps(world([{ version: "5.1.10-zgw", verdict: "live-client", pids: [700], ageMs: DAY, rssKb: 2 }])) } }).find((c) => c.name === "rpc-daemon")!;
	expect((await changed.judge(found!)).kind).toBe("keep");
	expect(deps.terminated).toEqual([]);
});
