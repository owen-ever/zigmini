import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import type { Socket } from "node:net";
import { fileURLToPath } from "node:url";
import { message } from "../cli/messages.ts";
import { connectEngineSocket } from "./rpc-socket.ts";
import type { ServerWebSocket } from "bun";
import { OmoClient } from "../omo/client.ts";
import { applyPatch, patchPath } from "./apply-patch.ts";
import type { EngineInfo } from "./artifact.ts";
import { type ArtifactRequest, type ArtifactSource, artifactSource, type ArtifactTools, installArtifact, NPM_REGISTRY, STALL_MS } from "./artifact-install.ts";
import { type EngineBuild, engineBuild, engineBuildId } from "./build-id.ts";
import { installFolder } from "./install-folder.ts";
import { hasLicenseReceipt, LICENSE_RECEIPT } from "./license-receipt.ts";
import { readStoreSchema, storeIncompatibility, unreadableReason } from "./schema-guard.ts";
import { supportedSchema } from "./thread-schema.ts";
import { engineExecutable } from "./omo-ai.ts";
import { setEngineLink } from "../runtime/engine-link.ts";
import { moveFolder } from "../runtime/move-folder.ts";
import { isWindows, platformPath } from "../runtime/platform.ts";
import { childEnv, endTree } from "../runtime/windows-process.ts";
import { findPrivate, type PrivateSet, tildeHome } from "../security/terms.ts";

// A URL's pathname is no file path on Windows ("/C:/...", %20 for a space).
const PATCHES = fileURLToPath(new URL("../../host/omo-check/patches/", import.meta.url));
const LICENSE = "Sustainable Use License 1.0";
/**
 * https://raw.githubusercontent.com/code-yeongyu/oh-my-openagent/dev/LICENSE.md
 *
 * Before a release changes this text: an update asks for the consent to it before anything is installed (src/update/request.ts), but the
 * version you update from does the asking, and 4.0.1-beta and older do not ask. An update from one of those to a version with another
 * text goes back to the old version (bug 983), so its release notes have to name a version with this text to update to first.
 */
export const OMO_LICENSE_SHA256 = "b61ac928f152d13517328263e6bee9175b928f9ab696a2d2ca2b6cfd961ddc32";
const sha = (data: string | Uint8Array) => new Bun.CryptoHasher("sha256").update(data).digest("hex");

export function readEngineLicense(file = new URL("./omo-ai-LICENSE.md", import.meta.url)): string {
	const text = readFileSync(file, "utf8");
	if (sha(text) !== OMO_LICENSE_SHA256) throw new Error("engine_license_integrity_mismatch:omo-ai-LICENSE.md");
	return text;
}

function inside(root: string, target: string, platform: string = process.platform): boolean {
	const path = platformPath(platform);
	const rel = path.relative(root, target);
	return rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/**
 * Absolute package-manager links must not retain the stock or temporary install directory. On Windows Bun writes .exe and
 * .bunx shims into .bin instead of links, so this finds nothing there; the engine starts from omo.js (engineExecutable).
 */
export function relocateSymlinks(candidate: string, stock: string): void {
	const source = realpathSync(stock);
	const destination = realpathSync(candidate);
	const visit = (dir: string): void => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const file = join(dir, entry.name);
			if (entry.isSymbolicLink()) {
				const target = realpathSync(file);
				if (inside(source, target)) {
					const replacement = relative(dirname(file), join(destination, relative(source, target)));
					rmSync(file);
					symlinkSync(replacement, file);
				}
			} else if (entry.isDirectory()) visit(file);
		}
	};
	visit(destination);
}

export function candidateExecutable(candidate: string, platform: string = process.platform): string {
	const root = realpathSync(candidate);
	const executable = realpathSync(engineExecutable(root, platform));
	if (!inside(root, executable, platform)) throw new Error("engine_candidate_executable_escape");
	return executable;
}

/** A manifest is of one kind: patches and files for the stock engine of npm, or `artifact` for the engine zigmini builds, with the rest empty. */
export interface PatchManifest extends EngineBuild {
	readonly artifact?: ArtifactSource;
	readonly patchRoot: string;
	readonly patches: readonly string[];
	readonly files: readonly { path: string; originalSha256: string; patchedSha256: string }[];
}

export function engineVersion(version: string): string {
	if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error("engine_version_invalid");
	return version;
}

