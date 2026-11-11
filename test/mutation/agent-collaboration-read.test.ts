import { expect, test } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { enumerateMutants, sampleMutants } from "../fixtures/mutation.ts";
import { GUARDS } from "../unit/agent-collaboration-read.guards.ts";

const targets = [
	{ file: "src/agent/collaboration.ts", anchor: "if (summary === null) return { release: true, value };", match: /summary === null/g,
		values: ["true", "summary !== null"], guard: "flagged text read is held" },
	{ file: "src/agent/collaboration.ts", anchor: "if (findings.length === 0 && presented.unscannedPages.length === 0) return null;", match: /findings\.length === 0 && presented\.unscannedPages\.length === 0/g,
		values: ["findings.length === 0", "true"], guard: "a raster-only page has no text layer" },
	{ file: "src/agent/collaboration-read.ts", anchor: "return seen === undefined || !SCANNED_PAGE.has(seen);", match: /seen === undefined \|\| !SCANNED_PAGE\.has\(seen\)/g,
		values: ["false", "seen === undefined"], guard: "a page range mixing a text page and a raster page" },
	{ file: "src/decisions.ts", anchor: "if (hold) return { ...decision, work: null, allowedActions: hold.state === \"pending\" ? [\"answer\"] : [], artifactReview: this.artifactReview(hold) };", match: /hold\.state === "pending"/g,
		values: ["true", "false"], guard: "a flagged hold records the finding kinds and counts" },
	{ file: "src/agent/collaboration.ts", anchor: "\t\thub.refreshDecisions();", match: /hub\.refreshDecisions\(\);/g,
		values: ["void hub;", "hub.collaborationFindings([]);"], guard: "a hold's creation, settle and owner review each publish" },
	{ file: "src/store.ts", anchor: "...(input.summary ? { summary: input.summary } : {}),", match: /input\.summary \? \{ summary: input\.summary \} : \{\}/g,
		values: ["{}", "input.summary ? {} : { summary: input.summary }"], guard: "a flagged hold records the finding kinds and counts" },
	{ file: "src/agent/collaboration-read.ts", anchor: "texts: [bytes.toString(\"utf8\")],", match: /\[bytes\.toString\("utf8"\)\]/g,
		values: ["[]", "[bytes.subarray(0, 0).toString(\"utf8\")]"], guard: "flagged raw download is held" },
	{ file: "src/agent/collaboration-read.ts", anchor: "texts.push(...part.content.flatMap(", match: /texts\.push\(\.\.\./g,
		values: ["texts.slice(...", "[].push(..."], guard: "pages view renders through the native reader" },
	{ file: "src/agent/artifacts.ts", anchor: "if (decision.release) this.store.claimAgentArtifactReadRelease(reader.readId, binding, this.gate);", match: /if \(decision\.release\)/g,
		values: ["if (true)", "if (decision.release || decision.value !== undefined)"], guard: "flagged text read is held" },
	{ file: "src/agent/collaboration.ts", anchor: "if (!activation || !artifact.resultId) throw new CollaborationStoreError(\"collaboration_security_review_required\");", match: /!activation \|\| !artifact\.resultId/g,
		values: ["false", "!artifact.resultId"], guard: "a flagged read in the owner's own turn" },
	{ file: "src/agent/collaboration-read.ts", anchor: "if (!reader) throw new CollaborationStoreError(\"native_reader_unavailable\", 503);", match: /if \(!reader\)/g,
		values: ["if (false)", "if (reader === undefined)"], guard: "an absent native reader" },
	{ file: "src/hub.ts", anchor: "this.resumeArtifactReview(hold.id);", match: /this\.resumeArtifactReview\(hold\.id\);/g,
		values: ["void hold;", "hold.id;"], guard: "an allowed hold resumes the stored read once" },
	{ file: "src/agent/collaboration.ts", anchor: "if (receipt.reviewState === \"allowed\") hub.resumeArtifactReview(hold.id);", match: /if \(receipt\.reviewState === "allowed"\)/g,
		values: ["if (false)", "if (receipt.reviewState !== \"allowed\")"], guard: "an owner allow after the exact settle" },
	{ file: "src/agent/artifacts.ts", anchor: "releaseReceiptId: claimed.continuation.releaseReceiptId, state: \"released\" }, claimed.continuation.targetBinding);", match: /state: "released"/g,
		values: ["state: \"unknown\"", "state: (\"released\" === \"unknown\" ? \"released\" : \"unknown\")"], guard: "an allowed hold resumes the stored read once" },
] as const;

test("files.read security and reader mutations are killed by the read guards", async () => {
	// Given: a fresh seed (or ZGW_MUTATION_SEED to repeat a run) and one of two concrete mutations at each guarded line.
	const seed = process.env.ZGW_MUTATION_SEED ? Number(process.env.ZGW_MUTATION_SEED) : Math.floor(Math.random() * 2 ** 32);
	console.log(`MUTATION_SEED seed=${seed}`);
	const selected = targets.map((target, index) => {
		const candidates = enumerateMutants([{ file: target.file, anchor: target.anchor, lines: 1 }],
			target.values.map((value, variant) => ({ name: `read-${index}-${variant}`, pattern: target.match, replace: () => value })))
			.filter(m => m.operator.startsWith("read-"));
		expect(candidates.length).toBe(2);
		const mutant = sampleMutants(candidates, seed ^ index, 1)[0];
		if (!mutant) throw new TypeError("mutation_missing");
		return { mutant, guard: target.guard };
	});
	const results: unknown[] = [], root = mkdtempSync(join(tmpdir(), "read-mutants-"));
	const checkout = new URL("../..", import.meta.url).pathname;
	try {
		// When: each isolated source copy receives a real mutation; the same guard first passes on the unmutated copy.
		for (const { mutant, guard } of selected) {
			const copy = join(root, mutant.operator), src = join(copy, "src");
			mkdirSync(copy); cpSync(new URL("../../src", import.meta.url), src, { recursive: true });
			cpSync(new URL("../../package.json", import.meta.url), join(copy, "package.json"));
			cpSync(new URL("../../scripts", import.meta.url), join(copy, "scripts"), { recursive: true });
			const run = async () => {
				const child = Bun.spawn([process.execPath, "test", "test/unit/agent-collaboration-read.test.ts", "-t", guard], {
					env: { ...process.env, READ_MUTATION_SOURCE: src, TMPDIR: copy },
					stdout: "pipe", stderr: "pipe", timeout: 60000,
				});
				const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
				return { exit, output: stdout + stderr, signal: child.signalCode };
			};
			const control = await run();
			expect(control.exit, control.output).toBe(0);
			expect(control.output).toMatch(/[1-9]\d* pass/);
			const file = join(copy, mutant.file), lines = readFileSync(file, "utf8").split("\n");
			expect(lines[mutant.line - 1]).toBe(mutant.before);
			lines[mutant.line - 1] = mutant.after; writeFileSync(file, lines.join("\n"));
			const observed = await run();
			const killed = observed.exit === 1 && /error: expect\(/.test(observed.output) && observed.signal === null;
			results.push({ id: mutant.id, file: mutant.file, line: mutant.line, operator: mutant.operator, after: mutant.after.trim(), guard, killed,
				output: killed ? undefined : observed.output.replaceAll(root, "<mutation-root>").replaceAll(checkout, "<checkout>/") });
			expect(killed, observed.output).toBe(true);
		}
		// Then: only assertion failures count; compiler, timeout and import failures do not. New cases: the guards, this one and F3.
		expect(selected.length / (GUARDS.length + 2)).toBeGreaterThanOrEqual(0.2);
		console.log("READ_MUTATION_JSON", JSON.stringify({ seed, created: results.length, killed: results.length, survivors: 0, watchers: selected.length, newCases: GUARDS.length + 2, results }));
	} finally {
		console.log("READ_MUTATION_ATTEMPT", JSON.stringify({ seed, results }));
		const trash = Bun.spawn(["/usr/bin/trash", root], { stdout: "ignore", stderr: "pipe" });
		const [exit, stderr] = await Promise.all([trash.exited, new Response(trash.stderr).text()]);
		expect(exit, stderr).toBe(0);
	}
}, 600000);
