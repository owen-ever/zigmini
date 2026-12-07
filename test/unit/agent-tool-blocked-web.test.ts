import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./agent-tool-blocked-web.guards.ts";

const app = await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."));

for (const guard of GUARDS) {
	test(`agent tool blocked web guard: ${guard.name}`, async () => {
		await guard.run(app);
	});
}
