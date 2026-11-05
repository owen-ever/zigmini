# Task 23 independent AdversarialVerify

## Recommendation

REJECT. Two reproducible keyboard defects violate the requested interactive walkthrough and risky-action protection. The requested checks pass, but they do not exercise the failing event handlers.

- Reviewed commit: `4e942c34d89a779011a85dfbbaf1ff881d4eb48a`.
- Branch: `feat/agent-ux-ae654616-t23`.
- Source root: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t23` (read-only throughout this review).
- Report root: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`.
- Reviewer task: `st_01a1aa74`, November 5, 2026.

## originalIntent

Give a first-time operator a short, clear, interactive introduction to the whole app, not a passive slide show. The operator's order is input, sidebar main and agents, New session, inbox, Agents, + Agent and knowledge files, then Settings. The plan's IS-23 requires automatic first-use presentation and replay from Settings. Todo 23 adds real-element interaction, one short sentence per step, localization, skip/progress, Escape, focus containment, temporary mobile-sidebar disclosure, a browser-local completion flag, and no external library.

## desiredOutcome

A desktop or phone user can complete all seven steps by interacting with the app, safely learn about New session without invoking it, skip at any point, and return to ordinary use. Completion or skipping prevents later automatic starts; the Settings button explicitly replays the tour. Keyboard users must be able to perform the same required progression.

## blockers

The criterion IDs below label explicit clauses of todo 23 / the review brief; they are not new requirements.

### T23-B1: Keyboard activation bypasses the New session shield

- Severity: P2.
- violatedCriterion: `T23-RISKY-ACTION` - todo 23 substitutes Next when the real action is risky; the review brief requires that the tour not disrupt ordinary app use.
- evidencePointer: `web/tour.js:234-240`, `web/tour.js:351-356`, `web/app.js:2356-2358`; deterministic probe output below.
- Observation: On step 3, initial focus is Next. Shift+Tab calls `focusCycle()`, whose first entry is still the real `#rotate-session` button. Enter is not cancelled in Next mode. The transparent shield blocks pointer hit testing only; it cannot block keyboard activation. The existing app handler consequently opens the actual New session confirmation and, if accepted, sends `conversation.rotate` during the supposedly protected step.
- Reproduction: Reach step 3 by typing and clicking the main row; press Shift+Tab and then Enter. The production tour handler moves focus to `rotate-session` and leaves Enter unprevented while its shield remains visible.
- Required correction: Exclude protected targets from keyboard interaction in Next mode and prevent activation through that target during the protected step. Add a behavioral regression that drives the installed handler, rather than merely asserting the `advance` string or shield styling.

### T23-B2: Keyboard users cannot advance the sidebar step

- Severity: P2.
- violatedCriterion: `T23-KEYBOARD` - todo 23 requires real-element progression and focus containment; the review brief explicitly requires keyboard basics.
- evidencePointer: `web/tour.js:230-240`, `web/tour.js:243`, `web/tour.js:357-363`, `web/index.html:17`, `web/app.js:1197-1208`; deterministic probe output below.
- Observation: Step 2 targets the `#conv-list` UL, but `focusTarget()` only considers that first framing element, not the actionable rows in `step.hit`. The UL is not focusable, so the trap contains only Skip. Existing rows are click-only LIs with neither keyboard activation nor a tab stop. `hitMode()` nevertheless considers them usable and hides Next. Repeated Tab or Shift+Tab can only reach Skip; the user cannot perform step 2 with a keyboard.
- Reproduction: Type in step 1 and press Tab repeatedly at step 2. Focus moves from the tour bubble to Skip and remains there, with Next hidden.
- Required correction: Make an actual sidebar action keyboard reachable and activatable within the tour's focus cycle, or provide the specified unavailable-action fallback when no usable keyboard action exists. Cover the installed controller at this step.

## userOutcomeReview

The pointer-oriented walkthrough is substantially present. Its seven-step order, short bilingual copy, progress, replay button and mobile layout match the brief. However, a keyboard user cannot complete it and the protected New session action is not protected from keyboard activation. Therefore the user-visible outcome is not complete even though the unit suite, typecheck, screenshot matrix and pure-function mutation evidence report success.

