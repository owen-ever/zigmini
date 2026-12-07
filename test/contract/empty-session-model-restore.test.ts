import { join } from "node:path";
import { isolatedContract } from "../fixtures/isolated-contract.ts";

// A pinned engine clone must not inherit the module graph of the attachment engine contract.
isolatedContract(join(import.meta.dir, "empty-session-model-restore.inproc.ts"), 240_000);
