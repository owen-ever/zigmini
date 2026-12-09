# Bug 580: a /loop crash remnant of a registered agent needs the schedule_wakeup grant (work 4b3f7d63)

Branch `fix/loop-wakeup-unknown-source-580-4b3f7d63`, from origin/dev 8515459e. Operator decision (2026-12-09 KST, inbox card):
"허가 확인 뒤 보내기 (권장)": a tick whose source is unknown is sent only after the `schedule_wakeup` grant check, and not sent without it.

## Cause (CONFIRMED: code flow and a failing guard)

Files are the stock 5.1.79 engine plus the t17 patch (`host/omo-check/patches/omo-5.1.79-agent-isolation-t17.patch`).

1. `loop/scheduler.js` `onDue` sends a tick and stores the loop as `running` or `queued` with `pendingWakeup: null` (the wake is used).
2. A host that stops while that tick is in flight leaves this state. At the reopen, `restore()` treats it as a crash remnant
   (`isInFlight(entry)`) and sends one recovery tick.
3. The t17 `wakeupSourceOf(entry)` returned `pendingWakeup?.source ?? null`, so the recovery tick had `wakeupSource: null`.
4. The t17 `dispatchTick` mapped everything except `"model"` to source `loop` (the owner's own loop), and `agentWakeAdmission`
   checks no grant for `loop`. So a wake the agent set with `schedule_wakeup` ran once after a restart, even with that tool revoked.

## Fix

- `wakeupSourceOf(entry, recovery = false)`: `restore()` passes `true`, so a dynamic loop's recovery with no wake left gets
  `"unknown"`. A fixed loop's remnant (the owner's schedule) and a dynamic loop's first tick keep `null`.
- `dispatchTick`: `"model"` or `"unknown"` -> source `loop_wakeup`. The grant check is the existing `agentWakeAdmission`
  (`checkExternalToolStart` for `schedule_wakeup`); nothing is copied.
- A refused tick sends nothing. Its `agent-wake-refused` session entry now carries `wakeupSource` (`"unknown"` here).
- Ungoverned sessions (main, work, CLI) get `undefined` from `agentWakeAdmission` and are unchanged.
- Engine manifest revision 18 (`5.1.79-zgw.18`). Revision check on 2026-12-09: origin/dev and every local and origin branch have at
  most 17; the open works (ef581051, 3d8d2d11, 316abef3) change no engine file.

## Hash derivation

A scratch replay (outside the repository) applies the manifest's 39 patches to the stock 5.1.79 tree with the repository's own
`src/engine/apply-patch.ts` and compares all 172 `originalSha256` and `patchedSha256`.

- Check first, revision 17 as committed: `CHAIN files=172 patches=39 diffs=0`.
- With the fixed t17 patch: two patched hashes differ, `loop/index.js` (`78eb8298...`) and `loop/scheduler.js` (`8c2fc5fd...`).
- After writing them into the manifest: `diffs=0`. The candidate fixture takes the same two values; the pre-t14 and baseline
  fixtures list no loop file. t17 patch sha256 `2f4645c8...` (compaction pin).

## Fail before, pass after (t17 ENGINE_GUARDS)

The guards ran in a clean environment (`env -i` with HOME, PATH, USER, LOGNAME, SHELL, TMPDIR, LANG) through a scratch runner that
imports `test/unit/agent-isolation-t17.guards.ts` and calls each guard, without `bun test` (the test slot was held by another work's
exclusive mutation run). The same guards run under `bun test` in `test:all` and in the mutation run below.

| Run | Patch | Result | Record |
| --- | --- | --- | --- |
| fail-before | t17 as on origin/dev | 2 of 17 fail | `runs/fail-before-t17-guards.txt` |
| pass-after | fixed t17 | 17 of 17 pass | `runs/pass-after-t17-guards.txt` |

Fail-before details:

- `bug 580` guard: with no `schedule_wakeup` grant, the agent's remnant was delivered (`delivered: ['loop-1']`) and nothing was
  refused. This is the bug.
- `F1-r4, bug 580` guard: the remnant's `wakeupSource` was `null`, expected `"unknown"`.

## Test cases (operator's list)

