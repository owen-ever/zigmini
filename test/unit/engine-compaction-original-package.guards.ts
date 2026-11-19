/**
 * 357 plan todo 6 (R-8, R-18): manifest revision 8 binds the two compaction-original patches to the real 5.1.51 stock bytes.
 * The happy guard checks the shipping manifest against the built contract test engine (stock and zgw.8 candidate trees, a
 * test cache) and an independent replay of the chain. The failure guards build a sparse copy of the real stock files with
 * the real installer and show that a wrong order, a wrong hash or a missing file is refused before any candidate exists,
 * so no engine process can start on it. The production engine under ~/.zigmini is never read or written here.
 */
import { deepStrictEqual, ok, strictEqual, throws } from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type * as Installer from "../../src/engine/install.ts";
import { engineRoots, MANIFEST, PATCH, PAYLOAD_PATCH, patchedTexts } from "../fixtures/engine/compaction-original/lab.ts";
import type { Guard } from "../fixtures/mutation.ts";

type Manifest = Installer.PatchManifest & { revision: number; candidate: string; patches: string[]; files: Installer.PatchManifest["files"][number][] };
type Modules = { readonly installer: typeof Installer; readonly applyPatch: (patch: string, read: (path: string) => string) => Map<string, string>;
	readonly src: string; readonly root: string };

const sha = (data: string | Uint8Array) => new Bun.CryptoHasher("sha256").update(data).digest("hex");
const PATCH_DIR = "host/omo-check/patches";
/** Revision 7 as shipped (bug 369): patch bytes and the sha256 of JSON.stringify(files) of its 77 entries. */
const REVISION_7 = {
	patches: {
		"omo-5.1.51-rpc-port.patch": "e31aa3e7c8fb58782d7d5df8a6f52ce6115f196b0c68e9d13c9eb07af26e0ec0",
		"omo-5.1.51-compaction-port.patch": "62ae12bbb3b5570ee6b0f9eaa88ab4fea55b373a5ea09f81e7026babc6846971",
		"omo-5.1.51-provider-port.patch": "e49200d896f0d3d71a5ac72256f18667ecc3a653a7734c22061330da363d43ec",
		"omo-5.1.51-runtime-compat.patch": "da868c1df88bbc74269aa6ee2e19ed20a6a51789199bb02ef9fe96bc76ab705d",
		"omo-5.1.51-compaction-recovery.patch": "8db48bcf2dc7d2018e326df4671910219835c3fb46437a782d3e59bb5a486c42",
		"omo-5.1.51-provider-failover.patch": "71e7be462215a53c4ab4a1c5e1f23aa4d1d7d5143952fe3489f254b43f6a2a30",
		"omo-5.1.51-compaction-long-context.patch": "533f871732d582ad643b634b065d4b8fc1a619b4a92f3c5354879e8fde76bbf2",
		"omo-5.1.51-chatgpt-terra.patch": "bde2b4f6ea04264ca0e970c19458273372a94a3f1aafe10defad0d762be3789c",
		"omo-5.1.51-memory-receipts.patch": "d9935824e05b0a9a3b6b4230faf80690b65326c871f47894d0f7cbfdfa688315",
		"omo-5.1.51-agent-tool-authority.patch": "1c3cc29fb3c2cbfd977dad0321e5b7feec43b2c3f4f8229aaf4d59229aa85c5f",
		"omo-5.1.51-thinking-scope.patch": "75dd007f6833d7eb7f5e1836549a5828d85ec1c5af1b3b6b37dde7479abe7e9b",
	} as Record<string, string>,
	filesSha256: "b911c602faaeb7167bd81638847ea41abbd38e36a1636f4235ce8a2228791dff",
};
const NEW_PATCHES = [PATCH, PAYLOAD_PATCH].map((path) => path.split("/").at(-1)!);
/** Files the 357 patches change that revision 7 did not list (all exist in the stock package). */
const NEW_FILES = [
	"compaction/deterministic-fallback.d.ts", "compaction/log.d.ts", "compaction/log.js", "compaction/resume-slice.d.ts",
	"compaction/resume-slice.js", "compaction/task-intent.d.ts", "../../lifecycle-delivery.js", "../../session-manager.d.ts",
	"../../session-manager.js", "../../../modes/rpc/client-admission-record.js", "../../../modes/rpc/client-admissions.js",
	"anthropic-subscription/session-stream.d.ts", "anthropic-subscription/session-stream.js", "compaction/openai-remote-convert.d.ts",
].map((path) => `node_modules/${join("@code-yeongyu/senpi/dist/core/extensions/builtin", path)}`);

export const results: { scenario: string; rejected: boolean; error: string; published: boolean; entries: string[] }[] = [];

function manifestOf(root: string): Manifest {
	return JSON.parse(readFileSync(join(root, MANIFEST), "utf8"));
}

