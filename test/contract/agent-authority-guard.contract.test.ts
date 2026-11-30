import { join } from "node:path";
import { isolatedContract } from "../fixtures/isolated-contract.ts";

// The guard contract loads a pinned engine clone (agent-authority-guard.contract.inproc.ts), so it runs in its own process.
isolatedContract(join(import.meta.dir, "agent-authority-guard.contract.inproc.ts"), 600_000);