export function manifestOf(version: string, patchDir = PATCHES): PatchManifest | null {
	const path = join(patchDir, `omo-${engineVersion(version)}-gateway-port.manifest.json`);
	if (!existsSync(path)) return null;
	const value: PatchManifest = JSON.parse(readFileSync(path, "utf8"));
	const build = engineBuild(value);
	if (value.artifact !== undefined) {
		if (value.patches !== undefined || value.files !== undefined) throw new Error("engine_manifest_two_kinds");
		return { ...build, patchRoot: "", patches: [], files: [], artifact: artifactSource(value.artifact) };
	}
	if (!value.files?.length || !value.patches?.length) throw new Error("engine_manifest_empty");
	patchPath(value.patchRoot);
	for (const file of value.files) {
		patchPath(file.path);
		if (!file.path.startsWith(`${value.patchRoot}/`) || !/^[a-f0-9]{64}$/.test(file.originalSha256) || !/^[a-f0-9]{64}$/.test(file.patchedSha256)) {
			throw new Error(`engine_manifest_invalid:${file.path}`);
		}
	}
	for (const patch of value.patches) patchPath(patch);
	return value;
}

function contained(root: string, path: string, platform: string = process.platform): string {
	const rules = platformPath(platform);
	const file = join(root, patchPath(path));
	const rel = rules.relative(realpathSync(root), realpathSync(file));
	if (rel.startsWith("..") || rules.isAbsolute(rel)) throw new Error(`engine_path_escape:${path}`);
	return file;
}

export function verifyHashes(root: string, manifest: PatchManifest, side: "originalSha256" | "patchedSha256"): void {
	// It lists no files, so the loop below would accept any folder.
	if (manifest.artifact !== undefined) throw new Error("engine_manifest_not_patches");
	for (const file of manifest.files) {
		if (!existsSync(join(root, file.path)) || sha(readFileSync(contained(root, file.path))) !== file[side]) {
			throw new Error(`engine_hash_mismatch:${file.path}`);
		}
	}
}

/** Publish a candidate only after all patches and both hash sets pass. The pristine tree is never changed. */
export function buildPatched(version: string, omoDir: string, patchDir = PATCHES): string {
	const manifest = manifestOf(version, patchDir);
	if (!manifest) throw new Error(`engine_manifest_missing:${version}`);
	const target = engineBuildId(version, manifest);
	const dest = join(omoDir, target);
	const stock = join(omoDir, version);
	if (existsSync(dest)) {
		verifyHashes(dest, manifest, "patchedSha256");
		relocateSymlinks(dest, stock);
		candidateExecutable(dest);
		writeModifiedNotice(dest, manifest);
		return target;
	}
	verifyHashes(stock, manifest, "originalSha256");
	const partial = mkdtempSync(join(omoDir, `.${target}-`));
	try {
		cpSync(stock, partial, { recursive: true, dereference: false, verbatimSymlinks: true });
		relocateSymlinks(partial, stock);
		for (const patch of manifest.patches) {
			const root = contained(partial, manifest.patchRoot);
			const changes = applyPatch(readFileSync(contained(patchDir, patch), "utf8"), (path) => readFileSync(contained(root, path), "utf8"));
			for (const [path, text] of changes) {
				if (!manifest.files.some((file) => file.path === `${manifest.patchRoot}/${path}`)) throw new Error(`engine_patch_unlisted:${path}`);
				writeFileSync(contained(root, path), text);
			}
		}
		verifyHashes(partial, manifest, "patchedSha256");
		candidateExecutable(partial);
		writeModifiedNotice(partial, manifest);
		moveFolder(partial, dest);
	} finally {
		rmSync(partial, { recursive: true, force: true });
	}
	return target;
}

function writeModifiedNotice(candidate: string, manifest: PatchManifest): void {
	const license = readEngineLicense();
	const bundled = readFileSync(join(candidate, "node_modules/omo-ai/plugin/LICENSE"), "utf8");
	writeFileSync(join(candidate, "ZIGMINI-MODIFIED.md"), `# this copy is modified by zigmini\n\n${manifest.files.map((file) => `- ${file.path}`).join("\n")}\n\n## ${LICENSE}\n\n${license}\n## MIT License, bundled Senpi components\n\n${bundled}`);
}

export const ENGINE_COMMAND_TIMEOUT = "engine_command_timeout";
const OUTPUT_LINES = 5;
const OUTPUT_CHARS = 500;
/** The repository's own secret and personal data rules only, without a private word list. */
const RULES_ONLY: PrivateSet = { hashes: new Set(), terms: [] };

