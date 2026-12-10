# Task 3 - H (normal path): QA-T03-H

- Worktree: `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1-t03`, branch `feat/agent-isolation-8a5b5044-w1-t03`, HEAD `cf3f5deda30ac8087d808d38b8e93baca61b6599` (todo 1 + todo 2). Changes are uncommitted.
- `git diff --stat` (tracked files):
```
host/omo-bridge/agent-tool-request.ts              |  15 ++-
 src/agent/tool-delivery.ts                         | 143 ++++++++++++++++++---
 src/agent/tool-permissions.ts                      |  92 +++++++++++--
 src/hub.ts                                         |  10 +-
 test/contract/agent-tool-resume.contract.test.ts   |   2 +
 .../agent-isolation-candidate.manifest.json        |   7 +-
 6 files changed, 230 insertions(+), 39 deletions(-)
```
  New files: `host/omo-check/patches/omo-5.1.51-agent-isolation-t03.patch`, `test/unit/agent-isolation-t03.guards.ts`, `test/unit/agent-isolation-t03.test.ts`, `test/contract/agent-tool-origin.contract.inproc.ts`, `test/mutation/agent-isolation-t03.test.ts`.
- Candidate engine: E1 source `~/.zigmini/omo/5.1.51-zgw.8` (revision-8 hashes verified by `buildEngineClone`), baseline manifest sha256 `19911ca33b9c6aa3c749b5ebf8bf30a81e165ca3b321d779c2adeaf642b81eb0`, candidate manifest sha256 `6660eccc821e29ca4f6e441c914dcfb2b65e1f9f2355591d5b3c88bd7737528f` (patches t02 + t03), t03 patch sha256 `9e1a6a20d6b7ca892e752d2df469591afdcca59b74513045e7054c347b4e6f1b`.
  t03 patched hashes: agent-session.js `7350275f733351b5f9013f339bb32b6a2e309a73f0243912b1bc0407e1672f91`, connection-handler.js `8be903abcafd402c974412e9c00ecff47f2068a2d755a782df0056dda3d515fb` (base = the t02-patched E1 files).
- Model: the fixture's local scripted HTTP server only. No paid or subscription model was called.

## Command
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/contract/agent-tool-resume.contract.test.ts test/contract/agent-tool-races.contract.test.ts`
Exit 0. resume file 6/0 + origin file 8/0 (the new `agent-tool-origin.contract.inproc.ts`, run by `agent-tool-resume.contract.test.ts`), races 17/0. Log: `logs/qa-final.log`.

## Scenario: U1 hold -> allow -> one effect -> stored result -> U1 admission
Test `QA-T03-H` in `test/contract/agent-tool-origin.contract.inproc.ts`, production deliverer over `Store.toolPermissions` (src/main.ts wiring).
1. The model makes `edit` with no grant; the engine holds it once (`agent-op:<toolCallId>`).
2. `zgw.agent_tool_inspect` answers the held call's toolCallId, input, sessionId, `onBranch: true`, state `held`, and `origin.clientInputId` = the prompt's native input id (`input-h`), walked from the held entry to the assistant message that made the call and on to the user input that turn consumed.
3. The owner allows; the deliverer inspects and binds the request to that input (`origin_client_input_id = input-h`, `origin_input_seq` = U1's message), then policy -> reserve -> start -> execute with `expect {toolCallId, input, clientInputId}` -> stored result -> resume.
4. The engine records the resume intent once and admits the continuation through the durable ClientAdmissions under the continuation id. The gateway stores `continued` with `admitted_input_id` = that id.
5. Another session's resume (`expect.sessionId` = another id) is refused with `agent_tool_session_mismatch`; nothing is admitted again.

Observed (evidence line `AGENT_TOOL_ORIGIN_EVIDENCE` in `logs/qa-final.log`):
```
{"id": "QA-T03-H", "operationId": "agent-op:call_1|fc_1", "outcome": {"state": "resumed", "continuationId": "f9b4596b-6a5e-47d1-93a2-309dcf05372b"}, "runs": 1, "engine": {"started": 1, "results": 1, "resumeIntents": 1, "admissionReceipts": 1, "admittedInputs": 1}, "finalsAdded": 1, "origin": {"origin_input_seq": 1, "origin_client_input_id": "input-h"}, "continuation": {"id": "f9b4596b-6a5e-47d1-93a2-309dcf05372b", "state": "continued", "originInputSeq": 1, "admittedInputId": "f9b4596b-6a5e-47d1-93a2-309dcf05372b"}}
```
Counters: effects 1 (probe file runs 1, agent_tool_started 1), results 1, resume intents 1, admission receipts 1, admitted user inputs carrying the continuation id 1, FINAL answers added 1.

## Unit guards (same binding, scripted engine)
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/unit/agent-isolation-t03.test.ts`: exit 0, 12 pass / 0 fail (`logs/unit-final.log`). The guards cover delivery order (inspect before policy/reserve/start), the execute expectation, the continued record, and the registration ToolKey of the held request.

## Teardown
The fixture moved its temp root to the Trash (`AGENT_TOOL_FIXTURE_CLEANUP` lines in the log). No process is left (see cleanup.md).
