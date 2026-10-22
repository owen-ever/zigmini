import { strictEqual } from "node:assert/strict";
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { applyPatch } from "../../src/engine/apply-patch.ts";
import { candidateExecutable, manifestOf, verifyHashes } from "../../src/engine/install.ts";

export const sha256 = (bytes: string | Uint8Array) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

/** No symlink is followed. The digest binds paths, types, modes, targets and every regular file byte. */
export function treeIdentity(root: string) {
	const digest = new Bun.CryptoHasher("sha256");
	let files = 0;
	let links = 0;
	let bytes = 0;
	const visit = (dir: string) => {
		for (const name of readdirSync(dir).sort()) {
			const file = join(dir, name);
			const path = relative(root, file);
			const stat = lstatSync(file);
			if (stat.isSymbolicLink()) {
				links++;
				digest.update(`${JSON.stringify([path, "link", readlinkSync(file)])}\n`);
			} else if (stat.isDirectory()) {
				digest.update(`${JSON.stringify([path, "directory", stat.mode & 0o777])}\n`);
				visit(file);
			} else if (stat.isFile()) {
				files++;
				bytes += stat.size;
				digest.update(`${JSON.stringify([path, "file", stat.mode & 0o777, sha256(readFileSync(file))])}\n`);
			} else throw new Error(`unexpected_package_entry:${path}`);
		}
	};
	visit(root);
	return { algorithm: "sha256(sorted recursive JSON-lines [relative path,type,mode/content hash or link target])", sha256: digest.digest("hex"), files, links, bytes };
}

/** Recompute every intermediate from complete pristine files without writing to either source. */
export function fullChain(repository: string, pristine: string) {
	const manifest = manifestOf("5.1.35", join(repository, "host/omo-check/patches"));
	if (!manifest) throw new Error("package_manifest_missing");
	verifyHashes(pristine, manifest, "originalSha256");
	const sources = new Map<string, string>();
	const stages = manifest.patches.map((patch) => {
		const text = readFileSync(join(repository, "host/omo-check/patches", patch), "utf8");
		const inputs = new Map<string, string>();
		const changes = applyPatch(text, (path) => {
			const input = sources.get(path) ?? readFileSync(join(pristine, manifest.patchRoot, path), "utf8");
			inputs.set(path, sha256(input));
			return input;
		});
		const files = [...changes].map(([path, output]) => {
			sources.set(path, output);
			return { path: `${manifest.patchRoot}/${path}`, inputSha256: inputs.get(path), outputSha256: sha256(output) };
		});
		return { patch, sha256: sha256(text), files };
	});
	for (const file of manifest.files) {
		const path = file.path.slice(manifest.patchRoot.length + 1);
		const output = sources.get(path);
		if (output === undefined) throw new Error(`manifest_file_not_patched:${path}`);
		strictEqual(sha256(output), file.patchedSha256, `full_output:${file.path}`);
	}
	strictEqual(sources.size, manifest.files.length);
	return { manifest, stages };
}

