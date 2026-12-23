import { test } from "bun:test";
import * as replaceFile from "../../src/runtime/replace-file.ts";
import { GUARDS } from "./replace-file.guards.ts";

for (const check of GUARDS) test(`replace file: ${check.name}`, () => check.run(replaceFile));
