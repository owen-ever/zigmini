# Android handoff: formal verification Install button (bug 259, work ff65ebf1)

Worktree: ~/Developer/zigmini-gateway-wt/formal-install-button-ff65ebf1 (branch fix/formal-install-button-ff65ebf1). Nothing is committed.

## Changed files (all under android/)

- app/src/main/kotlin/dev/zigmini/app/ui/SecuritySettings.kt
  - The overall switch (tag `setting-formal`), the overall busy line (`setting-formal-busy`) and the overall error line (`setting-formal-error`) are removed.
  - "Formal verification" / "형식 검증" is now a group header (tag `setting-formal-group`, heading semantics, summary + info detail), with no switch.
  - Each tool keeps its switch row (`setting-formal-tool-<id>`, title "{label} · {status}", summary, info detail, failure line "Failure reason: {error}").
  - Under the row: an Install button (`setting-formal-install-<id>`, text `settings.formal.install`) when the status is `not_installed` or `failed`. The button is disabled when the app is not connected, while any install runs (`busy`), or while this tool's install request waits for an answer. When the status is `installing`, the row shows "Installing…" / "설치 중…" (`setting-formal-installing-<id>`) instead. When the status is `installed`, the row shows neither.
  - New pure rule: `enum class FormalInstallAction { INSTALL, INSTALLING }` and `internal fun formalInstallAction(status: String): FormalInstallAction?`.
  - New `SettingId.install(id)` = `formal-install:<id>`.
  - New `GatewayApi.installFormal(toolId, auth)`: POST with an empty body to `api/settings/formal-verification/tools/<id>/install`. The tool id is encoded as one path segment. A non-2xx answer throws GatewayException(status, server error). The state is parsed like saveFormal.
  - `saveFormal(toolId: String, ...)`: the tool id is now non-null, so the app has no path to the overall PUT any more.
- app/src/main/kotlin/dev/zigmini/app/AppModel.kt: new test hook `installFormal: suspend (String) -> FormalSettings`. `saveFormal` hook now takes `(String, Boolean)`. `setFormal(toolId: String, enabled)` is per tool only. New `installFormal(toolId)` uses the existing saveSetting flow (saving set, applySettingEvent, reload with loadFormalSettings() on failure). Its failure line is the 403/409 text, else `settings.formal.installFailed`. saveSetting got an optional `failure` text parameter.
- app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt: AppActions `setFormal: (String, Boolean)`, new `installFormal: (String) -> Unit`.
- app/src/main/kotlin/dev/zigmini/app/MainActivity.kt: wires `installFormal = model::installFormal`.
- core/src/main/kotlin/dev/zigmini/core/strings/SettingsStrings.kt: new `settings.formal.install` ("Install" / "설치") and `settings.formal.installFailed` ("Could not start installing {name}. {detail}" / "{name} 설치를 시작하지 못했습니다. {detail}"). Updated `settings.formal.summary`, `settings.formal.detail` and `settings.formal.tool.tla-tlc`: the switch only chooses whether checks use an installed tool, and the Install button installs with Homebrew. Removed `settings.formal.installing` because nothing references it any more.

## Tests (android/app/src/test/kotlin/dev/zigmini/app/)

- SecuritySettingsGuardTest.kt: new `onlyNotInstalledAndFailedToolsOfferInstall` (guardInstallAction). The guard joins `guardSettings`, and `formalInstallAction` is added to `SETTINGS_METHODS`, so SecuritySettingsMutationTest (`./android/build.sh mutation`, not run here) now also mutates the new rule.
- SecuritySettingsScreenTest.kt: changed `switchesShowTheGatewayValuesAndATapAsksForTheOtherValue` and `unknownValuesKeepEverySwitchDisabled` (no overall switch). New tests:
  - `formalVerificationIsOnlyAGroupTitleWithoutAnOverallSwitch`
  - `notInstalledAndFailedToolsShowInstallAndAPressInstallsOnlyThatTool`
  - `installedHidesInstallAndInstallingShowsTheLineInstead`
  - `anInstallThatIsSavingOrBlockedByAnotherInstallDisablesTheButton`
- SecuritySettingsModelTest.kt: hook types updated. New tests:
  - `theInstallButtonInstallsOnlyItsToolAndShowsTheGatewayState`
  - `aRefusedOrFailedInstallSaysWhyAndReadsTheStateAgain`
  - `installFormalPostsAnEmptyBodyToTheToolInstallPathAndParsesTheState` (POST to `.../tools/tla-tlc/install`, empty body, 409 to GatewayException "busy")
  - `installFormalEncodesTheToolIdAsOnePathSegment`
- SecuritySettingsCaptureTest.kt (and the narrow subclass): the overall switch tag is gone. The "off" capture uses status `not_installed` and checks that the Install button shows.

## VERIFY

Command: `env -u ZIGMINI_HOME -u ZGW_HOME perl -e 'alarm shift; exec @ARGV' 2400 bun run heavy android -- ./android/build.sh test`. Exit code 0.

Output tail:

```
> Task :app:assembleDebug
> Task :app:compileDebugUnitTestKotlin
> Task :app:compileDebugUnitTestJavaWithJavac NO-SOURCE
> Task :app:processDebugUnitTestJavaRes
> Task :app:testDebugUnitTest

BUILD SUCCESSFUL in 6m 12s
53 actionable tasks: 53 executed
```

Test counts from the JUnit XML reports:
- app: 510 tests, 0 failures, 0 errors, 0 skipped
- core: 150 tests, 0 failures, 0 errors, 1 skipped
- SecuritySettingsScreenTest: 7/7 passed
- SecuritySettingsModelTest: 7/7 passed
- SecuritySettingsGuardTest: 8/8 passed
- SecuritySettingsCaptureTest: 6/6 passed
- SecuritySettingsNarrowCaptureTest: 6/6 passed

## Open problems

- The Android mutation run (`./android/build.sh mutation`, SecuritySettingsMutationTest with a fresh seed) was not run in this node. The parent owns mutation runs. The test name still says "SevenGuards", but `guardSettings` now runs eight guards.
- The install POST is allowed only on the trusted web port. From the phone (app port), the gateway answers 403. The app then shows the existing text "The gateway lets only the web settings on the Mac change this setting." This is the same behavior as the tool switches.
- No CHANGELOG, docs or web changes were made (out of scope).
