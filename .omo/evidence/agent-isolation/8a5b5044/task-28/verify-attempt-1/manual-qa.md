# Todo 28 verify attempt 1: manualQa matrix

Final bytes: gates/final-bytes.json (11/11 sha256 equal in the worktree and in scratch copy `a`). Surfaces: the real gateway code (Store, DecisionService, agentToolHttp behind appPortGate) in the test-only fixture on 127.0.0.1, the shipped GatewayApi (OkHttp) and the shipped Compose ToolGrantManage sheet under Robolectric, Gradle in the android build container. No phone, no adb, no production gateway route.

## surfaceEvidence

| id | criterion | surface | exact invocation | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 | Acceptance: 51st grant shown and revoked once on real Gateway/Compose; QA-T28-H | fixture gateway + GatewayApi + Compose (ToolGrantPagesLiveTest.theFiftyFirstGrantIsShownAndRevokedOnce) | in copy `a`: `perl -e 'alarm shift; exec @ARGV' 7000 env -u ZIGMINI_HOME -u ZGW_HOME bun ~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/heavy-dev/host/heavy-slot.ts run android -- bash -c "exec env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 PI_SESSION_FILE ZGW_HEAVY_SLOT ZIGMINI_HOME=<tmp> ZGW_HOME=<tmp> bun test/fixtures/agent-tool-grant-pages-live.ts <ev>/g1-android-test -- bash android/build.sh test"` | PASS | A1, A2, A3, A4 |
| S2 | QA command `./android/build.sh test` on final bytes | Gradle `:core:test :app:testDebugUnitTest :app:assembleDebug` | same as S1 | PASS (exit 0, 53/53 tasks executed, 843 tests, 0 failures, 1 existing skip; live 8/8 not skipped) | A1, A2 |
| S3 | QA-T28-F network failure: failure only, no active grant, no "No active access" | Compose screenshot | S1 run, aNetworkFailureShowsTheFailureAndNoActiveGrant | PASS | A2, A4 |
| S4 | QA-T28-F device permission ended (401) is a failure | Compose screenshot | S1 run, anEndedDevicePermissionIsAFailureNotNoAccess | PASS | A2, A4 |
| S5 | QA-T28-F already revoked: "No active access", other registration not offered | Compose screenshot | S1 run, anAlreadyRevokedGrantShowsNoActiveAccess | PASS | A2, A4 |
| S6 | QA-T28-F cursor_stale between pages | fixture 409 cursor_stale + Compose | S1 run, aStaleCursorDropsTheMixedPagesAndReadsTheNewState | PASS | A2 |
| S7 | real load path passes the cursor (Gateway.kt cursor -> AppModel -> Screens) | GatewayApi audit on fixture; AppModelTest | S1 run, theLookupFollowsOnlyTheCursorOfItsOwnPreviousPage, AppModelTest.toolAccessIsListedAndRevokedThroughTheGatewayAtTheShownRevision | PASS | A2 |
| S8 | main-only chat scope and old-gateway unavailable display kept | Compose (AgentToolMigrationScreenTest 6/6 incl. web-only card) + code review | S1 run | PASS | A2, A9 |
| S9 | positive reuse: allow answered by reusing an existing grant (same incarnation) is found and revoked | probe fixture route /fixture/reuse (real answer route) + Compose | in copy `b`: same launcher, `... bun test/fixtures/agent-tool-grant-pages-live.ts <ev>/p1-probe-reuse -- bash android/build.sh app-test dev.zigmini.app.ToolGrantPagesLiveTest` | PASS (probeReuseSameIncarnation) | A5, A6, A7 |
| S10 | tsc on final bytes | `bun run typecheck` (tsc --noEmit) in copy `a` (node_modules: APFS clone of an identical-lockfile install, no network) | `perl -e 'alarm shift; exec @ARGV' 7000 env -u ZIGMINI_HOME -u ZGW_HOME bun .../heavy-slot.ts run test -- env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG PI_SESSION_FILE bun run typecheck` | PASS (exit 0) | A8 |
| S11 | fixture is test-only, home-safe, cleans up | CLI | `grep -rn agent-tool-grant-pages-live` (excluding .omo); `env -i HOME=<scratch fake home> ... bun test/fixtures/agent-tool-grant-pages-live.ts <ev>/probe-fixture-home` (no ZIGMINI_HOME/ZGW_HOME); `ls ~/.zigmini` top level before/after; `ls $TMPDIR`; `pgrep` | PASS | A10, A9 |
| S12 | plan: mutation on the changed source, fresh seed, 0 survivors in todo-28 regions | Gradle -PzgwMutation, in-house bytecode mutator | in copy `a`: `perl -e 'alarm shift; exec @ARGV' 7000 env -u ZIGMINI_HOME -u ZGW_HOME bun ./heavy-slot.ts run mutation -- bash -c "exec env -i ... ZGW_HEAVY_SLOT ZGW_MUTANTS=all ZGW_MUTATION_EVIDENCE_DIR=<ev>/m1-mutation bash android/build.sh mutation '' dev.zigmini.app.AgentToolPermissionMutationTest"` | PASS (seed 1910833649796795; ToolLookupMutator 41/41 killed, 19 excluded by tool rules; ToolAnswerMutator 50/50; 0 survivors) | A13 |
| S13 | B-t28-3 is pre-existing | Gradle -PzgwMutation on pristine 474dcca5 | in copy `p`: same launcher, `bash android/build.sh mutation 1907890818400124 dev.zigmini.app.ManualMutationTest` | CONFIRMED pre-existing (exit 1, same survivor `manualResultOf$default@ARETURN#0:returnNull`) | A14 |
| S14 | no private strings or secrets in the change and its evidence | `~/.bun/bin/zigmini scan <copy a> --scope tracked`, temporary GIT_INDEX_FILE = read-tree HEAD + 11 files + task-28 evidence | `GIT_INDEX_FILE=<tmp> env -u ZIGMINI_HOME -u ZGW_HOME ~/.bun/bin/zigmini scan <copy a> --scope tracked` | see A15 (final scan result recorded there) | A15 |
| S15 | cleanup | ps / docker ps / ls $TMPDIR / heavy-slots | `docker ps -q --filter label=zigmini.android.build`; `ls $TMPDIR`; `pgrep -f agent-tool-grant-pages-live`; scratch root removal | PASS (0 containers, 0 temp roots, 0 processes) | A9, A12 |