## Independent checks and evidence

### Commands reproduced

From the reviewed source root:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/ui-language.test.ts test/unit/settings-text.test.ts
bunx tsc --noEmit -p .
```

Observed: **507 pass, 0 fail, 3,206 expect calls, 33 files; unit exit 0; TypeScript exit 0**. This differs legitimately from the worker's 515 count because its recorded command additionally includes `misc-text.test.ts`.

The first invocation was backgrounded, but this tool surface supplied no session-output/monitor tool and did not deliver its final receipt during the review. The same short commands were rerun in the foreground solely to obtain definitive output and exits, not to retry a failing test. No first-run success is inferred.

`git diff --check 4e942c34^ 4e942c34` exited 0. Git status before and after verification contained only the pre-existing untracked `node_modules` symlink. No source or test edits were made.

Language-server diagnostics could not initialize: TypeScript 7.0.2 provides no `tsserver.js` for the installed language server. The explicit compiler check above passed; language-server results are not claimed.

### Deterministic production-controller probe

A file-free `bun -e` probe imported the real `installTour` from `web/tour.js`. Its minimal document supplied the real target tags (textarea, UL, LI, buttons), event listeners, focus state, target rectangles and a queued timer implementation. It typed into the input, drained the queued transition, tabbed at step 2, clicked the main row, Shift+Tabbed at step 3, and dispatched Enter. Assertions passed for the following observed output:

```json
{"probe":"sidebar-keyboard","step":2,"focusSequence":["tour-bubble","text-btn tour-skip","text-btn tour-skip","text-btn tour-skip"],"nextHidden":true}
{"probe":"risky-keyboard","step":3,"shiftTabFocus":"rotate-session","enterPrevented":false,"shieldHidden":false}
{"probe":"skip-cleanup","active":false,"rootHidden":true,"tabPrevented":false,"done":"1"}
```

This is controller-level evidence, not a fresh browser or assistive-technology run. The real application's confirmation/rotation consequence is established by the inspected click handler at `web/app.js:2356-2358`. No browser tabs, gateways or engine processes were opened.

### Criterion matrix

| Criterion | Evidence and result |
| --- | --- |
| Exact seven-step order | `web/tour.js:27-35` and the passing order guard match the operator's sequence. |
| Short natural Korean and English | Read all seven strings in both languages in `web/i18n/tour.js`; one explanatory sentence per step, concise polite Korean and comprehensible English. Hints are separate action instructions. |
| Real input interaction, no automatic send | Input handler advances only for nonempty input; it does not call send. Step-1 Enter is intercepted. Worker desktop/phone QA checks unchanged message rows and retained draft. No fresh browser transmission check was run. |
| Real clicks and risky-action Next | Click handlers advance after the underlying app click. Step 3 uses Next and a pointer shield. FAIL for keyboard activation: T23-B1. |
| Sidebar keyboard progression | FAIL: T23-B2. The worker tests keyboard trapping only at step 1. |
| Skip, n/7, Escape | Source, pure guards and QA matrix cover these. Controller probe confirms skip hides the root, writes completion and no longer intercepts Tab. |
| Hidden targets and restoration | Mobile drawer is opened for the sidebar and removed by `restore()` on advance/skip. Phone capture and QA verify it. Covers are closed as needed to reveal later header targets. |
| Missing targets | `show()` advances over targets `reveal()` cannot expose. Worker fixture hides the inbox button and records 3/7 directly to 5/7. |
| Once-only automatic start and replay | App imports once and installs once at `web/app.js:5535-5541`; automatic start is gated by `zgw.tour.done`. Completion and skip write `1`; replay explicitly starts regardless of that flag. Required guard is present at `test/unit/tour-web.guards.ts:24`. |
| Replay resembles a button | Actual button in `web/index.html:149`; inspected completed Settings phone screenshot shows a distinct button. |
| External-library prohibition | Production imports are local i18n only; no dependency manifest change. |
| Mutation pair registered | New pair exists; `scripts/mutation-run.ts:138-139` discovers matching test filenames automatically. Final evidence files record no survivors. Mutation runs were inspected, not rerun. |
| Normal use after exit | Hidden-root CSS removes the shade from hit testing. State guards leave persistent once-installed listeners inert after exit; probe confirms Tab is not intercepted. Full post-exit browser clicking was not independently rerun. |
| Dialog semantics | Root has `role=dialog`, `aria-modal`, a label and labelled-by text. This establishes basic markup only, not screen-reader usability; the targets are outside the modal subtree and an assistive-technology walkthrough remains unverified. |

### Worker risk judgments

1. **Step 7 closes the new-agent editor:** Confirmed, but not an additional blocker under this brief. Clicking + Agent starts `showAgentView("editor")`; step 7 closes the covering dialog. `closeAgents()` increments the load generation and clears the editor (`web/app.js:4824-4834`), so an outstanding defaults response is discarded at `web/app.js:4859`. The operator explicitly selected + Agent as step 6 and Settings as step 7, without requiring a pause to edit or upload. The user sees where creation begins, not a full creation lesson. The QA intentionally records this behavior; no claim is made that it demonstrates the file editor itself.
2. **Step 6 assumes synchronous #pe-new creation:** Verified against the current code, not merely accepted from the worker. `showAgentView("list")` calls `renderAgentList()` before any await (`web/app.js:4842-4845`), and that renderer inserts `#pe-new` at line 4880. The reveal path uses the same synchronous list action if needed. This is a valid current contract, not a demonstrated race.

