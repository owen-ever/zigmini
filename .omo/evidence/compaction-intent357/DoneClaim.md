# DoneClaim: improvement 357 / bug 385 / bug 383 direction 1 (work d554746c)

Branch `fix/compaction-intent357-d554746c`, verified tree `e4286593` (merge of origin/dev `7db10067`). Not pushed, not merged to dev yet.
Plan: `.omo/plans/compaction-intent357-20261116.md` (sections "개정 2026-11-19" and "개정 보충"). Handoffs: `handoff/*.md`.

| Requirement | Evidence | Status |
| --- | --- | --- |
| Engine patches `omo-5.1.51-compaction-original.patch`, `omo-5.1.51-compaction-original-payload.patch` | `host/omo-check/patches/`, handoffs e1a, e1b, e1c, e2, e3 | done |
| Manifest revision 8, candidate `5.1.51-zgw.8`, isolated build, `~/.zigmini/omo` unchanged | `candidate.json` (listing hash before = after), handoff p-candidate, verify-c | done |
| Bug 385 replay of the 12 incident responses | `replay-385-stageA.json`: revision 7 11 failed / 1 accepted; new chain 12 accepted, empty-record form, receipted input stored byte for byte | done |
| Legacy sessions start with an empty record (operator decision B) | summary guards (legacy tests 1-4), replay JSON | done |
| Deterministic fallback, repeat stop, storage and reopen checks, final input checks | fallback, gaps, payload, claude guards; contract tests `compaction-original`, `compaction-deadlock`, `agent-compaction` | done |
| Bug 383 direction 1 (work-session `compaction_failed` / `compaction_fallback` log, observation error and model) | handoff g2-log, `work-watch-compaction-log` tests | done |
| Tests fail before the fix and pass after | each handoff "before" section | done |
| Mutation sentinels >= 20% of new tests, fresh-seed survivors 0 | ratios 0.67-0.80 per node (verify-a, verify-b); engine runners 0 survivors (p-candidate); full `test:mutation` 262 files, 4 failed for reasons outside this change or fixed, rerun alone on fresh seeds 5/5 passed (`test-mutation.txt`, `test-mutation-rerun.txt`) | done |
| Live model test within 12 sends / 720 s / 120k input tokens | `live-budget.json`: 8 sends, 23.8 s, about 91k tokens. Claude PASS; GPT FAIL at the first request (provider 429), not repeated | partial: GPT unproven. The A/B candidate went to main twice with no answer for about 2 hours; as a non-required question it proceeds with B (no extra paid or subscription sends). GPT live remains open for a later run if main allows. |
| Notes and CHANGELOG | `CHANGELOG.md` Unreleased, `docs/patch-notes-next.md` 357/383/385 (and new bug 390, bug 374 recurrence), manual and operator docs (English and Korean) | done |
| test:all on the tree merged with latest origin/dev | `test-all-summary.md`: run 2 exit 0, unit and contract failed none | done |
| zigmini scan | didScan true, total 0 on `e4286593` | done |
| One dev merge and push | see the dev merge commit | done at merge |
| Completed report to main | after the dev merge | open |

Known limits (recorded in the patch notes): a restored session with a conflicting or over-budget protected record refuses to open; a redelivered held input can appear on two delivery entries (deduplicated to one record).
