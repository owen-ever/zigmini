import { test } from "bun:test";
import * as build from "../../host/omo-check/source/build.ts";
import * as commands from "../../host/omo-check/source/skill-commands.ts";
import { GUARDS } from "./skill-commands.guards.ts";

for (const guard of GUARDS) test(`skill commands: ${guard.name}`, async () => guard.run({ commands, build }));
