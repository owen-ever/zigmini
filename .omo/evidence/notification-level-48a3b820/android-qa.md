# Android final validation and visual QA

Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- bash android/build.sh test`.
Final source run: monitor `mon_SG3709ZCBMHXYBSG`, exit 0, `BUILD SUCCESSFUL in 2m 39s`.
Tasks: core tests, app Robolectric tests and debug APK assembly. No APK installation.

Before the separate mutation run, the JUnit XML files totaled 505 cases:
504 passed, zero failures/errors, one existing skipped `GatewayLiveTest`.
Its assumption requires the separate `test-live` harness. No new case was skipped.

The first full run failed an existing keyboard-height work-status case because
the new control appeared even without an active gateway. The final code limits
that gateway-specific control to an active gateway. The existing test was not
edited; the final full run passed.

## Actual rendered screens

Parent inspected all eight final Compose/Robolectric captures. Both choices
are readable and selectable, the selected choice is clear, and no notification
control overlaps or clips. The single-gateway control remains visible.
The existing multiple-gateway picker remains above it. The work diagram retains
its existing independent scrolling area on short displays.

| Width | Modes | Gateways | Result |
| --- | --- | --- | --- |
| 390 dp | inbox-only, all-replies | one | PASS |
| 390 dp | inbox-only, all-replies | multiple | PASS |
| 320 dp | inbox-only, all-replies | one | PASS |
| 320 dp | inbox-only, all-replies | multiple | PASS |

Evidence: the eight `notifications-<mode>-<single|multi>-<320|390>.png` files
in this directory, copied unchanged from `android/app/build/screenshots/`.
The fixture's engine-disconnected header is intentional; its gateway connection
is open and the setting is confirmed. These are the real `ZigApp` composables,
not synthetic mockups or phone-installed screenshots.

## Mutation

Final command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bash android/build.sh mutation 1326009492 dev.zigmini.app.NotificationSettingsMutationTest`.
Seed 1326009492 was freshly generated before the run.
Exit 0, `BUILD SUCCESSFUL in 20s`; 12/12 sampled code mutants killed.
Nineteen eligible candidates; literal-null returns and dead compiler-marker
stores have explicit equivalent-exclusion reasons in the existing framework.
Each mutant has a two-second limit.
Evidence: `.omo/evidence/mutation/android-notification-settings-20261021-153746-seed1326009492.txt`.

The earlier child-side queued runs had no recoverable result and are not counted.
The parent-owned runs above provide the final evidence.
