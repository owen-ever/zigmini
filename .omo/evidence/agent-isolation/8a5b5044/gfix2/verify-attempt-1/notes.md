# gfix2: independent verification, attempt 1 (gateway work 8a5b5044, wave 5)

Verifier: senpi-task st_01a24588, Claude Opus 5.5 (claude-opus-5-5). This was verification only. I edited no product or test file in the worktree and committed or pushed nothing. Evidence is in this folder (logs/, probes/, mutation/) and in gfix2/verify-attempt-1.json. The manual-QA matrix is gfix2-manual-qa.md.

Target: worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-gfix, branch feat/agent-isolation-8a5b5044-w5-gfix, HEAD 7e677267, with an uncommitted change of 3 test files plus the gfix2/ evidence. Plan: ~/Developer/zigmini-gateway/.omo/plans/agent-isolation-review-20261114.md. Todos 1, 11 and 16 were read, along with the shared verification strategy (clean env, slots, limits, cleanup, mutation rules).

## 0. Bytes and scope

- The sha256 of all 3 changed files equals doneclaim.json `sourceSha256` and logs/final-bytes.sha:
  - test/fixtures/agent-memory-identity.ts: e44ddb54...
  - test/unit/agent-isolation-t01.guards.ts: cbb7e5c7...
  - test/unit/agent-isolation-t11.guards.ts: 47fb1a65...
