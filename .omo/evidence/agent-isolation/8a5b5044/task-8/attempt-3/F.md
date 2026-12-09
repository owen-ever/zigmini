# Task 8 attempt 3 - F (failure injection)

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t08, branch feat/agent-isolation-8a5b5044-w2-t08, HEAD 6f449242eebaec3592f6ec6bb36d8ee80e4301e8 (all lane changes uncommitted).
- Engine: E1 ~/.zigmini/omo/5.1.51-zgw.8 (read only; baseline revision 8 verified by the fixture). Candidate = t02, t03, t05, t08 through test/fixtures/agent-isolation-candidate.manifest.json (sha256 690bc0203bad9d7fce406c2f8ae13034899819a11950652c466da8818cad2fe5); t08 patch sha256 aa78f0dfaf6d9b2a4a3d43d053e6127318a7b8ecb3d5e57f244e2571c6dc7dd1; patched dispatch.js bcee569cd0f7c5b9323dc5e80beb622c46e047a3df49d3b15b9a44b3ebc2f444, resources.js 85a0ea7fda6a59b379f2e0e8befbe405836ab5f9d80f0055a086f59d09ec9927 (other t08 files unchanged from attempt 2).
- src/engine/compat.json, host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json, test/fixtures/agent-isolation-baseline.manifest.json: (no diff). ~/.zigmini/omo untouched.
- Env prefix of every run: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8"`, then `bun run heavy <test|mutation> -- ...`, foreground, from the worktree root. Logs: attempt-3/logs/<name>.log (home paths written as ~).
- git diff --stat (tracked files):
```
 .../agent-isolation/8a5b5044/qa-index.json         | 306 +++++++++++++++++++++
 host/omo-bridge/agent-tool-adapters.ts             | 121 +++++++-
 src/agent/tool-delivery.ts                         |  12 +-
 test/contract/agent-tool-engine.contract.test.ts   |   2 +
 .../agent-isolation-candidate.manifest.json        |  32 ++-
 test/fixtures/agent-tool-engine.ts                 |   8 +-
 test/unit/agent-tool-resume.guards.ts              |   6 +-
 7 files changed, 472 insertions(+), 15 deletions(-)
```

## Confirmed by runs (final code: final-t08-adapters-units, plan-qa-final)
| Injection | Grant | Observed |
| --- | --- | --- |
| Redirect to the gateway name | webfetch naming no origin | agent_network_protected_address at that hop; gateway requests 0 (engine guard, registered contract) |
| Redirect to a loopback literal, direct gateway name, direct 127.0.0.1 | webfetch naming no origin | agent_network_protected_target / _address before any connection; gateway 0 |
| DNS answer 192.168.1.20 | webfetch naming no origin | agent_network_protected_address, 0 requests |
| Credential path %6Cogin | webfetch naming no origin | agent_network_protected_target, 0 lookups |
| Redirect to another public origin | webfetch naming one origin | agent_tool_denied: scope_not_granted at that hop (named grants still restrict) |
| web_search provider redirect to the gateway | web_search naming no provider | agent_network_protected_address in the result details; gateway 0 |
| web_search grant naming another provider | provider:other/web_search | scope_not_granted; provider never asked |
| Revoke during the response, abort, 5 MB cap | webfetch naming an origin | unchanged from attempts 1-2; still green |
| Other MCP server read / list | read grant naming nothing + context7 tool grant | private refused, never read; list shows context7 only |
| Read grant naming nothing, no MCP tool grant | mcp_read_resource only | every server refused; mention not expanded |
| Malformed MCP identities | operation ["", "q"], ["docs","q","extra"], ["docs"], owner contradicting operation | names no server (deny) |
| Gateway: revoked, other-epoch, other-incarnation, other-agent MCP tool grants | adapter | not counted as allowed servers |

Unchanged send-time checks (attempts 1-2): initial URL, every redirect, DNS answer bound to the pinned connection, automatic redirects off, size cap, revoke before release, CLI/main/work untouched (ungoverned guards green).
