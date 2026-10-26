# Notification repair integration plan

- Date: 2026-10-26 KST.
- Authority: work commands 5 and 6 plus the original inbox answer permitting
  dev integration after the security condition is satisfied.
- Existing repair commits: `ff7f4dcb`, `5b400a46`. Preserve both.
- Fetched dev: `df09d999ba964479b83688186ac9b78154dc9587`.
- Work only in `~/Developer/zigmini-notification-repair-2d405bc1`.

## Scope and completion

Integrate the existing notification repair without duplicating implementation.
Preserve diagrams, security confirmation and exact-value consent (203/204),
canonical security scope (205), current documentation and the concurrent UI
repair's 185/199 changes when delivered.

Completion requires passing checks on the combined tree, independent review,
normal dev merge/push, matching remote dev and verified tree, and owned-resource
cleanup. No version change, main/PR/release, CI dispatch, production operation,
engine replacement or phone installation is authorized.

## Security condition

Command 5 replaces the former wait for every historical PR finding to disappear.
Use the merged canonical scanner. Exclude only exact historical PR 1-19 head
and merge roots; retain all current branches, tags, HEAD, newer PRs and objects
reachable from retained roots even if old PRs also reach them.

Keep the original failed mirror and 14,922 findings as historical evidence.
Do not rewrite history, delete refs, relax detectors/allow entries or manufacture
an integration-clearance file. The obsolete owned clearance-file watch was
stopped. Inspect and scan the real current refs and proposed candidate.

## Dependency plan

1. A mass-ulw audit runs security, Android overlap and backend recovery lanes
   in parallel. A dependent verifier checks their cited sources and the minimum
   check matrix. Reports remain in `.cache/resume-command5/`.
2. The parent resolves the combined tree and document conflicts. The dry
   merge-tree preview reports conflicts only in `CHANGELOG.md` and
   `docs/patch-notes-next.md`. Automatic source merges still need review.
3. The parent runs the checks below, then one independent combined gate review.
   A finding changes only the affected check scope.
4. Before any dev write, fetch again. If UI has not delivered its final SHA,
   report readiness to main so writes can be serialized. Do not wait for UI
   merely to prepare or check the local candidate. If dev moves, inspect its
   delta and validate the affected combined tree before the final merge/push.

## Checks fixed before integration

All runs use shared heavy slots with `ZIGMINI_HOME` and `ZGW_HOME` unset on slot
entry. Keep actual HOME, USER and LOGNAME and the documented private-list path
inside isolated test environments. Never print list values. Maximum concurrent
heavy commands: two overall, Android one, mutation one.

| Gate | Input and command | Pass criterion | Evidence and cleanup |
| --- | --- | --- | --- |
| Gateway | Combined candidate; `bun run heavy test -- ... bun run test:all` with the existing isolated environment and pinned native test executable | Typecheck, unit and contract commands exit 0, including notification/auth/recovery and tracked-file security | Record exact candidate and exit/counts. Reap only owned fixture processes and temporary roots. |
| Android | Combined candidate; `bun run heavy android -- ./android/build.sh test` | Core/app tests and debug APK build exit 0; explain existing separate live-test skip | Record XML totals and new APK/source hashes. Build script owns container/lock cleanup. |
| Mutation | Combined changed targets through existing `bun run test:mutation` filters, fixed by the audit before launch | Fresh seed, bounded count/time, no unexplained survivors | Retain seed, mutants and failures. Reuse unchanged upstream-target evidence. Remove owned mutation temp roots. |
| Actual app | New combined APK on an owned emulator using existing `test/fixtures/notification-settings-ui.ts`; native gateway/bridge and synthetic provider/history | Both modes save, settings reopen and restart retain state, web sync works, history opens/model requests remain zero, choices only in Manual settings | Parent inspects normal and 320dp/150% captures. Preserve Manual/security buttons and diagram navigation. Stop emulator, isolated ADB, fixture tree and temporary SDK/AVD. |
| Canonical security | Every proposed tracked source/doc/evidence file and actual retained refs/candidate through `test/unit/private-strings.test.ts` using scope 205; only generated APK/PNG artifacts through `scripts/secret-scan.ts --pack` | Zero findings on the canonical current scope; scanner inputs include the actual account/private list | Record scope roots/OIDs and candidate SHA without private values. Preserve original failed historical evidence. |
| Independent review | Combined diff, current tests, new actual captures and canonical security receipts | No blocking goal/constraint findings | Reviewer does not change implementation. Parent reads the verdict and cleans owned review resources. |
| Delivery | Refetch origin/dev, inspect changes, normal merge and push | Remote dev equals delivered commit; delivered tree equals verified tree | Report dev delivery separately from production. Keep commits, APK, captures and receipts. |

