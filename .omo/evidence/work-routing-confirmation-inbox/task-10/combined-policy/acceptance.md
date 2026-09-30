# Task 10 combined-policy acceptance

## Scope

The acceptance tree combines requester-preserving transport `440db74`, Android
live coverage `a38f335`, the user-policy amendment `d03e98b`, and proven-idle
retirement `33b5da8` / strict todo status validation `4cf4fbf`.

The latest user instruction forbids replacing an active or uncertain parent,
including an explicit rotation request while owned work remains. The original
rotation scenario was therefore changed to assert active-main deferral and
successful rotation of a separate, positively idle conversation. Worker identity,
ordered followups, gateway restart, stale-completion rejection, explicit approval
receipts, and exactly-once effects remain asserted.

The older ambiguous-input scenario now proves that rotation neither replaces the
parent nor implicitly cancels the uncertain intent. Template and skill inputs
continue through that same parent, with their native identity consumed once.

## Evidence and checks

| Surface | Command or action | Result | Evidence |
| --- | --- | --- | --- |
| TypeScript | `bun run typecheck` | Exit 0 | Parent monitor `mon_V97JZBT54A9TBR7A` / `bash_121` |
| Backend bundle | `bun build --target bun src/main.ts --outfile .omo/evidence/work-routing-confirmation-inbox/task-10/combined-policy/gateway.js` | 17 modules; exit 0 | Same monitor; local bundle |
| Actual native HTTP/WebSocket flow | `ZGW_OMO_BIN=<Task7 5.0.1 candidate> ZGW_TEST_EVIDENCE_DIR=<combined-policy/final-runs> bun test test/e2e/work-inbox.test.ts` | 20 pass, 0 fail, no skipped test | Same monitor; `final-runs/` |
| Android API/socket/native flow | `./android/build.sh test-live` | `TASK10_ANDROID_SCENARIOS_EXECUTED=7 SKIPPED=0`; `BUILD SUCCESSFUL in 16s`; chain exit 0 | Same monitor; Android live JUnit and fixture archives |
| Transport boundaries | `bun test test/contract/bridge-continuity.contract.test.ts` | 11 pass, 0 fail | `../large-frame-fix/verification.md` and its retained runs |
| Unit regressions | `bun test test/unit` | 313 pass, 0 fail; 1691 assertions | `../large-frame-fix/verification.md` |
| Diff hygiene | `git diff --check` | Exit 0 | Parent freeze check |

The final native CAS scenario returned one 200 and one 409 for the same decision
revision. The ambiguous-input trace recorded `legacyReplayed:false`,
`explicitRotation:"deferred"`, and two transformed-input runs.

## Large-history correction

The first transport implementation incorrectly treated a valid native frame as
an 8 MiB backlog. The current live parent's message entries alone serialized to
11,610,312 bytes, while native `get_entries` returns full history unless `since`
is supplied. Several ownership checks legitimately request full history.

A deterministic red test reproduced `gateway_upstream_frame_overflow`. The
corrected bridge distinguishes one active protocol frame from later queued
frames and retains the existing bounds for queued backlog and private UI.
A 12,606,321-byte history response crossed 1539 Unix writes without changing the
requester epoch or losing its pending private UI; two replies produced one
response command at the deterministic Unix peer, not a native engine receipt.
The separate actual-native replay contract proves that receipt. One accepted
9 MiB client command also completed. Genuine queued
overload still fails explicitly. This is not a raised history-size threshold.

The parent reran the complete native acceptance and Android live chain after
that correction, rather than relying on the earlier passing small-history run.

## Cleanup and limits

The final native fixtures reported `removed:true`; the transport worker's final
ownership audit found zero owned processes and temporary roots. Evidence and
source changes remain preserved.

The language-server adapter could not resolve its executable; clean repository
TypeScript checks supplied compiler diagnostics instead. No native/vendor,
production pin, authentication, model selection, or live parent was changed.

Independent combined-policy gate `st_01a0f41c` approved `10236fa` with high
confidence and no blockers. It freshly passed 313 units, 11 transport contracts,
both Task10 E2Es, compiler and build checks, and verified the final full native
and Android artifacts. Task 10 is complete. This does not authorize Task 11
release artifacts or a live native-host cutover.
