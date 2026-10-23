# Final Android build and capture source

- Source baseline: `55fd077a29e5084f84123f5c6cd498918d93a984`, plus the
  uncommitted notification repair. No version bump or phone installation.
- Command: `env -u ZIGMINI_HOME -u ZGW_HOME ./android/build.sh test`.
- Monitor: `mon_VPQTXXSW23F26RVZ`.
- Exit 0; `BUILD SUCCESSFUL in 1m 54s`.
- XML totals: 76 suites, 527 cases, 0 failures, 0 errors, 1 skipped.
- The pre-existing skipped case is `GatewayLiveTest`, which requires the
  separate `./android/build.sh test-live` fixture. The normal command did not
  run that case. The real notification native contract and parent APK/emulator
  checks cover this repair's relevant live boundaries separately.

## Preserved exact APK

- Artifact: `zigmini-debug.apk` in this evidence directory.
- SHA-256: `62e81319fe670d0883f4d8dcd40d8c0d3c0aca0d331ce52340c2a60e95bfc567`.
- Source APK: `android/app/build/outputs/apk/debug/app-debug.apk`.
- `Screens.kt` SHA-256:
  `a2da3636325a6486eaabb18d3d0f5ba79ba3f5248f8994fac16eea677dac5911`.
- `NotificationSettings.kt` SHA-256:
  `29ed6b1bb8595e5f95b4dd65558e8e5f047444ea3e846ab52b1b97fa8e55ab97`.
- Installed only on the task-owned `emulator-5580`, via isolated ADB server
  port 5041. Installation returned `Success`.

The parent directly opened the normal and narrow/150% Robolectric captures.
Those captures show both choices above Manual without clipped choice text.
Actual APK captures and interaction receipts are a separate, pending gate.

## Mutation denominator

The repair currently adds 10 backend guard cases, 4 inherited Android screen
cases, and 1 native contract case: 15 new ordinary cases in total. All 10
backend guards are routed through actual source mutation. Their execution,
not the separate Android proposal for an additional placement mutator, must
prove the required overall minimum of 20%. No claim of executed mutation
coverage is made until the parent mutation receipt is present.
