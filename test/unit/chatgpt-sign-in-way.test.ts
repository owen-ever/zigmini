import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Mutant, runMutant } from "../fixtures/mutation.ts";
import { GUARDS, load, NEWER_WAY_GUARDS, SWITCH } from "./chatgpt-sign-in-way.guards.ts";

const SRC = join(import.meta.dir, "../../src");

for (const guard of GUARDS) test(`improvement 1061: ${guard.name}`, async () => {
	await guard.run(await load(SRC));
});

test("improvement 1061: the one line with the switch brings the newer way back everywhere", async () => {
	const modules = await load(SRC);
	for (const guard of NEWER_WAY_GUARDS) expect((async () => guard.run(modules))(), `while it is off: ${guard.name}`).rejects.toThrow();
	const line = readFileSync(join(SRC, "..", SWITCH.file), "utf8").split("\n").indexOf(SWITCH.off) + 1;
	const on: Mutant = { id: "the newer way is on", file: SWITCH.file, line, operator: "switch", before: SWITCH.off, after: SWITCH.on };
	const { killedBy } = await runMutant(on, { module: join(import.meta.dir, "chatgpt-sign-in-way.guards.ts"), guards: ["NEWER_WAY_GUARDS"], timeoutMs: 30_000 });
	expect(killedBy).toBeNull();
}, 60_000);
