import { test } from "bun:test";
import * as storage from "../../src/store.ts";
import { GUARDS } from "./agent-collaboration-store.guards.ts";
import { RACES } from "../fixtures/agent-collaboration-store-races.ts";

for (const guard of GUARDS) test(guard.name, () => guard.run({ storage }), 10_000);
for (const race of RACES) test(race.name, () => race.run(storage), 20_000);