/**
 * Bug 723: the last lines a failed command wrote, as the end of its error: one line, at most OUTPUT_CHARS, the home folder
 * as ~ and without credentials (registry URL user info, npm auth settings, and what the security rules find). Setup, the web
 * setup page and the update result show and store it, so it is cleaned before it is cut.
 */
function commandOutput(text: string): string {
	let tail = tildeHome(Bun.stripANSI(text)).split(/[\r\n]+/).map((line) => line.trim()).filter((line) => line !== "").slice(-OUTPUT_LINES).join(" | ")
		.replace(/(:\/\/)[^\s/]*@/g, "$1[redacted]@")
		.replace(/((?:token|_auth|password|secret|api[_-]?key)\w*["']?\s*[=:]\s*["']?)[^\s"'&,;]+/gi, "$1[redacted]");
	for (const { value } of findPrivate(tail, RULES_ONLY)) tail = tail.replaceAll(value, () => "[redacted]");
	return tail === "" ? "" : `: ${tail.slice(-OUTPUT_CHARS)}`;
}

/**
 * Note 728: Bun waits for many minutes on a connection that is there and brings nothing, as on a Wi-Fi that has lost its line, and then tries
 * again. With this it waits as long as the download of the engine file does.
 */
const IDLE = { BUN_CONFIG_HTTP_IDLE_TIMEOUT: String(STALL_MS / 1000) };
/**
 * Note 728: loading the packages, some hundred MB, had the two minutes of every other command. A slow line then failed each time and began
 * anew. A dead line ends much earlier (watchLine); this is only for a command that never ends.
 */
const PACKAGES_LIMIT_MS = 60 * 60_000;
/** How often the registry is asked while packages load, how long one question may take, and how many in a row may have no answer. */
const LINE = { everyMs: 20_000, askMs: 120_000, silent: 9 };

/**
 * Note 728: on a dead line each package waits for its own retries, one group after the other, and Bun says nothing for a quarter of an hour
 * and more. So the registry is asked beside it. Any answer means that the line works, also a late one on a slow line. The questions are
 * counted, not the time: a computer that slept in between has no dead line for that. Returns what ends the watch.
 */
export function watchLine(registry: string, dead: () => void, every = (ask: () => void): (() => void) => {
	const timer = setInterval(ask, LINE.everyMs);
	return () => clearInterval(timer);
}): () => void {
	const ended = new AbortController();
	let silent = 0;
	const cancel = every(() => {
		if (silent === LINE.silent) return dead();
		silent++;
		fetch(registry, { method: "HEAD", signal: AbortSignal.any([ended.signal, AbortSignal.timeout(LINE.askMs)]) }).then(() => { silent = 0; }, () => {});
	});
	return () => {
		cancel();
		ended.abort();
	};
}

/** `registry`: the command loads packages from it, which takes as long as the line needs. */
async function command(args: string[], cwd: string, abort?: AbortSignal, env: Readonly<Record<string, string>> = {}, registry?: string): Promise<string> {
	const timeout = AbortSignal.timeout(registry === undefined ? 120_000 : PACKAGES_LIMIT_MS);
	const line = new AbortController();
	const signal = AbortSignal.any([timeout, line.signal, ...(abort === undefined ? [] : [abort])]);
	const unwatch = registry === undefined ? undefined : watchLine(registry, () => line.abort());
	const proc = Bun.spawn(args, { cwd, env: childEnv(process.env, { ...IDLE, ...env }), stdin: "ignore", stdout: "pipe", stderr: "pipe", signal, windowsHide: true });
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]).finally(unwatch);
	if (code !== 0) {
		const failed = `engine_command_failed:${code}`;
		// The caller stopped it (an interrupted setup): what it wrote until then is not a cause.
		if (abort?.aborted) throw new Error(failed);
		if (line.signal.aborted) throw new Error(`engine_download_failed: ${new URL(registry!).host}: stalled: nothing arrived for ${LINE.silent * LINE.everyMs / 1000} s`);
		throw new Error(`${timeout.aborted ? ENGINE_COMMAND_TIMEOUT : failed}${commandOutput(err.trim() ? err : out)}`);
	}
	return out;
}

const npmRegistry = () => process.env.ZIGMINI_REGISTRY_URL ?? NPM_REGISTRY;

/** The engine zigmini builds itself; npm gives only its outside dependencies. `inUse` allows the repair of a damaged folder. */
export async function installBuilt(request: ArtifactRequest, inUse?: ArtifactTools["inUse"]): Promise<EngineInfo> {
	return await installArtifact({ ...request, registry: request.registry ?? npmRegistry() }, { run: command, relocate: relocateSymlinks, executable: candidateExecutable, inUse });
}

