import type { PermissionNotice } from "../../src/consent/consent.ts";

/**
 * How the published gateways 3.1.0-beta and 3.2.0-beta decide whether an update brings another engine, copied from their
 * src/engine/build-id.ts (git blob 5738f378bcae), src/update/target.ts (bb62b0199974) and src/update/request.ts, which are the same in
 * both. They are on users' computers and read the manifest of every later release, so this copy never follows the current code.
 */
function engineRevision(revision: unknown = 1): number {
	if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 1) throw new Error("engine_revision_invalid");
	return revision;
}

function engineBuildId(version: string, revision?: number): string {
	const value = engineRevision(revision);
	return value === 1 ? `${version}-zgw` : `${version}-zgw.${value}`;
}

export function publishedEngineChanged(compatText: string, manifestText: string, current: { readonly engineOmo: string; readonly engineRevision: number }): boolean {
	const pin = JSON.parse(compatText) as { omo: string };
	const engine = { omo: pin.omo, revision: engineRevision(JSON.parse(manifestText).revision) };
	return engineBuildId(engine.omo, engine.revision) !== engineBuildId(current.engineOmo, current.engineRevision);
}

/** The engine each published version pins. */
export const PUBLISHED_ENGINES = {
	"3.1.0-beta": { engineOmo: "5.1.79", engineRevision: 24 },
	"3.2.0-beta": { engineOmo: "5.1.188", engineRevision: 1 },
} as const;

/** The two texts an update reads from the package of a release that pins `manifest`. */
export function releaseOf(manifest: object): { readonly pkg: string; readonly compat: string; readonly manifest: string } {
	const permissionNotice: PermissionNotice = { version: 1, text: "fixture" };
	return { pkg: JSON.stringify({ name: "zigmini", version: "9.0.0", zigmini: { permissionNotice } }), compat: '{"omo":"5.1.188","threadSchema":22}',
		manifest: JSON.stringify({ upstream: { omo: "5.1.188", senpi: "2026.12.23-4" }, ...manifest }) };
}