/** The runtime's own resolver must select the local unbundled CLI. Scan local literal import/worker edges. */
export async function launcherIdentity(candidate: string) {
	const canonical = realpathSync(candidate);
	const executable = candidateExecutable(candidate);
	const resolver = join(candidate, "node_modules/omo-ai/bin/lib/package-paths.js");
	const runtime = await import(pathToFileURL(resolver).href);
	const resolved: { cliPath: string; packageRoot: string } = runtime.resolveSenpi();
	const cli = realpathSync(resolved.cliPath);
	strictEqual(relative(canonical, cli), "node_modules/@code-yeongyu/senpi/dist/cli.js");
	const seen = new Set<string>();
	const edges: { from: string; specifier: string; to?: string }[] = [];
	const nodes: { path: string; sha256: string }[] = [];
	const dependencies = ["@earendil-works/pi-ai", "@earendil-works/pi-agent-core"].map((name) => ({
		name, path: realpathSync(Bun.resolveSync(name, dirname(cli))),
	}));
	const pending = [executable, cli, ...dependencies.map((dependency) => dependency.path)];
	const transpiler = new Bun.Transpiler({ loader: "js" });
	while (pending.length) {
		const file = pending.pop();
		if (!file || seen.has(file)) continue;
		seen.add(file);
		const path = relative(canonical, file);
		if (path.startsWith("../")) throw new Error("launcher_graph_escape");
		const bytes = readFileSync(file);
		nodes.push({ path, sha256: sha256(bytes) });
		if (!/\.[cm]?js$/.test(file)) continue;
		const text = bytes.toString("utf8");
		const imports = transpiler.scanImports(text.replace(/^#![^\n]*(?:\n|$)/, "\n")).map((entry) => entry.path);
		for (const match of text.matchAll(/new URL\(["']([^"']+\.[cm]?js)["'],\s*import\.meta\.url\)/g)) {
			if (match[1]) imports.push(match[1]);
		}
		for (const specifier of [...new Set(imports)].sort()) {
			if (!specifier.startsWith(".")) {
				edges.push({ from: path, specifier });
				continue;
			}
			const target = realpathSync(join(dirname(file), specifier));
			edges.push({ from: path, specifier, to: relative(canonical, target) });
			if (lstatSync(target).isFile()) pending.push(target);
		}
	}
	nodes.sort((a, b) => a.path.localeCompare(b.path));
	edges.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
	const agent = "node_modules/@code-yeongyu/senpi/dist/core/agent-session.js";
	strictEqual(nodes.some((node) => node.path === agent), true);
	strictEqual(nodes.some((node) => node.path.includes("/dist/bundle/")), false);
	return {
		executable: relative(canonical, executable), cli: relative(canonical, cli),
		resolverSha256: sha256(readFileSync(resolver)), nodeCount: nodes.length, edgeCount: edges.length,
		sha256: sha256(JSON.stringify({ nodes, edges })), nodes, edges,
		dependencies: dependencies.map((dependency) => ({ name: dependency.name, path: relative(canonical, dependency.path) })),
		coverage: "Launcher, unbundled CLI and resolved pi-ai/pi-agent-core relative literal imports/workers; other bare dependencies are external edges, not executed. Full package identity additionally binds their bytes.",
	};
}

export function assertPrevious(repository: string, previous: string) {
	const receipt: { baselineFiles: { path: string; previous: string }[] } =
		JSON.parse(readFileSync(join(repository, "test/fixtures/engine-compaction-package.hashes.json"), "utf8"));
	for (const file of receipt.baselineFiles) {
		strictEqual(existsSync(join(previous, file.path)), true);
		strictEqual(sha256(readFileSync(join(previous, file.path))), file.previous);
	}
	return { files: receipt.baselineFiles.length, mismatches: 0 };
}

/** Bind the .5 response hook to the real .6 files, independently of the sparse unit fixture. */
export function requestRuleIdentity(previous: string, candidate: string) {
	const core = "node_modules/@code-yeongyu/senpi/dist/core/";
	return [
		{ path: `${core}model-runtime.js`, start: "function withPayloadRequestMetadata(", end: "/** Configured pi-ai" },
		{ path: `${core}extensions/runner.js`, start: "    async emitBeforeProviderRequest(", end: "    async emitBeforeProviderHeaders(" },
		{ path: `${core}extensions/builtin/anthropic-subscription/stream.js`, start: "const buildOptions =", end: "const recordContinuity =" },
		{ path: `${core}extensions/builtin/anthropic-subscription/auth-lane.js`, start: "", end: "" },
	].map(({ path, start, end }) => {
		const slice = (root: string) => {
			const text = readFileSync(join(root, path), "utf8");
			if (!start) return text;
			const from = text.indexOf(start);
			const to = text.indexOf(end, from);
			if (from < 0 || to < 0) throw new Error(`request_hook_boundary_missing:${path}`);
			return text.slice(from, to);
		};
		const old = slice(previous);
		const current = slice(candidate);
		strictEqual(current, old, `unchanged_request_hook:${path}`);
		return { path, start, end, sha256: sha256(current), bytes: Buffer.byteLength(current), unchanged: true };
	});
}
