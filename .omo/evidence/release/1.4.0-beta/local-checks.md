# 1.4.0-beta local checks

Release work 0250b4d1. Times are KST, 2026-11-27. All runs used a clean `env -i` environment through the heavy slots.

## Version commit 929ddd08

| Check | Result |
|---|---|
| `./android/build.sh test` | passed (BUILD SUCCESSFUL, exit 0) |
| `test:all` run 1 | unit shared 349 files and 5 alone, contract shared 105 files and 3 alone: all passed, no `(fail)` line. Exit 1 from `scripts/tree-check.ts` (73 new files): the release work ran `test:mutation` in the same worktree at the same time, and its evidence files landed under `.omo/evidence`. A procedure mistake, not a test failure. |
| `test:mutation` run 1 | 283 files: 278 passed, 5 failed (exit 1, 3027 s) |

### Mutation run 1 failures

| Test file | Seed | Failure | Verdict |
|---|---|---|---|
| `bug-fix-schedule.test.ts` | 1923029361 | 21/24, three survivors | New: bug 460. The same seed leaves the same three on v1.3.0-beta (`c9258bb6`). Fixed in this release. |
| `engine-5179-restart-contract.test.ts` | - | `mutation_control_slow` 3793 ms | New: bug 461 (load). Alone: control 2855 ms, seed 973510905, 10/10. |
| `engine-5179-settle-order.test.ts` | - | `mutation_control_slow` 6222 ms | New: bug 461 (load). Alone: control 2107 ms, seed 331608219, 2/2. |
| `mutation-runner.test.ts` | 1854775585 | `chownSync(temp, process.getuid!(), …)` `!` removal survived | Recorded in bug 431. |
| `security-check.test.ts` | 339682839 | `this.memory.set(record.state.id, record);` deletion survived | Recorded in bug 431. |

The failing target files did not change between v1.3.0-beta and 929ddd08 (`git diff --stat` empty).

## Bug 460: before and after

All 119 candidates of `test/mutation/bug-fix-schedule.test.ts` (`ZGW_MUTATION_COUNT=200`, seed 1923029361):

- v1.3.0-beta (`c9258bb6`): 110/119 killed, 9 survivors (`bug460/before-v1.3.0-beta-all-candidates.json`).
- 929ddd08 with the seeded sample of 24: 21/24 (`bug460/before-929ddd08-seed1923029361.json`).
- After the new guards: 118/118 killed, 1 equivalent excluded with its reason (`bug460/after-all-candidates.json`).
- `test/unit/bug-fix-schedule-guards.test.ts`: 19 pass, 0 fail.

## Fix commit 8ce22deb

| Check | Result |
|---|---|
| `test:all` (separate worktree) | exit 0: unit shared 349 and 5 alone, contract shared 105 and 3 alone, `TREE_CHECK result clean`, no `(fail)` line |
| `zigmini scan` (installed 1.3.0-beta, default scope) | exit 0, `didScan: true`, total 0, baseline revision 6, freshness verified |
| `./android/build.sh test` | not run again: no Android file changed after 929ddd08 |
| `test:mutation` run 2 (separate worktree) | 283 files: 274 passed, 9 failed (exit 1, 3502 s) |

### Mutation run 2 failures, replayed with the same seed

| Test file | Seed | v1.3.0-beta `c9258bb6` | 8ce22deb | Verdict |
|---|---|---|---|---|
| `agent-api.test.ts` | 696511897 | 15/16 | 15/16 | bug 462 |
| `agent-tool-aside.test.ts` | 1489610166 | 19/20 | 19/20 | bug 331 (same mutant) |
| `agent-tool-permissions-ledger.test.ts` | 210168237 | 15/16 | 15/16 | bug 462 |
| `agent-tool-resume.test.ts` | 1765489499 | 19/20 | 19/20 | bug 374 (same mutant) |
| `engine-5148-compaction.test.ts` | - | passes alone, control 862 ms | passes alone, control 914 ms | bug 461 (load; run 2 control 1411 ms) |
| `engine-5179-init-deep-advisor.test.ts` | 1900161228 | 44/45 | 44/45 | bug 462 |
| `security-scan-cli.test.ts` | 826290017 | 31/32 | 31/32 | bug 341 (same mutant) |
| `tour-web.test.ts` | 1737533765 | 15/16 | 15/16 | bug 462 |
| `usage-command.test.ts` | 1228932155 | 15/16 | 15/16 | bug 462 |

None of these target or test files changed between v1.3.0-beta and 8ce22deb (`git diff --stat` empty). Operator decision (inbox, 2026-11-27): record them and ship.

## Mutation run 2, every file

