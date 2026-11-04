# Gate review - housekeeping todos 3, 4, 6, 7

Branch feat/housekeeping, diff d5f23189..HEAD (merges of feat/housekeeping-t3/t4/t6/t7). No ulw attempt dir (toolkit status returned no currentAttemptDir), so this file uses the fallback path.

recommendation: APPROVE

blockers: [] (no acceptance criterion of todos 3, 4, 6, 7 fails)

originalIntent: Port the six existing cleanup kinds to the housekeeping collector contract without changing their rules, and add three new gc collectors (orphan test process, worktree, docker image + build cache) that only act on hard evidence, never delete permanently outside the documented cases, and never use SIGKILL, shells or timers.

desiredOutcome: Same candidates as before for the six old kinds; rpc-daemon stopped automatically by engine.scan; new collectors keep anything living, unmerged, dirty, protected or unreadable; worktrees go to the Trash plus `git worktree prune`; docker images are untagged with `docker image rm` (no -f); build cache is info only.

userOutcomeReview: Met for the scope of these todos. The collectors are not yet registered or wired into main.ts; that is todo 5 by the plan, so the operator sees no change yet.

## Checked (all reproduced here, not taken from the executor reports)
- Rules unchanged vs fd5ccdd4:src/gc.ts. backupCandidates, omoCandidates, updateCandidates, tempCandidates, agentTrashCandidates, daemonCandidates, parseRpcUnits, inside, guarded, linkTarget, PROTECTED_SEGMENTS, the retention constants and the reason texts are textually identical in src/housekeeping/collectors/*.ts and shared.ts. The order of findCandidates (backup, agent-trash, omo, update, temp, daemon) and the npm-only/root-guard filtering match GC_COLLECTORS plus gcCollector.listed (shared.ts:121-126, registry.ts:23).
- src/gc.ts holds no rule logic; it re-exports the rules and builds report/clean on GC_COLLECTORS. report() never calls act, so it never sends a signal (gc.ts findCandidates/report).
- MUTATION_REGIONS: a scratch enumeration of test/unit/gc.guards.ts and settings-text.guards.ts regions ran without mutation_anchor_missing (151 and 36 mutants). The EQUIVALENT id `src/housekeeping/collectors/rpc-daemon.ts#statement-deletion#0#return null;` exists and is the catch `return null` of parseRpcUnits (rpc-daemon.ts:26), so the reason still holds. No other guard or mutation file points at src/gc.ts anchors that moved.
- Must NOT grep over src/housekeeping and src/gc.ts: no SIGKILL, setInterval or setTimeout, shell, `worktree remove`, branch deletion, `-f`, or `builder prune`. The only rmSync is trash.ts:49 (todo 2's documented checkout db-backup fallback). The only prune is `git worktree prune` (worktree.ts:140), which the plan allows. Every spawn uses an argument array.
- Tests (clean env, `bun test` on gc.test.ts and housekeeping-{ported,orphan,docker,engine,worktree}.test.ts): exit 0, 95 pass, 0 fail, 263 expect() calls.
- Evidence task-3/4/6/7.md: no `/Users/`, user name or home absolute path. Commit authors are the noreply identity.
- tempPaths probe: `/private/var/...` and `/var/...` forms of zgw-/zigmini- are both extracted; an unrelated `/var/.../other` is not.

## Acceptance criteria per todo
- T3: gc.test.ts and gc.guards.ts cases unchanged, and only the anchor and EQUIVALENT lines moved (diff). Anchors resolve. The new test shows rpc-daemon acted on scan("start") without a selection (housekeeping-ported.test.ts:51-56) and db-backup not acted on scan (:58-67). QA happy: same 7 candidates as findCandidates (:69-76). QA failure: unreadable current link (:102-106). PASS. `bun run test:mutation` itself was not run (forbidden here; todo 15 owns it).
- T4: every acceptance case is in housekeeping-orphan.test.ts: act (:56), ppid != 1 (:71), path exists (:76), protected (:92), ps null (:102). The code sends SIGTERM only (orphan-test-process.ts:202). PASS.
- T6: real temp git repo. Merged -> act, folder in the fake Trash, worktree list no longer shows it, branch kept (:81-96). Unmerged (:107), untracked (:129), ignored evidence png/log (:140), process inside (:162, plus a real lsof case :171), unfinished work (:184), younger than 7 days (:196), main worktree never listed (:98). PASS.
- T7: dev, previous and in-use images kept (:54, :62, :70). Other tag -> `image rm` without -f (:99-108). Build cache never acted on even when selected (:151-164). PASS.

## Worker decisions judged
- t4 "stop only when every temp path is ENOENT", the /private forms, the judge re-reading ps (pid reuse via an args compare), and the protected pids including the omo/current target are all stricter than the table row and consistent with it. Accepted.
- t6 merge check against the local `dev` ref: the plan text says `dev`. Age from the folder mtime: the plan says "folder mtime". Accepted.
- t7 protected tags filtered at find and checked again in judge and act: defensive but cheap, and the plan says judge holds the safety rules. Accepted.
- t3 shared.ts added to avoid an import cycle; registry order = the old /api/gc order. Acceptable: the plan table has no order contract, and keeping the old order preserves the /api/gc response.

## Notes (not blockers; no criterion violated)
- N1: The mutation coverage of the gc suite shrank. The npm-only check and the guarded() root filter used to sit inside the `findCandidates` region and are now in `gcCollector` (shared.ts:121-126), which no MUTATION_REGIONS entry covers. Todo 15 should add `export function gcCollector` to the regions.
- N2: The /private form of tempPaths has no unit test (only a scratch probe here).
- N3: The candidate `reason` strings of docker-image ("old_tag") and docker-build-cache are machine tokens, not localized Text; the web labels in todo 13 must translate them.
- N4: orphan-test-process.act and the rpc-daemon act do not re-judge themselves; they rely on the engine's find+judge just before act (the engine contract). worktree.act re-judges itself. This is consistent with the plan.
- N5: Tests use rmSync for their own mkdtemp roots (worktree test afterEach). This is the repo norm (76 unit test files) and outside the production Must NOT scope; the plan's verification line "temp folders moved to Trash" reads as stricter. Recorded for F1.
- N6: Remove-ai-slops/programming pass: no tautological or deletion-only tests. The property-table tests (orphan :48, worktree :76) are small and pin values the engine consumes (confirmation, triggers). No unnecessary production parsing beyond what docker/ps/launchctl need.

## Evidence gaps
- No mutation run (out of scope for this review; todo 15).
- The code review report and the manual QA matrix were not provided to this reviewer, so their skill-perspective coverage could not be confirmed.
- The collectors are not registered or wired (todo 5), so there is no end-to-end check through the API yet.
