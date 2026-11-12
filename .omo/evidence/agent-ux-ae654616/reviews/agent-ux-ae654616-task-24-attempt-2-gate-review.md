# Todo 24 design-document gate review, attempt 2

## Decision

- recommendation: APPROVE
- status: pass
- phase: AdversarialVerify
- blockers: []
- reviewedCommit: 9c898b65
- parentCommit: c8a88248
- scope: The three attempt-1 documentation findings and new claims in their corrected lines only.
- reviewerTask: st_01a1aa34
- reviewDate: 2026-11-05
- targetWorktree: ~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t24

All three findings are resolved. No specific failure of the scoped success criteria was found. The target worktree was not edited. This report is the only repository artifact written by this review; behavioral probes used temporary fixture homes that clean themselves up.

The explicit report destination overrides the generic attempt-directory instruction. No JS eval, todo, monitor, or background-output tool was exposed, so no attempt-directory SDK lookup was performed.

## originalIntent

Todo 24 of `.omo/plans/agent-ux-ae654616.md:450-458` requires the design document to reflect implemented agent behavior and record the still-unimplemented main-to-agent handoff extension point. This attempt specifically corrects the prior review's inaccurate daily reminder trigger, missing archive naming/cleanup description, and inaccurate promise that every control character uses a Unicode escape. CHANGELOG, patch notes, implementation changes, and whole-plan approval are outside this review.

## desiredOutcome

A developer reading the corrected paragraphs should derive the actual session/day reminder state, reversible archive-name encoding and operator-confirmed retention policy, and exact JSON display behavior. Correcting those paragraphs must not introduce new inaccurate claims or runtime changes.

## userOutcomeReview

The corrected document now tells readers that one successful daily write suppresses later reminders for that date in the same session, while an unwritten date can cause another reminder after another user turn. It describes the actual escaped-path archive name and the difference between becoming a cleanup candidate and moving to macOS Trash after operator confirmation. It distinguishes JSON short escapes from explicitly forced Unicode escapes. These statements agree with both the inspected production code and the independent probes below.

The commit changes only `docs/agent-sessions-design.md` and `.omo/evidence/agent-ux-ae654616/task-24.txt`. Its documentation diff contains five additions and two deletions: three new lines and two rewritten lines. No production or test files change. The existing handoff section remains explicitly unimplemented and is outside this corrective diff; this verdict does not reopen the whole original document review.

## Criterion resolution

| Criterion | Corrected document | Independently inspected evidence | Result |
| --- | --- | --- | --- |
| T24-DAILY-FACT | `docs/agent-sessions-design.md:261-263` | `host/omo-bridge/agent-control.ts:190,226,303-305,333-334,361-377` and actual-extension probe | Resolved. Dates persist in a session set; session start clears it; only admitted successful results add dates. Reminder consumption, re-raising, same-day suppression, and KST rollover match. |
| T24-ARCHIVE-COVERAGE | `docs/agent-sessions-design.md:220-221` | `src/agent/files.ts:13-17,25-40`; `src/agent/api.ts:204-210,231-237,445-450`; `src/housekeeping/collectors/agent-file-trash.ts:14-36`; `src/housekeeping/collectors/shared.ts:20,126-127,146`; `src/gc.ts:102,146-149`; `src/housekeeping/trash.ts:44-59` | Resolved. UTC ISO prefix, uppercase selective percent encoding, strict timestamp rejection, more-than-30-day candidates, operator confirmation, and macOS Trash agree with code. |
| T24-ESCAPING-FACT | `docs/agent-sessions-design.md:240` | `host/omo-bridge/agent-control.ts:72-80,95-97` and actual generated listing | Resolved. LF/tab retain short escapes; brackets, C1 controls and named separators receive Unicode escapes; JSON parsing the emitted paths recovers actual filenames. |

### New claims checked

- The session's date set is cleared only by `session_start`; neither `agent_end` nor `session_abort` clears it. A successful result clears the pending reminder. Turn end drops unresolved call IDs, so late results cannot falsely mark the day written.
- A reminder is consumed at the next prompt; a mismatched KST date drops it. Further missed user turns can raise it again. The wording does not promise a reminder after every unwritten turn following an earlier successful same-day write.
- The archive encoder escapes only percent, slash, U+0000-U+001F, and U+007F. U+0085 remains unchanged in archive encoding, unlike prompt display encoding. The parser rejects invalid encodings and noncanonical/impossible timestamps. Archive listing omits invalid entries; restore rejects them rather than accepting them.
- The 180-byte upload-name limit is real (`src/agent/api.ts:449`). A 180-byte ASCII name under `source/`, encoded with base64url and the timestamp prefix, produces a 275-byte archive name, exceeding 255 bytes. The new rationale is supported, not merely copied from a comment.
- The age comparison excludes exactly 30 days and includes 30 days plus one millisecond. `agent-file-trash` uses a non-null root, selecting operator confirmation and Trash reversibility; the actual dependency routes to `moveToTrash`. Candidacy is not automatic deletion.
- `JSON.parse` round-trip was checked on actual generated quoted paths, not on hard-coded expected JSON. Inspection of whole-path escaping also confirms coverage of tags assembled across folder separators.