| Test file | Seeds | Killed | Result |
|---|---|---|---|
| `agent-android.test.ts` | 549610757 | 12/12 | passed |
| `agent-api.test.ts` | 696511897 | - | **failed** |
| `agent-collaboration-admission.test.ts` | 3313624526 | - | passed |
| `agent-collaboration-api.test.ts` | 781280895 | - | passed |
| `agent-collaboration-artifacts.test.ts` | 2937573157 | - | passed |
| `agent-collaboration-baseline.test.ts` | 3275816514 | - | passed |
| `agent-collaboration-cancel.test.ts` | 3330164916 | - | passed |
| `agent-collaboration-extension.test.ts` | 397447075 | - | passed |
| `agent-collaboration-f3.test.ts` | 3388953429 | - | passed |
| `agent-collaboration-f4.test.ts` | 4165546964 | - | passed |
| `agent-collaboration-final-reply.test.ts` | 3355893663 | - | passed |
| `agent-collaboration-fixture.test.ts` | 410490569 | - | passed |
| `agent-collaboration-gaps-counterexample.test.ts` | 2658365152 | - | passed |
| `agent-collaboration-gaps-engine.test.ts` | 3043530435 | - | passed |
| `agent-collaboration-gaps-http.test.ts` | 3646891084 | - | passed |
| `agent-collaboration-gaps-race.test.ts` | 732471874 | - | passed |
| `agent-collaboration-gaps-restart.test.ts` | 2606016558 | - | passed |
| `agent-collaboration-hold-web.test.ts` | 488610321 | 24/24 | passed |
| `agent-collaboration-lineage.test.ts` | 2827149405 | - | passed |
| `agent-collaboration-mutable-core.test.ts` | 4247327164 | - | passed |
| `agent-collaboration-notice.test.ts` | 760290585, 152353506, 1795440238, 3279162476, 2383214438 | - | passed |
| `agent-collaboration-questions.test.ts` | 89704140 | - | passed |
| `agent-collaboration-read.test.ts` | 633228353 | - | passed |
| `agent-collaboration-recovery.test.ts` | 4216924977 | - | passed |
| `agent-collaboration-results.test.ts` | 953233735 | - | passed |
| `agent-collaboration-stop.test.ts` | 216966278 | - | passed |
| `agent-collaboration-store.test.ts` | 3875284973 | - | passed |
| `agent-collaboration-terminal.test.ts` | 3956489742 | - | passed |
| `agent-collaboration-tool-permission.test.ts` | 4024895433 | - | passed |
| `agent-collaboration-web.test.ts` | 277378977 | 24/24 | passed |
| `agent-compaction.test.ts` | 1377691087 | - | passed |
| `agent-control.test.ts` | 237467633 | - | passed |
| `agent-definition.test.ts` | 158732203 | - | passed |
| `agent-draft-reopen.test.ts` | 1650785958 | 13/13 | passed |
| `agent-editor-update.test.ts` | 1940277049 | 12/12 | passed |
| `agent-files.test.ts` | 1705558890 | - | passed |
| `agent-history.test.ts` | 2127725821 | - | passed |
| `agent-list-tool.test.ts` | 1169151987 | 5/5 | passed |
| `agent-maintenance.test.ts` | 1943743142 | - | passed |
| `agent-migration.test.ts` | 329023232 | - | passed |
| `agent-model-web.test.ts` | 1350044761, 845284861 | - | passed |
| `agent-name.test.ts` | 1697503845 | 16/16 | passed |
| `agent-request-rules.test.ts` | 2034744318 | 16/16 | passed |
| `agent-rules-ids.test.ts` | 428356981 | 20/20 | passed |
| `agent-rules.test.ts` | 2130182792 | 16/16 | passed |
| `agent-session.test.ts` | 550026431, 466396523, 1525268531 | - | passed |
| `agent-store-columns.test.ts` | 1527117083 | - | passed |
| `agent-tool-adapters.test.ts` | 1834225018 | 20/20 | passed |
| `agent-tool-aside.test.ts` | 1489610166 | 19/20 | **failed** |
| `agent-tool-catalog.test.ts` | 1665264781 | 20/20 | passed |
| `agent-tool-client-origin.test.ts` | 378374589 | 16/16 | passed |
| `agent-tool-continuation-action.test.ts` | 1710796372 | 20/20 | passed |
| `agent-tool-delivery-recovery.test.ts` | 1007134124 | 20/20 | passed |
| `agent-tool-edit.test.ts` | 1525316726 | 20/20 | passed |
| `agent-tool-execution.test.ts` | 1321611291 | 20/20 | passed |
| `agent-tool-held.test.ts` | 2021444737 | 20/20 | passed |
| `agent-tool-migration.test.ts` | 414484807 | 20/20 | passed |
| `agent-tool-packaging.test.ts` | 394946152 | 16/16 | passed |
| `agent-tool-permissions-ledger.test.ts` | 210168237 | 15/16 | **failed** |
| `agent-tool-request.test.ts` | 751347945 | 20/20 | passed |
| `agent-tool-resume.test.ts` | 1765489499 | 19/20 | **failed** |
| `agent-tool-web-names.test.ts` | 1001712979 | 24/24 | passed |
| `agent-tool-web.test.ts` | 1368791866 | 24/24 | passed |
| `agent-web.test.ts` | 1752288027, 1886177474 | 24/24 | passed |
| `android-build-lock-cleanup.test.ts` | 313700586 | 6/6 | passed |
| `android-build-lock.test.ts` | 28745132 | 10/10 | passed |
| `android-release-signing.test.ts` | 1300405885 | 10/10 | passed |
| `app-download-web.test.ts` | 916532125 | 16/16 | passed |
| `app-download.test.ts` | 665362660 | 16/16 | passed |
| `attachment-admission.test.ts` | 4142682879 | - | passed |
| `attachment-api-b.test.ts` | 2855452280 | - | passed |
| `attachment-api.test.ts` | 2415763419 | - | passed |
| `attachment-candidate.test.ts` | 4156470084 | - | passed |
| `attachment-compose.test.ts` | 681198255 | - | passed |
| `attachment-contract.test.ts` | 378531003, 63706099 | - | passed |
| `attachment-engine.test.ts` | 694847808, 3718788413 | - | passed |
| `attachment-lifecycle.test.ts` | 558211606 | - | passed |
| `attachment-live-q03-auth.test.ts` | 1947082384 | - | passed |
| `attachment-live-q03-bootstrap.test.ts` | 960868410 | - | passed |
| `attachment-live-q03-cli.test.ts` | 1624807241 | - | passed |
| `attachment-live-q03-coverage.test.ts` | 2101132707 | - | passed |
| `attachment-live-q03-env.test.ts` | 2045469529 | - | passed |
| `attachment-live-q03-evidence.test.ts` | 607793919 | - | passed |
| `attachment-live-q03-host-network.test.ts` | 1407243113 | - | passed |
| `attachment-live-q03-relay.test.ts` | 1603253128 | - | passed |
| `attachment-live-q03-runtime.test.ts` | 668501898 | - | passed |
| `attachment-live-q03-sdk.test.ts` | 893698305 | - | passed |
| `attachment-live-q03-secret.test.ts` | 658754499 | - | passed |
| `attachment-live-q03-spawn.test.ts` | 978841090 | - | passed |
| `attachment-live-q03-tool-guard.test.ts` | 1407394078 | - | passed |
| `attachment-live-q03-transport.test.ts` | 509718285 | - | passed |
| `attachment-live-q03.test.ts` | 255285345 | - | passed |
| `attachment-pdf-budget.test.ts` | 637360511 | - | passed |
| `attachment-protocol.test.ts` | 19047441 | - | passed |
| `attachment-q03-offline-host.test.ts` | 2006736985 | - | passed |
| `attachment-q03-ps-broker.test.ts` | 67725551 | - | passed |
| `attachment-q03-sdk-broker.test.ts` | 627106849 | - | passed |
| `attachment-q03-sdk-proxy.test.ts` | 1041512566 | - | passed |
| `attachment-read-ocr.test.ts` | 3833805256 | - | passed |
| `attachment-store.test.ts` | 2294628533 | - | passed |
| `blocked-main-question.test.ts` | 1233599504 | 12/12 | passed |
| `bridge-ascii-json.test.ts` | 875722326 | 4/4 | passed |
| `bug-fix-schedule.test.ts` | 45065475 | 24/24 | passed |
| `card-bind-web.test.ts` | 1298114263 | 8/8 | passed |
| `chat-labels-web.test.ts` | 1820282985 | 12/12 | passed |
| `chat-order-web.test.ts` | 610899542 | 12/12 | passed |
| `chat-overflow-web.test.ts` | 2303158 | 10/10 | passed |
| `ci-workflow.test.ts` | 1445474833 | 20/20 | passed |
| `cli-access.test.ts` | 1216917905 | 20/20 | passed |
| `cli-doctor.test.ts` | 914028040 | 20/20 | passed |
| `cli-launchd.test.ts` | 1891071865 | 20/20 | passed |
| `cli-migrate.test.ts` | 608177283 | 20/20 | passed |
| `cli-pair.test.ts` | 1085752197 | 16/16 | passed |
| `cli-setup.test.ts` | 2026394933 | 20/20 | passed |
| `client-topics.test.ts` | 1735092190 | 4/4 | passed |
| `commands-text.test.ts` | 581479198 | 8/8 | passed |
| `compaction-deadlock.test.ts` | 1037817826 | 16/16 | passed |
| `compaction-failure-log.test.ts` | 268682219 | 16/16 | passed |
| `compaction-live.test.ts` | 425769751 | 8/8 | passed |
| `compaction-notices.test.ts` | 99535343 | 8/8 | passed |
| `compaction-original-input.test.ts` | 1679867317 | 8/8 | passed |
| `compile-cache.test.ts` | 1188879606 | 16/16 | passed |
| `consent.test.ts` | 1157138437 | 16/16 | passed |
| `contract-engine.test.ts` | 1742596838 | 24/24 | passed |
| `decision-reconcile.test.ts` | 1749691761 | 16/16 | passed |
| `deploy-script.test.ts` | 830606958 | 6/6 | passed |
| `device-list-refresh.test.ts` | 245889996 | 7/7 | passed |
| `diagram-web.test.ts` | 714083685 | 16/16 | passed |
| `dialog-reopen.test.ts` | 371577962 | 10/10 | passed |
| `docker-image-check.test.ts` | 1773768249 | 15/15 | passed |
| `docker-timeout.test.ts` | 2484813121 | - | passed |
| `document-package.test.ts` | 1371453060 | 15/15 | passed |
| `document-prepare.test.ts` | 2654506046 | - | passed |
| `document-reader.test.ts` | 3850615792 | - | passed |
| `engine-5148-compaction.test.ts` | - | - | **failed** |
| `engine-5148-provenance.test.ts` | 790494214 | 4/4 | passed |
| `engine-5148-recovery.test.ts` | 1474565624 | 10/10 | passed |
| `engine-5151-failover.test.ts` | 1003283121 | 19/19 | passed |
| `engine-5151-memory-receipts.test.ts` | 153425828 | 5/5 | passed |
| `engine-5151-terra.test.ts` | 819689377 | 6/6 | passed |
| `engine-5151-thinking-scope.test.ts` | 1378109221, 1225655550 | - | passed |
| `engine-5179-compile-cache-env.test.ts` | 764378626 | 2/2 | passed |
| `engine-5179-failover.test.ts` | 686861404 | 17/17 | passed |
| `engine-5179-init-deep-advisor.test.ts` | 1900161228 | 44/45 | **failed** |
| `engine-5179-memory-receipts.test.ts` | 1917009595 | 5/5 | passed |
| `engine-5179-restart-contract.test.ts` | 1193720770 | 10/10 | passed |
| `engine-5179-resume-release-barrier.test.ts` | 2141416190 | 3/3 | passed |
| `engine-5179-settle-order.test.ts` | 1951440484 | 2/2 | passed |
| `engine-adapter.test.ts` | 1516879957 | 16/16 | passed |
| `engine-apply-replace.test.ts` | 1665586431 | 10/10 | passed |
| `engine-compaction-intent.test.ts` | 3721805214 | 8/8 | passed |
| `engine-compaction-model.test.ts` | 3620226676 | 8/8 | passed |
| `engine-compaction-original-claude.test.ts` | 1824460022 | - | passed |
| `engine-compaction-original-fallback.test.ts` | 1662669238 | - | passed |
| `engine-compaction-original-gaps.test.ts` | 2059718761 | - | passed |
| `engine-compaction-original-payload.test.ts` | 550493475 | - | passed |
| `engine-compaction-original-summary.test.ts` | 183330278 | - | passed |
| `engine-compaction-original.test.ts` | 490458222 | - | passed |
| `engine-compaction-package.test.ts` | 1536011168 | 8/8 | passed |
| `engine-compaction-preservation.test.ts` | 2500589121 | 8/8 | passed |
| `engine-compaction-refusal.test.ts` | 1347394158 | 8/8 | passed |
| `engine-image-replay.test.ts` | 1984729415 | 3/3 | passed |
| `engine-install.test.ts` | 2044866325 | 16/16 | passed |
| `engine-phantom-attach.test.ts` | 738070652 | 10/10 | passed |
| `engine-question-capability.test.ts` | 1500164511 | 10/10 | passed |
| `engine-request-rules.test.ts` | 892401829 | 7/7 | passed |
| `engine-revision.test.ts` | 967132467 | 14/14 | passed |
| `engine-rpc-socket.test.ts` | 650296583 | 10/10 | passed |
| `engine-turn-stats.test.ts` | 1488223495 | 16/16 | passed |
| `enroll-web.test.ts` | 768091111 | 16/16 | passed |
| `enroll.test.ts` | 1034328591 | 16/16 | passed |
| `event-type-index.test.ts` | 1290572862 | 5/5 | passed |
| `forced-rotation.test.ts` | 172154601 | 16/16 | passed |
| `formal-verification.test.ts` | 259676288 | 16/16 | passed |
| `frame-socket.test.ts` | 664945763 | 20/20 | passed |
| `freeze-tree.test.ts` | 2562727403 | 8/8 | passed |
| `fresh-install-check.test.ts` | 1969303182 | 20/20 | passed |
| `gc-web.test.ts` | 713642582 | 16/16 | passed |
| `gc.test.ts` | 707220210 | 20/20 | passed |
| `generation-recovery.test.ts` | 872105668 | 20/20 | passed |
| `generation-snapshot-load.test.ts` | 1380569014 | 8/8 | passed |
| `git-guard.test.ts` | 1361976513 | 10/10 | passed |
| `harness-mcp-isolation.test.ts` | 1997140660 | 4/4 | passed |
| `heavy-slot.test.ts` | 294579124 | 16/16 | passed |
| `host-selector.test.ts` | 3013177774 | - | passed |
| `housekeeping-collectors.test.ts` | 1017380749 | 20/20 | passed |
| `housekeeping-engine.test.ts` | 2040726825 | 20/20 | passed |
| `hub-collaboration-closed.test.ts` | 342012822 | - | passed |
| `hub-text.test.ts` | 1700585950 | 8/8 | passed |
| `inbox-chat-question.test.ts` | 1932946762 | 12/12 | passed |
| `isolated-home.test.ts` | 806701158 | 16/16 | passed |
| `main-question-guard.test.ts` | 945902877 | 24/24 | passed |
| `main-question-release.test.ts` | 1055543443 | 12/12 | passed |
| `managed-call.test.ts` | 2543640513 | - | passed |
| `manual-compact.test.ts` | 1516170385 | 24/24 | passed |
| `manual.test.ts` | 1580395224 | 16/16 | passed |
| `merge-check.test.ts` | 894162829 | 32/32 | passed |
| `merge-turn.test.ts` | 2093156146 | 40/40 | passed |
| `misc-text.test.ts` | 1694046367 | 8/8 | passed |
| `mutation-closure.test.ts` | 570886502 | 12/12 | passed |
| `mutation-runner.test.ts` | 1424166068, 803837943, 562049145, 894833411, 1882687066, 959638779 | 4/4, 2/2, 4/4, 4/4, 2/2, 2/2 | passed |
| `mutation-safe.test.ts` | 709801343 | 6/6 | passed |
| `notification-server.test.ts` | 1618681304 | 16/16 | passed |
| `notification-web.test.ts` | 41440622 | 24/24 | passed |
| `omo-check-failure.test.ts` | 1649594811 | 12/12 | passed |
| `omo-check-output.test.ts` | 981303365 | 12/12 | passed |
| `omo-status-notify.test.ts` | 340365828 | 1/1 | passed |
| `onboarding-bootstrap.test.ts` | 1862263780 | 10/10 | passed |
| `overlap-policy.test.ts` | 2076598657 | 64/64 | passed |
| `owned-temp.test.ts` | 2248761572 | 12/12 | passed |
| `package-shape.test.ts` | 234000009 | 20/20 | passed |
| `pending-main-users.test.ts` | 1922566111 | 10/10 | passed |
| `private-dex.test.ts` | 934583932 | 12/12 | passed |
| `private-git-scope.test.ts` | 968264032 | - | passed |
| `private-strings.test.ts` | 1470929118 | 20/20 | passed |
| `profile-icon.test.ts` | 1060521554 | 16/16 | passed |
| `profile-prompt.test.ts` | 806461605 | 16/16 | passed |
| `profile-text.test.ts` | 1025609771 | 16/16 | passed |
| `profile-web.test.ts` | 1204191857 | 4/4 | passed |
| `question-card-markdown-web.test.ts` | 366594335 | 16/16 | passed |
| `question-deadlock.test.ts` | 335345869 | 12/12 | passed |
| `question-input-split-web.test.ts` | 654100708 | 24/24 | passed |
| `question-rebind.test.ts` | 691073764 | 16/16 | passed |
| `reconcile-stall.test.ts` | 392527446 | 20/20 | passed |
| `reconcile-store.test.ts` | 137443301 | 20/20 | passed |
| `reconcile-work.test.ts` | 1268043801 | 20/20 | passed |
| `release-pack.test.ts` | 1419321474 | 20/20 | passed |
| `release-publish.test.ts` | 1981757897 | 20/20 | passed |
| `replacement-question-ids.test.ts` | 932174658 | 12/12 | passed |
| `required-question-resume.test.ts` | 1732235807 | 15/15 | passed |
| `rotate-main.test.ts` | 14782860 | 20/20 | passed |
| `rotation-hold.test.ts` | 1737103780 | 16/16 | passed |
| `rotation-ownership.test.ts` | 1368290984 | 16/16 | passed |
| `rotation-recovery.test.ts` | 1189562560 | 16/16 | passed |
| `rotation-retry.test.ts` | 384979045 | 5/5 | passed |
| `rpc-host-gc.test.ts` | 482692861 | 12/12 | passed |
| `runtime-generations.test.ts` | 1846283509 | 24/24 | passed |
| `runtime-paths.test.ts` | 1755407130 | 20/20 | passed |
| `schema-guard.test.ts` | 1391776011 | 16/16 | passed |
| `secret-scan.test.ts` | 688864795 | 20/20 | passed |
| `security-baseline.test.ts` | 897984905 | 20/20 | passed |
| `security-check.test.ts` | 387860619 | 16/16 | passed |
| `security-scan-cli.test.ts` | 826290017 | 31/32 | **failed** |
| `security-web.test.ts` | 1483270161 | 24/24 | passed |
| `server-text.test.ts` | 684299956 | 6/6 | passed |
| `settings-i18n-web.test.ts` | 195794151 | 12/12 | passed |
| `settings-text.test.ts` | 437834629 | 8/8 | passed |
| `setup-hint.test.ts` | 1743812358 | 11/11 | passed |
| `setup-wizard.test.ts` | 669892084 | 24/24 | passed |
| `shortcuts-web.test.ts` | 430694225 | 12/12 | passed |
| `slash-ime.test.ts` | 1753240521 | 12/12 | passed |
| `stale-report.test.ts` | 1655566002 | 12/12 | passed |
| `test-split.test.ts` | 1610918160 | 16/16 | passed |
| `thinking-scope.test.ts` | 328867472, 630746412, 1510596488, 1247298391 | - | passed |
| `thread-gateway-schema.test.ts` | 385122520 | 12/12 | passed |
| `tooltip-web.test.ts` | 1964274771 | 16/16 | passed |
| `tour-web.test.ts` | 1737533765 | 15/16 | **failed** |
| `tree-check.test.ts` | 281530441 | 16/16 | passed |
| `turn-stats-extension.test.ts` | 1632161743 | 16/16 | passed |
| `turn-stats-web.test.ts` | 942461798 | 12/12 | passed |
| `turn-stats.test.ts` | 1768121262 | 12/12 | passed |
| `ui-language.test.ts` | 919269901 | 12/12 | passed |
| `update-check.test.ts` | 1628343963 | 16/16 | passed |
| `update-handoff.test.ts` | 2042898328 | 24/24 | passed |
| `update-helper.test.ts` | 1160541025 | 20/20 | passed |
| `update-text.test.ts` | 2077756859 | 8/8 | passed |
| `update-web.test.ts` | 848139672 | 16/16 | passed |
| `usage-command.test.ts` | 1228932155 | 15/16 | **failed** |
| `version.test.ts` | 1064111017 | 6/6 | passed |
| `voice-host.test.ts` | 1928817334 | 12/12 | passed |
| `voice-install.test.ts` | 2129276763 | 16/16 | passed |
| `voice-setting.test.ts` | 1872174384 | 16/16 | passed |
| `voice-web.test.ts` | 711795114 | 16/16 | passed |
| `web-i18n-c.test.ts` | 1404626427 | 16/16 | passed |
| `work-bounds.test.ts` | 1292749820 | 20/20 | passed |
| `work-id-copy-web.test.ts` | 933443898 | 12/12 | passed |
| `work-model.test.ts` | 1680851332 | 24/24 | passed |
| `work-notice.test.ts` | 200909223 | 9/9 | passed |
| `work-question-handoff.test.ts` | 2116454700 | 16/16 | passed |
| `work-question-release.test.ts` | 38893781 | 12/12 | passed |
| `work-reconnect.test.ts` | 96710198 | 12/12 | passed |
| `work-watch-compaction-log.test.ts` | 2009373774 | 5/5 | passed |
| `work-watch-interrupt.test.ts` | 706707416 | 10/10 | passed |

