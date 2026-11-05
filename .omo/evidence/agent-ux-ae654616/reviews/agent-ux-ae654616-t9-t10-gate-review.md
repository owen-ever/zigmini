# Gate review: agent-ux-ae654616 todos 9 and 10

recommendation: APPROVE
blockers: []

This is approval of the two pinned todos, not approval of the full plan, later uncommitted work, a merge, or deployment.

## Scope and original intent

originalIntent: Make agent configuration understandable without memorizing skill names: explain what belongs in role instructions, let those instructions override the profile form of address for agent sessions only, and replace skill-name typing with an installed-skills checklist without losing existing selections.

desiredOutcome: An operator sees a four-part English/Korean guide and a placeholder rather than prefilled role text, keeps main's existing nickname behavior, selects multiple skills from the engine's list, retains missing skills unless explicitly unchecked, and can save safely while the list is unavailable.

userOutcomeReview: The pinned implementation delivers those outcomes. The guide and checklist are visible and legible in the inspected desktop/mobile captures. Production prompt composition selects the agent-only nickname variant. Independent execution of the production checklist renderer and serialization paths preserved a missing selection while another checkbox changed, removed it only on explicit uncheck, and preserved saved source during list failure. No criterion-backed product blocker was found.

Reviewed commits:

- Todo 9: `3caab90cbf876538a90349ba9932cbd63bdb2b68`.
- Todo 10: `b8fb6b2932e865443fdbd7e1aa3b75d7ea4fa37f`.

Path aliases used below:

- `P`: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`.
- `W`: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-w2`.
- `E`: `W/.omo/evidence/agent-ux-ae654616`.
- `T`: the detached checkout initially created at `$TMPDIR/verify-t910`, pinned to `b8fb6b29`; now in `~/.Trash/verify-t910-st_01a1aa1b`.

All source line references below refer to `b8fb6b29`, not the concurrently edited worker tree. The worker tree was not modified. Source changes were inspected through `git -C W show <sha>` and the detached checkout. The explicit report destination in the task overrides the generic attempt-directory convention; a JS eval tool was not available.

## Criteria reviewed

Read `P/.omo/plans/agent-ux-ae654616.md`, including IS-2, IS-5, Must have, Must NOT have, Verification strategy, the complete todos 9/10 at lines 300-322, and the final success-criteria mapping. Also read `P/.omo/ulw-execute/brief-common.md`.

