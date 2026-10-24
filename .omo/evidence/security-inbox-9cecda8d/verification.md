# Parent verification ledger

Work 9cecda8d, commands 1-3. Feature branch based on dev
`55fd077a29e5084f84123f5c6cd498918d93a984`.
This is an incremental ledger, not a completion claim.

## Backend source and focused checks

The parent read `src/security-allow.ts`, the hold lifecycle and HTTP handlers
in `src/security-check.ts`, the dedicated Store methods, the backend guards,
and the new backend tests. The lane's initial 226-test and typecheck receipt
is in `backend-implementation.md`. It predates the parent guard additions below.

The parent added a real-gateway contract using `startInboxServer`, the pinned
installed OMO binary as an isolated executable, and the existing local fake
provider. No live provider credential or production database was used.

Command (after acquiring the shared test slot):

```sh
env -i PATH="$PATH" HOME="$sandbox" TMPDIR="$sandbox" \
  USER="$USER" LOGNAME="$LOGNAME" ZGW_HEAVY_SLOT=test \
  ZGW_OMO_BIN="$HOME/.zigmini/omo/5.1.35-zgw.8/node_modules/.bin/omo" \
  bun test test/contract/security-check.contract.test.ts
```

Monitor `mon_SHA8PJHP1Q8J4GMZ`: exit 0; 1 pass, 0 fail, 54 assertions.
The sandbox was removed by the wrapper trap. The test's `finally` closes all
owned sockets and stops the gateway, bridge and fake provider through the
existing cleanup helper.

The contract proves:

- Unauthenticated app access and a browser-origin app request are rejected.
  The existing Android on/off mutation restriction remains.
- Repeated input with one source submission produces one held identity.
  Unapproved text reaches neither provider requests nor diagnostic output.
  The ordinary inbox payload contains only the held reference.
- Competing authenticated app/web approvals dispatch once. Both clients receive
  the same sent result; retrying the winning request does not send again.
- Repeated approved values pass, mixed new values hold, and an already-pending
  message does not auto-send after another approval.
- Cancel registers nothing. Cancelling a held answer preserves the original
  question revision and answer.
- Restart preserves allowed values and terminal receipts, but loses pending
  original payloads. Deleting a value makes the next transmission hold again.
- A legacy send-only approval still sends without remembering. Clear on an
  empty list works, and a revoked device cannot read the private list.

## Mutation failure and repair

The existing `security-check` runner now loads both legacy guards and the new
Store-backed guards through `security-check.mutation.guards.ts`. It retains the
16-mutant sample and 60-second budget. No detector, repository allowlist or
failure criterion was changed.

Initial fresh seed `1170507593`: 8/16 killed, exit 1. All eight survivors remain
recorded in `mutation/2026-10-23T205401.372Z-security-check-seed1170507593.json`.
They exposed guard coverage gaps, not accepted equivalent mutants.

The parent added guards for raw detector output, missing hold identities,
stopped subscriptions, definite dispatch failure, and receipt-timeout storage
failure. Canonical fixtures now include a numeric PEM type, a quoted path whose
last component is another detected value, and folded authorization/cookie
headers. These cases distinguish the eight observed mutants without changing
production behavior or excluding them.

Focused guard check `mon_BTAEAXGD06K8G9H0`: exit 0; 36 pass, 0 fail.
Diagnostic replay of the same seed `mon_W175MF166GJ8NBRB`: exit 0; 16/16 killed,
0 excluded, 11,799 ms. Evidence:
`mutation/2026-10-23T205702.037Z-security-check-seed1170507593.json`.
This replay proves the original failures are covered. A separate fresh-seed
gate follows; the replay is not described as a fresh random run.

The next fresh seed `330471442` found six further guard gaps (10/16 killed,
exit 1). Its complete failure evidence is
`mutation/2026-10-23T205809.110Z-security-check-seed330471442.json`.
The parent added guards for no-op deletion, stopped payload/timer cleanup,
current durable error replies, receipt-link persistence failure and numeric
SSH key types. No mutant was excluded.

The resulting backend suite passed 39 cases with zero failures
(`mon_GYGPS9WD5RMEH545`). Diagnostic replay `mon_N1Y8EGPRCDA2GBN8` then killed
16/16 for the same seed, exit 0, 11,887 ms. Evidence:
`mutation/2026-10-23T205952.538Z-security-check-seed330471442.json`.
Timer cancellation is explicitly under test: its ordering signal is scheduled
after the due receipt timer, rather than using a delay to guess completion.

