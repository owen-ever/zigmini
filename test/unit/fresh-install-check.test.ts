import { expect, test } from "bun:test";
import * as check from "../../scripts/fresh-install-check.ts";
import { GUARDS } from "./fresh-install-check.guards.ts";

for (const guard of GUARDS) test(`todo 32 guard: ${guard.name}`, () => guard.run({ check }));

test("a usage error exits 2 before anything is created", async () => {
	expect(await check.main(["--cleanup", "../../Users"])).toBe(check.EXIT_USAGE);
	expect(await check.main(["--from-registry"])).toBe(check.EXIT_USAGE);
});

test.if(process.platform === "darwin")("cleanup of a run that left nothing is clean and does nothing", async () => {
	const lines: string[] = [];
	const result = await check.cleanupRun(check.layout("19990101000000"), (line) => lines.push(line));
	expect(result).toEqual({ ok: true, actions: [], problems: [] });
	expect(lines).toEqual([]);
});