## Independent verification

All captured foreground checks completed successfully. Bun reported version 1.4.2.

1. `git diff --check 9c898b65^ 9c898b65` passed. `git log -2` confirmed c8a88248 is the immediate parent. A scoped `git diff --exit-code c8a88248 9c898b65 -- host/omo-bridge/agent-control.ts src/agent/files.ts src/agent/api.ts src/housekeeping/collectors/agent-file-trash.ts src/housekeeping/collectors/shared.ts src/housekeeping/trash.ts test` passed with no changes. Target status remained only the pre-existing untracked `node_modules` item.
2. `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/doc-links.test.ts` passed: 4 tests, 0 failures, 71 assertions, exit 0.
3. An independent short security probe imported the real `resolveBaselineSource`, `loadPrivateSet`, `scanPrivateFiles`, and `applyRepoAllow`. It required a real baseline/legacy-list source and at least 10 loaded hashes, scanned both changed artifact paths, applied existing repository allowances, and asserted zero remaining findings. No custom baseline, synthetic terms, or allowance changes were used. Output: `source=baseline`, `files=2`, `findings=0`; exit 0.
4. A separate `bun -e` probe imported the actual production extension, existing `withAgent`/`userTurn` fixture, archive encoder/parser, and collector. It used explicit awaited events and a fixed injected clock, with no polling, sleeps, or retries. The fixture performed actual admitted daily writes before reporting successful tool results. A random-port local definition server and temporary home isolated it from the operating gateway and DB. Assertions and process exited 0.

### Behavioral observations

| Case | Observed result |
| --- | --- |
| Three consecutive user turns without a daily write | Reminder presence `[false,true,true]`. |
| Successful daily write, then three same-day user turns without writes | Reminder presence `[false,false,false]`. This reproduces the behavior underlying attempt 1's contradiction. |
| Clock crosses 15:00 UTC into the next KST day | First new-day turn has no stale reminder; the following turn ends its prompt with the new day's reminder. |
| Actual output paths with LF, tab, angle brackets, U+0085 and U+2028 | Generated quoted paths use `\n`, `\t`, `\u003c`/`\u003e`, `\u0085`, and `\u2028`, respectively. JSON-decoded paths equal all five original paths. |
| Archive path containing percent, LF, DEL and U+0085 | Percent/LF/DEL encode as `%25`, `%0A`, `%7F`; U+0085 is retained. Parser returns the exact original path. |
| Impossible February 30, lowercase `%2f`, unsupported `%41`, and timestamp missing milliseconds | All four archive names parse as null. |
| Archive timestamp exactly 30 days old / 30 days plus 1 ms | Candidate counts `0` / `1`. |
| Collector metadata | `confirmation=operator`, `reversibility=trash`. |
| Base64url archive-name length for a 180-byte upload name | 275 bytes. |

These probes validate real functions and observable state rather than documentation wording. No new test was added to pin prose.

## Direct remove-ai-slops / programming review

The exposed skill list and inspected installed skill root contain only `bun-1-4`; `remove-ai-slops` and `programming` were unavailable. I read the Bun skill before running Bun and directly applied the review prompt's supplied criteria.

- Excessive/useless tests, deletion-only tests, removal-verification tests: no tests are added or changed by 9c898b65. The correction is appropriately prose-only.
- Tautological tests: the existing `test/unit/agent-control.test.ts:104` parses a hard-coded JSON string. That pre-existing assertion is weak evidence, so this review instead decoded the actual generated listing. It is not a blocker for the documentation fix.
- Implementation-mirroring tests: existing exact listing-string assertions alone would not prove usable paths. The independent generated-output round trip and session event sequence check externally visible results. No prose-pinning assertions were added.
- Unnecessary production extraction, parsing, normalization: no production edit exists. The inspected date set, call-ID map, path display encoding, and strict archive parser implement the behaviors the document describes; this fix adds no abstraction or dependency.
- Maintenance burden and scope drift: the corrections stay in the affected paragraphs and make separate prompt/archive encoding contracts explicit. No unrelated refactor, test weakening, or speculative hardening was introduced.
- Determinism: fixed clock, synchronous collector dependencies, and explicitly ordered awaited extension events; no timing-luck assertions.

