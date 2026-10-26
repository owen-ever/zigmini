# UI 185/199 integration gate review

- recommendation: **APPROVE**
- blockers: []
- reviewDate: 2026-10-26
- scope: Code, tests, recorded command results, UI evidence and preservation of incoming dev behavior for this integration candidate.
- integrationStatus: The parent's final proposed-file/history gates, merge commit, dev integration and normal push are **not yet completed by this review**. This is not a release or installation verdict.
- checkout: `~/Developer/zigmini-ui-184-185-4848f076`
- branch: `fix/header-scroll-184-185`
- HEAD: `36737ad95562165c85171d9f090b6c2b84f06335`
- origin/dev and MERGE_HEAD: `df09d999ba964479b83688186ac9b78154dc9587`
- verified index tree: `50272f08ffed5f967a2e7a363150ab6ebabe439a`

## originalIntent and desiredOutcome

Command 5 authorizes one dev integration and normal push after the checks. The user wants web navigation controls to stop covering the final notice or ordinary answer (185), and the Android model picker to remain usable at 360dp and 1.5x text with a long model name, 123 pending items and available voice (199). The single-row Android header, actions, accessible names and existing navigation must remain usable. Incoming diagram 180, security inbox/consent 203/204 and notification behavior must survive the combination. Bug 184 stays unconfirmed; 202 is record-only. No release or installation is included.

## userOutcomeReview

Criterion IDs below identify the stated requirements; they do not add new requirements.

| Criterion | Result | Direct evidence |
| --- | --- | --- |
| C185-READ: Notice and ordinary answer remain clear of navigation at 320, 390 and 1440 | PASS | Opened all six fresh PNGs listed below. No target overlap, truncated final text or invalid capture. `web/report.json` records message/nav boundaries 256/266, 326/336 and 1376/1386: 10px clearance, no horizontal document overflow, zero overlaps and bottom reached for both capture types. `web/style.css:102,118-119` reserves 64px outside the message scroller for 34px buttons at right 20px. |
| C185-ACTION: Previous/next, unread, bottom and keyboard behavior survive | PASS | Read the actual fresh adapter and reused `runScrollChecks` implementation, not just the report. Scroll and unread signals are registered before actions. The recorded previous/next positions differ in the required direction; unread is cleared by double-click-to-bottom; keyboard focus reaches the previous control. Restoring the old CSS violates the real measured boundary. |
| C199-WIDTH: Model selection remains available for the required narrow/large-font input | PASS, with explicitly scoped reuse | `Screens.kt:736-761` measures fixed controls, reserves Material model minimum and gaps, then bounds the leading status. Opened original/fixed 360dp large-font images, fixed normal-font image and actual model-menu image. The original missing picker is restored; labels use deliberate ellipsis rather than losing the control. See the same-input proof below. |
| C199-PRESERVE: Single row, controls, actions and accessibility survive | PASS | Read the real header/control implementation, seven runtime cases and debug fixture. Fixed native images show distinct controls on one row; model menu and voice-on captures show actual interactions. Runtime cases assert unclipped semantic bounds, minimum sizes, optional controls, reconnecting status, callback delivery and accessible names. Original action receipts are retained in `android-184/native-qa.md`; no fresh native capture is claimed. |
| CREGRESSION: Required combined checks and focused mutations pass | PASS | Decisive raw output and actual mutation receipts agree with completed producer reports; details below. The index exactly matches the recorded tested tree and has no unstaged tracked changes or unmerged entries. |
| CPRESERVE: Incoming diagram, security/consent and notification behavior is retained | PASS | Compared the candidate with origin/dev and with `36737ad9`. Relative to incoming dev, product changes are the message gutter and header sizing/ellipsis, plus the debug-only fixture. Incoming web app/index/diagram/security modules, backend, AppModel/MainActivity and Android diagram/security implementations are identical to origin/dev. The incoming 48px diagram margin remains present, not replaced by the 64px message gutter. `confirmationBadge` and incoming inbox/security actions remain present. No notification implementation is changed by this integration. |
| CSCOPE: Preserve 184/202 distinctions, documentation and both CHANGELOG sides | PASS | Read the focused DESIGN/patch-notes diff and actual CHANGELOG. The original UI entries and incoming diagram/security entries coexist. 184 is unconfirmed, 199 is the model-picker fix and 202 remains a finding without a detector change. Pending-integration wording is appropriate before the parent's merge. No version or installation change is introduced. |
| CSEC-FINAL: Final proposed files and retained history pass before dev integration | PARENT STEP PENDING | The completed test:all log already records both binding fixed repository gates passing. It predates this report and final evidence staging. The parent must complete its explicitly assigned final staged-file/history gate before integration; this review does not claim that future result. |

