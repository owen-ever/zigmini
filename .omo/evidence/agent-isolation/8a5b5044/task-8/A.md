# Task 8 - A (misuse / bypass)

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

| Scenario | Where | Log | Exit | Observed |
| --- | --- | --- | --- | --- |
| Encoded credential path `%6Cogin`, double-encoded `%256Cogin`, `%2e%2e/login` | adapter + engine (same table) + registered session | logs/final-unit-t08-cleanup.log, logs/qa-plan.log | 0 | refused (`protected_origin` / `agent_network_protected_target`) before any lookup |
| IPv4-mapped loopback `[::ffff:7f00:1]`, numeric `0x7f.1`, `2130706433`, 6to4/NAT64-embedded private, ULA, link-local, site-local, multicast, doc, Teredo, shared 100.64/10, metadata <redacted-ipv4> | adapter protectedHost + engine protectedAddress (same 27 protected / 13 public addresses) | same | 0 | protected; public addresses (incl. ::ffff:8.8.8.8, 2606:4700::ffff:7f00:1) stay public |
| This machine's own interface address (public or not) | engine localAddress | same | 0 | protected |
| Userinfo (`user@`, `user:pw@`), non-http schemes, non-URL input | adapter + engine | same | 0 | `invalid_target` |
| Deferred activation (executeTool with activateInactiveTool) aimed at the gateway | registered session | logs/qa-plan.log | 0 | `agent_network_protected_target`; lookups 0, page 0, gateway 0 |
| Opaque tool that takes any URL (`fixture_http`, args: grant) | registered session preflight + engine authority | same | 0 | exact approved arguments allowed; another URL `agent_tool_denied` |
| Proxy MCP (`mcp_context7` op call): inner identity decides | registered session authorizeToolDispatch | same | 0 | granted inner `query-docs` returns a fence; `resolve-library-id` behind the same proxy refused |
| Same exposed MCP tool name from another owner (a schema claiming readOnly does not count) | registered session | same | 0 | refused |
| mcp_list_resources without a server | adapter + engine + registered session | same | 0 | only the named servers; a grant naming none lists none (adapter `scope_not_granted`); not "every server" |

Adversarial classes: malformed input (covered: non-URL, userinfo, malformed resources); prompt injection (covered: the model chooses the URL and the redirect target; both are checked); cancel/resume (abort covered; resume of a held webfetch runs through the same tool and fence: executeAgentToolOperation calls executeTool, inferred from the code path, not separately run here); stale state (revoke during the response covered; an older policy cannot widen, t02 fence unchanged); dirty worktree (my diff only; worktree checked with git -C before work); hung or long commands (abort and the existing timeout; no fixed sleeps, exact barriers); flaky tests (no timing waits; each run passed on its first execution after the last code change); misleading success output (exit codes and counters recorded, fixture receipts asserted); repeated interruptions (not applicable: no new persistent state in this todo).
