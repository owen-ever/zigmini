
import { enumerateMutants, runControl, runMutant } from "~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07/test/fixtures/mutation.ts";
import { MUTATION_REGIONS } from "~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07/test/unit/agent-isolation-t07.guards.ts";
const all = enumerateMutants(MUTATION_REGIONS.filter(r => r.anchor.includes("awaitExits")));
const target = all.filter(m => m.before.includes("agent_exec_kqueue"));
const spec = { module: "~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07/test/unit/agent-isolation-t07.guards.ts", guards: ["GUARDS"], only: "T07 stop: when kqueue() fails", copy: ["src", "host/omo-bridge"], timeoutMs: 30000 };
await runControl(target[0], spec);
console.log("CONTROL_PASSED only=" + spec.only);
for (const m of target) { const r = await runMutant(m, spec); console.log("MUTANT " + JSON.stringify({ id: r.id, line: r.line, after: r.after.trim(), killedBy: r.killedBy })); }
