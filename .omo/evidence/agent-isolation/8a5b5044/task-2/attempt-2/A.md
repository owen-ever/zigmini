# QA-T02-A (attempt 2): main/work native, binding bypasses, reopen, capability gate

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1, branch feat/agent-isolation-8a5b5044-w1, HEAD e41b12c3e20e893d1c1b18602f8f5f784962f3b4 (todo 1 commit); todo 2 changes uncommitted.
- `git -C <wt> diff --stat` at evidence time:
```
 .../agent-isolation/8a5b5044/qa-index.json         | 288 +++++++++++++++++++++
 host/omo-bridge/agent-control.ts                   |  99 +++++--
 src/agent/tool-delivery.ts                         | 160 ++++++++++--
 src/agent/tool-permissions.ts                      |  99 ++++++-
 src/hub.ts                                         |  66 +++--
 .../agent-tool-aside-hold.contract.test.ts         |   2 +-
 test/contract/agent-tool-engine.contract.test.ts   |   2 +
 .../contract/agent-tool-isolation.contract.test.ts |   2 +-
 .../agent-tool-migration.contract.inproc.ts        |   2 +-
 test/contract/agent-tool-resume.contract.inproc.ts |   2 +-
 test/fixtures/agent-session.ts                     |   3 +-
 test/fixtures/agent-tool-engine.ts                 | 139 +++++++---
 test/unit/agent-tool-request.test.ts               |   8 +
 test/unit/agent-tool-resume.guards.ts              |   4 +-
 14 files changed, 771 insertions(+), 105 deletions(-)
```
  plus untracked: host/omo-check/patches/omo-5.1.51-agent-isolation-t02.patch, test/contract/agent-tool-authority-boundary.contract.inproc.ts, test/fixtures/agent-isolation-baseline.manifest.json, test/fixtures/agent-isolation-candidate.manifest.json, test/mutation/agent-isolation-t02.test.ts, test/unit/agent-isolation-t02.guards.ts.
- Candidate engine: E1 source ~/.zigmini/omo/5.1.51-zgw.8 (read only), baseline manifest sha256 19911ca33b9c6aa3c749b5ebf8bf30a81e165ca3b321d779c2adeaf642b81eb0, candidate manifest sha256 0cd7d94c3c9c5292a75c89d1281d9586bd38f56231555f6b9d9d8c2082d0aad7, t02 patch sha256 d5aae0f9730257c43b52ad241fb9f4c14a0d854f349680e7c918cb1727428d66.
- Model: local scripted HTTP fixture only (no paid or subscription model).
- Logs: attempt-2/logs/*.log (home written as ~).

## Command
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/contract/agent-tool-engine.contract.test.ts test/unit/agent-tool-request.test.ts` - exit 0 (logs/qa-final.log).

## Observed
- main/work: a session opened without zgw_tool_binding has no external authority; the full-access write runs (I/O 1). Hub sends zgw_tool_binding only for agent conversations when agentTools is configured.
- Binding bypasses refused with rev3 deny kept and write I/O 0: another durable session (agent_policy_session_mismatch), another open without rebind, another lifecycle epoch, another gateway generation (agent_policy_binding_mismatch), no binding (agent_policy_binding_required), another agent / conversation / role even as rebind (agent_policy_binding_mismatch), activate naming another open (agent_policy_activate_mismatch).
- Engine restart without host context: the session file's marker keeps it managed (pending-deny); an unbound policy is refused (binding_required); only this agent's rebind plus activate opens it (write I/O 1).
- Capability gate (fail closed, HUB_GUARDS): protocolInfo null, without capabilities, with capabilities as a string or an object, or as a list without agent_tool_authority_binding: the Hub refuses the agent session before open_session (0 open_session calls) and publishes agent_authority_unsupported. With the capability: open_session carries zgw_tool_binding, the first policy is this open's rebind with bindSequence 1 and the exact eight-field binding.
- Registration/role (unit guards): agent-control exposes a granted name only from this open's binding and only for a winning registration the agent role may hold; a role-only tool (zgw_work_report) gets no card.
- Engine guards (ENGINE_GUARDS on the E1 dispatch.js plus the t02 patch, in the contract run): revision floor, pending authority, binding validation, fence, retirement, activation, digest parity with the gateway, managed marker.

## Regression on the same code
- Contract regression: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/contract/agent-tool-aside-hold.contract.test.ts test/contract/agent-collaboration-baseline.contract.test.ts test/contract/agent-collaboration-tool-permission.contract.test.ts test/contract/agent-tool-races.contract.test.ts test/contract/agent-tool-resume.contract.test.ts test/contract/agent-tool-migration.contract.test.ts test/contract/agent-tool-isolation.contract.test.ts test/contract/agent-tool-registry.contract.test.ts` -> exit 0, 17 pass / 0 fail across 8 files (logs/contract-regression.log). The collaboration contracts drive the real Hub against the real candidate engine through install, record, activate.
- Unit regression: 122 files (list in unit-regression-files.json) -> exit 0, 2399 pass / 0 fail (logs/unit-regression.log); timing-sensitive files alone: decision-reconcile 9/0, private-strings 28/0.
- Typecheck: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bunx tsc --noEmit` -> exit 0 (logs/tsc-final.log).
