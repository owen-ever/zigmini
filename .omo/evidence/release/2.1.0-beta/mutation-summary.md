# 2.1.0-beta release mutation run

- Command: `env -i ... bun run heavy mutation -- bun run test:mutation` on release branch `release/2.1.0-beta` at `e26175fc` (docs-only on top of the tested release commit `a325d1a8`; `zigmini merge-check` verdict docs_only).
- Result: exit 1, `MUTATION_RUN files=292 passed=290 failed=2 timedOut=0 notRun=0 seconds=2809`.
- Failures (both recorded in `docs/patch-notes-next.md` as bugs 509 and 510):
  - `work-question-handoff.test.ts`, seed 175379508, 15/16; survivor `src/decisions.ts` `guardCardsCleared` `if (this.stopped) return [];` deleted (bug 509).
  - `mutation-runner.test.ts` (script file and run limits), seed 430516434, 1/2; survivor `scripts/mutation-run.ts` `if (uid === undefined || gid === undefined) throw new Error("mutation_posix_ids_unavailable");` deleted (bug 510).
- Same seeds on `v2.0.0-beta` (`795f836a`, detached copy, same runner): work-question-handoff 15/16 with the same survivor; mutation-runner (via `scripts/mutation-run.ts mutation-runner.test.ts`) 1/2 with the same survivor. The target files and their guards have no net change between `v2.0.0-beta` and the release. A first direct `bun test` replay of mutation-runner without the runner failed its unmutated control (long `$TMPDIR`), so it is not used.
- Files in `mutation/`: the evidence JSON of the two failing sweeps from the release run and from the `v2.0.0-beta` replays.

## Per-file lines from the release run