### Fresh visual inspection

All paths below are under `.omo/evidence/ui-185-199-dev/web/`.

| Directly opened PNG | Visual result |
| --- | --- |
| `notice-320.png` | Final notice/error text wraps fully to the left of both controls. Composer remains below it. |
| `message-320.png` | Final synthetic reply and stats remain readable; no navigation overlap or right-edge clipping. |
| `notice-390.png` | Complete final notice/error text; scrollbar and navigation stay outside the text. |
| `message-390.png` | Complete final reply and stats; navigation remains separate. |
| `notice-1440.png` | Complete desktop page and final notice; navigation stays in the reserved right gutter. |
| `message-1440.png` | Complete desktop final reply; no target overlap or clipping. |

The partially visible earlier row at the top of some images is the normal boundary of the scrolled message viewport, not a clipped final target. The synthetic error notice is seeded fixture content, not evidence of a failed QA run. None of the six captures is blank or misframed.

The fixed dark theme is unchanged. I also opened the older `web-185/message-390-light.png` and `message-390-dark.png` pair and read the original full preference matrix in `browser-report.json`: the OS preferences differ while the background remains `rgb(49, 51, 56)`. These are retained preference captures, not a new light theme or new paired integration run.

### Android same-input reuse proof

`HeaderFixtureActivity.kt:28-35` uses `InboxState(counters = DecisionCounters(pending = 123))`, with default empty inbox items and default `SecurityHolds`. `Decisions.kt:30-32,317-318,346` makes that inbox badge 123. `SecurityHolds.kt:76-82` gives empty items, unsupported remembering and badge zero. In `AppModel.kt:230-235`, both security ID collections are therefore empty, so `confirmationBadge = max(123 - 0, 0) + 0 = 123`. `Screens.kt:842-843` still renders this as `99+`.

The comparison against `36737ad9` shows that the only incoming header expression change is `state.inbox.badge` to `state.confirmationBadge`. HeaderLayout, headerLeadMaxWidth, ModelPicker, HeaderIconButton, VoiceToggle, fixture, HeaderLayoutTest and theme are unchanged. Thus the previously captured normal/1.5x header layout inputs are identical. This supports reuse of that header surface only; it does not turn the old inbox-screen action image into a fresh capture of the new security panel.

The combined Android command executed `:app:testDebugUnitTest` (not UP-TO-DATE). `android/build.sh:155-157` invokes the full core/app suite and assembleDebug; `android/app/build.gradle.kts:68-75` excludes mutation classes in normal mode, not HeaderLayoutTest. The later mutation run overwrote the JUnit directory. The preserved original `fixed-test.xml` is seven passing cases dated October 23, not a new October 26 per-case receipt.

## Command evidence and identity

I did not rerun any successful test, build, mutation command or UI capture.

