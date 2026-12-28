/**
 * Every name of an engine is made here. An engine zigmini builds has a semantic version of its own (operator decision, 2026-12-25):
 * a bug fix raises PATCH, a feature raises MINOR, and no number follows "beta". The OMO release below it is separate information
 * (`upstream` in engine.json). The engines up to 5.1.188-zgw.1 have no version: they keep the names they were published with, the
 * OMO version and a revision, because they are installed on users' computers and a rollback goes back to them.
 *
 * Compare these names for equality only: 0.0.1-beta is newer than 5.1.188-zgw, and no order of the names says so.
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

/** The engine file and the npm package that carries it are named after this (the operator's choice, not upstream's name). */
export const ENGINE_NAME = "zigmini-engine";

export interface EngineVersions { readonly omo: string; readonly senpi: string }

/** What an engine manifest says about the name of its engine. */
export interface EngineBuild {
	readonly version?: string;
	/**
	 * Beside a version it names nothing, but a manifest still needs one that no published engine of the same OMO version has: gateways
	 * up to 3.2.0-beta read only this number. They refuse an update when it is not a positive integer, and leave the engine out when it
	 * is the one they have (test/unit/engine-revision.test.ts keeps the list).
	 */
	readonly revision?: number;
}

/** An omitted patch revision identifies the original, already published build. */
export function engineRevision(revision: unknown = 1): number {
	if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) throw new Error("engine_revision_invalid");
	return revision;
}

/** The checked name fields of a manifest or an engine.json. */
export function engineBuild({ version, revision }: { readonly version?: unknown; readonly revision?: unknown }): EngineBuild {
	if (version === undefined) return { revision: engineRevision(revision) };
	if (typeof version !== "string" || !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}(?:-beta)?$/.test(version)) throw new Error("engine_own_version_invalid");
	return { version, revision: engineRevision(revision) };
}

/** The folder of the engine below omo/. */
export function engineBuildId(omo: string, build?: EngineBuild | null): string {
	const { version, revision } = engineBuild(build ?? {});
	if (version !== undefined) return version;
	return revision === 1 ? `${omo}-zgw` : `${omo}-zgw.${revision}`;
}

/** The engine file of a folder name. */
export function engineFile(id: string): string {
	return `${ENGINE_NAME}-${id}.tar.gz`;
}

/**
 * The versions of the packages inside the file. They are upstream's and the engine compares them itself, by the numbers in front, so
 * ours comes behind: `5.1.188-zigmini.0.0.1-beta` and `2026.12.23-4.zigmini.0.0.1-beta` (`5.1.188-zgw.1` and `2026.12.23-4.zgw.1` before).
 * A senpi release without a counter is the first of its day, which senpi's own check reads as `-1`.
 */
export function engineVersions(upstream: EngineVersions, build: EngineBuild): EngineVersions {
	const { version, revision } = engineBuild(build);
	const own = version === undefined ? `zgw.${revision}` : `zigmini.${version}`;
	return {
		omo: upstream.omo.includes("-") ? `${upstream.omo}.${own}` : `${upstream.omo}-${own}`,
		senpi: `${upstream.senpi.includes("-") ? upstream.senpi : `${upstream.senpi}-1`}.${own}`,
	};
}

/** The version of the npm package that carries the engine file; the release tag is ENGINE_NAME and this. */
export function engineRelease(upstream: EngineVersions, build: EngineBuild): string {
	return build.version ?? engineVersions(upstream, build).omo;
}

/**
 * The OMO release an installed engine is based on, for every question about a newer OMO. An engine zigmini built says it in engine.json;
 * an older one and an engine of npm have it in the folder name. Null when neither tells it.
 */
export function engineOmo(folder: string): string | null {
	const info = join(folder, "engine.json");
	if (existsSync(info)) {
		const omo = (JSON.parse(readFileSync(info, "utf8")) as { readonly upstream?: { readonly omo?: unknown } }).upstream?.omo;
		return typeof omo === "string" ? omo : null;
	}
	return /^(\d+\.\d+\.\d+)(?:-zgw(?:\.[1-9]\d*)?)?$/.exec(basename(folder))?.[1] ?? null;
}
