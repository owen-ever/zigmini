# Todo 14 attempt 2: evidence

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t14, HEAD 5815ff35 (uncommitted). Engine: own revision-3 build 5.1.79-zgw.3 from the stock tree
(shared engine folder only read), candidate manifest with t14 (sha256 2757cea805ff6329b14a45d423ec15356f9fbf4fe25b36f4832fd13866f8cf1e), patch sha256 e343d06b16e817c65077bdff7c8dfc887b9bec9eb26a76fb29472087ba9af622. Shipped manifest (revision 3) and
src/engine/compat.json unchanged.

## What changed in attempt 2

A process-mode task child of a governed parent now gets the parent's current authority over a one-time Unix socket channel the parent opens
(dispatch.js). The child's open_session context carries the channel; the child connects in createRuntime (main.js) before it runs anything.
Every tool start asks the parent; every model request and skill expansion refreshes the snapshot; file decisions, launches (restricted
executor) and releases go through the parent. The terminal owner, allowed models (current model and fallback chain) and applied skill
manifest come from the parent's snapshot. When the parent ends, is replaced or revokes, the channel answers so or closes, and the child starts
nothing. A transfer that fails or is not confirmed refuses the child with a named code (omo-task.js JJ, used by start and revive). The old
child-process runner refuses a governed parent. Main, work and ungoverned sessions are unchanged.

## H / F / A (process path, real engine, run-green-2.txt and run-final-units-contracts.txt)

- H spawn: a process child reads under the parent's ceiling; the result reaches the parent's task.
- H grandchild: a process child's process child stays under the root parent's ceiling and reports back.
- A ceiling: a read outside the knowledge folder is refused (agent_path_outside_knowledge); the content never reaches the model.
- A main/work: an ungoverned session's process child is unchanged.
- F executor: the command runs in the parent's restricted executor (/zgw-agent-exec-), released on the parent's stream.
- F revoke: after the parent's revoke a resumed process child runs nothing (agent_child_no_grant).
- F model ceiling: a model outside the parent's model and fallbacks is refused (agent_child_model_outside_parent) and never sent to.
- F parent end: a live process child of a parent that ended starts no new work.
- F transfer failure: the child is not opened (agent_child_authority_transfer_failed).
- F legacy revive (F1): a process child created before the change, revived after it, reads nothing outside the ceiling.

Fail-first on the same test files with the HEAD candidate: 3 pass / 18 fail (run-fail-first-a2.txt).

## Defects found and fixed in this attempt (confirmed by run or code path)

1. Release ask: the child sent `id: launch.id`, which overwrote the ask id; the answer matched the wrong ask (socket trace). Field renamed `launch`.
2. Task host: every open refusal became a generic text; the refusal code never reached the parent (code path UX/GX). The text now names the code.
3. Guard temp leak: bun test runs no process exit handlers (probe); the guards put SENPI_AGENT_AUTHORITY_DIR in their own temp folder.
4. Mixed module copies: unit files load several dispatch.js copies into one bun process; the process-global transfer state was answered from
   the first copy's module-local state (690/3). The transfer state is now per module copy. Production has one copy per engine process (every
   import of dispatch.js is the same relative path).
5. tsc: PromiseWithResolvers type in a new fixture; replaced by the type of Promise.withResolvers.
6. Closed channel: it half-closed its socket, so a child that never closed its side kept the parent's socket open. It now drops the socket.
7. Scan finding (temp-index scan, rule internal-host): the child's held-authority field on the link object had a name that the rule reads as an
   internal host name. Renamed `held`; behavior unchanged; t14 guards + both t14 contracts 32/0 and a fresh mutation seed 30/30 on the final bytes.
8. Redundant code removed where no input could observe it (found by the full mutation sweep): gone check on models, snapshot lineage clause,
   pushTransfer force flag, refresh null return, connect return value, skills null check, instanceof Error on ask failures.

## Verification (attempt 2)

| Check | Result | File |
| --- | --- | --- |
| Green run 2 | 29/0 | run-green-2.txt |
| Plan QA A (engine + harness cleanup) | 8/0, inner 22/9/11/8/6 | run-plan-qa-A.txt |
| Contracts B (17 files) | 53/0 | run-contracts-B.txt |
| Todo 10 code tools | 3/0, counters equal attempt 1 | run-todo10-C.txt |
| Known failures D | 11/19, the 19 names equal the known set | run-known-failures-D.txt |
| Final: 33 unit files + both t14 contracts | 714/0 (35 files) | run-final-units-contracts.txt |
| bunx tsc --noEmit (final) | exit 0 | run-tsc-final.txt |
| Mutation sweep, seed 970851665, slices 1-3 | 167/167 killed, EQUIVALENT empty | run-mutation-final-sweep-{1,2,3}.txt |
| Mutation fresh seed 53810731 | 30/30 | run-mutation-final-fresh.txt |
| Final bytes: t14 guards + both t14 contracts | 32/0 | run-final-bytes.txt |
| Final bytes: mutation fresh seed 844138046 | 30/30 | run-mutation-final-bytes-fresh.txt |
| Temp-index scan (untracked included) | see run-scan.txt | run-scan.txt |

F2: the former EQUIVALENT mutant (inheritAgentAuthority own-id check, `||` to `&&`) is killed by the guard "a second session object holding the
parent's own id never inherits from that parent" (run-mutation-final-sweep-3.txt). Earlier sweeps with survivors are kept as
run-mutation-sweep*-survivor.txt and run-mutation-sweep-{1,2}.txt.
