# Task 8 - F (failure injection)

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t08 (branch feat/agent-isolation-8a5b5044-w2-t08), HEAD 6f449242eebaec3592f6ec6bb36d8ee80e4301e8; changes uncommitted (the orchestrator commits).
- `git diff --stat` (tracked):
```
 host/omo-bridge/agent-tool-adapters.ts             | 73 +++++++++++++++++++++-
 test/contract/agent-tool-engine.contract.test.ts   |  2 +
 .../agent-isolation-candidate.manifest.json        | 30 ++++++++-
 3 files changed, 101 insertions(+), 4 deletions(-)
```
  New files: host/omo-check/patches/omo-5.1.51-agent-isolation-t08.patch, test/contract/agent-tool-network.contract.inproc.ts, test/unit/agent-isolation-t08.guards.ts, test/unit/agent-isolation-t08.test.ts, test/mutation/agent-isolation-t08.test.ts.
- Candidate engine: ~/.zigmini/omo/5.1.51-zgw.8 (E1 revision 8 verified; candidate omo-5.1.51-agent-isolation-t02.patch, omo-5.1.51-agent-isolation-t03.patch, omo-5.1.51-agent-isolation-t05.patch, omo-5.1.51-agent-isolation-t08.patch; candidate manifest sha256 b92bb9056a89882fb508e2275e0fb25087f272ed93e31602f5e10f5b58362b05); t08 patch sha256 a2fadc415abfecded27c5e21037bcb6bed5fba21ff3c61401694d03ca1392f23.
- sha256 of the final files: {"host/omo-bridge/agent-tool-adapters.ts":"62cc59b168564cec5c062675e177e6a3345fbc908ade569efa54234404d3044a","host/omo-check/patches/omo-5.1.51-agent-isolation-t08.patch":"a2fadc415abfecded27c5e21037bcb6bed5fba21ff3c61401694d03ca1392f23","test/fixtures/agent-isolation-candidate.manifest.json":"b92bb9056a89882fb508e2275e0fb25087f272ed93e31602f5e10f5b58362b05","test/contract/agent-tool-engine.contract.test.ts":"70fb863f6f02f16adbc643ad6708040b6ecee1b3ba604990c573a0a6d140122d","test/contract/agent-tool-network.contract.inproc.ts":"5da1d6af34d1094431fb3d3780669057b90145e4d93a3574ac500e72d9f7690c","test/unit/agent-isolation-t08.guards.ts":"936b043a2c38179aa19f7225acb762a439469c953c7bd8cfe5b284d89cbeee70","test/unit/agent-isolation-t08.test.ts":"738c2e69c7e6554869fb42c2e081fc30502f15e6d2e92c1aa1ad3718358f6061","test/mutation/agent-isolation-t08.test.ts":"a302baf2fd6436d27dffbcd5ad5cf5bffdbb213c511c7c8dff4b88c603e9df30"}
- Logs: .omo/evidence/agent-isolation/8a5b5044/task-8/logs/ (home shown as ~, temp prefix as $TMPDIR). Disk available before every heavy command: 35-39 GiB (each log's second line).
- Network: every request went to fixture servers on 127.0.0.1; the engine's name service was the fixture map (agentNetwork.lookup); no real DNS, no internet, no paid or subscription model (local scripted model only).

| Scenario | Where | Command / log | Exit | Observed |
| --- | --- | --- | --- | --- |
| Forbidden redirect to the gateway (name -> 127.0.0.1 gateway port) | registered session, model call | logs/qa-plan.log (command in H.md) | 0 | tool result `agent_tool_denied: agent_network_protected_address`; fixture gateway calls +0 |
| Private DNS answer (192.168.1.20) | registered session | same | 0 | `agent_network_protected_address` before any connection |
| Origin outside a scoped grant, and the gateway hop under a scoped grant | registered session | same | 0 | `scope_not_granted`; counters refused 4, page requests 2, gateway requests 0 |
| Revoke during the response | registered session (executeTool) and engine guard | same; logs/final-unit-t08-cleanup.log | 0 | policy replaced while the body is held; call ends `agent_tool_denied`; `rest-of-body` never returned |
| Abort while the body is held | registered session and engine guard | same | 0 | call ends with an abort error, no result, no second request |
| Size cap 5 MB (declared and streamed) | registered session (declared) and engine guard (both) | same | 0 | `too large`, no content |
| DNS replacement (first answer public, later answers 10.9.9.9) | engine guard | logs/final-unit-t08-cleanup.log | 0 | 1 lookup, the connection used the checked address (Host swap.fixture.test answered); a later answer was never asked for |
| Mixed answer (public + <redacted-ipv4>), unknown name | engine guard | same | 0 | refused; unknown name fails closed (ENOTFOUND), no request |
| Default ports | engine guard | same | 0 | a URL without a port is checked as 80 / 443 |
| No webfetch / web_search grant | engine guard | same | 0 | `agent_tool_denied`, lookups +0, provider requests +0 |
| Authority without checkResource, malformed resources | engine guard | same | 0 | deny (`agent_authority_resource_unsupported`); policy with `resources: "origin:x"` refused (`agent_policy_grants_invalid`) |
| MCP read of a non-allowed server; list of a named non-allowed server | engine guard and registered session | same | 0 | `agent_tool_denied: scope_not_granted`, readResource calls 0 for that server |
| Provider redirect to the gateway (web_search) | engine guard | same | 0 | result error `agent_network_protected_address`; gateway requests 0 |
| Adapter run guard redirect hops | gateway guard | same | 0 | another origin `scope_not_granted`, mapped loopback `protected_origin`, I/O after the deny 0 |

Release counters: every refused case returned no page body to the caller (contract evidence line AGENT_ISOLATION_T08_EVIDENCE in logs/qa-plan.log: revokeReleased false, abortReleased false, capRefused true). Fixture receipts (servers, processes, external, engineChanged, temp) all 0 in every contract run.
