import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as text from "../../src/server-text.ts";
import { GUARDS } from "./server-text.guards.ts";

for (const guard of GUARDS) test(`server text guard: ${guard.name}`, () => guard.run({ text }));

test("the gateway reads the saved UI language for server text before it serves anything", () => {
	const main = readFileSync(join(import.meta.dir, "../../src/main.ts"), "utf8");
	const at = main.indexOf("setServerLanguage(() => readUiLanguage(runtimeHome()));");
	expect(at).toBeGreaterThan(0);
	expect(at).toBeLessThan(main.indexOf("Bun.serve<Conn>("));
});
