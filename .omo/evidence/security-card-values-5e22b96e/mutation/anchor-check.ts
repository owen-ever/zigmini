// Resolves every MUTATION_REGIONS entry of the guard files that name a changed source file; prints per-file candidate counts.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.argv[2]!;
const changed = ["src/security/repo-scan.ts", "src/cli/scan.ts", "src/security/git-guard.ts", "src/hub.ts", "src/store.ts", "src/security-check.ts", "src/main.ts"];
const { enumerateMutants } = await import(join(ROOT, "test/fixtures/mutation.ts"));
const files = readdirSync(join(ROOT, "test/unit")).filter((f) => f.endsWith(".guards.ts"))
	.filter((f) => changed.some((c) => readFileSync(join(ROOT, "test/unit", f), "utf8").includes(`file: "${c}"`)));
let failed = 0;
for (const f of files) {
	try {
		const mod = await import(join(ROOT, "test/unit", f));
		const regions = mod.MUTATION_REGIONS ?? [];
		const mine = regions.filter((r: { file: string }) => changed.includes(r.file));
		const count = enumerateMutants(mine).length;
		console.log(`ANCHORS ${f} regions=${mine.length} candidates=${count}`);
	} catch (error) {
		failed++;
		console.log(`ANCHORS_FAIL ${f} ${error instanceof Error ? error.message : String(error)}`);
	}
}
console.log(`ANCHORS_RESULT files=${files.length} failed=${failed}`);
process.exitCode = failed > 0 ? 1 : 0;
