import { deepStrictEqual, match, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importPlaced, patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 1002: the comment-checker-source patch. The engine downloads the comment checker when an agent first changes a file, and started what it
// got without comparing it with anything. Now it comes from our repository and is started only with the pinned SHA-256. The guards run the
// engine's own download and its look into the cache; a server of this process gives the archive, which holds a small text for a program.
const NAME = "comment-checker-source";
const PATCH = patchFile("omo", NAME);
const COMPONENT = "packages/omo-senpi/src/components/comment-checker";
const FILES = { release: "packages/comment-checker-core/src/release.ts", downloader: `${COMPONENT}/downloader.ts`, resolver: `${COMPONENT}/resolver.ts` } as const;
const INPUTS = "host/omo-check/source/inputs.json";

type Fn = (...args: unknown[]) => unknown;
interface Asset { readonly os: string; readonly arch: string; readonly ext: string; readonly assetName: string; readonly url: string; readonly sha256: string; readonly binarySha256: string }
export interface Modules {
	readonly at: (file: keyof typeof FILES, name: string) => Fn;
	readonly mirrors: typeof import("../../host/omo-check/source/mirrors.ts");
	readonly artifact: typeof import("../../src/engine/artifact.ts");
	readonly checksums: { readonly url: string; readonly sha256: string };
	readonly targets: readonly string[];
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const source = await patchedSource(src, root, "omo", NAME, options);
	const modules = await importPlaced(source, Object.values(FILES));
	return {
		mirrors: await import(join(root, "host/omo-check/source/mirrors.ts")) as Modules["mirrors"],
		artifact: await import(join(src, "engine/artifact.ts")) as Modules["artifact"],
		checksums: (JSON.parse(readFileSync(join(root, INPUTS), "utf8")) as { downloads: { checker: Modules["checksums"] } }).downloads.checker,
		targets: source.targets,
		at(file, name) {
			const value = modules[FILES[file]]?.[name];
			if (typeof value !== "function") throw new Error(`engine_source_export_missing:${name}`);
			return value as Fn;
		},
	};
}

const PLATFORMS = [["darwin", "x64"], ["darwin", "arm64"], ["linux", "x64"], ["linux", "arm64"], ["win32", "x64"]] as const;
const hash = (content: string | Uint8Array) => new Bun.CryptoHasher("sha256").update(content).digest("hex");
// Longer than the pieces the engine reads, and different only at the end.
const BODY = "x".repeat(1_500_000), PROGRAM = `${BODY} the pinned program\n`, OTHER = `${BODY} another program\n`;

interface Computer {
	readonly cache: string;
	readonly program: string;
	/** What the engine starts without a download, and what it starts after one. */
	readonly look: () => unknown;
	readonly download: () => Promise<unknown>;
	readonly put: (text: string, note?: string) => void;
	readonly asked: string[];
	readonly told: string[];
}

/** A computer whose engine pins `pinned` and gets `sent` for every request; null is a release without the file. */
async function computer(m: Modules, { pinned = PROGRAM, sent = PROGRAM, archive = sent }: { readonly pinned?: string; readonly sent?: string | null; readonly archive?: string | null }, use: (c: Computer) => Promise<void>): Promise<void> {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-1002-checker-"))), cache = join(home, "cache"), program = join(cache, "comment-checker");
	const packed = (text: string) => m.artifact.tarGz(new Map([["comment-checker", new TextEncoder().encode(text)]]));
	const asked: string[] = [], told: string[] = [];
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: ({ url }) => {
		asked.push(new URL(url).pathname);
		return sent === null ? new Response("", { status: 404 }) : new Response(new Uint8Array(packed(sent)));
	} });
	const asset: Asset = { os: "linux", arch: "amd64", ext: "tar.gz", assetName: "checker.tar.gz", url: "", sha256: hash(packed(archive ?? pinned)), binarySha256: hash(pinned) };
	const shared = { platform: "linux", cacheDir: cache, resolveAsset: () => asset };
	const logger = { info() {}, warn(message: string, details?: { readonly error?: string }) { told.push(`${message}: ${details?.error ?? ""}`); } };
	try {
		await use({ cache, program, asked, told,
			look: () => m.at("resolver", "resolveSenpiCommentCheckerBinary")({ ...shared, env: {}, pathLookup: () => null, requireModule: () => ({}) }),
			download: async () => await m.at("downloader", "downloadSenpiCommentCheckerBinary")({ ...shared, arch: "x64", logger, resolveAssetUrl: () => `http://127.0.0.1:${server.port}/checker.tar.gz` }),
			put(text, note) {
				mkdirSync(cache, { recursive: true });
				writeFileSync(program, text, { mode: 0o755 });
				if (note !== undefined) writeFileSync(join(cache, "comment-checker.version"), note);
			} });
	} finally {
		await server.stop(true);
		rmSync(home, { recursive: true, force: true });
	}
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "every platform gets the file of upstream's release from our repository, and the pins are upstream's own checksum file", run(m) {
		const assets = PLATFORMS.map(([platform, arch]) => m.at("release", "resolveCommentCheckerReleaseAsset")(platform, arch) as Asset);
		deepStrictEqual(assets.map(({ url }) => url), assets.map(({ assetName }) => m.mirrors.ourAddress("checker", new URL(assetName, m.checksums.url).href)));
		strictEqual(hash(assets.map(({ sha256, assetName }) => `${sha256}  ./${assetName}\n`).join("")), m.checksums.sha256);
		strictEqual(m.at("release", "resolveCommentCheckerReleaseAsset")("win32", "arm64"), null);
	} },
	{ name: "an archive that is not the pinned one is not unpacked", run: (m) => computer(m, { sent: OTHER, archive: PROGRAM }, async (c) => {
		strictEqual(await c.download(), null);
		deepStrictEqual([existsSync(c.program), c.look()], [false, null]);
		match(c.told.join("\n"), /SHA-256 mismatch for checker\.tar\.gz/);
	}) },
	{ name: "a program that is not the pinned one is not started, although it came in the pinned archive", run: (m) => computer(m, { sent: OTHER }, async (c) => {
		strictEqual(await c.download(), null);
		deepStrictEqual([existsSync(c.program), c.look()], [true, null]);
	}) },
	{ name: "a program that an engine without this check left is not started, whatever the note beside it says, and is replaced", run: (m) => computer(m, {}, async (c) => {
		c.put(OTHER, "0.8.0\n");
		strictEqual(c.look(), null);
		strictEqual(await c.download(), c.program);
		deepStrictEqual([readFileSync(c.program, "utf8"), c.look(), c.asked.length], [PROGRAM, c.program, 1]);
	}) },
	{ name: "the pinned program is taken without a download, also without a note beside it", run: (m) => computer(m, { sent: null }, async (c) => {
		c.put(PROGRAM);
		deepStrictEqual([c.look(), await c.download(), c.asked], [c.program, c.program, []]);
	}) },
];