At that checkpoint the backend additions totalled 43 new cases: 39 backend cases,
3 Hub cases and 1 real contract. Fifteen are designated mutation guards
(34.88%). Web and Android totals are still pending.

## Resources and remaining gates

Observed free disk stayed 42 GiB. fseventsd RSS after the diagnostic replay was
9,584 KiB. No production process was stopped or replaced.

## Integrated response-boundary repairs

The parent repaired two integration findings: answer receipts now match the
original submission identity, and an unclosed quoted value excludes preceding
prose. `integration-check.md` retains the earlier failing report; `contract.md`
is the reconciled implemented contract.

Focused web/backend checks later reached 86 pass, 0 fail, with typecheck passing.
Further guard work reached 56 backend cases and 48 web cases, both with zero
failures. The final full suite remains the integration gate for those additions.

Real regression tests also exposed incomplete HTTP response handling and
last-durable pending snapshots on storage errors. Web and Android now retain
an unconfirmed locked state instead of treating those responses as a fresh
choice. Android first reproduced two failures, then the repaired final tree
passed `./android/build.sh test` in 2m 44s (`mon_MWS02RN092DXEQDW`, exit 0).
The final JUnit XML contains 81 suites and 567 cases: 566 passed, zero failed,
zero errors, and the existing opt-in live gateway case skipped. The final
debug APK SHA-256 is
`697805303693e496764987e2b7c90711a7b73cddce2afcd4d857aa889ceced49`.
The earlier Android pass and failed regression log remain local evidence;
they are not substituted for this final pass.

## Final fresh mutation gates

All earlier failing artifacts remain in `mutation/`. Where the web runner uses
a seed-based filename, the original failing file was archived before replay.
Diagnostic replays are not called fresh runs.

| Target | Fresh seed | Result | Evidence |
| --- | --- | --- | --- |
| Backend | 366987820 | 16/16 killed; no survivors | `mutation/2026-10-23T224953.188Z-security-check-seed366987820.json` |
| Web | 555454198 | 24/24 killed; no survivors | `mutation/security-web-seed555454198.json` |
| Android | 2455189061069648 | 20/20 killed; no survivors | `mutation/android-security-holds-20261024-064509-seed2455189061069648.txt` |

The backend excludes six proven equivalents, each with an exact mutant ID and
reason in the runner and evidence. The added end-boundary equivalent increments
a local index once beyond the string length; `slice` clamps both versions to
the same endpoint. The Android evidence records compiler-marker and equivalent
branch exclusions. Budgets, sample sizes and unexplained-survivor failures were
not relaxed.

The earlier fresh backend pass at seed 1538573683 remains in the evidence.
After the integrated fixes below, seed 734820971 exposed three additional guard
gaps (13/16 killed). The parent added coverage for overlapping key delimiters,
the memory-only list revision, and a missing source key during a storage-read
failure. The focused backend suite then passed 57 cases; the new fresh seed
366987820 killed 16/16 in 22,018 ms. No new equivalent was excluded.

New-case accounting is conservative and includes new standalone mutation
drivers in the denominator:

| Component | New normal cases | New mutation driver cases | Designated guards | Guard share |
| --- | --- | --- | --- | --- |
| Backend, including Hub, rotation and real contract | 65 | 0 | 33 | 50.8% |
| Web, including decision integration | 50 | 1 | 39 | 76.5% |
| Android | 44 | 1 | 9 | 20.0% |

## Full-suite integration findings

An initial full-suite launch used an incorrectly formed private-list path. The
parent stopped it and retained `full-suite-invalid-environment.log`; it is not
pass evidence. The corrected wrapper verifies that the real list exists,
passes its path into the isolated HOME, and preserves USER and LOGNAME.

The first valid full run passed 2,538 unit cases and failed four. The contract
phase did not run because the unit command failed. The raw local receipt is
`full-suite-failed-integration.log`.

- The security checks identified an unnecessary `deviceId` null fallback
  expression and a literal synthetic device identifier. The already-nullable
  variable now uses shorthand; the same synthetic identifier is assembled at
  runtime. No security rule or allowed-value exception changed.
