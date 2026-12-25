import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./voice-mic-web.guards.ts";

// Bug 815: with voice off the page never asks for the microphone. The cases are in voice-mic-web.guards.ts.
const modules = await load("", join(import.meta.dir, "../.."));

for (const guard of GUARDS) test(`mutation surveillance: ${guard.name}`, () => guard.run(modules));
