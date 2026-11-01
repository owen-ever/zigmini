# Update area text translation (improvement 253, node update)

## 1. Translated texts (file:line -> English; the Korean value is the old text unchanged)

- src/update/request.ts:17 -> Running turns will be cut off
- src/update/request.ts:18 -> You must agree to the new permission notice on the Mac
- src/update/request.ts:19 -> If you roll back, the old engine may not be able to read the shared folder
- src/update/request.ts:20 -> Cannot tell which shared schema version the new engine upgrades to.
- src/update/request.ts:21 -> This installation (checkout) is deployed from the repository. Updates only work for npm installations
- src/update/request.ts:23 -> The previous update is still cleaning up the old generation. Try again after the cleanup finishes
- src/update/request.ts:25 -> {count} question(s) are waiting for an answer. Answer them in the Inbox first. You can update after that.
- src/update/request.ts:26 -> Engine {omo} of {version} (supports {supported}) cannot read the shared folder schema {store}, so the update was not applied. A version that supports schema {store} is required
- src/update/request.ts:27 -> Store schema {store}
- src/update/request.ts:28 -> Target engine supports {supported}
- src/update/request.ts:29 -> An update is already in progress
- src/update/request.ts:30 -> Already on {version}
- src/update/request.ts:31 -> You must agree to the new permission notice (notice version {version}) before updating
- src/update/request.ts:32 -> The body must be { version?, force?, confirmSchema? }
- src/update/request.ts:33 -> Could not check the target version: {error}
- src/update/request.ts:34 -> DB backup failed: {error}
- src/update/request.ts:35 -> Could not start the update helper: {error}
- src/update/request.ts:36 -> The body must be { version, noticeVersion, answer }
- src/update/request.ts:37 -> Update cancelled because you did not agree
- src/update/request.ts:38 -> The permission notice changed in the meantime. Check it again
- src/update/target.ts:32 -> The target package has no package.json
- src/update/target.ts:33 -> Could not read the target package's package.json
- src/update/target.ts:34 -> The target package is not zigmini
- src/update/target.ts:35 -> The target package's version is not valid
- src/update/target.ts:36 -> The target package has no permission notice
- src/update/target.ts:37 -> The target package's engine revision is not valid
- src/update/target.ts:38 -> Not a version format: {requested}
- src/update/target.ts:39 -> Version {actual} of ZIGMINI_UPDATE_SOURCE differs from the requested {requested}
- src/update/target.ts:40 -> Could not connect to the registry: {error}
- src/update/target.ts:41 -> Registry HTTP {status}
- src/update/target.ts:42 -> The registry has no latest version
- src/update/target.ts:43 -> The registry has no {version}
- src/update/target.ts:44 -> Could not download the {version} package
- src/update/target.ts:45 -> The integrity value of the {version} package does not match
- src/update/target.ts:46 -> The downloaded package's version {actual} differs from {version}
- src/update/state.ts:28 -> Starting the update helper
- src/update/state.ts:29 -> Saving the current version for rollback
- src/update/state.ts:30 -> Installing the new version
- src/update/state.ts:31 -> Updating the permission consent record
- src/update/state.ts:32 -> Installing the new engine
- src/update/state.ts:33 -> Restarting the gateway and bridge
- src/update/state.ts:34 -> Checking the health of the new version
- src/update/state.ts:35 -> Update failed; rolling back to the previous version
- src/update/state.ts:36 -> Done
- src/update/helper.ts:21 -> Records made after the pre-update backup (conversations and so on) may be lost.
- src/update/helper.ts:22 -> The old engine could not read the shared folder schema, so the bridge stopped. Update again (a new engine is required).
- src/update/helper.ts:24 -> Installing the new version
- src/update/helper.ts:25 -> Installing the new engine
- src/update/helper.ts:26 -> Reinstalling the previous version
- src/update/helper.ts:27 -> {what} failed: {detail}
- src/update/helper.ts:28 -> Saving the current version failed: {detail}
- src/update/helper.ts:29 -> Could not start the update (nothing changed): {error}
- src/update/helper.ts:30 -> The installed version is {installed} (expected {expected})
- src/update/helper.ts:31 -> unknown
- src/update/helper.ts:32 -> There is no consent record for the new permission notice
- src/update/helper.ts:33 -> The new version was not ready within {seconds} seconds (health {detail})
- src/update/helper.ts:34 -> no response
- src/update/helper.ts:35 -> omo={omo}, version {version}
- src/update/helper.ts:36 -> Updated to {to}
- src/update/helper.ts:37 -> Update failed: {failure}.
- src/update/helper.ts:38 -> The running gateway and bridge were not restarted, and the installation was rolled back to {from}.
- src/update/helper.ts:39 -> Rolled back to {from}. {lost}
- src/update/helper.ts:40 -> Rollback also partly failed: {problems}. Check the log and run `zigmini doctor`.
- src/update/helper.ts:41 -> The web of the previous version {from} does not respond
- src/update/helper.ts:42 -> Stop
- src/update/helper.ts:43 -> Restore the DB
- src/update/helper.ts:44 -> Restore the engine link
- src/update/helper.ts:45 -> Restore the consent
- src/update/helper.ts:46 -> Start
- src/update/check.ts:18 -> Registry HTTP {status}
- src/update/check.ts:19 -> The registry response has no dist-tags.latest version
- src/update/check.ts:20 -> Timed out ({seconds} s)
- src/update/handoff.ts:67 -> The engine did not start within {seconds} seconds
- src/update/handoff.ts:68 -> The previous update has not finished cleaning up its old generation yet
- src/update/handoff.ts:69 -> Not enough resources, so the new generation was not started: {reason}
- src/update/handoff.ts:70 -> Did not start the new generation (slot {slot}, engine {engine}): {reason}
- src/update/handoff.ts:71 -> Could not start the new generation (slot {slot}): {reason}
- src/update/handoff.ts:72 -> Check of the new generation (slot {slot}) failed: {reason}
- src/update/handoff.ts:73 -> The gateway was not ready on the new version{detail}
- src/update/handoff.ts:74 -> The gateway could not switch to the new generation: {reason}
- src/update/handoff.ts:75 -> The update wrap-up deadline was moved up to {deadline}: {reason}
- src/update/handoff.ts:76 -> Update {version} wrapped up: the old generation ended the sessions that were not finished by the deadline and exited.
- src/update/handoff.ts:77 -> Update {version} wrapped up: all sessions moved to the new generation and the old generation exited.
- src/update/handoff-system.ts:19 -> The memory pressure level is critical
- src/update/handoff-system.ts:20 -> Less than 2 GiB of memory is available
- src/update/handoff-system.ts:21 -> Enough resources: up to 6 hours
- src/update/handoff-system.ts:22 -> Limited resources: up to 1 hour
- src/update/handoff-system.ts:23 -> The limits for memory pressure, combined memory of both generations, and swap growth were exceeded 3 times in a row
- src/update/handoff-system.ts:26 -> Could not connect to slot {slot}
- src/update/handoff-system.ts:27 -> Could not open a temporary session
- src/update/handoff-system.ts:28 -> Store schema {store} > engine support {supported}
- src/update/handoff-system.ts:29 -> launchctl exit code {code}
- src/update/handoff-system.ts:30 -> No gateway response
- src/update/strategy.ts:16 -> Restarting {target} failed: {error}
- src/update/strategy.ts:17 -> There is no update request
- src/update/strategy.ts:18 -> Generation handoff failed
- src/update/strategy.ts:19 -> Generation handoff failed (could not read the result)
- src/update/strategy.ts:20 -> The generation handoff command ended without a result (exit code {code})

