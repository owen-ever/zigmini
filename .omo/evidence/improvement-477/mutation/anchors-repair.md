# Improvement 477: mutation anchors repaired

Worktree branch `feat/scheduled-runs-477-4bbda703-anchors`, base HEAD `4cd2ae25` (merged feature tree plus origin/dev `d5e82d48`).
Check: `bun scripts/mutation-run.ts --list` (selection and anchor check only, no mutants), run under a clean
`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG` environment. The base is the merge base with origin/dev.

## Missing before

`.omo/evidence/mutation/2026-12-17T101819.505Z-mutation-select.json`: `MUTATION_ANCHORS checked=3231 missing=1 unchecked=45`.

| Suite | Guard file:line | Target | Reason |
|---|---|---|---|
| work-retitle.test.ts | test/unit/work-retitle.guards.ts:19 | src/work.ts | anchor_missing |

No other anchor was missing. The scheduled-runs suite (test/unit/scheduled-runs.guards.ts) had no missing anchor, and neither
scheduled-runs nor work-retitle is in the 45-file unchecked list.

## Repair

| | Before | After |
|---|---|---|
| Anchor | `"precomment", "merge", "retitle"].includes(String(body.operation))` | `"precomment", "merge", "retitle", "schedule_list", "schedule_propose"].includes(String(body.operation))` |
| Region | `lines: 1`, src/work.ts:420 at origin/dev (the operation allow-list line of the internal work route) | `lines: 1`, src/work.ts:423 (the same allow-list line) |
| Changed by | 28b4e696 feat(schedule): main proposes scheduled runs through a confirm card (improvement 477), which added `"schedule_list", "schedule_propose"` to that line | |

The region still covers the whole allow-list line, with every operation that line lists, including the two new
schedule operations. It was not made smaller or dropped, and no EQUIVALENT or EXCLUDED entry was added. The line only grew
along its length, so `lines: 1` still covers all of it.

## Missing after

`.omo/evidence/mutation/2026-12-17T101839.472Z-mutation-select.json`: `MUTATION_ANCHORS checked=3231 missing=0 unchecked=45`, exit 0.
Both work-retitle.test.ts and scheduled-runs.test.ts are selected.

## Tests

- `bun test test/unit/work-retitle-guards.test.ts` (clean env, own TMPDIR): 6 pass, 0 fail.
- `bunx tsc --noEmit`: exit 0.
- `bun run heavy mutation --clean-env -- bun run test:mutation work-retitle`: seed 721682436, 20/20 killed, 0 survived,
  evidence `.omo/evidence/mutation/2026-12-17T101904.361Z-work-retitle-seed721682436.json`. One of the 20 mutants is on the
  repaired region (src/work.ts:423, status 400 to 401) and was killed by
  `the-internal-work-route-accepts-retitle-and-the-status-feed-publishes-the-new-title`.
