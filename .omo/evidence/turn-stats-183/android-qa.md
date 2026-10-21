# Parent Android QA

## Build and deterministic checks

The Android lane's first build failed because its new core test imported JUnit
instead of the core module's `kotlin.test`. That import was corrected.
The subsequent `./android/build.sh test` completed with `BUILD SUCCESSFUL`.
The parent read the actual log and all 75 JUnit suite headers: 521 cases,
520 passed, one existing live-only case skipped, zero failures and zero errors.

New coverage includes six core statistics cases, five mutation guards, three
Compose screen/selection cases and the AppModel and gateway-isolation cases.
The new guard assertion for the largest finite double was added after the
normal build; its unchanged production code and all guards then passed the
separate all-candidate mutation run.

Android source/bytecode mutations: final seed 2247641962494094, 177 candidates,
58 documented equivalent candidates excluded, 119/119 remaining candidates
killed. See `android-mutation-equivalence.md` and the retained failure/success
logs. Mutation tests remain outside normal tests and CI.

## Actual application surface

- The parent used only the audited SDK copy in `android-sdk-copy.json`.
- Task-owned API 36 arm64 AVD, 1080×1920 pixels, emulator console 5584 and
  separate adb server 15083. USB access was restricted to a non-phone selector.
  The production adb server and real phone were not used.
- Installed the debug APK with `adb -P 15083 -s emulator-5584 install -r`.
  The install returned `Success`. No release version was changed.
- Enrolled through the actual app address/token form into the isolated gateway.
  A trusted socket subscribed to `device.list` before the registration trigger.
  The token was held in memory and not printed.
- The parent read the accessibility tree and actual screenshots:
  `android-default.png`, `android-large.png`, `android-large-bottom.png`,
  `android-reconnect.png`.
- No-data answer has no statistics. Partial data has model time and the known
  cache zero. The final answer has one speed/time/cache line and a spoken label.
- With system font scale 1.5, the metadata wraps and stays separate from the
  answer. The parent scrolled to the actual final answer before judging it.
- Restored font scale 1.0 and restarted the app. History restored exactly two
  metadata lines with the same values and no duplicates.
- These screenshots use synthetic stored statistics. They prove the real app,
  authorization, HTTP/WS and rendering path, not live model measurement.
- Multi-gateway isolation used the real AppModel with two in-process HTTP
  interceptors (no sockets), extended with the statistics cases. Actual emulator
  rendering used one enrolled gateway. This is not evidence of two live gateways
  or two emulators.

## Residual observation

At font scale 1.5 the existing header's rightmost voice-answer control was
outside the captured screen. Cause is uninvestigated. Main assigned bug 184.
TPS did not change that header and this work does not fix it.

## Cleanup

The parent closed its trusted socket, restored font scale, stopped the owned
emulator through its console and stopped adb 15083. Emulator monitor exited 0.
The isolated gateway was interrupted and reaped; its wrapper reported 130 for
that intentional interruption. Subsequent checks found no listeners on its
gateway/app, adb, emulator or gRPC ports, and no owned Android build container.
The SDK copy is retained as a task-owned dependency for possible final-source
checks. No heavy slot is held while waiting for compaction.
