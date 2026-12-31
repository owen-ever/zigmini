// Bug 964 (work 52664c6d): the 41 files of `bun run test:parked` in one process, as that command runs them, with trace.ts looking on.
//   bun run heavy test --clean-env --limit 60 -- bun .omo/evidence/parked-disconnect-964/run.ts <folder for the records> [test files]
import { chownSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runEnv, runInTemp, runTemp, workOf } from "../../../scripts/test-split.ts";
import { buildContractEngine } from "../../../test/fixtures/contract-engine.ts";
import { removeOwnedTemp } from "../../../test/fixtures/owned-temp.ts";

const [folder, ...only] = process.argv.slice(2), root = join(import.meta.dir, "../../..");
if (!folder) throw new Error("usage: bun run.ts <folder for the records> [test files]");
const records = resolve(folder);
mkdirSync(records, { recursive: true });
process.env.ZGW_OMO_BIN ??= await buildContractEngine();
// A test process keeps only the variables listed in test/fixtures/production-env.ts, and the one for evidence would make some of these tests
// write more than usual. So a small preload file tells trace.ts the folder.
const preload = join(records, "preload.ts");
writeFileSync(preload, `globalThis.engineTraceDir = ${JSON.stringify(records)};\nawait import(${JSON.stringify(join(import.meta.dir, "trace.ts"))});\n`);
const temp = runTemp(() => {
	const dir = mkdtempSync("/tmp/zgw-test-");
	chownSync(dir, process.getuid!(), process.getgid!());
	return dir;
}, (dir) => removeOwnedTemp(dir), console.log);
const shared = only.length > 0 ? only.map((file) => resolve(file)) : workOf(root, "parked").shared.map((file) => `./${file}`);
process.exit(await runInTemp({ shared, alone: [], parked: [] }, temp, (tmp) => (files) =>
	Bun.spawn([process.execPath, "test", "--preload", preload, ...files], { cwd: root, env: runEnv(process.env, tmp), stdio: ["inherit", "inherit", "inherit"] }).exited, console.log));
