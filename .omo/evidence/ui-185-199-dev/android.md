# Combined-tree Android test

- Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test`
- Result: exit code 0; `BUILD SUCCESSFUL in 3m 53s`.
- Android tasks completed: `:core:test`, `:app:testDebugUnitTest`, and `:app:assembleDebug`.
- Preserved raw output: `.omo/tmp/ui185199-command5/android.log` (ignored).
- The raw Gradle output contains 133 `PASSED` lines, 0 `FAILED` lines, and 3 `SKIPPED` lines.
- APK: `android/app/build/outputs/apk/debug/app-debug.apk`
- APK SHA-256: `f571d412ccad2c3b399a78b3766452619ac809a67140c6c73e6ff6b495357c87`

## Header layout JUnit receipt

The requested `HeaderLayoutTest` XML was not available when inspected. The Android run had completed successfully, but a later mutation run replaced the build test-results directory before this receipt was read. The only matching XML then present was `HeaderLayoutMutationTest.xml`; its counters describe the mutation test and are not reported as `HeaderLayoutTest` results. The raw Android log remains preserved.

## Integration state

- Staged tree: `50272f08ffed5f967a2e7a363150ab6ebabe439a` (unchanged).
- No matching Android, Gradle, or zigmini build container remained.
