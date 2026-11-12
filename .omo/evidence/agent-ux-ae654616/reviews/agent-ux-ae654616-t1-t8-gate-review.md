# Gate review: agent-ux-ae654616 todos 1 and 8

recommendation: APPROVE

Scope: independent approval of the two pinned commits, not approval of their combined tree, the remaining plan, a dev merge, or deployment.

- Todo 1: APPROVE, `244e59e0ee996dbbc57f66e48f0111345e9b5a6f`.
- Todo 8: APPROVE, `2c9df4904e7e91c5e3f76c42632becd831e08cc4`.
- blockers: []

## Original intent and desired outcome

originalIntent: Remove the confusing schema-version editor field while making the server persist schema 1 automatically. Give the rule switches the requested bilingual names and show disabled shell/code-execution switches with an accessible, visible explanation.

desiredOutcome: Creating or editing an agent does not require a schema decision. Stored agent definitions retain schema 1; unsupported versions remain rejected. The editor works with either old or new registry metadata, preserves the hidden value, labels shared/override rules correctly, and never enables or saves forbidden tools through their switches.

userOutcomeReview: Both pinned implementations satisfy their respective behavior. The server tests exercise actual temporary files, and an independent probe confirmed CRLF, a stale schema-less save, explicit schema retention, unchanged defaults, and rejection without changing the saved definition. The web unit suite, independent old/new registry probe, inspected production rendering code, and all nine inspected screenshots support the requested presentation and source preservation. A known integration-test problem must be addressed before combining these lanes; it does not fail either exact-commit acceptance command requested for this gate.

## Criteria and results

Criterion IDs below identify the corresponding plan text; they are review-local labels, not additional requirements.

| Criterion | Evidence and result |
| --- | --- |
| T1-AC: named agent-files and agent-definition suites pass | Reproduced in a detached checkout of 244e59e0. These 41 tests passed within a 52-test run including agent-api; zero failures. |
| T1-SCHEMA / IS-1 server: create/save add schema 1; explicit 1 retained; other versions rejected | `src/agent/files.ts:32-42,96-105,142-144`; `test/unit/agent-files.guards.ts:31-43`; `test/unit/agent-files.test.ts:25-43`; independent behavioral probe passed. |
| T1-HIDDEN: registry metadata marks schema hidden | `src/agent/fields.ts:10-16,43-46`; `test/unit/agent-definition.test.ts:8-14`; API registry guard passed. |
| T1-DEFAULTS: do not change defaults or bulk-rewrite existing definitions | `saveDefaults` is unchanged; independent defaults round-trip preserved the exact source. No bulk migration or schema-number change in the diff. |
| T8-AC: named agent-web suite passes | Reproduced in a detached checkout of 2c9df490. Its 36 tests passed within a 75-test run including language and settings suites; zero failures. |
| T8-HIDDEN / IS-1 web: hide schema with and without hidden metadata; preserve source | `web/agents.js:55,72-76,535-542`; independent probe tested old metadata and actual todo 1 metadata across new/agent/defaults editor kinds. Agent source retained schema 1. |
| T8-LABELS / IS-3 | `web/i18n/agents.js:16,40`; English/Korean keys are paired. English is natural and Korean explanation is polite. Desktop English/Korean and mobile Korean captures show the requested labels. |
| T8-FORBIDDEN / IS-4 | `web/app.js:4949-4985,5074-5080` renders one disabled button per forbidden row, role=switch, aria-checked=false, aria-disabled=true, and aria-describedby pointing at the visible shared reason. The renderer has no editor-state mutation path. |
| T8-SWITCHES | `web/app.js:4887-4901,5010-5013` uses the existing renderSwitch function and updates aria-checked from editor state. Screenshots show coherent on/off states and origin badges. |
| T8-QA-FIXTURE | `test/fixtures/agent-web-qa.ts:97-106,118-120` replaces the obsolete absence assertion with disabled-role/count/description checks and saved-source checks. |
| GUARDS | Added behavior guards are in the requested `agent-files.guards.ts` and `agent-web.guards.ts`. Both execute through the named test suites. Todo 1 adds one guard and two ordinary tests; todo 8 adds one guard and one ordinary test, exceeding the 20% threshold for these additions. |
| TDD-EVIDENCE | Both commits contain before/after evidence. Todo 1 before records three failures; todo 8 before records four failures but has an incorrect exit-status header, noted below. |
| MUST-NOT | No schema bump, rule-content description, source-badge redesign, reordering of the retained fields, Android change, delegation implementation, knowledge-hash change, or security-check weakening in either diff. The new forbidden rows and hidden schema are the explicitly requested exceptions to displayed row membership. |
| COMMIT-METADATA | Both authors and committers are owen-ever with the specified noreply email. Neither commit message has a Co-authored-by trailer. |
| PRIVACY | Literal scans over all 9 todo 1 changed text files and all 14 todo 8 changed text files found no home absolute path or local account name. This is not a claim that the full private-baseline security scanner ran. |
| TYPECHECK | `bunx tsc --noEmit -p .` completed with exit 0 in each detached checkout. |