| Case | Guard | Expected |
| --- | --- | --- |
| (a) no grant -> not sent | `bug 580` | no delivery; one `agent-wake-refused` with `loop_wakeup`, `unknown`, `agent_wake_not_granted:no_grant` |
| (b) grant -> sent | `bug 580` | one delivery, no refusal |
| (c) the owner's /loop continues | `bug 580` (ungoverned session), `F2 R4-r3` (owner fixed-loop remnant with no grant) | delivered, no refusal |
| (d) known sources unchanged | `F1-r4, bug 580` (fixed, first, model, keepalive, overdue model at restore), `F2 R4-r3` (agent wake refused without grant, held until bind) | as before |

New guard cases: 1 (`bug 580`); 2 changed. All are in `ENGINE_GUARDS`, which the t17 mutation spec runs against every mutant, so
every new case is a mutation guard (100 percent, rule: 20 percent or more).

## Mutation (local, before the dev merge)

`bun run heavy mutation --clean-env -- bun run test:mutation agent-isolation-t17` on 658f7bc9, new random seed.

- Seed 1683118954, sample 40 of 48 candidates, 0 excluded, killed 40/40, 0 survivors (`runs/mutation-t17.txt`,
  `../mutation/2026-12-09T094210.382Z-agent-isolation-t17-seed1683118954.json`).
- The run used the contract engine `5.1.79-zgw.18`, built from the revision 18 manifest by `host/omo-check/check.ts`.
- The mutation regions now anchor `wakeupSourceOf(entry, recovery = false)`. Five sampled mutants hit the bug 580 lines, and
  each was killed:
  - `recovery = true`: killed by the `F1-r4, bug 580` guard.
  - `entry.kind !== "dynamic"`: killed by the `F1-r4, bug 580` guard.
  - The two equality flips on the `source` line: killed by the `F2 R4-r3` guard.
  - The `"unknown"` literal swap: killed by the `bug 580` guard.

## test:all run 1 (658f7bc9): exit 1, known bug 572 only

`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all`, 18:42-20:05 KST (`runs/test-all-1-summary.txt`).

- tsc 0. Unit: shared 397 files and 5 alone files, `failed=none`.
- Contract (engine `5.1.79-zgw.18`, built by `host/omo-check/check.ts` from the revision 18 manifest): shared 139 files, 555
  pass, 1 skip (the existing packaged beta7 case), 1 fail; the 3 alone files pass. `TREE_CHECK result clean`.
- The one fail is `(fail) (unnamed) [6460.48ms] a beforeEach/afterEach hook timed out`, right after the last shared file
  (`work-stop-evidence`, all of its cases pass). This is bug 572 exactly (patch notes: the preload's global afterAll passes Bun's
  5 s hook limit after the last shared contract file; first seen at 5649 ms). No named test failed. This work does not touch
  `test/preload.ts` or the compile cache. Bug 572 is not fixed here (out of scope); a second run decides the gate.

## Final gate and dev merge

- Runs 2 to 4 of this branch were cancelled before a result, each because other works' merges (ef581051 code, 4e45045c docs
  with a CHANGELOG conflict, then bddb2dc5) made the tested tree stale while it waited for a test slot. Run 4 had just started;
  its log shows 7 `t08_engine_clone_failed` lines (`cp -cR` ending with empty stderr) printed right before the cancel's SIGHUP.
  Cause estimated: the cancel signal stopped the `cp` children. Run 1 passed every unit file on 658f7bc9.
- Work bddb2dc5 (bug 573) merged this branch at 9873b5e8 (658f7bc9 fix, 4923b1f5 evidence) into its branch and ran
  `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` on 3c3ba379: contract engine `5.1.79-zgw.18`,
  unit shared 400 and alone 5 `failed=none`, contract shared 140 and alone 3 `failed=none`, `TREE_CHECK result clean`, exit 0,
  0 fail lines (`.omo/evidence/bug573-work-report-tail-bddb2dc5/test-all-verdict.txt`). Bug 572 did not appear there.
- bddb2dc5 merged to dev at 753d2c37, so the 580 code reached dev with it. This branch then merged origin/dev 753d2c37
  (472722ac, CHANGELOG takes dev's text); its tree equals origin/dev. The last commit adds only this evidence section.
