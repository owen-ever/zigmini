import { existsSync } from "node:fs";
import { join } from "node:path";

export const LICENSE_RECEIPT = "omo/LICENSE-ACCEPTED.json";

/** Where the package of a version keeps the text of its engine license. Only src/engine/ names the engine's packages. */
export const PACKED_LICENSE = "package/src/engine/omo-ai-LICENSE.md";

/**
 * Whether the user has accepted an engine license before. Where the shipped text is not accepted, this tells a changed text from a first
 * consent. It is not in install.ts because of src/cli/setup.ts: the gateway loads that file when it first needs it, which can be after an
 * update has replaced the package, and install.ts in its memory is then still the old version's, without a name that is new (bug 970).
 */
export function hasLicenseReceipt(home: string): boolean {
	return existsSync(join(home, LICENSE_RECEIPT));
}
