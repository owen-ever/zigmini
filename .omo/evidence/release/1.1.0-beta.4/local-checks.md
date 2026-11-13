# 1.1.0-beta.4: local checks on the release commit

- Release branch `release/1.1.0-beta.4`, release commit 4e5d9c2a on origin/dev 2f265322. The code differs from origin/dev only in `package.json` and `android/app/build.gradle.kts` (version values).
- Environment: clean `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG`, every heavy command through `bun run heavy <kind> -- ...`. The default security baseline lookup was used (no baseline override).
- Date: 2026-11-13 KST.

## Results

| Check | Result |
| --- | --- |
| `bun run heavy test -- bun run test:all` (tsc + unit) | tsc pass; unit shared 5100 pass, 1 fail (bug 339); alone files 4/4 pass. The contract stage did not start because the unit stage failed. |
| `bun run heavy test -- bun run test:contract` | shared 286 pass, 1 skip, 0 fail (91 files); alone files 3/3 pass |
| `bun run heavy android -- ./android/build.sh test` | BUILD SUCCESSFUL |
| `bun run heavy mutation -- bun run test:mutation` | 246 files: 239 pass, 7 fail, 0 timeout, 0 not run (1853 s) |
| `./bin/zigmini scan . --scope all` | exit 0, 0 findings |

## Failures and their known causes

Each failing file was run again with the same seed in a clean detached worktree of origin/dev 2f265322. Every result was the same.

| Failure | Seed | Cause | Same on clean origin/dev |
| --- | --- | --- | --- |
| unit `test/unit/attachment-api.test.ts` "real WS hello reports the host-file capability only when declared and available" | - | bug 339 (`omo_requester_unavailable`: no engine set, the old `~/.zigmini-gateway/omo` folder is missing) | yes |
| mutation `agent-collaboration-gaps-counterexample.test.ts` | 3725442486 | bug 339 (`omo_requester_unavailable`) | yes |
| mutation `agent-collaboration-gaps-engine.test.ts` | 573757606 | bug 339 (`omo_requester_unavailable`) | yes |
| mutation `agent-collaboration-gaps-restart.test.ts` | 3608744872 | bug 339 (`omo_requester_unavailable`) | yes |
| mutation `harness-mcp-isolation.test.ts` | 811890345 | bug 339 (`omo_requester_unavailable`, `omo=omo`) | yes |
| mutation `required-question-resume.test.ts` | none (stops before sampling) | bug 339 (`realpath('omo')` ENOENT: no engine set) | yes |
| mutation `agent-tool-aside.test.ts` | 790984856 | bug 340: survivor `host/omo-bridge/agent-aside.ts:305` statement deletion of `this.sessionEnded(current);` (19/20 killed) | yes |
| mutation `security-scan-cli.test.ts` | 2106003060 | bug 352 (new record): survivor `src/security/revision-probe.ts:90` boolean flip `if (settled) return false;` -> `return true;` (23/24 killed). The file is unchanged in this release (`git diff origin/main origin/dev -- src/security/revision-probe.ts` is empty). | yes |

Replay: `ZGW_MUTATION_SEED=<seed> bun test test/mutation/<file>`.

## Mutation seeds of this run (fresh random seeds)

