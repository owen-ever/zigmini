import { afterAll, describe, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildEngineClone } from "../fixtures/agent-tool-engine.ts";
import { GUARDS, loadModules } from "./required-question-resume.guards.ts";

const temp = mkdtempSync(join(tmpdir(), "zgw-question-resume-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));
const modules = await loadModules(join(buildEngineClone(temp), "node_modules/@code-yeongyu/senpi/dist"));

describe("bug 32/69 ask-user resume guards", () => {
	for (const guard of GUARDS) test(guard.name, () => guard.run(modules));
});