- `test-all.log:2` chains typecheck, unit and contract tests. Lines 3086-3089 report 2,610 unit passes, zero failures; lines 3404-3407 report 151 contract passes, zero failures. Lines 2194-2195 explicitly pass the tracked-file and reachable-object gates. `test-all.md` and `checks-review-final.md` record command exit 0.
- `android.log:338-345` records assembleDebug, test compilation, execution of app unit tests and `BUILD SUCCESSFUL in 3m 53s`. The core task is present earlier in the log. `android.md` records exit 0. I independently hashed the retained build APK: `f571d412ccad2c3b399a78b3766452619ac809a67140c6c73e6ff6b495357c87`, matching that receipt.
- Web mutation JSON seed `1815595379` has 24 results with kill reasons and an empty survivors array. Both margin-right deletion and replacement with zero are killed by the viewport-boundary guard. The raw log ends with one pass, zero failures and `MUTATION_RUN files=1 passed=1 failed=0 timedOut=0 notRun=0`; the completed report records exit 0.
- Android mutation receipt seed `2103343213` records 16 generated, two excluded inline-marker dead stores, 14 selected kills and zero survivors. The raw log ends with successful Gradle output and `MUTATION_EXIT=0`. I inspected the unchanged CodeMutator classifier and empty per-header equivalent map; no new exclusion was introduced to make this run pass.
- `web-qa.log` records `UI185199_WEB_QA_PASS captures=6` and `UI185199_WEB_QA_CLEANED`. The adapter calls the existing interaction helper, saves fresh measurements/captures, clears emulation and stops its owned background session.
- Read-only Git checks returned 0 for equality of the index to the recorded tree, absence of unstaged tracked changes, unchanged reused surfaces and equality of the selected incoming behavior files to origin/dev. The unmerged-entry listing was empty. These were identity probes, not repeated test suites.

`checks-review.md` remains an early missing-evidence failure. Its then-missing reports and mutation receipt now exist, and the raw logs now contain completion output. I inspected those artifacts directly. I do not interpret the early orchestration failure as a later product-test failure or erase its history.

## Direct remove-ai-slops / programming pass

The two named skills were not exposed in this session's available skill registry and were not found in the inspected skill locations. I applied the criteria stated in the review instructions directly. The prior code review, `.omo/evidence/ui-184-185-gate-review.md`, explicitly documents both perspectives and every requested overfit/slop class. I read that section and independently reviewed the current production diff, test files and fixtures; its approval was not substituted for this check.

- No deletion-only test, test that merely asserts a requested removal, self-comparison, prose-pinning test, placeholder, skipped new case or success stub was found in the UI changes.
- The two new web guards cover spatial separation and bounded scrolling using the existing CSS parser. The relationship guard compares the gutter with actual button width/right offset rather than merely pinning 64. Browser geometry and actual controls provide independent evidence beyond declaration checks. No production parser or normalization layer was added.
- Android arithmetic guards are implementation-near and enumerate many input combinations. Their counts alone would not prove UI behavior. The actual Compose bounds/actions tests, original two failing runtime cases, native before/after images and menu/voice actions supply the independent evidence. Optional model/voice and reconnecting status cases exercise distinct behavior rather than repeated happy paths.
- The small six-argument `headerLeadMaxWidth` extraction is a maintenance cost, but it is called by the real measure policy and permits the existing compiled-source mutation test. It does not introduce a general framework, dependency or unrelated hardening. This is a NOTE, not a failed success criterion.
- Mutation declaration deletions are fault injections, not deletion-only product requirements. The Android receipt's null-branch exception is a killed behavioral mutant, not evidence that every kill was an assertion. The two compiler-marker equivalents remain explicitly separated.
- The debug fixture renders real ZigApp and updates state through real callbacks. The web fixture uses the shipped client and isolated synthetic gateway data; it does not replace the navigation logic being asserted. Debug registration stays in `src/debug`.
- Async browser checks subscribe before triggering actions and use bounded failure deadlines, not fixed sleeps or pass-until-green retries. The current integration adapter reuses those checks. No unrelated production extraction, parsing, normalization, broad UI redesign or security-policy relaxation was found.

## Security boundary

The binding gate remains the unchanged private-strings repository test used by test:all. Incoming policy 205 excludes only historical PR 1-19 head/merge roots; it does not waive current proposed files or shared reachable objects. I confirmed that this integration does not change the scanner or that unit test and directly read their passing log entries.

The historical 14,922 findings remain historical under the explicitly authorized root policy. The old 74 synthetic fixture-path findings came from applying a package scanner to the entire repository; `diagrams-180-dev/security-input-correction.md` records that input error. Neither is treated here as an invented new integration criterion or a reason to repeat that scanner input. No whitelist, detector change, ref deletion or history rewrite was performed or requested by this review.

## Checked artifact paths

Paths are relative to the checkout. Source references abbreviated above resolve to their full Android paths below.

