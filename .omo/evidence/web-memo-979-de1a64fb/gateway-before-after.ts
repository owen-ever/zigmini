// Bug 979 (work de1a64fb): the late read of the web's memo against a real gateway in a home of its own, with web/memo.js as it
// was (BASE) and as it is in this tree, and which order guards the older code fails. Run: bun run heavy test --clean-env -- bun .omo/evidence/web-memo-979-de1a64fb/gateway-before-after.ts
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXPECTED, lateRead } from "../../../test/contract/memo-late-read.harness.ts";
import { loadMemo } from "../../../test/fixtures/memo-page.ts";
import { GUARDS } from "../../../test/unit/memo-order-web.guards.ts";

const BASE = "74ef15784";
const root = join(import.meta.dir, "../../..");
const old = mkdtempSync(join(tmpdir(), "zgw-memo-979-old-"));
// The harness gives the gateway a temporary home and a free port; the other two are kept apart here.
process.env.ZIGMINI_LAUNCHD_PREFIX = "com.zigmini-memo979";
process.env.BUN_INSTALL = join(old, "bun");
try {
	mkdirSync(join(old, "web"));
	cpSync(join(root, "web/i18n.js"), join(old, "web/i18n.js"));
	cpSync(join(root, "web/i18n"), join(old, "web/i18n"), { recursive: true });
	writeFileSync(join(old, "web/memo.js"), await Bun.$`git show ${BASE}:web/memo.js`.cwd(root).text());
	for (const [name, tree] of [[`web/memo.js of ${BASE}`, old], ["web/memo.js of this tree", root]] as const) {
		const modules = await loadMemo(tree);
		const seen = await lateRead(modules);
		const failed: string[] = [];
		for (const guard of GUARDS) {
			try { await guard.run(modules); } catch { failed.push(guard.name); }
		}
		console.log(JSON.stringify({ code: name, ...seen, asExpected: Bun.deepEquals(seen, EXPECTED), guards: `${GUARDS.length - failed.length} of ${GUARDS.length} pass`, failed }, null, 2));
	}
} finally {
	rmSync(old, { recursive: true, force: true });
}
