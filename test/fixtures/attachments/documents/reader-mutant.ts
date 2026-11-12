import { AssertionError, strict as assert } from "node:assert";
import { pathToFileURL } from "node:url";
import { READER_GUARDS } from "./reader-guards.ts";
import { randomInt, createHash } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync, realpathSync, renameSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import type * as Reader from "../../../../src/attachments/document-reader.ts";

async function check(path: string): Promise<string[]> {
	const m: typeof Reader = await import(pathToFileURL(path).href);
	const killedBy: string[] = [];
	for (const guard of READER_GUARDS) {
		try { await guard.run(m); }
		catch (error) {
			if (!(error instanceof AssertionError)) throw error;
			killedBy.push(guard.name);
		}
	}
	return killedBy;
}
const path = process.argv[2];
assert(path);
if (path === "--admission-mutation") {
	const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 32) : Number(process.env.ZGW_MUTATION_SEED);
	assert(Number.isSafeInteger(seed) && seed >= 0 && seed < 2 ** 32);
	const root = realpathSync(mkdtempSync(join(tmpdir(), "document-reader-admission-")));
	const sourcePath = resolve(import.meta.dir, "../../../../src/attachments/document-reader.ts");
	const source = readFileSync(sourcePath, "utf8");
	const sha = (value: string) => createHash("sha256").update(value).digest("hex");
	const rules = [
		{ before: "original.length > 10 * 1024 * 1024", after: ["original.length > 11 * 1024 * 1024", "original.length > 12 * 1024 * 1024"], watcher: 0 },
		{ before: "if (context.signal.aborted) throw", after: ["if (false) throw", "if (Boolean(0)) throw"], watcher: 1 },
		{ before: "if (!context.isCurrent()) throw", after: ["if (false) throw", "if (Boolean(0)) throw"], watcher: 2 },
	] as const;
	try {
		assert.deepEqual(await check(sourcePath), []);
		const mutations: unknown[] = [];
		for (const [index, rule] of rules.entries()) {
			const after = rule.after[(seed >>> index) & 1]; assert(after && source.includes(rule.before));
			const changed = source.replaceAll(rule.before, after), target = join(root, `reader-${index}.ts`);
			// Generated actual-code mutation input, never an authored source edit.
			writeFileSync(target, changed);
			const killedBy = await check(target), watcher = READER_GUARDS[rule.watcher];
			assert(watcher && killedBy.includes(watcher.name), `survived:${rule.before}`);
			mutations.push({ before: rule.before, after, sourceSha256: sha(changed), killedBy });
		}
		console.log("DOCUMENT_ADMISSION_MUTATION_JSON", JSON.stringify({ seed, sourceSha256: sha(source),
			mutations, killed: 3, survivors: 0, timeouts: 0, equivalents: [],
			reuse: "Native and prepared-text mutation inputs remain unchanged; their prior exact-source controls and six/three native mutant verdicts are preserved." }));
	} finally {
		assert(root.startsWith(`${realpathSync(tmpdir())}/document-reader-admission-`));
		const destination = join(homedir(), ".Trash", basename(root));
		console.log("DOCUMENT_ADMISSION_CLEANUP", JSON.stringify({ source: root.replaceAll(homedir(), "~"),
			destination: destination.replaceAll(homedir(), "~") }));
		renameSync(root, destination);
	}
} else {
	console.log("READER_MUTANT_VERDICT", JSON.stringify({ killedBy: await check(path) }));
}
