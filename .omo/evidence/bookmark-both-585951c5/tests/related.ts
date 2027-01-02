// Bug 1105 (work 585951c5): the type check, and every unit test that reads a file this work changes or that walks the whole repository, in one
// `bun test` as in test:all, so that a language that one of them leaves behind meets the others. With them the contract tests of the
// bookmark and of message references. Parked files and those that run alone are left out, as they read none of it.
// Run: bun run heavy test --clean-env --limit 30 -- bun .omo/evidence/bookmark-both-585951c5/tests/related.ts [<pattern>]
// With a pattern only the unit tests whose text it matches run: what has to be seen again after a later change.
import { chownSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { needsContractEngine, runEnv, runPlan, runTemp, workOf } from "../../../../scripts/test-split.ts";
import { buildContractEngine } from "../../../../test/fixtures/contract-engine.ts";
import { removeOwnedTemp } from "../../../../test/fixtures/owned-temp.ts";

const root = join(import.meta.dir, "../../../..");
const READS = /web\/(?:app|bookmark)\.js|web\/style\.css|DESIGN\.md|docs\/manual|CHANGELOG|patch-notes|ls-files|src\/(?:main|bookmark)\.ts|bookmark|android\//;
const again = process.argv[2] === undefined ? null : new RegExp(process.argv[2]);
const text = (file: string) => { try { return readFileSync(join(root, file), "utf8"); } catch { return ""; } };
const unit = workOf(root, "unit").shared.filter((file) => (again ?? READS).test(text(file) + text(file.replace(/\.test\.ts$/, ".guards.ts"))));
const run = async (command: readonly string[], env = process.env) => await Bun.spawn([...command], { cwd: root, env, stdio: ["ignore", "inherit", "inherit"] }).exited;
const types = await run([process.execPath, "x", "tsc", "--noEmit"]);
console.log(`RELATED types exit=${types}`);
if (needsContractEngine(process.env)) process.env.ZGW_OMO_BIN = await buildContractEngine();
const temp = runTemp(() => {
	const dir = mkdtempSync("/tmp/zgw-test-");
	chownSync(dir, process.getuid!(), process.getgid!());
	return dir;
}, (dir) => removeOwnedTemp(dir), console.log);
let code = 1;
try {
	const runner = (files: readonly string[]) => run([process.execPath, "test", ...files.map((file) => `./${file}`)], runEnv(process.env, temp.dir));
	code = await runPlan({ shared: unit, alone: ["test/contract/bookmark.contract.test.ts", "test/contract/message-references.contract.test.ts"], parked: [] }, runner, console.log);
} finally {
	if (!temp.end()) code = 1;
}
console.log(`RELATED result types=${types} tests=${code}`);
process.exit(types === 0 && code === 0 ? 0 : 1);
