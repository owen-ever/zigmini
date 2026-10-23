# Bug 199 actual Android QA

Date: 2026-10-23. Scope: chat header only.
The executor directly opened every full PNG listed below and the original/fixed 360dp header crops.
This is manual QA evidence, not the parent's later independent review.

## Runtime and inputs

- Owned API36 default arm64-v8a emulator, physical 1080x1920.
- Density 420 for the already planned 411dp provenance matrix; density 480 for command 3's same-input 360dp comparison.
- Font scale 1.0 and 1.5, voice explicitly available, long model name, inbox 123 displayed as `99+`.
- Actual installed debug APK, shipped `ZigApp`, current dark `ZigTheme`, live Compose controls.
- Debug-only `HeaderFixtureActivity` supplies synthetic state and changes it through real header callbacks.
  It does not create AppModel, gateway, bridge, DB, auth or a model request.
- Original and fixed APK hashes are recorded in `reproduction.md` and `verification.md`.
  Both APKs are retained as `original.apk` and `fixed.apk`.
- Original fixture called `enableEdgeToEdge()`; the final fixture follows MainActivity and does not.
  This changes fixture system-bar appearance only. Native header vertical bounds agree at 360dp.

## Commands and results

Use the owned SDK root `/tmp/zigmini-header-184/sdk`, HOME and AVD described in `check-plan.md`.
The emulator used `-avd header184 -port 5586 -grpc 8556 -no-window -no-audio -no-boot-anim -no-snapshot -no-metrics`,
2 CPU cores, 2048 MiB RAM and SwiftShader. It ran inside one `heavy test` slot.
The outer heavy environment was clean `env -i`, preserving the actual USER/LOGNAME and PATH/TMPDIR.
The emulator process then received its owned HOME, ANDROID_USER_HOME, ANDROID_EMULATOR_HOME and ANDROID_AVD_HOME.
The separate adb server used port 15084, isolated keys, mDNS automatic connection disabled and
`--one-device header184-no-usb`. Every device command selected `emulator-5586`.

Boot readiness used the existing monitor's bounded `wait-for-device` and `sys.boot_completed` condition.
Each capture used `am start -W` and `uiautomator dump` for native idle, not a fixed sleep or pass retry.

From the checkout:

```sh
bash .omo/evidence/ui-184-185/android-184/capture.sh original .omo/evidence/ui-184-185/android-184/original.apk
bash .omo/evidence/ui-184-185/android-184/capture.sh fixed .omo/evidence/ui-184-185/android-184/fixed.apk
bash .omo/evidence/ui-184-185/android-184/capture.sh original-360 .omo/evidence/ui-184-185/android-184/original.apk
bash .omo/evidence/ui-184-185/android-184/capture.sh fixed-360 .omo/evidence/ui-184-185/android-184/fixed.apk
```

All four capture commands exited 0; both APK installations returned `Success`.
The first cancelled capture/emulator pair remains described in `reproduction.md`; it was stopped for parent web slot priority.
The later scope change reused that same owned emulator; no new emulator category or repeated web QA was added.

## Inspected capture matrix

All ten full images have verified PNG signatures and dimensions 1080x1920.

| Files | Observation |
| --- | --- |
| `original-font-1.0.png`, `original-font-1.5.png` | 411dp original; voice painted inside the header. Large-font model reduced to ellipsis. |
| `fixed-font-1.0.png`, `fixed-font-1.5.png` | 411dp fixed; all controls visible on one row, status and model truncate deliberately. |
| `original-360-font-1.0.png` | Model present; baseline default font. |
| `original-360-font-1.5.png` | Model disappears. Voice and `99+` remain visible. |
| `fixed-360-font-1.0.png`, `fixed-360-font-1.5.png` | Same 360dp inputs; model restored and all controls stay on one row. |
| `fixed-360-voice-on.png` | Actual tap changes speaker glyph/color and accessible name to on. |
| `fixed-360-model-menu.png` | Actual tap opens the existing Material menu; full model label and Other model are readable/selectable. |

Each matrix PNG has matching native XML. Two full-size interaction PNGs also have matching XML.
The original/fixed 360dp font-1.5 header crops show the exact missing/restored control side by side.
No new light theme was introduced. Original and fixed system-bar differences come from the debug fixture correction.

The emulator logged ColorBuffer/context warnings around Activity/density transitions.
These warnings are retained here rather than suppressed.
Direct inspection found complete composed header, composer, safe areas and menu in the retained images.
The intentionally empty synthetic chat body is not a missing frame.
The emulator exited 0. No recapture was performed solely because of a preview ambiguity or warning.

## Real actions at 360dp, font 1.5

Actions used `adb shell input tap` at centers derived from each current native tree.
The version action used a 700ms stationary swipe as the long-press gesture itself.
Every action was followed by a fresh native idle dump and inspection before the next action.

| Action | Result and receipt |
| --- | --- |
| Voice toggle | Off becomes `음성 답변 켜짐`; `fixed-360-voice-on.xml/.png`. |
| Open model menu | `Other model` appears; `fixed-360-model-menu.xml/.png`. |
| Select Other model | Menu closes and header model changes; `fixed-360-model-selected.xml`. |
| Open inbox | Full inbox screen and pending 123 summary; `fixed-360-inbox-open.xml`. |
| Header avatar toggle | Return-to-chat accessible name and native `checked=true`; `fixed-360-status-open.xml`. No work-status content or user-box layout was changed. |
| Connection chip tap | Existing empty-gateway connection/enrollment screen appears; `fixed-360-connections-open.xml`. No credentials were entered or network call made. |
| Connection chip long press | Version screen shows name and code, unchanged `0.8.0-beta.7` / `26`; `fixed-360-version-open.xml`. |

Two inline QA assertions initially assumed the wrong native representation.
The existing Button's selected state maps to Android `checked`, not XML `selected`.
An empty-gateway fixture opens enrollment, not a gateway-list Close button.
The already captured trees proved both successful transitions. Neither action was repeated and no product/test source was changed.

## Header-specific visual/accessibility assessment

- Single header row; no control overlap or off-screen control at either required scale.
- Existing dark colors, glyphs, font sizes and 8dp spacing remain.
- Ellipsis is deliberate; full status/model text remains accessible.
- Native model Button is restored with its Material minimum; voice/inbox targets remain usable.
- Actual voice, model, inbox, connection, avatar and version gestures work.
- No scrolling ownership, settings, notification, version, work-status layout or bug 198 change.
- Independent review remains parent-owned.

## Cleanup

- Restored owned emulator font scale 1.0 and density 420; force-stopped the fixture.
- `adb -P 15084 -s emulator-5586 emu kill` acknowledged shutdown; emulator monitor exited 0 and released its test slot.
- Stopped only adb 15084. No phone/default adb/production process was used.
- Final listener check: none on 15084, 5586, 5587 or 8556. No owned emulator process remained.
- Removed `/tmp/zigmini-header-184`, including owned SDK clone, HOME, AVD, auth keys and temporary runtime files.
- No gateway/server/bridge/engine/browser/child was started in this lane.
- All build, focused-test, mutation and capture monitors finished; no owned heavy slot remains.
- Resource observations: fseventsd RSS 6 MiB before, about 14 MiB after; largest observed Bun RSS about 1.5 GiB before
  and about 285 MiB after. No shared process was terminated. Available disk returned to 43 GiB after cleanup.
- APKs, PNGs, native trees, failures and mutation receipts remain in this evidence directory.
