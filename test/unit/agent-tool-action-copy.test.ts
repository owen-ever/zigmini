import { test } from "bun:test";
import { join } from "node:path";
import { GUARDS, load } from "./agent-tool-copy.guards.ts";

// C8 shipped copy: the Android action card and tool error words are exactly the web's en/ko wording.
const ROOT = join(import.meta.dir, "../..");
const modules = await load(join(ROOT, "src"), ROOT);
for (const guard of GUARDS) test(guard.name, () => guard.run(modules));
