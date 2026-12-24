import { test } from "bun:test";
import { strict as assert } from "node:assert";
import { randomInt } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build, cleanup, sharedBuild } from "../fixtures/attachments/documents/native-harness.ts";
import { requireTargets } from "../fixtures/mutation.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

const native = process.platform === "darwin" && process.arch === "arm64";
const repo = resolve(import.meta.dir, "../..");
const attachments = join(repo, "src/attachments");
type Rule = { readonly file: "service" | "reader" | "swift"; readonly before: string; readonly changes: readonly [string, string]; readonly watcher: string | readonly [string, string] };
const rules: readonly Rule[] = [
	{ file: "swift", before: "if ranged && !(first..<end).contains(index + 1) { continue }", changes: ["if request.operation == .pages && !(first..<end).contains(index + 1) { continue }", "if false && !(first..<end).contains(index + 1) { continue }"], watcher: "ranged text call returns only the requested page" },
	{ file: "swift", before: ".filter { !known.contains(squash($0)) }", changes: [".filter { known.contains(squash($0)) || !known.contains(squash($0)) }", ".filter { known.contains(squash($0)) && !known.contains(squash($0)) }"], watcher: ["helper OCR output omits lines native text already holds", "OCR route keeps every recognized line of a scanned page"] },
	{ file: "service", before: 'if (VISIBLE.test(ocr)) { text = ocr; representation', changes: ['if (VISIBLE.test(ocr)) { text = `${text}\\n${ocr}`; representation', 'if (VISIBLE.test(ocr)) { text = text + ocr; representation'], watcher: "OCR route holds a text page's native line once" },
	{ file: "service", before: "PDF_PREPARATION_MS = 600_000", changes: ["PDF_PREPARATION_MS = 1_200_000", "PDF_PREPARATION_MS = 60_000"], watcher: "finished document cancels its deadline" },
	{ file: "service", before: "finally { cancelDeadline(); }", changes: ["finally { }", "finally { void cancelDeadline; }"], watcher: "finished document cancels its deadline" },
	{ file: "reader", before: 'context.deadline?.addEventListener("abort", expire, { once: true });', changes: ["", "void expire;"], watcher: "document deadline kills the running helper and ends preparation" },
	{ file: "reader", before: 'if (context.deadline?.aborted) throw new NativeDocumentError("processing_limit", "total_time");', changes: ["", "if (false) throw new Error();"], watcher: "expired deadline stops the next helper before it starts" },
	{ file: "service", before: "if (bytes > this.preparedTextBytes)", changes: ["if (bytes >= this.preparedTextBytes)", "if (bytes > this.preparedTextBytes + 1)"], watcher: ["document exactly at the prepared text cap is published whole", "document one byte over the prepared text cap fails typed"] },
	{ file: "service", before: "PDF_PREPARED_TEXT_BYTES = 20 * 1024 * 1024", changes: ["PDF_PREPARED_TEXT_BYTES = 21 * 1024 * 1024", "PDF_PREPARED_TEXT_BYTES = 40 * 1024 * 1024"], watcher: "default prepared text cap is 20 MiB" },
	{ file: "service", before: 'const ocr = await pageText("document.ocr", page);', changes: ['const ocr = (await this.native(original, "document.ocr", { firstPage: page, pageLimit: 1 }, signal, isCurrent, deadline)).content.flatMap(item => item.type === "text" ? [item.text] : []).join("");', 'const ocr = (await this.native(original, "document.ocr", { firstPage: page, pageLimit: 1, lineLimit: 2000 }, signal, isCurrent, deadline)).content.flatMap(item => item.type === "text" ? [item.text] : []).join("");'], watcher: "OCR page longer than one response is read to its end" },
];
const FILES = { service: "src/attachments/service.ts", reader: "src/attachments/document-reader.ts", swift: "host/document-reader/DocumentRead.swift" } as const;
// Bug 752: the anchor check of scripts/mutation-select.ts stops here, before a build or a control.
// Outside the test, which other platforms skip.
requireTargets(rules.map(({ file, before }) => ({ file: FILES[file], before })));
const absolute = (text: string) => text.replace(/(from |import\()"(\.\.?\/[^"]+)"/g, (_all, lead: string, spec: string) => `${lead}"${resolve(attachments, spec)}"`);

