# Task 5 independent delta verification

Date: 2026-10-21.

## Verdict: needs-fix

All three original blockers are closed at the inspected commit. One correction-introduced malformed-data case still needs a fix: restoration accepts finite timestamps outside the JavaScript Date range, and a subsequent verdict throws `RangeError: Invalid Date`. This is a bounded malformed-observation finding, not evidence of failure under normally generated timestamps.

This report verifies only the remaining task 5 blockers and the parent correction. It does not replace the preserved initial `needs-fix` audit, reopen unrelated confirmed criteria, or constitute the final gate review.

## Exact source boundary

- Worktree: `~/Developer/zigmini-gateway-compaction-784504a7-notices`.
- Branch: `feat/compaction-notices`.
- HEAD: `3decaca2324f03a95b1fa74122414c0811008949`.
- Tree: `53d33901883e076c1bf8f5012b5cfcdf9fc28bb6`.
- Parent: `a547f246ff9a787bee9795b173dc2700424f7930`.
- Subject: `feat(gateway): explain compaction progress and recovery`.
- `src/work-watch.ts` blob: `956ba103fe5a476b7f88c3e0e5adba1aa3361f64`.
- `test/unit/compaction-notices.guards.ts` blob: `a4f49fc7117d304b5de8fb5dfb18c0ab97b436f7`.
- `task-5-parent-followup.md` blob: `ed5997520f4189e1e027c6fa9e89abf4b4eb50e9`.
- `task-5-DoneClaim.md` blob: `ec00249dced7569766cd18108da0fd3b575bb134`.

Independently ran `git rev-parse HEAD`, tree/blob resolution, `git status --short`, and `git diff --check HEAD^ HEAD`. HEAD and tree match the values above. Status output was empty before this report was added. The committed diff check exited 0. A separate `git diff --exit-code HEAD --` over the watcher, shared guard, follow-up receipt and DoneClaim exited 0. The inspected source and receipts therefore match the committed versions, not an uncommitted correction.

Read the original `task-5-independent-verification.md`, final `task-5-DoneClaim.md`, `task-5-parent-followup.md`, corrected watcher, restart guard, Store observation contracts, corrected mutation artifact, and relevant approved-plan S3/task 5/task 7 boundaries. The approved plan is `~/Developer/zigmini-gateway/.omo/plans/gateway-provider-compaction.md`.

## Original blockers

| Blocker | Delta verdict | Evidence |
| --- | --- | --- |
| Failure lost across pause, beginObserving and new watcher | Confirmed closed for valid stored observations | `src/work-watch.ts:270-284` restores observations in Store insertion order. `observe()` persists safe failure transitions and resets at lines 319-333. The actual Store-reopen guard at `test/unit/compaction-notices.guards.ts:154-213` covers same-object reconnect, Store close/reopen, new watcher, duplicate terminal, original verdict timestamp, raw-marker exclusion, explicit new run, and a second reopen after reset. |
| Atomic task 5 commit absent | Confirmed closed | HEAD is the requested atomic subject, with 27 changed files. The commit contains implementation, paired manual/operator documents, CHANGELOG, fixtures/tests and evidence. The independently executed parent-to-HEAD whitespace check exited 0. |
| Final claim-inclusive security receipt missing | Confirmed receipt present | Committed `task-5-parent-followup.md`, Results, records the corrected staged-tree fixed check with three passes, zero failures and exit 0. Its stated scope includes final correction, DoneClaim, follow-up receipt, initial findings and mutation evidence. `test/unit/private-strings.test.ts:19-47` confirms the selected checks cover tracked files, reachable Git objects/metadata and npm/APK sources. No scanner change appears in this commit. This is reused parent execution evidence, not an independently rerun security scan or a claim that the new delta report was included in that earlier scan. |

The final parent receipt supersedes the earlier 138-test result only for the corrected input. It records the added guard failing before the fix with exit 1, then 139 targeted tests passing with exit 0, and actual `tsc --noEmit` passing. Language-server absence remains disclosed; it is not an LSP pass.

`task-5-mutations-seed240743249.json` records 41 candidates, eight concrete code mutations, eight kills, zero survivors, no equivalent exclusions and 1,200 ms. Persistence-condition mutants and terminal-dedup deletion are killed by the actual Store-reopen guard. The parent receipt records control/runner success and exit 0. Earlier mutation seeds and the original audit remain historical evidence.

## Correction risk verdicts

