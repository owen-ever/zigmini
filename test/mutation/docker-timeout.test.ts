import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { requireTargets } from "../fixtures/mutation.ts";
import { GUARDS } from "../unit/docker-timeout.guards.ts";

// Local only (bun run test:mutation, before a dev merge). DOCKER_TIMEOUT_MUTATION_SEED replays a run.
const SOURCE = join(import.meta.dir, "../../src/housekeeping/collectors/docker-image.ts");
const EVIDENCE = join(import.meta.dir, "../../.omo/evidence/bug324-cd96dec9");
const GUARD_LIMIT_MS = 20_000;

// Mutants that would hang the fake docker forever (no group kill) are left out: the hung guard has no bound then.
const SPECS = [
	{ before: "\t\t\ttimedOut = true;\n", after: ["\n"] },
	{ before: "return timedOut ? { code: DOCKER_TIMEOUT_CODE,", after: ["return !timedOut ? { code: DOCKER_TIMEOUT_CODE,", "return false ? { code: DOCKER_TIMEOUT_CODE,"] },
	{ before: "stdout: \"\", stderr: \"docker_timeout\" } : { code, stdout, stderr }", after: ["stdout: \"\", stderr: \"docker_timeout\" } : { code: 0, stdout, stderr }", "stdout: \"\", stderr: \"docker_timeout\" } : { code, stdout: \"\", stderr }"] },
	{ before: "export const DOCKER_TIMEOUT_MS = 5_000;", after: ["export const DOCKER_TIMEOUT_MS = 50_000;", "export const DOCKER_TIMEOUT_MS = 5_001;"] },
	{ before: "export const DOCKER_TIMEOUT_CODE = 124;", after: ["export const DOCKER_TIMEOUT_CODE = 0;"] },
	{ before: "\t\t} catch {\n\t\t\treturn null;\n\t\t}\n\t\tlet timedOut", after: ["\t\t} catch {\n\t\t\treturn { code: 0, stdout: \"\", stderr: \"\" };\n\t\t}\n\t\tlet timedOut"] },
	{ before: "isWindows(platform) ? {} : { detached: true }", after: ["{ detached: true }"] },
	{ before: "if (isWindows(platform)) endTree(proc.pid);", after: ["if (isWindows(platform)) {}", "if (false) endTree(proc.pid);"] },
	{ before: "return info !== null && info.code === 0;", after: ["return info !== null;", "return info !== null && info.code !== 0;"] },
];

async function bounded(run: Promise<void>): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("guard_time_limit")), GUARD_LIMIT_MS); });
	try { await Promise.race([run, limit]); } finally { clearTimeout(timer); }
}

// Bug 752: the anchor check of scripts/mutation-select.ts stops here, before a build or a control.
requireTargets(SPECS.map(({ before }) => ({ file: SOURCE, before })));

test("bug 324 docker time limit: seeded actual-code mutants are killed", async () => {
	const seed = process.env.DOCKER_TIMEOUT_MUTATION_SEED === undefined
		? randomBytes(4).readUInt32LE() : Number(process.env.DOCKER_TIMEOUT_MUTATION_SEED);
	if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("invalid_mutation_seed");
	let state = seed;
	const next = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state; };
	const source = readFileSync(SOURCE, "utf8");
	// A copy stands alone in a temporary folder, so what it imports is named by its full path.
	const alone = (text: string) => text.replace(/from "(\.[^"]+)"/g, (_, path: string) => `from ${JSON.stringify(resolve(dirname(SOURCE), path))}`);
	const root = mkdtempSync(join(tmpdir(), "bug324-mutants-"));
	console.log("BUG324_MUTATION_SEED", seed);
	const results: { index: number; before: string; after: string; killed: boolean; by: string | null }[] = [];
	try {
		const prepared = SPECS.map((spec, index) => {
			const after = spec.after[next() % spec.after.length];
			if (after === undefined) throw new Error(`mutation_change_missing:${index}`);
			const path = join(root, `m${index}`, "housekeeping", "collectors", "docker-image.ts");
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, alone(source.replace(spec.before, after)));
			return { index, spec, after, path };
		});
		// Write every mutant before the first import: Bun caches the directory listing on first resolution.
		for (const { index, spec, after, path } of prepared) {
			const module = await import(path);
			let by: string | null = null;
			for (const guard of GUARDS) {
				try { await bounded(guard.run(module)); }
				catch (error) { if (!(error instanceof Error)) throw error; by = guard.name; break; }
			}
			results.push({ index, before: spec.before, after, killed: by !== null, by });
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
	const survivors = results.filter((result) => !result.killed);
	const report = { seed, at: new Date().toISOString(), source: "src/housekeeping/collectors/docker-image.ts",
		mutants: results.length, survivors: survivors.length, equivalents: [], results };
	console.log("BUG324_MUTATIONS", JSON.stringify(report));
	mkdirSync(EVIDENCE, { recursive: true });
	writeFileSync(join(EVIDENCE, `mutation-seed${seed}.json`), `${JSON.stringify(report, null, 2)}\n`);
	expect(survivors).toEqual([]);
}, 240_000);
