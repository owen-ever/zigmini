// Bug 961 (work cc737d8a): every mutant of the changed lines of src/update/state.ts and web/update.js, not a sample.
//   bun changed-mutants.ts <commit before the change> <output file>
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { enumerateMutants, type GuardSpec, type Mutant, NUMBER_SHIFT, RELATIONAL_FLIP, runControl, runGuardsInChild, runMutant } from "../../../test/fixtures/mutation.ts";
import { MUTATION_REGIONS as HELPER } from "../../../test/unit/update-helper.guards.ts";
import { MUTATION_REGIONS as WEB } from "../../../test/unit/update-web.guards.ts";

const [base, out] = process.argv.slice(2), root = join(import.meta.dir, "../../..");
if (!base || !out) throw new Error("usage: bun changed-mutants.ts <commit before the change> <output file>");
function changedMutants(file: string, regions: typeof HELPER): Mutant[] {
	const diff = Bun.spawnSync(["git", "-C", root, "diff", "-U0", base!, "--", file], { env: process.env }).stdout.toString();
	const lines = new Set([...diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)].flatMap(([, from, count]) => Array.from({ length: Number(count ?? 1) }, (_, i) => Number(from) + i)));
	const mutants = enumerateMutants(regions, [RELATIONAL_FLIP, NUMBER_SHIFT]).filter((mutant) => mutant.file === file && lines.has(mutant.line));
	if (mutants.length === 0) throw new Error(`no mutant on the changed lines of ${file}`);
	// The operators of the repository change conditions, flags and numbers; a changed statement that is gone is added here.
	const text = readFileSync(join(root, file), "utf8").split("\n");
	for (const line of lines) if (/^\s*(this\.\w+ = null;|newest\+\+;|show\(line\);)$/.test(text[line - 1]!)) {
		mutants.push({ ...mutants[0]!, id: `${file}#left-out#${line}`, line, operator: "left-out", before: text[line - 1]!, after: "" });
	}
	return mutants;
}
const helper: GuardSpec = { module: join(root, "test/unit/update-helper.guards.ts"), timeoutMs: 30_000 };
const web: GuardSpec = { module: join(root, "test/unit/update-web.guards.ts") };
/** The tree test/mutation/update-web.test.ts makes: the module with its i18n runtime and its dictionary. */
async function webMutant(mutant: Mutant) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-961-"));
	try {
		const lines = readFileSync(join(root, mutant.file), "utf8").split("\n");
		lines[mutant.line - 1] = mutant.after;
		mkdirSync(join(dir, "i18n"));
		writeFileSync(join(dir, "update.js"), lines.join("\n"));
		for (const file of ["i18n.js", "i18n/update.js"]) writeFileSync(join(dir, file), readFileSync(join(root, "web", file)));
		return { ...mutant, ...await runGuardsInChild(web, dir) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
/** The mutants test/mutation/update-web.test.ts leaves out, each with its reason there. */
const excluded = readFileSync(join(root, "test/mutation/update-web.test.ts"), "utf8");
const rows = [];
const server = changedMutants("src/update/state.ts", HELPER), page = changedMutants("web/update.js", WEB);
await runControl(server[0]!, helper);
if ((await webMutant({ ...page[0]!, after: page[0]!.before })).killedBy !== null) throw new Error("the web guards fail on the shipped code");
for (const mutant of [...server, ...page]) {
	if (excluded.includes(JSON.stringify(mutant.id))) {
		console.log(`CHANGED equivalent ${mutant.id}`);
		continue;
	}
	const { file, line, operator, before, after, killedBy } = mutant.file.startsWith("web/") ? await webMutant(mutant) : await runMutant(mutant, helper);
	rows.push({ file, line, operator, before: before.trim(), after: after.trim(), killedBy });
	console.log(`CHANGED ${killedBy === null ? "SURVIVED" : "killed"} ${file}:${line} ${operator}: ${after.trim().slice(0, 150)}`);
}
const survived = rows.filter((row) => row.killedBy === null).length;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify({ base, mutants: rows.length, survived, rows }, null, 1)}\n`);
console.log(`CHANGED_RESULT killed=${rows.length - survived}/${rows.length}`);
process.exit(survived === 0 ? 0 : 1);
