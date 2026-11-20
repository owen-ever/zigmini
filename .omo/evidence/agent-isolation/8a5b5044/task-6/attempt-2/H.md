# Task 6 attempt 2 - QA-T06-H (happy path)

Attempt 2 closes the two gaps of task-6/verify-attempt-1.json: (A) a runtime mechanism that makes an access to the production home a test failure, (B) the BC11 final publication release barrier. Attempt-1 evidence (task-6/*.md, task-6/logs/) is kept unchanged.

## Command (final tree)
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts`
Exit 0 (attempt-2/logs/qa-final.log, disk 89 GiB free at start). Results: agent-tool-engine.contract.inproc.ts 22 pass / 0 fail, agent-tool-authority-boundary.contract.inproc.ts 9 pass / 0 fail, outer 5 pass / 0 fail (harness-cleanup 3/3 and the 2 isolated files).

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1-t06, branch feat/agent-isolation-8a5b5044-w1-t06, HEAD cf3f5deda30ac8087d808d38b8e93baca61b6599 (uncommitted).

`git diff --stat` (tracked files):
```
 .../agent-isolation/8a5b5044/qa-index.json         |  64 ++   (attempt-2 rows are appended after this stat)
 test/contract/agent-tool-engine.contract.inproc.ts | 885 +++++++++++++--------
 test/fixtures/agent-tool-engine.ts                 | 654 ++++++++++++---
 3 files changed, 1186 insertions(+), 417 deletions(-)
```
Untracked files of this todo: test/fixtures/agent-tool-engine-reaper.ts (new in attempt 2), test/fixtures/agent-tool-engine-home.child.ts (new in attempt 2), test/fixtures/agent-tool-engine-refusal.child.ts, test/unit/agent-isolation-t06.guards.ts, test/mutation/agent-isolation-t06.test.ts, .omo/evidence/agent-isolation/8a5b5044/task-6/.

sha256 of the final sources (the tree every final command below ran on):
- test/fixtures/agent-tool-engine.ts fdd050930259015c0a5bf974056b50a69b29e1085803bb8437366736fe1abc0e
- test/fixtures/agent-tool-engine-reaper.ts 4aa67402139591298a2f1a6acaf7c9ccf712eff7bca8517fcb355e2342b1735a
- test/fixtures/agent-tool-engine-home.child.ts ae43855cb99d1e605124f01bbb1b1a5e658f6c5232870bb200c5bd305446f4bc
- test/contract/agent-tool-engine.contract.inproc.ts b15ae4388fa8319013f7a16d98677ab5b2df82d1b2b61d37922d75aac9d8b389
- test/unit/agent-isolation-t06.guards.ts a3cae1db463b06e7c264dd6cc509d14b97d221f0b0ef10812c6d81519f4a73ee
- test/mutation/agent-isolation-t06.test.ts fb8c9ce3fc20fa28af472d496105fb9c5e7713f6f78007945cad6464d8a4223c

Engine: ~/.zigmini/omo/5.1.51-zgw.8 (E1 revision 8 verified; candidate omo-5.1.51-agent-isolation-t02.patch; candidate manifest sha256 0cd7d94c3c9c5292a75c89d1281d9586bd38f56231555f6b9d9d8c2082d0aad7). Model: local scripted HTTP fixture only (no paid or subscription model).

## QA-T06-H (unchanged scenario, re-run on the final tree)
Candidate clone -> patch -> hash -> registered RPC session with agent-control (the bridge's extension list, never --no-extensions) -> scripted held tool -> one execution and one continuation. Observed (AGENT_ISOLATION_T06_EVIDENCE in qa-final.log): pushed {state: applied, revision: 0}, outcome resumed, executions 1, started 1, results 1, resumes 1, finals 1, providerSends 6 (all to the fixture endpoint, allowedCalls = providerRequests), external 0.

## Happy path of the BC11 release (QA-T06-F/publication-release, second half)
After the crash case, the next zgw_attachment_read of the same attachment goes through the real AttachmentApi/AttachmentService (the existing attachments world fixture, served at /internal/attachment-read by the registered fixture gateway): read route status 200, the attachment text reaches the tool result and exactly 1 later provider request (sentToModelAfterRelease 1). The abandoned read of the crash left no lease behind.

## Teardown
Every fixture receipt: {servers: 0, processes: 0, external: 0, engineChanged: 0, temp: 0}; each fixture's reaper was released (exit 0) and touched nothing.
