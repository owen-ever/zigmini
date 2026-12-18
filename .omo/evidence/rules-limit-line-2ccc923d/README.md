# Work 2ccc923d: diagram paragraph of the per-request rules

Branch `chore/rules-diagram-limit-line-2ccc923d`, from origin/dev `b3e101e9`.

## Change

- Command 1 (operator: "한도줄 빼"): drop the limits sentence from the diagram
  paragraph of `assets/agent/gateway-request-rules.md` (commit `b9eefc46`).
- Command 2 (operator asked for the full revision shown by main): replace the
  whole paragraph word for word (commit `9633f210`). The pointer to
  `docs/manual.md`, the limits sentence and "되돌아가는 흐름도 그릴 수 있다." are
  gone; one sentence on when to use groups, edges.label, changed,
  bidirectional and an edge back to an earlier node is added. The format
  sentence stays word for word.
- Paragraph length (JS string length, same method as
  `.omo/evidence/diagram-v2-893de5cc/rule-line-before-after.md`): origin/dev
  495, after command 1 386, final 476. Exact match with the instructed text:
  checked (equal). Other lines of the file: unchanged.
- `test/unit/diagram-format.test.ts`: the `limitLine()` assertion and its
  helper are removed; the test name is now "the per-request agent rule states
  the schema signature". The signature assertion and the manual limit table
  test stay. No test or document checks that the rule points to
  `docs/manual.md`.
- `CHANGELOG.md` (one Unreleased line) and `docs/patch-notes-next.md` (bug 370
  progress line, improvement 634 token line) describe the revision.

## Checks

- Mutation selection (`bun scripts/mutation-run.ts --list`, base b3e101e9):
  changed=4, anchors checked=3289 missing=0. No mutation file watches a
  changed file; only `accounts-api.test.ts` is selected, by the
  unknown-targets fallback. Evidence:
  `.omo/evidence/mutation/2026-12-18T170042.094Z-mutation-select.json`.
  No mutation run is needed.
- test:all, first run on `81303799`: stopped by command 2 during the unit
  phase (02:03 KST); not used as evidence.
- test:all on `9633f210`: exit 0, 02:04 to 03:30 KST, unit 433 shared + 5
  alone, contract 154 shared + 3 alone, no failure, tree check clean.
  Summary: `test-all-9633f210.txt`.
