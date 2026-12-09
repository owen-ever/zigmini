# Todo 16 verify attempt 2: progress

Status: **done (round closed by the orchestrator)**: verify-attempt-2.json written (needs-fix); plan QA, known failures and item 7 moved to the next round (not_run list in the JSON).
command. After the 18-file contract run, `df -k ~` showed 25627756 KiB (24.44 GiB) free, so the helper refused plan QA before it started
(PAUSED: disk, no log). Nothing of mine is running or queued (0 processes). Earlier, before the hold: status held: release; my queued tsc was
stopped before it ran (exit 143, never in a slot).

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t16, branch feat/agent-isolation-8a5b5044-w3-t16, HEAD fb53d08f + uncommitted
attempts 1-2 (17 modified, 6 untracked entries, unchanged by me). Only files under task-16/verify-attempt-2/ were written by the verifier.

Kept for resume (do not trash until the final step):
- Temp root `$TMPDIR/t16w-swSdEN`: marker, own engine cache `zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/{5.1.79,5.1.79-zgw.3}` (stock
  APFS clone of the shared folder, built to revision 3 by test/fixtures/contract-engine.ts), scripts (heavy.sh helper, rederive, treehash,
  hash91, probe sources), logs.
- Home scratch `~/Developer/zigmini-gateway-wt/.t16w-scratch-4KhAhZ/{post,pre,headpure}`: POST = byte copy of the worktree (13633/13633 equal,
  post-vs-wt.json) + my probe files; PRE = git archive HEAD + new fixtures agent-terminal-engine.ts and agent-child-engine.ts + my probes;
  HEADPURE = git archive HEAD only. node_modules APFS-cloned from the main checkout in each.

## Done (results)
| Check | Result | Artifact |
|---|---|---|
| Shared engine before | revision-1 manifest 91/91 patched, 91/91 original, ZIGMINI-MODIFIED.md e2d89492... | shared-before.json |
| Candidate manifest re-derive on own clone | 12 patches, t16 after t14, 67/67 original + patched, 0 mismatches, 0 unlisted | rederive.json |
| Shipped manifest rev 3, compat.json | unchanged (git diff --quiet HEAD) | verify command in this file |
| Round-2 probe (W1-W9), POST | 9/0 (W7-W9 observation cases) | logs/v2-post.log, v16-round2-post.evidence.json |
| Round-2 probe, PRE (HEAD) fail-first | W1-W7 fail, W8/W9 observation | logs/v2-pre.log, v16-round2-pre.evidence.json |
| Round-1 probe (V1-V10), POST | 10/0 (V8 forge now refused; V6 self close/archive refused in-turn, session kept, abort ok) | logs/v1-post.log, v16-round1-post.evidence.json |
| Executor ownership contract, `--rerun-each 3`, POST | 39/0 (13 x 3); sentInTranscript 1, dup delivered 1, handoffIn 1, F2 self_refused + abort ok in all 3 | logs/ownership-x3.log |
| Mutation, fresh seed | seed 1274217944: gateway 10/42, engine 20/103 sampled, 30/30 killed, 0 survivors, EQUIVALENT empty | logs/mutation.log, mutation-runs/ |
| Mutation sweep, fresh seed | seed 1903554961: 145/145 killed, 0 survivors | logs/mutation-sweep.log, mutation-runs/ |
| T01 guard change (item 5) | follows decision, weakens nothing | t01-guard-change.md |

## Done after the resume (2026-11-26)
| Check | Result | Artifact |
|---|---|---|
| bunx tsc --noEmit (POST) | exit 0 | logs/tsc.log |
| 36 call-path unit files (incl. engine-boundary, t16, the 2 F8 files) | 729 pass / 0 fail, 123.8 s | logs/units36.log |
| 18 call-path contract files (todo 1/13/14 QA + thread ownership) | 66 pass / 0 fail, 499 s; no descendant-drain timeout in this run | logs/contracts18.log |
| Shared engine after | revision-1 manifest 91/91 patched, 91/91 original, ZIGMINI-MODIFIED.md e2d89492... (same as before), 0 entries newer than my marker | shared-after.json |
Note: the first units36 attempt was cut at 7.2 s by the tool deadline (passed in seconds where this host reads milliseconds); it had no
`exit=` line and no process left, so it was re-run once (not a duplicate). Deadlines are now given in milliseconds.

