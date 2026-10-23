import { test } from "bun:test";
import * as check from "../../src/security-check.ts";
import * as storage from "../../src/store.ts";
import * as allow from "../../src/security-allow.ts";
import * as decisions from "../../src/decisions.ts";
import { GUARDS } from "./security-check.backend.guards.ts";
import { backendCases } from "./security-check.backend-cases.ts";

const modules = { check, storage, allow, decisions };
for (const guard of GUARDS) test(`security inbox mutation guard: ${guard.name}`, () => guard.run(modules));
for (const entry of backendCases(modules)) test(entry.name, entry.run);
