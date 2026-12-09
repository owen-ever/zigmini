# Task 3 - A (misuse): QA-T03-A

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

## Scenarios (test/contract/agent-tool-origin.contract.inproc.ts)
1. U2 arrives before the card. The card gets the provisional latest owner message (U2, seq 12). Delivery binds the engine-recorded U1 (`origin_input_seq` 10, `origin_client_input_id` `input-a-u2`), and the continuation carries U1.
   `{"id": "QA-T03-A/u2-arrival", "operationId": "agent-op:call_10|fc_10", "provisionalSeq": 12, "boundSeq": {"origin_input_seq": 10, "origin_client_input_id": "input-a-u2"}, "outcome": {"state": "resumed", "continuationId": "67612517-313e-47f3-a970-80d2bc7e869a"}}`
2. Same call id with other args. The engine refuses `agent_tool_denied: agent_tool_call_reused` and does not answer U1's pending request; there is still one held entry. A card that approved other args than the engine holds gives `not_deliverable / args_mismatch` with 0 runs and the row still `ready`. A second card for the same logical call of the same durable session is `args_conflict` (one request per engine operation, whatever owner message came later).
   `{"id": "QA-T03-A/same-call-other-args", "operationId": "agent-op:call_14|fc_14", "outcome": {"state": "not_deliverable", "reason": "args_mismatch"}, "runs": 0, "conflict": "args_conflict"}`
3. Abandoned branch. After the session leaf moves off the held call, inspect answers `onBranch:false`, and delivery is `branch_mismatch` with 0 runs.
   `{"id": "QA-T03-A/abandoned-branch", "operationId": "agent-op:call_16|fc_16", "operationEntry": "c4dc3efc", "runs": 0}`
4. A cancelled or foreign activation cannot sign a card: `tool_request_invalid`, no request row (RETAIN).
5. New durable session. The engine reopened as a new session answers its own session id. Delivery is `session_mismatch` with 0 runs, the row stays `ready`, and there is no review card. In another session, resume is refused by the engine (`expect.sessionId`, `agent_tool_session_mismatch`, shown in H).
   `{"id": "QA-T03-A/new-durable-session", "operationId": "agent-op:call_18|fc_18", "oldSession": "01a1f8d1-1c64-7637-b7da-52887699ce8a", "newSession": "01a1f8d1-1eb9-7740-8256-2976bac23c98", "outcome": {"state": "not_deliverable", "reason": "session_mismatch"}, "runs": 0}`

## Route (unit guard)
The request route binds the signed `inputId` only when it is this conversation's owner input (main.input `input_id`). Otherwise it keeps the provisional latest message with `origin_client_input_id` null; agent-control still signs `agent-tool-input:<toolCallId>`, see risks. Deny and cancel create no invocation, grant or continuation.

## Adversarial classes
- malformed input: inspect answers without session/state, an admission naming another id, a `null` answer (unit guards).
- prompt injection: not applicable as text. Origin, call id, session and branch come from the engine transcript and the signed binding, never from model arguments or the request body.
- cancel/resume: deny/cancel creates nothing (guard); resume crash and lost answer (F).
- stale state: provisional origin replaced by the engine record (A1); a stale continuation in a new or forked session is refused (A5, H).
- dirty worktree: only this lane's files changed; sibling worktrees untouched.
- hung commands: every heavy command finished in the foreground (longest 149 s).
- flaky tests: every wait is an RPC event or barrier with the existing bounded timeouts; no sleeps.
- misleading success output: `accepted:false/duplicate:false` is no longer reported as `duplicate`.
- repeated interruptions: crash before admission, then a lost answer, each recovered once (F).