## Owed on resume (in order; each one foreground via the helper, which checks df >= 25 GiB (26214400 KiB) and fseventsd first; tool deadline 7200000 ms)
Helper: `$TMPDIR/t16w-swSdEN/scripts/heavy.sh <tree> <slot> <alarm> <log> <cmd...>` = `cd <tree> && env -i HOME PATH USER LOGNAME SHELL TMPDIR
LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=$TMPDIR/t16w-swSdEN/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3
ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t16w-swSdEN/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <slot> -- perl -e 'alarm shift; exec @ARGV' <alarm> <cmd...>`.
S = ~/Developer/zigmini-gateway-wt/.t16w-scratch-4KhAhZ. Tool deadline 7200 s per command (the slot wait counts against it).
1-3. DONE (tsc, units36, contracts18; see above).
4. `heavy.sh $S/post test 1500 plan-qa bun test test/unit/agent-tool-adapters.test.ts test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts`
5. `heavy.sh $S/post test 2400 known-failures bun test test/contract/agent-api.contract.test.ts test/contract/agent-collaboration-gaps-restart.contract.test.ts test/contract/agent-maintenance.contract.test.ts test/contract/agent-session-resume.contract.test.ts test/contract/attachment-flow.contract.test.ts test/contract/agent-control-native.contract.test.ts`; compare names with task-12/verify-attempt-1/known-failure-names.txt; Trash new model-logs in $S/post only.
6. Item 7: `heavy.sh $S/headpure test 2400 drain-head bun test --rerun-each 2 test/contract/agent-collaboration-baseline.contract.test.ts test/contract/agent-tool-aside-hold.contract.test.ts`, then the same on `$S/post` (log drain-post).
7. Light: shared engine hashes after (hash91.ts), find ~/.zigmini -newer marker (names only), write verify-attempt-2.json and task-16-manual-qa.md, temp-index scan (`GIT_INDEX_FILE=<tmp> git -C <wt> read-tree HEAD; ... add -A; ZGW_PORT=1 sh bin/zigmini scan .`) after the last write, Trash $S and $TMPDIR/t16w-swSdEN.

## Findings so far (to be written into verify-attempt-2.json)
- F1 residual (product, same threat class as attempt-1 F1): ownership is now keyed by the caller's durable session id, which is the session
  file HEADER id. W8: A's file with its header id set to main's id, opened managed and Hub-bound, is "MAIN": it lists main's created thread TM
  and reads TM's secret. W7: a copy of the sibling B's file opened in A's place acts as B and owns TB. The Hub takes that id from the engine
  (src/hub.ts:4118 `rt.durableId = data.state.sessionId`) and binds with it (src/hub.ts:4330) without comparing it with an id it stored.
  The appended-entry forge (attempt-1 input) is closed (W6, V8). W9: the engine store row (thread_creations) is the trust anchor (expected).
- F2: decision applied at one decision point (t16 patch agentSelfThreadOwned); all self forms refused; in-turn refusal keeps the turn;
  operator abort of a later running (held) turn works. Gateway mirror agrees on the decision but parses targets differently (`thread_id`).
- F3: settled-read wait; 3/3 green; no sleeps (received() is a subscribe-before-trigger bounded wait).
- F5/F7: covered (wiring regions; own outbox/ack/report and own handoff on the real engine; sibling's and created thread's bindings refused).
- Item 7 (pending runs): the drain message comes from test/contract/harness.ts:336 (owned-process descendant drain, 30 s); both files build
  the candidate engine (buildEngineClone), so the t16 engine patch IS in their path on POST and not on HEADPURE.
