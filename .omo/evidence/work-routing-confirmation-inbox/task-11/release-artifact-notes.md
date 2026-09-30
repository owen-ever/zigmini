# Task 11 Android release artifact notes

## Release identity

- Feature bundle: confirmation inbox `0.7.0`
- Prepared prerelease: `0.7.0-beta.1`
- Android application id: `dev.zigmini.app`
- Android version code: `3` (incremented from `2`)
- Root package version and Android `versionName` are both `0.7.0-beta.1`.
- `bun.lock` has no root workspace version field, so it is unchanged.

## Publication check

- Local and remote tag metadata contained only the published `v0.7.0-beta` tag at `6e00a20ff9ff2ef0c6cf67eb9b562d86dda4f2c4`.
- Exact remote lookup for `v0.7.0-beta.1` returned no tag.
- GitHub release metadata returned no releases; GitHub tag metadata likewise returned only `v0.7.0-beta`.
- The published `v0.7.0-beta` tag was not changed.

## Scope and release handoff

- This worker changes only `package.json`, `android/app/build.gradle.kts`, Android release instructions, and Task 11 artifact evidence.
- No Kotlin/UI/protocol/backend/checker/bridge source was changed.
- No commit, tag, push, deployment, production pin change, or device installation is performed here.
- The parent release gate must inspect the prepared diff and verification evidence before it authorizes the release commit, `v0.7.0-beta.1` tag, push, and CI tracking.

## Prepared artifact

- Path: `android/dist/zigmini-debug.apk`
- Size: `12,100,602` bytes
- SHA256: `fde878385db0ed0a64836760e791b74b332e34bc828a615f9130fba4dce5781a`
- Docker `aapt` and `apkanalyzer` independently report package `dev.zigmini.app`, version name `0.7.0-beta.1`, version code `3`, minimum SDK `26`, and target SDK `36`.
- The generated `BuildConfig` reports the same version name and code, proving the APK build consumed the changed manifest rather than reusing an older artifact.

## Verification summary

- `./android/build.sh test`: exit `0`; 38 tests, 37 passed, one environment-only `GatewayLiveTest` skip, no failures or errors.
- Task 10 retained live acceptance: seven native scenarios executed, zero skipped.
- `./android/build.sh screens`: exit `0`; 36 tests passed, zero skipped/failures/errors; 20 screenshots generated.
- Representative pending, expired, conflict, and 390dp header screenshots were opened and inspected.
- `./android/build.sh apk`: exit `0`; fresh APK built and copied to `android/dist/zigmini-debug.apk`.
- Metadata inspection container used `--rm`; no host SDK, emulator, device install, deployment, or production runtime operation was used.
- Final cleanup audit found no running `zigmini-android-toolchain` containers; unrelated peer containers were left untouched.
