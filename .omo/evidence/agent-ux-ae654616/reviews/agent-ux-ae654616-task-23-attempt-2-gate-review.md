# Task 23 independent AdversarialVerify, attempt 2

## recommendation

**REJECT**: one reproduced regression, T23-B3. Both attempt-1 blockers are corrected on the normal keyboard path. The required unit checks and compiler pass, but a fallback step loses its only progression control when its target becomes usable: Next disappears while the target remains inert.

- Task: `st_01a1ab34`, November 5, 2026.
- Reviewed commit: `95d6c8c23a40d54f94dc4c0972f9d48753458f63`.
- Original feature commit: `4e942c34d89a779011a85dfbbaf1ff881d4eb48a`.
- Source root: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616-t23`, branch `feat/agent-ux-ae654616-t23`.
- Report root: `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616`.
- The source tree remained read-only. This report is the only authored file. No browser tabs, servers, production APIs, or databases were opened.

## blockers

### T23-B3: Switching out of fallback mode leaves the real target inert

- Severity: P2.
- violatedCriterion: `T23-UNAVAILABLE-FALLBACK` and `T23-KEYBOARD`, labels for todo 23's explicit requirements that the actual highlighted element advance the tour, unavailable actions offer Next, and keyboard focus remain contained in usable controls. Source of requirements: `.omo/plans/agent-ux-ae654616.md:442`.
- evidencePointer: `web/tour.js:309-312` changes mode without releasing its old interaction state; `web/tour.js:264-269` adds inert; `web/tour.js:341` hides Next. The reproduction below imports the actual `installTour`.
- User-visible failure: Start or replay while the composer is disabled. The fallback correctly presents Next and makes the textarea inert. When the composer becomes enabled before Next is pressed, `paint()` changes the mode to input and hides Next, but never removes inert. The textarea cannot receive input or focus. The user must skip instead of completing the walkthrough.
- Real application context: `web/app.js:481-488` disables/enables the composer during session transitions; `web/app.js:1458-1461` updates it when transition events arrive. The Settings replay handler at `web/app.js:5537-5540` does not exclude this state. This is an existing unavailable-target state, not a new platform or hypothetical future feature.
- Independent observation: After enabling the target, `next.hidden === true`, `input.hasAttribute("inert") === true`, and the tour remains on step 1. Removing only inert in memory restores focus and typing advances to step 2. An empty-then-populated sidebar fixture exhibits the same underlying bug: its newly focusable row inherits inert from the list after Next disappears. The composer case is sufficient for the blocker; the sidebar variant is controller-level evidence, not a claim about the height of an empty list in the real CSS.
- Required correction: Release the previous mode's temporary interaction state when changing modes, then prepare the current mode. Add an installed-controller regression for unavailable-to-available recovery that proves the user can actually advance, rather than checking the mode string alone.

### Exact focused reproduction

Run this file-free command from the reviewed source root. It writes no files, uses no sleeps, and imports the real production controller. The fixture's mutation notification explicitly drives the observer callback and its queued animation frame.

```sh
bun -e '
import assert from "node:assert/strict";
import { installTour } from "./web/tour.js";
import { tourPage, typeText } from "./test/fixtures/tour-dom.ts";
const p = tourPage();
p.input.disabled = true;
const tour = installTour(p.doc, p.win, p.storage);
tour.start();
const next = p.doc.querySelector(".tour-next");
assert.equal(next.hidden, false);
assert.equal(p.input.hasAttribute("inert"), true);
p.input.disabled = false;
p.win.mutate(p.input);
p.win.flush();
assert.equal(next.hidden, true);
assert.equal(p.input.hasAttribute("inert"), true);
assert.equal(p.input.focusable(), false);
assert.equal(tour.step(), 0);
console.log(JSON.stringify({ nextHidden: next.hidden,
  inputInert: p.input.hasAttribute("inert"), step: tour.step() + 1 }));
