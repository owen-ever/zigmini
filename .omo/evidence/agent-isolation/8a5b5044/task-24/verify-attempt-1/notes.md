# Todo 24 verify attempt 1: notes (summary and verdict in ../verify-attempt-1.json)

## Bytes, trees, environment
- Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t24 at d7b96066, 19 changed/new product+test files, uncommitted.
  All 19 match doneclaim.json sourceSha256 (0 mismatch). The worktree's product and test files were never edited by me.
- Own scratch root ~/Developer/zigmini-gateway-wt/t24-verify1-root (outside $TMPDIR). trees/finalg = `git clone --shared` at d7b96066 +
  the 19 files (`diff -rq` against the worktree, excluding .git/node_modules/.omo: empty). trees/headg = pristine d7b96066.
  trees/finp = finalg + my probes; trees/headp = headg + my head probe + the executor's fail-first probe; trees/qag = finalg + the
  task-16 verify-5 probes.
- node_modules: APFS clone (`cp -c -R`) of ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-int/node_modules, symlinked into each
  tree; package.json and bun.lock sha256 equal to the worktree's.
- Engines (own caches, built through the slot launcher from the read-only shared stock, no network): E2 revision-3 source
  5.1.79-4bd5aba13b689e01 (patches from `git archive 5a774c7f`), rev-7 contract engine 5.1.79-a08207ad32a97e5e (this tree's patches).
  Same keys as the executor's. Shared engine digest (path/size/mtime): logs/shared-engine-digest.txt (before = mid = after).
- Every heavy command ran through probes/heavy.sh: slot launcher, perl alarm, `env -i` (HOME PATH USER LOGNAME SHELL TMPDIR LANG
  PI_SESSION_FILE + own engine/cache variables), disk and fseventsd checks before and after (each log's first and last lines).

## Fail-first (executor claims) on my d7b96066 tree
The executor's own probe (failfirst-probe.test.ts.txt), unchanged, in headp (logs/u-probe-head.log, FAILFIRST line): L1 locked forever
(warned, write blocked), L2 incarnation 2 writes while 1 lives and 1's end removes the lock, L3 reused PID locks forever, L4 a session
writes while the live owner is refused; C1 1 sealed file / 0 rows, C2 `.pending-*` left on replay, C3 0 candidates, C4 trash succeeds on
a usable stage, C5 the replacement ("REPLACEMENT") moved. All nine exactly as fail-first.md says. My head probe (u-probe-head2.log):
B-t24-1 4 entries after 3 replays (final: 1); a `.lock` symlink made d7b96066 write the lock record to a file OUTSIDE the knowledge folder
and allowed the write (final: refused, nothing written).

## Lock (KnowledgeLock) - attacks on the final bytes (logs/u-probe-final2.log, 16/0)
- Time / one PID: with a live kernel holder in another process, an epoch mtime, a legacy-shaped record with a dead PID, a dead PID with
  an incarnation and an empty record all leave the lock refused; it frees only when the holder process is SIGKILLed. No time code exists.
- Older-bridge record: a PID-only record naming a live unrelated process is kept (refused) until that process ends, then taken over. No
  wrong takeover is possible: a forged PID-only record over a live kernel holder is still refused (the kernel lock is checked first).
  PID of another user (PID 1): kill(pid, 0) is EPERM and claim() throws (finding F4, pre-existing in d7b96066's live()).
- fd to children: a holder that launched 3 children (Bun.spawn, child_process.spawn, exec) and then crashed leaves the lock free while all
  three children live; control: a child explicitly handed the descriptor keeps the lock until it ends, so the probe can see a leak.
- Replaced path: dangling symlink, symlink to a record outside, directory, FIFO -> lock_failed (no hang, nothing written outside); hard
  link works and the linked file stays; rename race: after the path is renamed away and B takes a new lock, A's next claim is refused and
  A's release does not remove B's file.
- Two incarnations in one process: the second is refused while the first holds; a stale second release of the first removes nothing.
- Mixed versions (P3): the d7b96066/main lock code (verbatim) in a child process and KnowledgeLock refuse each other while alive; the old
  code's release lets the new one in; a SIGKILLed old bridge is taken over (ESRCH); a SIGKILLed new holder is taken over by old code.

## Cleanup - attacks on the final bytes
- Roots: a symlinked agent folder to another work root and a request folder symlinked to an evidence folder are never listed; select-all,
  direct keys (`../../x`, absolute) and crafted ids move nothing; `.collaboration/trash` as a symlink makes the move fail (unsafe_path) with
  nothing outside; `.collaboration` as a symlink makes the scan report `unsafe_path` with 0 items.
- After-scan references: grant (artifact_busy), revoked grant + reader (reader_active), transfer stage (transfer_active), security hold
  (hold_active): all refused, rows stay `staged`, files stay; a control artifact without a new reference moves.
- Unknown/running/open: running -> activation_running, unknown -> activation_unknown (moves refused, select-all moves 0); an open request's
  workspace is not listed and its artifact refused.
- QA-T24-F: EIO while writing a publish leaves a `.pending-*` (deletable, no lock); a stage whose DB commit fails becomes `unknown` and its
  sealed file has no row (deletable, see F6); a refused result commit leaves a DB-less seal (deletable); a real writer process holding a
  pending file keeps it `publish_active` and a move meets `file_busy`; after SIGKILL it is deletable. Select-all with a live writer and an
  older-bridge receipt moved exactly the 4 deletable leftovers into `.collaboration/trash`, kept `publish_active` and `receipt_unknown`;
  file count before = after, every file either in place or in the product trash (nothing deleted).
- No system trash program was ever called (ZGW_TRASH_BIN and PATH tripwire). Static: the only unlink added by the change is the
  incarnation's own `.lock`; no rm/rmdir/Trash call in the cleanup path.

## Findings (details and severity in the JSON)
- F1 P3 premise is false but harmless for the lock: zero-downtime updates (main 2.2.0-beta ships `generationHandoff`) run an old and a new
  runtime generation at once on the same home (bridge and bridge-b); the probe shows the old and the new lock code refuse each other.
- F2 P4 window: during that overlap an old-generation snapshot in flight writes claim.json without requestId; its already sealed files
  are listed as deletable (probe C-P4). Only an operator selection moves them, only into the product trash; the old snapshot then fails.
- F3 agent-control mutation spec: two more pre-existing survivors (scan output lines) with seed 1009578491, identical on d7b96066; plus
  B-t24-2 confirmed (seed 946677185: d7b96066 line 1349 and final line 1387, same mutant, 38/39 and 37/38).
- F4 PID-only record naming another user's process: claim throws (EPERM) instead of refusing; fail-closed, pre-existing.
- F5 artifact selections through housekeeping clean use the re-scan's identity (the candidate id has none), so an identical-bytes
  replacement after the scan is moved; a different-bytes one is refused by the byte check (probe C-artifact-copy-via-clean). The guard
  "artifact file replaced by an identical copy keeps its row" covers only the direct call.
- F6 stage DB-commit failure: the unknown stage stays, its row-less seal is deletable. Judged correct (an unknown stage never replays).
- Unverified (not run): a gateway in a Linux container over a macOS bind mount would not see host flock locks of pending files.

## Mutation anchors and adapted tests
- Six existing test files changed: the cleanup test (T10 rows got the new fields, same assertions), the boundaries and gaps-http guards
  (the identity argument added, same expected errors and HTTP bodies), the housekeeping contract (new scenario G only), and two
  MUTATION_REGIONS edits. No assertion removed or loosened (diff read in full).
- Anchors: gaps-http `!grant.revoked` -> `if (!grant.revoked) return "grant_live";` (same match and values, same rule); agent-compaction
  -> `if (fd === null) return false;` (overlapping session refused) and `const claimLock = ...`; agent-control -> `if (!claimLock()) return`
  (same gate) and the release-ownership line. The old claim-refusal rule (`held && !ours && live`) now lives in
  `if (fd === null) return false;`, which the t24 spec covers (region "if (this.fd !== undefined && this.current(this.fd)) return true;",
  4 lines) and killed in both my runs. The agent-control release anchor is a related but different rule (release only while ours).