/** Bun does not need npm or lifecycle scripts. The launcher prepares its own engine at runtime. */
export async function installStock(version: string, omoDir: string, registry = npmRegistry(), signal?: AbortSignal): Promise<{ omo: string; senpi: string }> {
	engineVersion(version);
	mkdirSync(omoDir, { recursive: true });
	const stock = join(omoDir, version);
	const entry = "node_modules/omo-ai/bin/omo.js";
	if (!existsSync(join(stock, entry))) {
		const partial = installFolder(omoDir, version);
		try {
			writeFileSync(join(partial, "package.json"), '{"private":true}\n');
			await command([process.execPath, "add", "--cwd", partial, "--exact", "--ignore-scripts", "--registry", registry, `omo-ai@${version}`], partial, signal, {}, registry);
			if (!existsSync(join(partial, entry))) throw new Error("engine_entry_missing");
			relocateSymlinks(partial, partial);
			moveFolder(partial, stock);
		} finally {
			rmSync(partial, { recursive: true, force: true });
		}
	}
	const out = await command([process.execPath, join(stock, entry), "--version"], stock, signal);
	const match = /^omo\s+(\S+)\s+\(engine:\s*senpi\s+([^\s)]+)\)\s*$/.exec(out.trim());
	if (!match || match[1] !== version) throw new Error("engine_version_mismatch");
	return { omo: version, senpi: match[2]! };
}

export const ENGINE_LICENSE_PATH = fileURLToPath(new URL("./omo-ai-LICENSE.md", import.meta.url));

/** The consent to the license of a version that an update is about to install; it says no more than which text was accepted. */
const NEXT_LICENSE_RECEIPT = "omo/LICENSE-ACCEPTED.next.json";

/** The text a receipt accepts; null without a receipt that can be read. */
function acceptedText(home: string, receipt: string): string | null {
	try {
		const { license, sha256 } = JSON.parse(readFileSync(join(home, receipt), "utf8")) as { readonly license?: unknown; readonly sha256?: unknown };
		return typeof sha256 === "string" && (receipt === NEXT_LICENSE_RECEIPT || license === LICENSE) ? sha256 : null;
	} catch (error) {
		if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT") return null;
		throw error;
	}
}

/** The SHA-256 of every engine license text the user has accepted. */
export function acceptedLicenses(home: string): string[] {
	return [LICENSE_RECEIPT, NEXT_LICENSE_RECEIPT].map((receipt) => acceptedText(home, receipt)).filter((text) => text !== null);
}

/** Whether the user has accepted the shipped license text, so setup can skip its license step. */
export function engineLicenseAccepted(home: string): boolean {
	return acceptedLicenses(home).includes(OMO_LICENSE_SHA256);
}

function writeLicenseReceipt(home: string, receipt: string, value: Readonly<Record<string, string>>): void {
	mkdirSync(join(home, "omo"), { recursive: true });
	writeFileSync(join(home, receipt), `${JSON.stringify({ ...value, acceptedAt: new Date().toISOString() }, null, 2)}\n`, { mode: 0o600 });
}

/** The consent before an update to a version with another license. The one to the running version stays, so an update that goes back asks nothing. */
export function acceptNextEngineLicense(home: string, sha256: string): void {
	if (acceptedText(home, LICENSE_RECEIPT) !== OMO_LICENSE_SHA256 && acceptedText(home, NEXT_LICENSE_RECEIPT) === OMO_LICENSE_SHA256) {
		writeLicenseReceipt(home, LICENSE_RECEIPT, { license: LICENSE, sha256: OMO_LICENSE_SHA256 });
	}
	writeLicenseReceipt(home, NEXT_LICENSE_RECEIPT, { sha256 });
}

/**
 * Asks for the consent to the shipped license and throws without it. Bug 983: `setup --engine-only` in a terminal asks like every other
 * setup. Only where nobody can answer, in the update helper, it stops, and says whether there was no consent or one to another text.
 */