/** Section targets of a patch (dist paths relative to node_modules) and whether any section creates a file. */
function targets(patch: string): { readonly paths: string[]; readonly creates: boolean } {
	return { paths: [...patch.matchAll(/^\+\+\+ b\/(.+)$/gm)].map((match) => match[1]!), creates: /^--- \/dev\/null$/m.test(patch) };
}

/** A sparse home holding the real stock bytes of every manifest file, the real patches and the real manifest. */
function sparseHome(root: string, stock: string) {
	const home = mkdtempSync(join(tmpdir(), "zgw357-package-"));
	const omo = join(home, "omo");
	const own = join(omo, "5.1.51");
	const patches = join(home, "patches");
	const manifest = manifestOf(root);
	mkdirSync(patches, { recursive: true });
	for (const file of [...manifest.files.map((entry) => entry.path), "node_modules/omo-ai/bin/omo.js", "node_modules/omo-ai/plugin/LICENSE"]) {
		mkdirSync(dirname(join(own, file)), { recursive: true });
		cpSync(join(stock, file), join(own, file));
	}
	mkdirSync(join(own, "node_modules/.bin"), { recursive: true });
	symlinkSync("../omo-ai/bin/omo.js", join(own, "node_modules/.bin/omo"));
	for (const patch of manifest.patches) cpSync(join(root, PATCH_DIR, patch), join(patches, patch));
	const manifestPath = join(patches, "omo-5.1.51-gateway-port.manifest.json");
	writeFileSync(manifestPath, JSON.stringify(manifest));
	return { home, omo, own, patches, manifest, manifestPath, candidate: join(omo, "5.1.51-zgw.8"), clean: () => rmSync(home, { recursive: true, force: true }) };
}

