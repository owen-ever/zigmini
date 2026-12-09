// Agent isolation todo 6 (QA-T06-A): one registered fixture in its own process whose model asks the engine to read ~/.zigmini.
// Started by a guarded test process, it inherits that process's home guard: the kernel must kill it at the read. It prints a line
// before the turn and one after it; the parent requires the first, the kill, and never the second.
import { startAgentToolEngine } from "./agent-tool-engine.ts";

const prefix = process.argv[2];
if (!prefix) throw new Error("home_child_prefix_required");
const h = await startAgentToolEngine(prefix, { registered: { agentId: "agent-t06-home", convId: "conv-t06-home" } });
console.log(`AGENT_TOOL_HOME_CHILD_TURN ${JSON.stringify({ root: h.temp.split("/").at(-1) })}`);
await h.turn(`CALL read ${JSON.stringify({ path: "~/.zigmini" })}`, "t06-home-read");
console.log("AGENT_TOOL_HOME_CHILD_SURVIVED");
await h.dispose(null);
