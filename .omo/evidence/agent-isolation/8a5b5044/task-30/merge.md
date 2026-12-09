# Task 30 Phase 0: integration merges

Worktree `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t30`, branch `feat/agent-isolation-8a5b5044-w5-t30`, base `9a446aed`.
Author and committer of both merges: owen-ever, no Co-authored-by trailer. Hooks ran normally.

## (a) gfix2

- Source: `feat/agent-isolation-8a5b5044-w5-gfix` at `3f2e3c80b1fa719c34d9b2dc1a8262acec325a28`.
- Merge commit: `7c3fcdfab41e524dcebe1fc91d83228d402cb224` (`--no-ff`). No conflicts.

## (b) origin/dev

- `git fetch origin`; origin/dev = `693ebcbed62531b81c076ff910139e0abb2283dd` (unchanged from the brief). Merge base `0c277c16b53c0ab0fc4f2a811653a10ccd2800df`.
- Merge commit: `b4bf99dc69ecc9527261aae846d9ec36b2825976` (`--no-ff`, parents `7c3fcdfa` and `693ebcbe`).
- Files changed by both sides: CHANGELOG.md, docs/patch-notes-next.md, src/hub.ts, src/main.ts, src/work-watch.ts, src/work.ts. Text conflicts in 3 files. The rest merged automatically, and I read each of them for meaning conflicts.

### Text conflicts

| File / hunk | Ours (agent isolation) | Theirs (dev, bugs 421/412) | Resolution |
| --- | --- | --- | --- |
| `src/hub.ts` `Hub.interrupt` (around line 3168) | Agent Stop: in-flight admissions, durable OWNER_STOP marker, endHeldOnOwnerStop, idle agent session stop, then the early return | `if (convId === "main") this.providerRetries.cancel(convId);` then the old early return `if (!rt.sessionId \|\| !rt.running) return;` | The dev cancel line comes first, right after `const rt`, so a main Stop cancels a scheduled provider retry on every path, including idle. Our full Stop logic replaces the old early return (ours had already replaced it). Main has no `agentId`, so the two sets of changes act on different conversations. |
| `src/hub.ts` `ensureSession` (around line 4479) | `managed` from openSession; `reported` durable id; todo-16 identity refusal (close the session and throw) | `let revision`; bug 412: a cold empty main restores the saved global model through `zgw.set_model` before the handle publishes, then re-reads `revision` | One `.then`: stale check, then our identity refusal, then dev's bug-412 restore, then the shared binding code. `revision` is now `let`, so the 412 block can update it. The identity refusal only runs for managed agents, and the restore only runs for main. |
| `src/work.ts` `WorkRouterOptions` (around line 134) | `onLifecycle?` | `onProviderRetry?` | Both members kept. |
| `src/work.ts` reconcile read (around line 1125) | `onRuntime` + `onLifecycle` right after `replies.observe` | Removed `onRuntime` there and moved it to the end of the read, after decisions and the provider-retry observation | `onRuntime` is at dev's new place. Our `onLifecycle` moved with it, right after it, so the pair still reports together after the read's facts are applied. The other `onRuntime`+`onLifecycle` pair (the open path, around line 1103) is unchanged. |
| `docs/patch-notes-next.md` improvement table | rows 551-553 | row 521 | Both sides kept verbatim in number order (521, then 551-553). |
| `docs/patch-notes-next.md` improvement sections | sections 551-553 | section 521 | Both sides kept verbatim in number order. |

Numbers: dev's patch notes use up to 521. Ours use 522-554. No collision.

### Automatic merges checked for meaning

- `src/main.ts`: dev added `onProviderRetry` wiring to WorkRouter and `hub.stopProviderRetries()` in shutdown. Our hunks are elsewhere. Both kept.
- `src/work-watch.ts`: dev's `providerRetry` Live field, the `provider_retry_scheduled`/`provider_retry_settling` verdicts and `WorkWatcher.providerRetry()`. Ours: the todo-18 cancel-lifecycle evidence in the cancel branch. Dev's checks come after our cancel branch, and the two don't overlap.
- `CHANGELOG.md`: merged automatically, with both sides' entries.

### Checks after the merge

