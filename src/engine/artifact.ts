/**
 * The engine artifact: the one .tar.gz file that host/omo-check/source/build.ts makes from the patched upstream source. This
 * module holds what the build, the installer and the tests share: the names, engine.json, the archive format and checkArtifact.
 *
 * Unpacked, the artifact is a folder that `bun install --frozen-lockfile --ignore-scripts` turns into an engine:
 *   package.json, bun.lock   omo-ai as the dependency, every senpi package as an override, all as file:packs/<file>.tgz
 *   packs/                   the packages zigmini changed or built; every other package comes from npm
 *   engine.json              EngineInfo
 *   ZIGMINI-MODIFIED.md, licenses/
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { brotliDecompressSync, gzipSync } from "node:zlib";
import { patchPath } from "./apply-patch.ts";
import { engineBuildId, engineRevision } from "./build-id.ts";
import { countElements } from "./thread-schema.ts";

/** The engine file and the npm package that carries it are named after this (the operator's choice, not upstream's name). */
export const ENGINE_NAME = "zigmini-engine";
export const OMO_PACKAGE = "omo-ai";
export const SENPI_PACKAGE = "@code-yeongyu/senpi";
/**
 * Registry name to source name of the senpi release set (senpi scripts/registry-packages.mjs; the build compares the list).
 * Upstream's packages reach their siblings as `"<source name>": "npm:<registry name>@<version>"`. Bun applies no override to
 * an `npm:` alias, so an install would take those siblings from npm instead of packs/. Our packs therefore carry the source
 * name and depend on each other by plain version.
 */
export const SENPI_PACKS: Readonly<Record<string, string>> = {
	"@code-yeongyu/senpi-ai": "@earendil-works/pi-ai",
	"@code-yeongyu/senpi-agent-core": "@earendil-works/pi-agent-core",
	"@code-yeongyu/senpi-tui": "@earendil-works/pi-tui",
	"@code-yeongyu/senpi-pty": "@earendil-works/pi-pty",
	"@code-yeongyu/senpi-telemetry": "@earendil-works/pi-telemetry",
	"@code-yeongyu/senpi-realm-registry": "@earendil-works/pi-realm-registry",
	"@code-yeongyu/senpi-codemode": "@code-yeongyu/senpi-codemode",
	[SENPI_PACKAGE]: SENPI_PACKAGE,
};
export const ENGINE_PACKAGES: readonly string[] = [OMO_PACKAGE, ...Object.values(SENPI_PACKS)].sort();

/** What the omo-ai pack leaves out: the proprietary client, the skill that is written around it and the plugin installer that refuses to run without it. */
export const LEFT_OUT: readonly string[] = ["plugin/runtime/bunshin-ts", "plugin/skills/omo-relay", "plugin/scripts/install.mjs"];

export const NATIVE_TARGETS: readonly string[] = ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64", "win32-arm64", "win32-x64"];
export const SECRET_TARGETS: readonly string[] = ["win32-arm64", "win32-x64"];
export const PTY_PACKAGE = "@earendil-works/pi-pty";
/** Files a build from source lacks: the source has none of them but the pty of darwin-arm64, and only upstream can sign the keychain helper. */
export const NATIVE_FILES: Readonly<Record<string, readonly string[]>> = {
	[SENPI_PACKAGE]: [
		...NATIVE_TARGETS.map((target) => `native/prebuilds/${target}/senpi_grep.${target}.node`),
		...SECRET_TARGETS.map((target) => `native/socket-secret/prebuilds/${target}/senpi_socket_secret.${target}.node`),
	],
	[PTY_PACKAGE]: NATIVE_TARGETS.map((target) => `native/prebuilds/${target}/senpi_pty.${target}.node`),
	[OMO_PACKAGE]: ["bin/darwin/omo-keychain"],
};

