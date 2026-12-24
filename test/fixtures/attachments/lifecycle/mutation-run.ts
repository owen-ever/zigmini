import { strict as assert } from "node:assert";
import { randomInt } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { answerAnchors, enumerateMutants, sampleMutants } from "../../mutation.ts";
import { removeOwnedTemp } from "../../owned-temp.ts";

export interface Rule { readonly file: string; readonly anchor: string; readonly span?: number; readonly token: string; readonly changes: readonly [string, string]; readonly guard: string }
const root = join(import.meta.dir, "../../../..");

/** A fresh seed picks one real code change per rule; a change its named guard does not notice fails the run. */
export async function runLifecycleMutation(rules: readonly Rule[]): Promise<void> {
	const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 32) : Number(process.env.ZGW_MUTATION_SEED);
	// Bug 752: every rule finds its code before the first build or control; the anchor check of scripts/mutation-select.ts stops here.
	const searched = rules.map((rule) => {
		const pattern = new RegExp(rule.token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g");
		const candidates = enumerateMutants([{ file: rule.file, anchor: rule.anchor, lines: rule.span ?? 1 }],
			rule.changes.map((change, n) => ({ name: `lifecycle-${n}`, pattern, replace: () => change }))).filter(c => c.operator.startsWith("lifecycle-"));
		assert(candidates.length >= 1, `no candidate:${rule.token}`);
		return { rule, candidates };
	});
	answerAnchors(searched.length);
	const temp = mkdtempSync(join(tmpdir(), "attachment-lifecycle-mutants-"));
	const run = async (src: string, guard?: string) => {
		const child = Bun.spawn([process.execPath, join(root, "test/fixtures/attachments/lifecycle/mutant.ts"), src, ...(guard ? [guard] : [])],
			{ stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, TMPDIR: temp } });
		const timer = setTimeout(() => child.kill("SIGKILL"), 120_000);
		try {
			const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
			assert.equal(exit, 0, stderr.replaceAll(homedir(), "~"));
			const line = stdout.split("\n").find(row => row.startsWith("ATTACHMENT_MUTANT_VERDICT "));
			assert(line, "missing mutation verdict");
			return JSON.parse(line.slice("ATTACHMENT_MUTANT_VERDICT ".length)) as { killedBy: string[] };
		} finally { clearTimeout(timer); child.kill(); await child.exited; }
	};
	const results: unknown[] = [];
	try {
		assert.deepEqual((await run(join(root, "src"))).killedBy, []);
		for (const [index, { rule, candidates }] of searched.entries()) {
			const [mutant] = sampleMutants(candidates, (seed + index) >>> 0, 1);
			assert(mutant);
			const destination = join(temp, `candidate-${index}`);
			mkdirSync(destination);
			cpSync(join(root, "src"), join(destination, "src"), { recursive: true });
			cpSync(join(root, "host"), join(destination, "host"), { recursive: true });
			const target = join(destination, mutant.file), lines = readFileSync(target, "utf8").split("\n");
			assert.equal(lines[mutant.line - 1], mutant.before);
			lines[mutant.line - 1] = mutant.after;
			writeFileSync(target, lines.join("\n"));
			const result = await run(join(destination, "src"), rule.guard);
			assert.deepEqual(result.killedBy, [rule.guard], `survived:${mutant.id}`);
			results.push({ id: mutant.id, operator: mutant.operator, after: mutant.after.trim().slice(0, 160), killedBy: result.killedBy });
		}
		console.log("ATTACHMENT_LIFECYCLE_MUTATION", JSON.stringify({ seed, control: "passed", mutations: results, killed: results.length, survivors: 0, timeouts: 0, excluded: [] }));
	} finally { removeOwnedTemp(temp); }
}