| File | Seed | Result | Killed (when printed) |
| --- | --- | --- | --- |
| `agent-android.test.ts` | 2108829181 | pass | 12/12 |
| `agent-api.test.ts` | 566256028 | pass |  |
| `agent-collaboration-admission.test.ts` | 3764505593 | pass |  |
| `agent-collaboration-api.test.ts` | 1529995032 | pass |  |
| `agent-collaboration-artifacts.test.ts` | 2550234741 | pass |  |
| `agent-collaboration-baseline.test.ts` | 2085141966 | pass |  |
| `agent-collaboration-cancel.test.ts` | 3026158569 | pass |  |
| `agent-collaboration-extension.test.ts` | 3559153436 | pass |  |
| `agent-collaboration-f3.test.ts` | 2573135416 | pass |  |
| `agent-collaboration-f4.test.ts` | 3741158248 | pass |  |
| `agent-collaboration-final-reply.test.ts` | 287981436 | pass |  |
| `agent-collaboration-fixture.test.ts` | 841854226 | pass |  |
| `agent-collaboration-gaps-counterexample.test.ts` | 3725442486 | fail |  |
| `agent-collaboration-gaps-engine.test.ts` | 573757606 | fail |  |
| `agent-collaboration-gaps-http.test.ts` | 3731159465 | pass |  |
| `agent-collaboration-gaps-race.test.ts` | 4046235192 | pass |  |
| `agent-collaboration-gaps-restart.test.ts` | 3608744872 | fail |  |
| `agent-collaboration-hold-web.test.ts` | 850733976 | pass | 24/24 |
| `agent-collaboration-lineage.test.ts` | 106552318 | pass |  |
| `agent-collaboration-mutable-core.test.ts` | 3856030638 | pass |  |
| `agent-collaboration-notice.test.ts` | 2092532450 | pass |  |
| `agent-collaboration-questions.test.ts` | 3018940187 | pass |  |
| `agent-collaboration-read.test.ts` | 1330208650 | pass |  |
| `agent-collaboration-recovery.test.ts` | 1387310814 | pass |  |
| `agent-collaboration-results.test.ts` | 1378244436 | pass |  |
| `agent-collaboration-stop.test.ts` | 3319397867 | pass |  |
| `agent-collaboration-store.test.ts` | 2690849164 | pass |  |
| `agent-collaboration-terminal.test.ts` | 3215491004 | pass |  |
| `agent-collaboration-tool-permission.test.ts` | 3043889489 | pass |  |
| `agent-collaboration-web.test.ts` | 1222474426 | pass | 24/24 |
| `agent-compaction.test.ts` | 34186477 | pass |  |
| `agent-control.test.ts` | 1068705798 | pass |  |
| `agent-definition.test.ts` | 1609416142 | pass |  |
| `agent-draft-reopen.test.ts` | 369063670 | pass | 13/13 |
| `agent-editor-update.test.ts` | 206533041 | pass | 12/12 |
| `agent-files.test.ts` | 1428121641 | pass |  |
| `agent-history.test.ts` | 1643520976 | pass |  |
| `agent-list-tool.test.ts` | 1620671457 | pass | 5/5 |
| `agent-maintenance.test.ts` | 1895117238 | pass |  |
| `agent-migration.test.ts` | 2053167422 | pass |  |
| `agent-name.test.ts` | 944353659 | pass | 16/16 |
| `agent-request-rules.test.ts` | 1953660980 | pass | 16/16 |
| `agent-rules-ids.test.ts` | 224730972 | pass | 20/20 |
| `agent-rules.test.ts` | 258105746 | pass | 16/16 |
| `agent-session.test.ts` | 504189178 | pass |  |
| `agent-store-columns.test.ts` | 26641430 | pass |  |
| `agent-tool-adapters.test.ts` | 437693961 | pass | 20/20 |
| `agent-tool-aside.test.ts` | 790984856 | fail | 19/20 |
| `agent-tool-catalog.test.ts` | 920804529 | pass | 20/20 |
| `agent-tool-client-origin.test.ts` | 697688820 | pass | 16/16 |
| `agent-tool-continuation-action.test.ts` | 422712113 | pass | 20/20 |
| `agent-tool-delivery-recovery.test.ts` | 31804182 | pass | 20/20 |
| `agent-tool-edit.test.ts` | 572297608 | pass | 20/20 |
| `agent-tool-execution.test.ts` | 2129485242 | pass | 20/20 |
| `agent-tool-held.test.ts` | 862862977 | pass | 20/20 |
| `agent-tool-migration.test.ts` | 1888674708 | pass | 20/20 |
| `agent-tool-packaging.test.ts` | 224416077 | pass | 16/16 |
| `agent-tool-permissions-ledger.test.ts` | 250077880 | pass | 16/16 |
| `agent-tool-request.test.ts` | 190091286 | pass | 20/20 |
| `agent-tool-resume.test.ts` | 493446128 | pass | 20/20 |
| `agent-tool-web-names.test.ts` | 699772585 | pass | 24/24 |
| `agent-tool-web.test.ts` | 340280089 | pass | 24/24 |
| `agent-web.test.ts` | 618288019 | pass | 24/24 |
| `android-build-lock-cleanup.test.ts` | 1329662612 | pass | 6/6 |
| `android-build-lock.test.ts` | 1051190442 | pass | 10/10 |
| `android-release-signing.test.ts` | 519814537 | pass | 10/10 |
| `app-download-web.test.ts` | 1420671425 | pass | 16/16 |
| `app-download.test.ts` | 1326937695 | pass | 16/16 |
| `attachment-admission.test.ts` | 1672186547 | pass |  |
| `attachment-api-b.test.ts` | 1354196652 | pass |  |
| `attachment-api.test.ts` | 46504372 | pass |  |
| `attachment-candidate.test.ts` | 1892992757 | pass |  |
| `attachment-compose.test.ts` | 1508097370 | pass |  |
| `attachment-contract.test.ts` | 1330322236 | pass |  |
| `attachment-engine.test.ts` | 4287728981 | pass |  |
| `attachment-lifecycle.test.ts` | 2045168777 | pass |  |
| `attachment-live-q03-auth.test.ts` | 1743813370 | pass |  |
| `attachment-live-q03-bootstrap.test.ts` | 467925293 | pass |  |
| `attachment-live-q03-cli.test.ts` | 2040969030 | pass |  |
| `attachment-live-q03-coverage.test.ts` | 367948463 | pass |  |
| `attachment-live-q03-env.test.ts` | 1719143644 | pass |  |
| `attachment-live-q03-evidence.test.ts` | 321162263 | pass |  |
| `attachment-live-q03-host-network.test.ts` | 1247990653 | pass |  |
| `attachment-live-q03-relay.test.ts` | 1267700649 | pass |  |
| `attachment-live-q03-runtime.test.ts` | 749989598 | pass |  |
| `attachment-live-q03-sdk.test.ts` | 1466671487 | pass |  |
| `attachment-live-q03-secret.test.ts` | 1855019210 | pass |  |
| `attachment-live-q03-spawn.test.ts` | 1153880074 | pass |  |
| `attachment-live-q03-tool-guard.test.ts` | 306070308 | pass |  |
| `attachment-live-q03-transport.test.ts` | 1353002521 | pass |  |
| `attachment-live-q03.test.ts` | 1002217368 | pass |  |
| `attachment-pdf-budget.test.ts` | 3794354187 | pass |  |
| `attachment-protocol.test.ts` | 1724509128 | pass |  |
| `attachment-q03-offline-host.test.ts` | 513898411 | pass |  |
| `attachment-q03-ps-broker.test.ts` | 2123210507 | pass |  |
| `attachment-q03-sdk-broker.test.ts` | 1293431564 | pass |  |
| `attachment-q03-sdk-proxy.test.ts` | 1232342353 | pass |  |
| `attachment-read-ocr.test.ts` | 4274010160 | pass |  |
| `attachment-store.test.ts` | 2575744916 | pass |  |
| `blocked-main-question.test.ts` | 808083411 | pass | 12/12 |
| `bridge-ascii-json.test.ts` | 358260157 | pass | 4/4 |
| `card-bind-web.test.ts` | 1233440077 | pass | 8/8 |
| `chat-labels-web.test.ts` | 206315489 | pass | 12/12 |
| `chat-order-web.test.ts` | 1883887221 | pass | 12/12 |
| `chat-overflow-web.test.ts` | 403734788 | pass | 10/10 |
| `ci-workflow.test.ts` | 1977238965 | pass | 20/20 |
| `cli-access.test.ts` | 1047183280 | pass | 20/20 |
| `cli-doctor.test.ts` | 1135713532 | pass | 20/20 |
| `cli-launchd.test.ts` | 576488152 | pass | 20/20 |
| `cli-migrate.test.ts` | 364958539 | pass | 20/20 |
| `cli-pair.test.ts` | 1352274288 | pass | 16/16 |
| `cli-setup.test.ts` | 1892558718 | pass | 20/20 |
| `client-topics.test.ts` | 2087027668 | pass | 4/4 |
| `commands-text.test.ts` | 2098443147 | pass | 8/8 |
| `compaction-deadlock.test.ts` | 276226590 | pass | 16/16 |
| `compaction-failure-log.test.ts` | 382753910 | pass | 16/16 |
| `compaction-live.test.ts` | 2313405274 | pass | 8/8 |
| `compaction-notices.test.ts` | 972094743 | pass | 8/8 |
| `consent.test.ts` | 1704080171 | pass | 16/16 |
| `contract-engine.test.ts` | 2064873844 | pass | 8/8 |
| `decision-reconcile.test.ts` | 1111775312 | pass | 16/16 |
| `deploy-script.test.ts` | 57589125 | pass | 6/6 |
| `device-list-refresh.test.ts` | 51986493 | pass | 7/7 |
| `diagram-web.test.ts` | 837862563 | pass | 16/16 |
| `docker-image-check.test.ts` | 521234034 | pass | 15/15 |
| `docker-timeout.test.ts` | 3408799625 | pass |  |
| `document-package.test.ts` | 248307414 | pass | 15/15 |
| `document-prepare.test.ts` | 602262728 | pass |  |
| `document-reader.test.ts` | 1838141138 | pass |  |
| `engine-5148-compaction.test.ts` | 1139242118 | pass | 2/2 |
| `engine-5148-provenance.test.ts` | 18830610 | pass | 4/4 |
| `engine-5148-recovery.test.ts` | 1115275053 | pass | 10/10 |
| `engine-5151-failover.test.ts` | 389644646 | pass | 19/19 |
| `engine-5151-memory-receipts.test.ts` | 1918896854 | pass | 5/5 |
| `engine-5151-terra.test.ts` | 179912558 | pass | 6/6 |
| `engine-adapter.test.ts` | 1242827446 | pass | 16/16 |
| `engine-apply-replace.test.ts` | 484175738 | pass | 10/10 |
| `engine-compaction-intent.test.ts` | 875714567 | pass | 8/8 |
| `engine-compaction-model.test.ts` | 3831206477 | pass | 8/8 |
| `engine-compaction-package.test.ts` | 290391485 | pass | 8/8 |
| `engine-compaction-preservation.test.ts` | 1991439875 | pass | 8/8 |
| `engine-compaction-refusal.test.ts` | 196085451 | pass | 8/8 |
| `engine-image-replay.test.ts` | 1957336593 | pass | 3/3 |
| `engine-install.test.ts` | 1765817121 | pass | 16/16 |
| `engine-phantom-attach.test.ts` | 1424577233 | pass | 10/10 |
| `engine-question-capability.test.ts` | 1460489006 | pass | 10/10 |
| `engine-request-rules.test.ts` | 1687014585 | pass | 7/7 |
| `engine-revision.test.ts` | 1469379991 | pass | 14/14 |
| `engine-rpc-socket.test.ts` | 1296902502 | pass | 10/10 |
| `engine-turn-stats.test.ts` | 1185229005 | pass | 16/16 |
| `enroll-web.test.ts` | 319894327 | pass | 16/16 |
| `enroll.test.ts` | 627356519 | pass | 16/16 |
| `forced-rotation.test.ts` | 230003456 | pass | 16/16 |
| `formal-verification.test.ts` | 590366448 | pass | 16/16 |
| `frame-socket.test.ts` | 1546154973 | pass | 20/20 |
| `fresh-install-check.test.ts` | 1674410850 | pass | 20/20 |
| `gc-web.test.ts` | 1546813442 | pass | 16/16 |
| `gc.test.ts` | 491641302 | pass | 20/20 |
| `generation-recovery.test.ts` | 1694008853 | pass | 20/20 |
| `harness-mcp-isolation.test.ts` | 811890345 | fail |  |
| `heavy-slot.test.ts` | 98008872 | pass | 16/16 |
| `host-selector.test.ts` | 3078629652 | pass |  |
| `housekeeping-collectors.test.ts` | 1718140387 | pass | 20/20 |
| `housekeeping-engine.test.ts` | 1383490065 | pass | 20/20 |
| `hub-collaboration-closed.test.ts` | 2522461645 | pass |  |
| `hub-text.test.ts` | 1375056456 | pass | 8/8 |
| `inbox-chat-question.test.ts` | 1291977382 | pass | 12/12 |
| `isolated-home.test.ts` | 2000398571 | pass | 16/16 |
| `main-question-release.test.ts` | 255108569 | pass | 12/12 |
| `managed-call.test.ts` | 531157593 | pass |  |
| `manual-compact.test.ts` | 1361712247 | pass | 24/24 |
| `manual.test.ts` | 1092908500 | pass | 16/16 |
| `misc-text.test.ts` | 380639951 | pass | 8/8 |
| `mutation-closure.test.ts` | 1312852943 | pass | 12/12 |
| `mutation-runner.test.ts` | 19174198 | pass | 2/2 |
| `mutation-safe.test.ts` | 908061019 | pass | 6/6 |
| `notification-server.test.ts` | 1337946014 | pass | 16/16 |
| `notification-web.test.ts` | 1293332968 | pass | 24/24 |
| `omo-check-failure.test.ts` | 1472396593 | pass | 12/12 |
| `omo-check-output.test.ts` | 704191670 | pass | 12/12 |
| `omo-status-notify.test.ts` | 1150740707 | pass | 1/1 |
| `onboarding-bootstrap.test.ts` | 536874066 | pass | 10/10 |
| `overlap-policy.test.ts` | 2696445737 | pass | 64/64 |
| `package-shape.test.ts` | 1507634396 | pass | 20/20 |
| `pending-main-users.test.ts` | 1055154692 | pass | 10/10 |
| `private-dex.test.ts` | 1395851273 | pass | 12/12 |
| `private-git-scope.test.ts` | 1842899471 | pass | 9/9 |
| `private-strings.test.ts` | 465852927 | pass | 20/20 |
| `profile-icon.test.ts` | 1391518375 | pass | 16/16 |
| `profile-prompt.test.ts` | 1284354986 | pass | 16/16 |
| `profile-text.test.ts` | 203853734 | pass | 16/16 |
| `profile-web.test.ts` | 368096410 | pass | 4/4 |
| `question-card-markdown-web.test.ts` | 534240398 | pass | 16/16 |
| `question-deadlock.test.ts` | 379485193 | pass | 12/12 |
| `question-rebind.test.ts` | 244834956 | pass | 16/16 |
| `reconcile-store.test.ts` | 2120637646 | pass | 20/20 |
| `reconcile-work.test.ts` | 1528914693 | pass | 20/20 |
| `release-pack.test.ts` | 1110813737 | pass | 20/20 |
| `release-publish.test.ts` | 656481102 | pass | 20/20 |
| `replacement-question-ids.test.ts` | 2087551974 | pass | 12/12 |
| `required-question-resume.test.ts` | n/a | fail |  |
| `rotate-main.test.ts` | 1820961298 | pass | 20/20 |
| `rotation-hold.test.ts` | 1470972267 | pass | 16/16 |
| `rotation-ownership.test.ts` | 520012927 | pass | 16/16 |
| `rotation-recovery.test.ts` | 1430835095 | pass | 16/16 |
| `rotation-retry.test.ts` | 557418878 | pass | 5/5 |
| `rpc-host-gc.test.ts` | 1823126483 | pass | 12/12 |
| `runtime-generations.test.ts` | 1332323219 | pass | 24/24 |
| `runtime-paths.test.ts` | 1726742874 | pass | 20/20 |
| `schema-guard.test.ts` | 593272954 | pass | 16/16 |
| `secret-scan.test.ts` | 1269914582 | pass | 20/20 |
| `security-baseline.test.ts` | 27311265 | pass | 20/20 |
| `security-check.test.ts` | 1939025387 | pass | 16/16 |
| `security-scan-cli.test.ts` | 2106003060 | fail | 23/24 |
| `security-web.test.ts` | 566540296 | pass | 24/24 |
| `server-text.test.ts` | 1281618551 | pass | 6/6 |
| `settings-i18n-web.test.ts` | 1572931165 | pass | 12/12 |
| `settings-text.test.ts` | 1356863074 | pass | 8/8 |
| `setup-hint.test.ts` | 634172172 | pass | 11/11 |
| `setup-wizard.test.ts` | 1714808252 | pass | 24/24 |
| `shortcuts-web.test.ts` | 785697344 | pass | 12/12 |
| `stale-report.test.ts` | 1826920537 | pass | 12/12 |
| `test-split.test.ts` | 1011474752 | pass | 16/16 |
| `thread-gateway-schema.test.ts` | 833369269 | pass | 12/12 |
| `tooltip-web.test.ts` | 1858208002 | pass | 16/16 |
| `tour-web.test.ts` | 1170462246 | pass | 16/16 |
| `turn-stats-web.test.ts` | 261693149 | pass | 12/12 |
| `turn-stats.test.ts` | 1749694867 | pass | 12/12 |
| `ui-language.test.ts` | 423478145 | pass | 12/12 |
| `update-check.test.ts` | 950635790 | pass | 16/16 |
| `update-handoff.test.ts` | 1954084198 | pass | 24/24 |
| `update-helper.test.ts` | 643296315 | pass | 20/20 |
| `update-text.test.ts` | 266809474 | pass | 8/8 |
| `update-web.test.ts` | 1161152407 | pass | 16/16 |
| `usage-command.test.ts` | 1330588268 | pass | 16/16 |
| `version.test.ts` | 1397484911 | pass | 6/6 |
| `voice-host.test.ts` | 730243695 | pass | 12/12 |
| `voice-install.test.ts` | 1980210915 | pass | 16/16 |
| `voice-setting.test.ts` | 1728505481 | pass | 16/16 |
| `voice-web.test.ts` | 1474898690 | pass | 16/16 |
| `web-i18n-c.test.ts` | 636201098 | pass | 16/16 |
| `work-id-copy-web.test.ts` | 323129847 | pass | 12/12 |
| `work-question-handoff.test.ts` | 1760163056 | pass | 16/16 |
| `work-question-release.test.ts` | 214285881 | pass | 12/12 |
| `work-reconnect.test.ts` | 1423138272 | pass | 12/12 |
| `work-watch-interrupt.test.ts` | 1707757512 | pass | 10/10 |

## Production home check

`find ~/.zigmini -newer <start marker> -not -path '*/heavy-slots*'` after the runs lists only the running production gateway's own log, database and transcript files (`logs/gateway.log`, `logs/bridge.log`, `data/gateway.sqlite`, `data/gateway.sqlite-wal`, `data/transcripts/main/<date>.jsonl`). The tests used isolated temporary homes; no test file was written under `~/.zigmini`.
