# Todo 16 attempt 3: F (F1b root fix, fail-first, verification)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t16, branch feat/agent-isolation-8a5b5044-w3-t16, HEAD fb53d08f75565ca46205047868cc39a9834823d3, uncommitted: git diff --stat 19 files, 540 insertions, 107 deletions, plus 6 untracked entries.
Engine: own clone (cp -cR of the shared folder's stock 5.1.79, shared folder verified 91/91 with the revision-1 manifest before and after, 0 entries newer than my marker) built by bun test/fixtures/contract-engine.ts to 5.1.79-zgw.3, verified 91/91 revision 3. Own ZGW_CONTRACT_ENGINE_CACHE (bug 449); no ZGW_OMO_BIN. Candidate manifest sha256 f08d0d4c860b01e5..., t16 patch 4ca6bbd08f8e0aea... (both unchanged in attempt 3). Every command: env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=$TMPDIR/t16c-sgzcwH/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t16c-sgzcwH/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <seconds> <cmd>, foreground, df -k ~ >= 28 GiB and fseventsd RSS checked first (lowest seen 47.6 GiB).

## Root cause (F1b, confirmed by code flow and by the fail-first run)
src/hub.ts ensureSession took the durable id the engine read from the opened file's header (data.state.sessionId) and bound the registered agent with it (bindAgentTools, AgentToolBindings.bind durableSessionId); nothing compared it with the id the gateway already stores for the conversation. That stored id lives in the history ledger omo_ledger (conv -> session_path, durable_id; src/store.ts getLedger/rebuildLedger). Ownership of thread tools keys on the bound session id, so an edited or swapped file took another session's ownership.

## Fix
- src/hub.ts:4536 agentSessionIdentityRefusal(store, convId, sessionPath, reported): refused (agent_session_identity_mismatch) when the conversation's recorded file now reports another id, or the reported id is recorded for another conversation; a new file (no record, or a new path after rotation) binds. One decision point.
- src/hub.ts:4119 ensureSession: for a registered agent (conv.agentId) the check runs before any runtime state, bind or tool: error event {kind: agent-identity, code: agent_session_identity_mismatch, message}, close_session of the engine session, throw. Main and work conversations unchanged.
- src/store.ts:2676 ledgerConversationsOf(durableId) reads the same ledger table (no parallel record).
- Engine side: the existing bind check host/omo-bridge/agent-tool-permissions.ts:80 (identity.durableSessionId must equal the session manager's id and file) refuses a bind with the gateway's record when the header names another id; the session keeps its pending-deny authority (BC1), so its thread tools reach nothing. The t16 ownership key (session.getSessionId()) is therefore always the Hub-bound identity.
- test/fixtures/agent-terminal-engine.ts mirrors the Hub: open() writes each file's conversation record once (like the Hub's first history read); bind() runs the production agentSessionIdentityRefusal and closes/refuses; bind(sessionId, recorded) binds with a recorded id (engine-side case).

## Fail-first (verifier's W7/W8 inputs)
Scratch copy of this tree with only the fixture's Hub check disabled (attempt-2 bind): logs/f1b-fail-first.log 13 pass / 1 fail. The identity case: headerCopy and headerInPlace (A's file, header id = main's) bound and read main's created thread TM (leaked true); swapCopy and swapInPlace (B's file in A's place) bound and read B's thread (ran). The engine-side step already held (agent_tool_bind_mismatch; read blocked).
This tree: contract-x3.log 42 pass / 0 fail (14 cases x 3, --rerun-each 3): all four forms refused with agent_session_identity_mismatch, both reads threw (session closed), 0 leaks; engine side agent_tool_bind_mismatch, read blocked, 0 leaks; the agent's own file reopened after a restart binds as itself (same id), still lists and reads its created thread, and cannot read TM.
Hub level (HUB_GUARDS, units-t16-2.log 20/0): a reopened agent file reporting main's id or another conversation's id is refused, closes exactly the session it opened, makes 0 binds and records the error event; the genuine file binds; a rotated new file with a fresh id binds; an ordinary conversation with a differing record opens unchanged.

## Verifier probes (scratch copy of this tree under home)
- Round 1 (v16-round1): logs/v1-post.log 10 pass / 0 fail.
- Round 2 (W1-W9): logs/v2-post.log 8 pass / 1 fail. W1-W6 pass. W7 "fails" because its governed() bind now throws agent_session_identity_mismatch (the refusal; nothing opened for B's file). W8 records openError agent_session_identity_mismatch (before: became MAIN and read TM's secret). W9 (store row edit, the trust anchor) unchanged by decision: TM readable after the row edit.

## Verification runs
| Command | Log | Result |
| --- | --- | --- |
| bun test test/unit/agent-isolation-t16.test.ts | logs/units-t16-2.log | 20 / 0 (first run units-t16.log 19/1: my guard's fake engine reused one session handle for two conversations, omo_owner_not_ready; fixed in the guard) |
| bun test <72 unit files: the 36 call-path files + every unit test that drives the Hub or the ledger (git grep src/hub.ts, t02 guards, terminal fixture, getLedger/rebuildLedger); list in units72.txt> | logs/units72.log | 1536 / 0 |
| bun test <18 call-path contract files incl. todo 1, 13, 14 QA> | logs/contracts18.log | 67 / 0 (528.7 s) |
| plan QA from a home scratch copy (identical to the worktree) | logs/plan-qa-home.log | 65 / 0 |
| bunx tsc --noEmit (same scratch) | logs/tsc.log, logs/tsc-2.log | first exit 1 (2 type errors in my new guard helper), fixed; tsc-2 exit 0 |
| known-failure group (6 files) | logs/known-failures.log, .compare.txt | 11 / 19; the same 19 names (0 new, 0 gone) |
| item 7: --rerun-each 2 agent-collaboration-baseline + agent-tool-aside-hold on a clean HEAD tree (git archive HEAD) and on this tree | logs/drain-head.log, logs/drain-post.log | HEAD 12/0, this tree 12/0, descendant-drain timeouts 0 and 0 |
| candidate manifest re-derived with src/engine/apply-patch.ts | rederive.json | 12 patches, t16 after t14, 67/67 original and patched, 0 mismatches, 0 unlisted; shipped manifest revision 3 and compat.json unchanged (git diff --quiet HEAD) |
