// Work da87c973: runs, with the tool of this branch, only the mutants that ended as a timeout in the committed evidence.
// usage: bun replay-da87c973.ts <repo> <folder with map.json> <suite>...
import { readFileSync, writeFileSync } from "node:fs";

const [root, out, ...suites] = process.argv.slice(2) as [string, string, ...string[]];
const rows = JSON.parse(readFileSync(`${out}/suites.json`, "utf8")) as Record<string, string[]>;
const outcomes: Record<string, unknown>[] = [];
for (const suite of suites) {
	// An engine source suite refuses a sample below its own minimum, so it runs every candidate instead of the named ones.
	const chosen = suite.startsWith("engine-source-") ? { ZGW_MUTATION_SLICE: "1/1" } :
		{ ZGW_MUTATION_ID: `^(?:${rows[suite]!.map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})$` };
	const started = Date.now();
	const run = Bun.spawnSync(["bun", "scripts/mutation-run.ts", suite], {
		cwd: root, stdout: "pipe", stderr: "pipe",
		env: { ...process.env, ...chosen, ZGW_MUTATION_EVIDENCE_DIR: `${out}/evidence`, ZGW_MUTATION_FILE_S: "900", ZGW_MUTATION_TOTAL_S: "900" },
	});
	const text = `${run.stdout}${run.stderr}`;
	writeFileSync(`${out}/replay-${suite}.log`, text);
	const count = (re: RegExp) => (text.match(re) ?? []).length;
	const row = {
		suite, exit: run.exitCode, s: Math.round((Date.now() - started) / 1000), kept: [...text.matchAll(/MUTATION_ID_FILTER .* kept=(\d+)/g)].map((m) => Number(m[1])),
		memory: text.split("\n").filter((line) => line.startsWith("MUTATION_MEMORY")), undecided: count(/mutation_undecided/g), timeouts: count(/"verdict":"timeout"|timeout: no verdict/g),
	};
	outcomes.push(row);
	console.log(`REPLAY ${JSON.stringify(row)}`);
}
writeFileSync(`${out}/replay-${Date.now()}.json`, JSON.stringify(outcomes, null, 1));
