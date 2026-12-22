// Bug 678 "before" run (work 3ce20281): the behavior guards of test/unit/engine-5179-extra-usage-release.guards.ts on the
// engine without the extra-usage-release patch. agent-session.js is the revision 21 replay (every patch before this one);
// the five subscription-limits files are the stock 5.1.79 files of the built contract engine. Prints one line per guard.
// Usage (repository root, contract engine built): bun .omo/evidence/bug678-account-block-3ce20281/guards-before.ts
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { omoUnderTest } from "../../../test/fixtures/contract-engine.ts";
import { BEHAVIOR_GUARDS, modulesOf } from "../../../test/unit/engine-5179-extra-usage-release.guards.ts";
import { patchedEngine, PIN, SENPI } from "../../../test/unit/engine-5179-patched.ts";

const root = join(import.meta.dir, "../../..");
const previous = await patchedEngine(join(root, "src"), root, `host/omo-check/patches/omo-${PIN.omo}-fallback-restore.patch`);
const stock = join(dirname(dirname(dirname(dirname(omoUnderTest())))), PIN.omo, "node_modules");
const texts = new Map(previous.texts);
for (const name of ["usage-endpoints.js", "usage-poller.js", "usage-cache.js", "limit-store.js", "usage-capacity.js"]) {
	const path = `${SENPI}/core/subscription-limits/${name}`;
	if (texts.has(path)) throw new Error(`before_run_already_patched:${path}`);
	texts.set(path, readFileSync(join(stock, path), "utf8"));
}
const modules = await modulesOf({ ...previous, texts, integrity: () => {} });
let failed = 0;
for (const guard of BEHAVIOR_GUARDS) {
	try {
		await guard.run(modules);
		console.log(`PASS ${guard.name}`);
	} catch (error) {
		failed += 1;
		const message = error instanceof Error ? error.message.split("\n")[0] : String(error);
		console.log(`FAIL ${guard.name} :: ${message}`);
	}
}
console.log(`BEFORE_RESULT failed=${failed} of=${BEHAVIOR_GUARDS.length}`);
