# Bug 199 Android header handoff

## Result

The confirmed model-picker width starvation is fixed and verified at the same real 360dp input.
Bug 184 voice clipping remains unconfirmed; it is not claimed fixed.
Main assigned the confirmed defect number 199. Existing `android-184` paths retain provenance.

Baseline: `55fd077a29e5084f84123f5c6cd498918d93a984`.
Checkout: `~/Developer/zigmini-ui-184-185-4848f076`.
No commit, merge, push, deploy, engine replacement or restart was performed.

## Change and evidence

- Header measures inbox/available voice first, reserves the model's existing `ButtonDefaults.MinWidth` and actual gaps,
  then bounds the leading status. Status truncates on one line; full accessible text/actions remain.
- No redesign, new theme, control removal or changes to settings/notifications/work-status/user-box 198.
- `HeaderLayoutTest`: 7/7 passed, exit 0. Original 2 model failures preserved.
- Source-instruction mutations: fresh seed `1756047877`, 14/14 behavioral mutants killed, 2 documented equivalent inline-marker stores, survivors 0.
  Two reusable guards are 20% of the ten added test methods including the mutation runner.
- Actual API36 arm64 1080x1920: original 360dp/font1.5 loses the model; fixed same input restores it.
  Font1.0/1.5 screenshots and all header actions were directly inspected. Owned resources are cleaned.
- Focused test source and product source were declared frozen to the parent after mutation success; only evidence changed afterward.

Start with:

1. `original-360-header-1.5.png` and `fixed-360-header-1.5.png`.
2. `original-360-font-1.5.xml` and `fixed-360-font-1.5.xml`.
3. `fixed-360-model-menu.png` and `fixed-360-model-selected.xml`.
4. `fixed-test.xml`.
5. `mutation/android-header-layout-20261023-192306-seed1756047877.txt`.
6. `native-qa.md` for commands, all captures/actions and cleanup.
7. `reproduction.md` / `verification.md` for original failures, interrupted runs and harness corrections.

The original and fixed APKs are retained locally with hashes recorded in those documents.
PNG/APK artifacts follow the repository's existing ignored-artifact policy; textual evidence remains alongside them.

## Owned paths and merge boundaries

- `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt`: only ChatHeader status text, HeaderLayout measurement,
  its comment and the adjacent `headerLeadMaxWidth` helper.
- `android/app/src/test/kotlin/dev/zigmini/app/HeaderLayoutTest.kt`
- `android/app/src/test/kotlin/dev/zigmini/app/HeaderLayoutGuardTest.kt`
- `android/app/src/test/kotlin/dev/zigmini/app/HeaderLayoutMutationTest.kt`
- `android/app/src/debug/AndroidManifest.xml`
- `android/app/src/debug/kotlin/dev/zigmini/app/HeaderFixtureActivity.kt`
- `android/DESIGN.md`: header contract in layout section only.
- This evidence directory.

No merge was attempted and no conflict was encountered in the lane's header hunks.
Screens.kt is shared with a separate settings task: transfer only the header hunks above, not that task's changes.
The diagram task's content spacing is separate and is not included or credited here.
Parent-owned web, root docs, package/build/version files and other checkouts were not modified.

## Parent-owned completion

The parent runs the final combined `bun run test:all`, `./android/build.sh test`, integrated security/artifact checks,
and one later independent reviewer. This lane does not claim those gates or dev integration are complete.
No further product/test edits or extra QA are planned.
