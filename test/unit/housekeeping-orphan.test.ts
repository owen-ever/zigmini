import { expect, test } from "bun:test";
import { createHousekeeping } from "../../src/housekeeping/engine.ts";
import type { AuditLine } from "../../src/housekeeping/audit.ts";
import { bind } from "../../src/housekeeping/registry.ts";
import {
	orphanTestProcess, parseLaunchctlPid, parseProcesses, systemOrphanDeps, type OrphanDeps, type OrphanProcess,
} from "../../src/housekeeping/collectors/orphan-test-process.ts";

const TMP = "/var/folders/xx/T/";
const ME = "tester";

function proc(pid: number, args: string, over: Partial<OrphanProcess> = {}): OrphanProcess {
	return { pid, ppid: 1, user: ME, args, ...over };
}

interface Fake extends OrphanDeps { signals: number[]; checked: string[] }

function fake(processes: OrphanProcess[] | null, options: { present?: string[]; unreadable?: string[]; protected?: number[] | null; kind?: "npm" | "checkout" } = {}): Fake {
	const signals: number[] = [];
	const checked: string[] = [];
	return {
		kind: options.kind ?? "npm",
		tmp: TMP,
		user: ME,
		processes: () => processes,
		exists: (path) => {
			checked.push(path);
			if (options.unreadable?.includes(path)) return null;
			return options.present?.includes(path) ?? false;
		},
		protectedPids: () => (options.protected === undefined ? [] : options.protected),
		terminate: (pid) => {
			signals.push(pid);
		},
		signals,
		checked,
	};
}

async function verdicts(deps: Fake) {
	const out = [];
	for (const c of await orphanTestProcess.find(deps)) out.push({ c, v: await orphanTestProcess.judge(c, deps) });
	return out;
}

const ORPHAN = `/usr/bin/fake-docker --root ${TMP}zgw-contract-abc/run`;

test("collector properties follow the plan table", () => {
	expect(orphanTestProcess.name).toBe("orphan-test-process");
	expect(orphanTestProcess.role).toBe("gc");
	expect(orphanTestProcess.triggers).toEqual(["start", "update_end", "web_open", "doctor"]);
	expect(orphanTestProcess.confirmation).toBe("auto");
	expect(orphanTestProcess.reversibility).toBe("process_none");
});

test("ppid 1 + missing zgw temp path -> act", async () => {
	const deps = fake([proc(4242, ORPHAN)]);
	const [only, ...rest] = await verdicts(deps);
	expect(rest).toEqual([]);
	expect(only?.c.id).toBe("orphan-test-process:4242");
	expect(only?.c.collector).toBe("orphan-test-process");
	expect(only?.v.kind).toBe("act");
	expect(deps.checked).toContain(`${TMP}zgw-contract-abc`);
});

test("a missing zigmini- temp path also counts", async () => {
	const deps = fake([proc(77, `bun ${TMP}zigmini-home-1/x.ts`)]);
	expect((await verdicts(deps)).map((x) => x.v.kind)).toEqual(["act"]);
});

test("ppid != 1 -> keep", async () => {
	const deps = fake([proc(4242, ORPHAN, { ppid: 999 })]);
	expect((await verdicts(deps)).every((x) => x.v.kind === "keep")).toBe(true);
});

test("path exists -> keep", async () => {
	const deps = fake([proc(4242, ORPHAN)], { present: [`${TMP}zgw-contract-abc`] });
	const all = await verdicts(deps);
	expect(all.map((x) => x.v.kind)).toEqual(["keep"]);
});

test("any referenced temp path still present -> keep", async () => {
	const deps = fake([proc(5, `x ${TMP}zgw-gone/a ${TMP}zgw-here/b`)], { present: [`${TMP}zgw-here`] });
	expect((await verdicts(deps)).map((x) => x.v.kind)).toEqual(["keep"]);
});

test("stat failure -> keep", async () => {
	const deps = fake([proc(4242, ORPHAN)], { unreadable: [`${TMP}zgw-contract-abc`] });
	expect((await verdicts(deps)).map((x) => x.v.kind)).toEqual(["keep"]);
});

test("protected pid -> keep", async () => {
	const deps = fake([proc(4242, ORPHAN)], { protected: [4242] });
	expect((await verdicts(deps)).map((x) => x.v.kind)).toEqual(["keep"]);
});

test("unreadable protected pids -> keep", async () => {
	const deps = fake([proc(4242, ORPHAN)], { protected: null });
	expect((await verdicts(deps)).map((x) => x.v.kind)).toEqual(["keep"]);
});

test("ps null -> no candidates", async () => {
	expect(await orphanTestProcess.find(fake(null))).toEqual([]);
});

test("checkout install -> no candidates", async () => {
	expect(await orphanTestProcess.find(fake([proc(4242, ORPHAN)], { kind: "checkout" }))).toEqual([]);
});

