import { strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";

// Bug 300: the system memory token estimate (function L1) counted agreement-event receipt lines, which the prompt
// never shows. The patch drops them from system/agreements.md with the engine's own receipt test ($F).
export const PATCH = "host/omo-check/patches/omo-5.1.51-memory-receipts.patch";
export const FIXTURE = "test/fixtures/engine-5151-memory-receipts-pristine.json";
export const MANIFEST = "host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json";
type Target = { readonly path: string; readonly originalSha256: string; readonly patchedSha256: string; readonly estimateSha256: string };
type Repo = { readonly lsTree: (rev: string) => Promise<string[]>; readonly show: (rev: string, path: string) => Promise<string> };
type Estimate = (repo: Repo, rev: string) => Promise<number>;
type Modules = { readonly original: Estimate; readonly patched: Estimate; readonly integrity: () => void };

const hash = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");

// Evaluate only the engine's receipt test and the estimate function, never the whole bundle. `z1` is the stock filter.
function estimate(receiptSource: string, estimateSource: string): Estimate {
	const code = `${receiptSource}\n${estimateSource}\nfunction z1(e){return e.startsWith("system/")&&e.endsWith(".md")}\nreturn L1;`;
	return new Function(code)() as Estimate;
}

function patchLine(patch: string, kind: "-" | "+"): string {
	const lines = patch.split("\n").filter((line) => line.startsWith(kind) && !line.startsWith(`${kind}${kind}${kind} `));
	if (lines.length !== 1) throw new Error(`memory_receipts_patch_line_missing:${kind}`);
	return lines[0]!.slice(1);
}

export async function load(src: string, root: string): Promise<Modules> {
	const { target, receiptSource }: { target: Target; receiptSource: string } = JSON.parse(readFileSync(join(root, FIXTURE), "utf8"));
	const manifest: { readonly revision: number; readonly candidate: string; readonly patches: readonly string[];
		readonly files: readonly { readonly path: string; readonly originalSha256: string; readonly patchedSha256: string }[] } =
		JSON.parse(readFileSync(join(root, MANIFEST), "utf8"));
	const patch = readFileSync(join(root, PATCH), "utf8");
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts"));
	const removed = patchLine(patch, "-");
	strictEqual(hash(removed), target.estimateSha256, "pristine estimate");
	// The rest of the minified line stays outside this fixture. The installer verifies whole-file hashes.
	const original = `${receiptSource}\n${removed}`;
	const patched: string | undefined = applyPatch(patch, (path: string) => {
		if (path !== target.path) throw new Error(`memory_receipts_unexpected_target:${path}`);
		return original;
	}).get(target.path);
	if (patched === undefined) throw new Error("memory_receipts_patch_empty");
	if (!patched.startsWith(`${receiptSource}\n`)) throw new Error("memory_receipts_receipt_source_changed");
	return {
		original: estimate(receiptSource, removed),
		patched: estimate(receiptSource, patched.slice(receiptSource.length + 1)),
		integrity: () => {
			// Revision 6 (dev merge with 294) keeps memory receipts and appends the agent tool authority patch after it.
			// Revision 7 (bug 369) appends the thinking scope patch after the agent tool authority patch.
			// Revision 8 (improvement 357) appends the two compaction-original patches after the thinking scope patch.
			strictEqual(manifest.revision, 8);
			strictEqual(manifest.candidate, "<zigmini home>/omo/5.1.51-zgw.8");
			strictEqual(manifest.patches.at(-5), PATCH.split("/").at(-1));
			const file = manifest.files.find((entry) => entry.path === `node_modules/${target.path}`);
			strictEqual(file?.originalSha256, target.originalSha256);
			strictEqual(file?.patchedSha256, target.patchedSha256);
			// One replace block over the estimate only: thresholds, the pressure dream ratio and receipt protection are
			// outside it, and the manifest's whole-file hashes pin the rest of the line.
			strictEqual(patch.split("\n").filter((line) => line === "@@ replace @@").length, 1);
			strictEqual(removed.startsWith("async function L1(") && removed.endsWith("return Math.floor(r/4)}"), true);
		},
	};
}

const RECEIPT = (index: number) => `<!-- agreement-event: ${index.toString(16).padStart(64, "0")} -->`;
const RECEIPT_LINE = /^<!-- agreement-event: [0-9a-f]{64} -->$/;
const bytes = (text: string) => Buffer.byteLength(text, "utf8");

function repo(files: Readonly<Record<string, string>>): Repo {
	return { lsTree: async () => Object.keys(files), show: async (_rev, path) => files[path] ?? "" };
}

// Independent expectation: the prompt shows the agreements without receipt lines (trimmed match, CRLF or LF).
function shown(agreements: string): string {
	return agreements.split(/\r?\n/).filter((line) => !RECEIPT_LINE.test(line.trim())).join("\n");
}

// Pad so the total is 3 modulo 4: an estimate that is one byte off then changes the floored token count.
function padTo3(text: string, others: number): string {
	return text + " ".repeat((7 - ((bytes(text) + others) % 4)) % 4);
}

const FRONT = "---\ndescription: Agreements - standing agreements\n---\n";
const ITEM = (index: number) => `- [project] [agent] [broken x${index}] Keep agreement number ${index} in the prompt (한국어 포함).`;

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "receipt lines in system/agreements.md do not count toward the memory estimate",
		run: async ({ original, patched }) => {
			const receipts = Array.from({ length: 400 }, (_, index) => RECEIPT(index));
			receipts[3] = `  ${receipts[3]}`;
			const agreements = `${FRONT}${ITEM(1)}\r\n${ITEM(2)}\n${receipts.join("\n")}\n`;
			// A receipt-shaped line outside agreements.md is prompt content and keeps counting.
			const persona = padTo3(`I am the agent.\n${RECEIPT(9)}\n`, bytes(shown(agreements)));
			const files = { "system/agreements.md": agreements, "system/persona.md": persona, "reference/notes.md": "x".repeat(4000) };
			const expected = Math.floor((bytes(shown(agreements)) + bytes(persona)) / 4);
			strictEqual(await patched(repo(files), "rev"), expected);
			strictEqual(await original(repo(files), "rev"), Math.floor((bytes(agreements) + bytes(persona)) / 4));
			strictEqual(expected * 4 < bytes(agreements), true);
		},
	},
	{
		name: "real memory content over the 30000-token advisory still estimates over it",
		run: async ({ patched }) => {
			const items = Array.from({ length: 1500 }, (_, index) => ITEM(index)).join("\n");
			const agreements = padTo3(`${FRONT}${items}\n${RECEIPT(1)}\n${RECEIPT(2)}`, 0);
			const expected = Math.floor(bytes(shown(agreements)) / 4);
			strictEqual(expected >= 30000, true, `expected ${expected}`);
			strictEqual(await patched(repo({ "system/agreements.md": agreements }), "rev"), expected);
			strictEqual(await patched(repo({ "reference/a.md": agreements }), "rev"), 0);
		},
	},
];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "memory receipts revision changes only the estimate and binds the pristine plugin", run: ({ integrity }) => integrity() },
];