Existing fail-before/pass-after native evidence and prior seed receipts remain
valid evidence for the original defect. They are not presented as checks of a
different combined tree. New checks target the integration input rather than
repeating the original investigation.

Pre-run resource observation: 54 GiB free; fseventsd about 10 MiB RSS and idle.
No resource problem was observed that requires stopping unrelated processes.

## Audit resolution before execution

The four-node audit completed. Parent inspection confirmed the two document
conflicts and the canonical scope policy. The audit's suggested extra
`notification-test` and `screens` commands are redundant when the full Android
test command already produces those results/captures; do not run them again.
The verifier's suggestion of a phone connection is outside authorization and
is rejected. Use only a newly owned emulator for the actual APK check.

The existing mutation runner accepts filename-substring filters. Run
`bun run test:mutation notification-server security-check` with no fixed seed,
file limit 300 seconds and total limit 600 seconds. These cover the changed
notification reader and its newly combined security dispatch boundary. Reuse
upstream receipts for unchanged targets instead of rerunning every mutator.

Use a new full-origin mirror at
`~/Developer/zigmini-notification-history-2d405bc1.git`. Fetch the local candidate
as an additional proposed branch into that mirror without modifying old failed
mirrors. Record remote inventory and `gitObjectScope` before the canonical
object test. Every later source or evidence commit must also be included.

The parent has read `android/build.sh` slot behavior and mutation-run's filter
and time limits. Concrete run forms after the combined tree exists:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i \
  HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" PATH="$PATH" TMPDIR="$TMPDIR" \
  ZIGMINI_PRIVATE_STRINGS="$HOME/.zigmini-release/private-strings" \
  ZGW_OMO_BIN="$HOME/.zigmini/omo/5.1.35-zgw.8/node_modules/.bin/omo" \
  ZGW_PRIVATE_SCAN_GIT_DIR="$HOME/Developer/zigmini-notification-history-2d405bc1.git" \
  bun run test:all

env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test

env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- env -i \
  HOME="$HOME" USER="$USER" LOGNAME="$LOGNAME" PATH="$PATH" TMPDIR="$TMPDIR" \
  ZIGMINI_PRIVATE_STRINGS="$HOME/.zigmini-release/private-strings" \
  ZGW_MUTATION_FILE_S=300 ZGW_MUTATION_TOTAL_S=600 \
  bun run test:mutation notification-server security-check
```

If an existing explicit private-list environment path is configured, use that
path instead of the documented default without reading or publishing its values.
The full suite covers the native notification contract; no duplicate standalone
contract run is planned. Scanner-only checks after final evidence commits cover
changed input without repeating the unchanged behavioral suite.

## Delivered UI delta and affected checks

Command 8 confirms actual remote dev
`2daf3218506bf33146653e5d3bc8d58bacc51b5f`, tree
`c1621d0892814c430c415201e45f14cab7c29250`.
The preceding combined notification tree passed typecheck, 2,618 unit cases,
152 contracts, corrected Android build/tests and both fresh mutation samples.
It was preserved as `70a6e8f5` before merging the delivered UI change.

The delivered delta changes the Android header sizing/ellipsis, debug fixture
and header tests; web message gutter and its guards; and documentation/evidence.
Backend source, native notification fixture and contracts do not change.

Before the final run, prove that identity with Git diffs against `70a6e8f5`.
Reuse its gateway contract and notification/security mutation receipts only
for unchanged modules and inputs. Do not repeat the 152-contract run merely
because documentation or the unrelated header changed.

Run typecheck plus the affected web guards on the final combined source:

```sh
bun run typecheck
bun test test/unit/chat-overflow-web.test.ts \
  test/unit/diagram-web.test.ts test/unit/notification-web.test.ts
```

Run the full Android test/build command once more because the compiled header,
debug manifest and test input changed. This also validates the actual
`AppVersionTest` scroll correction with the final UI combination.
Capture actual notification interactions only from the final combined APK.
Repeat canonical tracked-file and retained-object checks for the new proposed
commit/evidence and refreshed real remote refs. Reuse UI's unchanged web
captures and header mutation receipts only after checking byte identity.

The earlier actual-app fixture and emulator were stopped normally before this
delta: fixture `NOTIFICATION_UI_CLEAN`, emulator exit 0. No capture from that
unfinished pre-UI run is claimed as final QA.
