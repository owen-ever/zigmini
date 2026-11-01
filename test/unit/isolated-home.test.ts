import { expect, test } from "bun:test";
import * as isolated from "../fixtures/isolated-home.ts";
import { GUARDS } from "./isolated-home.guards.ts";

for (const guard of GUARDS) test(`bug 255 guard: ${guard.name}`, () => guard.run(isolated));

test("bug 255: the bun test preload refuses a gateway child on the account's real home before it starts", () => {
	expect(() => Bun.spawn(["bun", "src/main.ts"], { env: { PATH: process.env.PATH ?? "/usr/bin:/bin" } }))
		.toThrow(/^test_production_home: src\/main\.ts would run on ~\/\.zigmini;/);
	expect(() => Bun.spawnSync(["bun", "host/omo-bridge/bridge.ts"], { env: { PATH: process.env.PATH ?? "/usr/bin:/bin" } }))
		.toThrow(/^test_production_home: host\/omo-bridge\/bridge\.ts would run on ~\/\.zigmini;/);
});
