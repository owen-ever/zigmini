import { expect, test } from "bun:test";
import { AssertionError } from "node:assert";
import { randomInt } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { enumerateMutants, requireTargets, sampleMutants } from "../fixtures/mutation.ts";
import { AUTHORITY_GUARDS as GUARDS, REPAIR_GUARDS, load, MUTATION_REGIONS } from "../unit/attachment-contract.guards.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

const NULL_CASE = 'case "null": return value === null;', READY_REVISION = "minimum: 1, maximum: Number.MAX_SAFE_INTEGER";
// Bug 752: the anchor check of scripts/mutation-select.ts reads the regions of the first test and learns these texts here.
requireTargets([NULL_CASE, READY_REVISION].map((before) => ({ file: "test/fixtures/attachments/contracts/schema.ts", before })));

test("attachment schema watchers kill actual extra-field acceptance code mutation", async () => {
	// Given: the existing local enumerator and a fresh, replayable seed choose one bounded actual-code mutant.
	const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
	const candidates = enumerateMutants(MUTATION_REGIONS).filter(candidate => candidate.operator === "boolean-flip");
	const [mutant] = sampleMutants(candidates, seed, 1);
	if (mutant === undefined) throw new RangeError("attachment_mutation_candidate_missing");
	const root = join(import.meta.dir, "../..");
	const control = await load("", root);
	for (const guard of GUARDS) await guard.run(control);
	const temp = mkdtempSync(join(tmpdir(), "attachment-contract-mutant-"));
	const target = join(temp, "test/fixtures/attachments/contracts");
	const killedBy: string[] = [];
	try {
		cpSync(join(root, "test/fixtures/attachments/contracts"), target, { recursive: true });
		const source = join(temp, mutant.file);
		const lines = readFileSync(source, "utf8").split("\n");
		expect(lines[mutant.line - 1]).toBe(mutant.before);
		// When: the source code itself changes additionalProperties:false into true.
		lines[mutant.line - 1] = mutant.after;
		writeFileSync(source, lines.join("\n"));
		const changed = await load("", temp);
		for (const guard of GUARDS) {
			try { await guard.run(changed); }
			catch (error) {
				if (!(error instanceof AssertionError)) throw error;
				killedBy.push(guard.name);
			}
		}
		// Then: control passes and every authority watcher catches the changed source.
		const survived = killedBy.length === 0 ? 1 : 0;
		console.log(`ATTACHMENT_MUTATION_JSON ${JSON.stringify({ seed, candidates: candidates.length, sample: 1, mutant, killedBy, survived, excluded: [], control: "passed" })}`);
		expect(killedBy).toHaveLength(GUARDS.length);
		expect(survived).toBe(0);
	} finally {
		const exact = realpathSync(temp);
		if (!exact.startsWith(`${realpathSync(tmpdir())}/`) || !basename(exact).startsWith("attachment-contract-mutant-")) {
			throw new RangeError("attachment_mutation_cleanup_refused");
		}
		console.log(`ATTACHMENT_CLEANUP ${JSON.stringify({ action: "remove", source: basename(exact) })}`);
		removeOwnedTemp(exact);
	}
}, 10_000);

test("status lifecycle watchers kill null and ready revision source mutations", async () => {
	// Given: fresh seeded ordering of two actual schema changes, and a clean control.
	const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 31) : Number(process.env.ZGW_MUTATION_SEED);
	const root = join(import.meta.dir, "../..");
	const control = await load("", root);
	for (const guard of REPAIR_GUARDS) await guard.run(control);
	const candidates = [
		{ name: "reject-truthful-null", before: NULL_CASE,
			after: seed % 2 ? 'case "null": return false;' : 'case "null": return value !== null;' },
		{ name: "allow-zero-ready-revision", before: READY_REVISION,
			after: `minimum: ${-(seed % 3)}, maximum: Number.MAX_SAFE_INTEGER` },
	];
	if (seed % 2) candidates.reverse();
	for (const mutant of candidates) {
		const temp = mkdtempSync(join(tmpdir(), "attachment-contract-mutant-"));
		const target = join(temp, "test/fixtures/attachments/contracts");
		try {
			cpSync(join(root, "test/fixtures/attachments/contracts"), target, { recursive: true });
			const source = join(target, "schema.ts");
			const text = readFileSync(source, "utf8");
			expect(text.split(mutant.before)).toHaveLength(2);
			// When: the source in the owned isolated candidate is changed.
			writeFileSync(source, text.replace(mutant.before, mutant.after));
			const changed = await load("", temp);
			const killedBy: string[] = [];
			for (const guard of REPAIR_GUARDS) {
				try { await guard.run(changed); }
				catch (error) {
					if (!(error instanceof AssertionError)) throw error;
					killedBy.push(guard.name);
				}
			}
			// Then: real behavioral assertions, not type errors, kill every selected change.
			console.log("STATUS_MUTATION_JSON", JSON.stringify({ seed, mutant, killedBy, survived: killedBy.length === 0 ? 1 : 0, excluded: [] }));
			expect(killedBy.length).toBeGreaterThan(0);
		} finally {
			const exact = realpathSync(temp);
			if (!exact.startsWith(`${realpathSync(tmpdir())}/attachment-contract-mutant-`)) throw new RangeError("mutation_cleanup_refused");
			console.log("ATTACHMENT_CLEANUP", JSON.stringify({ source: exact.replaceAll(homedir(), "~"), action: "remove" }));
			removeOwnedTemp(exact);
		}
	}
});
