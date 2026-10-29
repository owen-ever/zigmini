import { test } from "bun:test";
import * as publish from "../../scripts/release-publish.ts";
import { GUARDS } from "./release-publish.guards.ts";

for (const guard of GUARDS) test(`bug 222: ${guard.name}`, () => guard.run(publish), 30_000);
