import { expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as ps from "../../src/security/repo-scan.ts";
import * as sc from "../../src/security/scan-cache.ts";
import { writeBaselineAtomic } from "../../src/security/baseline.ts";
import { GUARDS } from "./scan-cache.guards.ts";
import { allowBaseline, withAllowRepo } from "./security-scan-cli-allow.guards.ts";

for (const guard of GUARDS) test(`scan cache: ${guard.name}`, () => guard.run({ ps, sc }), 30_000);

test("zigmini scan reuses the record under its home and still fails on an old finding", () => withAllowRepo(async ({ dir, repo, git }) => {
	writeFileSync(join(repo, "notes.txt"), "zorblax\n");
	git("add", "notes.txt"); git("commit", "-q", "-m", "old");
	writeFileSync(join(repo, "notes.txt"), "clean\n");
	git("commit", "-q", "-am", "clean");
	const baseline = join(dir, "baseline.json"), home = join(dir, "zigmini-home");
	mkdirSync(home);
	expect(writeBaselineAtomic(baseline, allowBaseline([]))).toEqual({ ok: true });
	const run = () => {
		const child = Bun.spawnSync([process.execPath, join(import.meta.dir, "../../src/cli/main.ts"), "scan", repo, "--scope", "git", "--baseline", baseline],
			{ env: { PATH: process.env.PATH, HOME: dir, ZIGMINI_HOME: home, ZGW_PORT: "18659", LANG: "en_US.UTF-8" } });
		const stats = /SCAN_CACHE (\{[^\n]+\})/.exec(child.stderr.toString())?.[1];
		if (stats === undefined) throw new Error(`scan_cache_line_missing: ${child.stderr.toString()}`);
		return { code: child.exitCode, stats: JSON.parse(stats) as sc.ScanCacheStats };
	};
	const first = run();
	expect([first.code, first.stats.state, first.stats.hits]).toEqual([1, "missing", 0]);
	expect(existsSync(sc.scanCacheFile(home))).toBe(true);
	const second = run();
	expect([second.code, second.stats.state, second.stats.read, second.stats.hits]).toEqual([1, "loaded", 1, first.stats.added]);
}), 60_000);
