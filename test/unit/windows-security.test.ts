import { test } from "bun:test";
import * as files from "../../src/runtime/replace-file.ts";
import * as baseline from "../../src/security/baseline.ts";
import * as guard from "../../src/security/git-guard.ts";
import * as terms from "../../src/security/terms.ts";
import { GUARDS } from "./windows-security.guards.ts";

const onMac = process.platform === "win32" ? test.skip : test;
/** These also check the Mac side, which needs a Mac's own links, file modes or path separators, so they run on a Mac only. */
const MAC_HOST = new Set([
	"a-windows-baseline-needs-a-regular-file-not-a-posix-mode-and-a-mac-keeps-0600",
	"a-windows-baseline-export-finds-its-folder-with-either-separator",
	"a-windows-repository-hook-runs-through-its-sh-and-another-kind-is-refused-with-a-message",
	"a-stalled-scan-ends-also-when-taskkill-fails",
]);
for (const check of GUARDS) (MAC_HOST.has(check.name) ? onMac : test)(`windows security: ${check.name}`, () => check.run({ baseline, files, guard, terms }), 20_000);
