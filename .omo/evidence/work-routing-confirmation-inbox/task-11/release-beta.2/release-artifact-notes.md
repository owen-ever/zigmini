# Task 11 Android release artifact notes — beta.2

## Release identity

- Feature bundle: confirmation inbox `0.7.0`
- Prepared prerelease: `0.7.0-beta.2`
- Android application id: `dev.zigmini.app`
- Android version code: `4`
- Root package version and Android `versionName` are both `0.7.0-beta.2`.
- `bun.lock` has no root workspace version field, so it was not changed.

## Prepared artifacts

- Fresh build output: `android/dist/zigmini-debug.apk`
- Immutable beta.2 copy: `android/dist/zigmini-0.7.0-beta.2-debug.apk`
- beta.2 size: `12,100,602` bytes
- beta.2 SHA256: `2365e1a1f237bda172fef8b74aca013f7fdb54c6b113ad1e9afea7bf123f955f`
- Preserved beta.1 copy: `android/dist/zigmini-0.7.0-beta.1-debug.apk`
- beta.1 SHA256: `fde878385db0ed0a64836760e791b74b332e34bc828a615f9130fba4dce5781a`

## Verification

- `./android/build.sh apk` exited `0`.
- Docker `aapt` and `apkanalyzer` independently report package `dev.zigmini.app`, version name `0.7.0-beta.2`, version code `4`, minimum SDK `26`, and target SDK `36`.
- The generated debug `BuildConfig` reports the same application id, version name, and version code.
- The versioned beta.2 file is byte-identical to the fresh standard build output.
- The Docker build and metadata-inspection containers use `--rm`; the completion audit found no running `zigmini-android-toolchain` containers or owned build processes.

## Verification scope

- This release-only task changes `package.json`, `android/app/build.gradle.kts`, Android artifact documentation, versioned APK copies, and evidence under this directory.
- It does not approve the parent fixture correction or tag CI.
- Android test, live, and screen runs were intentionally not repeated because runtime/client source is unchanged. Earlier beta.1 Android evidence remains reusable only as historical verification; the parent's report of focused fixture tests is not revalidated here.
- No commit, tag, push, deployment, device installation, or production/native/global authentication, model, pin, or LaunchAgent change was performed.
