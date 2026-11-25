import { test } from "bun:test";
import { GUARDS, load } from "./question-input-split-web.guards.ts";

const modules = await load("");
for (const guard of GUARDS) {
	test(`guard: ${guard.name}`, () => guard.run(modules));
}
