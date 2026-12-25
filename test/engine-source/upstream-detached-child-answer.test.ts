import { test } from "bun:test";
import { GUARDS, load } from "./upstream-detached-child-answer.guards.ts";

const upstream = load();

for (const guard of GUARDS) test(`engine source upstream detached-child-answer: ${guard.name}`, async () => guard.run(await upstream), 30_000);
