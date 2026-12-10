# Takeover (replacement executor, 2026-11-26)

State at takeover: previous executor (st_01a21434) stopped at its safe point (above). Inventory:
- Branch feat/agent-isolation-8a5b5044-w3-t16, HEAD fb53d08f, 17 modified + 6 untracked entries (same set as the safe point).
- Processes from this worktree or t16b-*: 0. Monitors: 0.
- Disk free 28.2 GiB; fseventsd RSS 8.8 MB.
- Temp root $TMPDIR/t16b-LkTkRJNj reused: own clone 5.1.79-zgw.3 verified against shipped manifest revision 3: 91/91 original + patched hashes, ZIGMINI-MODIFIED.md e2d89492... (verify-shared.ts). Shipped manifest and compat.json: git diff --quiet HEAD.
- known-failures-D.log from before the restart is NOT used as evidence; it is re-run after F2.

Done after takeover:
- F2 fail-first (current tree before F2, logs/f2-fail-first.log): 12 pass / 1 fail; the F2 case: self archive {thread id} ran, self close in its own turn ended the turn (no answer), thread_list after -> threw, operator abort -> unknown_session. Self archive with {} is invalid_params (the engine schema requires thread), so the case now uses {thread:"self"} plus a self close with {}.
- F2 installed: patch dispatch.js agentSelfThreadOwned + agent_thread_self_refused; candidate manifest dispatch.js patchedSha256 21b08b36...; check-apply SAME for 5 files. Gateway mirror: agent-tool-adapters.ts ownedThread (self -> self_refused), THREAD_SELF_DEFAULT = rename only.
- F3: settledRead (thread_read wait_ms 30 s, asserts wait.outcome settled) in T16-H, handoff and T16-F same message. Root cause (confirmed by engine code): message persistence runs on the session's event queue (agent-session.js _agentEventQueue, :476-483, :1764-1766), so the model request can leave before the transcript holds the message; received() alone did not order it.
- F5: wiring guards for 13 omo.js lines + omo-thread-client.js line (evaluated whole with stubs); regions added. units-t16-2.log 18/0.
- Disk fell to 17.4 GiB at 08:3x (other work); checked before each heavy command.

- Contract after F2/F3: contract-f2-repeat-1..3.log 13/0 each (55-56 s). F2 case: self archive {thread:"self"} / {thread:<own id>} / self close {} -> agent_thread_self_refused; self close from an eval cell in its own turn -> refused and the turn went on (scripted model answered the cell output); thread_list after ran; operator abort ok; own archive and close of a created thread ran (closed true). F7: own binding report/outbox/ack ran (cursor 1, acked 1), foreign 3x agent_thread_binding_not_owned, own handoff delivered once. F3: every settledRead wait.outcome settled; sentInTranscript 1, delivered 1, handoffIn 1.
- Candidate manifest re-derived (attempt-2/rederive.json): 12 patches, t16 last, 67 files, 67/67 original + patched, 0 mismatches, 0 unlisted.
- Mutation candidates now: gateway 42, engine 103 (guards 4 gateway + 14 engine).

## SAFE POINT: paused: disk (2026-11-25T23:23:26.742Z)
df -k ~ free 14.5 GiB (< 15 GiB rule). Free space fell from 26.4 GiB (takeover) while this work and other work ran; my contract runs trash their worlds to ~/.Trash, which keeps the bytes on the volume (Trash not emptied, by rule). Nothing of mine is running. Trashed: /private/tmp/zz-ignore -> ~/.Trash/zz-ignore-42775dae-8725-42ef-bbec-d015bdc2db66. Kept for resume: $TMPDIR/t16b-LkTkRJNj (engine clone, verified 91/91).
Owed on resume (each needs >= 15 GiB, checked by the helper before every heavy command):
1. Fresh mutation: ZGW_MUTATION_EVIDENCE_DIR=<attempt-2>/mutation-runs bun run heavy mutation -- perl ... 1500 bun run test:mutation agent-isolation-t16; then a sweep with ZGW_MUTATION_COUNT=500 (0 survivors; EQUIVALENT only with a concrete reason).
2. Units 36 files (list in logs/units36-2.log line 1), contracts 18 files (task-16/logs/contracts-B.log line 1), plan QA from a new scratch copy under home, known failures group D (task-14/attempt-2/run-known-failures-D.txt line 1; the pre-restart known-failures-D.log is not evidence).
3. bunx tsc --noEmit (clone node_modules in, Trash after), engine-boundary.
4. Temp-index scan incl. untracked (didScan:true total 0), evidence files, doneclaim.json, cleanup (Trash $TMPDIR/t16b-LkTkRJNj).

# Todo 16 attempt 2: progress (safe point, main command_seq 168)