| Criterion | Evidence and result |
| --- | --- |
| IS-2 / T9 guide | `web/agents.js:44`, `web/app.js:5196`, and the two i18n files provide scope, tasks/results location, prohibitions, and form of address. Native `details`/`summary` is expanded for creation and folded for existing agents. The inspected Korean/mobile and English/desktop images show all four items. Both translations communicate the intended meaning naturally. |
| T9 placeholder, not value | `web/agents.js:525` starts with the split body rather than the old example value; `web/app.js:5283` onward assigns the template to `placeholder`. Existing typed body is retained. Executor QA records the saved body, and the reproduced unit suite covers empty-new-body serialization. |
| T9 main unchanged | `src/profile-prompt.ts:37-57` shares nickname sanitization but preserves the original main sentence. `host/omo-bridge/agent-control.ts:295` uses `agentNicknamePrompt`; main/work are not changed to that variant. The reproduced profile and agent-control tests pass. |
| T9 agent override and no-nickname cases | The agent nickname directive ends with the requested role-instruction exception. Undefined, blank, and built-in default nicknames retain the existing outputs. The first-turn agent prompt ends with the exception; the pre-existing conditional daily reminder can follow it on later turns. This review does not interpret todo 9 as removing the separate daily-reminder behavior. |
| T9 guard | `test/unit/agent-control.guards.ts:170` checks actual composed first-turn routing, with mutation regions at lines 23-26. The added profile-prompt guard also executes in the reproduced suite. |
| IS-5 / T10 source and ordering | `web/app.js:5019-5026` requests `/api/commands?conv=main`; `web/agents.js:606-619` filters exact `source === "skill"`, strips `skill:`, deduplicates, and sorts installed names. Missing saved names precede the installed list. Pure-function tests and independent renderer probes agree. |
| T10 missing values / round trip | Missing names are checked and tagged, stay selected when another skill is checked, and can be explicitly unchecked. Independent production-renderer callbacks followed by `composeSource` and server `parseAgentDefinition` reproduced these cases. |
| T10 search | `web/app.js:5067-5085` creates search only above 10 options. Independent renderer probes covered 0, 1, 10, and 11 options, a matching query, and a query with no matches. |
| T10 503 | `web/app.js:5024`, `5045-5059`, and `5096` render failure/retry and disable saved checkboxes. Executor QA supplies the real-page 503/save/retry scenario. Independent renderer execution confirmed disabled checked values, retry dispatch, and byte-identical untouched source. |
| T10 shared defaults / no free text | `renderEditorRow` selects the same `renderSkillsControl` branch for every skills row. New/defaults metadata probes and the inspected defaults screenshot agree. The former skills textarea branch is gone; search is filtering only, not free-form skill entry. |
| T10 checkbox semantics | Inputs use native `type="checkbox"` inside a labelled group. On/off settings remain switches. Updating todo 8's blanket checkbox-absence assertion was required by the plan's explicit multi-select exception, not a weakening of a still-valid expectation. |
| T10 guard | `test/unit/agent-web.guards.ts:240` exercises missing-value retention and unavailable-list data; the mutation region includes `skillOptions`. It passed in the reproduced suite. |
| Shared guard ratio | There are two added guards among five added todo-9 tests and one guard among two added todo-10 tests. These scoped additions exceed 20%; plan-wide counting and random mutation execution remain todo 27 work. |
| Must NOT / metadata | No Android or delegation implementation, production DB/service changes, field-order move, rule-content explanation, security-rule relaxation, or file-deletion feature is introduced by these commits. Both author and committer are `owen-ever <215776236+owen-ever@users.noreply.github.com>`. Full commit metadata contains no `Co-authored-by` trailer. The changed-file/evidence scan found no home absolute paths or such trailer text. |

## Independent execution

Created the checkout exactly at the pinned commit and linked the existing dependency installation:

```sh
git -C ~/Developer/zigmini-gateway worktree add --detach "$TMPDIR/verify-t910" b8fb6b29
ln -s ~/Developer/zigmini-gateway/node_modules "$TMPDIR/verify-t910/node_modules"
```

The requested test command was run in that checkout:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 \
  bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts \
  test/unit/agent-control.test.ts test/unit/profile-prompt*.test.ts
bunx tsc --noEmit -p .
```

Observed final output:

```text
540 pass
1 fail
3328 expect() calls
Ran 541 tests across 32 files. [434.00ms]
REVIEW_TEST_EXIT=1
REVIEW_TYPECHECK_EXIT=0
```

The single failure is the explicitly disclosed base harness gap:

```text
ReferenceError: botRow is not defined
  renderApproval .../test/unit/decisions-web.test.ts:32:21
  renderApprovalHarness .../test/unit/decisions-web.test.ts:130:125
  .../test/unit/decisions-web.test.ts:152:24
