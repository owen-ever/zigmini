/**
 * Installs the engine zigmini builds itself (artifact.ts) as omo/<engineBuildId>: get the file, check it, let bun take the
 * outside dependencies from npm, check the result, then one rename. install.ts chooses this way by the kind of the manifest
 * and does everything after it (schema, smoke, the current link) as for a patched engine.
 */
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { message } from "../cli/messages.ts";
import { isBusy, moveFolder } from "../runtime/move-folder.ts";
import { tildeHome } from "../security/terms.ts";
import { checkArtifact, type EngineInfo, installedProblems, readPack, sha256, unpackArtifact } from "./artifact.ts";
import { type EngineBuild, engineBuildId } from "./build-id.ts";

/** A file path or a URL that is tried before the addresses of the manifest. Size and sha256 of the manifest hold for it too. */
export const ARTIFACT_VARIABLE = "ZIGMINI_ENGINE_ARTIFACT";
/** In the installed folder: which artifact it came from. */
export const ARTIFACT_RECEIPT = "zigmini-artifact.json";
/** In the installed folder: the files `bun install` put into node_modules, with their sizes. */
export const FILE_LIST = "zigmini-files.json";
/** A download has no total limit, a slow line may take its time; it fails when nothing arrives for this long. */
export const STALL_MS = 30_000;
/** Where an address like npm:zigmini-engine@0.0.1-beta is read from, unless the request names a registry. */
export const NPM_REGISTRY = "https://registry.npmjs.org";
/** What the npm package may hold beside the engine file: its package.json, a readme and the license texts. */
export const NPM_EXTRA_BYTES = 2 * 1024 * 1024;
const NPM_ADDRESS = /^npm:((?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*)@(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/;

/** One file, and the addresses it is tried from, in order: npm:<package>@<version> (a package that holds the file) or an http(s) URL of the file. */
export interface ArtifactSource { readonly sha256: string; readonly size: number; readonly urls: readonly string[] }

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
	/** The engine of this folder does not start, although its files look right: it is replaced like a damaged one. */
	readonly broken?: boolean;
}

/** What install.ts lends, and tests replace. */
export interface ArtifactTools {
	readonly run: (args: string[], cwd: string, signal?: AbortSignal) => Promise<string>;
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
	const { sha256: hash, size, urls } = (value ?? {}) as Record<string, unknown>;
	if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) throw new Error("engine_manifest_invalid:artifact.sha256");
	if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 1) throw new Error("engine_manifest_invalid:artifact.size");
	if (!Array.isArray(urls) || !urls.every((url) => typeof url === "string" && (NPM_ADDRESS.test(url) || (/^https?:\/\//.test(url) && URL.canParse(url))))) throw new Error("engine_manifest_invalid:artifact.urls");
	return { sha256: hash, size, urls };
}

/** Why one address failed, in words that hold no address, credential or path. */
class SourceError extends Error {}

function causeOf(error: unknown): string {
	if (error instanceof SourceError) return error.message;
	const { code, name } = error as { readonly code?: unknown; readonly name?: unknown };
	return String(code ?? name);
}

function timer(expired: () => void, ms: number): () => void {
	const id = setTimeout(expired, ms);
	return () => clearTimeout(id);
}

/** The address of an npm package's file in a registry, or null when the address is no npm address. */
function packageUrl(address: string, registry: string = NPM_REGISTRY): URL | null {
	const [, name, version] = NPM_ADDRESS.exec(address) ?? [];
	return name === undefined ? null : new URL(`${registry.replace(/\/+$/, "")}/${name}/-/${name.slice(name.lastIndexOf("/") + 1)}-${version}.tgz`);
}

/** Downloads at most `limit` bytes to `file`. */
async function fetchTo(url: URL, file: string, limit: number, watch: NonNullable<ArtifactTools["watch"]>, abort?: AbortSignal): Promise<void> {
	const stall = new AbortController();
	const signal = abort === undefined ? stall.signal : AbortSignal.any([abort, stall.signal]);
	const stopped = Promise.withResolvers<never>();
	stopped.promise.catch(() => {});
	signal.addEventListener("abort", () => stopped.reject(signal.reason));
	const expired = () => stall.abort(new SourceError(`stalled: nothing arrived for ${STALL_MS / 1000} s`));
	let cancel = watch(expired, STALL_MS);
	try {
		// identity: a server that marks the file as gzip-encoded would have it unpacked on the way, and the hash would differ.
		const response = await Promise.race([fetch(url, { signal, headers: { "accept-encoding": "identity" } }), stopped.promise]);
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
function check(path: string, source: ArtifactSource): void {
	const { size } = statSync(path);
	if (size !== source.size) throw new SourceError(`wrong_size: ${size} of ${source.size} bytes`);
	if (sha256(readFileSync(path)) !== source.sha256) throw new SourceError("wrong_sha256");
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

/** Every file of node_modules with its size, but not ENTRY, which the engine changes itself. */
function installedFiles(folder: string): Record<string, number> {
	const files = readdirSync(join(folder, "node_modules"), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
		.map((entry) => join(entry.parentPath, entry.name)).filter((path) => path !== join(folder, ENTRY));
	return Object.fromEntries(files.map((path) => [relative(folder, path), statSync(path).size]));
}

/**
 * assertInstalled knows the content of the engine's own packages only. This finds a file of the packages from npm that is gone or cut
 * off; their content is not read, which would take Windows' virus scanner minutes. A folder of 4.0.1-beta or older has no list.
 */
function assertFiles(folder: string): void {
	const list = bytesOf(join(folder, FILE_LIST));
	if (list === null) return;
	for (const [path, size] of Object.entries(JSON.parse(list.toString()) as Record<string, number>)) {
		if (statSync(join(folder, path), { throwIfNoEntry: false })?.size !== size) throw mismatch(path);
	}
}

/** A folder that is there already is used only when it is exactly this artifact. */
async function reuse(folder: string, { source, signal }: ArtifactRequest, tools: ArtifactTools): Promise<EngineInfo> {
	const engineJson = bytesOf(join(folder, "engine.json"));
	if (engineJson === null) throw mismatch("engine.json");
	if (bytesOf(join(folder, ARTIFACT_RECEIPT))?.toString() !== receiptText(source, engineJson)) throw mismatch(ARTIFACT_RECEIPT);
	const info = JSON.parse(engineJson.toString()) as EngineInfo;
	await assertInstalled(folder, info, signal, true);
	assertFiles(folder);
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
	try {
		rmSync(aside, { recursive: true });
	} catch {
		// The new engine is in place. Windows keeps a file of the old one while a helper program of the engine still runs it.
	}
}

async function installNew(target: string, id: string, request: ArtifactRequest, tools: ArtifactTools): Promise<EngineInfo> {
	const { source, omoDir, registry, signal } = request;
	mkdirSync(omoDir, { recursive: true });
	// `-install-`: a setup that was killed leaves this folder, and the next one removes it by that name (src/cli/onboarding-server.ts).
	const partial = mkdtempSync(join(omoDir, `.${id}-install-`));
	try {
		const file = join(partial, "artifact.tar.gz");
		const folder = join(partial, "engine");
		await download(file, request, tools.watch);
		await unpackArtifact(file, source.sha256, folder);
		const info = await checkArtifact(folder);
		if (info.id !== id) throw new Error(`engine_artifact_wrong_engine: ${info.id} instead of ${id}`);
		signal?.throwIfAborted();
		// hoisted: a user's bunfig.toml may ask for the isolated layout, which has no node_modules/<package> to start from.
		await tools.run([process.execPath, "install", "--cwd", folder, "--frozen-lockfile", "--ignore-scripts", "--linker", "hoisted",
			...(registry === undefined ? [] : ["--registry", registry])], folder, signal);
		signal?.throwIfAborted();
		await assertInstalled(folder, info, signal);
		writeFileSync(join(folder, FILE_LIST), JSON.stringify(installedFiles(folder)));
		const version = await tools.run([process.execPath, join(folder, ENTRY), "--version"], folder, signal);
		signal?.throwIfAborted();
		if (version.trim() !== `omo ${info.packages.omo} (engine: senpi ${info.packages.senpi})`) throw new Error("engine_version_mismatch");
		tools.relocate(folder, folder);
		tools.executable(folder);
		writeFileSync(join(folder, ARTIFACT_RECEIPT), receiptText(source, readFileSync(join(folder, "engine.json"))));
		if (tools.inUse !== undefined && existsSync(target)) await replaceEngine(target, folder, `${partial}-replaced`, id, tools);
		else moveFolder(folder, target);
		return info;
	} finally {
		rmSync(partial, { recursive: true });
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
	try {
		if (existsSync(target)) {
			try {
				if (!request.broken) return await reuse(target, request, tools);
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