export const MODIFIED_NOTICE = "ZIGMINI-MODIFIED.md";
export const BUNDLED_NOTICE = "BUNDLED-NOTICES.md";
export const ARTIFACT_LICENSES: readonly string[] = [
	MODIFIED_NOTICE, "licenses/senpi-LICENSE", "licenses/senpi-NOTICE.md", "licenses/senpi-BUNDLED-NOTICES.md",
	"licenses/omo-LICENSE.md", "licenses/omo-THIRD-PARTY-NOTICES.md", "licenses/omo-plugin-NOTICE", "licenses/omo-BUNDLED-NOTICES.md",
];
export function packLicenses(name: string): readonly string[] {
	if (name === OMO_PACKAGE) return ["LICENSE.md", "THIRD-PARTY-NOTICES.md", BUNDLED_NOTICE, MODIFIED_NOTICE, "plugin/LICENSE", "plugin/NOTICE"];
	return ["LICENSE", "NOTICE.md", MODIFIED_NOTICE, ...(name === SENPI_PACKAGE ? [BUNDLED_NOTICE] : [])];
}

export interface SourceRef { readonly url: string; readonly tag: string; readonly commit: string }
export interface PatchRecord { readonly repo: string; readonly name: string; readonly sha256: string }
export interface PackRecord { readonly name: string; readonly version: string; readonly file: string; readonly size: number; readonly sha256: string }
export interface EngineVersions { readonly omo: string; readonly senpi: string }
export interface EngineInfo {
	readonly format: 1;
	/** The folder name of the installed engine, src/engine/build-id.ts. */
	readonly id: string;
	readonly revision: number;
	/** The upstream releases. */
	readonly upstream: EngineVersions;
	/** The versions of our packages; `omo --version` prints `omo <omo> (engine: senpi <senpi>)`. */
	readonly packages: EngineVersions;
	readonly sources: { readonly senpi: SourceRef; readonly omo: SourceRef };
	readonly patches: { readonly sha256: string; readonly list: readonly PatchRecord[] };
	/** The newest schema of the shared thread store this engine reads and writes. */
	readonly threadSchema: number;
	readonly packs: readonly PackRecord[];
	/** sha256 of every other file of the artifact except engine.json. */
	readonly files: Readonly<Record<string, string>>;
	/** Paths of upstream's omo-ai package that this engine does not have. */
	readonly leftOut: readonly string[];
	readonly builtWith: Readonly<Record<string, string>>;
}

type Manifest = Record<string, unknown> & { readonly name?: string; readonly version?: string };
export type PackFiles = ReadonlyMap<string, Uint8Array>;

export const sha256 = (data: string | Uint8Array): string => new Bun.CryptoHasher("sha256").update(data).digest("hex");
const text = (bytes: Uint8Array | undefined): string => bytes === undefined ? "" : new TextDecoder().decode(bytes);

/**
 * The version names of our packages: `5.1.188-zgw.1` and `2026.12.23-4.zgw.1`. A senpi release without a counter is the
 * first of its day, which senpi's own check reads as `-1`.
 */
export function engineVersions(upstream: EngineVersions, revision: number): EngineVersions {
	const own = `zgw.${engineRevision(revision)}`;
	return {
		omo: upstream.omo.includes("-") ? `${upstream.omo}.${own}` : `${upstream.omo}-${own}`,
		senpi: `${upstream.senpi.includes("-") ? upstream.senpi : `${upstream.senpi}-1`}.${own}`,
	};
}

export function seriesHash(patches: readonly PatchRecord[]): string {
	return sha256(patches.map((patch) => `${patch.repo}/${patch.name} ${patch.sha256}\n`).join(""));
}

/** Bun caches a `file:` package under its path alone, so a build of other content needs another name, or an install would get the earlier build. */
export function packFile(name: string, version: string, content: Uint8Array): string {
	return `packs/${name.replace("@", "").replace("/", "-")}-${version}-${sha256(content).slice(0, 12)}.tgz`;
}