- `git status --short` shows only those 3 files as modified (M) and gfix2/ as untracked. `git diff --stat` reports 3 files, +66/-7. Nothing changed under src (including src/engine/compat.json), host (patches, manifests and the adapters), android, assets, scripts, package.json, bun.lock, CHANGELOG.md or docs (including patch notes). No test/fixtures/*.manifest.json changed.
- My trees live under ~/Developer/zigmini-gateway-wt/gfix2-verify1-root, which is removed at the end:
  - `pristine` = `git archive 7e677267`.
  - `final` = pristine plus the 3 files. `diff -rq` against the worktree, excluding node_modules/.git/.omo, is empty.
  - `finalgit` = a git clone checked out at 7e677267 plus the 3 files, used for the unit suite (see §4).
  - Each tree's node_modules is an APFS clone of the int worktree's (package.json and bun.lock sha256 equal).
- Engines are my own builds outside $TMPDIR, made offline from the read-only shared stock 5.1.79:
  - E2 r3 (5.1.79-zgw.3, patches from `git archive 5a774c7f`), used as AGENT_TOOL_ENGINE_SOURCE. Its digest was 47ab2f01... before and after every heavy command.
  - Contract engine zgw.10 (key 5.1.79-3be88f96dda4a94a). Its digest moves only through its last-used stamp.
  - The shared engine digest was c45e90bd... at the start and at the end.
- No bug-449 message occurred.

## 1. t11 suite (M-CTRL fix)

### 1.1 What changed: test infrastructure only

The diff was read hunk by hunk.

- **cloneTree**: the engine clone is one `clonefile(2)` call through bun:ffi, with `cp -cR` as the fallback.
- **enginePath**: the fixture puts a world-local `git` script ahead of the /usr/bin/git trampoline.
- **SEEDED = "guard-own"** replaces `guard-b` (the attacker in the cross-agent guard), `guard-prompt` (the turn guard) and `guard-restart` (the restart guard).

No assertion, limit or timeout changed. The mutation spec (timeoutMs 240000, budgets and counts) is untouched. So are MEMORY_WAIT_MS, the 30 facts turns, MUTANT_TIMEOUT_MS and mutation-run's file and total limits. Every `strictEqual`/`ok`/`deepStrictEqual` line in the guards is byte-identical apart from the agent id argument.

### 1.2 Does clonefile really run, and does it copy the same tree? (logs/clone-check.log)

- I ran guard 0 with a PATH whose first `cp` always fails:
  - final: the engine is built and the guard passes (engine ready in 2522 ms). The clone can only have come from clonefile.
  - pristine: fails with `t11_engine_clone_failed: fake cp refused ...`. This is the control.
- clonefile of the 35,147-entry E2 tree took 297 ms (rc 0); `cp -cR` of the same tree took 4951 ms.
- Both copies have identical names, modes, sizes and symlink targets, and identical sha256 content for all 31,675 files. The mtime is preserved in both.

### 1.3 Is the git wrapper the same git, and can it leak? (logs/git-wrapper.log, probes/git-wrapper.sh.txt)

- Same binary and behavior:
  - The wrapper text the fixture writes is `exec '<xcrun --find git>' "$@"`, which here resolves to the CommandLineTools git.
  - `--version` (2.54.0, Apple Git-157), `--exec-path`, `--html-path` and `--man-path` are identical to the trampoline's.
  - Both install the same 14 template hook samples on `git init`.
  - The same commit (fixed dates) gives the same commit id. Subcommands get the same libexec prepended.
- One difference (finding I-GITENV): the xcrun trampoline injects 4 variables into git's own environment that the wrapper does not: CPATH, LIBRARY_PATH, MANPATH and SDKROOT.
  - Only git children (hooks, aliases, pagers) would see them.
  - No `core.hooksPath` or memory-repo hook is configured by the engine. A grep for those variables in the engine finds only SDK and transport files, none related to git.
  - The t11 kill matrix is identical (below).
  - So this has no observable effect here. The test environment simply no longer mirrors the trampoline's env exactly.
- No leak:
  - The script lives in `join(world.temp, "bin")`, inside the world's own temp folder, which disposeEngine removes.
  - Only the engine child's `env.PATH` gets it. process.env.PATH is unchanged.
  - It is enabled only when `Bun.which("git")` is exactly /usr/bin/git on darwin.
  - After all my runs, no zgw-t11-engine or zgw-v1guards folder of mine is left (cleanup).
- Per-call time over 50-call loops (including `env -i` startup): trampoline 13.3-13.5 ms, wrapper 11.0-11.2 ms.

### 1.4 Reusing the seeded agent: alone, shuffled, and per-guard kills

Results are in logs/order-batch.log and order-batch-summary.txt, logs/matrix-batch.log, logs/matrix-compare.txt and logs/order5.log.

- **Each guard alone** (9 guards, fresh engine and world each): on final 9/9 pass and on pristine 9/9 pass. That includes guards 3, 5 and 6, which on final then seed guard-own's repository themselves.
- **Shuffled orders**, the same 6 orders on both trees:
  - `8..0` (reverse) and `4,8,6,1,3,0,7,5,2`: guard 5 fails on BOTH final and pristine.
  - `6,3,5,0,1,2,4,7,8`, `6,5,3`, `1..8` (no seeder) and `5,6,3,0`: all pass on both.
- **Cause of the guard 5 failure** (probes/order5.ts.txt): after guard 7 or guard 8 (both prompt a main session), a later main turn no longer carries "offer a one-line tour". Agent own-memory stays true and the agent tour stays false; only `main_has_tour` flips. This is identical on pristine (where guard 5 uses its own guard-prompt agent). So it is a pre-existing order dependency of the turn guard on the main session's first-turn tour, unrelated to SEEDED (finding I-ORDER).
- SEEDED adds no order dependency:
  - With guard 0 run after 6, 3 and 5 (`6,3,5,0,...`), it still passes on final even though guard-own already has files and a legacy binding.
  - Guards 3, 5 and 6 pass with no seeder run at all (`1..8`, `6,5,3`).
- **Kill matrix**: every one of the 16 engine mutants, plus the control, run on both trees.
  - Suite part: all 9 guards in suite order in one engine, every guard run even after a failure. The failing-guard sets are identical for all 17 rows (0 differences).
  - The sole killers are unchanged:
    - mutants 5 and 6 (line 5): restart guard 6
    - mutant 7 (line 5): rootless guard 2
    - mutants 11 and 12 (line 20): turn guard 5
    - mutant 13 (line 29): facts guard 7
    - mutant 15 (line 38): background guard 8
  - My per-mutant failing-guard counts equal the executor's matrix-before/after.jsonl (0 mismatches).
  - Alone part: the seeder guard 0 and the three reusing guards 3, 5 and 6, each alone on a fresh engine against every mutant, on both trees. Kill sets are identical on final and pristine (68/68 rows). For every guard, the alone kill set equals its in-suite kill set (0 mismatches). The restart guard alone still solely kills mutants 5 and 6, and the turn guard alone still kills 10, 11 and 12. Reuse therefore hides no defect the fresh agents caught.

### 1.5 Control time (logs/m-control-pairs.log)

- Method: 6 interleaved pairs in one exclusive mutation slot, each with a fresh random seed shared by pristine and final. The order alternates: pristine first in odd pairs, final first in even pairs. `ZGW_MUTATION_COUNT=1 bun scripts/mutation-run.ts agent-isolation-t11`.

| Pair | seed | pristine ms | final ms |
| --- | --- | --- | --- |
| 1 | 703548908 | 21516 | 15477 |
| 2 | 639930522 | 22182 | 15763 |
| 3 | 634948929 | 21496 | 15609 |
| 4 | 1388003462 | 21709 | 15170 |
| 5 | 1168837648 | 22429 | 15088 |
| 6 | 46711313 | 22949 | 15249 |

- Final, all 9 observations of mine:

| Run | Control ms |
| --- | --- |
| 6 pairs | 15088-15763 |
| exhaustive | 15183 |
| fresh seed 1 | 16469 |
| fresh seed 2 | 16240 |

- The maximum is 16469 ms, 68.6% of the 24000 ms ceiling, so the margin is 31%. The mean of the 6 paired runs is 15393 ms against 22047 ms on pristine (-30%).
- Pristine stayed at 89.6-95.6% of the ceiling, which matches the M-CTRL finding.
- Every final run passed; none hit `mutation_control_slow`. The executor's numbers (14978-18282 ms) agree.

### 1.6 t11 mutation on the final bytes

| Run | Result | Log / evidence |
| --- | --- | --- |
| exhaustive, seed 1111, count 99 | gateway 1/1, engine 16/16, control 15183 ms, file 237 s (inside the 300 s file limit), exit 0 | logs/m-t11-exhaustive.log, mutation/t11-exh/ |
| fresh seed (runner-chosen) | gateway 1480696065 1/1, engine 1165662827 10/10, control 16469 ms | logs/m-t11-fresh-1.log, mutation/t11-fresh/ |
| fresh seed (runner-chosen) | gateway 961270898 1/1, engine 1129118587 10/10, control 16240 ms | logs/m-t11-fresh-2.log, mutation/t11-fresh/ |

## 2. B-t26-2: the new guard `T01 relocation: ...`

- The rule is in host/omo-bridge/agent-tool-adapters.ts:438-441 (`case "relocation_target"`). The t01 region spans 4 lines. It enumerates exactly 4 mutants: 440 equality-flip, 440 statement-deletion, 441 equality-flip and 441 statement-deletion (logs/t01-relocation-mutants.txt).
- **Fail-first by hand mutation** (logs/t01-handmut.log; probes/mkmut.ts.txt edits the real adapters file in a cloned tree; `bun test test/unit/agent-tool-catalog.test.ts`):
  - Unmutated: final 40/0, pristine 39/0.
  - Each of the 4 runner mutants, plus 2 extra adversarial mutants (dropping the destination from the resource; loosening the check to `a.target === undefined`, which admits numbers and ""), gives final 39 pass / 1 fail. The only failure is `T01 relocation: ...`.
  - On pristine, all 6 give 39/0, i.e. they survive.
- **It tests the real rule**: the guard builds both tools from their real registrations through `registrationOf` and calls the loaded tree's own `adapters.authorize`/`run`. A mutation of the adapters file is what makes it fail, so it is not a copy.
- **Exhaustive t01** (seed 3333, slices 1..10, logs/m-t01-exhaustive-*.log, mutation/t01-*):
  - final: 163/163 killed, 0 survivors.
  - pristine: 159/163, with exactly the 4 adapters 440/441 mutants surviving.
  - On final, those 4 are each killed by `T01 relocation: ...` (from the evidence JSON).
- **Fresh t01 seeds**: 131106730 20/20 and 387726288 20/20.

## 3. Gates on the final bytes (one slot per command, clean `env -i`, own engines)

| Gate | Result | Log |
| --- | --- | --- |
| tsc 7.0.2 `--noEmit -p .` | tsc_exit=0 | logs/g-tsc.log |
| t01/t11 guard and contract files (agent-tool-catalog, agent-isolation-t01-gate, agent-isolation-t11, agent-memory-identity contract) | 55 pass / 0 fail | logs/g-t01-t11.log |
| facts and background contracts | 2 pass / 0 fail | logs/g-facts-background.log |
| ownership `--rerun-each 3` | 48 pass / 0 fail | logs/g-ownership-x3.log |
| known-failure group (5 files) | 9 pass / 19 fail. The 19 names equal pristine 474dcca5's (gfix/verify-attempt-1/logs/g-known-pristine.fails.txt): `diff` empty | logs/g-known.log, logs/g-known.fails.txt |
| whole unit suite, git tree | see §4 | logs/g-units-git.log |
| pre-existing pair (engine-compaction-original-lab + agent-isolation-t12), final and pristine | both 15 pass / 1 fail. The failure is `bug 418 lab engine ...` with the same `engine_hash_mismatch:.../rpc/session-router-close.js` on both trees; T12 passes alone on both | logs/g-preexisting-final.log, logs/g-preexisting-pristine.log |
| mutation t11 / t01 | §1.6, §2 | |
| zigmini scan | §5 | logs/scan-*.log |

## 4. Whole unit suite

- First run, in my `git archive` tree `final` (logs/g-units-archive-tree.log): shared 6393 pass / 6 fail, and private-strings.test.ts alone 26/2. The 6 extra failures are artifacts of that tree having no `.git`: `git ls-files` and `rev-parse` fail with `git_ls_files_failed` and `not a git repository` (doc links, tracked-file privacy, reachable-commit privacy, exceptions, Finder/osascript and Trash scans). It is not a valid gate run.
- Gate run, in `finalgit` (a git clone at 7e677267 plus the 3 final files; `diff -rq` against `final` is empty; logs/g-units-git.log): `bun scripts/test-split.ts unit` gives shared 387 files 6397 pass / 2 fail, and all 5 alone files exit 0 (8/0, 35/0, 9/0, 28/0, 21/0).
- The 2 failures are `T12 generate_image sends references ...` and `bug 418 lab engine ...`, the same 2 as the executor and as the todo-26 and reflect verifiers on their bases. Run with only their own two files, both trees give 15 pass / 1 fail. On each tree the 1 failure is bug 418, with the same `engine_hash_mismatch`, and T12 passes (logs/g-preexisting-*.log). Both are pre-existing; neither file imports the 3 changed files.

## 5. Privacy scan

`~/.bun/bin/zigmini scan <clone> --scope tracked` (probes/scan.sh.txt) runs with a temporary GIT_INDEX_FILE in a git clone at 7e677267. The index holds the 3 changed files plus the whole gfix2/ folder, including this verify-attempt-1 folder and verify-attempt-1.json.

- scan-1: exit 0, didScan true, total 0, baseline revision 6 verified. 225 files staged: 3 product, 222 evidence (112 of them in verify-attempt-1). Worktree index 6b8c4fe2... before and after (logs/scan-1.log).
- scan-2: run on the final evidence; see logs/scan-2.log.

In both scans the worktree index hash is the same before and after.

## 6. Executor evidence checked

- The executor's matrix-before/after.jsonl have 17 rows each with identical failing-guard sets, which my matrix reproduces.
- c-t11-pairs.txt, m-t11-after-all.log, m-t01-after-all.log (10 slices, 51+112 = 163 killed), m-fresh.log and scan.log (didScan true, total 0, revision 6, worktree index unchanged) all match their summaries in F.md and mutation.md.
- Finding I-EVID: probes/README.txt lists heavy.sh, build-e2r3.ts, build-engine.ts, engine-digest.sh, list-mutants.ts, time-calls.ts, time-build.ts, gates.sh and mgates.sh, but probes/ contains only clone-time.ts.txt, matrix.ts.txt and time-guards.ts.txt. The gate commands can still be recovered from each log's `cmd=` line.

## 7. Findings

- **F-T11 (confirmed, not blocking)**: the M-CTRL fix holds.
  - Control time is 15088-16469 ms on final (max 68.6% of the ceiling) against 21496-22949 ms on pristine.
  - No limit, timeout or assertion changed.
  - Per-guard kills are identical to pristine, in suite order and alone.
  - clonefile is really used and gives an identical tree.
  - The git wrapper runs the same git and stays inside the world.
- **F-T01 (confirmed, not blocking)**: B-t26-2 is fixed.
  - The new strict guard fails-first on every former survivor plus 2 extra hand mutants and survives nothing on final (163/163).
  - It is the only t01 guard that sees the rule, and pristine shows the 4 survivors.
- **I-GITENV (low, not blocking)**: the wrapper omits the 4 variables the xcrun trampoline injects into git's own environment (CPATH, LIBRARY_PATH, MANPATH, SDKROOT). There is no effect on the engine's git use: no hooks are configured and the commit ids, templates and exec path are identical. The fixture comment ("same binary ... exec path and templates") is accurate, but "cannot change behaviour" holds only for git itself, not for its children.
- **I-ORDER (info, pre-existing)**: guard 5's main-tour assertion fails if guard 7 or 8 ran before it. This holds on pristine too, so the suite relies on the suite order there. Possible follow-up: give guard 5's main check its own fresh main context.
- **I-EVID (low, not blocking)**: as described in §6.

## 8. Cleanup

- Every heavy command ran through ~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/heavy-dev/host/heavy-slot.ts (probes/heavy.sh.txt) with a perl alarm, under a clean `env -i` (HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 PI_SESSION_FILE) and with `env -u ZIGMINI_HOME -u ZGW_HOME`. I waited on each one in 50 s foreground pieces (probes/waitn.sh.txt).
- Two process-rule incidents, both mine, both cleaned up:
  1. My first matrix start was backgrounded with `&` and died with its call before taking a slot (no log, no process).
  2. I stopped the second start myself, while its first probe was running, to restart it with a longer tool deadline (logs/matrix-batch-aborted.log, exit 143). Its engine host processes (3 daemonized host-lifecycle processes in my own temp folder, created at the same second as my probe) exited on their own within seconds. I removed my 2 temp folders (<tmp>/zgw-t11-engine-XZALYp and zgw-v1guards-AB4LTk) after an absolute-path check.
- The pristine fake-cp probe failed by design before engine start and left 2 own temp folders (zgw-t11-engine-hS0lAw, zgw-v1guards-NZd5jx). No process used them; I removed them the same way.
- My first order5 run timed out while waiting for a test slot (exit 142, never started; logs/order5-slotwait-timeout.log). I re-ran it in the gate chain (logs/order5.log).
- Disk free never went below 64 GiB (lowest free_kib about 67.4 M). fseventsd RSS peaked at about 62 MB, and the longest post-run fseventsd wait was 12 s. No stop condition was hit.
- ~/.zigmini was written only by the slot launcher and the scan. ~/.zigmini/data was never opened. Production was reached only through the read-only revision check of the scan. There was no real network or tailscale. All models were fixtures.
- Git: nothing committed or staged in the worktree index (the scan stages in a separate clone with a temporary GIT_INDEX_FILE; the worktree index hash before and after is in each scan log). Hooks were not touched.
- The scratch root ~/Developer/zigmini-gateway-wt/gfix2-verify1-root (trees, engines, mutant trees, scan clones) is removed after the last scan, after an absolute-path check.
