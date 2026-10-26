# Android bug 199 verification (184 investigation provenance)

Binding command 3 reassigned the confirmed model-picker starvation to bug 199.
Bug 184 voice clipping is unconfirmed and is not claimed fixed. Existing paths retain their original provenance.

Baseline: `55fd077a29e5084f84123f5c6cd498918d93a984`.
Worktree: `~/Developer/zigmini-ui-184-185-4848f076`.
Only the chat header, adjacent focused tests, a debug-only fixture, Android header contract and this evidence directory are writable.

## Gates

1. Preserve the first focused regression result against the unchanged header.
   Run `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh app-test dev.zigmini.app.HeaderLayoutTest`.
   Runtime: existing Docker Android toolchain, Robolectric API 35 native graphics, 360dp width, font scales 1.0 and 1.5.
   Assert actual unclipped control bounds, positive areas, no sibling overlap, one row, optional controls and original callbacks/accessibility names.
2. Preserve actual original app screenshots from the frozen original APK.
   Use the debug-only `HeaderFixtureActivity`, which renders shipped `ZigApp` with synthetic state.
   No AppModel, gateway, DB, credentials, model calls or settings access.
   Inputs: voice available, inbox 123 (99+ displayed), long model, unknown activity status.
3. Repeat the focused test after the header fix.
4. Run the existing `./android/build.sh mutation` filtered to the header mutation test.
   Fresh random seed; bounded mutants and execution; each mutant changes compiled instructions of shipped header source.
   At least 20% of added ordinary tests are reusable mutation guards. Require survivors 0.
5. Build the debug APK with `./android/build.sh apk`. Install only on the owned API36 arm64 emulator.
   Capture 1080x1920 screenshots and native hierarchy at font scales 1.0 and 1.5.
   Inspect each screenshot directly. Exercise voice, inbox, connection, status and model controls.
6. Stop the owned emulator and separate adb server. Check owned ports/processes, fseventsd, large Bun/Node RSS and free disk before/after.
   Preserve screenshots, test results, mutation receipts and a handoff with conflict boundaries.

## Resource boundaries

- Android builds use the `android` heavy slot; `build.sh` reuses an outer slot of the same kind.
- Mutation uses an outer `mutation` slot, not an outer `android` slot.
- Emulator captures use a `test` slot. Global maximum remains two.
- Emulator runtime: `/tmp/zigmini-header-184`, own SDK clone, HOME and AVD.
- Separate adb 15084, emulator 5586/5587, gRPC 8556; explicit emulator selector on all adb device commands.
- Owned SDK distribution clone comes from the prior audited TPS SDK; no AVD, keys or settings are copied.
- No real fixture is needed. If one becomes necessary, use the parent's clean `env -i` rule and verified engine `5.1.35-zgw.8`.

## Initial observations

- The original TPS `android-large.png` was directly inspected. The speaker is visible in that particular image.
  The original report's exact off-screen direction is therefore not assumed.
  The new regression uses the required stress inputs and records the actual failing geometry.
- The header measures the entire leading group before reserving any model/control width.
- Kotlin LSP is unavailable (`kotlin-lsp` absent). Gradle compilation and runtime tests provide diagnostics.
- Initial available disk: 43 GiB. Largest Bun RSS observed: about 1.5 GiB.
  fseventsd was running; no process was terminated.
- No reviewer runs in this lane. The parent owns the one later reviewer and full integrated suites.

## Implementation milestone

The first focused run reproduced the actual lost model button and failed model action.
The original APK was built successfully and copied to `original.apk` before changing header source.
Its hash is recorded in `reproduction.md`.
The parent's web-capture priority paused Android heavy work. During this pause the source fix was authored;
the actual original screenshots will use the frozen original APK, not a rebuilt baseline.
This changes capture ordering only, not the baseline binary or required inputs.

The fix reserves the inbox, optional voice, actual gaps and existing Material model-button minimum before measuring the status.
Only the status text becomes one-line ellipsis. Colors, font sizes, icons, button sizes and callbacks are unchanged.

Seven runtime cases cover the default/large-font row, each optional-control combination, reconnecting status,
and actions/accessibility including version long-click. Two additional ordinary guard tests exercise the shipped
allocation function and are reused by the local compiled-source instruction mutator.
These two guards are 20% of the ten new test methods including the mutation runner (2/10).
Assertions cover executable geometry, callbacks and the live controls' accessibility names, not documentation content.
