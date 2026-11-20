import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Guard } from "../fixtures/mutation.ts";

export const PATCH = "host/omo-check/patches/omo-5.1.51-chatgpt-terra.patch";
export const FIXTURE = "test/fixtures/engine-5151-terra-pristine.json";
export const MANIFEST = "host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json";
type Model = {
	readonly id: string;
	readonly name: string;
	readonly cost: Readonly<Record<string, unknown>>;
	readonly contextWindow: number;
	readonly maxTokens: number;
};
type Catalog = Readonly<Record<string, Readonly<Record<string, Model>>>>;
type Target = { readonly path: string; readonly line: number; readonly lineSha256: string; readonly originalSha256: string };
type Fixture = { readonly sol: Model; readonly terra: Model; readonly targets: readonly Target[] };
type Modules = {
	readonly expected: Model;
	readonly catalogs: readonly { readonly path: string; readonly original: Catalog; readonly patched: Catalog }[];
	readonly integrity: () => void;
};

// Bundles inline the JSON object. Read that object alone, never execute a bundle or start a worker.
export function catalog(text: string, path: string): Catalog {
	if (path.endsWith(".json")) return JSON.parse(text);
	const marker = "chatgpt_subscription_default=";
	const start = text.indexOf(marker) + marker.length;
	if (start < marker.length || text[start] !== "{") throw new Error("terra_catalog_missing");
	let depth = 0, quoted = false, escaped = false;
	for (let index = start; index < text.length; index++) {
		const char = text[index];
		if (quoted) {
			if (escaped) escaped = false;
			else if (char === "\\") escaped = true;
			else if (char === '"') quoted = false;
		} else if (char === '"') quoted = true;
		else if (char === "{") depth++;
		else if (char === "}" && --depth === 0) return new Function(`return (${text.slice(start, index + 1)});`)();
	}
	throw new Error("terra_catalog_unclosed");
}

export async function load(src: string, root: string): Promise<Modules> {
	const fixture: Fixture = JSON.parse(readFileSync(join(root, FIXTURE), "utf8"));
	const manifest: { readonly revision: number; readonly patches: readonly string[];
		readonly files: readonly { readonly path: string; readonly originalSha256: string }[] } =
		JSON.parse(readFileSync(join(root, MANIFEST), "utf8"));
	const patch = readFileSync(join(root, PATCH), "utf8");
	const { applyPatch } = await import(join(src, "engine/apply-patch.ts"));
	const hash = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
	const originals = new Map<string, string>();
	for (const target of fixture.targets) {
		const section = patch.split(`--- a/${target.path}\n`)[1]?.split("\n--- a/")[0];
		const removed = section?.split("\n").filter((line) => line.startsWith("-") && !line.startsWith("---")).map((line) => line.slice(1));
		if (!removed || removed.length !== 1) throw new Error(`terra_pristine_line_missing:${target.path}`);
		strictEqual(hash(`${removed[0]}\n`), target.lineSha256, target.path);
		// Unchanged bundle content stays outside this small fixture. The installer verifies whole-file hashes.
		originals.set(target.path, `${"\n".repeat(target.line - 1)}${removed[0]}\n`);
	}
	const patched = applyPatch(patch, (path: string) => {
		const text = originals.get(path);
		if (text === undefined) throw new Error(`terra_unexpected_target:${path}`);
		return text;
	});
	const expected = { ...fixture.sol, id: fixture.terra.id, name: fixture.terra.name, cost: fixture.terra.cost,
		contextWindow: fixture.terra.contextWindow, maxTokens: fixture.terra.maxTokens };
	return {
		expected,
		catalogs: fixture.targets.map(({ path }) => ({
			path, original: catalog(originals.get(path) ?? "", path), patched: catalog(patched.get(path) ?? "", path),
		})),
		integrity: () => {
			// Revision 6 (dev merge of bug 300 and 294) appends memory receipts, then agent tool authority, after Terra.
			// Revision 7 (bug 369) appends the thinking scope patch and binds sdk.js and settings-manager.js.
			// Revision 8 (improvement 357) appends the two compaction-original patches and binds 14 more files.
			strictEqual(manifest.revision, 8);
			strictEqual(manifest.patches.at(-6), PATCH.split("/").at(-1));
			strictEqual(manifest.files.length, 91);
			for (const target of fixture.targets) {
				strictEqual(manifest.files.find((file) => file.path === `node_modules/${target.path}`)?.originalSha256, target.originalSha256);
			}
		},
	};
}

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	...["provider JSON", "shared bundle", "session worker"].map((name, index) => ({
		name: `Terra is available with subscription metadata in ${name}`,
		run: ({ catalogs, expected }: Modules) => {
			const entry = catalogs[index];
			if (!entry) throw new Error("terra_catalog_fixture_missing");
			const original = entry.original["openai-codex-responses"];
			const patched = entry.patched["openai-codex-responses"];
			strictEqual(original?.["chat:gpt-6.1-terra"], undefined);
			strictEqual(patched?.["chat:gpt-6.1-terra-fast"], undefined);
			deepStrictEqual(patched, { ...original, "chat:gpt-6.1-terra": expected });
		},
	})),
];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "Terra revision binds all three pristine runtime catalog targets", run: ({ integrity }) => integrity() },
];