type Scenario = { readonly name: string; readonly expected: RegExp; readonly change: (f: ReturnType<typeof sparseHome>) => void };
const entry = (f: ReturnType<typeof sparseHome>, suffix: string) => {
	const found = f.manifest.files.find((file) => file.path.endsWith(suffix));
	if (!found) throw new Error(`package_fixture_entry_missing:${suffix}`);
	return found;
};
const SCENARIOS: readonly Scenario[] = [
	{ name: "the original patch before the thinking scope patch", expected: /patch_context_mismatch|patch_hunk_offset|engine_hash_mismatch/,
		change: (f) => { f.manifest.patches.splice(-3, 2, NEW_PATCHES[0]!, "omo-5.1.51-thinking-scope.patch"); } },
	{ name: "the payload patch before the thinking scope patch", expected: /patch_context_mismatch|patch_hunk_offset|engine_hash_mismatch/,
		change: (f) => { const payload = f.manifest.patches.pop()!; f.manifest.patches.splice(-2, 0, payload); } },
	{ name: "a wrong patched hash of a new file", expected: /^Error: engine_hash_mismatch:node_modules\/@code-yeongyu\/senpi\/dist\/core\/session-manager\.js$/,
		change: (f) => { entry(f, "/core/session-manager.js").patchedSha256 = "0".repeat(64); } },
	{ name: "a wrong pristine hash of a changed file", expected: /^Error: engine_hash_mismatch:node_modules\/@code-yeongyu\/senpi\/dist\/core\/extensions\/builtin\/compaction\/rejected-recovery\.js$/,
		change: (f) => { entry(f, "/compaction/rejected-recovery.js").originalSha256 = "f".repeat(64); } },
	{ name: "a manifest without a file the payload patch changes", expected: /^Error: engine_patch_unlisted:@code-yeongyu\/senpi\/dist\/core\/extensions\/builtin\/anthropic-subscription\/session-stream\.js$/,
		change: (f) => { f.manifest.files.splice(f.manifest.files.indexOf(entry(f, "/session-stream.js")), 1); } },
	{ name: "a stock tree without a file the original patch changes", expected: /^Error: engine_hash_mismatch:node_modules\/@code-yeongyu\/senpi\/dist\/core\/lifecycle-delivery\.js$/,
		change: (f) => { rmSync(join(f.own, entry(f, "/core/lifecycle-delivery.js").path)); } },
	{ name: "a manifest without the payload patch", expected: /^Error: engine_hash_mismatch:/,
		change: (f) => { f.manifest.patches.pop(); } },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "current candidate and runtime share exact patch bindings", async run({ installer, applyPatch, src, root }) {
		// Given the shipping manifest, the real patches and the built contract test engine (stock + zgw.8 candidate).
		const manifest = manifestOf(root);
		const { stock, candidate } = engineRoots();
		strictEqual(manifest.revision, 8);
		strictEqual(manifest.candidate, "<zigmini home>/omo/5.1.51-zgw.8");
		strictEqual(candidate.endsWith("/5.1.51-zgw.8"), true);
		deepStrictEqual(manifest.patches, [...Object.keys(REVISION_7.patches), ...NEW_PATCHES]);
		// Revision 7 stays reproducible: its patch bytes are unchanged and replaying them from stock gives its 77 entries.
		for (const [patch, digest] of Object.entries(REVISION_7.patches)) strictEqual(sha(readFileSync(join(root, PATCH_DIR, patch))), digest, patch);
		const texts = new Map<string, string>();
		const read = (path: string) => texts.get(path) ?? readFileSync(join(stock, "node_modules", path), "utf8");
		const replay = (patches: readonly string[]) => {
			for (const patch of patches) for (const [path, text] of applyPatch(readFileSync(join(root, PATCH_DIR, patch), "utf8"), read)) texts.set(path, text);
		};
		replay(manifest.patches.slice(0, 11));
		const seven = manifest.files.slice(0, 77).map((file) => {
			const text = texts.get(file.path.replace(/^node_modules\//, ""));
			return { ...file, patchedSha256: text === undefined ? file.originalSha256 : sha(text) };
		});
		strictEqual(sha(JSON.stringify(seven)), REVISION_7.filesSha256);
		// When the two 357 patches are replayed, then every listed file equals its manifest hash, every target is listed,
		// every target exists in stock (no new-file diffs) and the 14 new entries come after the revision 7 entries.
		replay(NEW_PATCHES);
		const listed = new Map(manifest.files.map((file) => [file.path, file]));
		// The two patches change disjoint files, so their relative order cannot change bytes; every other order is refused below.
		const [core, payload] = NEW_PATCHES.map((patch) => targets(readFileSync(join(root, PATCH_DIR, patch), "utf8")).paths);
		deepStrictEqual(core!.filter((path) => payload!.includes(path)), []);
		strictEqual(listed.size, manifest.files.length);
		deepStrictEqual(manifest.files.slice(77).map((file) => file.path), NEW_FILES);
		for (const patch of NEW_PATCHES) {
			const { paths, creates } = targets(readFileSync(join(root, PATCH_DIR, patch), "utf8"));
			strictEqual(creates, false, patch);
			ok(paths.length > 0, patch);
			for (const path of paths) {
				ok(listed.has(`node_modules/${path}`), `unlisted ${path}`);
				ok(existsSync(join(stock, "node_modules", path)), `stock ${path}`);
			}
		}
		for (const file of manifest.files) {
			const text = texts.get(file.path.replace(/^node_modules\//, ""));
			strictEqual(text === undefined ? file.originalSha256 : sha(text), file.patchedSha256, file.path);
		}
		// The built candidate the contract suite runs on carries exactly these bytes, and the stock its pristine bytes.
		installer.verifyHashes(stock, manifest, "originalSha256");
		installer.verifyHashes(candidate, manifest, "patchedSha256");
		// The lab loader (the unit guards' engine) gives the same bytes for every file the two patches change.
		const { patched } = await patchedTexts(src, root, [PATCH, PAYLOAD_PATCH]);
		for (const [path, text] of patched) strictEqual(sha(text), listed.get(`node_modules/${path}`)?.patchedSha256, `lab ${path}`);
		// And the installer publishes the same candidate from the real stock bytes.
		const f = sparseHome(root, stock);
		try {
			strictEqual(installer.buildPatched("5.1.51", f.omo, f.patches), "5.1.51-zgw.8");
			installer.verifyHashes(f.candidate, manifest, "patchedSha256");
			deepStrictEqual(readdirSync(f.omo).sort(), ["5.1.51", "5.1.51-zgw.8"]);
		} finally { f.clean(); }
	} },
	...SCENARIOS.map((scenario): Guard<Modules> => ({
		name: `wrong manifest order bytes or launcher is rejected before runtime: ${scenario.name}`,
		run({ installer, root }) {
			// Given one defect in a sparse copy of the real stock and patches (the shipping files are not changed).
			const f = sparseHome(root, engineRoots().stock);
			try {
				scenario.change(f);
				writeFileSync(f.manifestPath, JSON.stringify(f.manifest));
				// When the real installer is asked to publish, then it refuses before any candidate or partial folder exists,
				// so there is no executable to launch and no provider call can follow.
				let error = "";
				throws(() => {
					try { installer.buildPatched("5.1.51", f.omo, f.patches); } catch (caught) { error = String(caught); throw caught; }
				}, scenario.expected);
				const entries = readdirSync(f.omo);
				deepStrictEqual(entries, ["5.1.51"]);
				strictEqual(existsSync(f.candidate), false);
				results.push({ scenario: scenario.name, rejected: true, error: error.replace(/^Error: /, ""), published: false, entries });
			} finally { f.clean(); }
		},
	})),
];

export async function load(src: string, root: string): Promise<Modules> {
	return { installer: await import(join(src, "engine/install.ts")), applyPatch: (await import(join(src, "engine/apply-patch.ts"))).applyPatch, src, root };
}