test.skipIf(!native)("fresh seed selects real source mutants of the PDF document budgets", async () => {
	// Given: a fresh or replayed seed and one clean control over the real helper.
	const seed = process.env.ZGW_MUTATION_SEED === undefined ? randomInt(2 ** 32) : Number(process.env.ZGW_MUTATION_SEED);
	assert(Number.isSafeInteger(seed) && seed >= 0 && seed < 2 ** 32);
	console.log("PDF_BUDGET_MUTATION_SEED", seed);
	const root = realpathSync(mkdtempSync(join(tmpdir(), "pdf-budget-mutants-")));
	const servicePath = join(repo, FILES.service), readerPath = join(repo, FILES.reader), swiftPath = join(repo, FILES.swift);
	const service = readFileSync(servicePath, "utf8"), reader = readFileSync(readerPath, "utf8"), swift = readFileSync(swiftPath, "utf8");
	await build();
	const shared = sharedBuild();
	async function run(targets: readonly { path: string; guards: readonly string[] | null }[], swiftSource?: string): Promise<ReadonlyMap<string, readonly string[]>> {
		const { DOCUMENT_READER_SOURCE: _unused, ...inherited } = process.env;
		const child = Bun.spawn([process.execPath, join(repo, "test/fixtures/attachments/documents/pdf-budget-mutant.ts"), JSON.stringify(targets)],
			{ cwd: repo, stdin: "ignore", stdout: "pipe", stderr: "pipe",
				env: { ...inherited, TMPDIR: root, ...(swiftSource ? { ...shared.fixtures, DOCUMENT_READER_SOURCE: swiftSource } : shared.helper) } });
		const timer = setTimeout(() => child.kill("SIGKILL"), 140_000);
		try {
			const [exit, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
			assert.equal(exit, 0, stderr.replaceAll(homedir(), "~"));
			const line = stdout.split("\n").find(item => item.startsWith("PDF_BUDGET_VERDICT "));
			assert(line, "missing child verdict");
			const verdicts = JSON.parse(line.slice("PDF_BUDGET_VERDICT ".length)) as { path: string; killedBy: string[] }[];
			return new Map(verdicts.map(item => [item.path, item.killedBy]));
		} finally { clearTimeout(timer); child.kill(); await child.exited; }
	}
	const results: unknown[] = [];
	try {
		// When: each rule's seed-selected change is applied to a generated copy only.
		const candidates: { rule: Rule; after: string; watcher: string; target: string; swiftTarget?: string }[] = [];
		for (const [index, rule] of rules.entries()) {
			const after = rule.changes[(seed >>> index) & 1];
			assert(after !== undefined);
			const source = rule.file === "service" ? service : rule.file === "reader" ? reader : swift;
			const dir = join(root, `candidate-${index}`);
			mkdirSync(dir);
			const mutated = source.replace(rule.before, () => after);
			let serviceTarget = servicePath, swiftTarget: string | undefined;
			if (rule.file === "swift") { swiftTarget = join(dir, "DocumentRead.swift"); writeFileSync(swiftTarget, mutated); }
			else {
				serviceTarget = join(dir, "service.ts");
				const readerTarget = join(dir, "document-reader.ts");
				writeFileSync(readerTarget, rule.file === "reader" ? mutated : reader);
				const body = rule.file === "service" ? mutated : service;
				writeFileSync(serviceTarget, absolute(body).replaceAll(`"${readerPath}"`, `"${readerTarget}"`));
			}
			const watcher = typeof rule.watcher === "string" ? rule.watcher : rule.watcher[(seed >>> index) & 1];
			assert(watcher);
			candidates.push({ rule, after, watcher, target: serviceTarget, ...(swiftTarget ? { swiftTarget } : {}) });
		}
		const typescript = candidates.filter(item => !item.swiftTarget);
		const verdicts = new Map(await run([{ path: servicePath, guards: null }, ...typescript.map(item => ({ path: item.target, guards: [item.watcher] }))]));
		assert.deepEqual(verdicts.get(servicePath), []);
		for (const item of candidates.filter(entry => entry.swiftTarget)) {
			const killedBy = (await run([{ path: servicePath, guards: [item.watcher] }], item.swiftTarget)).get(servicePath);
			assert(killedBy);
			verdicts.set(item.target + item.after, killedBy);
		}
		for (const item of candidates) {
			const killedBy = verdicts.get(item.swiftTarget ? item.target + item.after : item.target);
			assert(killedBy);
			// Then: the named watcher observes the change, and no survivor is tolerated.
			assert(killedBy.includes(item.watcher), `survived:${item.rule.before} -> ${item.after}; killedBy=${JSON.stringify(killedBy)}`);
			results.push({ file: item.rule.file, before: item.rule.before, after: item.after, killedBy });
		}
		console.log("PDF_BUDGET_MUTATION_JSON", JSON.stringify({ seed, control: "passed", mutants: results.length, survivors: 0, equivalents: [], mutations: results }));
	} finally {
		await cleanup();
		console.log("PDF_BUDGET_MUTATION_CLEANUP", JSON.stringify({ source: root.replaceAll(homedir(), "~"), action: "remove" }));
		removeOwnedTemp(root);
	}
}, 290_000);