p.input.removeAttribute("inert");
p.input.focus();
assert.equal(p.doc.activeElement, p.input);
typeText(p.doc, p.input, "x");
p.win.flush();
assert.equal(tour.step(), 1);
console.log(JSON.stringify({ causalControlAfterRemovingInert: tour.step() + 1 }));
tour.skip();
'
```

Observed in the independently executed probe:

```json
{"probe":"T23-B3-confirmed","initial":"disabled composer with usable Next","afterEnable":{"nextHidden":true,"inert":true,"focusSequence":["text-btn tour-next","text-btn tour-next","text-btn tour-next","text-btn tour-next"],"step":1}}
{"probe":"T23-B3-causal-control","change":"remove inert in memory only","step":2}
```

The exact focus identifier after Next becomes hidden is fixture-specific: its fake document does not implement a browser's focus adjustment when an element becomes hidden. The blocker does not depend on that identifier. The production attributes establish that Next is hidden and the required input is inert; the explicit removal control establishes the cause.

## originalIntent

The operator wanted a brief, clear, interactive introduction to the whole app, automatically shown once per browser and replayable from Settings. The seven-step order is composer, main/agent sidebar, New session, inbox, Agents, + Agent with knowledge-file context, and Settings. Users interact with the real controls; risky or unavailable actions use Next. The walkthrough must support keyboard progression, Skip, Escape, progress, two languages, and temporary disclosure of the phone sidebar without an external library.

## desiredOutcome

A desktop or phone user can finish all seven steps, learn about New session without triggering it, skip cleanly, and resume ordinary app use. Once-only storage and explicit replay must work. A disabled target becoming available must not strand the user between the fallback and the real action.

## userOutcomeReview

The normal path now meets the two previously rejected keyboard requirements. The actual installed controller focuses actionable sidebar rows, supports Enter and Space, excludes the protected New session button from its cycle, and blocks both keydown and keyup activation aimed at that button. Inspected Aside captures show an actual focused main row and Next focus at the shielded step. Normal completion, replay, and exit evidence is consistent with the code.

The outcome is still incomplete because a supported unavailable-target transition can make completion impossible. Passing counts and the fixed happy path do not cover that state change.

## Independent verification

### Required commands

Executed once in the reviewed source root:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/*-web.test.ts test/unit/web-i18n-c.test.ts test/unit/ui-language.test.ts test/unit/settings-text.test.ts
bunx tsc --noEmit -p .
```

Results: **517 pass, 0 fail, 3,221 expect calls across 33 files; test exit 0; TypeScript exit 0 with no diagnostics**. The commands completed in the foreground because these short checks returned immediately; there is no pending background result. The worker's 525-test total additionally includes `misc-text.test.ts`, explaining the difference.

`git diff --check` passed for both the fix commit and the complete two-commit feature range. Git status before and after execution showed only the pre-existing untracked `node_modules` symlink.

### Controller probes

Additional file-free `bun -e` probes used the real `installTour`, the inspected `tour-dom.ts` fixture, explicit queued-frame/timer flushing, and independent assertions. These are controller-level tests, not fresh browser QA.

| Requested probe | Result and evidence |
| --- | --- |
| Original T23-B1: Shift+Tab then Enter at step 3 | Pass. Shift+Tab from Next selects Skip, then Next. The real button stays outside the cycle and cannot acquire focus. Direct Enter, Space, and legacy Spacebar events are prevented on both phases; rotation count remains zero. |
| Original T23-B2: sidebar trap | Pass. Step 2 initially focuses main. Forward cycle is agent row, Skip, main; backward cycle is Skip, agent row, main. Either row can activate the real fixture click handler and advance. |
| Every step, both focus directions | Pass in all seven steps at desktop and phone fixture sizes. Composer/Skip at step 1; rows/Skip at step 2; Next/Skip at step 3; the respective real button/Skip at steps 4-7. |
| Space versus Enter | Four complete walks passed: desktop and phone, each with Enter and Space activation. No composer send, no rotation, done flag set, Settings open, no live tour marks. |
| Keyup-only activation aimed at protected button | Enter, Space, and Spacebar keyup events were independently dispatched and prevented. This establishes handler behavior; no fresh trusted-browser keyup sequence is claimed. |
| Cleanup after advance/skip/finish/Escape | Pass for normal progression. Twenty-one exit cases covered Skip button, controller skip, and Escape at each of seven phone steps. No live inert/focus marks or drawer class remained. Normal finish also removed them. |
| Focus restoration | Returning to a visible pre-tour control passed on exit. The base fixture omits Settings title focus, so its completion result alone is insufficient. An in-memory fixture adaptation reproducing the inspected `openSettings()` title-focus behavior kept focus on `settings-title` after finish, matching the Aside completion screenshot. |
| Mobile drawer keyboard path | Both activation keys completed the phone fixture. Rows were reachable while the drawer was open; drawer disappeared after advance and each exit path; the full-screen inbox was closed before framing Agents. Existing phone screenshot confirms layout, not a fresh keyboard run. |
| Rows replaced mid-step | Pass for live rows. Replaced the focused main row, moved focus to body as removal would, notified the observer, and flushed painting. Tab reached the replacement row; Space clicked it once and advanced. All current row tab stops were cleaned. |
| Detached old row attributes | The discarded old row retains its private tabindex/focus mark. The real renderer replaces its rows (`web/app.js:1193`), and no retained-node reuse is established. This is a NOTE, not a user-visible blocker. Current sidebar rows are clean. |
| Unavailable target becomes usable | FAIL, T23-B3. Both disabled composer recovery and the empty-list fixture variant retain inert while hiding Next. |
| Tab close | No browser tab was opened or closed, as instructed. The controller registers only resize and scroll window handlers; simulated pagehide/beforeunload/unload does not clean a retained document. A new fixture document has no marks and an unfinished tour has not written the done flag. Actual close/reopen and browser page-cache behavior remain unverified. No unload-cleanup requirement is invented from this gap. |

