# Todo 16 attempt 3: progress

Start 2026-11-26T05:56:19.948Z. Worktree branch feat/agent-isolation-8a5b5044-w3-t16, HEAD fb53d08f, 17 modified + 6 untracked (attempts 1-2). Processes from the worktree: 0. fseventsd 11 MB.
Disk: 23.8 GiB free < 25 GiB rule: paused: disk for heavy commands; light work (code reading, edits) only until >= 25 GiB.
Scope: F1b (Hub binds a registered agent with the session id it stored; refuses an engine-reported id that differs; engine grants no ownership from a header id that does not match the Hub-bound identity), F10 (mirror reads the engine's field). W9 no change.
Owed heavy commands: engine clone (>= 28 GiB), fail-first W7/W8, contract x3, W1-W9 probes, units/contracts/hub call paths, plan QA, tsc, known failures, item 7, mutation, scan.

## Code changes (light work, not yet run) 2026-11-26T06:05:31.750Z
- Root cause F1b (confirmed from code): src/hub.ts ensureSession took the durable id the engine read from the file header (data.state.sessionId) and bound with it (bindAgentTools); nothing compared it with the gateway's record. The stored identity already exists: the history ledger omo_ledger (conv -> session_path, durable_id; src/store.ts getLedger/rebuildLedger).
- src/store.ts: ledgerConversationsOf(durableId) reads the same table (no new record).
- src/hub.ts: agentSessionIdentityRefusal(store, convId, sessionPath, reported) (exported next to AgentToolBindings); ensureSession refuses a registered agent's open before any runtime state or bind when the conversation's recorded file reports another id, or the id is recorded for another conversation: error event {kind: agent-identity, code: agent_session_identity_mismatch}, close_session, throw. Main/work (no agentId) unchanged. New file after rotation (other path, fresh id) binds.
- Engine side: the existing zgw.agent_tool_bind check (host/omo-bridge/agent-tool-permissions.ts:80, identity.durableSessionId must equal the session manager's id and file) refuses a bind with the gateway's record when the header differs; the session keeps its pending-deny authority (BC1). New contract step proves it.
- test/fixtures/agent-terminal-engine.ts: open() records each file's conversation once (like the Hub's first history read); bind() runs the same production check (agentSessionIdentityRefusal) and closes/refuses; bind(sessionId, recorded) binds with a recorded id for the engine-side case.
- F10: host/omo-bridge/agent-tool-adapters.ts owned_thread reads only `thread` (like the engine); guards updated (t16 GUARDS, t01 guard runs 4 -> 2, {thread_id} alone -> self_refused).
- Tests: contract case "T16-A session identity (verifier W7/W8, F1b)" (copies and in place, engine side, genuine reopen); HUB_GUARDS (2) in test/unit/agent-isolation-t16.guards.ts reusing t02's withHub (exported, with an `opened` answer); mutation suite "hub" over src/hub.ts and src/store.ts regions.

## paused: disk
df -k ~ free 24.0 GiB < 25 GiB (heavy) and < 28 GiB (engine clone). Nothing of mine runs. Worktree:   6 ??   19 M
Owed, in order, each after df >= 25 GiB (clone >= 28 GiB):
1. Own engine clone: cp -cR stock 5.1.79 from the shared folder (read only; 91 hashes before/after) into $TMPDIR/t16c-<id>/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79; bun test/fixtures/contract-engine.ts builds 5.1.79-zgw.3; verify 91/91.
2. bun test test/unit/agent-isolation-t16.test.ts (guards incl. HUB_GUARDS).
3. Fail-first: scratch copy of the worktree with the fixture check disabled (attempt-2 bind: no ledger record, no refusal) -> new identity case fails (binds as main/B, TM secret read); then this tree -> passes.
4. Contract x3 (--rerun-each 3 or 3 runs), verifier probes round-1 and round-2 (W1-W9) from a home scratch copy.
5. Units 36 files + hub.test.ts + agent-tool-request.test.ts (t02 guards) + agent-tool-production.test.ts; contracts 18 files; todo 1/13/14 QA inside those.
6. Plan QA (home scratch), bunx tsc --noEmit, known failures (19), item 7: --rerun-each 2 baseline + aside-hold on clean HEAD vs this tree.
7. Mutation fresh seed + sweep; candidate manifest re-derive (no patch change this attempt); temp-index scan after the last edit.

## Resume (main command_seq 205, 2026-11-26T09:31:31.823Z)
Disk 69.7 GiB. Temp root $TMPDIR/t16c-sgzcwH (marker inside). Shared engine verified with the revision-1 manifest: 91/91, ZIGMINI-MODIFIED e2d89492. Own clone: cp -cR stock 5.1.79 into my cache, bun test/fixtures/contract-engine.ts (logs/engine-build.log) -> 5.1.79-zgw.3, verified 91/91 revision 3; Claude SDK binary present. Cleanup rule now: rm of my own garbage after an absolute-path check.

## Final (2026-11-26T12:40:37.388Z)
All owed steps done (F.md table). Evidence H/F/A/mutation/cleanup/doneclaim written; temp folders deleted. Last step: temp-index scan.