State: stopped at a safe point for the production update to 1.2.1-beta. Nothing is running. No commit. Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t16, HEAD fb53d08f plus uncommitted attempt 1 and 2.
Kept temp root (engine clone, for resume): $TMPDIR/t16b-LkTkRJNj (marker file inside). It holds: zgw-contract-engine/ (own revision-3 build from stock, 5.1.79-zgw.3), base/ (candidate clone t02-t14), b/ (base copies of the 5 engine files), n/ (edited copies; n/ dispatch.js already holds the F2 change, see below), helper scripts verify-shared.ts, build-clone.ts, apply-to.ts, check-apply.ts, probe4.ts, cli-home/.

## Done (results; logs in attempt-2/logs/)
- F1 root fix: ownership now comes from the engine store's thread_creations record (new store-worker op thread_creations_of, store method threadCreationsOf, omo.js helper zgwT16). Session-file zgw-agent-thread entries are removed and grant nothing. Fail-first with the verifier's exact forge input on the attempt-1 code: fail-first-forge.log, 11 pass / 1 fail (main listed, secret read, rename ran). After the fix: contract-fix-1.log 12/0.
- F3: the scripted model has received(token, ms); T16-H and T16-F subscribe before thread_send and await the request carrying the token before reading. Contract 3 runs in a row: contract-repeat-1..3.log, 12/0 each.
- F7: T16-H owned binding and handoff on the real engine (engine CLI bind, own report, outbox, ack, handoff; foreign binding refused 3/3).
- F5: engine sentinels now cover dispatch.js (45), the omo.js helper line (22), relocate-session (2). Sweep seed 1176831232: 107/107 killed, 0 survivors (mutation-runs/). The todo-13 loader is generalized (exported buildEngineTree), and t13 guards still pass.
- F2 isolation: one decision point agentSelfThreadOwned(toolName) in the t16 dispatch section.
- Candidate manifest: 12 patches, t16 last, 67 rows (new row gateway-store-worker.mjs). Shipped manifest revision 3 and compat.json unchanged. Shared engine verified 91/91 before the clone.
- Plan QA from a scratch copy under home: plan-qa-home.log 65/0.
- Units, 36 files (incl. F8 agent-collaboration-owner-api, agent-collaboration-tool-permission): units36-2.log 725/0. The first run (units36.log) found 1 failure from my own attempt-1 edit in test/unit/agent-isolation-t01-gate.test.ts that depended on grant order. Fixed by comparing a sorted list.
- Call-path contracts, 18 files: contracts18.log 65/0.
- Known failures (group D, 6 files): known-failures-D.log 11 pass / 19 fail; names are the same as the known 19 (known-failures-D.compare.txt).
NOTE: plan QA, units, contracts and known failures above ran BEFORE the F2 change. Rerun the affected ones after F2 (see owed steps).

## Operator decision F2 (main command_seq 167, decision 3755c9bf, "(나) 만든 thread만"): still to apply
Rule: a registered agent closes or archives only threads it created. thread_close / thread_archive on its own session (omitted thread, "self", or its own id) is refused with code agent_thread_self_refused. Self rename and all other self tools stay allowed.
- Prepared ONLY in $TMPDIR/t16b-LkTkRJNj/n/@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/dispatch.js: agentSelfThreadOwned returns toolName !== "thread_close" && toolName !== "thread_archive"; agentThreadRefusal returns agent_thread_self_refused for a self target the decision point refuses, and agent_thread_not_owned for a non-self target that is not created. NOT yet in the worktree patch or manifest.
- Already in the worktree contract (test/contract/agent-thread-ownership.contract.test.ts): new case "T16-A own session (operator decision, F2)" (eval grant added; two extra sessions of the agent: self archive, self archive by id, self rename, own archive and close, self close from an eval cell inside its own turn, thread_list after, operator abort). Not run yet.

## Next step (first command on resume)
F2 fail-first on the current tree (self rule still allows everything, the same self behavior as attempt 1; the attempt-1 patch bytes were overwritten in attempt 2, so this tree stands in for it; say so in the report):
  cd ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t16 && env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$TMPDIR/t16b-LkTkRJNj/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3" ZGW_CONTRACT_ENGINE_CACHE="$TMPDIR/t16b-LkTkRJNj/zgw-contract-engine" env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- perl -e 'alarm shift; exec @ARGV' 1500 bun test test/contract/agent-thread-ownership.contract.test.ts > .omo/evidence/agent-isolation/8a5b5044/task-16/attempt-2/logs/f2-fail-first.log 2>&1
  Expect: only the F2 case fails (self archive runs; self close ends the turn / removes the session).
  Before each heavy command: df -k ~ (stop below 15 GiB) and fseventsd RSS.