export async function confirmEngineLicense(home: string, options: {
	readonly acceptLicense?: boolean;
	readonly engineOnly?: boolean;
	readonly confirmLicense?: (summary: string, path: string) => Promise<boolean>;
}): Promise<void> {
	// Throws when the text that is shown is not the one that is recorded.
	readEngineLicense();
	if (engineLicenseAccepted(home)) return;
	if (options.engineOnly && !options.acceptLicense && options.confirmLicense === undefined) {
		throw new Error(message("ko", hasLicenseReceipt(home) ? "engineLicenseChanged" : "engineLicenseMissing"));
	}
	if (!options.acceptLicense && !await options.confirmLicense?.(message("ko", "engineSummary", { path: ENGINE_LICENSE_PATH }), ENGINE_LICENSE_PATH)) throw new Error("engine_license_declined");
}

/** Records the consent that confirmEngineLicense has got. */
export function recordEngineLicense(home: string): void {
	if (!engineLicenseAccepted(home)) writeLicenseReceipt(home, LICENSE_RECEIPT, { license: LICENSE, sha256: OMO_LICENSE_SHA256 });
}

/** The promise, its deadline, or the abort of `signal` (a stopped setup), whichever settles first. */
export async function bounded<T>(promise: Promise<T>, timeoutMs: number, signal?: AbortSignal): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const stopped = Promise.withResolvers<never>();
	const onAbort = () => stopped.reject(signal?.reason);
	signal?.addEventListener("abort", onAbort);
	try {
		if (signal?.aborted) onAbort();
		return await Promise.race([promise, stopped.promise, new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(new Error("engine_smoke_timeout")), timeoutMs);
		})]);
	} finally {
		clearTimeout(timer);
		signal?.removeEventListener("abort", onAbort);
	}
}

export const ENGINE_CAPABILITY_MISSING = "engine_capability_missing";

type EngineCommand = (type: string, params: Record<string, unknown>) => Promise<unknown>;

/** One live proof per engine capability the gateway pin requires (compat.json `capabilities`). */
const CAPABILITY_PROBES: Readonly<Record<string, (command: EngineCommand, sessionId: string, candidate: string, cwd: string | undefined) => Promise<boolean>>> = {
	// 294: the host pushes a revisioned policy and the engine acknowledges exactly it. Governed eval needs QuickJS.
	async agent_tool_authority(command, sessionId, candidate) {
		if (!existsSync(join(candidate, "node_modules/quickjs-wasi/package.json"))) return false;
		const ack = await command("zgw.agent_tool_policy", { sessionId, policy: { revision: 1, grants: [], missing: "deny" } }) as
			{ readonly revision?: unknown; readonly grants?: unknown; readonly missing?: unknown } | null | undefined;
		return ack?.revision === 1 && ack.grants === 0 && ack.missing === "deny";
	},
	// Agent isolation todos 2 and 30: a session the host marks managed when it creates it refuses a policy without its binding,
	// installs only a policy bound to its own durable session, and starts deciding tool calls only after the exact activate.
	async agent_tool_authority_binding(command, _sessionId, _candidate, cwd) {
		const identity = { role: "agent", agentId: "zigmini-install-probe", convId: "zigmini-install-probe" };
		const opened = await command("open_session", { ...(cwd === undefined ? {} : { cwd }), kind: "interactive",
			context: { zgw_tool_binding: JSON.stringify(identity) } }) as { readonly sessionId?: unknown } | null | undefined;
		if (typeof opened?.sessionId !== "string") return false;
		const sessionId = opened.sessionId;
		try {
			const state = await command("get_state", { sessionId }) as { readonly sessionId?: unknown } | null | undefined;
			if (typeof state?.sessionId !== "string") return false;
			const policy = { revision: 1, grants: [], missing: "deny" };
			if (await command("zgw.agent_tool_policy", { sessionId, policy }).then(() => true, () => false)) return false;
			const binding = { ...identity, convEpoch: 1, lifecycleEpoch: 1, durableSessionId: state.sessionId, sessionIncarnation: "probe", gatewayGeneration: "probe" };
			const installed = await command("zgw.agent_tool_policy", { sessionId, policy, binding }) as { readonly phase?: unknown; readonly digest?: unknown } | null | undefined;
			if (installed?.phase !== "installed" || typeof installed.digest !== "string") return false;
			const active = await command("zgw.agent_tool_activate", { sessionId, binding, revision: 1, digest: installed.digest }) as
				{ readonly phase?: unknown; readonly digest?: unknown } | null | undefined;
			return active?.phase === "active" && active.digest === installed.digest;
		} finally {
			await command("close_session", { sessionId });
		}
	},
	// Web onboarding todo 5: the gateway signs model accounts in over the engine's auth RPC on its own session. The probe lists the
	// providers and cancels a login that never started (a no-op that still needs the command); it never sends login_start.
	async auth_rpc(command, sessionId) {
		const listed = await command("get_auth_providers", { sessionId }) as { readonly providers?: unknown } | null | undefined;
		if (!Array.isArray(listed?.providers)) return false;
		await command("login_cancel", { sessionId, provider: "zgw-probe-none" });
		return true;
	},
};

