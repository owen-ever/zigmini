# 1.1.0-beta.5 local checks

- Release commit: `068f37c2` on branch `release/1.1.0-beta.5` (base origin/dev `fff25d1e`). Date: 2026-11-14 KST.
- Environment: clean `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG`, every heavy command through `bun run heavy <kind> -- ...`. The default security baseline lookup was used (no baseline override).
- Android code is unchanged in this release (only versionName/versionCode), so `./android/build.sh test` was not run, as the release instruction says. `scripts/release-pack.ts` builds the signed APK.

## Results

| Command | Result |
| --- | --- |
| `bun run heavy test -- bun run test:all` (tsc + unit) | tsc pass; unit shared 5116 pass, 1 fail (bug 339); alone files 4/4 pass. The contract stage did not start because the unit stage failed. |
| `bun run heavy test -- bun run test:contract` | shared 286 pass, 1 skip, 0 fail (91 files); alone files 3/3 pass |
| `bun run heavy mutation -- bun run test:mutation` | 247 files: files=247 passed=240 failed=7 timedOut=0 notRun=0 seconds=2142 |
| `./bin/zigmini scan . --scope all` | exit 0, 0 findings (baseline revision 4, verified) |

## Failures and their known causes

Each failing test was run again (same seed for mutation files) in a clean detached worktree of origin/dev `fff25d1e`. Every result was the same.

| Failure | Seed | Cause | Same on clean origin/dev |
| --- | --- | --- | --- |
| unit `test/unit/attachment-api.test.ts` "real WS hello reports the host-file capability only when declared and available" | - | bug 339 (`omo_requester_unavailable`: no engine set, the old `~/.zigmini-gateway/omo` folder is missing) | yes |
| mutation `agent-collaboration-gaps-counterexample.test.ts` | 2001801284 | bug 339 (`omo_requester_unavailable`) | yes |
| mutation `agent-collaboration-gaps-engine.test.ts` | 3331396188 | bug 339 (`omo_requester_unavailable`) | yes |
| mutation `agent-collaboration-gaps-restart.test.ts` | 3819080453 | bug 339 (`omo_requester_unavailable`) | yes |
| mutation `harness-mcp-isolation.test.ts` | 1199578063 | bug 339 (`omo_requester_unavailable`, `omo=omo`) | yes |
| mutation `required-question-resume.test.ts` | none (stops before sampling) | bug 339 (`realpath('omo')` ENOENT: no engine set) | yes |
| mutation `agent-tool-aside.test.ts` | 104492461 | bug 331: survivor `host/omo-bridge/agent-aside.ts` statement deletion of `return { out: "aside_output_invalid", session };` (19/20 killed) | yes |
| mutation `agent-collaboration-web.test.ts` | 2145259927 | bug 336: survivor `web/collaboration.js` logical flip of `targetAgent: isText(row.targetAgent) && row.targetAgent ? row.targetAgent : prior.targetAgent,` (23/24 killed) | yes |

The bug 335 mutation watchers (`reconcile-stall.test.ts`, `reconcile-work.test.ts`) passed. No failure is new in this release.

Replay: `ZGW_MUTATION_SEED=<seed> bun run test:mutation <file>`.

## Mutation seeds of this run (fresh random seeds)

