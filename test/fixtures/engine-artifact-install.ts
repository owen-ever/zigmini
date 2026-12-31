import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ARTIFACT_LICENSES, ENGINE_PACKAGES, type EngineInfo, installManifest, LEFT_OUT, NATIVE_FILES, OMO_PACKAGE, packFile, packLicenses, readPack, seriesHash, sha256, STORE_WORKER, tarGz } from "../../src/engine/artifact.ts";
import { type ArtifactSource, installArtifact } from "../../src/engine/artifact-install.ts";
import { engineBuildId, engineVersions } from "../../src/engine/build-id.ts";
import { candidateExecutable, relocateSymlinks } from "../../src/engine/install.ts";
import { authModuleSource, engineHostSource } from "./engine-install-host.ts";

/** Three migrations in the shape of the 5.1.188 worker, which the reader of older engines does not understand. */
const WORKER = 'var M=[["CREATE TABLE deliveries (id)"],["two"],["three"]],F=[1,2,3];'
	+ "if(F.length!==M.length)throw new Error(`GATEWAY_READER_FLOORS has ${F.length} entries for ${M.length} migrations`);\n";

/** The first lines of the real omo.js: npm and Bun read the first one, a shell the second. */
const LAUNCHER = '#!/usr/bin/env node\n":" //; exec bun "$0" "$@"\n';

/** What the engine does to its own omo.js at its first start on a Mac (upstream's bin/lib/bun-bin-shim.js): another first line, nothing else. */
export const started = (entry: string) => entry.replace("#!/usr/bin/env node\n", "#!/bin/sh\n");

export const versionLine = (info: EngineInfo) => `omo ${info.packages.omo} (engine: senpi ${info.packages.senpi})`;

/** A tiny artifact that meets every rule of checkArtifact, with its own version or a revision; its launcher is the RPC peer of the installer tests and loads the module `needs` first. */
export function engineArtifact(options: { readonly omo?: string; readonly senpi?: string; readonly version?: string; readonly revision?: number; readonly note?: string; readonly threadSchema?: number; readonly needs?: string } = {}) {
	const upstream = { omo: options.omo ?? "1.0.0", senpi: options.senpi ?? "2026.1.1-1" };
	const build = options.version === undefined ? { revision: options.revision ?? 1 } : { version: options.version };
	const packages = engineVersions(upstream, build);
	const encode = (text: string) => new TextEncoder().encode(text);
	const files = new Map<string, Uint8Array>();
	const lock: Record<string, unknown[]> = {};
	const packs = ENGINE_PACKAGES.map((name) => {
		const omo = name === OMO_PACKAGE;
		const version = omo ? packages.omo : packages.senpi;
		const content = new Map<string, Uint8Array>();
		const add = (path: string, text: string) => content.set(`package/${path}`, encode(text));
		// senpi names its authentication module as the new engine does (src/engine/rpc-socket.ts).
		const senpi = name === "@code-yeongyu/senpi";
		add("package.json", JSON.stringify({ name, version, ...(senpi ? { exports: { "./rpc-protocol": { import: "./dist/rpc-protocol.js" } } } : {}) }));
		if (senpi) {
			add("dist/rpc-protocol.js", authModuleSource());
			add("dist/cli.js", "#!/usr/bin/env node\n");
		}
		for (const path of [...packLicenses(name), ...(NATIVE_FILES[name] ?? [])]) add(path, `fixture ${path}\n`);
		add(omo ? "LICENSE.md" : "LICENSE", omo ? "Sustainable Use License\n" : "MIT License\n");
		add("index.js", `// ${name} ${options.note ?? ""}\n`);
		if (omo) {
			add("bin/omo.js", LAUNCHER + (options.needs === undefined ? "" : `import ${JSON.stringify(options.needs)};\n`) + engineHostSource(undefined, true).replace("omo 1.0.0 (engine: senpi 1.0.0)", `omo ${packages.omo} (engine: senpi ${packages.senpi})`));
			add(STORE_WORKER, WORKER);
		}
		const bytes = tarGz(content);
		const file = packFile(name, version, bytes);
		files.set(file, bytes);
		lock[name] = [`${name}@${file}`, {}, `sha512-${new Bun.CryptoHasher("sha512").update(bytes).digest("base64")}`];
		return { name, version, file, size: bytes.length, sha256: sha256(bytes) };
	});
	const others = new Map([["package.json", JSON.stringify(installManifest(packs))], ["bun.lock", JSON.stringify({ lockfileVersion: 1, packages: lock })],
		...ARTIFACT_LICENSES.map((path) => [path, `fixture ${path}\n`] as const)]);
	for (const [path, text] of others) files.set(path, encode(text));
	const ref = { url: "https://example.com/source", tag: "v1", commit: "0".repeat(40) };
	const info: EngineInfo = {
		format: 1, id: engineBuildId(upstream.omo, build), ...build, upstream, packages, sources: { senpi: ref, omo: ref },
		patches: { sha256: seriesHash([]), list: [] }, threadSchema: options.threadSchema ?? 3, packs,
		files: Object.fromEntries([...others].map(([path, text]) => [path, sha256(text)])), leftOut: LEFT_OUT, builtWith: {},
	};
	files.set("engine.json", encode(JSON.stringify(info)));
	const bytes = Buffer.from(tarGz(files));
	return { bytes, info, source: (...urls: string[]): ArtifactSource => ({ sha256: sha256(bytes), size: bytes.length, urls }) };
}
export type EngineArtifact = ReturnType<typeof engineArtifact>;

/** Stands for `bun install` (the packs into node_modules, an absolute launcher link; Bun makes an .exe instead on Windows) and for `omo --version`. */
export async function fakeRun(args: string[], folder: string): Promise<string> {
	const info = JSON.parse(readFileSync(join(folder, "engine.json"), "utf8")) as EngineInfo;
	if (args[1] !== "install") {
		const entry = join(folder, "node_modules/omo-ai/bin/omo.js");
		if (process.platform !== "win32") writeFileSync(entry, started(readFileSync(entry, "utf8")));
		return `${versionLine(info)}\n`;
	}
	for (const pack of info.packs) {
		for (const [path, content] of await readPack(readFileSync(join(folder, pack.file)))) {
			const file = join(folder, "node_modules", pack.name, path);
			mkdirSync(dirname(file), { recursive: true });
			writeFileSync(file, content);
		}
	}
	mkdirSync(join(folder, "node_modules/.bin"));
	if (process.platform === "win32") writeFileSync(join(folder, "node_modules/.bin/omo.exe"), "");
	else symlinkSync(join(folder, "node_modules/omo-ai/bin/omo.js"), join(folder, "node_modules/.bin/omo"));
	return "";
}

/** The finished engine in `omoDir`, as an earlier install left it. */
export async function prebuilt(omoDir: string, artifact: EngineArtifact, run = fakeRun): Promise<void> {
	mkdirSync(omoDir, { recursive: true });
	const file = `${omoDir}-artifact.tar.gz`;
	writeFileSync(file, artifact.bytes);
	try {
		await installArtifact({ version: artifact.info.upstream.omo, build: artifact.info, source: artifact.source(), omoDir, override: file },
			{ run, relocate: relocateSymlinks, executable: candidateExecutable });
	} finally { rmSync(file); }
}