The existing missing-target guard also passed in the requested suite. Pure state, storage, selector wiring, translations, and geometry guards passed. I read the seven bilingual sentences and the Settings replay integration directly; no external production library was introduced.

## Fake DOM versus Aside evidence

`test/fixtures/tour-dom.ts` is not a browser. Its selector parser, focusability rules, hit testing, event dispatch, manual mutation delivery, and queued task draining are explicitly modeled. `press()` at line 341 synthesizes native button clicks; it cannot prove trusted native activation timing. `FakeWindow.addEventListener()` at line 319 is a no-op unless adapted by a probe. The settings stub at line 474 opens the panel without the real app's title focus. Those differences were not treated as browser success.

The inspected Aside keyboard fixture (`test/fixtures/tour-web-qa.ts:233-301`) uses actual `page.keyboard` calls, not the fake DOM. Its JSON/text evidence and captures corroborate the main-row Enter path, Shift+Tab exclusion of New session, inert focus refusal, Next advance, native header-button progression, completion, replay, and Escape. The captured Settings title focus agrees with `web/app.js:4523-4536`, not with the unadapted fake settings stub.

The Aside run contains only the main row, uses Enter for the main progression, and does not cover mobile keyboard input, keyup-only activation, unavailable-to-available recovery, or tab-close cleanup. The controller probes expand coverage but do not erase those browser evidence gaps. The discovered inert failure follows directly from production state changes and attributes, not an assumed equivalence between fake and browser focus adjustment.

## Direct remove-ai-slops and programming review

Neither named skill was available in the supplied catalog, the inspected built-in skill roots, or the empty Claude skills directory. I applied their requested criteria directly to the fix diff, full production controller, new fixture, tests, guards, and QA runner.

- **Excessive/useless tests:** The seven-step happy-path test overlaps the per-step guards, but also provides an end-to-end integration check. This is a maintenance NOTE, not a failed success criterion. The new behavioral tests exercise the installed event handlers rather than only checking constants.
- **Implementation mirroring:** The fake DOM is 489 lines and contains its own selector parser, geometry, event dispatch, and focus rules. Its size and browser differences create maintenance cost. Pure `keyAction` tables and exact attribute checks should not substitute for recovery and native-interaction tests. T23-B3 demonstrates the missing transition coverage.
- **Tautological tests:** The new controller assertions inspect independent side effects such as selection, rotation, send counts, focus, completion, and cleanup. They are not merely self-equality checks. Shipped-copy comparisons in browser QA establish copy equality, not language quality; I read the dictionaries separately.
- **Deletion-only/removal tests:** None introduced. Cleanup assertions verify reversible user-facing state, not a requested deletion. Mutation operators deleting statements are not deletion-only acceptance tests.
- **Unnecessary extraction/parsing/normalization:** No new production parser, normalization layer, dependency, or unrelated abstraction was added. `keyAction` and `cycleIndex` are small decision helpers. The custom parser lives in test support; its browser-fidelity cost is recorded above rather than promoted to an architectural blocker.
- **Structure-pinning tests:** Existing feature tests at `test/unit/tour-web.test.ts:40-70` pin import spelling, call counts, HTML whitespace, an exact existing Settings z-index, and CSS placement after an unrelated security rule. These can fail on harmless edits and pass despite a broken interaction. NOTE only.
- **False confidence from mutation totals:** The inspected final artifacts report 143/143 and 16/16 killed, with empty survivor arrays. The new mutation regions cover focus/activation handlers, an improvement over attempt 1, but omit `paint()`'s mode-transition branch at the center of T23-B3. Totals therefore do not establish recovery behavior. Mutation execution was not repeated in this review.
- **Determinism:** The new browser QA waits on bounded DOM state observations rather than fixed sleeps. Controller probes explicitly deliver events and drain queues. No retry-to-green was used. The fixture's manual batching does not prove native task ordering.
- **Scope:** Production edits stay within the requested tour and declarations; no unrelated feature or hardening work was introduced. The blocking finding concerns the explicit unavailable-action contract, not architecture taste.