## Mutation run 1, every file

| Test file | Seeds | Killed | Result |
|---|---|---|---|
| `agent-android.test.ts` | 641485042 | 12/12 | passed |
| `agent-api.test.ts` | 1410384997 | - | passed |
| `agent-collaboration-admission.test.ts` | 1228429801 | - | passed |
| `agent-collaboration-api.test.ts` | 1663003782 | - | passed |
| `agent-collaboration-artifacts.test.ts` | 1894035157 | - | passed |
| `agent-collaboration-baseline.test.ts` | 2000967699 | - | passed |
| `agent-collaboration-cancel.test.ts` | 1521260030 | - | passed |
| `agent-collaboration-extension.test.ts` | 1331592593 | - | passed |
| `agent-collaboration-f3.test.ts` | 1002489163 | - | passed |
| `agent-collaboration-f4.test.ts` | 495538169 | - | passed |
| `agent-collaboration-final-reply.test.ts` | 3467209331 | - | passed |
| `agent-collaboration-fixture.test.ts` | 1536342734 | - | passed |
| `agent-collaboration-gaps-counterexample.test.ts` | 4041562092 | - | passed |
| `agent-collaboration-gaps-engine.test.ts` | 1438324847 | - | passed |
| `agent-collaboration-gaps-http.test.ts` | 1038587032 | - | passed |
| `agent-collaboration-gaps-race.test.ts` | 2321390512 | - | passed |
| `agent-collaboration-gaps-restart.test.ts` | 2207004158 | - | passed |
| `agent-collaboration-hold-web.test.ts` | 904152179 | 24/24 | passed |
| `agent-collaboration-lineage.test.ts` | 898909581 | - | passed |
| `agent-collaboration-mutable-core.test.ts` | 4204319420 | - | passed |
| `agent-collaboration-notice.test.ts` | 2081645260, 779935274, 1818922311, 1337460423, 2686805270 | - | passed |
| `agent-collaboration-questions.test.ts` | 1219503323 | - | passed |
| `agent-collaboration-read.test.ts` | 1285768680 | - | passed |
| `agent-collaboration-recovery.test.ts` | 1085219808 | - | passed |
| `agent-collaboration-results.test.ts` | 200157812 | - | passed |
| `agent-collaboration-stop.test.ts` | 2680851138 | - | passed |
| `agent-collaboration-store.test.ts` | 3332930208 | - | passed |
| `agent-collaboration-terminal.test.ts` | 3709709823 | - | passed |
| `agent-collaboration-tool-permission.test.ts` | 2774163879 | - | passed |
| `agent-collaboration-web.test.ts` | 723612911 | 24/24 | passed |
| `agent-compaction.test.ts` | 1158130286 | - | passed |
| `agent-control.test.ts` | 1959783832 | - | passed |
| `agent-definition.test.ts` | 4327751 | - | passed |
| `agent-draft-reopen.test.ts` | 1158421049 | 13/13 | passed |
| `agent-editor-update.test.ts` | 1620551526 | 12/12 | passed |
| `agent-files.test.ts` | 203299284 | - | passed |
| `agent-history.test.ts` | 915608832 | - | passed |
| `agent-list-tool.test.ts` | 306193450 | 5/5 | passed |
| `agent-maintenance.test.ts` | 1777097841 | - | passed |
| `agent-migration.test.ts` | 387742800 | - | passed |
| `agent-model-web.test.ts` | 210583348, 9219775 | - | passed |
| `agent-name.test.ts` | 1287646817 | 16/16 | passed |
| `agent-request-rules.test.ts` | 1104822229 | 16/16 | passed |
| `agent-rules-ids.test.ts` | 829200040 | 20/20 | passed |
| `agent-rules.test.ts` | 580406927 | 16/16 | passed |
| `agent-session.test.ts` | 306011289, 253698567, 1317303939 | - | passed |
| `agent-store-columns.test.ts` | 181614841 | - | passed |
| `agent-tool-adapters.test.ts` | 1971181672 | 20/20 | passed |
| `agent-tool-aside.test.ts` | 737495066 | 20/20 | passed |
| `agent-tool-catalog.test.ts` | 1598870829 | 20/20 | passed |
| `agent-tool-client-origin.test.ts` | 603841675 | 16/16 | passed |
| `agent-tool-continuation-action.test.ts` | 269417287 | 20/20 | passed |
| `agent-tool-delivery-recovery.test.ts` | 1492167936 | 20/20 | passed |
| `agent-tool-edit.test.ts` | 1970718059 | 20/20 | passed |
| `agent-tool-execution.test.ts` | 940153032 | 20/20 | passed |
| `agent-tool-held.test.ts` | 1836318721 | 20/20 | passed |
| `agent-tool-migration.test.ts` | 44738541 | 20/20 | passed |
| `agent-tool-packaging.test.ts` | 1812035159 | 16/16 | passed |
| `agent-tool-permissions-ledger.test.ts` | 1613087808 | 16/16 | passed |
| `agent-tool-request.test.ts` | 713886494 | 20/20 | passed |
| `agent-tool-resume.test.ts` | 1746356451 | 20/20 | passed |
| `agent-tool-web-names.test.ts` | 301165255 | 24/24 | passed |
| `agent-tool-web.test.ts` | 926289102 | 24/24 | passed |
| `agent-web.test.ts` | 536333861, 417608666 | 24/24 | passed |
| `android-build-lock-cleanup.test.ts` | 1270949743 | 6/6 | passed |
| `android-build-lock.test.ts` | 170059692 | 10/10 | passed |
| `android-release-signing.test.ts` | 1313952841 | 10/10 | passed |
| `app-download-web.test.ts` | 1556908480 | 16/16 | passed |
| `app-download.test.ts` | 1167220913 | 16/16 | passed |
| `attachment-admission.test.ts` | 1302623756 | - | passed |
| `attachment-api-b.test.ts` | 3458197052 | - | passed |
| `attachment-api.test.ts` | 2846967664 | - | passed |
| `attachment-candidate.test.ts` | 3294423063 | - | passed |
| `attachment-compose.test.ts` | 229174200 | - | passed |
| `attachment-contract.test.ts` | 760858661, 2147274441 | - | passed |
| `attachment-engine.test.ts` | 4029687530, 1823491207 | - | passed |
| `attachment-lifecycle.test.ts` | 2349594613 | - | passed |
| `attachment-live-q03-auth.test.ts` | 950750373 | - | passed |
| `attachment-live-q03-bootstrap.test.ts` | 138149264 | - | passed |
| `attachment-live-q03-cli.test.ts` | 896039855 | - | passed |
| `attachment-live-q03-coverage.test.ts` | 883310955 | - | passed |
| `attachment-live-q03-env.test.ts` | 304659480 | - | passed |
| `attachment-live-q03-evidence.test.ts` | 469113786 | - | passed |
| `attachment-live-q03-host-network.test.ts` | 76386002 | - | passed |
| `attachment-live-q03-relay.test.ts` | 1312785064 | - | passed |
| `attachment-live-q03-runtime.test.ts` | 2057677303 | - | passed |
| `attachment-live-q03-sdk.test.ts` | 97965737 | - | passed |
| `attachment-live-q03-secret.test.ts` | 422373199 | - | passed |
| `attachment-live-q03-spawn.test.ts` | 909460191 | - | passed |
| `attachment-live-q03-tool-guard.test.ts` | 823359407 | - | passed |
| `attachment-live-q03-transport.test.ts` | 1674092665 | - | passed |
| `attachment-live-q03.test.ts` | 1048530152 | - | passed |
| `attachment-pdf-budget.test.ts` | 2110906524 | - | passed |
| `attachment-protocol.test.ts` | 1184499859 | - | passed |
| `attachment-q03-offline-host.test.ts` | 1156110794 | - | passed |
| `attachment-q03-ps-broker.test.ts` | 1665006385 | - | passed |
| `attachment-q03-sdk-broker.test.ts` | 451848547 | - | passed |
| `attachment-q03-sdk-proxy.test.ts` | 1779934656 | - | passed |
| `attachment-read-ocr.test.ts` | 1734262072 | - | passed |
| `attachment-store.test.ts` | 3845490893 | - | passed |
| `blocked-main-question.test.ts` | 503121727 | 12/12 | passed |
| `bridge-ascii-json.test.ts` | 738293325 | 4/4 | passed |
| `bug-fix-schedule.test.ts` | 1923029361 | 21/24 | **failed** |
| `card-bind-web.test.ts` | 472109571 | 8/8 | passed |
| `chat-labels-web.test.ts` | 1883004190 | 12/12 | passed |
| `chat-order-web.test.ts` | 472286048 | 12/12 | passed |
| `chat-overflow-web.test.ts` | 1871209213 | 10/10 | passed |
| `ci-workflow.test.ts` | 1617412122 | 20/20 | passed |
| `cli-access.test.ts` | 1603086001 | 20/20 | passed |
| `cli-doctor.test.ts` | 1329111189 | 20/20 | passed |
| `cli-launchd.test.ts` | 864792731 | 20/20 | passed |
| `cli-migrate.test.ts` | 1069986715 | 20/20 | passed |
| `cli-pair.test.ts` | 1392826543 | 16/16 | passed |
| `cli-setup.test.ts` | 991299301 | 20/20 | passed |
| `client-topics.test.ts` | 91367040 | 4/4 | passed |
| `commands-text.test.ts` | 2001267591 | 8/8 | passed |
| `compaction-deadlock.test.ts` | 1814341791 | 16/16 | passed |
| `compaction-failure-log.test.ts` | 1896264765 | 16/16 | passed |
| `compaction-live.test.ts` | 2360346051 | 8/8 | passed |
| `compaction-notices.test.ts` | 41590967 | 8/8 | passed |
| `compaction-original-input.test.ts` | 1894197389 | 8/8 | passed |
| `compile-cache.test.ts` | 1452065452 | 16/16 | passed |
| `consent.test.ts` | 1998806739 | 16/16 | passed |
| `contract-engine.test.ts` | 1839924331 | 24/24 | passed |
| `decision-reconcile.test.ts` | 1653022217 | 16/16 | passed |
| `deploy-script.test.ts` | 1595341937 | 6/6 | passed |
| `device-list-refresh.test.ts` | 796990 | 7/7 | passed |
| `diagram-web.test.ts` | 1378787608 | 16/16 | passed |
| `dialog-reopen.test.ts` | 1525978339 | 10/10 | passed |
| `docker-image-check.test.ts` | 1070986191 | 15/15 | passed |
| `docker-timeout.test.ts` | 1608184531 | - | passed |
| `document-package.test.ts` | 1148005792 | 15/15 | passed |
| `document-prepare.test.ts` | 3552388207 | - | passed |
| `document-reader.test.ts` | 669596695 | - | passed |
| `engine-5148-compaction.test.ts` | 945075748 | 2/2 | passed |
| `engine-5148-provenance.test.ts` | 1621272694 | 4/4 | passed |
| `engine-5148-recovery.test.ts` | 278602724 | 10/10 | passed |
| `engine-5151-failover.test.ts` | 335115039 | 19/19 | passed |
| `engine-5151-memory-receipts.test.ts` | 982382096 | 5/5 | passed |
| `engine-5151-terra.test.ts` | 1546620883 | 6/6 | passed |
| `engine-5151-thinking-scope.test.ts` | 1591777716, 1003178843 | - | passed |
| `engine-5179-compile-cache-env.test.ts` | 1568909956 | 2/2 | passed |
| `engine-5179-failover.test.ts` | 988060439 | 17/17 | passed |
| `engine-5179-init-deep-advisor.test.ts` | 524865447 | 45/45 | passed |
| `engine-5179-memory-receipts.test.ts` | 2089634267 | 5/5 | passed |
| `engine-5179-restart-contract.test.ts` | 139196882 | 0/0 | **failed** |
| `engine-5179-resume-release-barrier.test.ts` | 1563581984 | 3/3 | passed |
| `engine-5179-settle-order.test.ts` | 1081716723 | 0/0 | **failed** |
| `engine-adapter.test.ts` | 1153634330 | 16/16 | passed |
| `engine-apply-replace.test.ts` | 1767445711 | 10/10 | passed |
| `engine-compaction-intent.test.ts` | 2560344305 | 8/8 | passed |
| `engine-compaction-model.test.ts` | 3002907440 | 8/8 | passed |
| `engine-compaction-original-claude.test.ts` | 1906325321 | - | passed |
| `engine-compaction-original-fallback.test.ts` | 1686153058 | - | passed |
| `engine-compaction-original-gaps.test.ts` | 1297609539 | - | passed |
| `engine-compaction-original-payload.test.ts` | 1690045950 | - | passed |
| `engine-compaction-original-summary.test.ts` | 1363527571 | - | passed |
| `engine-compaction-original.test.ts` | 666648385 | - | passed |
| `engine-compaction-package.test.ts` | 3024079298 | 8/8 | passed |
| `engine-compaction-preservation.test.ts` | 191131083 | 8/8 | passed |
| `engine-compaction-refusal.test.ts` | 1543285223 | 8/8 | passed |
| `engine-image-replay.test.ts` | 410144912 | 3/3 | passed |
| `engine-install.test.ts` | 948460807 | 16/16 | passed |
| `engine-phantom-attach.test.ts` | 105336730 | 10/10 | passed |
| `engine-question-capability.test.ts` | 1258027563 | 10/10 | passed |
| `engine-request-rules.test.ts` | 523195435 | 7/7 | passed |
| `engine-revision.test.ts` | 1623640538 | 14/14 | passed |
| `engine-rpc-socket.test.ts` | 1354603614 | 10/10 | passed |
| `engine-turn-stats.test.ts` | 1535558237 | 16/16 | passed |
| `enroll-web.test.ts` | 185084951 | 16/16 | passed |
| `enroll.test.ts` | 29218643 | 16/16 | passed |
| `event-type-index.test.ts` | 1983689473 | 5/5 | passed |
| `forced-rotation.test.ts` | 1364101282 | 16/16 | passed |
| `formal-verification.test.ts` | 842407928 | 16/16 | passed |
| `frame-socket.test.ts` | 2021653312 | 20/20 | passed |
| `freeze-tree.test.ts` | 516456473 | 8/8 | passed |
| `fresh-install-check.test.ts` | 741730382 | 20/20 | passed |
| `gc-web.test.ts` | 1397022154 | 16/16 | passed |
| `gc.test.ts` | 1916829788 | 20/20 | passed |
| `generation-recovery.test.ts` | 1550346578 | 20/20 | passed |
| `generation-snapshot-load.test.ts` | 870650833 | 8/8 | passed |
| `git-guard.test.ts` | 1015811170 | 10/10 | passed |
| `harness-mcp-isolation.test.ts` | 463562820 | 4/4 | passed |
| `heavy-slot.test.ts` | 1095759190 | 16/16 | passed |
| `host-selector.test.ts` | 1518151834 | - | passed |
| `housekeeping-collectors.test.ts` | 427220793 | 20/20 | passed |
| `housekeeping-engine.test.ts` | 687929540 | 20/20 | passed |
| `hub-collaboration-closed.test.ts` | 2181640548 | - | passed |
| `hub-text.test.ts` | 1476612075 | 8/8 | passed |
| `inbox-chat-question.test.ts` | 1025329038 | 12/12 | passed |
| `isolated-home.test.ts` | 962661293 | 16/16 | passed |
| `main-question-guard.test.ts` | 1308823323 | 24/24 | passed |
| `main-question-release.test.ts` | 866110299 | 12/12 | passed |
| `managed-call.test.ts` | 651561123 | - | passed |
| `manual-compact.test.ts` | 1122789983 | 24/24 | passed |
| `manual.test.ts` | 1832743933 | 16/16 | passed |
| `merge-check.test.ts` | 885569756 | 32/32 | passed |
| `merge-turn.test.ts` | 1535077589 | 40/40 | passed |
| `misc-text.test.ts` | 1327816799 | 8/8 | passed |
| `mutation-closure.test.ts` | 2031328142 | 12/12 | passed |
| `mutation-runner.test.ts` | 1854775585, 1922060610, 1952263883, 1640009117, 1235218519, 169489103 | 4/4, 2/2, 4/4, 4/4, 2/2, 1/2 | **failed** |
| `mutation-safe.test.ts` | 46924421 | 6/6 | passed |
| `notification-server.test.ts` | 1155088221 | 16/16 | passed |
| `notification-web.test.ts` | 414035656 | 24/24 | passed |
| `omo-check-failure.test.ts` | 647514689 | 12/12 | passed |
| `omo-check-output.test.ts` | 667800211 | 12/12 | passed |
| `omo-status-notify.test.ts` | 1446987525 | 1/1 | passed |
| `onboarding-bootstrap.test.ts` | 1572058161 | 10/10 | passed |
| `overlap-policy.test.ts` | 1994388388 | 64/64 | passed |
| `owned-temp.test.ts` | 3534950888 | 12/12 | passed |
| `package-shape.test.ts` | 1541430769 | 20/20 | passed |
| `pending-main-users.test.ts` | 1775008768 | 10/10 | passed |
| `private-dex.test.ts` | 514311859 | 12/12 | passed |
| `private-git-scope.test.ts` | 875422579 | - | passed |
| `private-strings.test.ts` | 1007969319 | 20/20 | passed |
| `profile-icon.test.ts` | 1381893411 | 16/16 | passed |
| `profile-prompt.test.ts` | 1097636990 | 16/16 | passed |
| `profile-text.test.ts` | 1815401497 | 16/16 | passed |
| `profile-web.test.ts` | 1031964107 | 4/4 | passed |
| `question-card-markdown-web.test.ts` | 165678697 | 16/16 | passed |
| `question-deadlock.test.ts` | 130695631 | 12/12 | passed |
| `question-input-split-web.test.ts` | 395783418 | 24/24 | passed |
| `question-rebind.test.ts` | 721961515 | 16/16 | passed |
| `reconcile-stall.test.ts` | 272752177 | 20/20 | passed |
| `reconcile-store.test.ts` | 320454001 | 20/20 | passed |
| `reconcile-work.test.ts` | 1884061734 | 20/20 | passed |
| `release-pack.test.ts` | 2141456066 | 20/20 | passed |
| `release-publish.test.ts` | 1007387334 | 20/20 | passed |
| `replacement-question-ids.test.ts` | 1597106840 | 12/12 | passed |
| `required-question-resume.test.ts` | 744816350 | 15/15 | passed |
| `rotate-main.test.ts` | 909539481 | 20/20 | passed |
| `rotation-hold.test.ts` | 1501173138 | 16/16 | passed |
| `rotation-ownership.test.ts` | 961215661 | 16/16 | passed |
| `rotation-recovery.test.ts` | 1230358127 | 16/16 | passed |
| `rotation-retry.test.ts` | 780315835 | 5/5 | passed |
| `rpc-host-gc.test.ts` | 155182410 | 12/12 | passed |
| `runtime-generations.test.ts` | 1953003265 | 24/24 | passed |
| `runtime-paths.test.ts` | 595720096 | 20/20 | passed |
| `schema-guard.test.ts` | 2027446633 | 16/16 | passed |
| `secret-scan.test.ts` | 1192166255 | 20/20 | passed |
| `security-baseline.test.ts` | 408772841 | 20/20 | passed |
| `security-check.test.ts` | 339682839 | 15/16 | **failed** |
| `security-scan-cli.test.ts` | 795730255 | 32/32 | passed |
| `security-web.test.ts` | 217499662 | 24/24 | passed |
| `server-text.test.ts` | 1722568297 | 6/6 | passed |
| `settings-i18n-web.test.ts` | 1317569992 | 12/12 | passed |
| `settings-text.test.ts` | 345355140 | 8/8 | passed |
| `setup-hint.test.ts` | 1944246734 | 11/11 | passed |
| `setup-wizard.test.ts` | 127279247 | 24/24 | passed |
| `shortcuts-web.test.ts` | 1958862111 | 12/12 | passed |
| `slash-ime.test.ts` | 375785148 | 12/12 | passed |
| `stale-report.test.ts` | 1775425837 | 12/12 | passed |
| `test-split.test.ts` | 565232639 | 16/16 | passed |
| `thinking-scope.test.ts` | 296042415, 1152846893, 199051446, 1494271944 | - | passed |
| `thread-gateway-schema.test.ts` | 1988739829 | 12/12 | passed |
| `tooltip-web.test.ts` | 724096752 | 16/16 | passed |
| `tour-web.test.ts` | 999416848 | 16/16 | passed |
| `tree-check.test.ts` | 1485490960 | 16/16 | passed |
| `turn-stats-extension.test.ts` | 1284482845 | 16/16 | passed |
| `turn-stats-web.test.ts` | 1259793942 | 12/12 | passed |
| `turn-stats.test.ts` | 1300024510 | 12/12 | passed |
| `ui-language.test.ts` | 175337112 | 12/12 | passed |
| `update-check.test.ts` | 1529206385 | 16/16 | passed |
| `update-handoff.test.ts` | 1688033660 | 24/24 | passed |
| `update-helper.test.ts` | 1311529666 | 20/20 | passed |
| `update-text.test.ts` | 78406542 | 8/8 | passed |
| `update-web.test.ts` | 317967655 | 16/16 | passed |
| `usage-command.test.ts` | 1515125023 | 16/16 | passed |
| `version.test.ts` | 335522256 | 6/6 | passed |
| `voice-host.test.ts` | 112320217 | 12/12 | passed |
| `voice-install.test.ts` | 656582714 | 16/16 | passed |
| `voice-setting.test.ts` | 593627331 | 16/16 | passed |
| `voice-web.test.ts` | 735920997 | 16/16 | passed |
| `web-i18n-c.test.ts` | 1396243149 | 16/16 | passed |
| `work-bounds.test.ts` | 1769938746 | 20/20 | passed |
| `work-id-copy-web.test.ts` | 1204922044 | 12/12 | passed |
| `work-model.test.ts` | 1468374817 | 24/24 | passed |
| `work-notice.test.ts` | 227863780 | 9/9 | passed |
| `work-question-handoff.test.ts` | 596639391 | 16/16 | passed |
| `work-question-release.test.ts` | 1408085341 | 12/12 | passed |
| `work-reconnect.test.ts` | 1240507525 | 12/12 | passed |
| `work-watch-compaction-log.test.ts` | 1031073617 | 5/5 | passed |
| `work-watch-interrupt.test.ts` | 1350468399 | 10/10 | passed |
