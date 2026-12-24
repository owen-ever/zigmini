import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { omoUnderTest } from "./contract-engine.ts";
import type { Mutant, MutantResult } from "./mutation.ts";

const ROOT = join(import.meta.dir, "../..");

/** One change of the contract harness (`file`), on the only line that contains `anchor`. */
export interface HarnessEdit {
	readonly file: string;
	readonly anchor: string;
	readonly name: string;
	readonly from: string;
	readonly to: string;
}

export function harnessMutants(edits: readonly HarnessEdit[]): Mutant[] {
	return edits.map(({ file, anchor, name, from, to }) => {
		const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
		const found = lines.flatMap((line, index) => line.includes(anchor) ? [index] : []);
		if (found.length !== 1) throw new Error(`mutation_anchor_${found.length === 0 ? "missing" : "repeated"}:${anchor}`);
		const before = lines[found[0]!]!;
		if (!before.includes(from)) throw new Error(`mutation_text_missing:${from}`);
		return { id: `${file}#${name}#0#${before.trim()}`, file, line: found[0]! + 1, operator: name, before, after: before.replace(from, () => to) };
	});
}

/** Runs the contract test `guard` in a scratch tree that holds the mutated harness; the rest of the tree is links to this checkout. */
export async function runHarnessMutant(mutant: Mutant, guard: string): Promise<MutantResult> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-mutant-harness-"));
	try {
		mkdirSync(join(dir, "test/contract"), { recursive: true });
		for (const link of ["src", "host", "node_modules", "package.json", "test/fixtures"]) symlinkSync(join(ROOT, link), join(dir, link));
		const lines = readFileSync(join(ROOT, mutant.file), "utf8").split("\n");
		if (lines[mutant.line - 1] !== mutant.before) throw new Error(`mutation_line_moved:${mutant.id}`);
		lines[mutant.line - 1] = mutant.after;
		writeFileSync(join(dir, mutant.file), lines.join("\n"));
		cpSync(join(ROOT, guard), join(dir, guard));
		const proc = Bun.spawn(["bun", "test", "--bail", join(dir, guard)], {
			cwd: dir, env: { ...process.env, ZGW_OMO_BIN: omoUnderTest() }, stdout: "pipe", stderr: "pipe",
		});
		const [code, stdout, stderr] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
		if (code === 0) return { ...mutant, killedBy: null };
		const reason = `${stdout}\n${stderr}`.split("\n").find((line) => /^error:|\(fail\)/.test(line.trim())) ?? `exit ${code}`;
		return { ...mutant, killedBy: `${basename(guard).replace(/\..*$/, "")} guard: ${reason.trim()}` };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}