## Direct remove-ai-slops and programming pass

Neither named skill was available in the supplied skill catalog/root or the inspected Claude skill location. Their contextual criteria were applied directly to the production diff, unit tests, guards, mutation harness and QA fixture.

- **Excessive/useless tests and implementation mirroring:** NOTE at `test/unit/tour-web.test.ts:39-68`. Exact import spelling, counts of `tour.start()`, a fixed Settings z-index, whitespace-sensitive markup, and CSS placement after an unrelated security rule pin implementation structure rather than the requested interactions. They can pass while both blockers remain. Prefer installed-controller behavior coverage when correcting these defects.
- **Tautological checks:** The pure order/state/geometry guards compare against independent expected values and do test decisions. The browser fixture compares rendered copy with the shipped dictionaries; that proves shipped-copy equality, not linguistic quality. I separately read both language dictionaries.
- **Deletion-only/removal tests:** None added. The feature is additive. Statement-deletion mutants are mutation operators, not tests merely celebrating a requested removal.
- **Unnecessary extraction/parsing/normalization:** No new general parser, normalization framework or external dependency. Pure state/geometry helpers fit the plan's requested pure-function tests and existing module/declaration pattern. Small wrappers add export surface but are not an outcome blocker.
- **False confidence:** `test/unit/tour-web.guards.ts:118-139` restricts mutation regions to declarations and pure helpers, excluding `installTour`'s focus and activation handlers. The 62/62 result cannot establish those behaviors. `test/fixtures/tour-web-qa.ts:178-183` checks the focus loop only on step 1; pointer protection is checked with a mouse, not keyboard activation.
- **Determinism:** The new browser fixture uses MutationObserver-based bounded conditions rather than fixed sleeps. Some waits are registered after the action but first inspect the resulting state, so the relevant state transition is not missed. The review probe drains a captured callback queue and uses no timing delay.
- **Maintenance/scope:** Production changes remain in the requested web tour surface: one app import plus the startup/replay block, local strings, markup and appended CSS. No architecture or unrelated hardening issue is promoted to a blocker.

No separate task-23 code-review report was supplied or found in either task evidence review directory or the inspected task-artifact directory. The available `agent-ux-ae654616.review-notes.md` is a plan review, not a review of this commit. Consequently I cannot confirm that an earlier code review explicitly covered the same skills/slop criteria. This is an evidence NOTE, not an invented feature acceptance criterion; the direct review above was performed independently.

## Checked artifact paths

Paths below are relative to the source root unless explicitly described otherwise.

