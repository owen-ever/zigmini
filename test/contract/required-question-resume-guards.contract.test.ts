import { describe, test } from "bun:test";
import { askUserDir, GUARDS, loadModules } from "./required-question-resume.guards.ts";
import { omoUnderTest } from "./harness.ts";

const modules = await loadModules(askUserDir(omoUnderTest()));

describe("bug 32/69 ask-user resume guards (mutation guards)", () => {
	for (const guard of GUARDS) test(guard.name, () => guard.run(modules));
});