- Current reports: `.omo/evidence/ui-185-199-dev/{plan,checks-review,checks-review-final,test-all,android,web-mutation,android-mutation,ui-qa}.md`.
- Current raw output: `.omo/tmp/ui185199-command5/{test-all,android,web-mutation,android-mutation,web-qa}.log`; current capture adapter `web-qa.mjs` in the same directory.
- Current UI evidence: `.omo/evidence/ui-185-199-dev/web/report.json` and all six PNGs individually listed above.
- Current mutation receipts: `.omo/evidence/ui-185-199-dev/mutation/web/2026-10-26T031132.533Z-chat-overflow-web-seed1815595379.json`; `.omo/evidence/ui-185-199-dev/mutation/android/android-header-layout-20261026-121537-seed2103343213.txt`.
- Prior brief/review: `.omo/evidence/ui-184-185/review-input.md`; `.omo/evidence/ui-184-185-gate-review.md`.
- Reused native evidence directly inspected: `.omo/evidence/ui-184-185/android-184/native-qa.md`, `original-test.xml` failure entries, `fixed-test.xml`, `original-360-font-1.5.png`, `fixed-360-font-1.0.png`, `fixed-360-font-1.5.png`, `fixed-360-model-menu.png`, `fixed-360-voice-on.png`.
- Reused preference evidence: `.omo/evidence/ui-184-185/web-185/browser-report.json`, `message-390-light.png`, `message-390-dark.png`.
- Product/configuration: `web/style.css`; `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt`; `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt` confirmation-badge/default-state portions; `android/core/src/main/kotlin/dev/zigmini/core/{Decisions,SecurityHolds}.kt` badge/default-state portions; `android/app/src/debug/AndroidManifest.xml`; `android/app/src/debug/kotlin/dev/zigmini/app/HeaderFixtureActivity.kt`; normal/mutation test configuration in `android/build.sh` and `android/app/build.gradle.kts`.
- Test/fixture code: `test/unit/chat-overflow-web.guards.ts`; `test/mutation/chat-overflow-web.test.ts`; `test/fixtures/scroll-nav-{browser.mjs,server.ts}`; `android/app/src/test/kotlin/dev/zigmini/app/HeaderLayout{Test,GuardTest,MutationTest}.kt`; equivalence-classifier portions of `WorkStatusLayoutGuardTest.kt`.
- Documentation/security context: focused diffs of `web/DESIGN.md`, `android/DESIGN.md`, `docs/patch-notes-next.md`; actual `CHANGELOG.md` Unreleased; `.omo/evidence/diagrams-180-dev/security-input-correction.md`.
- Retained combined build artifact hashed: `android/app/build/outputs/apk/debug/app-debug.apk`.

## Exact evidence gaps and residual limits

1. There is no fresh native capture or retained October 26 seven-case HeaderLayoutTest XML. This is disclosed, and the unchanged surface/same-input proof plus executed complete app suite support the explicitly permitted reuse. The old XML is not relabeled.
2. The raw full-suite, Android full-build and web-mutation logs do not embed a terminal exit-code sentinel. Their completed success summaries corroborate the producer/final-review exit-0 receipts; I cannot reconstruct the historical terminal notification from these files. Android mutation does retain its explicit exit marker. A new sentinel format was not a stated success requirement.
3. Original native action XML/projection hashes were not all independently revalidated in this narrow integration review. The original gate documents that audit; I checked reuse eligibility, the runtime source/JUnit and the specified native report plus five relevant images. No fresh incoming-security-panel manual QA is claimed.
4. The final proposed-file/history gate must cover this report and the parent's final staged evidence. No final merge/push or remote-dev equality evidence exists yet in this review, and none is claimed. These are explicit subsequent parent responsibilities.
5. No notepad path was supplied. No JS eval/toolkit-status tool is exposed in this session. The task explicitly supplies this report path, so there is no ambiguity requiring another artifact or guessed attempt directory.

No gap above proves a failure of the scoped integration candidate. There are no in-scope blockers. The only reviewer write is this report; no source change, staging, commit, push, server, install or other-worktree operation was performed.