## Owed steps after that (in order)
1. Install F2 into the patch: in host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch, change the same dispatch.js '+' lines as in $TMPDIR/t16b-LkTkRJNj/n (agentSelfThreadOwned doc+body, the refusal loop), or regenerate the dispatch section with: diff -u $TMPDIR/t16b-LkTkRJNj/b/<dispatch> $TMPDIR/t16b-LkTkRJNj/n/<dispatch> (headers --- a/<path> / +++ b/<path>). Then set the dispatch.js patchedSha256 in test/fixtures/agent-isolation-candidate.manifest.json to sha256 of $TMPDIR/t16b-LkTkRJNj/n/<dispatch>. Check: bun $TMPDIR/t16b-LkTkRJNj/check-apply.ts <patch> $TMPDIR/t16b-LkTkRJNj/b $TMPDIR/t16b-LkTkRJNj/n must print SAME for all 5 files.
2. Gateway mirror: align host/omo-bridge/agent-tool-adapters.ts (ownedSession / THREAD_SELF_DEFAULT: close and archive default to self) so self close/archive are refused there too, with the guard "T16 adapters: ... close and archive default to self" updated. Keep it one decision point; record its location.
3. Sentinels in test/unit/agent-isolation-t16.guards.ts: "T16 self decision point" asserts false for thread_close/thread_archive, true for rename/read/send/set_model; "T16 refusal" asserts agent_thread_self_refused for close/archive with {}, {thread:"self"}, {thread:<own id>}, null for rename/read on self, and agent_thread_not_owned for foreign ids. Regions already include agentSelfThreadOwned and agentThreadRefusal.
4. Contract after the change: 3 runs in a row, 13/0 each (contract-f2-repeat-1..3.log).
5. Units 36 files (bun test <list in units36-2.log line 1>), contracts 18 files (list in task-16/logs/contracts-B.log line 1), plan QA from a NEW scratch copy under home (cp -cR the worktree to ~/Developer/zigmini-gateway-wt/.t16b-scratch-<id>, run bun test test/unit/agent-tool-adapters.test.ts test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts there, then Trash it), known failures group D (files in task-14/attempt-2/run-known-failures-D.txt line 1; compare with task-12/verify-attempt-1/known-failure-names.txt; then Trash new .omo/evidence/attachments-293/runtime/model-logs/host-selector-*-ocr.json).
6. bunx tsc --noEmit (APFS clone ~/Developer/zigmini-gateway/node_modules into the worktree, Trash it after), engine-boundary (same command as attempt 1, task-16/progress.md), fresh mutation: ZGW_MUTATION_EVIDENCE_DIR=<attempt-2>/mutation-runs ... bun run heavy mutation -- perl -e 'alarm shift; exec @ARGV' 1500 bun run test:mutation agent-isolation-t16 (fresh seed, 0 survivors; also a sweep with ZGW_MUTATION_COUNT=500).
7. Temp-index scan after the last edit incl. untracked files: GIT_INDEX_FILE=<tmp> git -C <wt> read-tree HEAD; GIT_INDEX_FILE=<tmp> git -C <wt> add -A; GIT_INDEX_FILE=<tmp> ZGW_PORT=1 ~/.bun/bin/zigmini scan <wt> (SECURITY_SCAN_SUMMARY didScan:true total 0).
8. attempt-2 evidence (H/F/A/mutation/cleanup.md, doneclaim.json with F2 rule location, F4/F6 notes, shared-file edits: test/fixtures/agent-child-engine.ts received, test/fixtures/agent-terminal-engine.ts cli/socketPath, test/unit/agent-isolation-t13.guards.ts buildEngineTree, test/unit/agent-isolation-t01-gate.test.ts order fix), cleanup (Trash $TMPDIR/t16b-LkTkRJNj), English report.

## Cleanup at this safe point
- Processes left: 0. Monitors: 0.
- Trashed: 9 model-log files under .omo/evidence/attachments-293/runtime/model-logs/ written by the known-failure run; scratch copy ~/Developer/zigmini-gateway-wt/.t16b-scratch-2cbbdea4.
- Kept: $TMPDIR/t16b-LkTkRJNj (one engine-clone temp root).

## Resume (2026-11-25T23:24:31.463Z)
main command_seq 175 (bug 449): checked all 17 attempt-2 logs: shared cache path 0 times, missing Claude SDK 0 times; own cache has @anthropic-ai/claude-agent-sdk-darwin-arm64/claude. Disk 15.6 GiB. Continuing with step 1 (mutation).

## Final (2026-11-26T01:53:45.094Z)
All owed steps done: mutation fresh seed 1398343697 30/30 and sweep 222097525 145/145 (0 survivors); units36-4 729/0; contracts18-2 62/4 with reruns (see F.md); plan QA 65/0; tsc exit 0; known failures 11/19 same names; manifest re-derived 67/67. Evidence: H.md, F.md, A.md, mutation.md, cleanup.md, doneclaim.json. Temp root and scratch trees moved to ~/.Trash. Last step: temp-index scan (result in the final report).