/** The package.json of the artifact. Bun never finishes when the root package is also an override (senpi scripts/local-release.mjs). */
export function installManifest(packs: readonly Pick<PackRecord, "name" | "file">[]): Record<string, unknown> {
	const spec = (name: string) => `file:${packs.find((pack) => pack.name === name)?.file}`;
	return {
		private: true,
		dependencies: { [OMO_PACKAGE]: spec(OMO_PACKAGE) },
		overrides: Object.fromEntries(ENGINE_PACKAGES.filter((name) => name !== OMO_PACKAGE).map((name) => [name, spec(name)])),
	};
}

/** Counts the store migrations of a script. The reader floors, one per migration, must give the same number. */
function schemaOf(script: string, migrations: string, floors: string): number {
	const length = (name: string, start: string): number => {
		const found = [...script.matchAll(new RegExp(`(?<![\\w$.])${name.replace(/\$/g, "\\$&")}\\s*=\\s*\\[(?=${start})`, "g"))];
		if (found.length !== 1) throw new Error(`engine_schema_list_not_found:${name}:${found.length}`);
		const count = countElements(script, found[0]!.index + found[0]![0].length - 1);
		if (count === null) throw new Error(`engine_schema_list_unclosed:${name}`);
		return count;
	};
	const count = length(migrations, "\\s*\\[\\s*[\"'`]CREATE TABLE deliveries\\b");
	const floorCount = length(floors, "\\s*1\\s*,\\s*2\\s*,");
	if (count !== floorCount) throw new Error(`engine_schema_floors_differ:${count}:${floorCount}`);
	return count;
}

/** The store schema in the TypeScript source, packages/omo-senpi/src/components/thread/gateway/schema.ts. The transpiler drops the comments. */
export function sourceSchema(source: string): number {
	return schemaOf(new Bun.Transpiler({ loader: "ts" }).transformSync(source), "GATEWAY_MIGRATIONS", "GATEWAY_READER_FLOORS");
}

/** The store schema in the minified worker. The error text of the floor check names both lists, whatever the minifier calls them. */
export function workerSchema(worker: string): number {
	const check = /GATEWAY_READER_FLOORS has \$\{([\w$]+)\.length\} entries for \$\{([\w$]+)\.length\} migrations/.exec(worker);
	if (check === null) throw new Error("engine_schema_check_not_found");
	return schemaOf(worker, check[2]!, check[1]!);
}
export const STORE_WORKER = "plugin/extensions/gateway-store-worker.mjs";

/** A .tar.gz whose bytes depend only on the names and contents: sorted names, fixed mode, owner and time. */
export function tarGz(files: PackFiles): Uint8Array {
	const chunks: Uint8Array[] = [];
	for (const name of [...files.keys()].sort()) {
		const bytes = files.get(name)!;
		if (Buffer.byteLength(name) > 100) throw new Error(`engine_archive_name_too_long:${name}`);
		const header = Buffer.alloc(512);
		header.write(name, 0);
		header.write("0000644\0" + "0000000\0" + "0000000\0", 100);
		header.write(`${bytes.length.toString(8).padStart(11, "0")}\0${"0".repeat(11)}\0${" ".repeat(8)}0`, 124);
		header.write("ustar\0" + "00", 257);
		header.write(`${header.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, "0")}\0 `, 148);
		chunks.push(header, bytes, Buffer.alloc((512 - bytes.length % 512) % 512));
	}
	const packed = gzipSync(Buffer.concat([...chunks, Buffer.alloc(1024)]), { level: 9 });
	packed[9] = 255; // the operating system field
	return packed;
}

async function readArchive(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
	const files = new Map<string, Uint8Array>();
	for (const [path, file] of await new Bun.Archive(bytes).files()) files.set(patchPath(path), new Uint8Array(await file.arrayBuffer()));
	return files;
}

/** The files of an npm pack, without its leading "package/". */
export async function readPack(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
	return new Map([...await readArchive(bytes)].map(([path, content]) => [path.slice(path.indexOf("/") + 1), content]));
}

