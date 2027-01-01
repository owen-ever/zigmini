/**
 * Installs the engine zigmini builds itself (artifact.ts) as omo/<engineBuildId>: get the file, check it, let bun take the
 * outside dependencies from npm, check the result, then one rename. install.ts chooses this way by the kind of the manifest
 * and does everything after it (schema, smoke, the current link) as for a patched engine.
 */
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { message } from "../cli/messages.ts";
import { isBusy } from "../runtime/file-busy.ts";
import { moveFolder } from "../runtime/move-folder.ts";
import { tildeHome } from "../security/terms.ts";
import { checkArtifact, type EngineInfo, installedProblems, readPack, sha256, unpackArtifact } from "./artifact.ts";
import { type EngineBuild, engineBuildId } from "./build-id.ts";
import { installFolder, programRuns, removeInstallFolder, removeLeftovers, REPLACED } from "./install-folder.ts";
import { damagedPackage, type PackageContents } from "./npm-packages.ts";

/** A file path or a URL that is tried before the addresses of the manifest. Size and sha256 of the manifest hold for it too. */
export const ARTIFACT_VARIABLE = "ZIGMINI_ENGINE_ARTIFACT";
/** In the installed folder: which artifact it came from. */
export const ARTIFACT_RECEIPT = "zigmini-artifact.json";
/** A download has no total limit, a slow line may take its time; it fails when nothing arrives for this long. */
export const STALL_MS = 30_000;
/** Where an address like npm:zigmini-engine@0.0.1-beta is read from, unless the request names a registry. */
export const NPM_REGISTRY = "https://registry.npmjs.org";
/** What the npm package may hold beside the engine file: its package.json, a readme and the license texts. */
export const NPM_EXTRA_BYTES = 2 * 1024 * 1024;
const NPM_ADDRESS = /^npm:((?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*)@(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;

/** One file, and the addresses it is tried from, in order: npm:<package>@<version> (a package that holds the file) or an http(s) URL of the file. */
export interface ArtifactSource {
	readonly sha256: string;
	readonly size: number;
	readonly urls: readonly string[];
	/** What the packages from npm hold that `bun install` puts next to the engine's own. */
	readonly packages: PackageContents;
}

export interface ArtifactRequest {
	/** The upstream omo-ai version, as in the name of the manifest. */
	readonly version: string;
	/** The name fields of the manifest. */
	readonly build?: EngineBuild;
	readonly source: ArtifactSource;
	readonly omoDir: string;
	readonly registry?: string;
	readonly signal?: AbortSignal;
	/** Default: the environment variable ARTIFACT_VARIABLE. "" is no address. */
	readonly override?: string;
}

/** What install.ts lends, and tests replace. */
export interface ArtifactTools {
	/** `env` goes on top of the environment of this process. `registry`: where the command loads packages from, which may take long. */
	readonly run: (args: string[], cwd: string, signal?: AbortSignal, env?: Readonly<Record<string, string>>, registry?: string) => Promise<string>;
	readonly relocate: (candidate: string, stock: string) => void;
	readonly executable: (candidate: string) => string;
	/** Calls `expired` after `ms` unless the returned function is called before. */
	readonly watch?: (expired: () => void, ms: number) => () => void;
	/** Whether an engine runs from the folder of this name. Without it a damaged folder is refused and never replaced. */
	readonly inUse?: (id: string) => Promise<boolean>;
	readonly move?: (from: string, to: string) => void;
	readonly platform?: string;
}

/** The `artifact` field of an engine manifest. */
export function artifactSource(value: unknown): ArtifactSource {
	const { sha256: hash, size, urls, packages } = (value ?? {}) as Record<string, unknown>;
	const isHash = (text: unknown): text is string => typeof text === "string" && /^[a-f0-9]{64}$/.test(text);
	if (!isHash(hash)) throw new Error("engine_manifest_invalid:artifact.sha256");
	if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 1) throw new Error("engine_manifest_invalid:artifact.size");
	if (!Array.isArray(urls) || !urls.every((url) => typeof url === "string" && (NPM_ADDRESS.test(url) || (/^https?:\/\//.test(url) && URL.canParse(url))))) throw new Error("engine_manifest_invalid:artifact.urls");
	if (typeof packages !== "object" || packages === null || !Object.values(packages).every(isHash)) throw new Error("engine_manifest_invalid:artifact.packages");
	return { sha256: hash, size, urls, packages: packages as PackageContents };
}

/** Why one address failed, in words that hold no address, credential or path. */
class SourceError extends Error {}

function causeOf(error: unknown): string {
	if (error instanceof SourceError) return error.message;
	const { code, name } = error as { readonly code?: unknown; readonly name?: unknown };
	return String(code ?? name);
}

export function timer(expired: () => void, ms: number): () => void {
	const id = setTimeout(expired, ms);
	return () => clearTimeout(id);
}

/** The address of an npm package's file in a registry, or null when the address is no npm address. */
function packageUrl(address: string, registry: string = NPM_REGISTRY): URL | null {
	const [, name, version] = NPM_ADDRESS.exec(address) ?? [];
	return name === undefined ? null : new URL(`${registry.replace(/\/+$/, "")}/${name}/-/${name.slice(name.lastIndexOf("/") + 1)}-${version}.tgz`);
}

/** Downloads at most `limit` bytes to `file`. */
export async function fetchTo(url: URL, file: string, limit: number, watch: NonNullable<ArtifactTools["watch"]>, abort?: AbortSignal, get: typeof fetch = fetch): Promise<void> {
	const stall = new AbortController();
	const signal = abort === undefined ? stall.signal : AbortSignal.any([abort, stall.signal]);
	const stopped = Promise.withResolvers<never>();
	stopped.promise.catch(() => {});
	signal.addEventListener("abort", () => stopped.reject(signal.reason));
	const expired = () => stall.abort(new SourceError(`stalled: nothing arrived for ${STALL_MS / 1000} s`));
	let cancel = watch(expired, STALL_MS);
	try {
		// identity: a server that marks the file as gzip-encoded would have it unpacked on the way, and the hash would differ.
		const response = await Promise.race([get(url, { signal, headers: { "accept-encoding": "identity" } }), stopped.promise]);
		if (!response.ok) throw new SourceError(`http_${response.status}`);
		const body: ReadableStream<Uint8Array> = response.body ?? new Blob([]).stream();
		const reader = body.getReader();
		let received = 0;
		writeFileSync(file, "");
		for (;;) {
			const chunk = await Promise.race([reader.read(), stopped.promise]);
			if (chunk.done) break;
			cancel();
			cancel = watch(expired, STALL_MS);
			received += chunk.value.length;
			if (received > limit) throw new SourceError(`too_many_bytes: more than ${limit}`);
			appendFileSync(file, chunk.value);
		}
	} catch (error) {
		// fetch may report the abort in its own words.
		throw stall.signal.aborted ? stall.signal.reason : error;
	} finally {
		cancel();
		// Ends the connection of a download that was given up.
		stall.abort();
	}
}

/** The size first: a wrong file is not read whole. */
function check(path: string, source: Pick<ArtifactSource, "size" | "sha256">): void {
	const { size } = statSync(path);
	if (size !== source.size) throw new SourceError(`wrong_size: ${size} of ${source.size} bytes`);
	if (sha256(readFileSync(path)) !== source.sha256) throw new SourceError("wrong_sha256");
}

export interface PinnedFile { readonly url: string; readonly size: number; readonly sha256: string }

/** Downloads one file that is not the engine (own-git.ts) in the same way: no total limit, and only exactly the pinned bytes count. */
export async function fetchPinned(pinned: PinnedFile, file: string, signal?: AbortSignal): Promise<void> {
	const url = new URL(pinned.url);
	try {
		await fetchTo(url, file, pinned.size, timer, signal);
		check(file, pinned);
	} catch (error) {
		signal?.throwIfAborted();
		throw new Error(`download_failed: ${url.host}: ${causeOf(error)}`, { cause: error });
	}
}

/** Takes the engine file out of a downloaded npm package. The package's own bytes are not pinned: only the file in it counts. */
async function takeOut(pack: string, file: string, source: ArtifactSource): Promise<void> {
	const files = await readPack(readFileSync(pack)).catch(() => { throw new SourceError("package_unreadable"); });
	const found = [...files.values()].find((content) => content.length === source.size && sha256(content) === source.sha256);
	if (found === undefined) throw new SourceError("package_without_engine_file");
	writeFileSync(file, found);
}

/** Writes the artifact to `file` from the first address that gives exactly the bytes of the manifest. */
export async function download(file: string, { source, registry, signal, override = process.env[ARTIFACT_VARIABLE] }: Pick<ArtifactRequest, "source" | "registry" | "signal" | "override">, watch = timer): Promise<void> {
	const addresses = [...(override ? [override] : []), ...source.urls];
	if (addresses.length === 0) throw new Error(`engine_artifact_no_address: the engine manifest names no address and ${ARTIFACT_VARIABLE} is not set`);
	const failures: string[] = [];
	for (const address of addresses) {
		const pack = packageUrl(address, registry);
		const url = pack ?? (URL.canParse(address) ? new URL(address) : null);
		const remote = url !== null && /^https?:$/.test(url.protocol);
		try {
			if (pack !== null) {
				await fetchTo(pack, `${file}.tgz`, source.size + NPM_EXTRA_BYTES, watch, signal);
				await takeOut(`${file}.tgz`, file, source);
			} else if (remote) {
				await fetchTo(url, file, source.size, watch, signal);
				check(file, source);
			} else {
				const path = url?.protocol === "file:" ? fileURLToPath(url) : address;
				check(path, source);
				copyFileSync(path, file);
			}
			return;
		} catch (error) {
			signal?.throwIfAborted();
			failures.push(`${remote ? url.host : ARTIFACT_VARIABLE}: ${causeOf(error)}`);
		} finally {
			rmSync(`${file}.tgz`, { force: true });
		}
	}
	throw new Error(`engine_download_failed: ${failures.join("; ")}`);
}

const mismatch = (path: string) => new Error(`engine_hash_mismatch:${path}`);
const bytesOf = (path: string) => existsSync(path) ? readFileSync(path) : null;

/** The program of the engine. */
const ENTRY = "node_modules/omo-ai/bin/omo.js";

/**
 * What ENTRY holds once the engine has run on a Mac: its first start swaps the first line, so that it also starts without node
 * (prepareEntrypoint in omo-ai's bin/lib/bun-bin-shim.js). The engine changes no other byte and no other file of its packs.
 */
const startedEntry = (shipped: Uint8Array) => Buffer.from(Buffer.from(shipped).toString().replace(/^#!\/usr\/bin\/env node\n/, "#!/bin/sh\n"));

/**
 * One copy of every engine package, with the content of its pack. A stale copy in bun's cache would show here too.
 * `hasRun`: the engine may have started from this folder, so its own change of ENTRY counts as the content of the pack (bug 850).
 */
export async function assertInstalled(folder: string, info: EngineInfo, signal?: AbortSignal, hasRun = false): Promise<void> {
	const problems = installedProblems(folder, info.packages);
	if (problems.length > 0) throw new Error(`engine_packages_invalid: ${problems.join("; ")}`);
	for (const pack of info.packs) {
		signal?.throwIfAborted();
		const bytes = bytesOf(join(folder, pack.file));
		if (bytes === null || sha256(bytes) !== pack.sha256) throw mismatch(pack.file);
		for (const [path, content] of await readPack(bytes)) {
			const installed = `node_modules/${pack.name}/${path}`;
			const found = bytesOf(join(folder, installed));
			if (found?.equals(content)) continue;
			if (!hasRun || installed !== ENTRY || !found?.equals(startedEntry(content))) throw mismatch(installed);
		}
	}
}

/** The hash of engine.json binds the pack hashes in it, so a reused folder is checked against what was installed. */
function receiptText(source: ArtifactSource, engineJson: Uint8Array): string {
	return `${JSON.stringify({ artifact: source.sha256, engineJson: sha256(engineJson) }, null, 2)}\n`;
}

/** assertInstalled for the engine's own packages, and the same for those from npm. */
async function assertWhole(folder: string, info: EngineInfo, { source, signal }: ArtifactRequest, hasRun = false): Promise<void> {
	await assertInstalled(folder, info, signal, hasRun);
	const damaged = await damagedPackage(folder, source.packages, signal);
	if (damaged !== null) throw mismatch(damaged);
}

/** A folder that is there already is used only when it is exactly this artifact. */
async function reuse(folder: string, request: ArtifactRequest, tools: ArtifactTools): Promise<EngineInfo> {
	const engineJson = bytesOf(join(folder, "engine.json"));
	if (engineJson === null) throw mismatch("engine.json");
	if (bytesOf(join(folder, ARTIFACT_RECEIPT))?.toString() !== receiptText(request.source, engineJson)) throw mismatch(ARTIFACT_RECEIPT);
	const info = JSON.parse(engineJson.toString()) as EngineInfo;
	for (const [path, hash] of Object.entries(info.files)) if (sha256(bytesOf(join(folder, path)) ?? "") !== hash) throw mismatch(path);
	await assertWhole(folder, info, request, true);
	tools.executable(folder);
	return info;
}

/** The artifact that the receipt of a folder names, or null when no receipt can be read. */
function receiptArtifact(folder: string): string | null {
	try {
		const { artifact } = JSON.parse(readFileSync(join(folder, ARTIFACT_RECEIPT), "utf8")) as { readonly artifact?: unknown };
		return typeof artifact === "string" ? artifact : null;
	} catch {
		return null;
	}
}

const inUse = () => new Error(message("ko", "engineInUse"));

/**
 * Puts the finished engine in the place of the damaged one, which goes to `aside` and away at the end. Bug 971: an engine that runs from
 * the folder would lose its files under its work, so nothing changes then. Windows refuses the first step also while any program has a
 * file of it open.
 */
async function replaceEngine(target: string, folder: string, aside: string, id: string, tools: ArtifactTools): Promise<void> {
	const move = tools.move ?? moveFolder;
	if (await tools.inUse?.(id)) throw inUse();
	try {
		move(target, aside);
	} catch (error) {
		throw isBusy(error, tools.platform) ? inUse() : error;
	}
	try {
		move(folder, target);
	} catch (error) {
		move(aside, target);
		throw error;
	}
	// A helper of the engine can outlive it, and removeLeftovers comes back for the folder.
	if (!programRuns(aside, tools.platform)) removeInstallFolder(aside, tools.platform);
}

/** A step that gets files again because those here are damaged. Its error says that nothing was changed and what to do. */
async function anew<T>(step: Promise<T>, signal?: AbortSignal): Promise<T> {
	try {
		return await step;
	} catch (error) {
		signal?.throwIfAborted();
		throw new Error(message("ko", "engineNotRenewed", { error: (error as Error).message }), { cause: error });
	}
}

/**
 * Bug 998: the cache of Bun can hold the same damage as the engine (npm-packages.ts), and Bun compares only what it downloads. So a repair
 * gives Bun an empty cache of its own, and so does an install that finds damage in what came from the shared one. Every other install takes
 * the shared cache, which is several times faster.
 */
async function installNew(target: string, id: string, request: ArtifactRequest, tools: ArtifactTools): Promise<EngineInfo> {
	const { source, omoDir, registry, signal } = request;
	const repair = existsSync(target);
	mkdirSync(omoDir, { recursive: true });
	const partial = installFolder(omoDir, id);
	try {
		const file = join(partial, "artifact.tar.gz");
		const folder = join(partial, "engine");
		const downloaded = download(file, request, tools.watch);
		await (repair ? anew(downloaded, signal) : downloaded);
		await unpackArtifact(file, source.sha256, folder);
		const info = await checkArtifact(folder);
		if (info.id !== id) throw new Error(`engine_artifact_wrong_engine: ${info.id} instead of ${id}`);
		signal?.throwIfAborted();
		// hoisted: a user's bunfig.toml may ask for the isolated layout, which has no node_modules/<package> to start from.
		const packages = (env?: Readonly<Record<string, string>>) => tools.run([process.execPath, "install", "--cwd", folder, "--frozen-lockfile",
			"--ignore-scripts", "--linker", "hoisted", ...(registry === undefined ? [] : ["--registry", registry])], folder, signal, env, registry ?? NPM_REGISTRY);
		const whole = async () => {
			signal?.throwIfAborted();
			await assertWhole(folder, info, request);
		};
		if (!repair) await packages();
		if (repair || !await whole().then(() => true, () => false)) {
			signal?.throwIfAborted();
			rmSync(join(folder, "node_modules"), { recursive: true, force: true });
			await anew(packages({ BUN_INSTALL_CACHE_DIR: join(partial, "cache") }), signal);
			await whole();
		}
		const version = await tools.run([process.execPath, join(folder, ENTRY), "--version"], folder, signal);
		signal?.throwIfAborted();
		if (version.trim() !== `omo ${info.packages.omo} (engine: senpi ${info.packages.senpi})`) throw new Error("engine_version_mismatch");
		tools.relocate(folder, folder);
		tools.executable(folder);
		writeFileSync(join(folder, ARTIFACT_RECEIPT), receiptText(source, readFileSync(join(folder, "engine.json"))));
		if (tools.inUse !== undefined && existsSync(target)) await replaceEngine(target, folder, partial + REPLACED, id, tools);
		else moveFolder(folder, target);
		return info;
	} finally {
		removeInstallFolder(partial);
	}
}

/**
 * The engine of the artifact in <omoDir>/<engineBuildId>, installed now or before. Returns its engine.json; `id` is the folder name.
 * Bug 971: a damaged folder is replaced by a new one that is finished next to it, so a failed download leaves what was there. Only the
 * folder of another artifact stays, because zigmini did not put this engine there. The engine in use is asked for before the download,
 * which would be for nothing, and again before the change.
 */
export async function installArtifact(request: ArtifactRequest, tools: ArtifactTools): Promise<EngineInfo> {
	const id = engineBuildId(request.version, request.build);
	const target = join(request.omoDir, id);
	// What does not go now is no reason to install nothing: the next start of the gateway tries again and writes the cause into its log.
	await removeLeftovers(request.omoDir).catch(() => {});
	try {
		if (existsSync(target)) {
			try {
				return await reuse(target, request, tools);
			} catch (error) {
				request.signal?.throwIfAborted();
				if (tools.inUse === undefined) throw error;
				if (![null, request.source.sha256].includes(receiptArtifact(target))) throw new Error(message("ko", "engineForeign", { path: tildeHome(target) }), { cause: error });
			}
			if (await tools.inUse?.(id)) throw inUse();
		}
		return await installNew(target, id, request, tools);
	} catch (error) {
		if (!/ENOSPC|EDQUOT|NoSpaceLeft|no space left/i.test(String(error))) throw error;
		throw new Error("engine_disk_full: the disk has no room for the engine", { cause: error });
	}
}
