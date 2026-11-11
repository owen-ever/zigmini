import { expect, test } from "bun:test";
import { strict as assert, AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { mkdtempSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { enumerateMutants, sampleMutants } from "../fixtures/mutation.ts";

const file = "test/fixtures/attachments/runtime/live-q03-secret.ts";
const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
type Secret = typeof import("../fixtures/attachments/runtime/live-q03-secret.ts");

async function load(source: string): Promise<Secret> {
	const isolated = source.replace(
		'import { Q03BoundaryError } from "./live-q03-policy.ts";',
		'class Q03BoundaryError extends Error { constructor(code: string) { super(code); } }',
	);
	const js = new Bun.Transpiler({ loader: "ts", target: "bun" }).transformSync(isolated);
	return import(`data:application/javascript;base64,${Buffer.from(js).toString("base64")}`);
}

function guard(module: Secret, root: string): void {
	assert.equal(module.q03CredentialWritten(root, "synthetic-marker", 8), true);
	assert.equal(module.q03CredentialWritten(root, "different-marker", 8), false);
	assert.equal(module.q03CredentialWritten(root, ["different-marker", "synthetic-marker"], 8), true);
}

test("Q03 credential detection rejects seeded source mutations", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "attachment-q03-secret-mutation-")));
	try {
		writeFileSync(join(root, "output"), "aaaasynthetic-markerbbbb");
		const source = await Bun.file(new URL("../fixtures/attachments/runtime/live-q03-secret.ts", import.meta.url)).text();
		guard(await load(source), root);
		const candidates = enumerateMutants([
			{ file, anchor: "if (part.includes(needle)) return true;", lines: 1 },
			{ file, anchor: "return false;", lines: 1 },
		]);
		const sample = sampleMutants(candidates, seed, 2);
		expect(sample).toHaveLength(2);
		const results = [];
		for (const mutant of sample) {
			const lines = source.split("\n");
			expect(lines[mutant.line - 1]).toBe(mutant.before);
			lines[mutant.line - 1] = mutant.after;
			let killed = false;
			try { guard(await load(lines.join("\n")), root); }
			catch (error) {
				if (!(error instanceof AssertionError)) throw error;
				killed = true;
			}
			results.push({ id: mutant.id, killed });
		}
		console.log("Q03_SECRET_MUTATION", JSON.stringify({ seed, candidates: candidates.length, sampled: sample.length, results, excluded: [] }));
		expect(results.filter((result) => !result.killed)).toEqual([]);
	} finally { renameSync(root, join(homedir(), ".Trash", `${basename(root)}-${Date.now()}`)); }
});