- `.omo/plans/agent-ux-ae654616.md`: IS-23, Must have/Must NOT, verification strategy, and full todo 23 at lines 440-448.
- Parent report root: `.omo/plans/agent-ux-ae654616.review-notes.md`, `.omo/ulw-execute/brief-common.md`, and task-23 entry in `.omo/ulw-execute/ledger.jsonl`. No dedicated task-23 notepad path was supplied or found; these are not substituted for one.
- Full `web/tour.js`, `web/tour.d.ts`, `web/i18n/tour.js`, `web/i18n/tour.d.ts`; relevant `web/app.js`, `web/index.html`, `web/i18n/main.js`, and `web/style.css` diff/context.
- `test/unit/tour-web.test.ts`, `test/unit/tour-web.guards.ts`, `test/mutation/tour-web.test.ts`, `test/fixtures/tour-web-qa.ts`, `scripts/mutation-run.ts`, and `package.json`.
- `.omo/evidence/agent-ux-ae654616/task-23-before.txt`, `task-23-after.txt`, `task-23-mutation.txt`, `task-23-qa.txt`, and `task-23-qa.json`. The before output is an import failure for the not-yet-created dictionary, not a demonstrated failing interaction.
- Final mutation evidence in `.omo/evidence/agent-ux-ae654616/`: `2026-11-05T064021.570Z-tour-web-seed1239903461.json` and `2026-11-05T064022.604Z-tour-web-seed801143638.json`. Inspected the complete sampled run, final full-run boundaries and all verdict/survivor fields by search.
- Historical and duplicate mutation artifacts in `.omo/evidence/mutation/`: `2026-11-05T063256.051Z-tour-web-seed1061175381.json`, `2026-11-05T063337.132Z-tour-web-seed362448231.json`, `2026-11-05T063338.204Z-tour-web-seed2046562612.json`, and both final filenames above. Metadata/verdict inspection confirms the old run's survivor and subsequent no-survivor reports; these were not new mutation executions.
- All 20 named PNG files exist. Visually opened six: `task-23-desktop-1-input.png`, `task-23-desktop-2-sidebar.png`, `task-23-desktop-light-1-input.png`, `task-23-mobile-2-sidebar.png`, `task-23-mobile-6-agent-create.png`, and `task-23-mobile-8-done-settings.png`. These show readable bubbles, framed targets, a temporary phone drawer and a visibly button-shaped replay control. Remaining captures were inventoried, not individually viewed.

## Provenance and exact evidence gaps

- Commit author and committer are `owen-ever <215776236+owen-ever@users.noreply.github.com>`; the message is the plan's requested message and has no Co-authored-by trailer.
- Text searches of the changed production/test/evidence paths found no `/Users/` or `/home/` absolute home paths. The committed files are unchanged from the reviewed tree. PNGs are ignored disk artifacts rather than committed files. This is the requested scoped check, not a rerun of the repository-wide private-string gate.
- No fresh browser QA, screen-reader run, mutation execution or full `test:all` was performed. The user explicitly requested no browser tabs and named the narrower checks reproduced above.
- No independent task-23 code-review report or dedicated notepad artifact was available. Missing review prose does not replace evidence for a defect and is not itself a blocker here.
- The two blockers are established by source and a deterministic imported-controller probe, not inferred from missing test counts.

## Adversarial classes

- Cancel/resume and repeated interruptions: inspected skip/replay fixture, controller skip probe confirms completion flag and inactive keyboard interception; fresh full-browser repetition not performed.
- Stale state: inspected async editor generation cancellation and synchronous list rendering for the two named worker risks.
- Dirty worktree: only the known untracked dependency symlink was present before and after the review.
- Misleading success output: green tests and mouse-only QA fail to cover the two reproduced keyboard defects; historical mutation survivor is clearly separated from final reports.
- Flaky tests/hung commands: definitive focused checks finished successfully; no fixed-delay probe or retry-to-green. Background receipt limitation is disclosed above.
- Malformed input/prompt injection: not applicable to this fixed-selector, local tour feature's stated goal; no command or model-instruction parser was added.

## Handoff

Fix T23-B1 and T23-B2, add behavioral coverage of the installed controller, then rerun the named checks and focused keyboard walkthrough. No implementation fixes, production changes, commits or browser tabs were made by this reviewer. This report is the reviewer's only authored file.