/** Refuses the candidate unless every required capability passes its probe; a failed command is a missing capability. */
export async function proveCapabilities(command: EngineCommand, sessionId: string, candidate: string, capabilities: readonly string[], cwd?: string): Promise<void> {
	for (const capability of capabilities) {
		const probe = Object.hasOwn(CAPABILITY_PROBES, capability) ? CAPABILITY_PROBES[capability] : undefined;
		if (probe === undefined) throw new Error(`engine_capability_unknown:${capability}`);
		let proven: boolean;
		try {
			proven = await probe(command, sessionId, candidate, cwd);
		} catch (error) {
			throw new Error(`${ENGINE_CAPABILITY_MISSING}:${capability}`, { cause: error });
		}
		if (!proven) throw new Error(`${ENGINE_CAPABILITY_MISSING}:${capability}`);
	}
}

/** The capability list of the compatibility pin; anything but an array of names is an invalid pin. */
export function pinCapabilities(pin: { readonly capabilities?: unknown }): readonly string[] {
	if (pin.capabilities === undefined) return [];
	if (!Array.isArray(pin.capabilities) || !pin.capabilities.every((name) => typeof name === "string")) throw new Error("engine_pin_invalid:capabilities");
	return pin.capabilities;
}

/** The smoke engine's environment: its own scratch home and agent folder, without the RPC host variables of a caller. Windows takes the home from USERPROFILE. */
export function smokeEnv(scratch: string, base: Readonly<Record<string, string | undefined>> = process.env, platform: string = process.platform): Record<string, string | undefined> {
	const env = childEnv(base, { HOME: scratch, ...(isWindows(platform) ? { USERPROFILE: scratch } : {}), OMO_CODING_AGENT_DIR: join(scratch, "agent"),
		SENPI_CODING_AGENT_DIR: join(scratch, "agent"), OMO_MEMORY_HOME: join(scratch, "memory"), DO_NOT_TRACK: "1" }, platform);
	for (const key of Object.keys(env)) if (/^(?:[A-Z][A-Z0-9]*_)?RPC_(?:HOST|SOCKET|SESSION)_/.test(key)) delete env[key];
	return env;
}

/**
 * Measured on a real Windows 10 PC: this check takes 20 to 23 s for a new folder of engine 5.1.188. With 5.1.79 it took 48 s, 31 s of
 * it because Defender scans each new file when the engine first opens it; waiting after the download, or keeping the folder out of
 * the search index, changed nothing. A slower PC gets eight times as long. Only a hanging engine waits this long; one that ends fails
 * at once.
 */
const WINDOWS_SMOKE_MS = 180_000;

