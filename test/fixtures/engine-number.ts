import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** What a manifest says about the number and the content of its engine. */
export interface EngineManifest {
	readonly upstream: { readonly omo: string };
	readonly version?: string;
	readonly revision?: number;
	readonly artifact?: { readonly sha256: string };
}
/** The manifests of one state of the repository, by file name. */
export type Manifests = Readonly<Record<string, EngineManifest>>;

const FOLDER = "host/omo-check/patches";
const isManifest = (name: string): boolean => name.endsWith("-gateway-port.manifest.json");

/**
 * Bug 839: the engines of `tree` that took the number of an engine in `dev` with other content. An installation compares numbers only,
 * so it would keep the old engine and call the update done. A version is one name for all OMO versions, a revision counts within its own.
 */
export function reusedNumbers(dev: Manifests, tree: Manifests): string[] {
	const problems: string[] = [];
	const revision = (engine: EngineManifest) => engine.revision ?? 1;
	const text = (engine: EngineManifest) => `version ${engine.version ?? "none"}, revision ${revision(engine)}, sha256 ${engine.artifact?.sha256 ?? "none"}`;
	for (const [file, now] of Object.entries(tree)) {
		for (const before of Object.values(dev)) {
			const sameVersion = now.version === before.version;
			if (sameVersion && now.artifact?.sha256 === before.artifact?.sha256) continue;
			const sameRevision = now.upstream.omo === before.upstream.omo && revision(now) === revision(before);
			if (!sameRevision && (!sameVersion || now.version === undefined)) continue;
			problems.push(`${file}: the engine (${text(now)}) has a number of another engine that is already in dev (${text(before)}). `
				+ "Raise the version and the revision, and build it again (\"Versions\" in the readme of host/omo-check/source).");
		}
	}
	return problems;
}

/** Runs git without the settings of the computer; only the exit codes in `accepted` are an answer, any other one is an error. */
function git(root: string, args: readonly string[], accepted: readonly number[] = [0]): { readonly code: number; readonly out: string } {
	const run = Bun.spawnSync(["git", "-C", root, ...args], { stdin: "ignore",
		env: { PATH: process.env.PATH, HOME: process.env.HOME, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
	if (!accepted.includes(run.exitCode)) throw new Error(`engine_number_git_failed:${args[0]}:${run.exitCode}:${run.stderr.toString().trim()}`);
	return { code: run.exitCode, out: run.stdout.toString().trim() };
}

export function manifestsAt(root: string, commit: string): Manifests {
	const names = git(root, ["ls-tree", "--full-tree", "--name-only", `${commit}:${FOLDER}`]).out.split("\n").filter(isManifest);
	return Object.fromEntries(names.map((name) => [name, JSON.parse(git(root, ["show", `${commit}:${FOLDER}/${name}`]).out) as EngineManifest]));
}

/**
 * The manifests dev had when this branch last took it in. A checkout without origin/dev (the one commit CI fetches) has only HEAD to
 * compare with, which still shows a change that is not committed.
 */
export function devManifests(root: string): Manifests {
	const { code } = git(root, ["rev-parse", "--verify", "--quiet", "origin/dev^{commit}"], [0, 1]);
	return manifestsAt(root, code === 0 ? git(root, ["merge-base", "HEAD", "origin/dev"]).out : "HEAD");
}

export function treeManifests(root: string): Manifests {
	return Object.fromEntries(readdirSync(join(root, FOLDER)).filter(isManifest)
		.map((name) => [name, JSON.parse(readFileSync(join(root, FOLDER, name), "utf8")) as EngineManifest]));
}
