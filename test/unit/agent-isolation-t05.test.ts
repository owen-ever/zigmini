import { join } from "node:path";
import { isolatedContract } from "../fixtures/isolated-contract.ts";

// The guards load a clone of the isolation base engine into the test process, so they run in their own process (bug 715).
isolatedContract(join(import.meta.dir, "agent-isolation-t05.inproc.ts"), 600_000);