/** A private socket host, relayed to OmoClient, exercises the real protocol without any model calls. */
export async function smokeEngine(home: string, candidate: string, options: { readonly port?: number; readonly timeoutMs?: number; readonly capabilities?: readonly string[]; readonly signal?: AbortSignal } = {}): Promise<void> {
	options.signal?.throwIfAborted();
	const { signal } = options;
	const scratch = mkdtempSync(join(home, "omo/.smoke-"));
	const socket = join(scratch, "rpc.sock");
	const timeout = options.timeoutMs ?? (isWindows() ? WINDOWS_SMOKE_MS : 30_000);
	const extension = join(scratch, "smoke.ts");
	writeFileSync(extension, 'export default function(pi) { pi.registerTool({ name: "zigmini_install_probe", label: "probe", description: "Installer probe", parameters: {type:"object",properties:{}}, execute: async () => ({content:[{type:"text",text:"ok"}],details:{}}) }); pi.rpc.handle("zigmini.install.probe", () => pi.getAllTools().map(tool => tool.name)); }\n');
	const env = smokeEnv(scratch);
	const proc = Bun.spawn([process.execPath, join(candidate, "node_modules/omo-ai/bin/omo.js"), "--mode", "rpc", "--listen", `unix://${socket}`, "--session-dir", join(scratch, "sessions"), "-e", extension], {
		cwd: scratch, env,
		stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true,
	});
	const ready = Promise.withResolvers<void>();
	const drain = async (stream: ReadableStream<Uint8Array>) => {
		let text = "";
		for await (const chunk of stream) {
			text += new TextDecoder().decode(chunk);
			// The engine prints the --listen value as given (host-socket-bind.js formatSocketAddress), also on Windows, where it listens on a named pipe made from it.
			if (text.includes(`senpi rpc listening on unix://${socket}`)) ready.resolve();
			text = text.slice(-4096);
		}
	};
	const drained = Promise.all([drain(proc.stdout), drain(proc.stderr)]);
	void proc.exited.then((code) => ready.reject(new Error(`engine_smoke_exit:${code}`)));
	// A stopped setup (todo 6, SIGINT) ends the smoke engine at once; the finally below removes the scratch folder.
	const end = () => {
		// On Windows the launcher starts the engine as a second process, which a signal to the launcher does not reach.
		if (isWindows()) endTree(proc.pid);
		else proc.kill("SIGTERM");
	};
	const stop = () => { if (proc.exitCode === null) end(); };
	signal?.addEventListener("abort", stop, { once: true });
	let server: ReturnType<typeof Bun.serve> | undefined;
	let client: OmoClient | undefined;
	const sockets = new Set<Socket>();
	const handshake = Promise.withResolvers<void>();
	try {
		await bounded(ready.promise, timeout, signal);
		server = Bun.serve({
			hostname: "127.0.0.1", port: options.port ?? 0,
			fetch: (req, srv) => srv.upgrade(req, { data: { queue: [], closed: false } }) ? undefined : new Response("", { status: 400 }),
			websocket: {
				// The engine's own authenticated connection (socket_auth, key root = the smoke agent folder). Frames the client
				// sends while authentication runs are queued in order; a failed authentication fails the smoke, never falls back.
				open(ws: ServerWebSocket<{ upstream?: Socket; queue: string[]; closed: boolean }>) {
					void connectEngineSocket({ socketPath: socket, binary: engineExecutable(candidate), agentDir: join(scratch, "agent") }).then((upstream) => {
						if (ws.data.closed) {
							upstream.destroy();
							return;
						}
						sockets.add(upstream);
						ws.data.upstream = upstream;
						relay(ws, upstream);
						for (const frame of ws.data.queue.splice(0)) upstream.write(`${frame}\n`);
					}, (error: unknown) => {
						handshake.reject(error instanceof Error ? error : new Error(String(error)));
						ws.close();
					});
				},
				message(ws, message) {
					if (ws.data.upstream) ws.data.upstream.write(`${message}\n`);
					else ws.data.queue.push(String(message));
				},
				close(ws) {
					ws.data.closed = true;
					ws.data.upstream?.destroy();
				},
			},
		});
		const relay = (ws: ServerWebSocket<{ upstream?: Socket; queue: string[]; closed: boolean }>, upstream: Socket) => {
			let pending = "";
			upstream.on("data", (chunk) => {
				pending += chunk.toString();
				let newline: number;
				while ((newline = pending.indexOf("\n")) !== -1) {
					ws.send(pending.slice(0, newline));
					pending = pending.slice(newline + 1);
				}
			});
			upstream.once("error", () => ws.close());
			upstream.once("close", () => { sockets.delete(upstream); ws.close(); });
		};
		client = new OmoClient(`ws://127.0.0.1:${server.port}`, "", {
			onEvent() {},
			onStatus(status) {
				if (status === "ready") handshake.resolve();
				if (status === "disconnected") handshake.reject(new Error("engine_smoke_disconnected"));
			},
		});
		client.start();
		await bounded(handshake.promise, timeout, signal);
		const opened = await bounded(client.command<{ sessionId: string }>("open_session", { cwd: scratch }), timeout, signal);
		const tools = await bounded(client.command<string[]>("extension_request", { sessionId: opened.sessionId, name: "zigmini.install.probe" }), timeout, signal);
		if (!tools.includes("zigmini_install_probe")) throw new Error("engine_smoke_extension_missing");
		const live = client;
		await bounded(proveCapabilities((type, params) => live.command(type, params), opened.sessionId, candidate, options.capabilities ?? [], scratch), timeout, signal);
		await bounded(client.command("close_session", { sessionId: opened.sessionId }), timeout, signal);
	} finally {
		signal?.removeEventListener("abort", stop);
		client?.stop();
		for (const upstream of sockets) upstream.destroy();
		await server?.stop(true);
		if (proc.exitCode === null) end();
		await bounded(proc.exited, 10_000).catch(async () => { proc.kill("SIGKILL"); await proc.exited; });
		await drained;
		rmSync(scratch, { recursive: true, force: true });
	}
}