## Reproduced commands and outputs

The review created `$TMPDIR/verify-t1` and `$TMPDIR/verify-t8` with `git worktree add --detach`, pointed each node_modules symlink at the main checkout's existing dependencies, and confirmed both full HEAD hashes. It never read mutable source from either executor worktree: commit diffs came from `git show`, and source inspection/testing used the detached copies. Executor screenshots were read only from the authorized task-8 evidence directory.

Commands ran with this clean environment prefix:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8
```

```sh
cd "$TMPDIR/verify-t1"
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/agent-files.test.ts test/unit/agent-definition.test.ts test/unit/agent-api.test.ts
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bunx tsc --noEmit -p .
# 52 pass, 0 fail, 84 expect() calls; 170 ms. T1_VISIBLE_ACCEPTANCE_EXIT=0.

cd "$TMPDIR/verify-t8"
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/agent-web.test.ts test/unit/settings-i18n-web.test.ts test/unit/web-i18n-c.test.ts test/unit/ui-language.test.ts
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bunx tsc --noEmit -p .
# 75 pass, 0 fail, 1203 expect() calls; 59 ms. T8_VISIBLE_ACCEPTANCE_EXIT=0.
```

Runtime: Bun 1.4.2 (744846f84).

The first checks were started as background sessions bash_5 and bash_6. Their completion output was not exposed by the available tools. One process check found no matching test/typecheck still running. The visible runs above then included the adjacent API/language checks and are the results used for this recommendation; no success is inferred from the unavailable background outputs.

Additional independent probe output:

```text
T1_ADVERSARIAL_PASS CRLF, stale schema-less save, explicit schema retention, unchanged defaults, invalid save preserves source
T8_ADVERSARIAL_PASS old registry, all editor kinds, preserved source, prohibited rows
T8_ADVERSARIAL_PASS new registry, all editor kinds, preserved source, prohibited rows
{"probe":"test/unit/agent-web.test.ts:67 hardcoded old-registry assertion","expected":false,"standalone":false,"combined":true,"combinedAssertionWouldFail":true}
```

Both final detached-checkout status checks showed only `?? node_modules`, the reviewer-created dependency symlink. No tracked files changed. No worker checkout was modified.

## Adversarial classes

- stale_state: Server creation followed by saving the old schema-less input still stores schema 1. Web old-registry handling passed, as did actual todo 1 registry metadata. Hidden-source preservation passed. No production stale-state defect was found in these changes. The web test's stale metadata assumption is an integration note below.
- dirty_worktree: Work was pinned to immutable commit hashes in detached checkouts. Later worker edits cannot influence these results. The only untracked detached-checkout entry was the authorized node_modules symlink.
- misleading_success_output: Success was checked against actual test summaries, exit 0, implementation, saved-source assertions, and image contents rather than headings or counts alone. Todo 8's before artifact says exit 0 despite four failures; the contradiction is explicitly recorded below. The QA JSON contains concrete DOM attributes and saved-source details, and each referenced image was opened. Those historical DOM observations were not independently replayed in a browser.
- malformed input: The executed suites and independent server probe cover unsupported schema values and preserve the previous valid file on rejection. The new web controls have no event handler enabling prohibited tools; validation also rejects programmatic forbidden values.
- cancel/resume, repeated interruption, prompt injection: No new asynchronous operation or model-text rendering boundary in these two todos. These are not blockers for the scoped changes.
- hung/flaky checks: New behavior tests have no fixed sleep or polling dependency. The inspected browser fixture uses MutationObserver with a bounded timer rather than fixed delays. Historical cleanup claims were not independently reconstructed.

## Direct remove-ai-slops and programming pass

The advertised skill root contained only bun-1-4; the local Claude skills directory was empty. Neither remove-ai-slops nor programming was available as a loadable skill. Their criteria supplied in the review brief were applied directly to both diffs, production paths, tests, and guards.

- Excessive/useless tests: Todo 1's guard overlaps the basic create assertion, but the ordinary test adds flow-map handling and rejected writes; these exercise distinct outcomes. Todo 8's new test is long and repeats several guard checks; it could be reduced without losing coverage. This is a maintenance note, not a failure of a stated todo criterion.
- Deletion-only/removal-only tests: Hiding schema is paired with preserving the stored value and other edits. Prohibited-tool checks pair display with disabled state, validation, and source exclusion. No new test solely asserts that a source file or feature was deleted.
- Tautologies/implementation mirroring: Todo 8's source substring assertions at `test/unit/agent-web.test.ts:98-107` mirror local variable names, whitespace, and statement ordering rather than proving DOM behavior. They are brittle and weaker than the screen QA. The registry absence assertion at line 67 demonstrably pins a transient implementation state; see the integration note.
- Prose pinning: Exact requested labels are part of the plan, but pinning the whole explanatory sentence independently in both test and guard adds maintenance burden. Prefer semantic rendering checks or comparison to the shipped dictionary for non-contract prose.
- Production extraction/parsing/normalization: Todo 1's withSchema helper has two real callers, preserves block-style bytes, and uses the existing serializer for flow maps. The extra parse verifies the injected document; no new parser framework or unrelated normalization was added. Todo 8's forbidden renderer separates a genuinely different, non-editable row and shares its reason without introducing dependencies. No unnecessary production abstraction or scope drift found.
- Existing tests were adapted to the changed contract rather than disabled. No skipped tests, weakened security rule, fixed sleep, or type/lint suppression was introduced.
- Required peer-report comparison: No separate code-review report or notepad path for these two commits was supplied or found in the supplied task evidence. Therefore its explicit remove-ai-slops/programming coverage cannot be confirmed. This gate's direct check does not pretend that such a report exists. F1-F4 are later plan-wide work, so this input gap is not a blocker for the two pinned todo checks.

## Notes requiring attention before integration

### N1: Todo 8's old-server fixture is actually the current production registry

Evidence: `2c9df490:test/unit/agent-web.test.ts:23,66-67`; `244e59e0:src/agent/fields.ts:16,43-46`.

REGISTRY is obtained from registryMetadata(), then the new old-server test asserts that no row has a hidden key. Todo 1 intentionally adds hidden:true to the schema row. Importing the actual metadata from both pinned commits reproduced false for the old registry and true for todo 1. Therefore the line-67 assertion will fail in a combined tree even though the production web behavior works with that metadata.

Action: Make the old-server test input explicitly omit hidden metadata rather than asserting that the production registry is old; retain a separate actual-current-registry case. Re-run agent-web after combining the lanes. This is a proven integration prerequisite, not a failed test on either independently requested exact commit, so it is a NOTE for this scoped gate rather than a blocker.

### N2: Incorrect before-test exit metadata

Evidence: `2c9df490:.omo/evidence/agent-ux-ae654616/task-8-before.txt:5,81` says `[exit 0]` and `4 fail` respectively.

The file genuinely contains failing assertions, satisfying the plan's requirement to retain failing-before output. The exit-status annotation is inconsistent and must not be used as an automated success signal. Correct the evidence annotation or preserve the true command exit status in the next evidence capture; do not rewrite the failure details.

### N3: Source-text assertions provide narrower assurance than their comments imply

Evidence: `2c9df490:test/unit/agent-web.test.ts:98-107`.

These assertions prove that strings occur in app.js, not that the rendered switch is disabled or its described-by target exists. Historical browser QA and inspected code provide that additional evidence here. Prefer behavioral DOM assertions when this test is next changed; this gate does not require an unrequested renderer refactor.

## Checked artifact paths

All relative source paths below are resolved at the indicated pinned commit, not at a mutable worker HEAD.

- `.omo/plans/agent-ux-ae654616.md` at 244e59e0: original scope, IS-1/3/4, Must have, Must NOT have, Verification strategy, todo 1, todo 8, and commit strategy/success table.
- 244e59e0 complete commit metadata and diff; `src/agent/fields.ts`, `src/agent/files.ts`, surrounding `src/agent/definition.ts`; changed `test/unit/agent-api.guards.ts`, `agent-definition.test.ts`, `agent-files.guards.ts`, `agent-files.test.ts`.
- 244e59e0 `.omo/evidence/agent-ux-ae654616/task-1-before.txt`, `task-1-after.txt`, `task-1-schema.txt`.
- 2c9df490 complete commit metadata and diff; `web/agents.js`, `web/agents.d.ts`, `web/app.js`, `web/i18n/agents.js`, `web/i18n/agents.d.ts`, `web/style.css`; changed `test/unit/agent-web.test.ts`, `agent-web.guards.ts`, `test/fixtures/agent-web-qa.ts`.
- 2c9df490 `.omo/evidence/agent-ux-ae654616/task-8-before.txt`, `task-8-after.txt`, `task-8-qa.txt`, `task-8-qa.json`.
- 2c9df490 `.omo/evidence/mutation/2026-11-05T035002.438Z-agent-web-seed1390491676.json`: inspected seed/count and all 24 verdict entries (killed). No claim that this random sample specifically exercised the new hidden branch or that mutation was rerun in this gate.
- All nine images under the web worker's `.omo/evidence/agent-ux-ae654616/`: `task-8-desktop-1440-new-editor-top.png`, `task-8-desktop-1440-new-editor-tools.png`, `task-8-desktop-1440-new-editor-switched.png`, `task-8-desktop-1440-edit-editor.png`, `task-8-desktop-1440-edit-saved.png`, `task-8-desktop-1440-new-editor-en-tools.png`, `task-8-mobile-390-new-editor-top.png`, `task-8-mobile-390-new-editor-tools.png`, `task-8-mobile-390-new-editor-rules.png`. Each was opened and visually inspected; no blank, overlapping, or horizontally clipped task UI was observed.

## Exact evidence gaps and limits

1. No separate peer code-review artifact or notepad path was supplied; their coverage cannot be attested.
2. The manual QA driver referenced as `/tmp/zgw-agent-ux-qa/qa.ts` is not committed with the evidence. The browser flow and curl flow were not independently rerun in this gate. Historical PNGs were visually inspected, and production/file/editor behavior was independently checked as described above.
3. No immutable source hash is embedded in the historical screenshot evidence. Its contents agree with the reviewed change, but screenshot provenance is weaker than the exact-commit test results.
4. Full test:all, private-baseline scanning, plan-wide E2E, and fresh mutation runs were not run for this two-todo gate; the plan assigns full execution evidence to later todos. The changed-file privacy scan does not substitute for those gates.
5. No before/after operating-home filesystem marker was available for reconstructing the executor's claimed cleanup. The reviewer invoked no operating gateway API, DB, restart, or deployment operation.
6. The available interface had no JS eval tool, so the requested agentToolkit.status query was executed in a Bun JS process. It returned ULW_LOOP_PLAN_MISSING for this child session. This report therefore uses the specified fallback evidence path.

## AdversarialVerify JSON: todo 1

```json
{
  "todo": 1,
  "commit": "244e59e0ee996dbbc57f66e48f0111345e9b5a6f",
  "verdict": "confirmed",
  "failure_class": null,
  "evidence": [
    "Detached exact-commit run: 52 pass, 0 fail, including all 41 named acceptance tests and the API registry guards; typecheck exit 0.",
    "Independent CRLF, stale schema-less save, explicit schema retention, unchanged defaults, and invalid-save preservation probes passed.",
    "Before/after and schema API evidence present; requested guard exists; diff and metadata meet scoped Must-NOT, author, trailer, and changed-file privacy checks."
  ],
  "repro": [
    "At 244e59e0 in a detached checkout, use the clean environment above and run bun test test/unit/agent-files.test.ts test/unit/agent-definition.test.ts test/unit/agent-api.test.ts.",
    "Run bunx tsc --noEmit -p . in the same clean environment."
  ],
  "confidence": 0.97
}
```

## AdversarialVerify JSON: todo 8

```json
{
  "todo": 8,
  "commit": "2c9df4904e7e91c5e3f76c42632becd831e08cc4",
  "verdict": "confirmed",
  "failure_class": null,
  "evidence": [
    "Detached exact-commit run: 75 pass, 0 fail, including all 36 named acceptance tests; typecheck exit 0.",
    "Independent old/new registry probes passed across editor kinds, preserving schema source and retaining read-only forbidden rows.",
    "All nine referenced desktop/mobile images inspected; requested labels, visible reason, disabled switch rendering, and retained origin badges agree with production code.",
    "Integration note: test/unit/agent-web.test.ts:67 will fail with todo 1 metadata; standalone acceptance passes. Before evidence line 5 incorrectly says exit 0 despite four failures."
  ],
  "repro": [
    "At 2c9df490 in a detached checkout, use the clean environment above and run bun test test/unit/agent-web.test.ts test/unit/settings-i18n-web.test.ts test/unit/web-i18n-c.test.ts test/unit/ui-language.test.ts.",
    "Run bunx tsc --noEmit -p . in the same clean environment.",
    "For integration note N1, compare registryMetadata().some(row => 'hidden' in row) at 2c9df490 and 244e59e0: false versus true; line 67 requires false."
  ],
  "confidence": 0.93
}
```