- An exhausted ordinary session-close recovery had acquired the held-message
  `dispatch_failed` code. Ordinary sends now retain the existing
  `session_close_recovery_exhausted` error; held sends keep the safe code.
- The existing transcript-statistics test extracts `clearMessages` into a
  sandbox. Its context now supplies the new security-render callback and
  asserts that it runs. Its original statistics-reset assertion is unchanged.

The resulting typecheck and focused rotation, statistics, Hub and security
checks passed 255 cases with zero failures. These fixes do not change Android,
the web controller, or the user-facing paths exercised by the QA matrix.

## Real surfaces

`manual-qa.md` records the actual browser/emulator action matrix, captures,
network-failure injection, cross-client behavior and clean shutdown. The parent
fixed the settings hidden-confirmation CSS and mobile touch height found there.
Those CSS edits do not change the mutation targets or Android inputs.

The owned SDK/AVD copy was removed after QA (`QA_TEMP_REMOVED`, exit 0).
The audited source SDK, APK build output and all evidence were preserved.
The final remote fetch still reported dev
`55fd077a29e5084f84123f5c6cd498918d93a984`, matching this feature's base.

## Pre-review full-suite result

`mon_48GSF8FGTDJ0K79W` completed with exit 0. The corrected wrapper explicitly
retained the real private-list path, USER and LOGNAME while isolating HOME.
The receipt is the local `full-suite.log`.

- TypeScript typecheck passed.
- Unit tests: 2,543 passed, zero failed, across 156 files (199.09 seconds).
- Contract tests: 133 passed, zero failed, across 47 files (374.27 seconds).
- The fixed checks passed for all tracked files, every reachable commit/tag/file
  and ref, npm pack inputs, and Android sources. The real private list remained
  enabled. No security rule, list or gate criterion was relaxed.
- The tested staged tree was `3d6207265db66f8d8e6a2c4ba07161e50ea82523`.
  The remote dev base remained
  `55fd077a29e5084f84123f5c6cd498918d93a984`.

The original launch checkout still has its five tracked task-file deletions
and remains behind its remote main. This work did not update or clean it.
Its pre-existing untracked artifacts and tool-owned task records were left alone.

Pending: one independent gate review, one dev integration and normal push,
the final remote SHA, and the final metadata security check after commits.

## First independent gate and correction plan

The gate rejected feature commit `b045bae17237be27ff30575b4eda796dca9a4834`.
The complete report is preserved as `gate-review-b045bae1.md`. Its read-only
review worktree was removed after the report was moved here.

The parent's three regression cases reproduced both defects before production
edits (`gate-regressions-red.log`, monitor `mon_DJQJFW54S9MYNEZC`, exit 1).
The real Hub and isolated Store left one pending input and dispatched it once
during recovery after receipt persistence failed. Both independent-quote cases
also failed on their exact canonical-value assertions.

The correction scope is `Store.acceptMainUser`, its Hub call site, and the
path quote ownership condition in `canonicalSecurityValue`. Acceptance and
receipt linking must share a transaction. Only a path inside the current quoted
unit may use that unit's closing boundary.

Verification planned before the correction: the three red cases must turn
green; run typecheck, focused Hub/backend tests, a fresh backend mutation seed,
and the full gateway suite with the real private list. Check the affected
isolated gateway/browser scenarios and obtain a fresh independent delta review.
Web and Android source/mutation inputs are unchanged, so their existing build,
mutation and surface evidence remains valid. No detector, scanner rule,
exception list, version, release or production changes are needed.

The corrected typecheck and focused Hub/backend/rotation suite passed 196 cases
with zero failures (`mon_7D9WQT809TMCNTF9`, exit 0,
`gate-regressions-green.log`). All three red cases turned green without changing
their assertions. The Hub case uses the actual Store and verifies that pending
inputs, recovery dispatches, restart dispatches and stored user messages are
all absent after the failed receipt write; the explicitly approved values
remain remembered.

The fresh backend mutation seed 1523557096 killed 16/16 with no survivors in
11,938 ms (`mon_77BMBHVXDKCYVM8S`, exit 0). The result is
`mutation/2026-10-23T232640.194Z-security-check-seed1523557096.json`.
The six exact equivalent exclusions are unchanged. The three new regression
cases include two designated mutation guards; accounting above is updated.

