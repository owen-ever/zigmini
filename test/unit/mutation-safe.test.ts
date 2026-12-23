import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, supervised } from "../fixtures/mutation.ts";
import { groupTarget, killTree, reapTree, removeTemp, treeTargets } from "../fixtures/mutation-safe.ts";
import { CHILD_REGIONS, CONTROL_REGIONS, RUN_REGIONS, SLOT_REGIONS, SUPERVISOR_REGIONS, TIMING_REGIONS, TREE_REGIONS } from "./mutation-runner.guards.ts";

// Bug 137: a mutant of the supervisor's cleanup list once removed the bun binary. The cleanup code removes only temp dirs
// named zgw-mutant-* under a temp root (/tmp or /var/folders), and it lives outside every mutation region. Decoys stand in
// for system paths; no real system path is ever passed.

function decoys() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "bug137-decoy-")));
	mkdirSync(join(root, "bin"));
	const bun = join(root, "bin", "bun");
	writeFileSync(bun, "#!/bin/sh\nexit 0\n");
	chmodSync(bun, 0o755);
	const temp = join(root, "zgw-mutant-ok");
	mkdirSync(temp);
	const link = join(root, "zgw-mutant-link");
	symlinkSync(join(root, "bin"), link);
	return { root, bun, temp, link, done: () => rmSync(root, { recursive: true, force: true }) };
}

test("bug 137: the supervisor never removes a cleanup path outside a zgw-mutant-* temp dir, not even the command itself", async () => {
	const d = decoys();
	try {
		const child = Bun.spawn(supervised([d.bun], [d.bun, join(d.root, "bin"), d.root, d.link, d.temp]), { stdin: "pipe", stdout: "ignore", stderr: "ignore" });
		expect(await child.exited).toBe(0);
		expect(existsSync(d.bun)).toBe(true);
		expect(existsSync(join(d.root, "bin"))).toBe(true);
		expect(existsSync(d.temp)).toBe(false);
	} finally {
		d.done();
	}
});

test("bug 137: removeTemp removes a zgw-mutant-* temp dir and refuses any other path before touching it", () => {
	const d = decoys();
	try {
		for (const path of [d.bun, join(d.root, "bin"), d.root, d.link, "/", "relative/zgw-mutant-x"]) {
			expect(() => removeTemp(path)).toThrow(/mutation_temp_refused/);
		}
		expect(existsSync(d.bun)).toBe(true);
		removeTemp(d.temp);
		expect(existsSync(d.temp)).toBe(false);
		removeTemp(join(d.root, "zgw-mutant-missing"));
	} finally {
		d.done();
	}
});

// Bug 136: a fake process table. 1 launchd; 10 login shell; 20 this runner (self); 500 the gateway (same user, outside);
// 900 the supervisor this runner started; 901 its child in group 900; 902 an orphan of group 900 under launchd.
const SELF = 20;
const TABLE = ["1 0 1", "10 1 10", "20 10 10", "500 1 500", "501 500 500", "900 20 900", "901 900 900", "902 1 900", "903 901 903"].join("\n");

test("bug 136: no mutation region of the runner suites covers code that sends a signal", () => {
	const mutants = enumerateMutants([...CHILD_REGIONS, ...SUPERVISOR_REGIONS, ...TREE_REGIONS, ...CONTROL_REGIONS, ...SLOT_REGIONS, ...RUN_REGIONS, ...TIMING_REGIONS]);
	expect(mutants.length).toBeGreaterThan(0);
	expect(mutants.filter((mutant) => /process\.kill|killTree|killGroup|\.kill\(/.test(mutant.before)).map((mutant) => mutant.id)).toEqual([]);
	expect(mutants.filter((mutant) => mutant.file.endsWith("mutation-safe.ts"))).toEqual([]);
});

test("bug 136: the tree of a direct child holds only its descendants; launchd, self, ancestors and outside processes never join", () => {
	expect([...treeTargets(TABLE, 900, SELF)].sort()).toEqual([900, 901, 903]);
});

test("bug 136: a root that is pid 1, self, an ancestor, an outside process or not a direct child is refused", () => {
	for (const root of [0, 1, 10, SELF, 500, 501, 901]) expect(() => treeTargets(TABLE, root, SELF)).toThrow(/mutation_kill_refused/);
	expect([...treeTargets(TABLE, 4242, SELF)]).toEqual([]);
});

test("bug 136: a group signal is refused for a group that holds launchd, self or an ancestor", () => {
	expect(groupTarget(TABLE, 900, SELF)).toBe(900);
	expect(groupTarget(TABLE, 4242, SELF)).toBe(null);
	for (const pid of [0, 1, 10, SELF]) expect(() => groupTarget(TABLE, pid, SELF)).toThrow(/mutation_kill_refused/);
});

test("bug 136: killTree with a fake signal function signals only the direct child's tree and groups", async () => {
	const sent: string[] = [];
	await killTree(900, { ps: async () => TABLE, self: SELF, kill: (pid, signal) => { sent.push(`${pid}:${signal}`); } });
	const pids = new Set(sent.map((entry) => Math.abs(Number(entry.split(":")[0]))));
	expect([...pids].sort()).toEqual([900, 901, 903]);
	expect(sent).toContain("-900:SIGKILL");
	await expect(killTree(1, { ps: async () => TABLE, self: SELF, kill: (pid, signal) => { sent.push(`${pid}:${signal}`); } })).rejects.toThrow(/mutation_kill_refused/);
	expect(sent.some((entry) => /^-?(1|10|20|500|501):/.test(entry))).toBe(false);
});

test("bug 136: killTree ends a real child tree and leaves a decoy outside the tree running", async () => {
	const marker = `bug136-${Math.random().toString(36).slice(2)}`;
	const decoy = Bun.spawn(["/usr/bin/perl", "-e", "sleep 60", `${marker}-decoy`], { stdout: "ignore", stderr: "ignore" });
	const root = Bun.spawn(["/usr/bin/perl", "-e", "$| = 1; if (fork) { print qq(ready\\n); sleep 60 } else { sleep 60 }", `${marker}-tree`], { stdout: "pipe", stderr: "ignore" });
	try {
		const reader = root.stdout.getReader();
		expect(new TextDecoder().decode((await reader.read()).value)).toContain("ready");
		await killTree(root.pid);
		await root.exited;
		const listing = await Bun.$`/bin/ps -axo command`.quiet().text();
		expect(listing.includes(`${marker}-tree`)).toBe(false);
		expect(listing.includes(`${marker}-decoy`)).toBe(true);
	} finally {
		decoy.kill("SIGKILL");
		root.kill("SIGKILL");
		await decoy.exited;
	}
});

test("bug 133: reapTree ends an own-group orphan that names a zgw-mutant-* temp dir and refuses any other dir", async () => {
	const d = decoys();
	try {
		const marker = `bug133-reap-${Math.random().toString(36).slice(2)}`;
		const parent = Bun.spawn(["/usr/bin/perl", "-e", "if (fork) { exit } else { setpgrp(0, 0); sleep 30 }", marker, join(d.temp, "x")], { stdout: "ignore", stderr: "ignore" });
		await parent.exited;
		const running = async () => (await Bun.$`/bin/ps -axo command`.quiet().text()).includes(marker);
		expect(await running()).toBe(true);
		await expect(reapTree(d.root)).rejects.toThrow(/mutation_reap_refused/);
		await reapTree(d.temp);
		expect(await running()).toBe(false);
	} finally {
		d.done();
	}
});