/**
 * Findings 214-217: the candidate must read the agent folder's shared store before it is selected. The store is read
 * through the guard's temp copy; an unreadable store is not a known incompatibility. Bug 724: a candidate that does not
 * state which schema it supports is refused, whatever the store holds and also without an agent folder.
 */
export function assertStoreCompatible(agentDir: string | undefined, candidate: string): void {
	let supported: number;
	try {
		supported = supportedSchema(candidate);
	} catch (error) {
		throw new Error(`${ENGINE_SCHEMA_UNKNOWN}:${unreadableReason(error)}`);
	}
	if (agentDir === undefined) return;
	const found = storeIncompatibility(readStoreSchema(agentDir), supported);
	if (found !== null) throw new Error(`${ENGINE_SCHEMA_INCOMPATIBLE}:store=${found.store},supported=${found.supported}`);
}

export const ENGINE_SCHEMA_INCOMPATIBLE = "engine_schema_incompatible";
export const ENGINE_SCHEMA_UNKNOWN = "engine_schema_unknown";

/** Web onboarding todo 6: the install steps the setup page shows, in order. */
export const ENGINE_PHASES = ["download", "license", "check", "ready"] as const;
export type EnginePhase = (typeof ENGINE_PHASES)[number];

export async function installEngine(options: {
	readonly home: string;
	/** The agent folder the bridge uses; when set, a candidate that cannot read its store is never selected. */
	readonly agentDir?: string;
	readonly version?: string;
	readonly patchDir?: string;
	readonly registry?: string;
	readonly acceptLicense?: boolean;
	readonly engineOnly?: boolean;
	readonly confirmLicense?: (summary: string, path: string) => Promise<boolean>;
	readonly smoke?: { readonly port?: number; readonly timeoutMs?: number; readonly capabilities?: readonly string[] };
	/** Whether an engine runs from the folder omo/<id>; with it a damaged folder is replaced (bug 971), without it refused. */
	readonly inUse?: (id: string) => Promise<boolean>;
	/** Called as each step of ENGINE_PHASES starts (the setup page's progress). */
	readonly onPhase?: (phase: EnginePhase) => void;
	/** Stops the install (setup interrupted); `current` never moves after an abort. */
	readonly signal?: AbortSignal;
}): Promise<string> {
	const { signal } = options;
	const pin: { readonly omo: string; readonly threadSchema?: number; readonly capabilities?: unknown } = JSON.parse(readFileSync(new URL("./compat.json", import.meta.url), "utf8"));
	const version = options.version ?? pin.omo;
	// The pinned build must prove the pin's capabilities before `current` moves; running engines are never stopped here.
	const capabilities = options.smoke?.capabilities ?? (version === pin.omo ? pinCapabilities(pin) : []);
	if (options.agentDir !== undefined && version === pin.omo) {
		const found = storeIncompatibility(readStoreSchema(options.agentDir), pin.threadSchema ?? null);
		if (found !== null) throw new Error(`${ENGINE_SCHEMA_INCOMPATIBLE}:store=${found.store},supported=${found.supported}`);
	}
	const omoDir = join(resolve(options.home), "omo");
	signal?.throwIfAborted();
	// Asked before the download, which is for nothing without the consent, and recorded once this engine can be used.
	await confirmEngineLicense(options.home, options);
	signal?.throwIfAborted();
	options.onPhase?.("download");
	const manifest = manifestOf(version, options.patchDir);
	const artifact = manifest?.artifact && { version, build: manifest, source: manifest.artifact, omoDir, registry: options.registry, signal };
	let target: string;
	if (artifact) {
		target = (await installBuilt(artifact, options.inUse)).id;
	} else {
		await installStock(version, omoDir, options.registry, signal);
		signal?.throwIfAborted();
		target = buildPatched(version, omoDir, options.patchDir);
	}
	const candidate = join(omoDir, target);
	assertStoreCompatible(options.agentDir, candidate);
	options.onPhase?.("license");
	recordEngineLicense(options.home);
	options.onPhase?.("check");
	await smokeEngine(options.home, candidate, { ...options.smoke, capabilities, signal });
	signal?.throwIfAborted();
	candidateExecutable(candidate);
	const current = join(omoDir, "current");
	if (existsSync(current) && !lstatSync(current).isSymbolicLink()) throw new Error("engine_current_not_symlink");
	setEngineLink(current, target);
	options.onPhase?.("ready");
	return target;
}
