import { join } from "node:path";
import { isolatedContract } from "../fixtures/isolated-contract.ts";

// The engine contract itself is agent-tool-resume.contract.inproc.ts; it loads a pinned engine clone, so it runs in its own process.
isolatedContract(join(import.meta.dir, "agent-tool-resume.contract.inproc.ts"), 1_800_000);
// Agent isolation todo 3: the original input, the held call, its result and the accepted continuation stay one link.
isolatedContract(join(import.meta.dir, "agent-tool-origin.contract.inproc.ts"), 1_800_000);
