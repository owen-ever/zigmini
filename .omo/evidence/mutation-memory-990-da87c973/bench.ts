// Work da87c973: the wall time of one mutant with the old and the new tool, in turns, so other load hits both alike.
// usage: bun bench-da87c973.ts <old root> <new root>
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [oldRoot, newRoot] = process.argv.slice(2) as [string, string];
const tools = { old: await import(join(oldRoot, "test/fixtures/mutation.ts")), new: await import(join(newRoot, "test/fixtures/mutation.ts")) };
const root = mkdtempSync(join(tmpdir(), "zgw-bench-da87c973-"));
mkdirSync(join(root, "src"));
writeFileSync(join(root, "src/value.ts"), "export const value = () => 1;\n");
writeFileSync(join(root, "guards.ts"), `import { join } from "node:path";
export const load = async (src) => await import(join(src, "value.ts"));
export const GUARDS = [{ name: "value", run: (m) => { if (m.value() !== 1) throw new Error("changed"); } }];
export const LONG = [{ name: "busy", run: (m) => { const end = performance.now() + 900; let n = 0; while (performance.now() < end) n += m.value(); } }];
`);
const before = "export const value = () => 1;";
const mutant = { id: "bench", file: "src/value.ts", line: 1, operator: "none", before, after: before };
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!;

try {
	for (const [name, guards, rounds] of [["shortest mutant", "GUARDS", 120], ["mutant of about 1 s", "LONG", 12]] as const) {
		const times: Record<"old" | "new", number[]> = { old: [], new: [] };
		for (let round = 0; round < rounds; round++) {
			for (const tool of round % 2 === 0 ? ["old", "new"] as const : ["new", "old"] as const) {
				const started = performance.now();
				const result = await tools[tool].runMutant(mutant, { module: join(root, "guards.ts"), guards: [guards], root });
				times[tool].push(performance.now() - started);
				if (result.verdict !== "survived") throw new Error(`${tool}: ${JSON.stringify(result)}`);
			}
		}
		const [a, b] = [median(times.old), median(times.new)];
		console.log(`BENCH ${name}: rounds=${rounds} old=${a.toFixed(1)} ms new=${b.toFixed(1)} ms change=${((b / a - 1) * 100).toFixed(1)}%`);
	}
} finally {
	rmSync(root, { recursive: true, force: true });
}