/** Unpacks an artifact file with the expected sha256 into a folder that must not exist yet. */
export async function unpackArtifact(file: string, expectedSha256: string, folder: string): Promise<void> {
	const bytes = readFileSync(file);
	const actual = sha256(bytes);
	if (actual !== expectedSha256) throw new Error(`engine_artifact_hash_mismatch:${actual}`);
	const files = await readArchive(bytes);
	mkdirSync(folder);
	try {
		for (const [path, content] of files) {
			mkdirSync(dirname(join(folder, path)), { recursive: true });
			writeFileSync(join(folder, path), content);
		}
	} catch (error) {
		rmSync(folder, { recursive: true, force: true });
		throw error;
	}
}

/** Files that may name the client: upstream's notice (its text may not be changed), its history and our own note about what is left out. */
const MAY_NAME_CLIENT: ReadonlySet<string> = new Set(["plugin/NOTICE", "plugin/CHANGELOG.md", MODIFIED_NOTICE]);

/** The proprietary client is absent and nothing that remains loads it. omo.js looks for its folder first and goes on without it. */
export function clientProblems(files: PackFiles): string[] {
	const problems: string[] = [];
	for (const [path, bytes] of files) {
		if (LEFT_OUT.some((left) => path === left || path.startsWith(`${left}/`)) || path.includes("bunshin")) problems.push(`left_out_file:${path}`);
		if (MAY_NAME_CLIENT.has(path) || bytes.includes(0)) continue;
		const content = text(bytes);
		if (content.includes("LicenseRef-OmO-Device-Service-EULA")) problems.push(`proprietary_code:${path}`);
		if (/#bunshin-ts\b|bunshin-ts\/sdk\.js|["']bunshin-ts["']\s*,\s*["']sdk\.js["']/.test(content)
			|| (path.startsWith("plugin/skills") && content.includes("OMO_BUNSHIN_TS_SDK_ROOT"))) problems.push(`needs_left_out_file:${path}`);
	}
	return problems;
}

/** With the omoBuild mark the engine takes itself for a source build and refuses to migrate the shared store (omo dev-build-runtime.ts). */
export function buildMarkProblems(files: PackFiles): string[] {
	return [...files].filter(([path, bytes]) => /(?:^|\/)package\.json$/.test(path) && /"omoBuild"\s*:/.test(text(bytes)))
		.map(([path]) => `source_build_mark:${path}`);
}

export interface Machine { readonly home: string; readonly user: string }

/**
 * The home folder and the user name of the build machine in any file, binary and brotli files included, or in its path. The
 * value itself is never reported. The folder of the build is expected: senpi's bundle keeps it (host/omo-check/source/build.ts BUILD_FOLDER).
 */
export function machineProblems(files: PackFiles, machine: Machine): string[] {
	// One character per byte, so that a search works in any file.
	const raw = (data: string | Uint8Array): string => Buffer.from(data as Uint8Array).toString("latin1");
	const home = raw(machine.home);
	const user = new RegExp(`(?<![A-Za-z0-9])${raw(machine.user).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9])`);
	const problems: string[] = [];
	for (const [path, bytes] of files) {
		const content = `${raw(path)}\n${raw(path.endsWith(".br") ? brotliDecompressSync(bytes) : bytes)}`;
		if (content.includes(home)) problems.push(`home_folder:${path}`);
		else if (user.test(content)) problems.push(`user_name:${path}`);
	}
	return problems;
}