`gate-correction-qa.md` and its JSON record the actual SQLite-trigger failure,
web choice, restart, exact-value reuse and successful positive control. Aside
CLI alone covered the affected delta. Provider counts were 0 before approval,
0 after the failed receipt, 0 after restart, then 1/2 for separate value reuse
and 3 after a new successful approval. The stopped fixture had zero pending
marker rows before recovery. All five captures were read by the parent.

Aside confirmed zero owned tabs and exited 0. The gateway fixture printed
`SECURITY_QA_CLEANED` and exited 0. Its temporary HOME was removed, and the
process scan found no remaining process for that HOME. The initial resource
check showed 59% memory free, fseventsd at 12 MiB and 42 GiB disk available.

The corrected full suite passed against staged tree
`679dcb875d55eaf29941c37934eb12c206143bab`
(`mon_XJCT1MP9J1MRDX6S`, exit 0, `gate-corrected-full-suite.log`).
Typecheck passed, followed by 2,546 unit cases (zero failed, 156 files,
199.44 seconds) and 133 contract cases (zero failed, 47 files, 374.15 seconds).
Tracked files, all reachable Git metadata/objects, npm inputs and Android
sources again passed the fixed security checks with the real private list.
The final fetch still found dev at
`55fd077a29e5084f84123f5c6cd498918d93a984`.

## Post-admission exhaustion correction

While the second review audited `ec0067d3`, the parent traced the related
post-admission exhausted-close branch. The existing rotation rig reproduced
another incorrect terminal failure: pending input 1, recovery prompt 1, but
the hold remained failed before and after recovery. The detecting red is
`gate-exhaustion-red.log` (`mon_CGW6TP251DPYG6XF`, exit 1). The second reviewer
independently confirmed this branch and rejected that immutable candidate;
the complete report is preserved as `gate-review-ec0067d3.md`.

The production correction changes only that held branch from dispatch_failed
to dispatch_unknown. Ordinary sends retain session_close_recovery_exhausted.
The regression uses real Hub/Store plus the established deterministic recovery
ticks, then disconnects, restores inventory and reconnects. Its unchanged
expectations now pass: unconfirmed before recovery, one pending input, one
prompt and sent after the exact receipt. No additional approval or replay is
created by the guard.

Typecheck and the focused suite passed 197 cases, zero failures
(`mon_2B270P06AN53S4CX`, exit 0, `gate-exhaustion-green.log`).
The related rotation mutation gate passed a fresh seed 843930964, 16/16,
zero survivors and zero exclusions (`mon_5HZFP1E9MSP8D6RW`, exit 0);
the JSON is `mutation/2026-10-23T234530.176Z-rotation-recovery-seed843930964.json`.

The required next checks are the full gateway suite and security gates on this
new source, followed by a fresh independent delta review. Backend canonical
mutation targets/guards, web and Android inputs are unchanged from their
passing runs. The existing real unconfirmed-state UI QA remains applicable:
this delta changes the backend classification, not the client contract or
rendering. The regression now proves that this specific admitted-input path
produces that state and later converges through its receipt.

The final source tree `399a17719d687af4c4b9ee8f82981c48a79f2321`
passed `bun run test:all` (`mon_7HRXXX9K45NRJ1P8`, exit 0,
`gate-final-full-suite.log`): typecheck, 2,547 unit cases (zero failures,
156 files, 196.97 seconds) and 133 contract cases (zero failures, 47 files,
373.93 seconds). All fixed tracked-file, reachable-Git and npm/APK-source
security gates passed with the real private list. This supersedes the earlier
full-suite results for the final Hub classification.

## Final independent approval

The fresh final reviewer approved
`a5dcb4613aab1e552f794c59aec35a5b0132a779` with high confidence and no
blockers (`st_01a16b35`). Its complete report is
`gate-review-a5dcb461.md`. The earlier two REJECT reports remain unchanged.
The last review confirmed the one-line classification, real recovery
regression, receipt convergence and unchanged ordinary/pre-admission behavior.
Its same-tree comparison found only this ledger's eight result lines between
the tested source and candidate.

The final feature commit/ref security scan also passed all 20 cases
(`mon_HXZ2KAX9FTYF2ARW`, exit 0, `gate-final-security-commit.log`).
Delivery adds only this approval report and documentation/status records.
No additional runtime changes or unrelated style refactor follows approval.
The delivery receipt will record the single dev merge and matching remote SHA
after the final metadata scan. Production and release operations remain outside
this work.
