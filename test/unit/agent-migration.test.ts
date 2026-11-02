import { test } from "bun:test";
import { GUARDS, load } from "./agent-migration.guards.ts";

for (const guard of GUARDS) test(`agent migration guard: ${guard.name}`, async () => {
	await guard.run(await load(new URL("../../src", import.meta.url).pathname));
});
