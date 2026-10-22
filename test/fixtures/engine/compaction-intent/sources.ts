import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyPatch } from "../../../../src/engine/apply-patch.ts";

export const CORE = "@code-yeongyu/senpi/dist/core/";
export const K = `${CORE}extensions/builtin/compaction/`;
export const PATCH = "host/omo-check/patches/omo-5.1.35-compaction-intent.patch";
type Window = { readonly line: number; readonly file: string; readonly sha256: string; readonly trailingWhitespace?: Readonly<Record<string, string>>; readonly extraFinalNewline?: boolean };
type Source = { readonly path: string; readonly windows: readonly Window[] };
type Extra = { readonly path: string; readonly file: string; readonly sha256: string };
export const digest = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");

export function readSources(root: string, baseline: boolean, patches = ["model", "refusal", "preservation", ...(baseline ? [] : ["intent"])]): Map<string, string> {
	const sources = new Map<string, string>();
	const directory = join(root, "test/fixtures/engine/compaction-preservation");
	const manifest: readonly Source[] = JSON.parse(readFileSync(join(directory, "sources.json"), "utf8"));
	for (const source of manifest) {
		const lines: string[] = [];
		for (const window of source.windows) {
			let text = readFileSync(join(directory, window.file), "utf8");
			if (window.trailingWhitespace) {
				const restored = text.split("\n");
				for (const [line, whitespace] of Object.entries(window.trailingWhitespace)) restored[Number(line) - 1] += whitespace;
				text = restored.join("\n");
			}
			if (window.extraFinalNewline) text += "\n";
			if (digest(text) !== window.sha256) throw new Error(`fixture_hash_mismatch:${window.file}`);
			while (lines.length < window.line - 1) lines.push("");
			lines.push(...text.split("\n").slice(0, -1));
		}
		sources.set(source.path, lines.join("\n"));
	}
	const extraDirectory = join(root, "test/fixtures/engine/compaction-intent");
	const extras: readonly Extra[] = JSON.parse(readFileSync(join(extraDirectory, "sources.json"), "utf8"));
	for (const source of extras) {
		const text = readFileSync(join(extraDirectory, source.file), "utf8").slice(0, -1);
		if (digest(text) !== source.sha256) throw new Error(`fixture_hash_mismatch:${source.file}`);
		sources.set(source.path, text);
	}
	for (const name of patches) {
		const patch = readFileSync(join(root, `host/omo-check/patches/omo-5.1.35-compaction-${name}.patch`), "utf8");
		for (const [path, text] of applyPatch(patch, (path) => {
			const value = sources.get(path);
			if (value === undefined) throw new Error(`fixture_patch_input_missing:${path}`);
			return value;
		})) sources.set(path, text);
	}
	return sources;
}
