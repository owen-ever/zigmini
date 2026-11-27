# Todo 16 attempt 2: F (failure paths, fail-first, verification runs)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t16, branch feat/agent-isolation-8a5b5044-w3-t16, HEAD fb53d08f75565ca46205047868cc39a9834823d3, uncommitted: git diff --stat 17 files, 429 insertions, 97 deletions, plus 6 untracked entries (t16 patch, contract, guards, unit, mutation test, task-16 evidence).
Engine: own APFS clone of stock 5.1.79 built to 5.1.79-zgw.3 (revision 3), verified 91/91 original and patched hashes against host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json (ZIGMINI-MODIFIED.md e2d89492...). Candidate: test/fixtures/agent-isolation-candidate.manifest.json (sha256 f08d0d4c860b01e5...), 12 patches with t16 last; t16 patch sha256 4ca6bbd08f8e0aea.... No ZGW_OMO_BIN. Every command: env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=$TMPDIR/t16b-LkTkRJNj/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t16b-LkTkRJNj/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> <cmd>, foreground, df -k ~ and fseventsd RSS checked first.

## Fail-first
- F1 forged session file (verifier's exact input: one custom zgw-agent-thread line naming main appended to the agent's session file while the host is stopped). On the attempt-1 ownership code (previous executor, logs/fail-first-forge.log): 11 pass / 1 fail; listed MAIN, forgedRead [null, true] (main's secret read), forgedRename null (ran). After the fix (ownership only from the engine store's thread_creations record, store op thread_creations_of): the case passes in every run (contract-f2-repeat-1..3): main not listed, read and rename agent_thread_not_owned, secret not leaked, a thread created before the forge still owned and readable.
- F2 self close/archive (operator decision 3755c9bf). On the tree before the F2 change (logs/f2-fail-first.log): 12 pass / 1 fail; self archive by id ran (null), self close from an eval cell inside its own turn ended the turn (no model answer), thread_list after -> threw, operator abort -> terminal_engine_command:abort:unknown_session. Note: thread_archive {} is invalid_params (the engine schema requires thread), so the case uses {thread:"self"} and adds thread_close {}. The attempt-1 patch bytes were overwritten in attempt 2; this tree stands in for attempt 1's self behaviour (same agentSelfThreadOwned true). After: every run 13/0; self archive {thread:"self"}, {thread:<own id>} and self close {} -> agent_thread_self_refused; the in-turn self close is refused, the turn goes on (the scripted model answers the cell output, which carries agent_thread_self_refused), thread_list after ran, operator abort ok.
- F3: not reproducible on demand (timing); fixed by the code flow above (H.md) and checked by 3 consecutive green runs that assert wait.outcome settled.

## Other F cases (every contract run)
- T16-F same message: repeated thread_send under one idempotency key -> deduplicated true, delivered 1 (settled read).
- T16-F destination unavailable: host_unavailable, agent owns nothing new, 0 model turns.
- T16-F authority not handed over: agent_thread_authority_unavailable, 0 new sessions, 0 model turns.

## Verification runs
| Command | Log | Result |
| --- | --- | --- |
| bun test test/unit/agent-isolation-t16.test.ts | logs/units-t16-2.log | exit 0, 18 pass / 0 fail |
| bun test <36 call-path unit files incl. engine-boundary, agent-collaboration-owner-api, agent-collaboration-tool-permission (F8)> | logs/units36-3.log | 728 / 1: T01 guard still expected self close/archive to run (my own attempt-1 edit, stale after the decision) |
| same, after aligning that guard (self -> self_refused, runs 4) | logs/units36-4.log | exit 0, 729 pass / 0 fail |
| bun test <18 call-path contract files (todo 1, 13, 14 QA, thread ownership)> | logs/contracts18-2.log | 62 pass / 4 fail (785 s, host busy): provider-process P01 (extra plain host-capture send with tools [], the pre-existing harness attribution seen in task-9/attempt-5/H.md), and 3x "owned process <pid> descendant drain did not complete within 30000ms" (baseline F3-D2, aside-hold D1/D2 full-access and read-only) |
| the 3 failing files again | logs/contracts-failed3-rerun.log | 6 / 1: provider-process and baseline pass; a different aside-hold case failed with the same drain timeout |
| aside-hold alone | logs/contract-aside-hold-alone.log | 4 / 1 (drain timeout, D1/D2 full-access) |
| aside-hold on a clean HEAD tree (git archive HEAD, scratch under home) | logs/contract-aside-hold-PRE.log | 5 / 0 |
| aside-hold on this tree again | logs/contract-aside-hold-POST-2.log | exit 0, 5 / 0 |
| bunx tsc --noEmit (scratch copy identical to the worktree) | logs/tsc.log | exit 0, no error |
| known-failure group D (agent-api, gaps-restart, maintenance, session-resume, attachment-flow, agent-control-native), re-run once after the restart | logs/known-failures-D-2.log, .compare.txt | 11 pass / 19 fail; the 19 names equal task-12/verify-attempt-1/known-failure-names.txt (0 new, 0 gone). The pre-restart known-failures-D.log is not used as evidence |

Drain timeout: inferred timing under host load (other executors held both heavy slots; runs took about twice as long). It moved between cases, passed on the same tree, and has been seen in tasks 9 and 10 (task-9/attempt-5/H.md, task-10/attempt-4/F.md). Cause not determined; not counted as a pass for the failing run.
Bug 449 check: no attempt-2 log names the shared cache $TMPDIR/zgw-contract-engine; no "Cannot find module '@anthropic-ai/claude-agent-sdk-darwin-arm64/claude'"; the own cache held the binary.
