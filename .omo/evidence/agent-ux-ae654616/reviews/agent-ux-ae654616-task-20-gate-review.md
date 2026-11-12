# Task 20 independent gate review

- recommendation: APPROVE
- blockers: []
- needsFix: []
- reviewedCommit: ee3e91ec06d15d5ae8e78cd815ed8b2b0c87fd56
- branch: feat/agent-ux-ae654616-t20
- reviewer: omo-native-gate-reviewer, st_01a1ab82
- date: 2026-11-05

## Original intent and user outcome

originalIntent: Resolve bug 283: the definition-change notice looked like passive information but secretly rotated the session, while its explanation required a mouse. Review only todo 20, IS-13, and the explicit checks in the review request.

desiredOutcome: A noninteractive status and visible explanation on desktop and phone, with one clearly highlighted New session action, a contextual confirmation, and correct changed/unknown/normal states for the selected conversation. Main must not inherit an agent notice. Existing running-turn rejection and tour step 3 must survive.

userOutcomeReview: The commit satisfies this outcome. I inspected the implementation and its call sites, the exact commit diff, recorded DOM measurements and their scratch driver, and all seven supplied PNGs. The desktop notice has a separate visible explanation; the phone version uses the short explanation without overlap. Changed and unknown states are distinguishable. Applied captures show the notice removed and the normal button restored. The running-turn capture shows the existing error with the highlighted button retained. I independently reproduced the requested web suite and typecheck in a detached checkout at the exact commit. This is not approval of todo 21, the rest of the plan, a merge, or deployment.

## Criteria and evidence

Criterion labels below identify requirements in the supplied brief; they do not add new requirements.

| Criterion | Result | Evidence |
| --- | --- | --- |
| IS-13 / T20-STATUS: status text, not a button; no direct click handler | PASS | `web/index.html:63-67` is a span with role=status and a decorative warning icon. The complete web reference search found no stale-element click handler. `web/app.js:2359-2362` is the remaining header rotation action. |
| T20-VISIBLE: explanation visible without a mouse, desktop and phone | PASS | `web/style.css:634-638,750-752`; desktop and mobile stale/unknown PNGs viewed directly; `task-20-qa.json` records nonhovered status and the correct visible hint variant. |
| T20-ACTION: stale-only attention, warning border/fill and rotation icon, contextual text and aria-label; normal restoration | PASS | `web/agents.js:1085-1109`, `web/app.js:4936-4949`, `web/style.css:174-176`; applied desktop/mobile PNGs; independently passing renderer and guard tests. |
| T20-CONFIRM: stale confirmation and no bypass through the status | PASS | `web/app.js:2359-2362` derives the current confirmation key, returns on cancel, and only then sends conversation.rotate. `web/i18n/main.js:90-92`; recorded cancel check and real-engine fixture confirmation check. |
| T20-UNKNOWN: unknown applied-definition state has its own text | PASS | `web/agents.js:1094,1106`; both unknown PNGs and guard cases. `applyAgentApplied` removes obsolete unknown reason only for the matching conversation when a known sha arrives. |
| T20-CONVERSATION: main never shows the notice; switching updates selected state | PASS | `headerView` returns non-agent/nonstale for main; `renderAgentHeader` resets the button before hiding the entire agent block. `web/app.js:1284-1288` redraws on selection; `1474-1477`, `4857-4860`, `4952-4962` redraw on applied events, list load, and updates. Unit tests cover main and normal states; the phone QA driver switches from changed agent to unknown agent and records both states. |
| T20-I18N: remove unused stale label; natural polite Korean and natural English | PASS | No remaining runtime reference to agents.stale.label or STALE_LABEL under web/. Both dictionaries provide the new status, hint, button, and confirmation keys. Copy reviewed directly; Korean is polite and English is understandable natural UI copy. Historical bug descriptions and explicit removal assertions still mention the removed key; these are not runtime consumers. |
| T20-TOUR: step 3 remains functional at #rotate-session | PASS | `web/tour.js:31` still targets #rotate-session and advances with Next, not rotation. The element remains at `web/index.html:77`. Tour DOM/keyboard tests ran as part of the independent suite; no tour logic changed. Live browser replay was not performed in this review. |
| T20-FIXTURE: update agent-web-qa without weakening | PASS | `test/fixtures/agent-web-qa.ts:150-186` replaces badge clicking with status checks and confirmed button clicking, preserving rotation/refusal and server-state checks and adding button restoration. The old rotated-or-refused branch was retained, not newly introduced. Explicit Korean setup fixes the fixture's existing assumption. The referenced real-engine report records rotated=true, refused=false, applied sha equality, and stale=false. |
| T20-RUNNING: turn_running notice unchanged | PASS | No server or error-message changes in this commit. `src/main.ts:579-581` still maps turn_running to ROTATION_HELD_MESSAGE. The running-turn PNG and QA measurements show the existing refusal and retained stale action. |
| T20-EVIDENCE: failing-before output, passing-after output, guard, and required captures | PASS | `task-20-before.txt`, `task-20-after.txt`, `agent-web.guards.ts:112-130`, the mutation report, and all seven task-20 PNGs exist and were inspected. One new unit test plus one new mutation guard meets the plan's minimum guard proportion. |
| T20-METADATA: requested commit identity, no coauthor trailer or home absolute paths | PASS | Git metadata names owen-ever with the requested noreply address for author and committer; no Co-authored-by trailer. Searches of all 17 changed text files found no home absolute paths. Commit and branch names are clean. |

