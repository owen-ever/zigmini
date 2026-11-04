import { afterEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import * as gc from "../../src/gc.ts";
import { moveToTrash, systemTrashTools, type TrashTools } from "../../src/housekeeping/trash.ts";

const ROOT = join(import.meta.dir, "../..");
const DAY = 86_400_000;
const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function root(): string {
	const dir = mkdtempSync(join(tmpdir(), "zgw-trash-test-"));
	dirs.push(dir);
	return dir;
}

function checkoutTools(runs: string[][]): TrashTools {
	return { env: {}, exists: () => false, run: async (argv) => { runs.push([...argv]); return { code: 0, stderr: "" }; } };
}

test("without trash and osascript only db-backup is deleted (no_macos_trash); every other collector fails and keeps the file", async () => {
	const dir = root();
	const backup = join(dir, "old.sqlite");
	const temp = join(dir, "zgw-old");
	writeFileSync(backup, "x");
	mkdirSync(temp);
	const runs: string[][] = [];
	expect(await moveToTrash(backup, "db-backup", checkoutTools(runs))).toEqual({ ok: true, method: "deleted", why: "no_macos_trash" });
	expect(existsSync(backup)).toBe(false);
	for (const collector of ["temp-dir", "omo-version", "update-file", "agent-trash", ""]) {
		const result = await moveToTrash(temp, collector, checkoutTools(runs));
		expect(result.ok).toBe(false);
		expect(result.error).toBe("no_macos_trash");
	}
	expect(existsSync(temp)).toBe(true);
	expect(runs).toEqual([]);
});

test("relative paths and paths with a .. segment are rejected before anything runs, and the file stays", async () => {
	const dir = root();
	const file = join(dir, "keep.txt");
	writeFileSync(file, "x");
	const runs: string[][] = [];
	const tools: TrashTools = { env: {}, exists: () => true, run: async (argv) => { runs.push([...argv]); return { code: 0, stderr: "" }; } };
	for (const path of ["keep.txt", "./keep.txt", `${dir}/../${dir.split("/").pop()}/keep.txt`, `${dir}/sub/..`]) {
		const result = await moveToTrash(path, "db-backup", tools);
		expect(result).toEqual({ ok: false, method: "trash", error: "path_rejected" });
	}
	expect(runs).toEqual([]);
	expect(existsSync(file)).toBe(true);
});

test("the trash command gets the path as one argument, osascript is the fallback, and a non-zero exit is a failure", async () => {
	const path = "/qa/home/data/backups/it's \"odd\" $(x).sqlite";
	const runs: string[][] = [];
	const ok: TrashTools = { env: {}, exists: (bin) => bin === "/usr/bin/trash", run: async (argv) => { runs.push([...argv]); return { code: 0, stderr: "" }; } };
	expect(await moveToTrash(path, "temp-dir", ok)).toEqual({ ok: true, method: "trash" });
	expect(runs.pop()).toEqual(["/usr/bin/trash", path]);
	const finder: TrashTools = { ...ok, exists: (bin) => bin === "/usr/bin/osascript" };
	expect(await moveToTrash(path, "temp-dir", finder)).toEqual({ ok: true, method: "trash" });
	const script = runs.pop()!;
	expect(script[0]).toBe("/usr/bin/osascript");
	expect(script.at(-1)).toBe(path);
	expect(script.slice(1, -1).join("\n")).not.toContain(path);
	const failing: TrashTools = { ...ok, run: async () => ({ code: 2, stderr: "no such file" }) };
	expect(await moveToTrash(path, "temp-dir", failing)).toEqual({ ok: false, method: "trash", error: "trash_exit_2: no such file" });
	const env: TrashTools = { ...ok, env: { ZGW_TRASH_BIN: "/qa/fake-trash" } };
	await moveToTrash(path, "temp-dir", env);
	expect(runs.pop()).toEqual(["/qa/fake-trash", path]);
});

test("ZGW_TRASH_BIN runs a real test program with the path as argv[1]; a program that cannot start is a failure", async () => {
	const dir = root();
	const bin = join(dir, "fake-trash");
	const bin2 = join(dir, "failing-trash");
	writeFileSync(bin, `#!${process.execPath}\nrequire("node:fs").renameSync(process.argv[2], require("node:path").join(${JSON.stringify(dir)}, "Trash"));\n`);
	writeFileSync(bin2, `#!${process.execPath}\nprocess.exit(3);\n`);
	chmodSync(bin, 0o755);
	chmodSync(bin2, 0o755);
	const file = join(dir, "x.sqlite");
	writeFileSync(file, "x");
	expect(await moveToTrash(file, "temp-dir", { ...systemTrashTools(), env: { ZGW_TRASH_BIN: bin } })).toEqual({ ok: true, method: "trash" });
	expect([existsSync(file), existsSync(join(dir, "Trash"))]).toEqual([false, true]);
	writeFileSync(file, "x");
	const failing = await moveToTrash(file, "temp-dir", { ...systemTrashTools(), env: { ZGW_TRASH_BIN: bin2 } });
	expect([failing.ok, failing.error?.startsWith("trash_exit_3")]).toEqual([false, true]);
	const missing = await moveToTrash(file, "temp-dir", { ...systemTrashTools(), env: { ZGW_TRASH_BIN: join(dir, "absent") } });
	expect(missing.ok).toBe(false);
	expect(existsSync(file)).toBe(true);
});

test("systemGcDeps.remove hands the path to the injected trash instead of deleting it, and a trash failure fails the clean", async () => {
	const dir = root();
	const home = join(dir, "home");
	const roots: gc.GcRoots = { kind: "npm", home, backups: join(home, "data/backups"), omo: join(home, "omo"), update: join(home, "update"), tmp: join(home, "tmp"), agents: join(home, "agents") };
	const bin = join(dir, "Trash");
	for (const folder of [roots.backups, bin]) mkdirSync(folder, { recursive: true });
	for (let i = 0; i < 11; i++) {
		writeFileSync(join(roots.backups, `b${i}.sqlite`), "x");
		const at = (Date.now() - (40 + i) * DAY) / 1000;
		utimesSync(join(roots.backups, `b${i}.sqlite`), at, at);
	}
	const calls: [string, string][] = [];
	const trash = async (path: string, collector: string) => {
		calls.push([path, collector]);
		renameSync(path, join(bin, path.split("/").pop()!));
		return { ok: true, method: "trash" as const };
	};
	const deps = gc.systemGcDeps(ROOT, {}, trash);
	const result = await gc.clean(roots, { ...deps, commands: () => [], rpcUnits: () => [] }, { ids: [], kinds: ["db-backup"] });
	expect(result.cleaned.map((c) => c.target)).toEqual([join(roots.backups, "b10.sqlite")]);
	expect(calls).toEqual([[join(roots.backups, "b10.sqlite"), "db-backup"]]);
	expect(readdirSync(bin)).toEqual(["b10.sqlite"]);
	const refused = gc.systemGcDeps(ROOT, {}, async () => ({ ok: false, method: "trash" as const, error: "no_macos_trash" }));
	writeFileSync(join(roots.backups, "b10.sqlite"), "x");
	const at = (Date.now() - 50 * DAY) / 1000;
	utimesSync(join(roots.backups, "b10.sqlite"), at, at);
	const failed = await gc.clean(roots, { ...refused, commands: () => [], rpcUnits: () => [] }, { ids: [], kinds: ["db-backup"] });
	expect(failed.failed).toEqual([{ id: `db-backup:${join(roots.backups, "b10.sqlite")}`, error: "no_macos_trash" }]);
	expect(existsSync(join(roots.backups, "b10.sqlite"))).toBe(true);
});

test.skipIf(!existsSync("/usr/bin/trash"))("a real temp file goes to the macOS Trash and is moved back out", async () => {
	const dir = root();
	const name = `zgw-trash-real-${process.pid}-${Date.now()}.txt`;
	const file = join(dir, name);
	writeFileSync(file, "housekeeping trash test");
	expect(await moveToTrash(file, "temp-dir")).toEqual({ ok: true, method: "trash" });
	expect(existsSync(file)).toBe(false);
	const userTrash = join(homedir(), ".Trash");
	try {
		expect(readdirSync(userTrash)).toContain(name);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EPERM") throw error;
		console.log("housekeeping-trash: reading ~/.Trash failed with EPERM (no Full Disk Access); asserted gone-from-source + ok");
	}
	try {
		renameSync(join(userTrash, name), join(dir, name));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EPERM") throw error;
		console.log(`housekeeping-trash: moving ~/.Trash/${name} back failed with EPERM; it stays in the Trash`);
		return;
	}
	expect(existsSync(join(dir, name))).toBe(true);
	console.log("housekeeping-trash: moved the file back out of ~/.Trash to the test root");
});