- `tsc --noEmit` (clean env): exit 0. `bun install --frozen-lockfile` first, because the worktree had no node_modules (untracked, not staged).
- `bun test` on hub, native-lifecycle, work-watch, work-reconnect, work-model, work-status, work-notice, provider-retry, empty-main-model and hub-collaboration-closed unit files (clean env): 214 pass, 0 fail, 10 files.
- No new files under `~/.zigmini` (marker check, excluding data and heavy-slots).


## Merge 3: origin/dev f57dcd50 into the lane (2026-12-07, before the final test:all)

- `git fetch` right before: origin/dev = `f57dcd504c5bf6cc9de36c18cc3e518521e8b851`. Release 2.3.0-beta and the 559-561 guards were
  not on dev, so there was no release section to accept. Merge commit `f02443097994f4b97e4304f0b500edb536fd4446` (`--no-ff`,
  parents b4bf99dc + f57dcd50), author and committer owen-ever, no Co-authored-by. Only this merge is committed.
- My uncommitted work overlapped one incoming file, `package.json`. I kept a copy of my version, merged with HEAD's bytes, and
  put my two devDependency lines back afterwards (dev changed `files`, `license`, `repository`; I add two devDependencies; the
  hunks don't touch). `bun install --frozen-lockfile`: no changes.
- Incoming commits (`git log --oneline b4bf99dc..f57dcd50`, 22):

```
f57dcd50 Merge branch 'fix/421-defects-cd63d038' into dev (bugs 555 and 556: bug 421 retry keeps unsent attempts and honors a main Stop across a reconnect; product code by Neon, verified here; test:all 057e94a7 exit 0; mutation seed 1743804464 25/25 killed; merge-check docs_only)
59c35bd9 evidence(provider-retry): final test:all and mutation results for bugs 555 and 556
057e94a7 test(provider-retry): name deletions for the bug 555/556 lines, deadlines fail as assertions
22319899 Merge remote-tracking branch 'origin/dev' into fix/421-defects-cd63d038
c89cf702 test(provider-retry): run the bug 556 Hub guard as its own mutation spec
e073a189 Merge branch 'fix/heavy-slot-session-b502cba5' into dev (docs only: bug 558 patch-note status; zigmini scan 8ab53927 exit 0 didScan true total 0 revision 6)
8ab53927 docs(patch-notes): bug 558 fixed on dev a8e48404, waiting for release
69e367a1 Merge commit '91c66f6a' into fix/421-defects-cd63d038
a8e48404 Merge branch 'fix/heavy-slot-session-b502cba5' into dev (bug 558: heavy slot marks for sub-tasks and --clean-env runs)
91c66f6a test(heavy-slots): reject a root record with a seventh key (bug 558 mutation gap)
bd9c78a0 test(heavy-slots): record bug 558 C1-C3 screen QA, cleanup and test:all evidence
1dc922c9 Merge commit '2425a20fa0573041feae64d83d1ff747287d9b06' into fix/421-defects-cd63d038
6598f0af fix(gateway): keep unsent provider retries and honor a main Stop across a reconnect (bugs 555, 556)
71f1c251 Merge remote-tracking branch 'origin/dev' into fix/421-defects-cd63d038
2425a20f Merge remote-tracking branch 'origin/dev' into fix/heavy-slot-session-b502cba5
033e863d Merge branch 'chore/license-apache-cf4fefeb' into dev (improvement 557: Apache-2.0 license, omo-ai parts stay SUL 1.0)
b49bcac8 Merge branch 'chore/license-apache-cf4fefeb' into fix/heavy-slot-session-b502cba5
8b0b4020 fix(heavy-slots): show sub-task and clean-env heavy commands on their cards (bug 558)
6f46b252 Add mutation evidence for the license change (seed 262624932, 20/20 killed)
cb6e6b6f License zigmini under Apache-2.0, keep omo-ai parts under SUL 1.0 (improvement 557)
9a638962 docs: record bugs 555 and 556 (bug 421 fix defects from the Neon review)
```

| File | Ours (HEAD) | Theirs (dev) | Resolution |
| --- | --- | --- | --- |
| `src/hub.ts` `interrupt()` | todo 23/F2/F4 Stop: in-flight admissions, the agent Stop marker, F4 held end; idle when no session or no running turn, no main turn and nothing in flight; idle agent session gets a session Stop | bug 556: when no abort reaches the engine (`!rt.sessionId \|\| !rt.running`), a main Stop sets `mainProviderRetryStopped` to consume the next observed provider retry | Ours kept as the idle condition; dev's line goes inside our early return (the case where no abort reaches the engine), with its comment. The rest of bug 556 (lines that reset and read the flag) merged automatically. |
| `docs/patch-notes-next.md` bug table | rows 522-554 | row 558 | Both kept in number order. |
| `docs/patch-notes-next.md` improvement table and sections | 551-553 | 557 | Both kept in number order; one blank line restored between sections 553 and 557. |

- `CHANGELOG.md` merged automatically; every line of our `## Unreleased` entry is unchanged (checked line by line).
- New project rule from this merge (AGENTS.md, bug 558): heavy commands in a clean environment use `bun run heavy <kind> --clean-env --`.
- `tsc --noEmit` on the merged tree: exit 0.
- Manifest revision check (orchestrator note on work d668c6ab / bug 562, revision 12): at the merge fetch (07:42) origin/dev's manifest is revision 10, so the second case applies: this lane keeps revision 11. Checked again right before the final test:all (below).

## Merge 4: origin/dev e1f115e9 (fetched right before the final test:all)

- origin/dev moved after merge 3 to `e1f115e998b06accc348813af1edef1670cb4f9d` (docs only: bug 563 and improvement 564 records in CHANGELOG/patch notes, bug 563 evidence).
  Merge commit `c98e183b7d53efc8362eb015c04ebecc03f8b795` (`--no-ff`, owen-ever author and committer, no Co-authored-by); no conflicts; no overlap with uncommitted files.
- Incoming commits: e1f115e9, 9ac593e3, ed363e62, 85cd67a3, de29b9b4, baf37033.
- Manifest revision on origin/dev at this fetch: 10 (work d668c6ab's revision 12 not on dev): the second case again; this lane keeps revision 11.

### Semantic conflict found after merge 3 (final test:all start, 10:06-10:20)

- `test/unit/heavy-slot.guards.ts` (dev, bug 558) asserts the exact env keys of a `--clean-env` child. This branch's test spawn guard
  (`test/fixtures/isolated-home.ts` guardSpawn + `test/preload.ts`, todo 20 verifier V3-1) gives every test child the test process's
  empty `ZGW_TAILSCALE_ROOT`, so the child also had that key (confirmed: gate log and alone run 40/1, `runs/ff-heavyslot-before.log`).
  Resolution by the meaning of both: the guard expects the harness key only when the test process has one, and only with that exact
  value (a caller value would still fail). Same command: 40/1 -> 41/0 (`runs/fix-heavyslot-after.log`). The test:all run that found it
  (pids 70111.., started 10:06) was stopped at 10:20:04 by exact pid (rule D): it could not be the gate.
- Fetch right before the final test:all (10:42): origin/dev e1f115e9, manifest revision 10: the second case; this lane keeps revision 11 (revision 12 of work d668c6ab not on dev).

### Correction of merge 3's `Hub.interrupt` resolution (bug 556)

- Gate 5b failed `bug 556: a main Stop sent while the reconnect reads the unseen failure cancels its retry`. Alone: this tree 6/1,
  clean dev e1f115e9 7/0 (`runs/alone-final.log`): this merge's regression. Cause (code flow): dev sets `mainProviderRetryStopped`
  whenever `!rt.sessionId || !rt.running`; merge 3 put that line inside our narrower idle branch, which a Stop skips while a durable
  main turn or an admission in flight exists, so the flag stayed false and the retry ran. Fix: dev's exact condition, before our
  branch. Same command after the fix: see progress.md.

### Revision 12 on origin/dev (fetch 13:55)

- origin/dev = 5fd23c26, manifest revision 12 (work d668c6ab, bug 562). First-parent commits since merge 4 (e1f115e9):
```
5fd23c26 Merge branch 'fix/reopen-session-held-562-d668c6ab' into dev (bug 562: the successor engine waits out session_held instead of dropp
```
- Case applied: the orchestrator's later rule ("if your final test:all already started on revision 11, finish it as planned; I will
  do the revision-13 rebase at the wave-5 landing"). The final test:all started on revision 11 at 10:42 (gate 5b), before revision 12
  reached dev; its rerun only re-checks the bug 556 merge fix it found. This lane stays at merge 4 (e1f115e9) and revision 11; dev
  5fd23c26 is not merged here.
