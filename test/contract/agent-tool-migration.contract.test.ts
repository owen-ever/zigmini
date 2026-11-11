import { join } from "node:path";
import { isolatedContract } from "../fixtures/isolated-contract.ts";

// The engine contract itself is agent-tool-migration.contract.inproc.ts; it loads a pinned engine clone, so it runs in its own process.
isolatedContract(join(import.meta.dir, "agent-tool-migration.contract.inproc.ts"), 1_800_000);
