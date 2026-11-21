import { join } from "node:path";
import { isolatedContract } from "../fixtures/isolated-contract.ts";

// The engine contract itself is agent-tool-engine.contract.inproc.ts; it loads a pinned engine clone, so it runs in its own process.
isolatedContract(join(import.meta.dir, "agent-tool-engine.contract.inproc.ts"), 1_800_000);
// Agent isolation todo 2: the managed session's first refusal and policy receiving boundary on the same E1 candidate.
isolatedContract(join(import.meta.dir, "agent-tool-authority-boundary.contract.inproc.ts"), 1_800_000);
// Agent isolation todo 8: webfetch, web redirects, document MCP and MCP resources of a governed session on the same E1 candidate.
isolatedContract(join(import.meta.dir, "agent-tool-network.contract.inproc.ts"), 1_800_000);
