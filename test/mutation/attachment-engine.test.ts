import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { engineRoot } from "../fixtures/attachments/engine/candidate.ts";
import { GUARDS } from "../unit/attachment-engine.guards.ts";
import { sha } from "../fixtures/attachments/engine/runtime.ts";

test("seeded actual-code mutants are killed by document contract watchers", async () => {
	const home = process.env.HOME;
	if (!home) throw new Error("fixture_home_missing");
	const root = mkdtempSync(join(tmpdir(), "attachment-engine-mutants-"));
	const seed = process.env.ATTACHMENT_MUTATION_SEED === undefined ? randomBytes(4).readUInt32LE() : Number(process.env.ATTACHMENT_MUTATION_SEED);
	if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error("invalid_mutation_seed");
	let state = seed;
	const next = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state; };
	const source = readFileSync(join(engineRoot, "node_modules/@earendil-works/pi-ai/dist/types.js"), "utf8");
	const specs = [
		{ guard: "grant_identity", before: "metadata.grantId !== source.grantId", after: ["false", "metadata.grantId === source.grantId"] },
		{ guard: "sealed_digest", before: 'createHash("sha256").update(bytes).digest("hex") !== document.provenance.originalSha256',
			after: ["false", 'createHash("sha256").update(bytes).digest("hex") === document.provenance.originalSha256'] },
		{ guard: "provider_capability", before: 'if ((model.provider === "openai" && model.api === "openai-responses") ||',
			after: ['if ((model.api === "openai-responses") ||', 'if ((model.provider !== "openai" && model.api === "openai-responses") ||'] },
		{ guard: "serialized_budget", before: "if (bytes > documentRequestLimit(model))",
			after: ["if (false)", "if (bytes < documentRequestLimit(model))"] },
		{ guard: "delivered_images", before: 'images !== pages.filter(page => page.representation === "rendered-image").length',
			after: ["false", 'images === pages.filter(page => page.representation === "rendered-image").length'] },
		{ guard: "bounded_ocr", before: "pages.length < representation.coverage.totalPages && !representation.nextCursor",
			after: ["pages.length < representation.coverage.totalPages",
				"pages.length < representation.coverage.totalPages && !!representation.nextCursor"] },
		{ guard: "text_bytes", before: "if (textBytes > 49152)",
			after: ["if (false)", "if (textBytes < 49152)"] },
		{ guard: "visible_text", before: '!representation.content.some(part => part.type === "text" && part.text.trim() !== "")',
			after: ["false", 'representation.content.some(part => part.type === "text" && part.text.trim() !== "")',
				'!representation.content.some(part => part.type === "text" && part.text !== "")'] },
		{ guard: "text_page_kinds", before: 'pages.some(page => ["native-text", "ocr-text"].includes(page.representation))',
			after: ['pages.some(page => ["ocr-text"].includes(page.representation))',
				'pages.some(page => ["native-text"].includes(page.representation))',
				'pages.every(page => ["native-text", "ocr-text"].includes(page.representation))'] },
	];
	const results: Record<string, unknown>[] = [];
	console.log("T5_MUTATION_SEED", seed);
	try {
		symlinkSync(join(engineRoot, "node_modules"), join(root, "node_modules"));
		const prepared = [];
		for (const [index, spec] of specs.entries()) {
			const replacement = spec.after[next() % spec.after.length];
			if (replacement === undefined || source.split(spec.before).length !== 2) throw new Error("mutation_anchor_mismatch");
			const mutant = source.replace(spec.before, replacement);
			const path = join(root, `mutant-${index}.mjs`);
			writeFileSync(path, mutant);
			prepared.push({ spec, replacement, mutant, path });
		}
		// Create the entire module set before Bun resolves this directory's module cache.
		for (const { spec, replacement, mutant, path } of prepared) {
			const module = await import(path);
			const guard = GUARDS.find(item => item.name === spec.guard);
			if (!guard) throw new Error("mutation_guard_missing");
			let killed = false;
			try { await guard.run(module); }
			catch (error) { if (!(error instanceof Error)) throw error; killed = true; }
			results.push({ guard: guard.name, before: spec.before, after: replacement, sourceSha256: sha(mutant), killed });
		}
		console.log("T5_MUTATIONS", JSON.stringify({ seed, sourceSha256: sha(source), results,
			survivors: results.filter(result => result.killed !== true).length, equivalents: [] }));
		expect(results.every(result => result.killed === true)).toBe(true);
	} finally {
		const destination = join(home, ".Trash", `${basename(root)}-${crypto.randomUUID()}`);
		console.log("T5_OWNED_CLEANUP", JSON.stringify({ source: basename(root), destination: destination.replace(home, "~"), action: "move_to_trash" }));
		renameSync(root, destination);
	}
}, 30_000);
