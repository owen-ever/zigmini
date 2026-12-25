import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { applyPatch } from "../../src/engine/apply-patch.ts";
import { engineSourceFolder } from "./engine-source-checkout.ts";

// Bug 773: enumerateMutants reads lines as text, so it also changed types and comments. Bun drops both before it runs a file, and
// no guard can kill such a mutant. Here a changed file counts as unchanged only when Bun emits the same JavaScript for it.
const LOADERS: Readonly<Record<string, "ts" | "tsx" | "js" | "jsx">> = { ts: "ts", mts: "ts", tsx: "tsx", js: "js", mjs: "js", jsx: "jsx" };
const ENGINE_PATCH = /^host\/omo-check\/source\/(senpi|omo)\/([^/]+)\.patch$/;

/** The JavaScript of a file, or null when it is no script or cannot be read as one. */
function javascript(path: string, text: string): string | null {
	const loader = LOADERS[path.split(".").at(-1)!];
	if (loader === undefined) return null;
	try {
		return new Bun.Transpiler({ loader }).transformSync(text);
	} catch {
		return null;
	}
}

type Texts = ReadonlyMap<string, string>;

/** What an engine patch makes of the upstream source with the patches before it, or null without that checkout or for another file. */
function patchMaker(root: string, file: string): ((patch: string) => Texts) | null {
	const [, repo, name] = ENGINE_PATCH.exec(file) ?? [];
	if (repo === undefined) return null;
	const upstream = join(engineSourceFolder(), repo);
	if (!existsSync(upstream)) return null;
	const { patches } = JSON.parse(readFileSync(join(root, "host/omo-check/source/series.json"), "utf8")) as { patches: readonly { repo: string; name: string }[] };
	const names = patches.filter((patch) => patch.repo === repo).map((patch) => patch.name);
	const texts = new Map<string, string>();
	const read = (path: string) => texts.get(path) ?? readFileSync(join(upstream, path), "utf8");
	for (const before of names.slice(0, names.indexOf(name!))) {
		for (const [path, text] of applyPatch(readFileSync(join(root, `host/omo-check/source/${repo}/${before}.patch`), "utf8"), read)) texts.set(path, text);
	}
	return (patch) => applyPatch(patch, read);
}

/**
 * Whether a changed text of `file` runs as the same JavaScript as `text`. For an engine patch the files it makes are compared.
 * False whenever that is not certain: another kind of file, code or a patch that cannot be read, no checkout of the engine source.
 */
export function emittedCode(root: string, file: string, text: string): (changed: string) => boolean {
	const make = file.endsWith(".patch") ? patchMaker(root, file) : (changed: string): Texts => new Map([[file, changed]]);
	if (make === null) return () => false;
	const made = make(text);
	const emitted = new Map([...made].map(([path, body]) => [path, javascript(path, body)]));
	return (changed) => {
		let texts: Texts;
		try {
			texts = make(changed);
		} catch {
			return false;
		}
		return [...made].every(([path, body]) => {
			const after = texts.get(path);
			return after === body || (after !== undefined && emitted.get(path) !== null && javascript(path, after) === emitted.get(path));
		});
	};
}