## adversarialCases

| id | criterion | adversarial class | expected behavior | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| X1 | QA-T28-A | another agent's cursor | gateway refuses agent-b's cursor for agent-a (400 cursor_invalid); the app never sends a foreign cursor | PASS | A2 (aCursorOfAnotherAgentIsRefused, theLookupFollowsOnlyTheCursorOfItsOwnPreviousPage) |
| X2 | QA-T28-A | another decision's cursor | the lookup keeps no cursor between cards: `cursor` is local to one read, starts at null | PASS (code: Protocol.kt readToolGrant; live: GETs [null, page-1 nextCursor]) | A2, A9 |
| X3 | QA-T28-A | same tool name, other registration | other registration's grant on page 1 is never shown or revoked | PASS | A2 (theFiftyFirstGrantIsShownAndRevokedOnce, anAlreadyRevokedGrantShowsNoActiveAccess), A3 |
| X4 | QA-T28-A | same tool name, other scope | a grant with the same ToolKey and another scope is never the card's grant | PASS (core aGrantOfAnotherRegistrationScopeOrAgentIsNeverTheCardsGrant, guard theLookupTakesOnlyTheCardsExactGrant) | A2 |
| X5 | QA-T28-A | duplicate revoke (double tap / stale handler) | one POST per shown grant; never automatic | PASS (live aDoubleTapSendsOneRevoke, screen aDoubleTapOnRevokeSendsOneRequest; interleaving argument notes.md section 3) | A2, A9 |
| X6 | QA-T28-F | cursor_stale mid-paging, mixed pages | pages read before the stale reply are dropped; fresh read from page 1 | PASS | A2 |
| X7 | QA-T28-F | network failure | failure line only; 0 revoke POSTs reached the gateway | PASS | A2, A4 |
| X8 | QA-T28-F | expired device permission (401) | never "No active access" | PASS | A2, A4 |
| X9 | QA-T28-F | already revoked grant | "No active access", nothing offered | PASS | A2, A4 |
| X10 | QA-T28-H | 51st grant alone on the last page | found on page 2 | PASS | A2, A3 |
| X11 | QA-T28-A / H-P01 "grant identity" | reused-grant match picks the wrong grant (same agent, ToolKey and scope, other lifecycle incarnation after an agent restore) | the card's grant is the one the gateway reused (current incarnation and authority epoch); the revoke goes to it | FAIL: the sheet showed the incarnation-1 grant (dead after the restore) and the one POST revoked it; the gateway-reused incarnation-2 grant stayed active (V-t28-1) | A5, A6, A7, A11 |
| X12 | QA-T28-A | reused-grant match on another scope | no match | PASS (scope compared; core + guard) | A2 |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| A1 | log | gate g1 Gradle log, stderr, exit | verify-attempt-1/g1-android-test/g1.log, g1.stderr.log, exit.txt |
| A2 | junit | ToolGrantPagesLiveTest, AgentToolPermissionGuardTest, AgentToolMigrationScreenTest, AppModelTest, core AgentToolPermissionTest (JDK versions redacted) | verify-attempt-1/g1-android-test/junit/ |
| A3 | fixture log | fixture self check + last audit of g1 | verify-attempt-1/g1-android-test/fixture-*.json |
| A4 | screenshots | live 51st grant/revoked, already revoked, device denied, network failure, tool-only sheet | verify-attempt-1/g1-android-test/screens/ |
| A5 | log + junit | probe run P1 (10 tests, 1 failure = probeReuseAfterAgentRestore), PROBE_* lines in system-out | verify-attempt-1/p1-probe-reuse/p1.log, junit/TEST-dev.zigmini.app.ToolGrantPagesLiveTest.xml |
| A6 | screenshots | probe sheets (reuse-same, reuse-restore) | verify-attempt-1/p1-probe-reuse/screens/ |
| A7 | probe source | diff of the scratch probe vs final bytes; applier script | verify-attempt-1/probes/probe-reuse.diff.txt, apply-probe.ts.txt |
| A8 | log | tsc | verify-attempt-1/g3-tsc.log |
| A9 | notes | code review, interleaving argument, fixture checks | verify-attempt-1/notes.md |
| A10 | log | fixture under fake home: run log, fake home listing, ~/.zigmini top level before/after | verify-attempt-1/probe-fixture-home/ |
| A11 | curl transcript | real gateway state for both reuse cases over loopback (`curl -si -X POST .../fixture/reuse`) | verify-attempt-1/probe-reuse-host/curl.log |
| A12 | log | disk and fseventsd before/after each heavy command | verify-attempt-1/resources.log |
| A13 | mutation log | M1 mutator record, Gradle log, JUnit | verify-attempt-1/m1-mutation/ |
| A14 | mutation log | M2 pristine replay record, Gradle log, JUnit | verify-attempt-1/m2-manual-replay-pristine/ |
| A15 | scan log | preliminary scan, canary check (temporary index is scanned), final scan | verify-attempt-1/scan/ |
