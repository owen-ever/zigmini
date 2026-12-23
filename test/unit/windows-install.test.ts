import { expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as link from "../../src/runtime/engine-link.ts";
import * as installer from "../../src/engine/install.ts";
import * as moveFolder from "../../src/runtime/move-folder.ts";
import * as handoff from "../../src/update/handoff.ts";
import * as omoVersion from "../../src/housekeeping/collectors/omo-version.ts";
import * as gc from "../../host/omo-bridge/rpc-host-gc.ts";
import { unsupportedFeature } from "../../src/runtime/platform.ts";
import { say } from "../../src/server-text.ts";
import { GUARDS } from "./windows-install.guards.ts";

const onMac = process.platform === "win32" ? test.skip : test;
/** These also check the Mac side, which needs a Mac's own links, file modes or path separators, so they run on a Mac only. */
const MAC_HOST = new Set([
	"mac-link-keeps-the-raw-value-and-switches-by-rename",
	"windows-candidate-starts-from-omo-js-and-refuses-an-escape",
	"mac-candidate-starts-from-the-bin-link",
	"windows-build-gets-a-senpi-cmd-when-new-and-when-reused",
	"mac-build-gets-no-senpi-cmd",
]);
for (const guard of GUARDS) (MAC_HOST.has(guard.name) ? onMac : test)(`windows install: ${guard.name}`, () => guard.run({ ...link, ...installer, ...moveFolder, ...handoff, ...omoVersion }));

test("windows install: the RPC daemon cleanup says it is not supported on Windows instead of running ps", async () => {
	const printed = spyOn(console, "error").mockImplementation(() => {});
	try {
		expect(await gc.main(["list", "--json"], "win32")).toBe(1);
		expect(printed.mock.calls).toEqual([[say(unsupportedFeature("doctor", "win32")!)]]);
	} finally { printed.mockRestore(); }
});

onMac("windows install: the RPC daemon cleanup reads a junction as its version and a Mac link as before", () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-win-gc-")));
	try {
		mkdirSync(join(root, "5.1-zgw"));
		symlinkSync(join(root, "5.1-zgw"), join(root, "current"));
		expect(gc.currentVersion(root, "win32")).toBe("5.1-zgw");
		rmSync(join(root, "current"));
		symlinkSync("5.1-zgw", join(root, "current"));
		expect(gc.currentVersion(root, "darwin")).toBe("5.1-zgw");
		rmSync(join(root, "current"));
		expect(gc.currentVersion(root, "darwin")).toBeNull();
	} finally { rmSync(root, { recursive: true, force: true }); }
});
