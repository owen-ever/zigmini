import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
// The one excluded file is data, not code: the security check allow list, which bug 392 moved from scripts/ into
// src/security/ so generation snapshots carry it. One entry allows a redacted path value that a tracked evidence file
// (and its history) holds, so the value must stay literal (operator decision de7dbc76, 2026-11-20).
const EXCLUDED = new Set(["src/security/secret-scan.allow.json"]);

test("the legacy home name appears in src/ and host TypeScript only as LEGACY_HOME in src/runtime/paths.ts", () => {
	const hits: string[] = [];
	for (const pattern of ["src/**/*", "host/**/*.ts"]) {
		for (const file of new Bun.Glob(pattern).scanSync({ cwd: ROOT, dot: true })) {
			if (EXCLUDED.has(file)) continue;
			readFileSync(join(ROOT, file), "utf8").split("\n").forEach((line, index) => {
				if (line.includes(".zigmini-gateway")) hits.push(`${file}:${index + 1}:${line.trim()}`);
			});
		}
	}
	expect(hits).toHaveLength(1);
	expect(hits[0]).toMatch(/^src\/runtime\/paths\.ts:\d+:export const LEGACY_HOME = "\.zigmini-gateway";$/);
});