The prior gate report contains an explicit remove-ai-slops/programming pass covering excessive tests, implementation mirroring, tautology, removal-only tests, extraction, determinism, and false confidence. I inspected that coverage, but did not substitute it for this direct pass. No separate task-23 code-review report was supplied or found in either inspected review directory. Consequently separate code-review coverage cannot be confirmed; this remains an evidence NOTE.

## Checked artifact paths

Relative paths below are under the source root unless marked report root.

- `.omo/plans/agent-ux-ae654616.md`: IS-23, relevant must-have/boundary/verification clauses, complete todo 23.
- Report root: `.omo/ulw-execute/brief-common.md`, task-23 entries in `.omo/ulw-execute/ledger.jsonl`, and `.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-task-23-gate-review.md`.
- Full `web/tour.js`, `web/tour.d.ts`, `web/i18n/tour.js`; relevant `web/app.js`, `web/index.html`, and tour CSS. Fix diff and complete feature changed-path inventory were inspected through git.
- Full `test/fixtures/tour-dom.ts`, `test/fixtures/tour-web-qa.ts`, `test/unit/tour-web.guards.ts`, `test/mutation/tour-web.test.ts`; relevant complete test bodies in `test/unit/tour-web.test.ts`.
- `.omo/evidence/agent-ux-ae654616/task-23-fix-before.txt`: initial failing test excerpts, including actual sidebar behavior failure and missing newly added helper errors. Not every historical stack trace was reread.
- `.omo/evidence/agent-ux-ae654616/task-23-fix-after.txt`, `task-23-qa.txt`, and `task-23-qa-keyboard.json`: recorded fix suite, browser matrix, and keyboard checks.
- `task-23-mutation.txt`, `2026-11-05T071032.601Z-tour-web-seed1004968936.json`, and `2026-11-05T071045.783Z-tour-web-seed943167798.json` in that evidence directory: summary, sampled-run fields, full-run verdict/survivor search. These are inspected artifacts, not freshly reproduced mutation runs.
- Visually opened `task-23-fix-2-row-focus.png`, `task-23-fix-3-shield-focus.png`, `task-23-fix-7-done.png`, and `task-23-mobile-2-sidebar.png`. They show readable bubbles, visible focus on the row/Next, Settings title focus after finish, and a correctly framed phone drawer. Other captures were inventoried, not individually viewed. The mobile image predates the fix and proves layout only.

## Provenance and exact evidence gaps

Both feature and fix commits name `owen-ever <215776236+owen-ever@users.noreply.github.com>` as author. The fix also has the same committer. Neither commit message has a Co-authored-by trailer. Scoped text searches covering the fix production files, declarations, fixture/tests, and task-23/mutation evidence found no absolute home paths. PNGs were skipped by text search. This is not the repository-wide private-string gate.

No dedicated notepad path or separate task-23 code-review report was provided. The common brief and task ledger were consulted, not relabeled as a notepad. The explicit user-specified report destination was used; this tool surface has no JS eval/toolkit-status tool or todo tool.

No fresh browser or assistive-technology run, real tab-close/reopen experiment, full `test:all`, or mutation execution was performed. The explicit no-tabs instruction and named focused verification scope were respected. No source fixes, commits, branch operations, dependency installs, or persistent background sessions were created.

## Adversarial classes

- Cancel/resume and repeated interruption: exit methods at all steps passed; recorded Aside replay/Escape evidence inspected.
- Stale state: live row replacement passed; mode recovery failed as T23-B3.
- Dirty worktree: known dependency symlink only before and after review.
- Misleading success output: green focused tests and mutation totals do not cover the failed mode transition; worker/browser and independent/controller evidence are separated.
- Flaky tests/hung commands: checks completed once without waits, retries, or pending receipts; no fixed-delay probes.
- Malformed input/prompt injection: not applicable to this local fixed-selector walkthrough change; no command or model-instruction parser is involved.

## Handoff

Keep the verified T23-B1/T23-B2 fixes. Correct T23-B3, add behavior coverage for disabled-to-enabled recovery, and rerun the focused checks. Fresh browser recovery evidence should demonstrate that the same step remains completable when its target becomes usable. Recommendation remains REJECT until that defect is corrected.
