/** An omitted patch revision identifies the original, already published build. */
export function engineRevision(revision: unknown = 1): number {
	if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) throw new Error("engine_revision_invalid");
	return revision;
}

export function engineBuildId(version: string, revision?: number): string {
	const value = engineRevision(revision);
	return value === 1 ? `${version}-zgw` : `${version}-zgw.${value}`;
}
