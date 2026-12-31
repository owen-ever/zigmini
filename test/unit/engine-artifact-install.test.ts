import { test } from "bun:test";
import * as artifactInstall from "../../src/engine/artifact-install.ts";
import * as installer from "../../src/engine/install.ts";
import { GUARDS } from "./engine-artifact-install.guards.ts";

const onMac = process.platform === "win32" ? test.skip : test;
/** These look at the launcher link, which Bun does not make on Windows. */
const MAC_HOST = new Set([
	"the-artifact-becomes-one-finished-folder-with-a-receipt-and-relative-links",
	"an-install-with-other-packages-another-version-or-a-foreign-launcher-is-never-published",
	"a-damaged-or-foreign-folder-is-refused-and-left-as-it-is",
]);
for (const guard of GUARDS) (MAC_HOST.has(guard.name) ? onMac : test)(`engine artifact installer guard: ${guard.name}`, () => guard.run({ ...installer, ...artifactInstall }), 30_000);
