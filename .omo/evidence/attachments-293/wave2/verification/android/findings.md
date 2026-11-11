# T8 independent findings

## ANDROID-F1 - Cancelled selection returns after picker reopen

Severity: high. Status: CONFIRMED by an independent runtime counterexample
against the final producer source hash, not by source inference alone.

Source:
`android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:1399-1401,1443-1477`.
The decisive predicate is at line 1467.
Source SHA-256:
`fadd6e41c5c5e165bd6f62fdf391af7b3a9f1acb77156fce8cec995a4edfda74`.

1. The actual AppModel starts selection and reaches a deferred response barrier.
2. The owner closes the picker. The draft request counter increases.
3. The owner explicitly opens the picker again.
4. The earlier selection response is released, with valid matching attachment
   identity and revision.
5. The old selection is appended and its selection callback executes.

Observed output from the real AppModel:

```text
CANCEL_REOPEN reopen=true documents=1 operations=1 discarded=0 callbacks=1
CANCEL_REOPEN reopen=false documents=0 operations=0 discarded=1 callbacks=0
```

The second line is the passing closed-picker control. The first is the failing
reopen case. Both use the same response and explicit barrier. There are no
sleeps, timeout-based success decisions, copied state-transition implementation
or mocked success oracle.

Raw result:
`raw/app-probe/testDebugUnitTest/TEST-dev.zigmini.app.HostDocumentIndependentTest.xml`.
JUnit timestamp: `2026-11-06T05:49:11.126Z`.
Tests: 2; failures: 1; errors: 0; skipped: 0.
Gradle: `BUILD FAILED in 3m 23s`; process exit 1.

The cancellation condition requires both a changed request and a currently
closed picker. Reopening changes the display state, so the earlier cancellation
is forgotten. This violates C5/C6 and Q05's requirement that a late response
cannot resurrect a cancelled selection. The producer's cancellation test covers
only a picker that remains closed.

Required repair owner: T8 producer. Preserve cancellation identity for the exact
operation across later picker opens. Do not treat the current visible/open
state as evidence that an earlier operation was not cancelled. Preserve exact
retry keys, reconnect recovery and independent drafts while making this repair.

Proof boundary: this is actual compiled Kotlin AppModel behavior under
Robolectric with a controlled HTTP response boundary. It proves neither an
actual emulator screen flow nor real server file I/O, grants or model access.
No unexpected server grant or model read is asserted.

## ANDROID-G1 - Actual Android surface remains unverified

Status: CONFIRMED missing prerequisite, not a passing limitation.
`emulator-preflight.json` records the independent host checks and reuse of the
same installed toolchain image's prerequisite evidence. The APK exists and its
hash matches the producer gate, but no owned emulator/system image is installed.
No APK was installed on a physical phone or default adb channel.

The required native IME, touch, focus, accessibility, original-save, reconnect,
cancel/retry and cross-draft flows remain unpassed. Four Robolectric screen
tests are not a substitute for these cases.

## ANDROID-G2 - Real host channel remains unverified

Status: CONFIRMED integration dependency, not client proof.
T6/T11 must supply and execute the real gateway, host selection, authorization,
parser, admission and engine channels. `remaining-criteria.md` enumerates the
unmet cases. No successful fixture response is treated as those providers'
implementation or as model comprehension.
