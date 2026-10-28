# Bug 199 reproduction and original bug 184 investigation

The unchanged baseline header failed the new runtime regression for model visibility and selection.
These failures do not reproduce or prove the originally reported voice-button clipping.
The native original-APK result is recorded separately below.

- Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh app-test dev.zigmini.app.HeaderLayoutTest`
- Exit: 1. Gradle: `BUILD FAILED in 2m 54s`.
- Cases: 4; passed 2; failed 2; skipped 0.
- `largeFontKeepsEveryControlInOneRow`: `model-picker` is not displayed.
- `largeFontControlsKeepTheirActionsAndAccessibleNames`: tapping the model picker did not expose `Other model`.
- Default font and absent optional controls passed.
- Raw original JUnit receipt: `original-test.xml`.

The model's available measured width reaches zero because the leading status group is measured before any minimum width is reserved for the model. Material button touch sizing cannot restore the missing measured content. The current header fix reserves control/model width first and constrains only the leading status text. Full accessible status text and all original callbacks remain. Whether the original voice observation has the same cause is not yet established.

The emulator initially reported that adb 15084 was unavailable. The dedicated server was then started with the owned HOME and USB backend disabled. No production adb daemon was used.

## Original APK

- Existing build monitor completed without a duplicate build.
- Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh apk`.
- Exit: 0. Gradle: `BUILD SUCCESSFUL in 1m 28s`.
- SHA-256: `3ba549e18ed7398758041c1bde0fb3db003d00761e687975f7d3906845ab05eb`.
- Contains the unchanged baseline header plus the debug-only synthetic fixture.
- The first owned emulator boot confirmed API 36, `arm64-v8a`, physical 1080x1920.
- Emulator was stopped to release its test slot before the original APK build could run.
- On the parent's slot-priority request, the newly queued original-capture and emulator monitors were stopped before capturing.
  Exit 1 here records intentional cancellation, not a product/test failure. Port checks found no remaining emulator listeners.
  Original APK and first failed JUnit receipt remain preserved. Product header source has not yet been edited.

## Native original-APK result

The frozen original APK was installed successfully on the owned API36 `arm64-v8a` emulator.
The capture command exited 0. Physical size was 1080x1920, density 420, font scales 1.0 and 1.5.
Voice was explicitly available, the model label was long, and inbox 123 rendered as `99+`.
Both PNGs were opened directly; both corresponding native XML files were read.

| Native accessibility bounds | Font 1.0 | Font 1.5 |
| --- | --- | --- |
| Voice answer, off | `[933,84][1059,210]` | `[933,84][1059,210]` |
| Connection status | `[148,84][406,210]` | `[148,84][522,210]` |
| Inbox description | `[427,94][637,199]` | `[543,94][781,199]` |
| Long model text | `[690,121][890,174]` | `[834,106][890,189]` |

**The original voice clipping was not reproduced.** The voice's full native touch bounds remain inside 1080px at both scales.
At font 1.5 the model label is reduced to ellipsis on this 411dp-wide emulator; the narrower 360dp runtime regression loses the model button entirely.
These are distinct observations. The two initial focused failures prove model starvation, not voice clipping.

The baseline placement anchors voice at the trailing edge before positioning the model/inbox to its left.
Voice has no scalable text and its measured width does not depend on the model label.
Therefore the observed model starvation does not establish a shared cause for the old voice report.
No native tree or input-state receipt was retained with the old TPS captures.
The referenced TPS large-font screenshots were reopened, including header crops, and show the speaker inside the image.
The earlier voice report remains unconfirmed; this work does not claim to reproduce or causally fix that exact observation.

Evidence:

- `original-font-1.0.png`, `original-font-1.0.xml`
- `original-font-1.5.png`, `original-font-1.5.xml`
- `tps-large-header.png`, `tps-large-bottom-header.png` (read-only source crops)

The original emulator was cleanly stopped after these captures to release its test slot.
The focused fixed-source test had been queued behind the two occupied slots; its test coordinates were corrected to
`localBoundingBoxOf(..., clipBounds = false)` before that queued Gradle run started.
No previously successful test input was rerun merely for reassurance.

## First fixed-source test and harness correction

The first fixed-source focused run exited 1 (`BUILD FAILED in 2m 15s`): 7 cases, 4 failures.
All four failures were the new minimum-width assertion reading the voice icon's inner content coordinates:
`Rect.fromLTRB(954.0, 36.0, 1014.0, 156.0)` is 60px = 20dp wide, the icon width, not the 40dp control width.
The two optional-without-voice cases and the complete action/accessibility case passed.
Receipt: `fixed-first-test.xml`.

The new test helper was corrected to construct the unclipped semantic modifier rectangle from
`SemanticsNode.positionInRoot` and `SemanticsNode.size`.
The original control-size threshold, screen containment, sibling-overlap and one-row assertions were not weakened.
No product code changed for this harness correction. The same focused command is rerunning once because its coordinate input changed.

The debug fixture's unnecessary `enableEdgeToEdge()` call was removed to match the shipped `MainActivity`,
which does not call that helper. This corrects fixture-only system-bar styling; header data, layout, density,
safe-area ownership and baseline original-APK receipts remain unchanged.

## Command 3: confirmed bug 199 at the same native 360dp input

The same API36 arm64 emulator was set to 1080x1920 with density 480 (360dp).
Original and fixed APKs used the same font scales, voice-available state, long model and inbox 123.

- Original font 1.0: model text present, bounds `[789,138][864,198]`.
- Original font 1.5: model visibly absent and the native tree has no model text node.
- Fixed font 1.0: model text present, bounds `[762,138][864,198]`.
- Fixed font 1.5: model visibly restored, bounds `[762,121][864,216]`; the model menu opens and selection updates the header.
- Voice bounds at 360dp remain `[912,96][1056,240]` before and after, at both scales.
- Directly inspected comparison crops: `original-360-header-1.5.png`, `fixed-360-header-1.5.png`.
- Complete captures: `original-360-font-1.0.*`, `original-360-font-1.5.*`,
  `fixed-360-font-1.0.*`, `fixed-360-font-1.5.*`.

This native same-input loss/restoration confirms bug 199. It does not confirm the old voice-clipping report 184.
