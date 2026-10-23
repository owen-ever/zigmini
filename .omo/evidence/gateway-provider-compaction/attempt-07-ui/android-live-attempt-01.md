# Android live attempt 1

- Candidate: `5.1.35-zgw.6`.
- Command: shared heavy Android slot, scrubbed environment, explicit candidate, `bash ./android/build.sh test-live`.
- Monitor: `mon_ZMGB0S39W2NDPNEK`.
- Exit: 1. Gradle reported one test, one failure, BUILD FAILED in 35s.
- Failing step: initial unauthenticated status request at `GatewayLiveTest.kt:87`, before enrollment or any compaction scenario.
- Expected by the existing test: `api.status().state == "none"`.
- Observed: `GatewayException: gateway 401: device_not_approved`.

The existing server contract requires an approved credential on every app-port route other than APK download, enrollment ping and enrollment exchange (`src/main.ts:614-625`, `src/enroll.ts:165-173`). `Protocol.kt:173-180` deliberately throws on non-2xx status instead of treating it as no pairing.

The same `"none"` assertion exists in the task1 baseline worktree. The compaction change did not make it stale. No production authentication rule or old test assertion was changed to hide the failure. Command 6 identifies this as existing bug 182, also covering the old revoked-device expectation. Main opened a required inbox decision for only those expectations. This test will not be edited or rerun until the exact decision arrives; independent work continues.

The ordinary Android suite started later and replaced the live XML with its normal skipped-live-test XML. The decisive failure and stack location above come from the completed live command's captured output, not that later XML. The ordinary suite's skip is not counted as live success.

Cleanup: the existing fixture log recorded `owned-cleanup` with empty remaining and stopped PID arrays. Both original contract and gateway fixture roots were absent after teardown. Raw archival logs remain outside the repository until the safe receipt is retained and cleanup completes. No live Claude/GPT call, phone installation or production operation occurred.
