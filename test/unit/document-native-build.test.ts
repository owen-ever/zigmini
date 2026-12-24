import { test } from "bun:test";
import { GUARDS, NATIVE_SUPPORTED, ROOT } from "./document-native-build.guards.ts";

for (const guard of GUARDS) test.skipIf(!NATIVE_SUPPORTED)(guard.name, () => guard.run(ROOT), 60_000);
