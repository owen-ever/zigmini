/**
 * Whether the packages from npm in an installed engine are whole. The engine's lock file names the folder of each one, and the engine
 * manifest says what it holds (ArtifactSource.packages, written by `bun scripts/engine-pack.ts --packages`).
 *
 * Bug 998: on Windows Bun links the files of its cache into the engine. A file that changes in place is then damaged in both, and every
 * later install takes it from the cache again without a word, for the next engine too. A list written at the install would call that
 * damage right, so the content comes with the gateway. It also fits the engines that older versions installed.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { ENGINE_PACKAGES } from "./artifact.ts";

/** `name@version` of a package and the packageContent of its folder. */
export type PackageContents = Readonly<Record<string, string>>;

type Limit = string | readonly string[];
interface NpmPackage {
	/** Below the engine folder, with forward slashes. */
	readonly folder: string;
	readonly id: string;
	readonly os?: Limit;
	readonly cpu?: Limit;
}

/** The packages from npm in the text of a bun.lock, for every platform. */
export function npmPackages(lock: string): NpmPackage[] {
	const { packages } = Bun.JSONC.parse(lock) as { readonly packages: Readonly<Record<string, readonly [string, string, Pick<NpmPackage, "os" | "cpu">]>> };
	return Object.entries(packages).filter(([, [id]]) => !ENGINE_PACKAGES.includes(id.slice(0, id.lastIndexOf("@"))))
		.map(([path, [id, , { os, cpu }]]) => ({ id, os, cpu, folder: path.match(/(?:@[^/]+\/)?[^/]+/g)!.map((name) => `node_modules/${name}`).join("/") }));
}

/** The `os` or `cpu` of a package.json: the names it is for, or with a "!" those it is not for. */
function allows(limit: Limit = [], name: string): boolean {
	const names = [limit].flat();
	return names.includes(name) || (names.every((one) => one.startsWith("!")) && !names.includes(`!${name}`));
}

export function belongsOn({ os, cpu }: NpmPackage, platform: string, arch: string): boolean {
	return allows(os, platform) && allows(cpu, arch);
}

/** One sha256 over the names, sizes and bytes of a package's files. The packages below it in its own node_modules have theirs. */
export function packageContent(folder: string): string {
	const below = (path: string): string[] => readdirSync(join(folder, path), { withFileTypes: true }).flatMap((entry) => {
		const name = path + entry.name;
		if (!entry.isDirectory()) return [name];
		return entry.name === "node_modules" ? [] : below(`${name}/`);
	});
	const hash = new Bun.CryptoHasher("sha256");
	for (const name of below("").sort()) {
		const bytes = readFileSync(join(folder, name));
		hash.update(`${name}\0${bytes.length}\0`).update(bytes);
	}
	return hash.digest("hex");
}

/** The folder of the first package from npm that is missing or holds something else, or null when all of this computer's are whole. */
export async function damagedPackage(engine: string, contents: PackageContents, signal?: AbortSignal,
	{ platform, arch }: { readonly platform: string; readonly arch: string } = process): Promise<string | null> {
	for (const one of npmPackages(readFileSync(join(engine, "bun.lock"), "utf8")).filter((each) => belongsOn(each, platform, arch))) {
		// Reading them all takes seconds; a Ctrl+C comes through in between.
		await setImmediate();
		signal?.throwIfAborted();
		const folder = join(engine, one.folder);
		if (!existsSync(folder) || packageContent(folder) !== contents[one.id]) return one.folder;
	}
	return null;
}
