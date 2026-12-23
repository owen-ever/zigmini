import { join } from "node:path";
import { isolatedContract } from "../fixtures/isolated-contract.ts";

// The attachment contract needs the engine with document support (5.1.51-zgw.4), which the engine under test does not have, and loads its
// modules into the test process, so it runs in its own process (bug 715).
isolatedContract(join(import.meta.dir, "attachment-engine.contract.inproc.ts"), 600_000);