```text
test/mutation/agent-android.test.ts:
MUTATION_SEED seed=2044590570
MUTATION_RESULT seed=2044590570 killed=12/12 survived=0
test/mutation/agent-api.test.ts:
MUTATION_SEED seed=775918151 sample=16 candidates=116 excluded=0
AGENT_API_MUTATION_JSON seed=775918151 killed=16 survived=0
test/mutation/agent-authority-guard.test.ts:
MUTATION_SEED seed=528968640 sample=20 candidates=36 excluded=0
MUTATION_RESULT seed=528968640 killed=20/20 ms=1992
test/mutation/agent-collaboration-admission.test.ts:
MUTATION_SEED seed=679657740
ADMISSION_MUTATION_CASE seed=undefined killed=true survived=
ADMISSION_MUTATION_CASE seed=undefined killed=true survived=
ADMISSION_MUTATION_CASE seed=undefined killed=true survived=
ADMISSION_MUTATION_CASE seed=undefined killed=true survived=
ADMISSION_MUTATION_CASE seed=undefined killed=true survived=
ADMISSION_MUTATION_CASE seed=undefined killed=true survived=
ADMISSION_MUTATION_CASE seed=undefined killed=true survived=
ADMISSION_MUTATION_CASE seed=undefined killed=true survived=
ADMISSION_MUTATION_CASE seed=undefined killed=true survived=
ADMISSION_MUTATION_CASE seed=undefined killed=true survived=
ADMISSION_MUTATION_CASE seed=undefined killed=true survived=
ADMISSION_MUTATION_CASE seed=undefined killed=true survived=
ADMISSION_MUTATION_CASE seed=undefined killed=true survived=
ADMISSION_MUTATION_CASE seed=undefined killed=true survived=
ADMISSION_MUTATION_CASE seed=undefined killed=true survived=
ADMISSION_MUTATION_RESULT seed=679657740 killed= survived=
ADMISSION_MUTATION_ATTEMPT seed=679657740 killed= survived=
test/mutation/agent-collaboration-api.test.ts:
API_MUTATION_JSON seed=1344240060 killed=10 survived=
API_MUTATION_ATTEMPT seed=1344240060 killed= survived=
test/mutation/agent-collaboration-artifacts.test.ts:
MUTATION_SEED seed=112864646
T3_MUTATION seed=112864646 killed= survived=
test/mutation/agent-collaboration-baseline.test.ts:
MUTATION_SEED {"seed":3842488693,"candidates":8,"sampled":["blocked-gets-baseline","baseline-drops-cancel","baseline-drops-files","baseline-drops-collaboration","baseline-adds-aside","baseline-drops-result"],"excluded":[]}
BASELINE_MUTATION seed=3842488693 killed= survived=
test/mutation/agent-collaboration-cancel.test.ts:
MUTATION_SEED seed=2741592442
CANCEL_MUTATION_CASE seed=undefined killed=true survived=
CANCEL_MUTATION_CASE seed=undefined killed=true survived=
CANCEL_MUTATION_CASE seed=undefined killed=true survived=
CANCEL_MUTATION_RESULT seed=2741592442 killed= survived=
CANCEL_MUTATION_ATTEMPT seed=2741592442 killed= survived=
test/mutation/agent-collaboration-extension.test.ts:
EXTENSION_MUTATION_JSON seed=1536241698 killed=15 survived=
test/mutation/agent-collaboration-f3.test.ts:
MUTATION_SEED {"seed":3493625247,"candidates":15,"sampled":["flush-never-scheduled","wake-does-not-publish","owner-origin-as-peer","inbox-header-raw-conv","target-status-not-sent","requester-reply-not-queued","target-reply-not-queued","close-keeps-outbox","recipient-not-listed","admission-does-not-publish","outbox-taken-twice","target-status-stored","hook-not-registered","recipient-always-other","status-not-queued"],"excluded":[]}
F3_MUTATION seed=3493625247 killed= survived=
test/mutation/agent-collaboration-f4.test.ts:
MUTATION_SEED {"seed":659216157,"candidates":9,"sampled":["final-reply-unmapped","half-bound-peer-allowed","final-reply-taken-twice","wake-skips-final-replies","final-reply-reason-unchecked","root-reply-ignores-request","root-reply-refused","final-reply-not-recorded","owner-turn-checked-as-peer"],"excluded":[]}
F4_MUTATION seed=659216157 killed= survived=
test/mutation/agent-collaboration-final-reply.test.ts:
MUTATION_SEED {"seed":1977608078,"candidates":12,"sampled":["lineage-requires-result","next-skips-cancelled-reply","reject-no-reply","claim-blocks-cancelled-reply","cancel-tree-no-reply","reply-to-final-parent","owner-input-no-reply","reply-claims-completed"],"excluded":[]}
FINAL_REPLY_MUTATION seed=1977608078 killed= survived=
test/mutation/agent-collaboration-fixture.test.ts:
MUTATION_SEED seed=557217969 sample=12 candidates=16 excluded=0
T1_MUTATION seed=557217969 killed= survived=
test/mutation/agent-collaboration-gaps-counterexample.test.ts:
MUTATION_SEED seed=3144853354
T12_MUTATION_CASE seed=undefined killed=true survived=
T12_MUTATION_CASE seed=undefined killed=true survived=
T12_MUTATION_CASE seed=undefined killed=true survived=
T12_MUTATION_RESULT seed=3144853354 killed= survived=
T12_MUTATION_ATTEMPT seed=3144853354 killed= survived=
test/mutation/agent-collaboration-gaps-engine.test.ts:
MUTATION_SEED seed=323710192
GAPS_MUTATION_CASE seed=undefined killed=true survived=
GAPS_MUTATION_CASE seed=undefined killed=true survived=
GAPS_MUTATION_CASE seed=undefined killed=true survived=
GAPS_MUTATION_CASE seed=undefined killed=true survived=
GAPS_MUTATION_CASE seed=undefined killed=true survived=
GAPS_MUTATION_CASE seed=undefined killed=true survived=
GAPS_MUTATION_RESULT seed=323710192 killed= survived=
GAPS_MUTATION_ATTEMPT seed=323710192 killed= survived=
test/mutation/agent-collaboration-gaps-http.test.ts:
MUTATION_SEED seed=477101067
GAPS_HTTP_MUTATION_JSON seed=477101067 killed=10 survived=
GAPS_HTTP_MUTATION_ATTEMPT seed=477101067 killed= survived=
test/mutation/agent-collaboration-gaps-race.test.ts:
MUTATION_SEED seed=2545175993
GAPS_RACE_MUTATION_CASE seed=undefined killed=true survived=
GAPS_RACE_MUTATION_CASE seed=undefined killed=true survived=
GAPS_RACE_MUTATION_CASE seed=undefined killed=true survived=
GAPS_RACE_MUTATION_CASE seed=undefined killed=true survived=
GAPS_RACE_MUTATION_CASE seed=undefined killed=true survived=
GAPS_RACE_MUTATION_CASE seed=undefined killed=true survived=
GAPS_RACE_MUTATION_CASE seed=undefined killed=true survived=
GAPS_RACE_MUTATION_CASE seed=undefined killed=true survived=
GAPS_RACE_MUTATION_CASE seed=undefined killed=true survived=
GAPS_RACE_MUTATION_CASE seed=undefined killed=true survived=
GAPS_RACE_MUTATION_RESULT seed=2545175993 killed= survived=
GAPS_RACE_MUTATION_ATTEMPT seed=2545175993 killed= survived=
test/mutation/agent-collaboration-gaps-restart.test.ts:
MUTATION_SEED seed=226287355
RESTART_MUTATION_CASE seed=226287355 killed=true survived=
RESTART_MUTATION_CASE seed=226287355 killed=true survived=
RESTART_MUTATION_CASE seed=226287355 killed=true survived=
RESTART_MUTATION_CASE seed=226287355 killed=true survived=
RESTART_MUTATION_RESULT seed=226287355 killed= survived=
RESTART_MUTATION_ATTEMPT seed=226287355 killed= survived=
test/mutation/agent-collaboration-hold-web.test.ts:
MUTATION_SEED seed=1896741377 sample=24 candidates=136 excluded=0
MUTATION_RESULT seed=1896741377 killed=24/24 ms=1447
test/mutation/agent-collaboration-lineage.test.ts:
MUTATION_SEED seed=151128035
T3_LINEAGE_MUTATION seed=151128035 killed=8 survived=
test/mutation/agent-collaboration-mutable-core.test.ts:
MUTATION_SEED seed=4113410676
test/mutation/agent-collaboration-notice.test.ts:
MUTATION_SEED seed=1621106058
NOTICE_MUTATION_JSON seed=1621106058 killed=5 survived=
NOTICE_MUTATION_ATTEMPT seed=1621106058 killed= survived=
MUTATION_SEED seed=4176219693
NOTICE_MUTATION_JSON seed=4176219693 killed=2 survived=
NOTICE_MUTATION_ATTEMPT seed=4176219693 killed= survived=
MUTATION_SEED seed=3443801225
NOTICE_MUTATION_JSON seed=3443801225 killed=5 survived=
NOTICE_MUTATION_ATTEMPT seed=3443801225 killed= survived=
MUTATION_SEED seed=2582331457
NOTICE_MUTATION_JSON seed=2582331457 killed=2 survived=
NOTICE_MUTATION_ATTEMPT seed=2582331457 killed= survived=
MUTATION_SEED seed=244604243
NOTICE_MUTATION_JSON seed=244604243 killed=1 survived=
NOTICE_MUTATION_ATTEMPT seed=244604243 killed= survived=
test/mutation/agent-collaboration-questions.test.ts:
MUTATION_SEED seed=383298268
QUESTIONS_MUTATION_CASE seed=undefined killed=true survived=
QUESTIONS_MUTATION_CASE seed=undefined killed=true survived=
QUESTIONS_MUTATION_CASE seed=undefined killed=true survived=
QUESTIONS_MUTATION_CASE seed=undefined killed=true survived=
QUESTIONS_MUTATION_CASE seed=undefined killed=true survived=
QUESTIONS_MUTATION_RESULT seed=383298268 killed= survived=
QUESTIONS_MUTATION_ATTEMPT seed=383298268 killed= survived=
test/mutation/agent-collaboration-read.test.ts:
MUTATION_SEED seed=3715227306
READ_MUTATION_JSON seed=3715227306 killed=14 survived=
READ_MUTATION_ATTEMPT seed=3715227306 killed= survived=
test/mutation/agent-collaboration-recovery.test.ts:
MUTATION_SEED seed=1696373973
RECOVERY_MUTATION_CASE seed=undefined killed=true survived=
RECOVERY_MUTATION_CASE seed=undefined killed=true survived=
RECOVERY_MUTATION_CASE seed=undefined killed=true survived=
RECOVERY_MUTATION_RESULT seed=1696373973 killed= survived=
RECOVERY_MUTATION_ATTEMPT seed=1696373973 killed= survived=
test/mutation/agent-collaboration-results.test.ts:
MUTATION_SEED seed=192701954
RESULTS_MUTATION_CASE seed=undefined killed=true survived=
RESULTS_MUTATION_CASE seed=undefined killed=true survived=
RESULTS_MUTATION_CASE seed=undefined killed=true survived=
RESULTS_MUTATION_CASE seed=undefined killed=true survived=
RESULTS_MUTATION_RESULT seed=192701954 killed= survived=
RESULTS_MUTATION_ATTEMPT seed=192701954 killed= survived=
test/mutation/agent-collaboration-stop.test.ts:
MUTATION_SEED seed=3992197755
STOP_MUTATION_CASE seed=undefined killed=true survived=
STOP_MUTATION_CASE seed=undefined killed=true survived=
STOP_MUTATION_CASE seed=undefined killed=true survived=
STOP_MUTATION_CASE seed=undefined killed=true survived=
STOP_MUTATION_CASE seed=undefined killed=true survived=
STOP_MUTATION_CASE seed=undefined killed=true survived=
STOP_MUTATION_CASE seed=undefined killed=true survived=
STOP_MUTATION_CASE seed=undefined killed=true survived=
STOP_MUTATION_RESULT seed=3992197755 killed= survived=
STOP_MUTATION_ATTEMPT seed=3992197755 killed= survived=
test/mutation/agent-collaboration-store.test.ts:
MUTATION_SEED {"seed":2941962788,"candidates":18,"sampled":40,"mandatoryCaps":2,"mandatoryRepairs":26,"excluded":[]}
T2_MUTATION seed=2941962788 killed= survived=
test/mutation/agent-collaboration-terminal.test.ts:
MUTATION_SEED {"seed":224646237,"candidates":10,"sampled":["final-drops-interrupted","retry-old-states","unfinished-child-old-list","migration-skipped","retry-agent-allowed","commit-old-list","retryable-includes-completed"],"excluded":[]}
TERMINAL_MUTATION seed=224646237 killed= survived=
test/mutation/agent-collaboration-tool-permission.test.ts:
MUTATION_SEED {"seed":2031280274,"candidates":15,"sampled":["bridge-signs-null-activation","hub-finalize-forgets-answer","store-trusts-named-request","hub-dispatches-before-settle","route-needs-owner-message-for-collaboration","store-keeps-owner-origin"],"excluded":[]}
COLLAB_TOOL_MUTATION seed=2031280274 killed= survived=
test/mutation/agent-collaboration-web.test.ts:
MUTATION_SEED seed=1446937501 sample=24 candidates=249 excluded=0
MUTATION_RESULT seed=1446937501 killed=24/24 ms=1459
test/mutation/agent-compaction.test.ts:
MUTATION_SEED seed=1136841842 sample=10 excluded=0
AGENT_COMPACTION_MUTATION_JSON seed=1136841842 killed=10 survived=0
test/mutation/agent-control.test.ts:
MUTATION_SEED seed=1183928975 sample=40 excluded=0
AGENT_CONTROL_MUTATION_JSON seed=1183928975 killed=40 survived=0
test/mutation/agent-definition.test.ts:
MUTATION_SEED seed=798512341 sample=17 candidates=95 excluded=0
AGENT_MUTATION_JSON seed=798512341 killed=17 survived=0
test/mutation/agent-draft-reopen.test.ts:
MUTATION_SEED seed=3122060 sample=15 candidates=15 excluded=0
MUTATION_RESULT seed=3122060 killed=15/15
test/mutation/agent-editor-update.test.ts:
MUTATION_SEED seed=2009045006 sample=12 candidates=20 excluded=0
MUTATION_RESULT seed=2009045006 killed=12/12 ms=765
test/mutation/agent-files.test.ts:
MUTATION_SEED seed=961201703 sample=8 candidates=20 excluded=2
AGENT_FILES_MUTATION_JSON seed=961201703 killed=8 survived=0
test/mutation/agent-history.test.ts:
MUTATION_SEED seed=1376149904 sample=15 excluded=0
AGENT_HISTORY_MUTATION_JSON seed=1376149904 killed=15 survived=0
test/mutation/agent-list-tool.test.ts:
MUTATION_SEED seed=2074165652 sample=5 candidates=5 excluded=0
MUTATION_RESULT seed=2074165652 killed=5/5 ms=536
test/mutation/agent-maintenance.test.ts:
MUTATION_SEED seed=1821611473 sample=18 candidates=18 excluded=0
AGENT_MAINTENANCE_MUTATION_JSON seed=1821611473 killed=18 survived=0
test/mutation/agent-migration.test.ts:
MUTATION_SEED seed=1678809439 sample=21 candidates=26
AGENT_MIGRATION_MUTATION_JSON seed=1678809439 killed=21 survived=
test/mutation/agent-model-web.test.ts:
MUTATION_SEED bundle=agent-model-web seed=458191108 sample=12 candidates=18 excluded=0
MUTATION_RESULT bundle=agent-model-web seed=458191108 killed=12/12 ms=973
MUTATION_SEED bundle=command21-header seed=1132202688 sample=14 candidates=38 excluded=0
MUTATION_RESULT bundle=command21-header seed=1132202688 killed=14/14 ms=21159
test/mutation/agent-name.test.ts:
MUTATION_SEED seed=898056134 sample=16 candidates=80 excluded=0
MUTATION_RESULT seed=898056134 killed=16/16 ms=1577
test/mutation/agent-request-rules.test.ts:
MUTATION_SEED seed=654245249 sample=16 candidates=60
MUTATION_RESULT seed=654245249 killed=16/16
test/mutation/agent-rules-ids.test.ts:
MUTATION_SEED seed=2067359145 sample=20 candidates=59 excluded=0
MUTATION_RESULT seed=2067359145 killed=20/20 ms=1948
test/mutation/agent-rules.test.ts:
MUTATION_SEED seed=1386557844 sample=16 candidates=18 excluded=0
MUTATION_RESULT seed=1386557844 killed=16/16 ms=1567
test/mutation/agent-session.test.ts:
MUTATION_SEED seed=2097508980 sample=16 candidates=85 excluded=1
AGENT_SESSION_MUTATION_JSON seed=2097508980 killed=16 survived=0
MODEL_PROVENANCE_MUTATION_JSON seed=188404012 killed=7 survived=0
MUTATION_SEED bundle=command21-server seed=1423609027 sample=20 candidates=61 excluded=1
MUTATION_RESULT bundle=command21-server seed=1423609027 killed=20/20 ms=8132
test/mutation/agent-store-columns.test.ts:
MUTATION_SEED seed=910429099 sample=14 candidates=14
MUTATION_JSON seed=910429099 killed=14 survived=0
test/mutation/agent-tool-adapters.test.ts:
MUTATION_SEED seed=1535273827 sample=20 candidates=142 excluded=0
MUTATION_RESULT seed=1535273827 killed=20/20 ms=2127
test/mutation/agent-tool-aside.test.ts:
MUTATION_SEED seed=1938523755 sample=20 candidates=171 excluded=2
MUTATION_RESULT seed=1938523755 killed=20/20 ms=2082
test/mutation/agent-tool-catalog.test.ts:
MUTATION_SEED seed=244950511 sample=20 candidates=45 excluded=0
MUTATION_RESULT seed=244950511 killed=20/20 ms=1895
test/mutation/agent-tool-client-origin.test.ts:
MUTATION_SEED seed=944568261 sample=16 candidates=16 excluded=1
MUTATION_RESULT seed=944568261 killed=16/16 ms=1599
test/mutation/agent-tool-continuation-action.test.ts:
MUTATION_SEED seed=1283416833 sample=20 candidates=55 excluded=0
MUTATION_RESULT seed=1283416833 killed=20/20 ms=4277
test/mutation/agent-tool-delivery-recovery.test.ts:
MUTATION_SEED seed=675976129 sample=20 candidates=45 excluded=0
MUTATION_RESULT seed=675976129 killed=20/20 ms=3191
test/mutation/agent-tool-edit.test.ts:
MUTATION_SEED seed=1088660661 sample=20 candidates=92 excluded=0
MUTATION_RESULT seed=1088660661 killed=20/20 ms=3055
test/mutation/agent-tool-execution.test.ts:
MUTATION_SEED seed=1860362635 sample=20 candidates=23 excluded=0
MUTATION_RESULT seed=1860362635 killed=20/20 ms=1919
test/mutation/agent-tool-held.test.ts:
MUTATION_SEED seed=1934206900 sample=20 candidates=50 excluded=0
MUTATION_RESULT seed=1934206900 killed=20/20 ms=2553
test/mutation/agent-tool-migration.test.ts:
MUTATION_SEED seed=777288361 sample=20 candidates=46 excluded=1
MUTATION_RESULT seed=777288361 killed=20/20 ms=2949
test/mutation/agent-tool-packaging.test.ts:
MUTATION_SEED seed=1247347376 sample=16 candidates=37
MUTATION_RESULT seed=1247347376 killed=16/16
test/mutation/agent-tool-permissions-ledger.test.ts:
MUTATION_SEED seed=1524983532 sample=16 candidates=152 excluded=2
MUTATION_RESULT seed=1524983532 killed=16/16 ms=2887
test/mutation/agent-tool-request.test.ts:
MUTATION_SEED seed=1619925412 sample=20 candidates=47 excluded=1
MUTATION_RESULT seed=1619925412 killed=20/20 ms=3229
test/mutation/agent-tool-resume.test.ts:
MUTATION_SEED seed=692214594 sample=20 candidates=83 excluded=1
MUTATION_RESULT seed=692214594 killed=20/20 ms=13104
test/mutation/agent-tool-web-names.test.ts:
MUTATION_SEED seed=1920972404 sample=24 candidates=110 excluded=0
MUTATION_RESULT seed=1920972404 killed=24/24 ms=1652
test/mutation/agent-tool-web.test.ts:
MUTATION_SEED seed=509298325 sample=24 candidates=240 excluded=0
MUTATION_RESULT seed=509298325 killed=24/24 ms=1619
test/mutation/agent-web.test.ts:
MUTATION_SEED seed=521440072 sample=24 candidates=595 excluded=0
MUTATION_RESULT seed=521440072 killed=24/24 ms=11675
MUTATION_SEED bundle=model-select seed=420964827 sample=12 candidates=106 excluded=0
MUTATION_RESULT bundle=model-select seed=420964827 killed=12/12 ms=919
test/mutation/android-build-lock-cleanup.test.ts:
MUTATION_SEED seed=545722780 sample=6 candidates=6 excluded=6
MUTATION_RESULT seed=545722780 killed=6/6 ms=70186
test/mutation/android-build-lock.test.ts:
MUTATION_SEED seed=1512760536 sample=10 candidates=23 excluded=2
MUTATION_RESULT seed=1512760536 killed=10/10 ms=55506
test/mutation/android-release-signing.test.ts:
MUTATION_SEED seed=961265494 sample=10 candidates=79 excluded=0
MUTATION_RESULT seed=961265494 killed=10/10 ms=5248
test/mutation/app-download-web.test.ts:
MUTATION_SEED seed=237986677 sample=16 candidates=69 excluded=0
MUTATION_RESULT seed=237986677 killed=16/16 ms=973
test/mutation/app-download.test.ts:
MUTATION_SEED seed=945563304 sample=16 candidates=122 excluded=0
MUTATION_RESULT seed=945563304 killed=16/16 ms=1129
test/mutation/attachment-admission.test.ts:
ATTACHMENT_ADMISSION_MUTATION seed=2351088085 killed=4 survived=
test/mutation/attachment-api-b.test.ts:
ATTACHMENT_API_B_MUTATION seed=1993867630 killed=16 survived=
test/mutation/attachment-api.test.ts:
ATTACHMENT_API_MUTATION seed=1750001089 killed=17 survived=
test/mutation/attachment-candidate.test.ts:
BUG304_MUTATIONS seed=1703252772 killed= survived=
test/mutation/attachment-compose.test.ts:
MUTATION_SEED seed=961939524
ATTACHMENT_COMPOSE_MUTATION seed=961939524 killed= survived=
ATTACHMENT_MACHINE_MUTATION seed=961939524 killed= survived=
test/mutation/attachment-contract.test.ts:
ATTACHMENT_MUTATION_JSON seed=875939050 killed= survived=0
STATUS_MUTATION_JSON seed=220912427 killed= survived=0
STATUS_MUTATION_JSON seed=220912427 killed= survived=0
test/mutation/attachment-engine.test.ts:
T5_MUTATIONS seed=494289261 killed= survived=
T5_HOST_MUTATIONS seed=3510911441 killed= survived=
test/mutation/attachment-lifecycle.test.ts:
ATTACHMENT_LIFECYCLE_MUTATION seed=3494542447 killed=19 survived=
test/mutation/attachment-live-q03-auth.test.ts:
MUTATION_SEED seed=808764307
Q03_AUTH_MUTATION seed=808764307 killed= survived=
test/mutation/attachment-live-q03-bootstrap.test.ts:
MUTATION_SEED seed=1799754957
Q03_BOOTSTRAP_MUTATION seed=1799754957 killed= survived=
test/mutation/attachment-live-q03-cli.test.ts:
MUTATION_SEED seed=1070599562
Q03_CLI_MUTATION seed=1070599562 killed= survived=
test/mutation/attachment-live-q03-coverage.test.ts:
MUTATION_SEED seed=676105580
Q03_COVERAGE_MUTATION seed=676105580 killed= survived=
test/mutation/attachment-live-q03-env.test.ts:
MUTATION_SEED seed=897757718
Q03_ENV_CREDENTIAL_MUTATION seed=897757718 killed= survived=
Q03_ENV_HOST_MUTATION seed=897757718 killed= survived=
test/mutation/attachment-live-q03-evidence.test.ts:
MUTATION_SEED seed=1342810045
Q03_EVIDENCE_MUTATION seed=1342810045 killed= survived=
test/mutation/attachment-live-q03-host-network.test.ts:
MUTATION_SEED seed=1265905535
Q03_HOST_NETWORK_MUTATION seed=1265905535 killed= survived=
test/mutation/attachment-live-q03-relay.test.ts:
MUTATION_SEED seed=809771300
Q03_RELAY_MUTATION seed=809771300 killed= survived=
test/mutation/attachment-live-q03-runtime.test.ts:
MUTATION_SEED seed=2032079918
Q03_RUNTIME_MUTATION seed=2032079918 killed= survived=
test/mutation/attachment-live-q03-sdk.test.ts:
MUTATION_SEED seed=1170975976
Q03_SDK_MUTATION seed=1170975976 killed= survived=
Q03_SDK_TOOLS_MUTATION seed=1170975976 killed= survived=
Q03_SDK_CUSTOM_MUTATION seed=1170975976 killed= survived=
test/mutation/attachment-live-q03-secret.test.ts:
Q03_SECRET_MUTATION seed=961154915 killed= survived=
test/mutation/attachment-live-q03-spawn.test.ts:
MUTATION_SEED seed=2145141043
Q03_SPAWN_MUTATION seed=2145141043 killed= survived=
test/mutation/attachment-live-q03-tool-guard.test.ts:
Q03_TOOL_GUARD_MUTATION seed=73142047 killed= survived=
test/mutation/attachment-live-q03-transport.test.ts:
MUTATION_SEED seed=504149046
Q03_TRANSPORT_MUTATION seed=504149046 killed= survived=
test/mutation/attachment-live-q03.test.ts:
MUTATION_SEED seed=2125354194
Q03_BOUNDARY_MUTATION seed=2125354194 killed= survived=
Q03_ANSWER_MUTATION seed=2125354194 killed= survived=
test/mutation/attachment-pdf-budget.test.ts:
PDF_BUDGET_MUTATION_JSON seed=4225691946 killed= survived=
PDF_BUDGET_MUTATION_CLEANUP seed=undefined killed= survived=
test/mutation/attachment-protocol.test.ts:
NATIVE_MUTATION_CONTROL seed=undefined killed= survived=
NATIVE_MUTATION_JSON seed=1356357920 killed=true survived=0
NATIVE_MUTATION_JSON seed=1356357920 killed=true survived=0
NATIVE_MUTATION_JSON seed=1356357920 killed=true survived=0
NATIVE_MUTATION_JSON seed=1356357920 killed=true survived=0
NATIVE_MUTATION_JSON seed=1356357920 killed=true survived=0
NATIVE_MUTATION_JSON seed=1356357920 killed=true survived=0
NATIVE_MUTATION_JSON seed=1356357920 killed=true survived=0
NATIVE_MUTATION_JSON seed=1356357920 killed=true survived=0
NATIVE_MUTATION_JSON seed=1356357920 killed=true survived=0
test/mutation/attachment-q03-offline-host.test.ts:
MUTATION_SEED seed=720696405
Q03_OFFLINE_HOST_MUTATION seed=720696405 killed= survived=
Q03_LIVE_HOST_MUTATION seed=720696405 killed= survived=
Q03_LIVE_MIX_MUTATION seed=720696405 killed= survived=
test/mutation/attachment-q03-ps-broker.test.ts:
MUTATION_SEED seed=990871632
Q03_PS_BROKER_MUTATION seed=990871632 killed= survived=
test/mutation/attachment-q03-sdk-broker.test.ts:
MUTATION_SEED seed=1556241532
Q03_SDK_BROKER_MUTATION seed=1556241532 killed= survived=
Q03_SDK_RECEIVE_MUTATION seed=1556241532 killed= survived=
Q03_SDK_SHUTDOWN_MUTATION seed=1556241532 killed= survived=
Q03_SDK_REAP_MUTATION seed=1556241532 killed= survived=
test/mutation/attachment-q03-sdk-proxy.test.ts:
MUTATION_SEED seed=1308111856
Q03_SDK_PROXY_MUTATION seed=1308111856 killed= survived=
test/mutation/attachment-read-ocr.test.ts:
READ_OCR_MUTATION_JSON seed=712801834 killed= survived=
READ_OCR_MUTATION_CLEANUP seed=undefined killed= survived=
test/mutation/attachment-store.test.ts:
ATTACHMENT_STORE_MUTATION seed=2753116318 killed=10 survived=
test/mutation/blocked-main-question.test.ts:
MUTATION_SEED seed=1508921347 sample=12 candidates=72 excluded=0
MUTATION_RESULT seed=1508921347 killed=12/12 ms=1969
test/mutation/bridge-ascii-json.test.ts:
MUTATION_SEED seed=1523231874 sample=4 candidates=4
MUTATION_RESULT seed=1523231874 killed=4/4
test/mutation/card-bind-web.test.ts:
MUTATION_SEED seed=1432575383 sample=8 candidates=8 excluded=0
MUTATION_RESULT seed=1432575383 killed=8/8 ms=458
test/mutation/chat-labels-web.test.ts:
MUTATION_SEED seed=2123426256 sample=12 candidates=26 excluded=0
MUTATION_RESULT seed=2123426256 killed=12/12 ms=1126
test/mutation/chat-order-web.test.ts:
MUTATION_SEED seed=1258285489 sample=12 candidates=15 excluded=0
MUTATION_RESULT seed=1258285489 killed=12/12 ms=666
test/mutation/chat-overflow-web.test.ts:
MUTATION_SEED seed=294602853 sample=10 candidates=24 excluded=0
MUTATION_RESULT seed=294602853 killed=10/10 ms=14
test/mutation/ci-workflow.test.ts:
MUTATION_SEED seed=1967637927 sample=20 candidates=46 excluded=0
MUTATION_RESULT seed=1967637927 killed=20/20 ms=53
test/mutation/cli-access.test.ts:
MUTATION_SEED seed=482876842 slice=none sample=20 candidates=125 excluded=0
MUTATION_RESULT seed=482876842 killed=20/20 ms=2420
test/mutation/cli-doctor.test.ts:
MUTATION_SEED seed=1430260090 slice=none sample=20 candidates=117 excluded=0
MUTATION_RESULT seed=1430260090 killed=20/20 ms=2559
test/mutation/cli-launchd.test.ts:
MUTATION_SEED seed=1373139708 slice=none sample=20 candidates=227 excluded=0
MUTATION_RESULT seed=1373139708 killed=20/20 ms=3541
test/mutation/cli-migrate.test.ts:
MUTATION_SEED seed=2097949923 slice=none sample=20 candidates=212 excluded=0
MUTATION_RESULT seed=2097949923 killed=20/20 ms=6187
test/mutation/cli-pair.test.ts:
MUTATION_SEED seed=427128349 sample=16 candidates=38 excluded=0
MUTATION_RESULT seed=427128349 killed=16/16 ms=1390
test/mutation/cli-setup.test.ts:
MUTATION_SEED seed=1886201053 slice=none sample=20 candidates=170 excluded=1
MUTATION_RESULT seed=1886201053 killed=20/20 ms=3202
test/mutation/client-topics.test.ts:
MUTATION_SEED seed=1359197022 sample=4 candidates=4 excluded=0
MUTATION_RESULT seed=1359197022 killed=4/4 ms=483
test/mutation/commands-text.test.ts:
MUTATION_SEED seed=1852171421 sample=8 candidates=12 excluded=0
MUTATION_RESULT seed=1852171421 killed=8/8 ms=898
test/mutation/compaction-deadlock.test.ts:
MUTATION_SEED seed=2009014960 sample=16 candidates=68 excluded=0
MUTATION_RESULT seed=2009014960 killed=16/16 ms=3732
test/mutation/compaction-failure-log.test.ts:
MUTATION_SEED seed=952832603 sample=16 candidates=32 excluded=0
MUTATION_RESULT seed=952832603 killed=16/16 ms=23096
test/mutation/compaction-live.test.ts:
MUTATION_SEED seed=3528022610 sample=8 candidates=13
MUTATION_RESULT seed=3528022610 killed=8/8
test/mutation/compaction-notices.test.ts:
MUTATION_SEED seed=1510680168 sample=8 candidates=42 excluded=0
MUTATION_RESULT seed=1510680168 killed=8/8 ms=1784
test/mutation/compaction-original-input.test.ts:
MUTATION_SEED seed=204962011 sample=8 candidates=77 excluded=1
MUTATION_RESULT seed=204962011 killed=8/8 ms=2121
test/mutation/compile-cache.test.ts:
MUTATION_SEED seed=1994324779 sample=16 candidates=36 excluded=1
MUTATION_RESULT seed=1994324779 killed=16/16 ms=1560
test/mutation/consent.test.ts:
MUTATION_SEED seed=907236919 sample=16 candidates=89
MUTATION_RESULT seed=907236919 killed=16/16
test/mutation/contract-engine.test.ts:
MUTATION_SEED seed=711705190 sample=24 candidates=71 excluded=1
MUTATION_RESULT seed=711705190 killed=24/24 ms=42993
test/mutation/decision-reconcile.test.ts:
MUTATION_SEED seed=2020470023 sample=16 candidates=18 excluded=0
MUTATION_RESULT seed=2020470023 killed=16/16 ms=3172
test/mutation/deploy-script.test.ts:
MUTATION_SEED seed=918378809 slice=- sample=6 candidates=22 excluded=0
MUTATION_RESULT seed=918378809 killed=6/6 ms=34788
test/mutation/device-list-refresh.test.ts:
MUTATION_SEED seed=1788953110 sample=7 candidates=7
MUTATION_RESULT seed=1788953110 killed=7/7 ms=1078
test/mutation/diagram-web.test.ts:
MUTATION_SEED seed=1139568589 sample=20 candidates=29 excluded=4
MUTATION_EQUIVALENT seed=undefined killed= survived=
MUTATION_RESULT seed=1139568589 killed=20/20
test/mutation/dialog-reopen.test.ts:
MUTATION_SEED seed=30448600 sample=10 candidates=18 excluded=0
MUTATION_RESULT seed=30448600 killed=10/10 ms=1920
test/mutation/docker-image-check.test.ts:
MUTATION_SEED seed=768209891 sample=15 candidates=40 excluded=0
MUTATION_RESULT seed=768209891 killed=15/15 ms=30874
test/mutation/docker-timeout.test.ts:
BUG324_MUTATIONS seed=1837848389 killed= survived=
test/mutation/document-package.test.ts:
MUTATION_SEED seed=1941255010 sample=15 candidates=78 excluded=0
MUTATION_RESULT seed=1941255010 killed=15/15
test/mutation/document-prepare.test.ts:
DOCUMENT_MUTATION_JSON seed=3899956913 killed=6 survived=
test/mutation/document-reader.test.ts:
DOCUMENT_READER_MUTATION_JSON seed=4161426009 killed=15 survived=
test/mutation/engine-5148-compaction.test.ts:
MUTATION_SEED seed=852381972 sample=2 candidates=2
MUTATION_RESULT seed=852381972 killed=2/2
test/mutation/engine-5148-provenance.test.ts:
MUTATION_SEED seed=1062133320 sample=4 candidates=8
MUTATION_RESULT seed=1062133320 killed=4/4
test/mutation/engine-5148-recovery.test.ts:
MUTATION_SEED seed=160964921 sample=10 candidates=24
MUTATION_RESULT seed=160964921 killed=10/10
test/mutation/engine-5151-failover.test.ts:
MUTATION_SEED seed=682811362 sample=19 candidates=45
MUTATION_RESULT seed=682811362 killed=19/19
test/mutation/engine-5151-memory-receipts.test.ts:
MUTATION_SEED seed=1204297138 sample=5 candidates=11
MUTATION_RESULT seed=1204297138 killed=5/5
test/mutation/engine-5151-terra.test.ts:
MUTATION_SEED seed=904325893 sample=6 candidates=42
MUTATION_RESULT seed=904325893 killed=6/6
test/mutation/engine-5151-thinking-scope.test.ts:
MUTATION_SEED settings-manager.js seed=1353440021 sample=8 candidates=13
MUTATION_RESULT settings-manager.js seed=1353440021 killed=8/8 ms=2318
MUTATION_SEED agent-session.js seed=1873923902 sample=8 candidates=8
MUTATION_RESULT agent-session.js seed=1873923902 killed=8/8 ms=2162
test/mutation/engine-5179-account-hold-recheck.test.ts:
MUTATION_SEED seed=1387569970 sample=3 candidates=22
MUTATION_RESULT seed=1387569970 killed=3/3
test/mutation/engine-5179-compile-cache-env.test.ts:
MUTATION_SEED seed=1424487616 sample=2 candidates=7
MUTATION_RESULT seed=1424487616 killed=2/2
test/mutation/engine-5179-failover.test.ts:
MUTATION_SEED seed=1092626060 sample=17 candidates=36
MUTATION_RESULT seed=1092626060 killed=17/17
test/mutation/engine-5179-git-guard-env.test.ts:
MUTATION_SEED seed=2128469228 sample=3 candidates=19
MUTATION_RESULT seed=2128469228 killed=3/3
test/mutation/engine-5179-init-deep-advisor.test.ts:
MUTATION_SEED seed=846261388 sample=45 candidates=115
MUTATION_RESULT seed=846261388 killed=45/45
test/mutation/engine-5179-memory-receipts.test.ts:
MUTATION_SEED seed=1709766812 sample=5 candidates=11
MUTATION_RESULT seed=1709766812 killed=5/5
test/mutation/engine-5179-restart-contract.test.ts:
MUTATION_SEED seed=98187288 sample=10 candidates=22
MUTATION_RESULT seed=98187288 killed=10/10
test/mutation/engine-5179-resume-release-barrier.test.ts:
MUTATION_SEED seed=1233692209 sample=3 candidates=9
MUTATION_RESULT seed=1233692209 killed=3/3
test/mutation/engine-5179-settle-order.test.ts:
MUTATION_SEED seed=1591314448 sample=2 candidates=4
MUTATION_RESULT seed=1591314448 killed=2/2
test/mutation/engine-adapter.test.ts:
MUTATION_SEED seed=2083855651 sample=16 candidates=81 excluded=0
MUTATION_RESULT seed=2083855651 killed=16/16 ms=1641 peakRssKb=62320
test/mutation/engine-apply-replace.test.ts:
MUTATION_SEED seed=1467206728 sample=10 candidates=15
MUTATION_RESULT seed=1467206728 killed=10/10
test/mutation/engine-compaction-intent.test.ts:
MUTATION_SEED seed=4068139416 sample=8 candidates=11
MUTATION_RESULT seed=4068139416 killed=8/8
test/mutation/engine-compaction-model.test.ts:
MUTATION_SEED seed=1702967040 sample=8 candidates=15
MUTATION_RESULT seed=1702967040 killed=8/8
test/mutation/engine-compaction-original-claude.test.ts:
MUTATION_SEED engine-compaction-original-claude seed=855910177 sample=15 candidates=15 excluded=0
MUTATION_RESULT engine-compaction-original-claude seed=855910177 killed=15/15 ms=6451
test/mutation/engine-compaction-original-fallback.test.ts:
MUTATION_SEED engine-compaction-original-fallback seed=1931498546 sample=34 candidates=34 excluded=0
MUTATION_RESULT engine-compaction-original-fallback seed=1931498546 killed=34/34 ms=11926
test/mutation/engine-compaction-original-gaps.test.ts:
MUTATION_SEED engine-compaction-original-gaps seed=750642199 sample=37 candidates=37 excluded=1
MUTATION_RESULT engine-compaction-original-gaps seed=750642199 killed=37/37 ms=13981
test/mutation/engine-compaction-original-lab.test.ts:
MUTATION_SEED engine-compaction-original-lab-roots seed=684748425 sample=5 candidates=5 excluded=0
MUTATION_RESULT engine-compaction-original-lab-roots seed=684748425 killed=5/5 ms=576
MUTATION_SEED engine-compaction-original-lab-write seed=801470420 sample=7 candidates=7 excluded=0
MUTATION_RESULT engine-compaction-original-lab-write seed=801470420 killed=7/7 ms=791
test/mutation/engine-compaction-original-payload.test.ts:
MUTATION_SEED engine-compaction-original-payload seed=660018778 sample=28 candidates=28 excluded=0
MUTATION_RESULT engine-compaction-original-payload seed=660018778 killed=28/28 ms=24965
test/mutation/engine-compaction-original-summary.test.ts:
MUTATION_SEED engine-compaction-original-summary seed=1593199195 sample=13 candidates=13 excluded=0
MUTATION_RESULT engine-compaction-original-summary seed=1593199195 killed=13/13 ms=5016
test/mutation/engine-compaction-original.test.ts:
MUTATION_SEED engine-compaction-original seed=1159206163 sample=40 candidates=83 excluded=1
MUTATION_RESULT engine-compaction-original seed=1159206163 killed=40/40 ms=11107
test/mutation/engine-compaction-package.test.ts:
MUTATION_SEED seed=3111219137 sample=8 candidates=8
MUTATION_RESULT seed=3111219137 killed=8/8
test/mutation/engine-compaction-preservation.test.ts:
MUTATION_SEED seed=1920601281 sample=8 candidates=44
MUTATION_RESULT seed=1920601281 killed=8/8
test/mutation/engine-compaction-refusal.test.ts:
MUTATION_SEED seed=499470809 sample=8 candidates=10
MUTATION_RESULT seed=499470809 killed=8/8
test/mutation/engine-image-replay.test.ts:
MUTATION_SEED seed=1423159536 sample=3 candidates=3
MUTATION_RESULT seed=1423159536 killed=3/3
test/mutation/engine-install.test.ts:
MUTATION_SEED seed=1545839974 sample=16 candidates=60
MUTATION_RESULT seed=1545839974 killed=16/16
test/mutation/engine-phantom-attach.test.ts:
MUTATION_SEED seed=646432580 sample=10 candidates=14
MUTATION_RESULT seed=646432580 killed=10/10
test/mutation/engine-question-capability.test.ts:
MUTATION_SEED seed=1335016645 sample=10 candidates=13
MUTATION_RESULT seed=1335016645 killed=10/10
test/mutation/engine-request-rules.test.ts:
MUTATION_SEED seed=1083449433 sample=7 candidates=7
MUTATION_RESULT seed=1083449433 killed=7/7
test/mutation/engine-revision.test.ts:
MUTATION_SEED seed=1911718046 sample=14 candidates=14
MUTATION_RESULT seed=1911718046 killed=14/14
test/mutation/engine-rpc-socket.test.ts:
MUTATION_SEED seed=1875201615 sample=10 candidates=10
MUTATION_RESULT seed=1875201615 killed=10/10
test/mutation/engine-turn-stats.test.ts:
MUTATION_SEED seed=1067494073 sample=16 candidates=25
MUTATION_RESULT seed=1067494073 killed=16/16
test/mutation/enroll-web.test.ts:
MUTATION_SEED seed=1419289586 sample=16 candidates=111 excluded=0
MUTATION_RESULT seed=1419289586 killed=16/16 ms=1056
test/mutation/enroll.test.ts:
MUTATION_SEED seed=1069229592 sample=16 candidates=153 excluded=2
MUTATION_RESULT seed=1069229592 killed=16/16 ms=3155
test/mutation/event-type-index.test.ts:
MUTATION_SEED seed=1532221556 sample=5 candidates=5 excluded=0
MUTATION_RESULT seed=1532221556 killed=5/5 ms=950
test/mutation/forced-rotation.test.ts:
MUTATION_SEED seed=329955559 sample=16 candidates=52 excluded=5
MUTATION_RESULT seed=329955559 killed=16/16 ms=3398
test/mutation/formal-verification.test.ts:
MUTATION_SEED seed=859879238 sample=16 candidates=164 excluded=1
MUTATION_RESULT seed=859879238 killed=16/16 ms=1762
test/mutation/frame-socket.test.ts:
MUTATION_SEED seed=1325143890 sample=20 candidates=202
MUTATION_RESULT seed=1325143890 killed=20/20
test/mutation/freeze-tree.test.ts:
MUTATION_SEED seed=782272354 sample=8 candidates=8 excluded=0
MUTATION_RESULT seed=782272354 killed=8/8 ms=574
test/mutation/fresh-install-check.test.ts:
MUTATION_SEED seed=940086812 sample=20 candidates=217 excluded=0
MUTATION_RESULT seed=940086812 killed=20/20 ms=1462
test/mutation/gc-web.test.ts:
MUTATION_SEED seed=267044891 sample=16 candidates=42 excluded=0
MUTATION_RESULT seed=267044891 killed=16/16 ms=924
test/mutation/gc.test.ts:
MUTATION_SEED seed=860235183 sample=20 candidates=150 excluded=1
MUTATION_RESULT seed=860235183 killed=20/20 ms=2265
test/mutation/generation-recovery.test.ts:
MUTATION_SEED seed=720258494 sample=20 candidates=40 excluded=0
MUTATION_RESULT seed=720258494 killed=20/20 ms=3465
test/mutation/generation-snapshot-load.test.ts:
MUTATION_SEED seed=1600928627 sample=8 candidates=8 excluded=0
MUTATION_RESULT seed=1600928627 killed=8/8 ms=3221
test/mutation/git-guard.test.ts:
MUTATION_SEED seed=1273797893 sample=10 candidates=260 excluded=5
MUTATION_RESULT seed=1273797893 killed=10/10 ms=2320
test/mutation/harness-mcp-isolation.test.ts:
MUTATION_SEED seed=111971469 sample=4 candidates=4 excluded=0 omo=/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/C/zgw-contract-engine/5.1.79-9bb4b14723b8ec6b/omo/5.1.79-zgw.9/node_modules/.bin/omo
MUTATION_RESULT seed=111971469 killed=4/4 ms=18891
test/mutation/heavy-slot.test.ts:
MUTATION_SEED seed=1191110289 sample=16 candidates=111 excluded=4
MUTATION_RESULT seed=1191110289 killed=16/16 ms=1257
test/mutation/host-selector.test.ts:
SELECTOR_MUTATION_SEED 738466694
SELECTOR_MUTATION_RESULT seed=738466694 killed=10 survived=0
test/mutation/housekeeping-collectors.test.ts:
MUTATION_SEED seed=90734625 sample=20 candidates=414 excluded=5
MUTATION_RESULT seed=90734625 killed=20/20 ms=2155
test/mutation/housekeeping-engine.test.ts:
MUTATION_SEED seed=1844442166 sample=20 candidates=143 excluded=0
MUTATION_RESULT seed=1844442166 killed=20/20 ms=2765
test/mutation/hub-collaboration-closed.test.ts:
MUTATION_SEED {"seed":2071712545,"candidates":5,"sampled":["wake-guard-removed","dispatch-liveness-and","dispatch-liveness-negation","wake-guard-inverted"],"excluded":[]}
HUB_CLOSED_MUTATION seed=2071712545 killed= survived=
test/mutation/hub-text.test.ts:
MUTATION_SEED seed=1250815672 sample=8 candidates=16 excluded=0
MUTATION_RESULT seed=1250815672 killed=8/8 ms=3595
test/mutation/inbox-chat-question.test.ts:
MUTATION_SEED seed=1296690512 sample=12 candidates=18 excluded=0
MUTATION_RESULT seed=1296690512 killed=12/12 ms=1787
test/mutation/isolated-home.test.ts:
MUTATION_SEED seed=942639803 sample=16 candidates=24 excluded=0
MUTATION_RESULT seed=942639803 killed=16/16 ms=1535
test/mutation/main-question-guard.test.ts:
MUTATION_SEED seed=398461496 sample=24 candidates=43 excluded=0
MUTATION_RESULT seed=398461496 killed=24/24 ms=2220
test/mutation/main-question-release.test.ts:
MUTATION_SEED seed=168167145 sample=12 candidates=47 excluded=0
MUTATION_RESULT seed=168167145 killed=12/12 ms=2001
test/mutation/managed-call.test.ts:
MUTATION_SEED seed=281792167 sample=10 catalog=20 excluded=0
MANAGED_MUTATION_JSON seed=281792167 killed=10 survived=
test/mutation/manual-compact.test.ts:
MUTATION_SEED seed=650692728 sample=24 candidates=58 excluded=0
MUTATION_RESULT seed=650692728 killed=24/24 ms=14131
test/mutation/manual-layout.test.ts:
MUTATION_SEED seed=1461634823 sample=2 candidates=2 excluded=0
MUTATION_RESULT seed=1461634823 killed=2/2
test/mutation/manual.test.ts:
MUTATION_SEED seed=729231328 sample=16 candidates=35 excluded=0
MUTATION_RESULT seed=729231328 killed=16/16 ms=1567
test/mutation/merge-check.test.ts:
MUTATION_SEED seed=3091157559 sample=32 candidates=48 excluded=0
MUTATION_EQUIVALENT seed=undefined killed= survived=
MUTATION_RESULT seed=3091157559 killed=32/32 ms=43622
test/mutation/merge-notice-decision.test.ts:
MUTATION_SEED seed=1619995407 sample=12 candidates=16 excluded=0
MUTATION_RESULT seed=1619995407 killed=12/12 ms=1842
test/mutation/merge-turn.test.ts:
MUTATION_SEED seed=1875742703 sample=40 candidates=118 excluded=1
MUTATION_RESULT seed=1875742703 killed=40/40 ms=3649
test/mutation/misc-text.test.ts:
MUTATION_SEED seed=2076682755 sample=8 candidates=18 excluded=0
MUTATION_RESULT seed=2076682755 killed=8/8 ms=1121
test/mutation/mutation-closure.test.ts:
MUTATION_SEED seed=1735261613 sample=12 candidates=12 excluded=0
MUTATION_RESULT seed=1735261613 killed=12/12 ms=999
test/mutation/mutation-runner.test.ts:
MUTATION_SEED seed=540565222 sample=4 candidates=13 excluded=10
MUTATION_RESULT seed=540565222 killed=4/4 ms=25351
MUTATION_SEED seed=1327258512 sample=2 candidates=7 excluded=10
MUTATION_RESULT seed=1327258512 killed=2/2 ms=8205
MUTATION_SEED seed=440364763 sample=4 candidates=5 excluded=10
MUTATION_RESULT seed=440364763 killed=4/4 ms=16877
MUTATION_SEED seed=301005184 sample=4 candidates=11 excluded=10
MUTATION_RESULT seed=301005184 killed=4/4 ms=4997
MUTATION_SEED seed=1806715008 sample=2 candidates=16 excluded=10
MUTATION_RESULT seed=1806715008 killed=2/2 ms=19386
MUTATION_SEED seed=430516434 sample=2 candidates=32 excluded=10
MUTATION_RESULT seed=430516434 killed=1/2 ms=25793
MUTATION_FILE_FAILED file=mutation-runner.test.ts seed=540565222
test/mutation/mutation-safe.test.ts:
MUTATION_SEED seed=306553543 sample=6 candidates=15
MUTATION_RESULT seed=306553543 killed=6/6
test/mutation/notification-server.test.ts:
MUTATION_SEED seed=2061281761 sample=16 candidates=37 excluded=0
MUTATION_RESULT seed=2061281761 killed=16/16
test/mutation/notification-web.test.ts:
MUTATION_SEED seed=1840159075 sample=24 candidates=55 excluded=0
MUTATION_RESULT seed=1840159075 killed=24/24 ms=11831
test/mutation/omo-check-failure.test.ts:
MUTATION_SEED seed=64335248 sample=12 candidates=15 excluded=0
MUTATION_RESULT seed=64335248 killed=12/12 ms=655
test/mutation/omo-check-output.test.ts:
MUTATION_SEED seed=1588863755 sample=12 candidates=28 excluded=0
MUTATION_RESULT seed=1588863755 killed=12/12 ms=667
test/mutation/omo-status-notify.test.ts:
MUTATION_SEED seed=1167008276 sample=1 candidates=2 excluded=0
MUTATION_RESULT seed=1167008276 killed=1/1
test/mutation/onboarding-bootstrap.test.ts:
MUTATION_SEED seed=2082949707 sample=10 candidates=15 excluded=4
MUTATION_RESULT seed=2082949707 killed=10/10 ms=529
test/mutation/overlap-policy.test.ts:
MUTATION_SEED seed=2649016204 sample=64 candidates=73 excluded=1
MUTATION_EQUIVALENT seed=undefined killed= survived=
MUTATION_RESULT seed=2649016204 killed=64/64 ms=5467
test/mutation/owned-temp.test.ts:
MUTATION_SEED seed=1272747308 sample=12 candidates=12 excluded=0
MUTATION_RESULT seed=1272747308 killed=12/12 ms=953
test/mutation/package-shape.test.ts:
MUTATION_SEED seed=465847037 sample=20 candidates=47 excluded=0
MUTATION_RESULT seed=465847037 killed=20/20 ms=12946
test/mutation/pending-main-users.test.ts:
MUTATION_SEED seed=2032589317 sample=10 candidates=10 excluded=0
MUTATION_RESULT seed=2032589317 killed=10/10 ms=1475
test/mutation/private-dex.test.ts:
MUTATION_SEED seed=2336595 sample=12 candidates=26 excluded=0
MUTATION_RESULT seed=2336595 killed=12/12
test/mutation/private-git-scope.test.ts:
test/mutation/private-strings.test.ts:
MUTATION_SEED seed=842971000 sample=20 candidates=324 excluded=9
MUTATION_RESULT seed=842971000 killed=20/20 ms=19726
test/mutation/profile-icon.test.ts:
MUTATION_SEED seed=488845404 sample=16 candidates=59 excluded=1
MUTATION_RESULT seed=488845404 killed=16/16 ms=1535
test/mutation/profile-prompt.test.ts:
MUTATION_SEED seed=630792146 sample=16 candidates=39 excluded=10
MUTATION_RESULT seed=630792146 killed=16/16 ms=2064
test/mutation/profile-text.test.ts:
MUTATION_SEED seed=1218114066 sample=16 candidates=51 excluded=0
MUTATION_RESULT seed=1218114066 killed=16/16 ms=1748
test/mutation/profile-web.test.ts:
MUTATION_SEED seed=1742930493 sample=4 candidates=4 excluded=0
MUTATION_RESULT seed=1742930493 killed=4/4 ms=263
test/mutation/question-card-markdown-web.test.ts:
MUTATION_SEED seed=505343366 sample=16 candidates=39 excluded=0
MUTATION_RESULT seed=505343366 killed=16/16 ms=1660
test/mutation/question-deadlock.test.ts:
MUTATION_SEED seed=1857402663 sample=12 candidates=51 excluded=0
MUTATION_RESULT seed=1857402663 killed=12/12 ms=2005
test/mutation/question-input-split-web.test.ts:
MUTATION_SEED seed=26691365 sample=24 candidates=37 excluded=0
MUTATION_RESULT seed=26691365 killed=24/24 ms=2398
test/mutation/question-multiline-web.test.ts:
MUTATION_SEED seed=34031632 sample=24 candidates=36 excluded=1
MUTATION_RESULT seed=34031632 killed=24/24 ms=2352
test/mutation/question-rebind.test.ts:
MUTATION_SEED seed=558543622 sample=16 candidates=48 excluded=0
MUTATION_RESULT seed=558543622 killed=16/16 ms=2363
test/mutation/reconcile-stall.test.ts:
MUTATION_SEED seed=929229598 sample=20 candidates=99 excluded=2
MUTATION_RESULT seed=929229598 killed=20/20 ms=9381
test/mutation/reconcile-store.test.ts:
MUTATION_SEED seed=792196435 sample=20 candidates=23 excluded=1
MUTATION_RESULT seed=792196435 killed=20/20 ms=2999
test/mutation/reconcile-work.test.ts:
MUTATION_SEED seed=249343038 sample=20 candidates=174 excluded=0
MUTATION_RESULT seed=249343038 killed=20/20 ms=3727
test/mutation/release-pack.test.ts:
MUTATION_SEED seed=1572217477 sample=20 candidates=97 excluded=1
MUTATION_RESULT seed=1572217477 killed=20/20 ms=15327
test/mutation/release-publish.test.ts:
MUTATION_SEED seed=1030898856 sample=20 candidates=114 excluded=8
MUTATION_RESULT seed=1030898856 killed=20/20
test/mutation/replacement-question-ids.test.ts:
MUTATION_SEED seed=1562999220 sample=12 candidates=18 excluded=0
MUTATION_RESULT seed=1562999220 killed=12/12 ms=1575
test/mutation/required-question-resume.test.ts:
MUTATION_SEED seed=340810947 sample=15 candidates=84 excluded=2 omo=/private/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/C/zgw-contract-engine/5.1.79-9bb4b14723b8ec6b.gen-9BQO3H/omo/5.1.79-zgw.9/node_modules/@code-yeongyu/senpi/dist/core/extensions/builtin/ask-user
MUTATION_RESULT seed=340810947 killed=15/15 ms=3529
test/mutation/rotate-main.test.ts:
MUTATION_SEED seed=1228369945 sample=20 candidates=133 excluded=0
MUTATION_RESULT seed=1228369945 killed=20/20 ms=12220
test/mutation/rotation-hold.test.ts:
MUTATION_SEED seed=372695408 sample=16 candidates=34 excluded=2
MUTATION_RESULT seed=372695408 killed=16/16 ms=3090
test/mutation/rotation-ownership.test.ts:
MUTATION_SEED seed=131757565 sample=16 candidates=62 excluded=1
MUTATION_RESULT seed=131757565 killed=16/16 ms=3036
test/mutation/rotation-recovery.test.ts:
MUTATION_SEED seed=586265343 sample=16 candidates=30 excluded=0
MUTATION_RESULT seed=586265343 killed=16/16
test/mutation/rotation-retry.test.ts:
MUTATION_SEED seed=508359885 sample=5 candidates=5 excluded=0
MUTATION_RESULT seed=508359885 killed=5/5 ms=948
test/mutation/rpc-host-gc.test.ts:
MUTATION_SEED seed=1847834933 sample=12 candidates=62 excluded=0
MUTATION_RESULT seed=1847834933 killed=12/12 ms=2057
test/mutation/runtime-generations.test.ts:
MUTATION_SEED seed=1432516822 sample=24 candidates=197 excluded=0
MUTATION_RESULT seed=1432516822 killed=24/24 ms=2427
test/mutation/runtime-paths.test.ts:
MUTATION_SEED seed=1679551872 sample=20 candidates=28 excluded=0
MUTATION_RESULT seed=1679551872 killed=20/20 ms=1920
test/mutation/scan-cache.test.ts:
test/mutation/scan-memory.test.ts:
test/mutation/schema-guard.test.ts:
MUTATION_SEED seed=1313066656 sample=16 candidates=124 excluded=5
MUTATION_RESULT seed=1313066656 killed=16/16 ms=2188
test/mutation/secret-scan.test.ts:
MUTATION_SEED seed=1508768198 sample=20 candidates=136 excluded=3
MUTATION_RESULT seed=1508768198 killed=20/20 ms=1747
test/mutation/security-baseline.test.ts:
MUTATION_SEED seed=1406009686 sample=20 candidates=174 excluded=0
MUTATION_RESULT seed=1406009686 killed=20/20 ms=3784
test/mutation/security-check.test.ts:
MUTATION_SEED seed=763854360 sample=16 candidates=277 excluded=13
MUTATION_RESULT seed=763854360 killed=16/16 ms=23268
test/mutation/security-scan-cli.test.ts:
MUTATION_SEED seed=780078789 sample=32 candidates=294 excluded=1
MUTATION_RESULT seed=780078789 killed=32/32 ms=11267
test/mutation/security-web.test.ts:
MUTATION_SEED seed=420445877 sample=24 candidates=241 excluded=0
MUTATION_RESULT seed=420445877 killed=24/24 ms=21882
test/mutation/server-text.test.ts:
MUTATION_SEED seed=1706932460 sample=6 candidates=6 excluded=0
MUTATION_RESULT seed=1706932460 killed=6/6 ms=628
test/mutation/settings-i18n-web.test.ts:
MUTATION_SEED seed=83038538 sample=12 candidates=55 excluded=0
MUTATION_RESULT seed=83038538 killed=12/12 ms=1138
test/mutation/settings-text.test.ts:
MUTATION_SEED seed=921409502 sample=8 candidates=26 excluded=0
MUTATION_RESULT seed=921409502 killed=8/8 ms=1558
test/mutation/setup-hint.test.ts:
MUTATION_SEED seed=511013454 sample=11 candidates=11
MUTATION_RESULT seed=511013454 killed=11/11
test/mutation/setup-wizard.test.ts:
MUTATION_SEED seed=1666624421 sample=24 candidates=37
MUTATION_RESULT seed=1666624421 killed=24/24
test/mutation/shortcuts-web.test.ts:
MUTATION_SEED seed=770737538 sample=12 candidates=24 excluded=0
MUTATION_RESULT seed=770737538 killed=12/12 ms=663
test/mutation/slash-ime.test.ts:
MUTATION_SEED seed=1806285326 sample=12 candidates=38 excluded=0
MUTATION_RESULT seed=1806285326 killed=12/12 ms=1290
test/mutation/stale-report.test.ts:
MUTATION_SEED seed=634119738 sample=12 candidates=19 excluded=0
MUTATION_RESULT seed=634119738 killed=12/12 ms=1629
test/mutation/test-split.test.ts:
MUTATION_SEED seed=393779725 sample=16 candidates=63 excluded=0
MUTATION_RESULT seed=393779725 killed=16/16 ms=1166
test/mutation/thinking-scope.test.ts:
MUTATION_SEED bug 369 work start level (src/work.ts, src/thinking-scope.ts) seed=662470503 sample=12 candidates=15
MUTATION_RESULT bug 369 work start level (src/work.ts, src/thinking-scope.ts) seed=662470503 killed=12/12 ms=2201
MUTATION_SEED bug 369 rotation level carry (src/hub.ts, src/thinking-scope.ts) seed=374903482 sample=12 candidates=18
MUTATION_RESULT bug 369 rotation level carry (src/hub.ts, src/thinking-scope.ts) seed=374903482 killed=12/12 ms=2466
MUTATION_SEED bug 369 level readers (src/thinking-scope.ts) seed=740593238 sample=12 candidates=21
MUTATION_RESULT bug 369 level readers (src/thinking-scope.ts) seed=740593238 killed=12/12 ms=2114
MUTATION_SEED bug 432 fallback rung level (src/thinking-scope.ts, src/hub.ts, src/work.ts) seed=1906443099 sample=2 candidates=2
MUTATION_RESULT bug 432 fallback rung level (src/thinking-scope.ts, src/hub.ts, src/work.ts) seed=1906443099 killed=2/2 ms=577
test/mutation/thread-gateway-schema.test.ts:
MUTATION_SEED seed=1714653083 sample=12 candidates=50 excluded=0
MUTATION_RESULT seed=1714653083 killed=12/12 ms=1131
test/mutation/tooltip-web.test.ts:
MUTATION_SEED seed=610303058 sample=16 candidates=18 excluded=0
MUTATION_RESULT seed=610303058 killed=16/16 ms=884
test/mutation/tour-web.test.ts:
MUTATION_SEED seed=1233538700 sample=16 candidates=175 excluded=0
MUTATION_RESULT seed=1233538700 killed=16/16 ms=1185
test/mutation/tree-check.test.ts:
MUTATION_SEED seed=1700658124 sample=16 candidates=38 excluded=0
MUTATION_RESULT seed=1700658124 killed=16/16 ms=1221
test/mutation/turn-stats-extension.test.ts:
MUTATION_SEED seed=1848014273 sample=16 candidates=82
MUTATION_RESULT seed=1848014273 killed=16/16
test/mutation/turn-stats-web.test.ts:
MUTATION_SEED seed=1032742951 sample=12 candidates=37
MUTATION_RESULT seed=1032742951 killed=12/12
test/mutation/turn-stats.test.ts:
MUTATION_SEED seed=842957796 sample=12 candidates=62
MUTATION_RESULT seed=842957796 killed=12/12
test/mutation/ui-language.test.ts:
MUTATION_SEED seed=576262860 sample=12 candidates=27 excluded=1
MUTATION_RESULT seed=576262860 killed=12/12 ms=1177
test/mutation/update-check.test.ts:
MUTATION_SEED seed=700823868 sample=16 candidates=133 excluded=3
MUTATION_RESULT seed=700823868 killed=16/16 ms=2011
test/mutation/update-handoff.test.ts:
MUTATION_SEED seed=1582580171 sample=24 candidates=72 excluded=0
MUTATION_RESULT seed=1582580171 killed=24/24 ms=2336
test/mutation/update-helper.test.ts:
MUTATION_SEED seed=1760768623 sample=20 candidates=298 excluded=2
MUTATION_RESULT seed=1760768623 killed=20/20 ms=2463
test/mutation/update-text.test.ts:
MUTATION_SEED seed=1529133044 sample=8 candidates=30 excluded=0
MUTATION_RESULT seed=1529133044 killed=8/8 ms=895
test/mutation/update-web.test.ts:
MUTATION_SEED seed=186563424 sample=16 candidates=113 excluded=0
MUTATION_RESULT seed=186563424 killed=16/16 ms=890
test/mutation/usage-command.test.ts:
MUTATION_SEED seed=78381198 sample=16 candidates=96 excluded=0
MUTATION_RESULT seed=78381198 killed=16/16 ms=1643
test/mutation/version.test.ts:
MUTATION_SEED seed=664012199 sample=6 candidates=6 excluded=0
MUTATION_RESULT seed=664012199 killed=6/6 ms=651
test/mutation/voice-host.test.ts:
MUTATION_SEED seed=144860202 sample=12 candidates=35 excluded=5 budgetMs=325000 mutantLimitMs=90000
MUTATION_RESULT seed=144860202 killed=12/12 ms=177730
test/mutation/voice-install.test.ts:
MUTATION_SEED seed=2056042647 slice=none sample=16 candidates=122 excluded=0
MUTATION_RESULT seed=2056042647 killed=16/16 ms=3164
test/mutation/voice-setting.test.ts:
MUTATION_SEED seed=1968660093 sample=16 candidates=69 excluded=0
MUTATION_RESULT seed=1968660093 killed=16/16 ms=1605
test/mutation/voice-web.test.ts:
MUTATION_SEED seed=154262832 sample=16 candidates=33 excluded=0
MUTATION_RESULT seed=154262832 killed=16/16 ms=906
test/mutation/web-card-lines.test.ts:
MUTATION_SEED seed=1467201660 sample=16 candidates=23 excluded=2
MUTATION_RESULT seed=1467201660 killed=16/16 ms=1716
test/mutation/web-i18n-c.test.ts:
MUTATION_SEED seed=551595328 sample=16 candidates=53 excluded=0
MUTATION_RESULT seed=551595328 killed=16/16 ms=1344
test/mutation/work-bounds.test.ts:
MUTATION_SEED seed=1155965973 sample=20 candidates=92 excluded=1
MUTATION_RESULT seed=1155965973 killed=20/20 ms=3778
test/mutation/work-id-copy-web.test.ts:
MUTATION_SEED seed=649984017 sample=12 candidates=23 excluded=0
MUTATION_RESULT seed=649984017 killed=12/12 ms=695
test/mutation/work-model.test.ts:
MUTATION_SEED seed=386256470 sample=24 candidates=149 excluded=5
MUTATION_RESULT seed=386256470 killed=24/24 ms=4250
test/mutation/work-notice.test.ts:
MUTATION_SEED seed=1517653609 sample=9 candidates=9 excluded=0
MUTATION_RESULT seed=1517653609 killed=9/9 ms=1251
test/mutation/work-question-handoff.test.ts:
MUTATION_SEED seed=175379508 sample=16 candidates=164 excluded=0
MUTATION_RESULT seed=175379508 killed=15/16 ms=4062
MUTATION_FILE_FAILED file=work-question-handoff.test.ts seed=175379508
test/mutation/work-question-release.test.ts:
MUTATION_SEED seed=866218106 sample=12 candidates=36 excluded=0
MUTATION_RESULT seed=866218106 killed=12/12 ms=2039
test/mutation/work-reconnect.test.ts:
MUTATION_SEED seed=831132838 sample=12 candidates=14 excluded=0
MUTATION_RESULT seed=831132838 killed=12/12 ms=2355
test/mutation/work-watch-compaction-log.test.ts:
MUTATION_SEED seed=2081888074 sample=8 candidates=28 excluded=2
MUTATION_RESULT seed=2081888074 killed=8/8 ms=1683
test/mutation/work-watch-interrupt.test.ts:
MUTATION_SEED seed=1797497366 sample=10 candidates=10 excluded=0
MUTATION_RESULT seed=1797497366 killed=10/10 ms=1053
MUTATION_RUN files=292 passed=290 failed=2 timedOut=0 notRun=0 seconds=2809
```
