# Todo 16 attempt 4: F (F1c/F12 root fix, fail-first, verification)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t16, branch feat/agent-isolation-8a5b5044-w3-t16, HEAD fb53d08f75565ca46205047868cc39a9834823d3, uncommitted: 18 files changed, 566 insertions(+), 108 deletions(-); status 6 ??   18 M (src/store.ts is back to HEAD).
Engine: own clone (cp -cR of the shared folder's stock 5.1.79; shared folder 91/91 with the revision-1 manifest before and after, 0 entries newer than my marker), built by bun test/fixtures/contract-engine.ts to 5.1.79-zgw.3, verified 91/91 revision 3. Own ZGW_CONTRACT_ENGINE_CACHE (bug 449); no ZGW_OMO_BIN. t16 patch and candidate manifest unchanged in attempt 4. Every command: env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=$TMPDIR/t16d-CUOABW/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t16d-CUOABW/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <seconds> <cmd>, foreground, df -k ~ >= 28 GiB and fseventsd RSS checked first (one pause at 27.5 GiB, resumed by main at 35 GiB).

## Root cause (F1c, confirmed by code flow and by the fail-first runs)
The attempt-3 check (agentSessionIdentityRefusal) compared the opened file only with omo_ledger rows. Production writes a conversation's first row after the bind, at the first history read (src/hub.ts readLedger -> rebuildLedger), from the id the Hub had just accepted; thread sessions are never Hub conversations. So at a conversation's first open nothing held its identity (Z2, Z3), and the "id recorded for another conversation" rule could not tell the genuine holder from a copy (F12: Z4, Z8).

## Fix (one decision point)
- src/hub.ts:4538 admitAgentSessionIdentity(store, convId, sessionPath, reported, created): when this open created the file (it did not exist before the Hub's open: openSession `resumed` false; a rotation's new file too) it records the conversation's file and id in omo_ledger (store.rebuildLedger, the existing row; no parallel record) before any bind; then every registered-agent open must be exactly the recorded file and id of its own conversation. Refusal: agent_session_identity_mismatch.
- src/hub.ts:4120 ensureSession calls it for registered agents (conv.agentId) before any runtime state or bind; on refusal it emits the error event, closes the engine session and throws; nothing is bound, no tool runs. Main and work conversations are not checked and get no record.
- src/store.ts: ledgerConversationsOf removed (the holders rule that caused F12); the file is back to HEAD.
- Thread ids: no conversation record ever holds one, so a file naming a thread id is refused (Z2); thread ownership stays anchored in the engine store's thread_creations, written in the engine's create path (attempt 2).
- Rotation: the new file's creation replaces the record; the retired file's id is refused afterwards (HUB_GUARDS).
- test/fixtures/agent-terminal-engine.ts mirrors the Hub: it admits by the path and the creation of each handle's latest open call (lastOpen), never by the file of a live session the engine attached.

## Fail-first
- Verifier round-3 probe on a rebuilt attempt-3 tree (home scratch, the three attempt-4 source edits reversed): logs/v3-attempt3-tree.log 3 pass / 4 fail (Z2, Z3, Z4, Z8 fail, as the verifier saw).
- My new contract case on that tree: logs/f1c-fail-first.log 14/1: Z2 bound as main's thread TM (read ran), Z8 the genuine B refused, Z4 the genuine X refused (locked out).

## This tree
- Verifier round-3 probe as written: logs/v3-post.log 6/1: R1, R2, G, Z2, Z3, Z8 pass; Z4 fails only because the probe first deletes X's creation record by hand (DELETE FROM omo_ledger); with no record there is no identity, by design (like the W9 store anchor). The same probe without that delete: logs/v3-post-no-delete.log 7/0.
- The first fixed-tree run found a fixture-only fault (swapB bound as B: the engine attached B's live session and the fixture used that handle's old creation flag); fixed with lastOpen.
- Rounds 1 and 2: logs/v12-post.log 18/1, the 1 = W7, now refused (as in attempt 3); W8 refused; W9 the store anchor.
- Ownership contract: logs/contract-x3.log 45/0 (15 cases x 3); after the final refactor logs/contract-after-refactor.log 15/0. New case "T16-A identity before any history" (no seeded rows; the only records are those creation wrote): Z2 and Z3 refused (session closed, 0 leaks, no record written), Z8 the ungoverned copy of B then B binds, Z4 X binds after the refused copy and reads its thread's secret.
- HUB_GUARDS (real Hub class, scripted engine, no seeded rows): logs/units-t16-3.log 20/0.

| Command | Log | Result |
| --- | --- | --- |
| bun test <73 unit files, units.txt> | logs/units.log, logs/units-2.log (after the refactor) | 1623/0, 1623/0 |
| bun test <18 call-path contract files incl. todo 1, 13, 14 QA> | logs/contracts18.log | 68/0 |
| plan QA from a home scratch copy (identical to the worktree) | logs/plan-qa-home.log | 65/0 |
| bunx tsc --noEmit (same scratch) | logs/tsc.log, logs/tsc-2.log (after the refactor) | exit 0, exit 0 |
| known-failure group | logs/known-failures.log, .compare.txt | 11/19, the same 19 names |
| candidate manifest re-derived (src/engine/apply-patch.ts) | rederive.json | 12 patches, t16 after t14, 67/67, 0 mismatches, 0 unlisted; shipped manifest and compat.json unchanged |