| Risk | Verdict | Basis |
| --- | --- | --- |
| Stale failure resurrection | Confirmed absent on the inspected valid-data paths | Restoration folds rowid-ordered observations. An explicit reset follows the earlier failure. `judge()` retains its command-time and newer-report checks at `src/work-watch.ts:197-202`. Replayed old failed request IDs remain suppressed after reset. |
| Duplicate terminal changes failure time | Confirmed prevented | Restored request IDs populate the terminal set before new events. Duplicate return occurs before assigning `lastError`. The restart guard compares the complete verdict after advancing its clock and replaying the failed terminal. The fresh mutation artifact kills deletion of that duplicate return. |
| Explicit new-run reset | Confirmed durable | `agent_start` clears `lastError`; the transition persists `failureKind: null`. The actual Store-reopen guard verifies that a second reopen does not resurrect the failure. |
| Invalid persisted data | Needs-fix for finite, non-Date timestamps | Wrong source, nonnumeric timestamp, unknown failure kind and nonfinite timestamp are ignored in the independent probe. A finite timestamp outside the Date range passes restoration and crashes verdict formatting, as detailed below. |
| Accidental raw error persistence | Confirmed absent in the added observation payload | Persistence constructs source, timestamp, allowlisted failure kind or null, and request ID. It does not copy raw error/provider/model fields. The real restart guard checks marker exclusion in stored updates. The independent replacement probe also found no raw marker in persisted updates. |
| Unrelated watcher status/report/alert semantics | No regression found within this delta | New records use `kind: observation`, `commandSeq: null`. `workReports()` excludes observations. Store observations do not constitute command receipts or change work status, and `unreportedWorkUpdates()` excludes them (`src/store.ts:1379-1481`). Existing terminal/decision/cancel precedence, status-request logic and deterministic alert keys remain unchanged. Reuse the parent's passing targeted suite; this is not a claim of broader runtime verification. |

## Remaining finding: malformed timestamp can break verdict evaluation

Location: `src/work-watch.ts:275-281`, consumed by `src/work-watch.ts:197-202` and `iso()` at lines 133-135.

Restoration checks `typeof details.at === "number"` and `Number.isFinite(details.at)`. Those conditions do not imply that `new Date(details.at)` is valid. A persisted observation with a known failure kind and `at: 1e100` restores a compaction failure. With an accepted command older than that timestamp and reconciled stopped runtime, `verdict()` reaches `new Date(ms).toISOString()` and throws:

```text
RangeError Invalid Date
```

The normal producer writes a current clock timestamp. This finding requires malformed persisted observation data; it does not show that the normal producer creates such values. The correction nevertheless reads untyped stored details and explicitly attempts to reject invalid timestamps. Its present check is incomplete. A thrown verdict can abort evaluation before later works and timer rearming in that evaluation pass.

Required correction: ignore timestamps that cannot form a valid Date before restoring failure state. Extend the existing restart guard with this malformed-observation case. Keep valid failure restoration, reset ordering and terminal deduplication intact. No product fix or test edit was made by this verifier.

## Focused independent probe

The existing restart guard already covers valid-data persistence. The uncovered questions were malformed observations and replacement of a compaction error by another error before reconnect. I imported the actual committed `WorkWatcher` into the resident Bun kernel and supplied an in-memory Store stand-in with one accepted instruction, a fixed clock, mutable observation records and no conversations for background evaluation. No database or file was opened.

For each case, the probe called `beginObserving()`, `runtime(workId, false)` and `resume()` before asking for a verdict. Every watcher was stopped in `finally`. The bounded results were:

```text
wrong source: ignored
nonnumeric timestamp: ignored
unknown failure kind: ignored
nonfinite timestamp: ignored
model-error replacement: safe null reset persisted
replacement after new watcher: stopped, old failed request replay suppressed
finite timestamp 1e100: RangeError Invalid Date
```

The replacement case injected a synthetic raw marker in a model error, verified the current model-error verdict, checked that the observation reset contained no marker, then created a new watcher and replayed the old failed request. It remained stopped. This checks that the persistence correction does not resurrect the replaced compaction failure or persist the replacement's raw error. It does not change the pre-existing policy that other error kinds are memory-only.

The probe used the real watcher but not an actual Store reopen. The committed guard supplies the latter evidence. Passing suites were not repeated, and the malformed-data failure was not hidden by treating it as a passing test.

## Open gates and authored scope

Task 7 remains open: actual task 6 candidate identity, gateway/bridge/engine continuity, production-size automatic boundaries, context and pending-input preservation, goal/todo/child continuity, web desktop/mobile and light/dark executions, Android HTTP/WS tests, Compose NATIVE rendering and image inspection, full Android tests, separately authorized Claude/GPT provider checks, and fixture/owned-process cleanup.

This is unit delta verification, not the one final gate review. Task 8 integration, final review and deployment remain separate. No provider call, browser, Android process, product edit, commit, merge, push, own subtask or production database access occurred. This delta report is the only authored file. No probe resource remains running.
