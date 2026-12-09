# QA-T02-H (attempt 2): E1 first, pending-deny, install, record, activate, idempotent re-send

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
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/contract/agent-tool-engine.contract.test.ts test/unit/agent-tool-request.test.ts`
Exit 0. Outer 40 pass / 0 fail across 2 files; inner agent-tool-engine.contract.inproc.ts 5/0, agent-tool-authority-boundary.contract.inproc.ts 9/0 (log logs/qa-final.log).

## What ran and was observed
1. E1 order (buildEngineClone, before any engine assertion): the 91 baseline patchedSha256 values verified on the E1 source, Darwin `cp -cR` clone (Linux `cp -R`), verified again, candidate originalSha256 checked, only omo-5.1.51-agent-isolation-t02.patch applied, candidate patchedSha256 checked. T02-H re-verifies 86 untouched baseline files and 5 candidate files.
2. Managed open (trusted context zgw_tool_binding, full-access preset): model write, ctx.executeTool and raw RPC bash all refused before any policy: pre-policy I/O 0.
3. Install through the production bound command (rebind, bind sequence 2): install ACK {revision 1, phase "installed", digest, binding}. A model write after the install alone: refused agent_authority_pending, I/O 0.
4. Trusted activate of exactly that ACK: {phase "active", same digest}; the granted write ran (I/O 1).
5. Same policy re-sent: install answers {phase "active", duplicate: true}; activate answers duplicate; write still runs (granted write I/O total 2).
6. Production path: pushSessionPolicy over the real Store at revision 0 through boundEngineCommand: {state applied, revision 0}; ledger appliedRevision 0 and sessionPolicyAck state "applied" with the engine's digest and binding (T02-F ACK lost, first step).
7. Unit guards (GUARDS/HUB_GUARDS through test/unit/agent-tool-request.test.ts, real modules): bound install/activate verification, pushSessionPolicy order install -> record -> activate -> record -> expose, delivery order ack(installed) -> active -> reserve -> start, ledger install/activate semantics, Hub gate.

## Failing-first (attempt-1 production code, attempt-2 tests, scratch clone)
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/contract/agent-tool-engine.contract.test.ts` in the clone: exit 1, authority boundary 1 pass / 8 fail; T02-H failed because the attempt-1 engine answered the install without a phase and applied it at once ({revision 1, digest, binding, grants 11, missing hold}) (logs/failfirst-contract-final.log). Unit: `bun test test/unit/agent-tool-request.test.ts test/unit/agent-tool-resume.test.ts` in the clone: exit 1, 54 pass / 17 fail (logs/failfirst-unit-final.log). Clone record: failfirst-tree.json.

## Teardown
The fixture moved its temp root to the Trash (AGENT_TOOL_FIXTURE_CLEANUP line in the log); the scripted model server stopped in dispose. No process left (see cleanup.md).