(fail) an explicit unloaded canonical card shows Loading despite historical resolution
```

It is not a todo-9/10 finding. No tests were edited, skipped, or weakened. All other tests, including the relevant new tests and guards, passed. The first background run's tool response was truncated and its completion output was unavailable through the exposed tools. After a process check showed it was no longer running, the command was repeated with an in-memory output-summary wrapper to obtain the exact evidence above. This was evidence recovery, not a retry to obtain green results.

LSP diagnostics were attempted for `src/profile-prompt.ts` but could not initialize: the installed TypeScript 7.0.2 package provides no `tsserver.js`. The independent `tsc --noEmit -p .` completed with exit 0.

### Additional adversarial renderer execution

Used `git show b8fb6b29:web/app.js` as input to the repository's existing `appFunctions` harness. Executed the actual `renderSkillsControl`, `peSpan`, and `peButton` functions against a minimal DOM double with an `innerHTML` setter that throws. This was not a browser run and did not open a tab. Imported the real `skillOptions`, editor state/value functions, source composer, registry, and server parser.

Inputs included installed `skill:a`/`skill:b`, duplicate `skill:a`, an extension command that must not be listed, saved `zzz-removed` and `b`, and a skill named `<img src=x onerror=globalThis.PWNED=1>` with an SVG-looking description.

Observed:

```text
PASS production checkbox callbacks preserve missing names, remove only explicitly unchecked names, and round-trip hostile text as data
PASS search boundary 0/1/10/11 and matching/no-matching filters
PASS unavailable list disables saved checkboxes, invokes retry, and untouched source stays byte-identical
PASS new/defaults editors share skills widget metadata; DOM probe complete
```

Specifically, checking `a` produced parsed skills `["zzz-removed", "a", "b"]`; checking the hostile-looking name retained it as a string; unchecking `zzz-removed` removed only that selection. No image/SVG nodes or HTML sink were used, and no injected global appeared. The production rendering path uses `textContent`, DOM properties, and fixed selectors rather than interpolating names into HTML or selectors. This is executable sink/serialization evidence, not a claim of a fresh browser XSS run.

## Checked artifacts and provenance

Read these committed evidence files in full and compared each worker-disk blob hash with `b8fb6b29:<path>`; all eight pairs matched:

- `E/task-9-before.txt`: 108 pass / 6 fail before implementation.
- `E/task-9-after.txt`: 128 pass / 0 fail and typecheck exit 0.
- `E/task-9-qa.json` and `E/task-9-qa.txt`.
- `E/task-10-before.txt`: 40 pass / 2 fail before implementation.
- `E/task-10-after.txt`: 72 pass / 0 fail and typecheck exit 0.
- `E/task-10-qa.json` and `E/task-10-qa.txt`.

Viewed these six git-ignored PNG files, rather than relying on their success labels:

- `E/task-9-desktop-1440-new-editor-guide-en.png`.
- `E/task-9-mobile-390-new-editor-guide.png`.
- `E/task-10-desktop-1440-edit-editor-not-installed.png`.
- `E/task-10-desktop-1440-edit-editor-skills-503.png`.
- `E/task-10-desktop-1440-defaults-skills.png`.
- `E/task-10-mobile-390-new-editor-skills.png`.

These show the guide and placeholder, missing checked value/tag, disabled failure-state selection/retry, shared-defaults checklist, and phone-width checklist without blank or overlapping content. Remaining named PNGs were listed on disk but not all viewed. The PNGs are untracked, so their historical association with the exact commit cannot be authenticated from Git alone.

Inspected the referenced scratch QA driver `/tmp/zgw-agent-ux-w2-qa/qa.ts`, including its real-surface assertions for todos 9/10 and its screenshot/result collection. It uses the isolated inbox-server fixture, Aside, actual checkbox operations, saved-source/API reads, and a tab-local 503 `Response`. It was not executed by this reviewer. It is mutable scratch evidence, not a committed reproducer.

Checked changed source/test paths through the two exact commit diffs:

- `host/omo-bridge/agent-control.ts`, `src/profile-prompt.ts`.
- `web/agents.js`, `web/agents.d.ts`, `web/app.js`, `web/style.css`.
- `web/i18n/agents.js`, `web/i18n/main.js`.
- `test/unit/agent-control.guards.ts`, `test/unit/profile-prompt.guards.ts`, `test/unit/profile-prompt.test.ts`.
- `test/unit/agent-web.test.ts`, `test/unit/agent-web.guards.ts`.
- `test/fixtures/agent-web-qa.ts`.

Also inspected `src/agent/definition.ts` and `src/hub.ts:325-326` for serialization/allowlist contracts, plus the existing DOM/function-extraction harness. No assumptions about unread worker changes enter this verdict.

## Direct remove-ai-slops and programming review

Loaded and consulted:

- `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/remove-ai-slops/SKILL.md`.
- `~/.zigmini/omo/5.1.51-zgw.4/node_modules/omo-ai/plugin/skills/programming/SKILL.md`.
- Its `references/typescript/README.md`.

Applied their criteria directly to the production diff, tests, guards, and QA driver. Their implementation/refactoring workflows do not override this task's report-only authorization. In particular, the programming skill says, "a test MUST NOT assert natural-language prompt text." Todo 9 explicitly prescribes checking the exception phrase and unchanged main sentence. I record the resulting prose-test maintenance issue below rather than invent a product rejection that contradicts the supplied acceptance criteria.

| Perspective | Direct finding |
| --- | --- |
| Excessive/useless tests | The new web mega-tests mix dictionary literals, source-code fragments, CSS selector presence, and serialization behavior. This creates maintenance coupling; passing them alone is not UI proof. Independent callback execution and image inspection supplied the missing review evidence. NOTE, not a failed product criterion. |
| Deletion-only/removal tests | `test/unit/agent-web.test.ts:133-135` asserts the old body dictionary key/export are absent. These assertions verify removal, not the user outcome; the adjacent empty-body/save assertions are the useful behavior checks. NOTE. |
| Tautological tests | `test/unit/profile-prompt.test.ts:198` compares prompt output with the same production builder's output. It would be insufficient alone; the independent expected variant, real extension routing, and direct diff inspection supply separate evidence. NOTE. |
| Implementation-mirroring tests | `test/unit/agent-web.test.ts:141-152` and the end of the todo-10 test pin `document.createElement`, branch spelling, and CSS strings. These can fail after a behavior-preserving rewrite. NOTE. |
| Prompt/copy pins | Profile tests/guards and guide/help assertions pin full natural-language sentences. These do not prove a model will obey the instructions and create rewording churn. The prescribed prompt variant is present, but this approval does not elevate string checks into model-behavior evidence. NOTE. |
| Production extraction | The shared nickname helper has two real callers and keeps sanitization/default handling identical; the named agent variant is explicitly requested. `skillOptions` is the plan's requested pure seam. No speculative subsystem or duplicate parser was added. |
| Parsing/normalization | Skill prefix removal, list deduplication, and ordering serve the requested selector. `widgetValue` still accepts old comma/newline strings even though the UI now sends arrays (`web/agents.js:586-590`), and `bare` stringifies values already checked as strings. These are unnecessary compatibility/coercion remnants, but no second free-text UI remains. NOTE. |
| Boundaries/errors | Command results cross an API boundary; filtering untrusted rows is justified. Failed reads become an explicit unavailable state, not an empty successful save. DOM text sinks protect skill names/descriptions. No new dependencies, suppressed type errors, or unchecked HTML insertion. |
| Async/state | Loading and rendering do not mutate editor values; checkbox changes intentionally do. The implementation does not cancel or generation-check pending list reads across close/reopen. That interleaving was not independently exercised and is not claimed as proven; it is not a separately stated success criterion. |
| Complexity/size | The widget adds UI work to the existing large app module; this follows the plan's named surface. The skill's broad module-splitting preference is not grounds for an unrequested architecture change or gate rejection. Native details/checkboxes avoid custom interaction machinery. |
| Test reliability | Added unit/guard code has no fixed sleeps. The inspected QA helper observes DOM mutations with a bounded failure timeout. Count-only checks in portions of the scratch QA are weaker than exact value checks; see gaps below. |
| Scope drift | No out-of-scope production feature or policy change found. Updating the existing UI fixture from textarea filling to checkbox selection follows the changed surface. |

Peer-report comparison: no separate todo-9/10 code-review artifact or notepad path was supplied or located in the reviewed evidence/review directories and scoped searches. Therefore I cannot confirm another report explicitly covers these skill perspectives and all overfit categories. This direct pass does not pretend such a report exists. F2 is later plan-wide work; this input gap is not a new blocker for these pinned todos.

## Adversarial classes and exact evidence gaps

- Malformed/unavailable input: existing new tests cover null/undefined command lists, filtering, duplicates, and prefixed names; independent execution covered unavailable saved rows. No exhaustive malformed transport-body suite was added or claimed.
- Injection: independently exercised hostile-looking skill names/descriptions through the actual renderer and parser; no HTML sink. No live-browser injection replay was performed.
- Saved-value loss/order: independently exercised installed/missing selections, other-checkbox changes, explicit removal, unavailable-state source preservation, and search boundaries. Ordinary listed/saved names retain their intended semantics.
- Stale state/cancel-resume: inspected close/reset and pending-read handlers. No new browser session or close/reopen race was driven. The code has no generation token for old list responses; treat cross-dialog interleavings as unverified, not as a reproduced defect.
- Dirty worktree: avoided concurrent worker source; tested the exact detached commit. Evidence text was hash-compared against Git.
- Misleading success output: did not equate QA check counts with approval. The scratch 503-save assertion checks array length rather than exact names (`/tmp/zgw-agent-ux-w2-qa/qa.ts:252`), and its retry assertion checks that some value is checked (`:257`). The artifact includes the actual value, and independent byte-preservation/callback probes strengthen those claims, but the scratch assertions themselves remain weak.
- Hung commands/flaky tests: commands completed; no test timeout was increased. The only suite failure is the disclosed base harness gap. A second run was required solely because the background tool did not expose the completed summary.
- Repeated interruptions: no application workflow in these two todos requires interruption recovery beyond list failure/retry. No external interruption experiment was run.
- Actual model adherence: inspected and tested prompt composition, not a probabilistic model response using a competing nickname. The plan's proving scenario for IS-2 names `agentNicknamePrompt`; that artifact is delivered.
- Mutation/full-suite/security gates: the new guards ran as unit tests. Random mutation execution, `test:all`, and the repository-wide private-string scan were not rerun; those belong to todo 27/final integration. This review performed only the scoped changed-file privacy scan.
- Whitespace: `git diff --check 3caab90c^ b8fb6b29` reported three trailing spaces in captured failing-test source excerpts at `E/task-9-before.txt:106,124,136`. These are evidence-format notes, not production/test-behavior failures.
- Report inputs: no peer code-review report or notepad was available, as stated above. No new browser tabs were opened, per the explicit instruction.

## Cleanup

Moved the entire detached checkout, including its dependency symlink, to `~/.Trash/verify-t910-st_01a1aa1b` using absolute source/destination paths, then ran `git -C ~/Developer/zigmini-gateway worktree prune`. The command exited 0 and emitted:

```text
REVIEW_CHECKOUT_TRASHED_AND_WORKTREES_PRUNED
```

No browser, gateway, bridge, or model process was started by this reviewer. No implementation fix, commit, merge, or push was made. The only authored artifact is this report in the specified parent worktree.

## AdversarialVerify JSON

```json
[
  {
    "type": "AdversarialVerify",
    "todo": 9,
    "commit": "3caab90cbf876538a90349ba9932cbd63bdb2b68",
    "recommendation": "APPROVE",
    "verdict": "confirmed",
    "failure_class": null,
    "blockers": [],
    "findings": [],
    "evidence": [
      "Inspected IS-2, todo 9, Must NOT, exact diff, committed before/after evidence, QA matrix, and desktop English/mobile Korean captures.",
      "Agent-only nickname variant and required guard execute in the pinned suite; main/work and no-nickname cases pass.",
      "Combined verification: 540 pass, 1 disclosed base decisions-web harness failure; tsc exit 0."
    ],
    "repro": [
      "Use detached b8fb6b29 and the clean-environment test/typecheck commands recorded above.",
      "Inspect src/profile-prompt.ts:37-57, host/omo-bridge/agent-control.ts:295, and the task-9 captures listed above."
    ],
    "confidence": 0.94
  },
  {
    "type": "AdversarialVerify",
    "todo": 10,
    "commit": "b8fb6b2932e865443fdbd7e1aa3b75d7ea4fa37f",
    "recommendation": "APPROVE",
    "verdict": "confirmed",
    "failure_class": null,
    "blockers": [],
    "findings": [],
    "evidence": [
      "Inspected IS-5, todo 10, Must NOT, exact diff, all task-10 text/JSON evidence, and missing-value/503/defaults/mobile captures.",
      "Independent actual-renderer callbacks plus server parsing preserve missing names across selection changes and remove them only when unchecked; hostile names remain text/data.",
      "Independent search probes pass at 0/1/10/11 options; failure-state values are checked/disabled, retry dispatches, and untouched source remains byte-identical.",
      "Required missing-value guard passes; combined verification has only the disclosed base harness failure, and tsc exits 0."
    ],
    "repro": [
      "Use detached b8fb6b29 and the clean-environment test/typecheck commands recorded above.",
      "Execute renderSkillsControl through test/unit/settings-i18n-web.guards.ts appFunctions with the inputs and state transitions recorded in the independent-renderer section."
    ],
    "confidence": 0.93
  }
]
```
