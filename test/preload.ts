import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach } from "bun:test";
import { guardSpawn } from "./fixtures/isolated-home.ts";
import { engineCheck, packageOf } from "./fixtures/one-engine.ts";
import { PRODUCTION_INSTALL_ENV } from "./fixtures/production-env.ts";
import { useTestCompileCache } from "./fixtures/test-compile-cache.ts";

// Loaded by bunfig.toml before every `bun test` file. Bug 255: a test that would start a gateway or a bridge on the
// installed gateway's home (~/.zigmini or the legacy home) fails before the child starts.
Object.assign(Bun, { spawn: guardSpawn(Bun.spawn), spawnSync: guardSpawn(Bun.spawnSync) });
// Bug 715: only the engine under test registers its modules in a suite run; a file of isolatedContract brings its own engine.
const enginePackage = process.env.ZGW_ISOLATED_CONTRACT ? null : packageOf(process.env.ZGW_OMO_BIN);
if (enginePackage !== null) afterEach(engineCheck(enginePackage, (specifier) => import(specifier)));
// Bugs 306/309: no test child inherits the installed gateway's slot and file variables from a work session.
for (const key of PRODUCTION_INSTALL_ENV) delete process.env[key];
// Bug 756: extension code that a test runs in this process has the real home, whose default is the installed gateway (gateway-url.ts).
// Nothing listens on port 9; a test that needs a gateway names its own.
process.env.ZGW_PORT = "9";
// Bug 450: product code under test moves to the Trash through src/housekeeping/trash.ts; its test seam ZGW_TRASH_BIN
// refuses here, so a test can never fill the operator's Trash. Tests remove their own temp folders (owned-temp.ts).
process.env.ZGW_TRASH_BIN = join(import.meta.dir, "fixtures/refuse-real-trash.sh");
// Bug 451: the children of this test process write Bun's compile cache into a folder removed after its last test.
// Bug 572: the removal hook gets its own time limit (REMOVAL_LIMIT_MS); a preload hook otherwise has Bun's 5 s default.
useTestCompileCache(afterAll);
// Todo 20 (verifier V3-1): the product's Tailscale lookup stays inside ZGW_TAILSCALE_ROOT; this empty folder gives it nothing, so no test
// runs this Mac's real tailscale CLI. guardSpawn hands it to every child, whatever env the test builds; a nested test run keeps its parent's.
if (!process.env.ZGW_TAILSCALE_ROOT) {
	const noTailscale = mkdtempSync(join(tmpdir(), "zgw-test-no-tailscale-"));
	process.env.ZGW_TAILSCALE_ROOT = noTailscale;
	afterAll(() => rmSync(noTailscale, { recursive: true, force: true }));
}
