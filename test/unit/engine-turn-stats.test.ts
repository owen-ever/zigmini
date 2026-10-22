import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyPatch } from "../../src/engine/apply-patch.ts";
import { FIXTURES, GUARDS, load, PATCH, SOURCE } from "./engine-turn-stats.guards.ts";

const ROOT = join(import.meta.dir, "../..");

for (const guard of GUARDS) {
	test(guard.name, async () => guard.run(await load(join(ROOT, "src"), ROOT)));
}

test("patch applies exactly to hashed installed TPS source and leaves TUI footer source unchanged", () => {
	// Reconstruct the installed no-final-LF bytes, not a normalized source hash.
	const original = readFileSync(join(ROOT, FIXTURES, "tps.js.txt"), "utf8").replace(/\n$/, "");
	const sources = JSON.parse(readFileSync(join(ROOT, FIXTURES, "sources.json"), "utf8"));
	const changes = applyPatch(readFileSync(join(ROOT, PATCH), "utf8"), () => original);
	const patched = changes.get(SOURCE);
	if (patched === undefined) throw new Error("turn_stats_patch_missing");
	const hash = (text: string) => createHash("sha256").update(text).digest("hex");
	expect(sources).toEqual([{ path: SOURCE, originalSha256: hash(original), patchedSha256: hash(patched) }]);
	expect(patched.slice(patched.indexOf("        if (!ctx.hasUI)"))).toBe(original.slice(original.indexOf("        if (!ctx.hasUI)")));
});
