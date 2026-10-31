import { expect, test } from "bun:test";
import * as ps from "../../src/security/terms.ts";
import { TERM_GUARDS } from "./private-strings.guards.ts";

test("hashTerm preserves the registered synthetic reference digest", () => {
	const term = "zorblax";
	const digest = ps.hashTerm(term);
	expect(digest).toBe("35b3895e822db693b1b4900e15314915170774716bcddd3473d265f00198512b");
});

for (const guard of TERM_GUARDS) test(`security terms guard: ${guard.name}`, () => guard.run({ ps }));