I inspected the prior task-24 gate report and `agent-ux-ae654616-t4-t5-attempt-2-gate-review.md`. Both explicitly discuss these same categories, including the existing tautological round-trip assertion and prose-oriented research-rule test. This corroborates coverage, not correctness: the direct review above is independent. Neither artifact is a separate code-review report for 9c898b65; none was supplied or found in either inspected reviews directory.

## Notes and exact evidence gaps

1. Out of scope as instructed: `docs/agent-sessions-design.md:193`, section 3.1 step 6, retains the older `src/gc.ts` cleanup description. It is unchanged and not a blocker here.
2. The executor's attempt-2 evidence records 104 passing tests and a passing real tracked-file security scan. Those counts were not accepted as proof of the factual corrections. This review independently reproduced the relevant behavior, link checks, and security scan of both changed artifacts, not the entire 104-test selection.
3. A combined documentation-link and tracked-file security run was started in background as `bash_3`. The exposed tools returned its launch and `SECURITY_BASELINE_SOURCE baseline`, but no completion receipt or output-retrieval tool. A single process check later found no matching test process. Its exit status remains unverified and it is not counted as passed. The captured foreground link tests and direct changed-file security scan provide scoped evidence without assuming that background success.
4. No separate attempt-2 code-review report, standalone manual QA matrix, or notepad path was supplied. This report includes its own direct criterion/QA matrix. Their absence is not tied to a failing success criterion for this scoped corrective review.
5. Full `test:all`, Git-object scanning, mutation testing, typechecking, browser QA, and rendered-document screenshots were not run. This is a factual prose correction with no code or layout change. No code diagnostics apply to the Markdown report. Whole-plan integration checks remain outside this gate.
6. The security scan covered the two changed commit artifacts before this report was written, not this new report. No operating DB or service was opened, started, stopped, or modified. Approval does not authorize merge or deployment.

## Checked artifact paths

Relative to `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t24` unless otherwise stated:

- `.omo/plans/agent-ux-ae654616.md`: original scope, IS-11/19/25, related todos, and todo 24 at lines 450-458.
- `docs/agent-sessions-design.md`: corrected paragraphs and surrounding sections 3.1 through 7.3.
- `.omo/evidence/agent-ux-ae654616/task-24.txt`: full executor record and attempt-2 addition.
- `host/omo-bridge/agent-control.ts`: complete source.
- `src/agent/files.ts:1-75`.
- `src/agent/api.ts:204-210,231-237,445-450`: parser use and upload limit.
- `src/housekeeping/collectors/agent-file-trash.ts`: complete source.
- `src/housekeeping/collectors/shared.ts`: complete source.
- `src/housekeeping/trash.ts`: complete source.
- `src/gc.ts:102,138-152`: default Trash binding and remove dependency.
- `test/fixtures/agent-control.ts`: complete fixture and event/writing semantics.
- `test/unit/agent-control.test.ts:65-244`: relevant existing escaping/reminder tests.
- `test/unit/doc-links.test.ts`: complete test source and captured passing run.
- `test/unit/private-strings.test.ts:1-150`: actual-file gate and baseline-selection behavior.
- Both implementation and documentation worktree review-directory listings.
- Git commit diff, parent history, implementation/test no-change diff, whitespace check, and worktree status.
- Installed `bun-1-4/SKILL.md` and installed skill-root listing.

Relative to `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`:

- `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-task-24-gate-review.md`: complete prior rejection and its criteria.
- `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-t4-t5-attempt-2-gate-review.md`: underlying implementation review, including explicit slop/programming coverage.

## AdversarialVerify JSON

```json
{
  "phase": "AdversarialVerify",
  "todo": 24,
  "attempt": 2,
  "scope": "design-doc corrective diff only",
  "commit": "9c898b65",
  "status": "pass",
  "recommendation": "APPROVE",
  "blockers": [],
  "findings": [],
  "resolvedCriteria": [
    "T24-DAILY-FACT",
    "T24-ARCHIVE-COVERAGE",
    "T24-ESCAPING-FACT"
  ],
  "notes": [
    {
      "file": "docs/agent-sessions-design.md",
      "line": 193,
      "observation": "Pre-existing section 3.1 step 6 cleanup description is explicitly out of scope."
    }
  ]
}
```
