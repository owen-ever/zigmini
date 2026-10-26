# Parent Android QA

## Source and actual environment

- Actual API 36 arm64 emulator, 1080×1920 pixels. This is not a web screenshot
  or a Robolectric capture labelled as an emulator.
- Read-only existing SDK, task-only home/AVD, emulator 5586, ADB server 15084.
  Every device command targeted `emulator-5586`. No phone installation occurred.
- Built debug APK from this local tree, package version still beta.7/code 26.
  Version assignment/publication remains a later authorized release step.
- Registered through the actual address/token form into an isolated real gateway.
  One-time tokens were kept out of reports and screenshots.
- Synthetic responses traversed the real `.8` native adapter, bridge, gateway,
  app HTTP/WS and native chat renderer.

## Corrections driven by the actual surface

1. Existing floating transcript navigation covered diagram nodes at 320dp and
   font scale 1.5. The new diagram column alone now reserves 48dp on its end.
   `ChatDiagramTest` compares actual diagram/source-toggle bounds with `nav-down`.
2. A long node could exceed the visible graph width. Node width is now bounded
   by both 220dp and the real viewport minus its 24dp padding. Text wraps and
   grows vertically; it is not reduced or ellipsized.
3. The enlarged test now uses a 240dp message-body harness, a long label and its
   measured text-layout width. This catches the previously fixed-width behavior.

The complete Android gate after the production changes exited 0:
`BUILD SUCCESSFUL in 3m 6s`. The last strengthened test-only width assertion was
then checked with `./android/build.sh app-test dev.zigmini.app.ChatDiagramTest`;
that run exited 0 (`BUILD SUCCESSFUL in 1m 20s`). Production source did not change
between those two runs. Earlier full XML totals were core 115 pass/1 existing
live-only skip and app 420 pass, with no failures/errors.

## Real-client evidence

| Artifact | Observed behavior |
| --- | --- |
| `android-flow-history.png` | Actual authenticated app history rendered Request → Reply |
| `android-structure-normal.png` | App input produced an actual branching/merge diagram |
| `android-final-partial-after-connected.png` | Held native SSE response displayed incomplete JSON source and cursor in the actual app |
| `android-final-wrapped-label.png` | Final 320dp/1.5-font code: the complete long label wraps, remains readable and stays left of the floating controls |
| `android-final-wrapped-dark.png` | Same final code with dark system preference |
| `android-final-source-copy-paste.png` | Selected `version` from the original JSON and pasted that actual clipboard word into the composer |
| `android-final-reference.png` | Real left-swipe reference action added one chip with the original complete fence |
| `android-final-reconnect.png` | Force-stop/relaunch of the actual app restored the stored structure through the gateway |

Light and dark system preferences were exercised. The existing app deliberately
uses one dark palette; no light stylesheet, new setting or mock theme was added.
Normal density was 420 (about 411dp width). Narrow density was 540 (320dp width).
The final large-font captures show a deliberately scrolled transcript: the title
can be outside that viewport while node content is inspected. Off-screen graph
columns remain reachable by actual horizontal drag and the previous/next controls.
The real horizontal drag did not add a reference chip; a separate swipe on the
message header did. The chip's accessibility text contained the exact original
source. The delivery contract separately verifies reference transport and scope.

The expanded source's accessibility value, after decoding XML line breaks,
equalled the complete fixture fence. Android's existing auto-copy selects a word
on a long press; the parent verified the actual copied word with Ctrl+V into the
real composer. It was not sent as another model request. The web QA separately
verified full-fence clipboard equality.

## Probe failures retained, not counted as passes

- `android-streaming-source.png` and `android-final-streaming-source.png` were
  captured before the requested source was visible and are not streaming proof.
  The later held-response screenshot above is the accepted proof.
- Initial XML inspection handled only double-quoted attributes. Android switches
  to single quotes for JSON text. Correcting the inspection parser exposed the
  original source; this was not an application change.
- The standalone Android PASTE key did not insert into the Compose field.
  The supported Ctrl+V action did insert the exact copied `version` word.
- `android-320-large-dark.png` is the navigation-overlap failure. Earlier files
  named `android-final-320-large-*.png` predate the final wrapping correction and
  are not final-layout approval evidence.

No new application setting, dependency, editor or remote rendering service was
added. Existing unrelated header/composer large-font behavior remains outside
this feature. The parent restored font scale 1.0, density 420 and night preference
before stopping the owned emulator. Emulator and fixture server exited 0.
ADB 15084 was stopped. Final filesystem/process cleanup is recorded separately.
