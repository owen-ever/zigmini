import { importPlaced, patchedSource, upstreamSource } from "./engine-source.ts";

// Modules of the coding agent by their path under src/, all from one checkout (engine-source.ts).
const SRC = "packages/coding-agent/src";

export type Module = Record<string, unknown>;
export interface Mirror {
	readonly tree: string;
	/** Text of a file under src/ after the replay. */
	readonly read: (path: string) => string;
	/** The files the patch itself changes, from the root of the checkout. */
	readonly targets: readonly string[];
	/** A loaded module by its path under src/. */
	readonly at: (path: string) => Module;
}

/** Loads `entries` (paths under src/) of the engine with the series up to `name`, without that patch, or with no patch. */
export async function mirrorSource(src: string, root: string, name: string, entries: readonly string[], engine: "patched" | "without" | "stock" = "patched"): Promise<Mirror> {
	const source = engine === "stock" ? upstreamSource("senpi") : await patchedSource(src, root, "senpi", name, { without: engine === "without" });
	const modules = await importPlaced(source, entries.map((path) => `${SRC}/${path}`));
	return {
		tree: source.tree, targets: source.targets, read: (path) => source.read(`${SRC}/${path}`),
		at(path) {
			const module = modules[`${SRC}/${path}`];
			if (module === undefined) throw new Error(`engine_source_mirror_entry:${path}`);
			return module;
		},
	};
}
