# Bug 802 and resent stored answers: results after the change

The change also holds bug 794 (`../794/`). Before the change: `repro.md` and `red.txt` (23 pass, 13 fail).

## What changed in src/decisions.ts

- `sentBy(decision, seq)` is the one comparison. refresh() uses it for a turn end, the GET route for a failed read.
- The GET route takes the newest event seq before its wait. A failed read judges only what was sent at or before it.
- `lastSent(decision)` is the newest of the latest operation and a later `decision.rebound` of the same decision. The turn end, the GET route, the
  receipt time limit and the alarm for that limit all use it, so a stored answer counts from the moment it went out.
- An answer sent to a question asked again is never judged as a recheck (`recheck_incomplete`), also when a recheck command was still waiting.
- `recheck_resend` needed no change: the recheck writes its own operation.

## Runs (heavy slot, clean environment)

| Command | Result | File |
|---|---|---|
| bun test, 21 files (the new file, the tests named in the task, every caller of settled or refresh with a scope, question-rebind, security-check, scheduled-runs-proposal) | `739 pass, 0 fail, Ran 739 tests across 21 files` | green.txt |
| bun run typecheck | exit 0 | typecheck.txt |
| bun run test:mutation decision-turn-end, every candidate | `seed=1903013291 killed=38/38`, nothing excluded | mutation-decision-turn-end.txt and the JSON file with that seed |

The new file has 36 tests. All of them are guards of that mutation run.

## Not run here

`bun run test:mutation decision-recheck-answer` runs on the merged tree. It matters for this change: its region of two lines from `const resent =`
also covers the `control` line that changed. The run was queued here and withdrawn before it started, on the parent's instruction. It has no result.