## Independent execution

Created the authorized throwaway checkout with `git -C ~/Developer/zigmini-gateway worktree add --detach "$TMPDIR/verify-t20" ee3e91ec` and symlinked node_modules from the main checkout. The executor's tracked tree also matched ee3e91ec when checked; its only untracked item was node_modules.

Executed in the detached checkout:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/tour-web.test.ts
bunx tsc --noEmit -p .
```

Observed results: 512 pass, 0 fail, 3648 assertions, 31 files, 580 ms; REVIEW_TEST_EXIT=0. Typecheck produced no diagnostics; REVIEW_TSC_EXIT=0. The original background invocation returned only partial output through the available tools, so the short commands were repeated once to obtain observable terminal summaries and exit codes. The first invocation is not counted as separate successful evidence.

LSP diagnostics were attempted for the changed declaration and unit-test file but could not initialize: the installed TypeScript 7.0.2 package provides no tsserver.js. The successful CLI typecheck is the type-check evidence; LSP is not represented as passing.

Cleanup completed: `trash "$TMPDIR/verify-t20"` and `git worktree prune` returned success with REVIEW_CHECKOUT_TRASHED_AND_WORKTREE_PRUNED. I opened no browser tabs, started no gateway or engine, and made no implementation changes.

## Direct remove-ai-slops and programming review

Loaded both installed skills and the TypeScript/JavaScript programming reference, then applied their review criteria directly to the diff, tests, and changed production flow. No cleanup was implemented, as this role permits only the report.

- Excessive/useless tests: NOTE N1. The large test at `test/unit/agent-web.test.ts:899-964` combines HTML serialization, dictionary literals, view-model decisions, rendering, and exact CSS. The view-model cases duplicate some guard coverage. Its renderer execution is useful, but the serialization and style pins make harmless formatting changes fail.
- Deletion-only/removal tests: NOTE N1. Assertions at `test/unit/agent-web.test.ts:928-930,962-963`, plus the removed-handler source assertion near line 865, lock deletions rather than proving the full interaction. They are assertions inside broader behavioral tests, not the only protection for the new outcome. Prefer the executed interaction and DOM behavior when maintaining these tests.
- Tautologies: The key behavioral assertions use independent fixtures and expected states, not values recomputed from the output. The title comparison to STALE_TITLE at line 942 proves wiring only, not copy correctness. I did not count it as proof of natural wording.
- Implementation mirroring: NOTE N1. The exact handler-body string near line 866 and exact CSS strings at lines 956-960 mirror implementation. The before log partly fails on a missing helper and new object shape, so it is not by itself proof of a user-visible regression. Actual renderer execution and inspected browser captures provide the complementary evidence.
- Prose pins: NOTE N1. Lines 923-926 repeat dictionary copy directly. These are UI-copy assertions, not prompt-behavior tests, and some text is explicitly required by todo 20, but the dictionary-only assertions still add little beyond the rendered-state checks. No new model-prompt prose tests were introduced.
- Production extraction/parsing/normalization: No unnecessary parser, normalization layer, dependency, or production module was added. staleNotice is used by both rendering and confirmation, giving it two actual consumers. Clearing staleReason when a known applied sha arrives is needed for the unknown-state lifecycle, not speculative hardening.
- Programming/maintenance: New declarations preserve readonly fields and key unions; no production type suppression or broad catch was added. The test fake is a narrow mutable element interface, not a mock of the entire feature. New guard non-null assertions and the test's unknown-array assertion follow existing patterns but are weaker than the skill's strict type discipline. Existing oversized app/agents modules remain existing maintenance debt, not a todo-20 scope expansion.
- Scope and root cause: The change separates passive state from the established action and preserves the confirmation boundary. Call-site inspection covers selection, list refresh, language change, agent updates, and applied events. There is no new editor Apply now action or open:true request in this diff.

N1 is a nonblocking test-maintenance note, not a failed todo-20 success criterion. No functionality failure was established from these patterns, and the brief explicitly forbids rejecting for unrelated style or alternate architecture.

Peer-review coverage: No separate task-20 code-review report or notepad path was supplied or found in the scoped evidence/reviews or execution ledger. Consequently I cannot confirm that a separate code-review report explicitly covers both skills and all overfit classes. This is an exact evidence gap, not a substitute for the direct pass above, and not a missing artifact required by todo 20's acceptance criteria.

## Adversarial review and exact evidence limits

- Stale state: checked changed, unknown, applied, stale=false with obsolete reason, main, null conversation, and a different conversation's applied event through code/guards; inspected real browser state transitions from the supplied evidence.
- Cancel/resume: the actual handler returns before sending when confirm is false. Recorded cancel QA checks UI state but does not count network frames; I rely on handler inspection for the no-send guarantee.
- Repeated interruptions: one running-turn rejection is evidenced, not a stress test of repeated clicking. The existing rejection path is unchanged; no broader resilience claim is made.
- Malformed input: unknown reason variants are covered by the guard; textContent avoids HTML interpretation. No new user-input parser or trust boundary was added.
- Prompt injection: not applicable to dictionary-driven status text; this change does not build a model prompt.
- Dirty checkout: independent tests used a detached exact-commit checkout, not the active worker tree.
- Hung commands/flaky tests: no fixed sleep was added to changed tests. The browser driver uses bounded MutationObserver conditions. Its happy-path mock run explicitly opens command discovery after rotation to produce agent.applied; it does not prove todo 21's immediate-open behavior. The separate real-engine fixture supplies ordinary next-input behavior.
- Misleading success output: compared QA booleans with their detailed values, actual screenshots, scratch driver, and referenced real-engine report. The mutation artifact records 24 sampled kills but only two directly cover new task-20 regions; it is not exhaustive mutation coverage.
- No live browser interaction, English screenshot, main-conversation screenshot, or fresh tour replay was performed by this reviewer, honoring the no-tabs instruction. English copy and main/tour behavior were checked through source and the reproduced tests. Korean desktop/phone visuals were checked directly from PNGs.
- Full test:all, full security-baseline scan, and a fresh mutation run were not requested for this independent todo gate and were not run. Path/metadata inspection is not represented as a full security scan.
- The original user transcript is not supplied separately. Intent is grounded in the supplied task, plan IS-13/todo 20, and bug 283. The specific requested report destination takes precedence over the generic attemptDir convention; no JS eval tool was available or needed to choose a different destination.

## Checked artifact paths

Source/evidence checkout: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t20`. Plan/report checkout: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`.

- `.omo/plans/agent-ux-ae654616.md` (IS-13, todo 20, shared verification and guardrails)
- `.omo/ulw-execute/brief-common.md` and `ledger.jsonl` in the plan checkout
- `docs/patch-notes-next.md:186-200`
- Changed production files: `web/agents.js`, `web/agents.d.ts`, `web/app.js`, `web/index.html`, `web/style.css`, `web/i18n/agents.js`, `web/i18n/main.js`
- Changed tests: `test/unit/agent-web.test.ts`, `test/unit/agent-web.guards.ts`, `test/fixtures/agent-web-qa.ts`
- Changed documentation: `docs/manual.md`, `docs/manual.ko.md`
- Supporting unchanged code: `web/tour.js`, `test/unit/tour-web.test.ts`, `src/main.ts`
- Changed evidence: `.omo/evidence/agent-ux-ae654616/task-20-before.txt`, `task-20-after.txt`, `task-20-qa.txt`, `task-20-qa.json`, `2026-11-05T113224.991Z-agent-web-seed831175944.json`
- Viewed PNGs under that evidence directory: `task-20-desktop-1440-stale.png`, `task-20-desktop-1440-unknown.png`, `task-20-desktop-1440-applied.png`, `task-20-desktop-1440-turn-running.png`, `task-20-mobile-390-stale.png`, `task-20-mobile-390-unknown.png`, `task-20-mobile-390-applied.png`
- Supporting executor artifacts inspected: `/tmp/zgw-agent-ux-qa/qa20.ts`, `/tmp/zgw-agent-ux-qa/fixture-t20-run2/report.json`; fixture capture directory listing checked. Those scratch artifacts were not modified or rerun.

All explicit todo-20 acceptance artifacts are present. The remaining gaps above limit the breadth of the claims, not the approval of this scoped change.
