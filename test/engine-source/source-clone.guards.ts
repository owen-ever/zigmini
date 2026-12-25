import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import type * as SourceModule from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 782: a clone linked each installed node_modules whole to the unmodified checkout, and the workspace links in there lead to
// the unmodified packages. omo-senpi code of a patched clone so ran on an unpatched senpi-task, and a guard could pass or fail
// for the wrong reason. The guards ask for every workspace package from every package of a clone; both lists are read from disk,
// so a package that a new engine version adds is asked for too.
const FIXTURE = "test/fixtures/engine-source.ts";
const REPOS = ["senpi", "omo"] as const;

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: FIXTURE, anchor: "function linkInstalled" },
	{ file: FIXTURE, anchor: "linkInstalled(base, tree, path)", lines: 1 },
	{ file: FIXTURE, anchor: "linkInstalled(base, tree, \".\")", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "scope-not-opened", pattern: /entry\.startsWith\("@"\)/g, replace: () => "false" },
	{ name: "scope-lost", pattern: /join\(entry, part\)/g, replace: () => "part" },
	{ name: "base-tree-swap", pattern: /\? base : tree/g, replace: () => "? tree : base" },
	{ name: "all-from-the-checkout", pattern: /path\.includes\("node_modules"\)/g, replace: () => "true" },
	{ name: "copy-of-a-file-dependency", pattern: /declared\[name\]\?\.startsWith\("file:"\)/g, replace: () => "false" },
	{ name: "links-left-out", pattern: /(?<=^\t+)(?:linkInstalled|symlinkSync|mkdirSync)\(.*\);$/g, replace: () => "" },
];

export type Modules = Pick<typeof SourceModule, "engineSourceTree" | "upstreamSource">;
export const load = async (_src: string, root: string): Promise<Modules> => await import(join(root, FIXTURE)) as Modules;

interface Package { readonly path: string; readonly name: string }

/** The workspace packages below `folder`, also those inside another package. */
function packagesOf(tree: string, folder = "packages"): Package[] {
	return readdirSync(join(tree, folder), { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name !== "node_modules").flatMap((entry) => {
		const path = join(folder, entry.name), manifest = join(tree, path, "package.json");
		const name = existsSync(manifest) ? (JSON.parse(readFileSync(manifest, "utf8")) as { name?: string }).name : undefined;
		return [...name === undefined ? [] : [{ path, name }], ...packagesOf(tree, path)];
	});
}

/** The folder that an import of `name` from `folder` finds, as a path in the tree. */
function found(tree: string, folder: string, name: string): string | undefined {
	const path = join(tree, folder, "node_modules", name);
	if (existsSync(path)) return relative(realpathSync(tree), realpathSync(path));
	return folder === "." ? undefined : found(tree, dirname(folder), name);
}

/** The file that Bun loads for it, or undefined when the package has none (it is not built, or it is no library). */
function loaded(tree: string, folder: string, name: string): string | undefined {
	try {
		return relative(realpathSync(tree), realpathSync(Bun.resolveSync(name, join(tree, folder))));
	} catch {
		return undefined;
	}
}

/** The names in an installed node_modules, a scoped one with its scope. */
const installed = (modules: string): string[] => !existsSync(modules) ? [] :
	readdirSync(modules).flatMap((name) => name.startsWith("@") ? readdirSync(join(modules, name)).map((part) => join(name, part)) : [name]).sort();

export const GUARDS: readonly Guard<Modules>[] = [
	...REPOS.flatMap((repo): Guard<Modules>[] => [
		{
			// A package the clone leaves out (an example) is not found at all: no import may reach the unmodified checkout.
			name: `every workspace package that a package of a ${repo} clone can import is the one of the clone`,
			run(m) {
				const base = m.engineSourceTree(repo), { tree } = m.upstreamSource(repo);
				const wrong: string[] = [];
				let asked = 0;
				for (const from of [".", ...packagesOf(tree).map(({ path }) => path)]) for (const { path, name } of packagesOf(base)) {
					for (const find of [found, loaded]) {
						const upstream = find(base, from, name), own = find(tree, from, name);
						if (upstream !== undefined) asked++;
						const right = upstream !== undefined && existsSync(join(tree, path)) ? `${own}/`.startsWith(`${path}/`) : own === undefined;
						if (!right) wrong.push(`${from}: ${name} is ${own}, upstream ${upstream}`);
					}
				}
				ok(asked > 0);
				strictEqual(wrong.length, 0, `${wrong.length} of ${asked} lead elsewhere, such as\n${wrong.slice(0, 10).join("\n")}`);
			},
		},
		{
			name: `every installed package of a ${repo} clone is a link to the one of the checkout`,
			run(m) {
				const base = m.engineSourceTree(repo), { tree } = m.upstreamSource(repo);
				const workspace = new Set(packagesOf(base).map(({ name }) => name));
				for (const folder of [".", ...packagesOf(tree).map(({ path }) => path)]) {
					const from = join(base, folder, "node_modules"), to = join(tree, folder, "node_modules");
					const names = installed(from);
					deepStrictEqual(installed(to), names, folder);
					for (const name of names) {
						ok(lstatSync(join(to, name)).isSymbolicLink(), `${folder}: ${name}`);
						if (!workspace.has(name)) strictEqual(realpathSync(join(to, name)), realpathSync(join(from, name)));
					}
				}
			},
		},
	]),
	{
		name: "omo-senpi of a clone runs the senpi-task of the clone",
		async run(m) {
			const { tree } = m.upstreamSource("omo");
			const { resolveTaskAgents } = await import(join(tree, "packages/omo-senpi/src/components/task/engine-runners.ts")) as { resolveTaskAgents: unknown };
			const own = await import(join(tree, "packages/senpi-task/src/index.ts")) as { resolveTaskAgents: unknown };
			strictEqual(typeof resolveTaskAgents, "function");
			ok(resolveTaskAgents === own.resolveTaskAgents);
		},
	},
];