/** Every engine package is in the lock file once, taken from its pack and from nowhere else. `integrity` is by pack file. */
export function lockProblems(lock: string, packs: readonly Pick<PackRecord, "name" | "file">[], integrity: Readonly<Record<string, string>>): string[] {
	const entries = Object.values((Bun.JSONC.parse(lock) as { packages?: Record<string, readonly unknown[]> }).packages ?? {});
	const problems: string[] = [];
	const count = new Map<string, number>();
	for (const entry of entries) {
		const id = String(entry[0]);
		const at = id.lastIndexOf("@");
		const name = id.slice(0, at);
		if (!ENGINE_PACKAGES.includes(name) && !Object.hasOwn(SENPI_PACKS, name)) continue;
		const pack = packs.find((candidate) => candidate.name === name);
		if (pack === undefined || id.slice(at + 1).replace(/^(?:file:)?(?:\.\/)?/, "") !== pack.file) {
			problems.push(`lock_not_from_pack:${id}`);
			continue;
		}
		count.set(name, (count.get(name) ?? 0) + 1);
		if (entry.at(-1) !== integrity[pack.file]) problems.push(`lock_integrity:${name}`);
	}
	for (const { name } of packs) if (count.get(name) !== 1) problems.push(`lock_copies:${name}:${count.get(name) ?? 0}`);
	return problems;
}

/** One pack against engine.json: name, version, the engine packages it depends on, its licences and its native files. */
export function packProblems(pack: PackRecord, files: PackFiles, versions: EngineVersions): string[] {
	const problems: string[] = [];
	const manifest = JSON.parse(text(files.get("package.json"))) as Manifest;
	const version = pack.name === OMO_PACKAGE ? versions.omo : versions.senpi;
	if (manifest.name !== pack.name || manifest.version !== pack.version || pack.version !== version) problems.push(`pack_version:${pack.name}`);
	for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
		for (const [name, spec] of Object.entries((manifest[field] ?? {}) as Record<string, string>)) {
			if (Object.keys(SENPI_PACKS).some((registry) => spec.startsWith(`npm:${registry}@`)) || (ENGINE_PACKAGES.includes(name) && spec !== versions.senpi)) {
				problems.push(`pack_dependency:${pack.name}:${name}`);
			}
		}
	}
	for (const path of packLicenses(pack.name)) if (text(files.get(path)).trim() === "") problems.push(`licence_missing:${pack.name}/${path}`);
	for (const path of NATIVE_FILES[pack.name] ?? []) if (!files.get(path)?.length) problems.push(`native_file_missing:${pack.name}/${path}`);
	const licence = pack.name === OMO_PACKAGE ? ["LICENSE.md", "Sustainable Use License"] as const : ["LICENSE", "MIT License"] as const;
	if (!text(files.get(licence[0])).includes(licence[1])) problems.push(`licence_text:${pack.name}/${licence[0]}`);
	return problems;
}

/** Every file below `folder`; node_modules at its top is the finished install, not a part of the artifact. */
function readFolder(folder: string): Map<string, Uint8Array> {
	const files = new Map<string, Uint8Array>();
	const visit = (path: string): void => {
		for (const entry of readdirSync(join(folder, path), { withFileTypes: true })) {
			const file = path === "" ? entry.name : `${path}/${entry.name}`;
			if (file === "node_modules") continue;
			if (entry.isDirectory()) visit(file);
			else if (entry.isFile()) files.set(file, readFileSync(join(folder, file)));
			else throw new Error(`engine_artifact_not_a_file:${file}`);
		}
	};
	visit("");
	return files;
}

