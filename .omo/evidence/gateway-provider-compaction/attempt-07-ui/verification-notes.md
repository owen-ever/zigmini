# Task7 parent UI verification log

Candidate: `5.1.35-zgw.6`, manifest SHA256 `0d5edba12fd9db942eff4d1b3dc7f0aee587e2c18447201efa25eae0dc60c949`.
These scenarios inject public synthetic native frames into the real isolated Hub.
They prove display behavior, not semantic live compaction.

## Web

- The first launch failed before readiness because an inherited operating runtime-slot variable selected slot b in the isolated home. The next launch used `env -i` after acquiring the shared heavy slot, retaining only PATH, HOME, USER and the explicit candidate. It reached READY.
- Aside CLI was tried first. Its exposed page lacked viewport and media emulation. The owned tab was closed and the REPL exited.
- BrowserSkill was tried next. It supported viewport emulation but did not expose color-scheme emulation. Its per-tab overrides were cleared and the session stopped.
- Owned headless Chrome used a new temporary profile and fake microphone/camera flags. No user profile or tab was used. An early stale CDP target failed before capture; the final capture pass created, used and closed the browser in one evaluation step.
- Failure, success, cancellation and reconnect each have desktop 1440x900 and mobile 390x844 captures under actual emulated light and dark preferences. All 16 captures were personally opened. The existing web renderer has a fixed dark palette under either preference; no light-theme feature is claimed or added.
- Failure produced exactly one start and one error. The repeated terminal frame produced no duplicate. Success and cancellation each added their own start and terminal notice. Reconnect retained the same six compaction notices. No `PRIVATE_FIXTURE` marker appeared.
- The notices were readable, wrapped on mobile, remained within the content region, and were not covered by the header or composer. Existing surrounding toolbar/animation behavior was not redesigned.
- An additional failure-kind pass initially counted unrelated voice-permission notices as compaction notices and timed out. The rendered original eight compaction notices were present. The next pass must count only the compaction notices; it must not suppress the unrelated message to obtain a pass.
- The first successful fixture reached CLEANED and exited 0. The later 16-capture fixture was interrupted after capture and exited 130 without a CLEANED acknowledgement. The existing owned-process probe then returned zero remaining processes; its exact leftover fixture root was removed. The separate 13-kind fixture reached CLEANED and exited 0.
- All 52 failure-kind captures were personally opened. Together with the first matrix, 68 PNGs have the expected complete dimensions. Each failure contributed exactly one start and one error despite a repeated terminal frame. No private marker appeared.
- Residual bug 185: in long mobile chats the existing floating navigation circles overlap part of the last notice. The unchanged `web/style.css:117-120` positions them over the message area. Command 5 explicitly requires record-only handling without CSS/renderer changes or additional tests. `docs/patch-notes-next.md` records the confirmed cause, captures and unstarted/unassigned status. This report does not claim a blanket no-overlap pass.
- A final process-table check found zero owned Chrome processes. Every owned browser/profile was closed/removed; Aside and BrowserSkill settings/tabs were cleaned as described above.

## Android

- First focused Compose run exited 1: `IllegalArgumentException`, invalid qualifier order `w390dp-h844dp-xxhdpi-notnight`.
- Correcting the qualifier order exposed a second failure: `IllegalStateException: No compose hierarchies found in the app`. Updating runtime qualifiers after `setContent` recreated the Activity.
- The fixture now uses separate light/dark test methods with static `@Config` qualifiers. Each method receives a fresh Activity before composing. All message, duplicate and replay assertions remain. No product renderer was changed.
- The third focused run passed: two test methods, zero failures/skips, exit 0, BUILD SUCCESSFUL in 1m19s. All twelve original 1170x2532 PNGs were retained, hashed and personally inspected. Start, failure, success and cancellation text is readable; replay has the same messages once. The renderer is real Compose/Robolectric NATIVE, SDK35 at 390dp x844dp, not a phone/emulator installation.
- The ordinary final command `bash ./android/build.sh test` passed, exit 0, BUILD SUCCESSFUL in 1m54s. It runs core tests, app Robolectric tests and debug APK assembly. Its existing environment-gated live test skip does not prove live behavior.
- The separately invoked HTTP/WS live test failed before compaction at the old unauthenticated status assertion. `android-live-attempt-01.md` preserves the exact finding and cleanup evidence. That mandatory live gate remains open.
