# Bug 199 focused verification (original bug 184 evidence provenance)

Main reassigned the confirmed model-picker starvation to bug 199.
Bug 184's original voice clipping remains unconfirmed and is not claimed fixed.
Evidence paths and old run labels retain `android-184` as provenance.

## Runtime regression

- Final focused command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh app-test dev.zigmini.app.HeaderLayoutTest`.
- Result: exit 0, `BUILD SUCCESSFUL in 2m 14s`.
- JUnit: 7 tests, 0 failures, 0 errors, 0 skipped.
- Receipt: `fixed-test.xml`. Original model failures and the first fixed-source harness failure remain in separate XML files.
- Bounds use each semantic modifier's un-clipped position and size, not its inner icon content coordinates.
- Checks include one-row geometry, full screen containment, existing minimum control sizes, absent model/voice variants,
  reconnecting status, actual touch clicks, complete accessible names, model selection and version accessibility long-click.
- Robolectric uses API 35 because the existing Docker Java 17 toolchain does not support API 36.
  Actual emulator QA separately uses API 36; no build/runtime configuration was changed.

## Mutation runner's first failure

- Command: `env -u ZIGMINI_HOME -u ZGW_HOME ZGW_MUTATION_EVIDENCE_DIR="$PWD/.omo/evidence/ui-184-185/android-184/mutation" bun run heavy mutation -- ./android/build.sh mutation 1215703085 dev.zigmini.app.HeaderLayoutMutationTest`.
- Result: exit 1, `BUILD FAILED in 20s`.
- Receipt: `mutation-first-failure.xml`.
- A real nullable-voice branch mutation threw `NullPointerException` when dereferencing a null voice.
  The new runner caught assertion failures but had not recorded runtime exceptions from killed mutants.
  That runner bug terminated the run before the full mutation receipt was written; no survivors verdict is claimed for that run.
- The runner was corrected to record mutant runtime exceptions as kills, as the existing Android mutation framework does.
  The original unmutated function must pass both guards before any mutant runs.
  Invalid bytecode/linkage failures are not converted into successful checks.
- A new random seed, `1756047877`, was chosen for the corrected run. No product/header code changed for the runner correction.

## Final mutation result

- Corrected run: same filtered mutation command, fresh seed `1756047877`.
- Exit 0, `BUILD SUCCESSFUL in 1m 9s`.
- 16 compiled-source instruction mutants; 2 equivalent dead inline-marker stores excluded with reasons.
- All 14 behavioral candidates selected in seeded random order and killed. Survivors 0.
- Receipt: `mutation/android-header-layout-20261023-192306-seed1756047877.txt`.
- Both ordinary allocation guards run first against unmodified shipped code and then against every candidate.
- Product and Android test source are now frozen for the parent's single final integrated suite.

## Same-input native comparison for bug 199

Main replaced the second fix target with bug 199 and required an original/fixed 360dp comparison.
The already completed density-420 captures remain as 411dp voice-not-reproduced provenance.
The same owned 1080x1920 emulator uses density 480 for 360dp width; font 1.0/1.5,
voice available, long model and inbox 123 are unchanged.
The preserved original APK and final fixed APK are installed in turn.
This is the already planned native header QA, not a third task or a new test category.

## Final APK

- Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh apk`.
- Result: exit 0, `BUILD SUCCESSFUL in 25s`.
- SHA-256: `7a31db6e04bb03328e46ea766255fa4feee82b1fe12b16f051c67a1537c3125f`.
- The debug fixture now uses the same Activity system-bar behavior as MainActivity and the existing dark `ZigTheme`.
- Only this APK is used for fixed-source native captures.

## Original voice image ambiguity

The parent and this lane both inspected a crop of the already retained original-font-1.5 PNG.
The speaker is visibly painted inside the right header. The tall-image preview had made it difficult to see.
`original-voice-right-1.5.png` is a crop of the original PNG, not a new emulator capture.
No extra recapture or test was run to resolve this display ambiguity.
The original full PNG hash is `00e0330d3c06c7ac0a1497aca5635c17dfd0fe78cfebaa788732a3254bb0b156`.
