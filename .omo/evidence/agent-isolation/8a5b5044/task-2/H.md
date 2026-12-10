# Task 2 - QA-T02-H (normal path)

Todo 2: 관리 세션의 최초 거부와 정책 수신 경계 연결. Scenario: the prepared E1 clone's baseline/candidate hashes first, then a normal bind -> policy -> ACK -> first tool run, then the same policy again.

## Command
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/contract/agent-tool-engine.contract.test.ts test/unit/agent-tool-request.test.ts` -> exit 0 (logs/final-qa.log): agent-tool-engine.contract.inproc.ts 5 pass / 0 fail, agent-tool-authority-boundary.contract.inproc.ts 7 pass / 0 fail, outer total 31 pass / 0 fail (includes the 11 todo-2 unit guards and the Hub gate test).

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1, branch feat/agent-isolation-8a5b5044-w1, HEAD e41b12c3e20e893d1c1b18602f8f5f784962f3b4 (todo 1 commit e41b12c3), changes uncommitted.
- `git diff --stat` (tracked files; new files listed in doneclaim.json):
```
host/omo-bridge/agent-control.ts                   |  93 ++++++++++++++---
 src/agent/tool-delivery.ts                         |  79 ++++++++++++--
 src/hub.ts                                         |  43 ++++++--
 .../agent-tool-aside-hold.contract.test.ts         |   2 +-
 test/contract/agent-tool-engine.contract.test.ts   |   2 +
 .../contract/agent-tool-isolation.contract.test.ts |   2 +-
 .../agent-tool-migration.contract.inproc.ts        |   2 +-
 test/contract/agent-tool-resume.contract.inproc.ts |   2 +-
 test/fixtures/agent-tool-engine.ts                 | 114 +++++++++++++++------
 test/unit/agent-tool-request.test.ts               |   2 +
 10 files changed, 268 insertions(+), 73 deletions(-)
```
- Engine: E1 source ~/.zigmini/omo/5.1.51-zgw.8 (read only). Baseline manifest test/fixtures/agent-isolation-baseline.manifest.json sha256 19911ca33b9c6aa3c749b5ebf8bf30a81e165ca3b321d779c2adeaf642b81eb0 (revision 8, 13 patches, 91 files; source hashes verified before cloning). Candidate manifest test/fixtures/agent-isolation-candidate.manifest.json sha256 1aefb916752f33ec6c1055878c8934c4ca0e4e3fa86b5dfa8513a716be611328 lists only host/omo-check/patches/omo-5.1.51-agent-isolation-t02.patch (sha256 7772e63f2eb9ea716eb565432fbf19c5836bab2e55f7136eeb0eaf2eca213aff, 5 files; originalSha256 of the 3 base-listed files equals their revision-8 patchedSha256). Clone: `cp -cR` on Darwin (APFS clone), `cp -R` elsewhere.
- Model: the fixture's local scripted HTTP server only; fetch to any other host throws `fixture_external_network_forbidden`. No paid or subscription model, no production gateway API, nothing under ~/.zigmini/data opened.
- Logs (git-ignored, kept in the worktree): .omo/evidence/agent-isolation/8a5b5044/task-2/logs/.

## Observed (test/contract/agent-tool-authority-boundary.contract.inproc.ts "T02-H")
1. Order: `buildEngineClone` checked the 91 baseline patched hashes on the E1 source, cloned, checked them again, checked the candidate originals, applied only the t02 patch, checked the candidate patched hashes. The test then re-verified 86 untouched baseline files plus 5 candidate files on the clone. This all ran before any engine contract assertion.
2. The session opened with the Hub's trusted context `zgw_tool_binding` (role agent, agent, conversation) under `--permission-preset=full-access`. Before any policy: model write -> `agent_tool_denied: agent_authority_pending`, `ctx.executeTool` rejected, raw RPC `bash` refused; files pre.txt / pre-exec.txt / pre-rpc.txt absent (I/O 0).
3. `pushSessionPolicy`-equivalent production push (`engineCommands(boundEngineCommand(..., rebind))`) -> ACK revision 1 whose digest and binding digest match the gateway's own computation; the model's write then created h.txt (I/O 1).
4. The same policy again -> ACK revision 1 with `duplicate: true` (idempotent, no conflict, no re-registration).
5. B-F04 chain on the production deliverer (case "T02-F lost ACK", second half): owner allow stored -> current policy -> same-revision ACK recorded -> expose -> reserve/start -> one execute -> one resume. Counters: zgw.agent_tool_policy 9, extension_request 2, zgw.agent_tool_execute 1, zgw.agent_tool_resume 2 (second resume = duplicate), agent_tool_started 1, agent_tool_result 1, write I/O 1.
6. Real Hub path (no hand wiring): test/unit/agent-tool-request.test.ts "T02 Hub" shows that an engine advertising `agent_tool_authority_binding` gets open_session `context.zgw_tool_binding` and a first policy with `rebind: true` and this open's binding. test/contract/agent-collaboration-baseline and agent-collaboration-tool-permission contracts (real omo from the candidate clone, real Hub with agentTools) pass 1/0 and 3/0 through the managed path (logs/final-regression-contract.log).

## Main/work native permission kept (QA-T02-A/main-native, same file)
An unbound session (no `zgw_tool_binding`) has no authority (`hasExternalPermissionAuthority` false) and full-access runs write (main.txt, I/O 1).

Counters line: `AGENT_ISOLATION_T02_EVIDENCE [{"id": "QA-T02-A/main-native", "authority": false, "writeIo": 1}, {"id": "QA-T02-H", "baselineFiles": 86, "candidateFiles": 5, "prePolicyIo": 0, "grantedWriteIo": 1, "idempotentAck": true}, {"id": "QA-T02-F/rev3-then-rev2", "staleRefused": true, "conflictRefused": true, "writeIo": 0}, {"id": "QA-T02-A/binding", "refusals": ["otherSession", "otherOpen", "otherEpoch", "otherGeneration", "noBinding", "otherAgent", "otherConversation", "mainRole"], "writeIo": 0}, {"id": "QA-T02-A/reopen-without-context", "pendingAfterReopen": true, "unboundRefused": true, "reboundWriteIo": 1}, {"id": "QA-T02-F/first-policy-failure", "writeIo": 0}, {"id": "QA-T02-F/ack-lost", "lostOutcome": {"rejected": "crash:policy_acked"}, "redelivery": "resumed", "started": 1, "writeIo": 1, "engineCalls": {"zgw.agent_tool_policy": 9, "extension_request": 2, "zgw.agent_tool_execute": 1, "zgw.agent_tool_resume": 2}}]`

## Teardown
The fixture moved its temp root to ~/.Trash (AGENT_TOOL_FIXTURE_CLEANUP / AGENT_TOOL_ENGINE_CLEANUP lines in the log); handlers disposed, Bun.serve stopped, fetch/env/cwd restored.
