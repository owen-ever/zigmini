#!/usr/bin/env bun
/**
 * Builds the gateway's engine from the upstream source and the patches of series.json into one artifact file
 * (src/engine/artifact.ts describes it). Nothing is published or uploaded.
 *
 *   bun host/omo-check/source/build.ts --version <x.y.z-beta> --out <folder> --node <node> --npm <npm> --bun <bun 1.5.0>
 *     [--senpi <checkout>] [--omo <checkout>] [--downloads <folder>] [--series <folder>]
 *
 * --version        the engine's own version (src/engine/build-id.ts). A published one is never built again with other content.
 * --senpi, --omo   local checkouts at the commits of series.json; they are only read. Without them the tags are fetched.
 * --downloads      a folder that may already hold the files of inputs.json, under any name; the sha256 finds them.
 * --series         another folder with series.json and the patches (default: this one).
 *
 * The build always runs in BUILD_FOLDER, one build at a time, and removes that folder on success, failure and a stop signal.
 * The step logs stay in <out>/engine-build-logs-<time>. The network is needed for npm packages, the submodules of omo and missing downloads.
 */
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { applyPatch } from "../../../src/engine/apply-patch.ts";
import { assertInstalled } from "../../../src/engine/artifact-install.ts";
import { engineBuild, engineBuildId, engineFile, type EngineVersions, engineVersions } from "../../../src/engine/build-id.ts";
import {
	BUNDLED_NOTICE, checkArtifact, clientProblems, type EngineInfo, installManifest, LEFT_OUT,
	MODIFIED_NOTICE, NATIVE_FILES, NATIVE_TARGETS, OMO_PACKAGE, type PackRecord, packFile, type PatchRecord, PTY_PACKAGE, readPack, SECRET_TARGETS,
	SENPI_PACKAGE, SENPI_PACKS, seriesHash, sha256, type SourceRef, sourceSchema, STORE_WORKER, tarGz, workerSchema,
} from "../../../src/engine/artifact.ts";
import { addressProblems, type Checksums, type Fetch, MIRROR_NAMES, type MirrorName, sumsOf } from "./mirrors.ts";
import { nodeSkillProblems, useBunInSkills } from "./skill-commands.ts";

export type Repo = "senpi" | "omo";
const REPOS: readonly Repo[] = ["senpi", "omo"];
const MINUTE = 60_000;
/**
 * The one place an engine is built. esbuild writes the path of the source tree into senpi's bundle (session-worker.js, and through
 * its hash the names of about 60 files), so the path ends up on every user's computer: it may not be in a home folder, and a
 * fixed one gives the same files for the same source.
 */
export const BUILD_FOLDER = "/private/tmp/zigmini-engine-build";
const SCHEMA_SOURCE = "packages/omo-senpi/src/components/thread/gateway/schema.ts";
/** Source whose patched form would not reach the artifact: npm's chord and native files are used, and the proprietary client may not be changed. */
const UNPATCHABLE: Readonly<Record<Repo, readonly string[]>> = { senpi: ["packages/chord/", "crates/"], omo: ["packages/omo-senpi/vendor/", "crates/"] };
/** Committed bundles of omo-ai/bin/lib that upstream regenerates by hand when their sources change (omo script/ci-platform-bundles.mjs). */
const GENERATED = ["build-remote-sdk.ts", "build-service-auth.ts", "build-reflection-lock.ts", "build-device-service-diagnostics.ts"];

interface Download { readonly url: string; readonly sha256: string }
interface Inputs {
	readonly omo: string;
	readonly senpi: string;
	readonly bun: string;
	readonly nodeMajor: number;
	readonly packagesUntil: string;
	readonly downloads: Readonly<Record<"senpi" | "pty" | "keychain", Download> & Record<MirrorName, Checksums>>;
}
export interface SeriesPatch { readonly repo: Repo; readonly name: string; readonly text: string }
export interface Series {
	readonly omo: string;
	readonly senpi: string;
	readonly sources: Readonly<Record<Repo, SourceRef>>;
	readonly patches: readonly SeriesPatch[];
}
export interface BuildOptions {
	readonly version: string;
	readonly out: string;
	readonly node: string;
	readonly npm: string;
	readonly bun: string;
	readonly senpi?: string;
	readonly omo?: string;
	readonly downloads?: string;
	readonly series?: string;
}

/** series.json with the text of every patch it lists; a listed patch without a file stops the build before any work. */
export function readSeries(folder: string): Series {
	const series = JSON.parse(readFileSync(join(folder, "series.json"), "utf8")) as Omit<Series, "patches"> & { readonly patches: readonly Omit<SeriesPatch, "text">[] };
	const file = (patch: Omit<SeriesPatch, "text">) => join(folder, patch.repo, `${patch.name}.patch`);
	const missing = series.patches.filter((patch) => !existsSync(file(patch))).map((patch) => `${patch.repo}/${patch.name}`);
	if (missing.length > 0) throw new Error(`engine_patch_missing:${missing.join(",")}`);
	return { ...series, patches: series.patches.map((patch) => ({ ...patch, text: readFileSync(file(patch), "utf8") })) };
}

