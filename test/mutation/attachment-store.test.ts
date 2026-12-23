import { test } from "bun:test";
import { strict as assert } from "node:assert";
import { randomInt } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enumerateMutants, sampleMutants } from "../fixtures/mutation.ts";
import { trash } from "../fixtures/attachments/store/world.ts";

const REFUSED_SEND = "a send the engine refused during a summary is still cancelled with its document (bug 720)";
const rules = [
	{ anchor: 'if (old.request_digest !== requestDigest) fail("submission_conflict")', token: "old.request_digest !== requestDigest",
		changes: ["false", 'old.request_digest === ""'], guard: "same submission changed body or ordered payload conflicts" },
	{ anchor: "if (r.owner_principal !== scope.ownerPrincipal", token: "r.owner_principal !== scope.ownerPrincipal",
		changes: ["false", 'r.owner_principal === ""'], guard: "all owner draft conversation and recipient dimensions are exact" },
	{ anchor: "if (r.revision !== cas.expectedRevision", token: "r.job_generation !== cas.jobGeneration",
		changes: ["false", 'r.job_generation === ""'], guard: "prepare retries keep original receipt and reject replaced workers" },
	{ anchor: "if (r.revision !== m.expectedRevision", token: "r.revision !== m.expectedRevision",
		changes: ["false", "r.revision === 0"], guard: "ready manifest revisions digests and actual bytes are exact" },
	{ anchor: "if (!quota || quota.count >= 16", token: "quota.count >= 16",
		changes: ["quota.count > 16", "quota.count >= 17"], guard: "selection retry is immutable and staging count quota is transactional" },
	{ anchor: "if (!quota || quota.count >= 16", token: "quota.bytes + input.bytes > 64 * 1024 * 1024",
		changes: ["quota.bytes + input.bytes > 65 * 1024 * 1024", "quota.bytes + input.bytes > 66 * 1024 * 1024"],
		guard: "staging byte quota refuses overflow without allocating operation" },
	{ anchor: "if (admission.attachments.length > 4)", token: "admission.attachments.length > 4",
		changes: ["admission.attachments.length > 5", "admission.attachments.length > 6"], guard: "four unique attachment cap rejects whole send" },
	{ anchor: "if (grant.message_seq !== reference.seq", token: "grant.revoked_at !== null",
		changes: ["false", 'grant.revoked_at === ""'], guard: "same-conversation references mint independent grants and revoked references refuse" },
	{ anchor: "if (attachmentRequestDigest(body, data) !== requestDigest)", token: "attachmentRequestDigest(body, data) !== requestDigest",
		changes: ["false", 'requestDigest === ""'], guard: "forged digest and malformed manifest refuse whole send" },
	{ anchor: "if (!original || original.bytes !== r.bytes", token: "original.sha256 !== r.sha256",
		changes: ["false", 'original.sha256 === ""'], guard: "ready manifest revisions digests and actual bytes are exact" },
	{ anchor: "const opened = this.db.query", token: "MAX(seq)", changes: ["MIN(seq)", "NULL"], guard: REFUSED_SEND },
	{ anchor: "const attempted = this.db.query", token: "seq>?", changes: ["seq<?", "0<=?"], guard: REFUSED_SEND },
	{ anchor: "const dispatched = this.db.query", token: "=== null", changes: ["!== null", "!== undefined"], guard: REFUSED_SEND },
	{ anchor: "if (!attempted && !dispatched) this.db.query", token: "!attempted && !dispatched",
		changes: ["!attempted && dispatched", "attempted && !dispatched"], guard: REFUSED_SEND },
] as const;

test("fresh seeded SQLite guard mutations fail on real changed production code", async () => {
	const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 32) : Number(process.env.ZGW_MUTATION_SEED);
	assert(Number.isSafeInteger(seed) && seed >= 0 && seed < 2 ** 32);
	const root = join(import.meta.dir, "../.."), temp = mkdtempSync(join(tmpdir(), "attachment-store-mutants-"));
	const results: unknown[] = [], watchers = new Set<string>();
	async function run(src: string, guard?: string) {
		const child = Bun.spawn([process.execPath, join(root, "test/fixtures/attachments/store/mutant.ts"), src, ...(guard ? [guard] : [])],
			{ stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { ...process.env, TMPDIR: temp } });
		const timer = setTimeout(() => child.kill("SIGKILL"), 10_000);
		try {
			const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
			assert.equal(exit, 0, stderr.replaceAll(process.env.HOME ?? "\0", "~"));
			const line = stdout.split("\n").find(line => line.startsWith("ATTACHMENT_MUTANT_VERDICT "));
			assert(line, "missing actual mutation verdict");
			const verdict: { killedBy: string[] } = JSON.parse(line.slice("ATTACHMENT_MUTANT_VERDICT ".length));
			console.log(stdout.trim());
			return verdict;
		} finally { clearTimeout(timer); child.kill(); await child.exited; }
	}
	try {
		assert.deepEqual((await run(join(root, "src"))).killedBy, []);
		for (const [index, rule] of rules.entries()) {
			const escaped = rule.token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
			const candidates = enumerateMutants([{ file: "src/attachments/store.ts", anchor: rule.anchor, lines: 1 }],
				rule.changes.map((change, n) => ({ name: `attachment-relax-${n}`, pattern: new RegExp(escaped, "g"), replace: () => change })))
				.filter(candidate => candidate.operator.startsWith("attachment-relax-"));
			assert.equal(candidates.length, 2);
			const [mutant] = sampleMutants(candidates, (seed + index) >>> 0, 1);
			assert(mutant);
			const destination = join(temp, `candidate-${index}`);
			mkdirSync(destination);
			cpSync(join(root, "src"), join(destination, "src"), { recursive: true });
			const target = join(destination, mutant.file), lines = readFileSync(target, "utf8").split("\n");
			assert.equal(lines[mutant.line - 1], mutant.before);
			lines[mutant.line - 1] = mutant.after;
			// Generated mutant artifact, not an edit of the source tree.
			writeFileSync(target, lines.join("\n"));
			const result = await run(join(destination, "src"), rule.guard);
			result.killedBy.forEach(name => watchers.add(name));
			results.push({ ...mutant, ...result });
			assert.deepEqual(result.killedBy, [rule.guard], `survived:${mutant.id}`);
		}
		assert(watchers.size >= 7, "at least 20 percent of 33 behavior cases must observe actual mutants");
		console.log("ATTACHMENT_STORE_MUTATION", JSON.stringify({ seed, control: "passed", mutations: results, killed: results.length,
			survivors: 0, timeouts: 0, excluded: [], watchers: [...watchers], unitCases: 33 }));
	} finally { trash(temp); }
}, 120_000);
