# Task 3 - F (failure injection): QA-T03-F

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
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/contract/agent-tool-resume.contract.test.ts test/contract/agent-tool-races.contract.test.ts`: exit 0 (`logs/qa-final.log`).

## Failing first (before the production change)
- `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/unit/agent-isolation-t03.test.ts` on the unchanged production code: exit 1, 0 pass / 11 fail (`logs/failfirst-unit.log`). One of the 11, the deny/cancel guard, failed on a wrong cancel shape in my own test (`mode: "cancel"`). I fixed it to the store's `response: {cancelled: true}`; it is a RETAIN regression guard, not a defect proof.
- `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/contract/agent-tool-resume.contract.test.ts test/contract/agent-tool-races.contract.test.ts` with the new contract on the unchanged code: exit 1, origin file 1 pass / 7 fail (`logs/failfirst-qa.log`). H/F/branch failed with `Unknown command: zgw.agent_tool_inspect`. Two behavioral defects were confirmed by run:
  * same provider call id with other args: the engine answered the OLD held call's pending request (`agent-op:call_12|fc_12`) instead of refusing it;
  * card of an old durable session: the delivery started the row and reported `outcome_unknown / execute_response_lost` (the engine had no such operation).
- Held-request registration key test on a scratch clone with the pre-change `host/omo-bridge/agent-tool-request.ts`: exit 1, 11 pass / 1 fail (`logs/failfirst-held-request.log`).
- PV-08 (resume intent saved, admission lost) was confirmed by code path. In the pre-change engine, a repeat of a continuation id with a stored intent answers `{accepted:false, duplicate:true}` (agent-session.js acceptAgentToolContinuation). The pre-change gateway then marks it continued, so the continuation is lost. The scenario below proves the fix.

## Scenario 1: resume intent stored, crash before the admission
Test `QA-T03-F: the resume intent is stored, then a crash before the admission ...`. The engine command wrapper calls the engine's own `acceptAgentToolContinuation` (intent entry only) and throws before the admission. Then the gateway Store is closed and reopened, and the engine is restarted from its transcript. Recovery goes only through `deliverReady` (the session-open trigger).
```
{"id": "QA-T03-F/intent-before-admission", "operationId": "agent-op:call_4|fc_4", "atCrash": {"started": 1, "results": 1, "resumeIntents": 1, "admissionReceipts": 0, "admittedInputs": 0}, "recovered": [{"state": "resumed", "continuationId": "67bd92e9-adf1-4c85-b610-b659be786f84"}], "runs": 1, "engine": {"started": 1, "results": 1, "resumeIntents": 1, "admissionReceipts": 1, "admittedInputs": 1}, "finalsAdded": 1}
```
At the crash: intent 1, admission receipts 0, admitted inputs 0, gateway continuation `queued`, `admitted_input_id` null. After recovery: the engine sees the intent without an admission and admits the same message once. The tool did not run again (runs 1, started 1). The second `deliverReady` offers nothing.

## Scenario 2: the admission answer (ACK) is lost; duplicate result
Test `QA-T03-F: an admission whose answer is lost ...`. The resume reaches the engine and is admitted, and the answer is thrown away. Redelivery answers `duplicate` with the existing admission. `Store.result` repeated with the same generation and ref returns the same continuation id. `zgw.agent_tool_execute` repeated returns `executed:false, state:succeeded`.
```
{"id": "QA-T03-F/lost-answer-and-duplicate-result", "operationId": "agent-op:call_7|fc_7", "again": {"state": "duplicate", "continuationId": "e046b6ec-cacf-495a-8a31-4f77a253ae49"}, "runs": 1, "engine": {"started": 1, "results": 1, "resumeIntents": 1, "admissionReceipts": 1, "admittedInputs": 1}, "finalsAdded": 1}
```
Effect 1, admission receipts 1, admitted inputs 1, FINAL 1.

## Gateway refusal semantics (unit guards, `logs/unit-final.log`)
- `accepted:false, duplicate:false` is `continuation_refused`. It is never a duplicate success, and `continued()` is not called; the row stays queued.
- An answer whose admission names another input id throws `agent_tool_resume_admission_mismatch`.
- Crash points of the races contract (policy_acked ... after_resume) still give execution/result/resume at most once, and unknown outcomes go to review (races 17/0).

## Teardown
Fixture temp roots moved to the Trash; no processes left.