/** Applies the patches of one repository in series order and returns the files they changed. */
export function applySeries(repo: Repo, tree: string, patches: readonly SeriesPatch[]): string[] {
	const changed = new Set<string>();
	for (const patch of patches.filter((entry) => entry.repo === repo)) {
		const files = applyPatch(patch.text, (path) => {
			if (UNPATCHABLE[repo].some((folder) => path.startsWith(folder))) throw new Error(`engine_patch_without_effect:${repo}/${patch.name}:${path}`);
			const file = join(tree, path);
			if (!lstatSync(file).isFile()) throw new Error(`engine_patch_target_invalid:${repo}/${patch.name}:${path}`);
			return readFileSync(file, "utf8");
		});
		for (const [path, content] of files) {
			writeFileSync(join(tree, path), content);
			changed.add(path);
		}
	}
	return [...changed].sort();
}

function kill(pid: number): boolean {
	try {
		process.kill(pid, "SIGKILL");
		return true;
	} catch (error) {
		// macOS answers EPERM for a group in which only zombies are left.
		if (!["ESRCH", "EPERM"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
		return false;
	}
}

function isRunning(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

/**
 * Runs `run` in the build folder and removes the folder afterwards. Making the folder is the lock: a second build and the
 * folder of a killed build are errors, and nothing that is already there is touched. The parameters are for tests.
 */
export async function withBuildFolder<T>(run: (folder: string) => Promise<T>, folder = BUILD_FOLDER, home = userInfo().homedir): Promise<T> {
	const parent = dirname(folder);
	if (realpathSync(parent) !== parent || folder.startsWith(`${home}/`)) throw new Error(`engine_build_folder_not_neutral:${folder}`);
	const owner = join(folder, "owner.pid");
	try {
		mkdirSync(folder, { mode: 0o700 });
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		const pid = existsSync(owner) ? Number(readFileSync(owner, "utf8")) : 0;
		if (pid > 0 && isRunning(pid)) throw new Error(`engine_build_running:${pid}`);
		throw new Error(`engine_build_leftover:${folder} is from a build that was killed; remove it and start again`);
	}
	try {
		writeFileSync(owner, String(process.pid));
		return await run(folder);
	} finally {
		rmSync(folder, { recursive: true, maxRetries: 5 });
	}
}

/** `root` and everything below it, also children that lead a process group of their own (senpi's build makes such children). */
function family(root: number): number[] {
	const rows = Bun.spawnSync(["/bin/ps", "-axo", "pid=,ppid="], { windowsHide: true }).stdout.toString().trim().split("\n").map((row) => row.trim().split(/\s+/).map(Number));
	const found = [root];
	for (const pid of found) for (const [child, parent] of rows) if (parent === pid) found.push(child!);
	return found;
}

/** Runs the commands of the build, each in its own process group with a time limit. No process of a step outlives it. */
export class Steps {
	private count = 0;
	constructor(private readonly env: Readonly<Record<string, string>>, readonly logs: string, private readonly signal: AbortSignal) {}

	/** Returns the output of the command; the output and the errors also go to files in the log folder. */
	async run(name: string, command: readonly string[], cwd: string, limitMs: number): Promise<string> {
		this.signal.throwIfAborted();
		const log = join(this.logs, `${String(++this.count).padStart(2, "0")}-${name}`);
		console.log(`ENGINE_BUILD_STEP ${name}`);
		// Files, not pipes: a pipe would stay open as long as any grandchild holds it.
		const child = Bun.spawn([...command], { cwd, env: { ...this.env }, stdin: "ignore", stdout: Bun.file(`${log}.out`), stderr: Bun.file(`${log}.err`), detached: true, windowsHide: true });
		let ended: string | null = null;
		const stop = (reason: string) => {
			ended ??= reason;
			for (const pid of family(child.pid)) kill(pid);
		};
		const timer = setTimeout(() => stop(`limit_${limitMs}_ms`), limitMs);
		const onAbort = () => stop("stopped");
		this.signal.addEventListener("abort", onAbort);
		let code: number;
		try {
			code = await child.exited;
		} finally {
			clearTimeout(timer);
			this.signal.removeEventListener("abort", onAbort);
			for (let tries = 0; kill(-child.pid) && tries < 250; tries++) await Bun.sleep(20);
		}
		if (ended !== null) throw new Error(`engine_build_step_${ended}:${name}`);
		if (code !== 0) throw new Error(`engine_build_step_failed:${name}:${code}\n${readFileSync(`${log}.err`, "utf8").slice(-4000)}`);
		return readFileSync(`${log}.out`, "utf8");
	}
}

/** The environment of every step: only the given tools and the system's, and a home, a temp folder and caches inside the work folder. */
export function stepEnv(work: string): Record<string, string> {
	return {
		PATH: `${join(work, "bin")}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: join(work, "home"), TMPDIR: join(work, "tmp"), LANG: "en_US.UTF-8", TZ: "UTC",
		GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0",
		BUN_INSTALL_CACHE_DIR: join(work, "cache/bun"), npm_config_cache: join(work, "cache/npm"), npm_config_update_notifier: "false",
	};
}

/** Links the tools into the PATH of the steps. npm must be npm's own script: a wrapper could start another Node. */
export function linkTools(folder: string, tools: Readonly<Record<"node" | "npm" | "bun", string>>): void {
	mkdirSync(folder, { recursive: true });
	for (const [name, path] of Object.entries(tools)) {
		const real = realpathSync(path);
		if (name === "npm" && basename(real) !== "npm-cli.js") throw new Error("engine_build_npm_is_not_npm_cli_js");
		symlinkSync(real, join(folder, name));
	}
}

/** Puts the tagged source into `tree`. A local checkout must be clean and at the commit; it is read through git only. */
export async function fetchSource(steps: Steps, repo: string, source: SourceRef, tree: string, checkout?: string): Promise<void> {
	const git = (name: string, cwd: string, ...args: string[]) => steps.run(`${repo}-${name}`, ["git", ...args], cwd, 10 * MINUTE);
	if (checkout !== undefined) {
		const head = (await git("head", checkout, "rev-parse", "HEAD")).trim();
		if (head !== source.commit) throw new Error(`engine_source_commit:${repo}:${head}`);
		if ((await git("status", checkout, "status", "--porcelain", "--untracked-files=all")).trim() !== "") throw new Error(`engine_source_dirty:${repo}`);
	}
	mkdirSync(tree);
	const tag = `refs/tags/${source.tag}`;
	await git("init", tree, "init", "--quiet");
	await git("fetch", tree, "fetch", "--quiet", "--depth", "1", checkout ?? source.url, `${tag}:${tag}`);
	await git("checkout", tree, "checkout", "--quiet", "--detach", tag);
	const head = (await git("verify", tree, "rev-parse", "HEAD")).trim();
	if (head !== source.commit) throw new Error(`engine_source_commit:${repo}:${head}`);
}

/** A file of inputs.json, from the given folder if it is there, else from its address. The sha256 decides in both cases. */
export async function getDownload(download: Download, target: string, signal: AbortSignal, folder?: string): Promise<void> {
	for (const entry of folder === undefined ? [] : readdirSync(folder, { withFileTypes: true })) {
		if (!entry.isFile()) continue;
		const bytes = readFileSync(join(folder!, entry.name));
		if (sha256(bytes) === download.sha256) return writeFileSync(target, bytes);
	}
	const response = await fetch(download.url, { signal: AbortSignal.any([signal, AbortSignal.timeout(10 * MINUTE)]) });
	if (!response.ok) throw new Error(`engine_download_failed:${response.status}:${download.url}`);
	const bytes = new Uint8Array(await response.arrayBuffer());
	if (sha256(bytes) !== download.sha256) throw new Error(`engine_download_hash_mismatch:${download.url}`);
	writeFileSync(target, bytes);
}

/** Copies the native files of the published packages over the source tree. Their list is fixed, so a missing one stops the build. */
export function copyNatives(senpiPackage: string, ptyPackage: string, tree: string): void {
	for (const [name, from, to] of [[SENPI_PACKAGE, senpiPackage, "packages/coding-agent"], [PTY_PACKAGE, ptyPackage, "packages/pty"]] as const) {
		for (const file of NATIVE_FILES[name]!) {
			mkdirSync(dirname(join(tree, to, file)), { recursive: true });
			cpSync(join(from, file), join(tree, to, file));
		}
	}
}

interface PackageJson {
	name?: string;
	version?: string;
	license?: unknown;
	files?: string[];
	imports?: Record<string, unknown>;
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
	optionalDependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
}
const readJson = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;
const writeJson = (file: string, value: unknown): void => writeFileSync(file, `${JSON.stringify(value, null, "\t")}\n`);

/**
 * The licence texts of the npm packages that the bundles of `packages` can contain: everything their manifests reach
 * through installed dependencies. The bundlers drop licence comments (senpi scripts/build-coding-agent-bundle.mjs sets
 * legalComments to "none"). The list can name more than the bundles hold; a package that is not installed on the build
 * machine cannot be in them.
 */
export function bundledNotices(tree: string, packages: readonly string[]): string {
	const root = realpathSync(tree);
	const sections = new Map<string, string>();
	const seen = new Set<string>();
	const find = (from: string, name: string): string | null => {
		for (let folder = from; ; folder = dirname(folder)) {
			const candidate = join(folder, "node_modules", name);
			if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
			if (folder === root || folder === dirname(folder)) return null;
		}
	};
	const visit = (folder: string): void => {
		if (seen.has(folder)) return;
		seen.add(folder);
		const manifest = readJson<PackageJson>(join(folder, "package.json"));
		const workspace = !relative(root, folder).split("/").includes("node_modules");
		if (!workspace) {
			const texts = readdirSync(folder).filter((name) => /^(?:licen[sc]e|copying|notice)(?:[.-].*)?$/i.test(name) && statSync(join(folder, name)).isFile()).sort()
				.map((name) => readFileSync(join(folder, name), "utf8").trim());
			const licence = typeof manifest.license === "string" ? manifest.license : "not stated in package.json";
			sections.set(`${manifest.name}@${manifest.version}`, `Licence: ${licence}\n\n${texts.length === 0 ? "The package has no licence file." : texts.join("\n\n")}`);
		}
		const names = Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies, ...(workspace ? manifest.devDependencies : {}) });
		for (const name of names) {
			const next = find(folder, name);
			if (next !== null) visit(next);
		}
	};
	for (const path of packages) visit(realpathSync(join(root, path)));
	return `# Notices of bundled packages\n\nThe bundled scripts can contain code of these npm packages.\n${
		[...sections].sort(([a], [b]) => a < b ? -1 : 1).map(([name, section]) => `\n## ${name}\n\n${section}\n`).join("")}`;
}

/** The prominent note of a modified copy that OMO's licence asks for (LICENSE.md, Notices), used for senpi as well. */
export function modifiedNotice(series: Series, versions: EngineVersions, changed: Readonly<Record<Repo, readonly string[]>>): string {
	const list = (items: readonly string[]) => items.length === 0 ? "- none\n" : items.map((item) => `- ${item}\n`).join("");
	const section = (repo: Repo, title: string) => `
## ${title}

Source: ${series.sources[repo].url}, tag ${series.sources[repo].tag}, commit ${series.sources[repo].commit}

Patches, in order:

${list(series.patches.filter((patch) => patch.repo === repo).map((patch) => `${repo}/${patch.name}`))}
Changed source files:

${list(changed[repo])}`;
	return `# This software was modified by zigmini

zigmini (https://github.com/owen-ever/zigmini) changed senpi and OMO and built these packages from the changed source.
They are not official releases of either project. Do not report problems of this build to their authors.

Versions: omo-ai ${versions.omo}, senpi ${versions.senpi}

- senpi is under the MIT License.
- OMO (omo-ai) is under the Sustainable Use License 1.0. It may be used for internal business purposes and for
  non-commercial or personal use, and passed on only free of charge for non-commercial purposes.
${section("senpi", "senpi")}${section("omo", "OMO")}
Besides the patches, zigmini gave the packages version names of their own, gave the senpi packages the names of their
source folders, added the licence files, made the documents and scripts of omo-ai's skills name bun instead of node in
their commands, and left these parts of the omo-ai package out:

${list(LEFT_OUT)}
\`plugin/runtime/bunshin-ts\` is proprietary (OmO Device Service End-User License Agreement) and is not in this build. The
notice of the plugin still names it, because the notice is kept as upstream wrote it.
`;
}

export type Licences = Readonly<Record<string, string>>;

function writeLicences(folder: string, manifest: PackageJson, licences: Licences): void {
	for (const [name, content] of Object.entries(licences)) if (!existsSync(join(folder, name))) writeFileSync(join(folder, name), content);
	manifest.files = [...new Set([...manifest.files ?? [], ...Object.keys(licences)])];
}

/** Our version of the engine packages in every dependency field, without upstream's `npm:` aliases (src/engine/artifact.ts SENPI_PACKS). */
function ownDependencies(manifest: PackageJson, version: string): void {
	const names = Object.values(SENPI_PACKS);
	for (const field of ["dependencies", "optionalDependencies", "peerDependencies"] as const) {
		for (const name of Object.keys(manifest[field] ?? {})) if (names.includes(name)) manifest[field]![name] = version;
	}
}

/** Turns the unpacked npm package of a senpi release into ours: source name, version, siblings and licence files. */
export function finishSenpiPackage(folder: string, versions: EngineVersions, licences: Licences): string {
	const file = join(folder, "package.json");
	const manifest = readJson<PackageJson>(file);
	const name = Object.hasOwn(SENPI_PACKS, manifest.name ?? "") ? SENPI_PACKS[manifest.name!]! : null;
	if (name === null) throw new Error(`engine_pack_unknown:${manifest.name}`);
	manifest.name = name;
	manifest.version = versions.senpi;
	ownDependencies(manifest, versions.senpi);
	writeLicences(folder, manifest, licences);
	writeJson(file, manifest);
	return name;
}

/**
 * Takes LEFT_OUT out of the built omo-ai before it is packed for the first time: upstream's build always puts the client in. A
 * path that is not there means that upstream changed and the list has to be read again.
 */
export function removeLeftOut(folder: string): void {
	for (const path of LEFT_OUT) {
		if (!existsSync(join(folder, path))) throw new Error(`engine_left_out_missing:${path}`);
		rmSync(join(folder, path), { recursive: true });
	}
	const plugin = join(folder, "plugin/package.json");
	const pluginManifest = readJson<PackageJson>(plugin);
	delete pluginManifest.imports?.["#bunshin-ts"];
	writeJson(plugin, pluginManifest);
}

/** The same as finishSenpiPackage for omo-ai. */
export function finishOmoPackage(folder: string, versions: EngineVersions, licences: Licences): string {
	// Upstream writes the time of the build here (stage-ast-grep-mcp-runtime.mjs); a fixed one keeps two builds of one source equal.
	const staged = join(folder, "plugin/runtime/ast-grep-mcp/manifest.json");
	writeJson(staged, { ...readJson<object>(staged), stagedAtUtc: "2000-01-01T00:00:00.000Z" });
	const file = join(folder, "package.json");
	const manifest = readJson<PackageJson>(file);
	if (manifest.name !== OMO_PACKAGE) throw new Error(`engine_pack_unknown:${manifest.name}`);
	manifest.version = versions.omo;
	ownDependencies(manifest, versions.senpi);
	writeLicences(folder, manifest, licences);
	writeJson(file, manifest);
	useBunInSkills(folder);
	return OMO_PACKAGE;
}

function onlyFile(folder: string): string {
	const files = readdirSync(folder);
	if (files.length !== 1) throw new Error(`engine_pack_count:${files.length}`);
	return join(folder, files[0]!);
}

interface Work { readonly folder: string; readonly steps: Steps; readonly signal: AbortSignal }
interface Built { readonly packs: readonly string[]; readonly bundled: string; readonly changed: readonly string[] }

/** senpi and its siblings as upstream's publish-npm.yml packs them. */
async function buildSenpi({ folder, steps }: Work, series: Series, checkout: string | undefined): Promise<Built> {
	const tree = join(folder, "senpi");
	await fetchSource(steps, "senpi", series.sources.senpi, tree, checkout);
	const changed = applySeries("senpi", tree, series.patches);
	await steps.run("senpi-install", ["npm", "install", "--ignore-scripts", "--no-audit", "--no-fund"], tree, 15 * MINUTE);
	const natives = join(folder, "natives");
	for (const name of ["senpi", "pty"]) {
		mkdirSync(join(natives, name), { recursive: true });
		await steps.run(`senpi-natives-${name}`, ["/usr/bin/tar", "-xzf", join(folder, `download-${name}`), "-C", join(natives, name)], folder, 2 * MINUTE);
	}
	copyNatives(join(natives, "senpi/package"), join(natives, "pty/package"), tree);
	const bundled = bundledNotices(tree, ["packages/coding-agent"]);
	await steps.run("senpi-build", ["npm", "run", "build"], tree, 20 * MINUTE);
	const packed = join(folder, "senpi-packs");
	await steps.run("senpi-pack", ["node", "scripts/publish.mjs", `--pack-dir=${packed}`,
		`--require-native-prebuilds=${NATIVE_TARGETS.join(",")}`, `--require-socket-secret-bridge=${SECRET_TARGETS.join(",")}`], tree, 15 * MINUTE);
	const manifest = readJson<{ packages: { name: string; tarball: string }[] }>(join(packed, "manifest.json"));
	const names = manifest.packages.map((pack) => pack.name).sort().join(",");
	if (names !== Object.keys(SENPI_PACKS).sort().join(",")) throw new Error(`engine_senpi_release_set:${names}`);
	return { packs: manifest.packages.map((pack) => join(packed, pack.tarball)), bundled, changed };
}

const NAME_READER = "packages/senpi-task/src/runners/engine-spawned-by.ts";

/**
 * Bug 965: the engine's task tool decides by the engine's version name what a child session may be given, and takes a name it cannot
 * read for an engine that can do nothing. A new release may bring another reader and a change of ours another name, so every build asks
 * the reader about the name it gives.
 */
export async function assertNameRead(tree: string, name: string): Promise<void> {
	const reader = await import(join(tree, NAME_READER)) as Record<"engineAcceptsSpawnedBy" | "engineRefusesProviderRequestsAt", (version: string) => boolean>;
	if (!reader.engineAcceptsSpawnedBy(name) || !reader.engineRefusesProviderRequestsAt(name)) throw new Error(`engine_build_name_unread:${name}`);
}

interface Acquired { readonly path: string | null; readonly sha256?: string; readonly diagnostic?: { readonly cause: string } }
interface CheckerAsset { readonly assetName: string; readonly sha256: string }

/**
 * Bug 1002: the engine downloads some programs at their first use, and an address nobody fills is seen only by users. So every build has the
 * engine's own code get each program for each platform into an empty folder, as on a new computer. `sums` are those of upstream's checksum files.
 */
export async function assertDownloads(tree: string, version: string, sums: Readonly<Record<MirrorName, ReadonlyMap<string, string>>>, folder: string, get: Fetch = fetch): Promise<void> {
	const load = async (path: string) => await import(join(tree, "packages", path)) as Record<string, (...args: readonly unknown[]) => unknown>;
	const left = new Set(MIRROR_NAMES.flatMap((name) => [...sums[name].keys()]));
	const got = (name: MirrorName, file: string, sum: string | undefined, cause: string) => {
		if (sum === undefined || sums[name].get(file) !== sum) throw new Error(`engine_build_download:${file}:${cause}`);
		left.delete(file);
	};
	const { acquireDesktopEngine } = await load("senpi-desktop-engine/src/acquire.ts"), locatorOptions = { runtimeDir: "", execDir: folder, packageDir: folder, repoRoot: folder };
	const { resolveCommentCheckerReleaseAsset } = await load("comment-checker-core/src/release.ts"), { downloadSenpiCommentCheckerBinary } = await load("omo-senpi/src/components/comment-checker/downloader.ts");
	for (const host of NATIVE_TARGETS) {
		const engine = await acquireDesktopEngine!({ version, host, cacheDir: join(folder, "desktop"), locatorOptions, fetch: get }) as Acquired;
		got("desktop", engine.path === null ? host : basename(engine.path), engine.sha256, engine.diagnostic?.cause ?? "not upstream's file");
		const [platform, arch] = host.split("-"), asset = resolveCommentCheckerReleaseAsset!(platform, arch) as CheckerAsset | null;
		if (asset === null) continue;
		let cause = "not upstream's file";
		const logger = { info() {}, warn(message: string, details?: { readonly error?: string }) { cause = details?.error ?? message; } };
		const file = await downloadSenpiCommentCheckerBinary!({ platform, arch, cacheDir: join(folder, "checker", host), logger });
		got("checker", asset.assetName, file === null ? undefined : asset.sha256, cause);
	}
	if (left.size > 0) throw new Error(`engine_build_download_unused:${[...left].join(",")}`);
}

/** omo-ai as upstream's publish.yml packs it, checked by upstream's own payload check before anything is left out. */
async function buildOmo({ folder, steps }: Work, series: Series, versions: EngineVersions, checkout: string | undefined): Promise<Built & { readonly schema: number }> {
	const tree = join(folder, "omo");
	await fetchSource(steps, "omo", series.sources.omo, tree, checkout);
	const changed = applySeries("omo", tree, series.patches);
	await assertNameRead(tree, versions.senpi);
	const schema = sourceSchema(readFileSync(join(tree, SCHEMA_SOURCE), "utf8"));
	await steps.run("omo-install", ["bun", "install", "--frozen-lockfile", "--ignore-scripts"], tree, 15 * MINUTE);
	console.log("ENGINE_BUILD_STEP omo-downloads");
	const sums = (name: MirrorName) => sumsOf(readFileSync(join(folder, `download-${name}`), "utf8"));
	await assertDownloads(tree, versions.omo, { desktop: sums("desktop"), checker: sums("checker") }, join(folder, "downloads"));
	if (changed.length > 0) for (const script of GENERATED) await steps.run(`omo-${script.replace(".ts", "")}`, ["bun", `script/${script}`], tree, 10 * MINUTE);
	await steps.run("omo-build", ["bun", "run", "build:omo-native"], tree, 25 * MINUTE);
	const helper = join(tree, "packages/omo-native/bin/darwin/omo-keychain");
	mkdirSync(dirname(helper), { recursive: true });
	cpSync(join(folder, "download-keychain"), helper);
	chmodSync(helper, 0o755);
	await steps.run("omo-verify", ["node", "script/verify-omo-ai-payload.mjs", "--release"], tree, 5 * MINUTE);
	console.log("ENGINE_BUILD_STEP omo-leave-out");
	removeLeftOut(join(tree, "packages/omo-native"));
	const packed = join(folder, "omo-packs");
	mkdirSync(packed);
	await steps.run("omo-pack", ["npm", "pack", "--ignore-scripts", "--pack-destination", packed], join(tree, "packages/omo-native"), 5 * MINUTE);
	const bundled = bundledNotices(tree, ["packages/omo-native", "packages/omo-senpi", "packages/lsp-daemon", "packages/ast-grep-mcp", "packages/shared-skills"]);
	return { packs: [onlyFile(packed)], bundled, changed, schema };
}

/** Unpacks an npm pack, changes it with `finish` and packs it again into packs/ of the artifact. */
async function repack({ folder, steps }: Work, pack: string, index: number, artifact: string, version: string, finish: (folder: string) => string): Promise<PackRecord> {
	const base = join(folder, `repack-${index}`);
	mkdirSync(join(base, "out"), { recursive: true });
	await steps.run(`unpack-${index}`, ["/usr/bin/tar", "-xzf", pack, "-C", base], folder, 2 * MINUTE);
	const name = finish(join(base, "package"));
	await steps.run(`repack-${index}`, ["npm", "pack", "--ignore-scripts", "--pack-destination", join(base, "out")], join(base, "package"), 5 * MINUTE);
	const packed = onlyFile(join(base, "out"));
	const bytes = readFileSync(packed);
	const file = packFile(name, version, bytes);
	renameSync(packed, join(artifact, file));
	return { name, version, file, size: bytes.length, sha256: sha256(bytes) };
}

/** Installs the artifact as a user's computer will, asks the engine for its version, and calls its tools as on a new computer (trial.ts). */
async function tryInstall({ folder, steps }: Work, artifact: string, info: EngineInfo): Promise<void> {
	const versions = info.packages;
	const trial = join(folder, "trial");
	cpSync(artifact, trial, { recursive: true });
	await steps.run("trial-install", [process.execPath, "install", "--frozen-lockfile", "--ignore-scripts"], trial, 10 * MINUTE);
	await assertInstalled(trial, info);
	const line = (await steps.run("trial-version", [process.execPath, "node_modules/omo-ai/bin/omo.js", "--version"], trial, MINUTE)).trim();
	if (line !== `omo ${versions.omo} (engine: senpi ${versions.senpi})`) throw new Error(`engine_trial_version:${line}`);
	const helper = join("node_modules", OMO_PACKAGE, NATIVE_FILES[OMO_PACKAGE]![0]!);
	if ((statSync(join(trial, helper)).mode & 0o111) === 0) throw new Error("engine_keychain_helper_not_executable");
	await steps.run("trial-keychain-signature", keychainSignature(helper), trial, MINUTE);
	await steps.run("trial-tools", [process.execPath, join(import.meta.dir, "trial.ts"), trial, join(folder, "trial-run"), join(steps.logs, "trial-tools.json")], folder, 10 * MINUTE);
}

/** The macOS keychain lets the helper in by its signature, so an installed copy has to carry upstream's, unbroken. */
export function keychainSignature(helper: string): string[] {
	return ["/usr/bin/codesign", "--verify", "--strict", '-R=identifier "com.mengmota.omo-keychain-helper" and anchor apple generic', helper];
}

/** The versions of the linked tools: exactly upstream's Bun, because another one gives other bundles, and at least its Node. */
export async function toolVersions(steps: Steps, folder: string, wanted: Pick<Inputs, "bun" | "nodeMajor">): Promise<Record<"bun" | "node" | "npm", string>> {
	const tool = async (name: string) => (await steps.run(`${name}-version`, [name, "--version"], folder, MINUTE)).trim();
	const tools = { bun: await tool("bun"), node: await tool("node"), npm: await tool("npm") };
	if (tools.bun !== wanted.bun) throw new Error(`engine_build_bun_version:${tools.bun}`);
	if (Number(/^v(\d+)\./.exec(tools.node)?.[1] ?? 0) < wanted.nodeMajor) throw new Error(`engine_build_node_version:${tools.node}`);
	return tools;
}

/**
 * Writes the lock file of the packages from npm as they were at `until`. Without the date a build takes what npm has at that minute:
 * the second build of one source got a fast-deep-equal that was published after the first (bug 839).
 */
export function lockCommand(until: string, now = Date.now()): string[] {
	const age = Math.ceil((now - Date.parse(until)) / 1000);
	return [process.execPath, "install", "--lockfile-only", "--ignore-scripts", `--minimum-release-age=${age}`];
}

/**
 * Locks the packages of `artifact`, starting from the lock file of the engine before, so what comes from npm stays the same. The date
 * alone doesn't keep it: bun takes the version npm tags as latest when it is old enough and the highest other one if not, and that tag
 * moves (bug 906).
 */
export async function lockPackages(steps: Steps, artifact: string, until: string, before = join(import.meta.dir, "bun.lock")): Promise<void> {
	cpSync(before, join(artifact, "bun.lock"));
	await steps.run("lock", lockCommand(until), artifact, 10 * MINUTE);
}

async function buildIn(work: Work, options: BuildOptions, series: Series, inputs: Inputs): Promise<{ readonly file: string; readonly info: EngineInfo }> {
	const { folder, steps, signal } = work;
	const tools = await toolVersions(steps, folder, inputs);
	for (const [name, download] of Object.entries(inputs.downloads)) await getDownload(download, join(folder, `download-${name}`), signal, options.downloads);

	const versions = engineVersions(series, options);
	const senpi = await buildSenpi(work, series, options.senpi);
	const omo = await buildOmo(work, series, versions, options.omo);
	const notice = modifiedNotice(series, versions, { senpi: senpi.changed, omo: omo.changed });
	const source = (repo: Repo, path: string) => readFileSync(join(folder, repo, path), "utf8");
	const texts = { senpi: source("senpi", "LICENSE"), senpiNotice: source("senpi", "NOTICE.md"), omo: source("omo", "LICENSE.md"), omoNotices: source("omo", "THIRD-PARTY-NOTICES.md") };

	const artifact = join(folder, "artifact");
	mkdirSync(join(artifact, "packs"), { recursive: true });
	mkdirSync(join(artifact, "licenses"));
	const packs: PackRecord[] = [];
	for (const pack of senpi.packs) {
		packs.push(await repack(work, pack, packs.length, artifact, versions.senpi, (unpacked) => {
			const own: Record<string, string> = readJson<PackageJson>(join(unpacked, "package.json")).name === SENPI_PACKAGE ? { [BUNDLED_NOTICE]: senpi.bundled } : {};
			return finishSenpiPackage(unpacked, versions, { LICENSE: texts.senpi, "NOTICE.md": texts.senpiNotice, [MODIFIED_NOTICE]: notice, ...own });
		}));
	}
	const omoPack = await repack(work, omo.packs[0]!, packs.length, artifact, versions.omo, (unpacked) => finishOmoPackage(unpacked, versions,
		{ "LICENSE.md": texts.omo, "THIRD-PARTY-NOTICES.md": texts.omoNotices, [BUNDLED_NOTICE]: omo.bundled, [MODIFIED_NOTICE]: notice }));
	packs.push(omoPack);
	packs.sort((a, b) => a.name < b.name ? -1 : 1);
	const omoFiles = await readPack(readFileSync(join(artifact, omoPack.file)));
	const client = clientProblems(omoFiles);
	if (client.length > 0) throw new Error(`engine_client_still_there:\n${client.join("\n")}`);
	const node = nodeSkillProblems(omoFiles);
	if (node.length > 0) throw new Error(`engine_skill_needs_node:\n${node.join("\n")}`);
	if (sha256(omoFiles.get(NATIVE_FILES[OMO_PACKAGE]![0]!) ?? "") !== inputs.downloads.keychain.sha256) throw new Error("engine_keychain_helper_changed");
	const textOf = (path: string) => new TextDecoder().decode(omoFiles.get(path));
	const schema = workerSchema(textOf(STORE_WORKER));
	if (schema !== omo.schema) throw new Error(`engine_schema_differs:source ${omo.schema}:worker ${schema}`);

	const written: Record<string, string> = {
		[MODIFIED_NOTICE]: notice, "licenses/senpi-LICENSE": texts.senpi, "licenses/senpi-NOTICE.md": texts.senpiNotice,
		"licenses/senpi-BUNDLED-NOTICES.md": senpi.bundled, "licenses/omo-LICENSE.md": texts.omo, "licenses/omo-THIRD-PARTY-NOTICES.md": texts.omoNotices,
		"licenses/omo-plugin-NOTICE": textOf("plugin/NOTICE"), "licenses/omo-BUNDLED-NOTICES.md": omo.bundled,
		"package.json": `${JSON.stringify(installManifest(packs), null, 2)}\n`,
	};
	for (const [path, content] of Object.entries(written)) writeFileSync(join(artifact, path), content);
	// The Bun that runs this script writes the lock file: the gateway's own version installs it later, not the build's 1.5.0.
	await lockPackages(steps, artifact, inputs.packagesUntil);
	const patches: PatchRecord[] = series.patches.map((patch) => ({ repo: patch.repo, name: patch.name, sha256: sha256(patch.text) }));
	const info: EngineInfo = {
		format: 1, id: engineBuildId(series.omo, options), version: options.version, upstream: { omo: series.omo, senpi: series.senpi }, packages: versions,
		sources: series.sources, patches: { sha256: seriesHash(patches), list: patches }, threadSchema: schema, packs,
		files: Object.fromEntries([...Object.keys(written), "bun.lock"].sort().map((path) => [path, sha256(readFileSync(join(artifact, path)))])),
		leftOut: LEFT_OUT, builtWith: { ...tools, lockBun: Bun.version },
	};
	writeFileSync(join(artifact, "engine.json"), `${JSON.stringify(info, null, 2)}\n`);
	await tryInstall(work, artifact, info);
	await checkArtifact(artifact, { home: userInfo().homedir, user: userInfo().username });
	const addresses = await addressProblems(artifact);
	if (addresses.length > 0) throw new Error(addresses.join("\n"));

	const files = new Map([...packs.map((pack) => pack.file), ...Object.keys(info.files), "engine.json"].map((path) => [path, readFileSync(join(artifact, path))] as const));
	const file = join(options.out, engineFile(info.id));
	writeFileSync(`${file}.partial`, tarGz(files));
	renameSync(`${file}.partial`, file);
	return { file, info };
}

/** Builds the artifact into `options.out`. */
export async function buildEngine(options: BuildOptions, signal: AbortSignal): Promise<{ readonly file: string; readonly info: EngineInfo }> {
	engineBuild(options);
	const series = readSeries(options.series ?? import.meta.dir);
	const inputs = readJson<Inputs>(join(import.meta.dir, "inputs.json"));
	if (inputs.omo !== series.omo || inputs.senpi !== series.senpi) throw new Error("engine_inputs_of_another_release");
	for (const repo of REPOS) if (series.sources[repo].tag !== `v${series[repo]}`) throw new Error(`engine_source_tag:${repo}`);
	const logs = join(options.out, `engine-build-logs-${new Date().toISOString().replaceAll(":", "")}`);
	mkdirSync(logs, { recursive: true });
	return await withBuildFolder(async (folder) => {
		for (const name of ["home", "tmp", "cache"]) mkdirSync(join(folder, name));
		linkTools(join(folder, "bin"), { node: options.node, npm: options.npm, bun: options.bun });
		return await buildIn({ folder, steps: new Steps(stepEnv(folder), logs, signal), signal }, options, series, inputs);
	});
}

if (import.meta.main) {
	const { values } = parseArgs({
		args: Bun.argv.slice(2),
		options: Object.fromEntries(["version", "out", "node", "npm", "bun", "senpi", "omo", "downloads", "series"].map((name) => [name, { type: "string" as const }])),
	});
	const text = (name: string): string | undefined => typeof values[name] === "string" ? values[name] : undefined;
	const path = (name: string): string | undefined => text(name) === undefined ? undefined : resolve(text(name)!);
	const given = (name: string): string => {
		const value = text(name);
		if (value === undefined) throw new Error(`engine_build_argument_missing:--${name}`);
		return value;
	};
	const required = (name: string): string => resolve(given(name));
	const stop = new AbortController();
	for (const name of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(name, () => stop.abort(new Error(`engine_build_stopped:${name}`)));
	const { file, info } = await buildEngine({
		version: given("version"), out: required("out"), node: required("node"), npm: required("npm"), bun: required("bun"),
		senpi: path("senpi"), omo: path("omo"), downloads: path("downloads"), series: path("series"),
	}, stop.signal);
	const bytes = readFileSync(file);
	console.log(`ENGINE_ARTIFACT ${JSON.stringify({ file: basename(file), size: bytes.length, sha256: sha256(bytes), id: info.id, threadSchema: info.threadSchema })}`);
}