test("other users' processes and processes without a temp path are not candidates", async () => {
	const deps = fake([proc(10, ORPHAN, { user: "someone" }), proc(11, "/sbin/launchd"), proc(12, "bun /tmp/zgw-x/a"), proc(1, ORPHAN)]);
	expect(await orphanTestProcess.find(deps)).toEqual([]);
});

test("judge re-reads ps: a pid that is gone or now runs something else -> keep", async () => {
	const live: OrphanProcess[] = [proc(4242, ORPHAN)];
	const deps = { ...fake(null), processes: () => live };
	const [c] = await orphanTestProcess.find(deps);
	if (c === undefined) throw new Error("no candidate");
	live[0] = proc(4242, "/usr/bin/other");
	expect((await orphanTestProcess.judge(c, deps)).kind).toBe("keep");
	live.length = 0;
	expect((await orphanTestProcess.judge(c, deps)).kind).toBe("keep");
	expect((await orphanTestProcess.judge(c, { ...deps, processes: () => null })).kind).toBe("keep");
});

test("act sends SIGTERM (terminate) to the pid only", async () => {
	const deps = fake([proc(4242, ORPHAN)]);
	const [c] = await orphanTestProcess.find(deps);
	if (c === undefined) throw new Error("no candidate");
	expect(await orphanTestProcess.act(c, deps)).toEqual({ ok: true, method: "sigterm" });
	expect(deps.signals).toEqual([4242]);
});

test("act reports a failed signal", async () => {
	const deps = { ...fake([proc(4242, ORPHAN)]), terminate: () => { throw new Error("ESRCH"); } };
	const [c] = await orphanTestProcess.find(deps);
	if (c === undefined) throw new Error("no candidate");
	expect(await orphanTestProcess.act(c, deps)).toEqual({ ok: false, method: "sigterm", error: "ESRCH" });
});

test("QA: engine scan SIGTERMs the fake orphan and leaves a process whose temp path exists untouched", async () => {
	const lines: AuditLine[] = [];
	const deps = fake([proc(4242, ORPHAN), proc(4343, `bun ${TMP}zgw-live/run.ts`)], { present: [`${TMP}zgw-live`] });
	const engine = createHousekeeping({ collectors: [bind(orphanTestProcess, deps)], audit: { append: (l) => { lines.push(l); } }, now: () => 0 });
	await engine.scan("start");
	expect(deps.signals).toEqual([4242]);
	expect(lines.map((l) => [l.id, l.method, l.ok, l.actor])).toEqual([["orphan-test-process:4242", "sigterm", true, "auto"]]);
	await engine.scan("work_event");
	expect(deps.signals).toEqual([4242]);
});

test("parseProcesses reads ps pid/ppid/user/args columns; malformed output is unreadable", () => {
	expect(parseProcesses("  12     1 tester   /usr/bin/x --a b\n 300 12 root /sbin/y\n")).toEqual([
		{ pid: 12, ppid: 1, user: "tester", args: "/usr/bin/x --a b" },
		{ pid: 300, ppid: 12, user: "root", args: "/sbin/y" },
	]);
	expect(parseProcesses("garbage line\n")).toBeNull();
});

test("parseLaunchctlPid reads the PID entry", () => {
	expect(parseLaunchctlPid('{\n\t"Label" = "com.zigmini.gateway";\n\t"PID" = 39486;\n};')).toBe(39486);
	expect(parseLaunchctlPid('{\n\t"Label" = "com.zigmini.bridge";\n};')).toBeNull();
});

test("systemOrphanDeps runs ps/launchctl as argument arrays and protects gateway, bridge, OMO and itself", async () => {
	const calls: string[][] = [];
	const run = async (argv: readonly string[]) => {
		calls.push([...argv]);
		if (argv[0] === "ps") return { code: 0, out: ` 500 1 tester bun /h/omo/v1/bin.js\n 600 1 tester bun /h/omo/current/bin/omo\n 700 1 tester other\n` };
		if (argv.includes("com.zigmini.gateway")) return { code: 0, out: '"PID" = 101;' };
		return { code: 113, out: "" };
	};
	const deps = systemOrphanDeps({ home: "/h", kind: "npm", tmp: TMP, user: ME, run, readlink: () => "v1", selfPid: 42 });
	const pids = await deps.protectedPids();
	expect(pids === null ? null : [...pids].sort((a, b) => a - b)).toEqual([42, 101, 500, 600]);
	expect(calls).toContainEqual(["ps", "-axww", "-o", "pid=,ppid=,user=,args="]);
	expect(calls).toContainEqual(["launchctl", "list", "com.zigmini.gateway"]);
	expect(calls).toContainEqual(["launchctl", "list", "com.zigmini.bridge"]);
	const failing = systemOrphanDeps({ home: "/h", kind: "npm", tmp: TMP, user: ME, run: async () => ({ code: 1, out: "" }), readlink: () => null, selfPid: 42 });
	expect(await failing.processes()).toBeNull();
	expect(await failing.protectedPids()).toBeNull();
});