| File | Seed | Result | Killed (when printed) |
| --- | --- | --- | --- |
| `agent-android.test.ts` | 512009094 | pass | 12/12 |
| `agent-api.test.ts` | 547063918 | pass | 16/16 |
| `agent-collaboration-admission.test.ts` | 3743981894 | pass |  |
| `agent-collaboration-api.test.ts` | 1069029253 | pass |  |
| `agent-collaboration-artifacts.test.ts` | 422049484 | pass |  |
| `agent-collaboration-baseline.test.ts` | 3448905859 | pass |  |
| `agent-collaboration-cancel.test.ts` | 2071874619 | pass |  |
| `agent-collaboration-extension.test.ts` | 1715159383 | pass |  |
| `agent-collaboration-f3.test.ts` | 322444490 | pass |  |
| `agent-collaboration-f4.test.ts` | 323971500 | pass |  |
| `agent-collaboration-final-reply.test.ts` | 3825897537 | pass |  |
| `agent-collaboration-fixture.test.ts` | 3949425552 | pass |  |
| `agent-collaboration-gaps-counterexample.test.ts` | 2001801284 | fail |  |
| `agent-collaboration-gaps-engine.test.ts` | 3331396188 | fail |  |
| `agent-collaboration-gaps-http.test.ts` | 1710696002 | pass |  |
| `agent-collaboration-gaps-race.test.ts` | 997391321 | pass |  |
| `agent-collaboration-gaps-restart.test.ts` | 3819080453 | fail |  |
| `agent-collaboration-hold-web.test.ts` | 909499 | pass | 24/24 |
| `agent-collaboration-lineage.test.ts` | 813837263 | pass |  |
| `agent-collaboration-mutable-core.test.ts` | 3982367831 | pass |  |
| `agent-collaboration-notice.test.ts` | 3174556508 | pass |  |
| `agent-collaboration-questions.test.ts` | 565089490 | pass |  |
| `agent-collaboration-read.test.ts` | 431391816 | pass |  |
| `agent-collaboration-recovery.test.ts` | 2000515393 | pass |  |
| `agent-collaboration-results.test.ts` | 105917705 | pass |  |
| `agent-collaboration-stop.test.ts` | 1235959526 | pass |  |
| `agent-collaboration-store.test.ts` | 1844546608 | pass |  |
| `agent-collaboration-terminal.test.ts` | 317188773 | pass |  |
| `agent-collaboration-tool-permission.test.ts` | 2968145561 | pass |  |
| `agent-collaboration-web.test.ts` | 2145259927 | fail | 23/24 |
| `agent-compaction.test.ts` | 1689706431 | pass | 10/10 |
| `agent-control.test.ts` | 1713881069 | pass | 40/40 |
| `agent-definition.test.ts` | 1639079386 | pass | 17/17 |
| `agent-draft-reopen.test.ts` | 1682080444 | pass | 13/13 |
| `agent-editor-update.test.ts` | 1004171528 | pass | 12/12 |
| `agent-files.test.ts` | 367646983 | pass | 8/8 |
| `agent-history.test.ts` | 630987664 | pass | 15/15 |
| `agent-list-tool.test.ts` | 150723911 | pass | 5/5 |
| `agent-maintenance.test.ts` | 1702457296 | pass | 18/18 |
| `agent-migration.test.ts` | 782076275 | pass |  |
| `agent-name.test.ts` | 76259642 | pass | 16/16 |
| `agent-request-rules.test.ts` | 1474106640 | pass | 16/16 |
| `agent-rules-ids.test.ts` | 730654580 | pass | 20/20 |
| `agent-rules.test.ts` | 1959290444 | pass | 16/16 |
| `agent-session.test.ts` | 1145733504 | pass | 16/16 |
| `agent-store-columns.test.ts` | 1203913385 | pass | 14/14 |
| `agent-tool-adapters.test.ts` | 589754779 | pass | 20/20 |
| `agent-tool-aside.test.ts` | 104492461 | fail | 19/20 |
| `agent-tool-catalog.test.ts` | 120323939 | pass | 20/20 |
| `agent-tool-client-origin.test.ts` | 78363056 | pass | 16/16 |
| `agent-tool-continuation-action.test.ts` | 61748213 | pass | 20/20 |
| `agent-tool-delivery-recovery.test.ts` | 394960168 | pass | 20/20 |
| `agent-tool-edit.test.ts` | 740800996 | pass | 20/20 |
| `agent-tool-execution.test.ts` | 996016517 | pass | 20/20 |
| `agent-tool-held.test.ts` | 1751053808 | pass | 20/20 |
| `agent-tool-migration.test.ts` | 2031678832 | pass | 20/20 |
| `agent-tool-packaging.test.ts` | 1691704411 | pass | 16/16 |
| `agent-tool-permissions-ledger.test.ts` | 1285380900 | pass | 16/16 |
| `agent-tool-request.test.ts` | 1476652857 | pass | 20/20 |
| `agent-tool-resume.test.ts` | 785061557 | pass | 20/20 |
| `agent-tool-web-names.test.ts` | 1176281349 | pass | 24/24 |
| `agent-tool-web.test.ts` | 534735179 | pass | 24/24 |
| `agent-web.test.ts` | 1739270812 | pass | 24/24 |
| `android-build-lock-cleanup.test.ts` | 1870951813 | pass | 6/6 |
| `android-build-lock.test.ts` | 1359743312 | pass | 10/10 |
| `android-release-signing.test.ts` | 2026315461 | pass | 10/10 |
| `app-download-web.test.ts` | 1562000334 | pass | 16/16 |
| `app-download.test.ts` | 592662960 | pass | 16/16 |
| `attachment-admission.test.ts` | 2217047085 | pass |  |
| `attachment-api-b.test.ts` | 1971148193 | pass |  |
| `attachment-api.test.ts` | 3725474591 | pass |  |
| `attachment-candidate.test.ts` | 3577288559 | pass |  |
| `attachment-compose.test.ts` | 953885717 | pass |  |
| `attachment-contract.test.ts` | 1801076989 | pass |  |
| `attachment-engine.test.ts` | 1755496347 | pass |  |
| `attachment-lifecycle.test.ts` | 835820339 | pass |  |
| `attachment-live-q03-auth.test.ts` | 1708063680 | pass |  |
| `attachment-live-q03-bootstrap.test.ts` | 272267960 | pass |  |
| `attachment-live-q03-cli.test.ts` | 1198228863 | pass |  |
| `attachment-live-q03-coverage.test.ts` | 557368322 | pass |  |
| `attachment-live-q03-env.test.ts` | 221998956 | pass |  |
| `attachment-live-q03-evidence.test.ts` | 408441643 | pass |  |
| `attachment-live-q03-host-network.test.ts` | 1768904236 | pass |  |
| `attachment-live-q03-relay.test.ts` | 1209506209 | pass |  |
| `attachment-live-q03-runtime.test.ts` | 1709988554 | pass |  |
| `attachment-live-q03-sdk.test.ts` | 488716140 | pass |  |
| `attachment-live-q03-secret.test.ts` | 65695801 | pass |  |
| `attachment-live-q03-spawn.test.ts` | 1025424418 | pass |  |
| `attachment-live-q03-tool-guard.test.ts` | 563229718 | pass |  |
| `attachment-live-q03-transport.test.ts` | 339215287 | pass |  |
| `attachment-live-q03.test.ts` | 2085229396 | pass |  |
| `attachment-pdf-budget.test.ts` | 3047843379 | pass |  |
| `attachment-protocol.test.ts` | 967153376 | pass |  |
| `attachment-q03-offline-host.test.ts` | 1326244813 | pass |  |
| `attachment-q03-ps-broker.test.ts` | 1950277279 | pass |  |
| `attachment-q03-sdk-broker.test.ts` | 1812386753 | pass |  |
| `attachment-q03-sdk-proxy.test.ts` | 907962344 | pass |  |
| `attachment-read-ocr.test.ts` | 984462051 | pass |  |
| `attachment-store.test.ts` | 750695821 | pass |  |
| `blocked-main-question.test.ts` | 1577715954 | pass | 12/12 |
| `bridge-ascii-json.test.ts` | 420373211 | pass | 4/4 |
| `card-bind-web.test.ts` | 202447530 | pass | 8/8 |
| `chat-labels-web.test.ts` | 795988869 | pass | 12/12 |
| `chat-order-web.test.ts` | 2067248658 | pass | 12/12 |
| `chat-overflow-web.test.ts` | 1379640606 | pass | 10/10 |
| `ci-workflow.test.ts` | 1130222771 | pass | 20/20 |
| `cli-access.test.ts` | 1396366731 | pass | 20/20 |
| `cli-doctor.test.ts` | 1450733077 | pass | 20/20 |
| `cli-launchd.test.ts` | 622737808 | pass | 20/20 |
| `cli-migrate.test.ts` | 1161070201 | pass | 20/20 |
| `cli-pair.test.ts` | 1147548375 | pass | 16/16 |
| `cli-setup.test.ts` | 348472077 | pass | 20/20 |
| `client-topics.test.ts` | 1521254858 | pass | 4/4 |
| `commands-text.test.ts` | 358028267 | pass | 8/8 |
| `compaction-deadlock.test.ts` | 1281985516 | pass | 16/16 |
| `compaction-failure-log.test.ts` | 1058835602 | pass | 16/16 |
| `compaction-live.test.ts` | 1471295860 | pass | 8/8 |
| `compaction-notices.test.ts` | 984025729 | pass | 8/8 |
| `consent.test.ts` | 740531824 | pass | 16/16 |
| `contract-engine.test.ts` | 270109097 | pass | 8/8 |
| `decision-reconcile.test.ts` | 1415205720 | pass | 16/16 |
| `deploy-script.test.ts` | 2052707948 | pass | 6/6 |
| `device-list-refresh.test.ts` | 517499138 | pass | 7/7 |
| `diagram-web.test.ts` | 1283225868 | pass | 16/16 |
| `docker-image-check.test.ts` | 1234552661 | pass | 15/15 |
| `docker-timeout.test.ts` | 801426833 | pass |  |
| `document-package.test.ts` | 1691867088 | pass | 15/15 |
| `document-prepare.test.ts` | 1699194715 | pass |  |
| `document-reader.test.ts` | 109182110 | pass |  |
| `engine-5148-compaction.test.ts` | 2007541331 | pass | 2/2 |
| `engine-5148-provenance.test.ts` | 30284421 | pass | 4/4 |
| `engine-5148-recovery.test.ts` | 1953543692 | pass | 10/10 |
| `engine-5151-failover.test.ts` | 1838461612 | pass | 19/19 |
| `engine-5151-memory-receipts.test.ts` | 1884731506 | pass | 5/5 |
| `engine-5151-terra.test.ts` | 1039541097 | pass | 6/6 |
| `engine-adapter.test.ts` | 1992751973 | pass | 16/16 |
| `engine-apply-replace.test.ts` | 1136735373 | pass | 10/10 |
| `engine-compaction-intent.test.ts` | 1402727496 | pass | 8/8 |
| `engine-compaction-model.test.ts` | 2101216661 | pass | 8/8 |
| `engine-compaction-package.test.ts` | 651214732 | pass | 8/8 |
| `engine-compaction-preservation.test.ts` | 2564313009 | pass | 8/8 |
| `engine-compaction-refusal.test.ts` | 267820043 | pass | 8/8 |
| `engine-image-replay.test.ts` | 907568102 | pass | 3/3 |
| `engine-install.test.ts` | 1118801315 | pass | 16/16 |
| `engine-phantom-attach.test.ts` | 1946688941 | pass | 10/10 |
| `engine-question-capability.test.ts` | 1620975880 | pass | 10/10 |
| `engine-request-rules.test.ts` | 187911560 | pass | 7/7 |
| `engine-revision.test.ts` | 1402171789 | pass | 14/14 |
| `engine-rpc-socket.test.ts` | 1190615756 | pass | 10/10 |
| `engine-turn-stats.test.ts` | 1768438786 | pass | 16/16 |
| `enroll-web.test.ts` | 741945576 | pass | 16/16 |
| `enroll.test.ts` | 2040043321 | pass | 16/16 |
| `forced-rotation.test.ts` | 1478583373 | pass | 16/16 |
| `formal-verification.test.ts` | 1461936967 | pass | 16/16 |
| `frame-socket.test.ts` | 616920007 | pass | 20/20 |
| `fresh-install-check.test.ts` | 1280568159 | pass | 20/20 |
| `gc-web.test.ts` | 2104425388 | pass | 16/16 |
| `gc.test.ts` | 2087963589 | pass | 20/20 |
| `generation-recovery.test.ts` | 207460582 | pass | 20/20 |
| `harness-mcp-isolation.test.ts` | 1199578063 | fail |  |
| `heavy-slot.test.ts` | 1237285156 | pass | 16/16 |
| `host-selector.test.ts` | 203527787 | pass | 10/10 |
| `housekeeping-collectors.test.ts` | 796245324 | pass | 20/20 |
| `housekeeping-engine.test.ts` | 842100327 | pass | 20/20 |
| `hub-collaboration-closed.test.ts` | 990999973 | pass |  |
| `hub-text.test.ts` | 817024156 | pass | 8/8 |
| `inbox-chat-question.test.ts` | 305233259 | pass | 12/12 |
| `isolated-home.test.ts` | 290706048 | pass | 16/16 |
| `main-question-release.test.ts` | 1167435683 | pass | 12/12 |
| `managed-call.test.ts` | 4157001558 | pass |  |
| `manual-compact.test.ts` | 285975093 | pass | 24/24 |
| `manual.test.ts` | 1079028313 | pass | 16/16 |
| `misc-text.test.ts` | 1777661583 | pass | 8/8 |
| `mutation-closure.test.ts` | 322198522 | pass | 12/12 |
| `mutation-runner.test.ts` | 713902000 | pass | 4/4 |
| `mutation-safe.test.ts` | 472172343 | pass | 6/6 |
| `notification-server.test.ts` | 304701807 | pass | 16/16 |
| `notification-web.test.ts` | 415527995 | pass | 24/24 |
| `omo-check-failure.test.ts` | 2134043850 | pass | 12/12 |
| `omo-check-output.test.ts` | 933630491 | pass | 12/12 |
| `omo-status-notify.test.ts` | 983012863 | pass | 1/1 |
| `onboarding-bootstrap.test.ts` | 265782335 | pass | 10/10 |
| `overlap-policy.test.ts` | 2447467568 | pass | 64/64 |
| `package-shape.test.ts` | 2017223774 | pass | 20/20 |
| `pending-main-users.test.ts` | 489218899 | pass | 10/10 |
| `private-dex.test.ts` | 3098342427 | pass | 12/12 |
| `private-git-scope.test.ts` | 995604416 | pass | 9/9 |
| `private-strings.test.ts` | 828001646 | pass | 20/20 |
| `profile-icon.test.ts` | 389013469 | pass | 16/16 |
| `profile-prompt.test.ts` | 1051531851 | pass | 16/16 |
| `profile-text.test.ts` | 503691684 | pass | 16/16 |
| `profile-web.test.ts` | 1175771982 | pass | 4/4 |
| `question-card-markdown-web.test.ts` | 830223499 | pass | 16/16 |
| `question-deadlock.test.ts` | 577213956 | pass | 12/12 |
| `question-rebind.test.ts` | 461873295 | pass | 16/16 |
| `reconcile-stall.test.ts` | 1508605051 | pass | 20/20 |
| `reconcile-store.test.ts` | 1211364032 | pass | 20/20 |
| `reconcile-work.test.ts` | 1772585072 | pass | 20/20 |
| `release-pack.test.ts` | 98990390 | pass | 20/20 |
| `release-publish.test.ts` | 1956663168 | pass | 20/20 |
| `replacement-question-ids.test.ts` | 1232466995 | pass | 12/12 |
| `required-question-resume.test.ts` | none | fail |  |
| `rotate-main.test.ts` | 905763922 | pass | 20/20 |
| `rotation-hold.test.ts` | 1977244972 | pass | 16/16 |
| `rotation-ownership.test.ts` | 1732284895 | pass | 16/16 |
| `rotation-recovery.test.ts` | 1024500025 | pass | 16/16 |
| `rotation-retry.test.ts` | 188207526 | pass | 5/5 |
| `rpc-host-gc.test.ts` | 716965729 | pass | 12/12 |
| `runtime-generations.test.ts` | 2013341380 | pass | 24/24 |
| `runtime-paths.test.ts` | 1956583286 | pass | 20/20 |
| `schema-guard.test.ts` | 135435009 | pass | 16/16 |
| `secret-scan.test.ts` | 335713264 | pass | 20/20 |
| `security-baseline.test.ts` | 2101536201 | pass | 20/20 |
| `security-check.test.ts` | 830732929 | pass | 16/16 |
| `security-scan-cli.test.ts` | 1875527587 | pass | 24/24 |
| `security-web.test.ts` | 1848042966 | pass | 24/24 |
| `server-text.test.ts` | 1795678822 | pass | 6/6 |
| `settings-i18n-web.test.ts` | 1475915268 | pass | 12/12 |
| `settings-text.test.ts` | 1833239046 | pass | 8/8 |
| `setup-hint.test.ts` | 1042371326 | pass | 11/11 |
| `setup-wizard.test.ts` | 1662205630 | pass | 24/24 |
| `shortcuts-web.test.ts` | 180114523 | pass | 12/12 |
| `stale-report.test.ts` | 931665132 | pass | 12/12 |
| `test-split.test.ts` | 1190906600 | pass | 16/16 |
| `thread-gateway-schema.test.ts` | 1971236558 | pass | 12/12 |
| `tooltip-web.test.ts` | 1403923896 | pass | 16/16 |
| `tour-web.test.ts` | 675524972 | pass | 16/16 |
| `turn-stats-web.test.ts` | 97852105 | pass | 12/12 |
| `turn-stats.test.ts` | 1627316406 | pass | 12/12 |
| `ui-language.test.ts` | 1181642478 | pass | 12/12 |
| `update-check.test.ts` | 151029764 | pass | 16/16 |
| `update-handoff.test.ts` | 1916048985 | pass | 24/24 |
| `update-helper.test.ts` | 537975632 | pass | 20/20 |
| `update-text.test.ts` | 1837588098 | pass | 8/8 |
| `update-web.test.ts` | 1900216712 | pass | 16/16 |
| `usage-command.test.ts` | 985437997 | pass | 16/16 |
| `version.test.ts` | 1446469619 | pass | 6/6 |
| `voice-host.test.ts` | 1178478279 | pass | 12/12 |
| `voice-install.test.ts` | 494601839 | pass | 16/16 |
| `voice-setting.test.ts` | 441158295 | pass | 16/16 |
| `voice-web.test.ts` | 1289754355 | pass | 16/16 |
| `web-i18n-c.test.ts` | 163758091 | pass | 16/16 |
| `work-id-copy-web.test.ts` | 1588186215 | pass | 12/12 |
| `work-question-handoff.test.ts` | 989855752 | pass | 16/16 |
| `work-question-release.test.ts` | 364676856 | pass | 12/12 |
| `work-reconnect.test.ts` | 1813913630 | pass | 12/12 |
| `work-watch-interrupt.test.ts` | 625911814 | pass | 10/10 |

## Production home check

`find ~/.zigmini -newer <start marker> -not -path '*/heavy-slots*'` after the runs lists only the running production gateway's own log, database and transcript files (`logs/gateway.log`, `logs/bridge.log`, `data/gateway.sqlite`, `data/gateway.sqlite-wal`, `data/transcripts/main/<date>.jsonl`). The tests used isolated temporary homes; no test file was written under `~/.zigmini`.