/** engine.json against the files of the artifact, without looking into the packs. */
export function infoProblems(info: EngineInfo, files: PackFiles): string[] {
	const problems: string[] = [];
	const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
	if (info.format !== 1) return [`format:${String(info.format)}`];
	if (info.id !== engineBuildId(info.upstream.omo, info.revision)) problems.push("engine_id");
	if (!same(info.packages, engineVersions(info.upstream, info.revision))) problems.push("engine_versions");
	if (info.patches.sha256 !== seriesHash(info.patches.list)) problems.push("patch_series_hash");
	if (!same(info.leftOut, LEFT_OUT)) problems.push("left_out_list");
	if (!same(info.packs.map((pack) => pack.name).sort(), ENGINE_PACKAGES)) problems.push("pack_list");
	const known = new Set(["engine.json"]);
	for (const [path, hash] of [...info.packs.map((pack) => [pack.file, pack.sha256] as const), ...Object.entries(info.files)]) {
		known.add(path);
		const bytes = files.get(path);
		if (bytes === undefined) problems.push(`file_missing:${path}`);
		else if (sha256(bytes) !== hash) problems.push(`file_hash:${path}`);
	}
	for (const pack of info.packs) if (files.has(pack.file) && files.get(pack.file)!.length !== pack.size) problems.push(`pack_size:${pack.file}`);
	for (const path of files.keys()) if (!known.has(path)) problems.push(`file_unlisted:${path}`);
	for (const path of ARTIFACT_LICENSES) if (text(files.get(path)).trim() === "") problems.push(`licence_missing:${path}`);
	const notice = text(files.get(MODIFIED_NOTICE));
	for (const patch of info.patches.list) if (!notice.includes(`${patch.repo}/${patch.name}\n`)) problems.push(`notice_patch:${patch.repo}/${patch.name}`);
	if (!same(JSON.parse(text(files.get("package.json")) || "null"), installManifest(info.packs))) problems.push("install_manifest");
	return problems;
}

/**
 * Every rule an unpacked artifact must meet; an empty list means it is right. `machine` is the build machine and is given
 * by the build only: on another computer the name of its user could be an ordinary word of a licence text.
 */
export async function artifactProblems(folder: string, machine?: Machine): Promise<string[]> {
	if (!existsSync(join(folder, "engine.json"))) return ["file_missing:engine.json"];
	const files = readFolder(folder);
	const info = JSON.parse(text(files.get("engine.json"))) as EngineInfo;
	const problems = infoProblems(info, files);
	if (machine !== undefined) problems.push(...machineProblems(files, machine));
	const integrity: Record<string, string> = {};
	for (const pack of info.packs) {
		const bytes = files.get(pack.file);
		if (bytes === undefined) continue;
		integrity[pack.file] = `sha512-${new Bun.CryptoHasher("sha512").update(bytes).digest("base64")}`;
		const content = await readPack(bytes);
		const found = [...packProblems(pack, content, info.packages), ...clientProblems(content), ...buildMarkProblems(content),
			...(machine === undefined ? [] : machineProblems(content, machine))];
		problems.push(...found.map((problem) => `${pack.file}: ${problem}`));
		if (pack.name === OMO_PACKAGE && workerSchema(text(content.get(STORE_WORKER))) !== info.threadSchema) problems.push("thread_schema");
	}
	if (files.has("bun.lock")) problems.push(...lockProblems(text(files.get("bun.lock")), info.packs, integrity));
	else problems.push("file_missing:bun.lock");
	return problems;
}

/** Fails with every broken rule of an unpacked artifact, or returns its engine.json. */
export async function checkArtifact(folder: string, machine?: Machine): Promise<EngineInfo> {
	const problems = await artifactProblems(folder, machine);
	if (problems.length > 0) throw new Error(`engine_artifact_invalid:\n${problems.join("\n")}`);
	return JSON.parse(readFileSync(join(folder, "engine.json"), "utf8")) as EngineInfo;
}

/** After `bun install`: one copy of every engine package, ours, and none under its registry name. */
export function installedProblems(folder: string, versions: EngineVersions): string[] {
	const problems: string[] = [];
	for (const name of new Set([...ENGINE_PACKAGES, ...Object.keys(SENPI_PACKS)])) {
		const copies = [...new Bun.Glob(`**/node_modules/${name}/package.json`).scanSync({ cwd: folder, dot: true })]
			.map((path) => (JSON.parse(readFileSync(join(folder, path), "utf8")) as Manifest).version);
		const expected = !ENGINE_PACKAGES.includes(name) ? [] : [name === OMO_PACKAGE ? versions.omo : versions.senpi];
		if (JSON.stringify(copies) !== JSON.stringify(expected)) problems.push(`installed_copies:${name}:${copies.join(",")}`);
	}
	return problems;
}
