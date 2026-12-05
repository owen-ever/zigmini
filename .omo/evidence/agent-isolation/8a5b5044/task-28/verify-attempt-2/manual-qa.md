# Todo 28 attempt 2: independent verifier manual QA (manualQa matrix)

All runs: scratch copies under ~/Developer/zigmini-gateway-wt/t28-verify2-root (see notes.md), clean env `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 PI_SESSION_FILE` (+ ZGW_HEAVY_SLOT and, for fixture runs, ZIGMINI_HOME/ZGW_HOME in a fresh `$TMPDIR/t28v2-home-*`), heavy commands through `perl -e 'alarm shift; exec @ARGV' <s> env -u ZIGMINI_HOME -u ZGW_HOME bun ~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/heavy-dev/host/heavy-slot.ts run <kind> -- <command>` via probes/run-heavy.sh.txt (which also logs disk and fseventsd to resources.log before/after).
Live surface = test/fixtures/agent-tool-grant-pages-live.ts (real Store, DecisionService, owner routes behind the real app-port device gate, 127.0.0.1 free port, owned temp root) + shipped GatewayApi + Compose sheet (Robolectric) inside the Android Gradle container; HTTP traffic is recorded by the fixture audit (method, path, cursor, status).

## surfaceEvidence

| id | criterion | surface | exact invocation | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| S1 | QA command on final bytes; Acceptance (51st grant shown/revoked once); QA-T28-H | Gradle `:core:test :app:testDebugUnitTest :app:assembleDebug` + live fixture | copy `a`: `run-heavy.sh g1-android-test android <a> 1750 -- env -i ... bun test/fixtures/agent-tool-grant-pages-live.ts <ev>/g1-android-test -- bash android/build.sh test` | PASS: exit 0, BUILD SUCCESSFUL, 53/53 tasks executed; core 203 tests (1 existing skip) + app 644, 0 failures; ToolGrantPagesLiveTest 10/10, 0 skipped; guard 13/13; core AgentToolPermissionTest 31/31 | R1, R2, R3, R4 |
| S2 | V-t28-1 fixed: committed restore test on the real surface | same as S1 (ToolGrantPagesLiveTest.afterARestoreTheCardTakesOnlyTheGrantOfTheCurrentIncarnation, aReusedGrantOfTheSameIncarnationIsTheCardsGrant) | S1 + copy `b` rerun (S4) | PASS on final bytes: one revoke POST to the gateway-reused grant B, older grant untouched; screenshot shows Revoke access on the card | R2, R4, R8 |
| S3 | V-t28-1 fail-first on the attempt-1 bytes | copy `f` (Protocol.kt = attempt-1 bytes 5a5b9b1f...) + probes, live fixture | `run-heavy.sh p2-probes-attempt1-bytes android <f> 1750 -- env -i ... bun <fixture> <ev>/p2... -- bash android/build.sh app-test 'dev.zigmini.app.ToolGrantPages*'` | PASS (fails as required): restore test FAIL (revoke POST to the older-incarnation grant), same-incarnation test PASS; probe split FAIL (posts [OLD]), probe restore+grant FAIL (posts [OLD]) | R5 |
| S4 | V-t28-1 on final bytes incl. split pages and verifier probes | copy `b` (final + probes), live fixture | `run-heavy.sh p1-probes-final android <b> 7000 -- env -i ... bun <fixture> <ev>/p1-probes-final -- bash android/build.sh app-test 'dev.zigmini.app.ToolGrantPages*'` | PASS: 19 tests, 0 failures (live 10/10, probe 6/6, unit probe 3/3) | R6, R7, R8 |
| S5 | gateway reuse rule mirrored (tool-permissions.ts:653-658), real data shape | fixture HTTP smoke (Bun fetch to 127.0.0.1) | copy `b`: `env -i ... bun test/fixtures/agent-tool-grant-pages-live.ts <ev>/s0-smoke -- bun probes/smoke.ts` | PASS: split -> reused = B (page 2, incarnation 2), old on page 1 (incarnation 1, active); restore-only advances lifecycle only (policyRevision unchanged); revoke-all -> authorityEpoch 2, 51 grants revoked, owner grant G reused by the card | R9 |
| S6 | mutation, fresh seed, todo-28 regions | Gradle -PzgwMutation, all mutants of AgentToolPermissionMutationTest | copy `a`: `run-heavy.sh m1-mutation mutation <a> 1750 -- env -i ... ZGW_MUTANTS=all ZGW_MUTATION_EVIDENCE_DIR=<ev>/m1-mutation bash android/build.sh mutation '' dev.zigmini.app.AgentToolPermissionMutationTest` | PASS: exit 0, seed 1914402137120130, 188 killed, 0 survived; ToolLookupMutator 63 mutants, 19 excluded by the tool's rules, 44/44 killed incl. readToolGrant@IF_ICMPNE#0/#1 (the two new comparisons) and IFNULL#4 (the policy-null check) | R10 |
| S7 | sentinel Watch 13 kills dropping either comparison | Gradle app-test of AgentToolPermissionGuardTest on manual mutants | copies `ma`/`mb`: `run-heavy.sh m2a-drop-incarnation|m2b-drop-authority-epoch android <ma|mb> 7000 -- env -i ... bash android/build.sh app-test 'dev.zigmini.app.AgentToolPermissionGuardTest'` | PASS: each exit 1 with exactly 1 of 13 failing: theReusedGrantIsOnlyOfTheCurrentIncarnationAndEpoch | R11, R12, R13 |
| S8 | tsc on final bytes | `bun run typecheck` | copy `a`: `run-heavy.sh g3-tsc test <a> 1750 -- env -i ... bun run typecheck` | PASS: exit 0 | R14 |
| S9 | B-t28-3 pre-existing | Gradle -PzgwMutation ManualMutationTest on pristine 474dcca5 | copy `p` (0 changes): `run-heavy.sh m3-manual-replay-pristine mutation <p> 1750 -- env -i ... bash android/build.sh mutation 1912883953386024 dev.zigmini.app.ManualMutationTest` | PASS (reproduced): exit 1, `manualResultOf$default@IFEQ#0:negate SURVIVED`, same seed line `mutants=74 excluded=11 candidates=63 chosen=20` as the executor; Manual.kt and ManualMutationTest.kt have 0 diff lines vs 474dcca5 | R15 |
| S10 | nothing weakened / sentinel ratio | junit name comparison vs attempt-1 verifier junit; diff of @Test vs base | file comparison (notes.md section 4) | PASS: every attempt-1 test case of the 5 touched classes still exists; exactly 4 new (core 1, guard 1, live 2); 32 new cases, 7 guard sentinels = 21.9% >= ceil(6.4) = 7 | R3, R16 |
| S11 | secret scan | `~/.bun/bin/zigmini scan <a> --scope tracked`, temporary GIT_INDEX_FILE | see scan/ | see scan/README.md (result recorded there and in verify-attempt-2.json) | R17 |