/** What the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a new computer downloads the program once and starts it from then on", run: (m) => computer(m, {}, async (c) => {
		strictEqual(c.look(), null);
		strictEqual(await c.download(), c.program);
		deepStrictEqual([readFileSync(c.program, "utf8"), c.look(), await c.download(), c.asked, c.told], [PROGRAM, c.program, c.program, ["/checker.tar.gz"], []]);
	}) },
	{ name: "the note beside the program stays as other editions of OMO read it", run: (m) => computer(m, {}, async (c) => {
		await c.download();
		strictEqual(readFileSync(join(c.cache, "comment-checker.version"), "utf8"), "0.8.0\n");
	}) },
	{ name: "a release without the file is told with the answer of the server, and nothing is started", run: (m) => computer(m, { sent: null }, async (c) => {
		strictEqual(await c.download(), null);
		match(c.told.join("\n"), /download failed: HTTP 404/);
		ok(!existsSync(c.program));
	}) },
	{ name: "a checker that the user names or has on PATH is used as before", run: (m) => computer(m, {}, async (c) => {
		c.put(OTHER);
		const look = m.at("resolver", "resolveSenpiCommentCheckerBinary"), options = { platform: "linux", cacheDir: join(c.cache, "none"), requireModule: () => ({}) };
		strictEqual(look({ ...options, env: { OMO_COMMENT_CHECKER_BIN: c.program }, pathLookup: () => null }), c.program);
		strictEqual(look({ ...options, env: {}, pathLookup: (name: string) => `/usr/bin/${name}` }), "/usr/bin/comment-checker");
	}) },
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes only the release, the download and the look into the cache", run: ({ targets }) => deepStrictEqual([...targets].sort(),
		[...Object.values(FILES), `${COMPONENT}/types.ts`, "packages/comment-checker-core/index.d.ts", "packages/comment-checker-core/src/cached-release.ts", "packages/comment-checker-core/src/index.ts"].sort()) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["+const COMMENT_CHECKER_RELEASE_REPO", "+    sha256: \"ac73b76f", "+    sha256: \"6f69120b", "+    for (let read = readSync(", "+  return hash.digest(", "+  if (existsSync(binaryPath) && hasSha256(", "+    if (!hasSha256(archivePath",
		"+    if (!existsSync(binaryPath) || !hasSha256(", "+  return asset !== null && checkExists(cached)"].map((anchor) => ({ file: PATCH, anchor, lines: 1 })),
	{ file: "host/omo-check/source/mirrors.ts", anchor: "checker: { upstream:", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "upstream's-repository", pattern: /owen-ever\/zigmini-comment-checker/g, replace: () => "code-yeongyu/go-claude-code-comment-checker" },
	{ name: "another-pin", pattern: /(?<=sha256: ")[0-9a-f]{2}/g, replace: (two) => two === "00" ? "11" : "00" },
	{ name: "only-the-first-piece", pattern: /; read = readSync\(file, piece\)\)/g, replace: () => "; read = 0)" },
	{ name: "archive-unchecked", pattern: /if \(!hasSha256\(archivePath, asset\.sha256\)\)/g, replace: () => "if (false)" },
	{ name: "program-unchecked", pattern: / (?:&&|\|\|) !?hasSha256\((?:binaryPath|cached), asset\.binarySha256\)/g, replace: () => "" },
];
