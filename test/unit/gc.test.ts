import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as gc from "../../src/gc.ts";
import { KIND_LABELS } from "../../web/gc.js";
import { getLanguage, setLanguage } from "../../web/i18n.js";
import * as doctor from "../../src/cli/doctor.ts";
import * as launchd from "../../src/cli/launchd.ts";
import { decisionsJson, etimeMs, type Decision } from "../../host/omo-bridge/rpc-host-gc.ts";
import { doctorSystem } from "./cli-doctor.guards.ts";
import { context } from "./cli-launchd.guards.ts";
import { fakeTrash, GUARDS } from "./gc.guards.ts";
import { agentFileTrashName, agentTrashEntry } from "../../src/agent/files.ts";

const DAY = 86_400_000;
const ROOT = join(import.meta.dir, "../..");
const dirs: string[] = [];
const children: { kill(signal?: number | NodeJS.Signals): void }[] = [];
afterEach(() => {
	for (const child of children.splice(0)) child.kill("SIGTERM");
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

for (const guard of GUARDS) test(`guard (unmutated): ${guard.name}`, () => guard.run(gc));

function age(path: string, days: number): void {
	const at = (Date.now() - days * DAY) / 1000;
	utimesSync(path, at, at);
}

function home(): { home: string; roots: gc.GcRoots } {
	const parent = mkdtempSync(join(tmpdir(), "zgw-gc-test-"));
	dirs.push(parent);
	const homeDir = join(parent, "home");
	const roots: gc.GcRoots = { kind: "npm", home: homeDir, backups: join(homeDir, "data/backups"), omo: join(homeDir, "omo"), update: join(homeDir, "update"), tmp: join(homeDir, "tmp"), agents: join(homeDir, "agents") };
	for (const dir of [roots.backups, roots.omo, roots.update, roots.tmp, join(roots.agents, ".trash")]) mkdirSync(dir, { recursive: true });
	return { home: homeDir, roots };
}

test("on real files: a deleted knowledge file is a candidate 30 days after its name time, whatever the mtimes, and clean moves only it to the Trash", async () => {
	// Given two archived knowledge files; the young one and both folders carry old mtimes.
	const { home: homeDir, roots } = home();
	const dir = join(roots.agents, ".file-trash", "aaaaaaaa");
	mkdirSync(dir, { recursive: true });
	const old = join(dir, agentFileTrashName("source/old.txt", new Date(Date.now() - 31 * DAY).toISOString()));
	const young = join(dir, agentFileTrashName("source/young.txt", new Date(Date.now() - 29 * DAY).toISOString()));
	for (const file of [old, young]) writeFileSync(file, "x");
	for (const path of [young, dir, join(roots.agents, ".file-trash")]) age(path, 90);
	const deps = gc.systemGcDeps(ROOT, { ...process.env, ZIGMINI_HOME: homeDir, ZGW_HEAVY_SLOTS: "off" }, fakeTrash(join(homeDir, "../Trash")));
	// When the report lists candidates, then only the old file is one, under its own kind and never as an archived agent.
	const listed = await gc.report(roots, deps);
	expect([listed.counts["agent-file-trash"], listed.counts["agent-trash"]]).toEqual([1, 0]);
	expect(listed.candidates.filter((c) => c.kind === "agent-file-trash").map((c) => c.target)).toEqual([old]);
	// Then cleaning that kind moves the old file away and keeps the young file and the agent's folder.
	const cleaned = await gc.clean(roots, deps, { ids: [], kinds: ["agent-file-trash"] });
	expect(cleaned.cleaned.map((c) => c.target)).toEqual([old]);
	expect([existsSync(old), existsSync(young), existsSync(dir)]).toEqual([false, true, true]);
});

test("on real files: an agent draft is a candidate 30 days after its updatedAt even with a fresh mtime, and never an archived agent", async () => {
	// Given an old draft just touched, a young draft with an old mtime and an archived old draft.
	const { home: homeDir, roots } = home();
	const drafts = join(roots.agents, ".drafts"), archived = join(roots.agents, ".drafts-trash");
	for (const dir of [drafts, archived]) mkdirSync(dir, { recursive: true });
	const draft = (days: number) => JSON.stringify({ id: "x", source: "---\n", kind: "new", files: [], updatedAt: new Date(Date.now() - days * DAY).toISOString() });
	writeFileSync(join(drafts, "aaaaaaaaaaa1.json"), draft(31));
	writeFileSync(join(drafts, "bbbbbbbbbbb2.json"), draft(29));
	writeFileSync(join(archived, "2026-01-01T00:00:00.000Z-cccccccccccc.json"), draft(40));
	age(join(drafts, "bbbbbbbbbbb2.json"), 90);
	const deps = gc.systemGcDeps(ROOT, { ...process.env, ZIGMINI_HOME: homeDir, ZGW_HEAVY_SLOTS: "off" }, fakeTrash(join(homeDir, "../Trash")));
	// When the report lists candidates, then the two old drafts are agent-drafts candidates only.
	const listed = await gc.report(roots, deps);
	expect([listed.counts["agent-drafts"], listed.counts["agent-trash"], listed.counts["agent-file-trash"]]).toEqual([2, 0, 0]);
	expect(listed.candidates.filter((c) => c.kind === "agent-drafts").map((c) => c.target).sort())
		.toEqual([join(archived, "2026-01-01T00:00:00.000Z-cccccccccccc.json"), join(drafts, "aaaaaaaaaaa1.json")]);
	// Then cleaning that kind keeps the young draft.
	await gc.clean(roots, deps, { ids: [], kinds: ["agent-drafts"] });
	expect(readdirSync(drafts)).toEqual(["bbbbbbbbbbb2.json"]);
});

test("on real files, processes and the rpc-host-gc child: 15 old backups give 5 candidates and 10 stay after cleaning; open and current folders stay", async () => {
	const { home: homeDir, roots } = home();
	for (let i = 0; i < 15; i++) {
		writeFileSync(join(roots.backups, `predeploy-${i}.sqlite`), "x".repeat(2048));
		age(join(roots.backups, `predeploy-${i}.sqlite`), 40 + i);
	}
	for (const version of ["5.1.30-zgw", "5.1.19-zgw", "5.0.1"]) mkdirSync(join(roots.omo, version));
	symlinkSync("5.1.30-zgw", join(roots.omo, "current"));
	writeFileSync(join(roots.omo, "5.0.1", "package.json"), "{}");
	age(join(roots.omo, "5.0.1"), 20);
	const busy = join(roots.tmp, "zgw-busy");
	const idle = join(roots.tmp, "zgw-idle");
	// lsof escapes the Korean letters without a UTF-8 locale and the backslash in every locale.
	const named = join(roots.tmp, "zgw-한글 \\ 작업");
	for (const path of [busy, idle, named]) mkdirSync(path);
	writeFileSync(join(idle, "left"), "x");
	for (const path of [busy, named]) {
		writeFileSync(join(path, "held"), "x");
		const holder = Bun.spawn(["bash", "-c", 'exec 3<"$1"; echo ready; sleep 60', "holder", join(path, "held")], { stdout: "pipe" });
		children.push(holder);
		await holder.stdout.getReader().read();
	}
	for (const path of [busy, idle, named]) age(path, 8);

	const deps = gc.systemGcDeps(ROOT, { ...process.env, ZIGMINI_HOME: homeDir, ZGW_HEAVY_SLOTS: "off" }, fakeTrash(join(homeDir, "../Trash")));
	const listed = await gc.report(roots, deps);
	expect(listed.counts).toEqual({ "db-backup": 5, "omo-version": 1, "update-file": 0, "temp-dir": 1, "rpc-daemon": 0, "agent-trash": 0, "agent-file-trash": 0, "agent-drafts": 0 });
	expect(listed.candidates.filter((c) => c.kind !== "db-backup").map((c) => c.target).sort()).toEqual([join(roots.omo, "5.0.1"), idle]);
	expect(listed.candidates.every((c) => typeof c.bytes === "number" && c.bytes > 0)).toBe(true);
	expect(readdirSync(roots.backups)).toHaveLength(15);

	const result = await gc.clean(roots, deps, { ids: [], kinds: ["db-backup"] });
	expect(result.cleaned).toHaveLength(5);
	expect(readdirSync(join(homeDir, "../Trash"))).toHaveLength(5);
	expect(readdirSync(roots.backups).sort()).toEqual(Array.from({ length: 10 }, (_, i) => `predeploy-${i}.sqlite`).sort());
	expect([existsSync(join(roots.omo, "5.0.1")), existsSync(idle), existsSync(busy), existsSync(named)]).toEqual([true, true, true, true]);
});

test("rpc-host-gc list --json prints every unit as JSON and reads only the given home", async () => {
	const { home: homeDir } = home();
	mkdirSync(join(homeDir, "omo/5.1.30-zgw"), { recursive: true });
	symlinkSync("5.1.30-zgw", join(homeDir, "omo/current"));
	const run = Bun.spawnSync([process.execPath, join(ROOT, "host/omo-bridge/rpc-host-gc.ts"), "list", "--json"],
		{ env: { ...process.env, ZIGMINI_HOME: homeDir }, stdout: "pipe", stderr: "pipe" });
	expect(run.exitCode).toBe(0);
	expect(gc.parseRpcUnits(run.stdout.toString())).toEqual([]);
});

test("ps etime turns into milliseconds and a decision into the JSON src/gc.ts reads", () => {
	expect(etimeMs("05")).toBeNull();
	expect(etimeMs("01:05")).toBe(65_000);
	expect(etimeMs("02:01:05")).toBe((2 * 3600 + 65) * 1000);
	expect(etimeMs("3-02:01:05")).toBe(3 * DAY + (2 * 3600 + 65) * 1000);
	expect(etimeMs("bad")).toBeNull();
	const lead = { pid: 700, ppid: 1, rssKb: 1000, etime: "1-00:00:00", command: "x", version: "5.1.10-zgw", role: "host" as const };
	const child = { ...lead, pid: 701, ppid: 700, rssKb: 24, role: "child" as const };
	const decision: Decision = { unit: { version: "5.1.10-zgw", lead, members: [lead, child] }, verdict: "stop", clients: [] };
	expect(gc.parseRpcUnits(decisionsJson([decision]))).toEqual([{ version: "5.1.10-zgw", verdict: "stop", pids: [700, 701], ageMs: DAY, rssKb: 1024 }]);
});

test("zigmini doctor shows the gateway's candidate count, also from an async source", async () => {
	const report = await doctor.collect(doctorSystem(launchd, { deps: { housekeeping: async () => ({ gc: 7, reconcile: 0 }) } }).deps, context());
	expect(report.gcCandidates).toBe(7);
	expect(report.items.find((item) => item.id === "gc")?.detail).toBe("7개");
	expect(doctor.gcTotal({ total: 4, candidates: [] })).toBe(4);
	for (const body of [null, {}, { total: -1 }, { total: "4" }, { total: 1.5 }]) expect(doctor.gcTotal(body)).toBeNull();
});

test("agent trash GC keeps 29d23h entries and cleans 30d+1m entries", async () => {
	const { roots } = home();
	const trash = join(roots.agents, ".trash");
	const now = Date.now();
	const namedRecent = join(trash, agentTrashEntry("aaaaaaaa", new Date(now - (29 * DAY + 23 * 60 * 60 * 1000)).toISOString()));
	const namedOld = join(trash, agentTrashEntry("bbbbbbbb", new Date(now - (30 * DAY + 60_000)).toISOString()));
	mkdirSync(namedRecent);
	mkdirSync(namedOld);
	age(namedRecent, 90);
	age(namedOld, 1);
	const deps = gc.systemGcDeps(ROOT, { ...process.env, ZIGMINI_HOME: roots.home }, fakeTrash(join(roots.home, "../Trash")));
	const listed = await gc.report(roots, deps);
	expect(listed.counts["agent-trash"]).toBe(1);
	expect(listed.candidates.find((candidate) => candidate.kind === "agent-trash")?.target).toBe(namedOld);
	const cleaned = await gc.clean(roots, deps, { ids: [], kinds: ["agent-trash"] });
	expect(cleaned.cleaned.map((candidate) => candidate.target)).toEqual([namedOld]);
	expect(existsSync(namedRecent)).toBe(true);
	expect(existsSync(namedOld)).toBe(false);
});

test("the web GC view labels agent trash candidates in the chosen web language", () => {
	const before = getLanguage();
	try {
		setLanguage("en");
		expect(KIND_LABELS["agent-trash"]).toBe("Archived agent folder");
		setLanguage("ko");
		expect(KIND_LABELS["agent-trash"]).toBe("에이전트 보관 폴더");
	} finally {
		setLanguage(before);
	}
});

test("the server agent trash reason uses the web label in both languages", () => {
	const reason = gc.REASON_AGENT_TRASH;
	const before = getLanguage();
	try {
		setLanguage("en");
		expect(reason.en.startsWith(`${KIND_LABELS["agent-trash"]} `)).toBe(true);
		setLanguage("ko");
		expect(reason.ko.endsWith(` ${KIND_LABELS["agent-trash"]}`)).toBe(true);
	} finally {
		setLanguage(before);
	}
});

test("the gateway serves /api/housekeeping and the /api/gc adapters on the web port only", async () => {
	const main = await Bun.file(join(ROOT, "src/main.ts")).text();
	const trusted = main.slice(main.indexOf("\tif (trusted) {"), main.indexOf("\t} else {", main.indexOf("\tif (trusted) {")));
	expect(trusted).toContain("await handleHousekeeping(req, housekeepingApi)");
	expect(main.split("handleHousekeeping(").length - 1).toBe(1);
	expect(main).not.toContain("GC_PATH");
});