## adversarialCases

| id | criterion | adversarial class | expected behavior | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| A1 | V-t28-1 / QA-T28-A | pages split across the match: dead older-incarnation grant on page 1, reused grant B on page 2, double tap | card shows B, exactly one revoke POST to B, older grant untouched | PASS final (posts [B]); FAIL on attempt-1 bytes (posts [OLD]) as required | R5, R6, R8 |
| A2 | QA-T28-A, own-grant rule unchanged | own grant from an older incarnation (target card, restore, then another card's grant B of the same tool/scope at incarnation 2) | own grant wins (decision id); one POST to the own grant; B untouched | PASS (posts [OWN], B active) on both byte sets; note V2-t28-3 | R5, R6, R8 |
| A3 | QA-T28-F/A | stale cursor during a restore: restore + new grant between page 1 and page 2 | 409 cursor_stale, mixed pages dropped, fresh read from page 1, card takes the current-incarnation grant | PASS final: GETs [null:200, c:409, null:200, c:200], posts [B]; attempt-1 bytes posts [OLD] | R5, R6 |
| A4 | QA-T28-F | restore only between pages (no revision change, so no stale) | no mixed-incarnation wrong match of a live grant; at most one POST | PASS: GETs [null:200, c:200]; card shows the pre-restore reused grant (page-1 snapshot); no live grant exists after a restore without a new allow, so no live access is left behind; one POST | R6; V2-t28-3 |
| A5 | judge item 1 (authority epoch change without a restore) | revoke-all (authority epoch 1 -> 2), owner grant G, card C reused G | card shows G, one POST to G; no false "no grant" after the epoch change | PASS (policy authorityEpoch 2, posts [G]) | R6, R8, R9 |
| A6 | judge item 2 | another agent with matching epochs (synthetic page carrying agent-b grants, incl. one whose origin decision is the card's) | never the card's grant | PASS: NoGrant for both | R6 |
| A7 | judge item 2 | older-gateway page without policy | no wrong match; own grant still found; mixing with a page that has policy fails (cursor_stale), never NoGrant | PASS for wrong-match/own/mixed; a policy-less page with only a reused grant concludes NoGrant(0) (V2-t28-2, unreachable: every gateway version with the list sends policy, probe A9) | R6 |
| A8 | judge item 2 | duplicate revoke | one POST per shown grant even on double tap | PASS: double tap in A1/A2/A3/A5 each produced exactly one POST; committed aDoubleTapSendsOneRevoke PASS | R2, R6 |
| A9 | judge item 2 | real list shape | every real page carries policy (lifecycle >= 1, authority >= 1) and every grant carries incarnation/authorityEpoch >= 1 | PASS | R6 |
| A10 | attempt-1 claims | cursor of another agent, network failure, ended device permission, already revoked, 51st grant, own cursor only | unchanged behavior | PASS (live 10/10 on final bytes) | R2, R4 |
| A11 | judge item 3 | mutant survives a weakened sentinel | negating either comparison, negating the policy-null check, dropping either comparison are all killed | PASS | R10, R11, R12 |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| R1 | log | android test gate log (+ stderr, exit) | g1-android-test/g1-android-test.log |
| R2 | junit | gate junit of the 5 touched classes | g1-android-test/junit/ |
| R3 | text | gate junit totals | g1-android-test/junit-summary.txt |
| R4 | png | gate screenshots (51st grant, revoked, failure, device denied, already revoked, reuse same/restore) | g1-android-test/screens/ |
| R5 | junit+summary | fail-first probes on attempt-1 bytes | p2-probes-attempt1-bytes/summary.txt, junit/, fixture-*.json |
| R6 | junit+summary | probes on final bytes | p1-probes-final/summary.txt, junit/, fixture-*.json |
| R7 | log | final probe run log | p1-probes-final/p1-probes-final.log |
| R8 | png | probe screenshots (split, own-old, epoch, reuse restore/same) | p1-probes-final/screens/ |
| R9 | log | fixture HTTP smoke of the probe worlds | s0-smoke/smoke.log |
| R10 | text | mutation record seed 1914402137120130 | m1-mutation/android-agent-tool-permissions-20261204-201315-seed1914402137120130.txt |
| R11 | junit+summary | drop-incarnation mutant guard run | m2a-drop-incarnation/summary.txt |
| R12 | junit+summary | drop-authority-epoch mutant guard run | m2b-drop-authority-epoch/summary.txt |
| R13 | diff | the two manual mutants | m2-manual-mutants/ |
| R14 | log | tsc exit 0 | g3-tsc/exit.txt, g3-tsc/g3-tsc.stderr.log |
| R15 | text | B-t28-3 replay on pristine base | m3-manual-replay-pristine/android-manual-20261204-203313-seed1912883953386024.txt |
| R16 | text | probe sources and fixture probe routes (.txt) | probes/ |
| R17 | log | scan logs | scan/ |
| R18 | log | disk and fseventsd before/after each heavy command | resources.log |

## Cleanup

See notes.md section 8.
