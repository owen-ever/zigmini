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