Texts made in a say(...) call at the moment of use; none is computed at module load.

## 2. Left untranslated

- src/update/cli.ts: terminal output, out of scope. It still uses `PHASE_LABELS` (kept, Korean only, derived from the new per-phase Text table).
- All log(...) / deps.log / ctx.log lines (kept Korean; the rollback step label in the log is always written in Korean through textIn("ko", ...)).
- Machine values: `code`/`error` fields, `HANDOFF_PROMOTED`/`HANDOFF_FAILED` markers, the state phases, `engine_schema_incompatible`, `CONSENT_WORD`.
- Lines coming from src/engine/schema-guard.ts `updateSchemaNotice` (the schema confirmation lines in `schemaLines`) and the `launch()` error text: other areas.
- OVERLAP_REASONS in handoff-system.ts are translated but not asserted by a test: they come from live macOS resource samples (no deterministic input).

## 3. Tests added and commands run

- New: test/unit/update-text.guards.ts (10 guards, both languages, plus `koreanGuards` wrapper), test/unit/update-text.test.ts (15 tests: the 10 guards, helper language from the install home, helper failure/rollback texts in both languages, handoffCommand language wiring, unreachable generation text, handoff failure text), test/mutation/update-text.test.ts.
- Changed: update-helper/update-handoff/update-check guards now take a `text` module and run under `koreanGuards` (Korean asserted as before; the helper guard homes get a `language` file with "ko"); update-helper.test.ts, update-handoff.test.ts, update-check.test.ts (English "Registry HTTP 500", English "Installing the new version failed: stop here"), engine-revision.test.ts ("engine revision").
- Command: `env -i HOME USER LOGNAME PATH SHELL TMPDIR LANG=en_US.UTF-8 bun test test/unit/update-text.test.ts test/unit/update-helper.test.ts test/unit/update-handoff.test.ts test/unit/update-check.test.ts test/unit/update-web.test.ts test/unit/engine-revision.test.ts test/unit/cli-launchd.test.ts` -> 149 pass, 0 fail.
- Mutation guard tests are 10 of 15 new tests in update-text.test.ts (the guards).

