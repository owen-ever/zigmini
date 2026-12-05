#!/usr/bin/env bun
// Runs the heavy-slot guards of this tree against the host/heavy-slot.ts of another commit (before/after evidence, bug 520).
//   bun run-guards.ts <commit>
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../..");
const commit = process.argv[2] ?? "HEAD";
const { GUARDS } = await import(join(ROOT, "test/unit/heavy-slot.guards.ts"));
const tree = mkdtempSync(join(tmpdir(), "zgw-guards-"));
try {
	for (const file of ["host/heavy-slot.ts", "src/heavy-slots.ts", "src/runtime/paths.ts"]) {
		const text = commit === "WORKTREE" ? await Bun.file(join(ROOT, file)).text()
			: (await Bun.$`git -C ${ROOT} show ${commit}:${file}`.quiet()).stdout.toString();
		mkdirSync(join(tree, file, ".."), { recursive: true });
		writeFileSync(join(tree, file), text);
	}
	const script = join(tree, "host/heavy-slot.ts");
	const hs = await import(script);
	let failed = 0;
	for (const guard of GUARDS) {
		try {
			await guard.run({ hs, script });
			console.log(`PASS ${guard.name}`);
		} catch (error) {
			failed++;
			console.log(`FAIL ${guard.name}: ${String((error as Error).message).split("\n")[0]}`);
		}
	}
	console.log(`GUARDS commit=${commit} total=${GUARDS.length} failed=${failed}`);
} finally {
	rmSync(tree, { recursive: true, force: true });
}