## 4. Mutation

- Run 1: seed 459964271, killed 5/8, 3 survivors (restartAll success return, lookupLatest success result and valid-version check). Evidence kept: .omo/evidence/mutation/2026-11-01T110549.237Z-update-text-seed459964271.json. Cause: missing assertions; I added them to the guards.
- Run 2 (fresh random seed): seed 723062197, killed 8/8, 0 survivors, 30 candidates, no EQUIVALENT entries. Evidence: .omo/evidence/mutation/2026-11-01T110556.991Z-update-text-seed723062197.json.
- Command: `perl -e 'alarm shift; exec @ARGV' 900 env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- env -i ... bun run test:mutation update-text`.

## 5. tsc

`bunx tsc --noEmit` (clean env): no error in any file of my scope or in the changed tests. Other errors (test/unit/web-i18n-c.test.ts) belong to other workers.

## 6. Other areas must change

- src/main.ts:782 (GET /api/update/state) uses `PHASE_LABELS[state.phase]` (Korean only). Change it to `phaseLabel(state.phase)` (new export of src/update/state.ts) so the web progress label follows the language.
- The update helper (`zigmini _update-helper`, src/update/cli.ts) is a separate process; I could not edit its entry. `runHelper` calls the new `followHomeLanguage(deps.home)` (helper.ts) at its start, and `handoffCommand` calls it with `ctx.paths.home`. No cli.ts change is needed.
- src/cli/doctor.ts `updateItem` shows the Korean check error text only through the status error; the error texts are now English by default (doctor labels are CLI scope).
- test/contract/update-restart-continuity.contract.test.ts: no Korean assertion of my texts found by grep; re-check after the whole merge.
- Schema lines from src/engine/schema-guard.ts (`updateSchemaNotice`) stay Korean; guards at test/unit/update-helper.guards.ts:223-229 assert them under Korean.
