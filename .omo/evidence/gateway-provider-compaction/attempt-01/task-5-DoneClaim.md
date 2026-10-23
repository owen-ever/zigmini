# Task 5 DoneClaim

## Latest stored-date boundary

The independent delta audit closed all original blockers at `3decaca`, then found that a malformed finite timestamp outside the Date range could throw during verdict formatting. The parent extended the existing Store-reopen guard, captured the expected RangeError before the fix, and corrected one production predicate. Current changed-input results are 139 passing targeted tests, compiler exit 0, fresh mutation seed `987704998` with eight of eight killed and zero survivors, and three passing fixed staged file/history/package security checks. Scratch cleanup found zero owned processes and removed the root. See `task-5-date-boundary.md`; independent correction confirmation still gates acceptance.

## Parent follow-up status

The initial independent verdict was `needs-fix`: watcher reconciliation lost the safe compaction failure, and the atomic commit/final security boundary was incomplete. The parent took back the work, added a real Store-reopen regression, observed it fail, and fixed persistence through existing observation records. The final targeted suite now passes 139 tests and genuine typecheck. Fresh mutation seed `240743249` killed eight of eight mutants with no survivor. Six mutation guards cover nine new gateway behavior tests, or eleven when the deferred Android scenarios are counted.

`task-5-parent-followup.md` is the current correction receipt. The corrected staged tree passed all three fixed file/history/package security checks with zero failures. Parent process and worktree-cwd probes found zero remaining owned processes; the scratch root and caches were removed. The atomic commit containing this claim binds that final source and evidence. Independent delta verification still gates task5 acceptance. Initial results below are retained as historical evidence, not substituted for those final gates.

## Result and boundary

Implementation, unit, typecheck, bounded mutation and fixed security criteria passed. Owned resources were cleaned. The claim-inclusive tracked-file security check gates the atomic commit.

Task 5 implements gateway S3 notices and matching work-watch semantics. Candidate-dependent web, Android, live-provider and engine continuity execution belong to task 7 after task 6. Those gates have NOT run here. No live provider, installed service, production DB, account state, product renderer, TPS field, gateway version, compat file or engine manifest was changed. No merge or push was performed.

Worktree: `~/Developer/zigmini-gateway-compaction-784504a7-notices`, branch `feat/compaction-notices`. Baseline: `a547f246ff9a787bee9795b173dc2700424f7930`. The atomic commit containing this claim uses `feat(gateway): explain compaction progress and recovery` and author `owen-ever <215776236+owen-ever@users.noreply.github.com>`. Its SHA is reported in the final handoff; a file cannot contain its own commit SHA.

## Changed files

- `src/hub.ts`: all 13 S3 failure kinds map to safe Korean recovery text and machine-readable actions. Only blocking compactions add start and terminal chat messages. Persisted lifecycle records deduplicate request IDs across a new Hub instance. No raw error, rejection text, provider or model is copied into public compaction events.
- `src/omo/client.ts`: the existing event boundary owns the public failure-kind union, blocking classification and terminal outcome. Unknown structured kinds and old unstructured errors become generic provider failures without regex classification. Structured extension failure is not actual cancellation.
- `src/work-watch.ts`: reuse that outcome; suppress background preparation failures, retain safe failure categories, ignore repeated terminal IDs and clear the failure on the next run.
- `test/unit/hub.test.ts`, `test/unit/work-watch.test.ts`, `test/unit/compaction-notices.guards.ts`: real Hub/Store and watcher tests, all failure categories, real cancellation, failed extension cancellation, generic old-engine events, request deduplication, new Hub recovery, speculative silence, public-marker exclusion and new-run recovery. The RPC transport alone is replaced. The existing Hub fixture also checks shipped-copy equality against the public Android envelopes.
- `test/mutation/compaction-notices.test.ts`: separately discoverable by the existing mutation runner; actual seeded code mutants, eight maximum, 120-second internal and 150-second runner limits, control required, no survivor allowed.
- `test/fixtures/compaction-ui.ts`: versioned `/scenario` display control on the existing inbox server and native-to-gateway proxy, bounded event subscriptions, candidate prerequisite, deadline and cleanup receipt. Accepts `failure-duplicate`, `success`, `cancelled`, `reconnect`, and any S3 `failureKind` for the failure scenario.
- `test/fixtures/inbox-server.ts`: necessary fixture-only seam to insert display events on the already-owned native proxy connection. No alternate gateway or renderer is created.
- `test/fixtures/android-inbox-live.ts`: expose the same scenario control through the existing FIFO-owned fixture.
- `android/core/src/test/resources/compaction-envelopes.json`: shared public, machine-valid envelopes for failure, success and cancellation.
- `android/core/src/test/kotlin/dev/zigmini/core/GatewayLiveTest.kt`: deferred real HTTP/WS checks of kind, action, count, order, duplicate suppression and restart history.
- `android/app/src/test/kotlin/dev/zigmini/app/CompactionNoticeScreenTest.kt`: deferred Compose/Robolectric NATIVE fixtures at 390dp x 844dp, day/night device configuration, live application and history replay, public-marker exclusion and screenshots. The product's existing fixed palette is unchanged.
- `docs/manual.md`, `docs/manual.ko.md`, `docs/operator.md`, `docs/operator.ko.md`: paired automatic/explicit model selection, cross-provider transmission and failure recovery documentation.
- `docs/patch-notes-next.md`: only the existing bug 177 was carried from `~/Developer/zigmini-gateway-wt/sonnet-compaction-7658f604/docs/patch-notes-next.md`. Its original uncertainty and separate engine/UI gates remain explicit. No other dirt or new issue number was imported.
- `CHANGELOG.md`: one Unreleased entry for this unit. README did not contain a demonstrably wrong compaction requirement and was not changed.
- This claim, `task-5-success.json`, `task-5-failure.json`, `task-5-mutations-seed1701652942.json` and `task-5-mutations-seed1527634371.json` are the sanitized evidence.

## Provenance

The complete approved plan and execution delta were read. Plan SHA-256: `418926aa92b9a1eed95f77714e4aa6db725c4849318b01de7a06377bbda7ad14`.

Read-only source candidate: `/tmp/zgw-request-rules-d7b6cc2e/5.1.35-zgw.5`. Pristine sibling: `/tmp/zgw-request-rules-d7b6cc2e/5.1.35`. `shasum -a 256` matched all 36 original and 36 patched manifest entries. The installed `.4` was not used as a `.5` engine. Engine sources, the `.5` request-rules patch, async Claude payload hook, `streamKind`, exactly-once outbound injection, history/compaction exclusion and `snapshot:false` remain untouched.

## Commands and results

All commands ran from the owned worktree. Test commands removed inherited production gateway controls. Shared heavy slots were used with their existing total 2, test 2, Android 1, mutation 1 and omo-check 1 caps. No cap was bypassed.

1. `env -u ZIGMINI_HOME -u ZGW_HOME TMPDIR=/tmp/zgw-task5-notices BUN_INSTALL_CACHE_DIR=/tmp/zgw-task5-notices/cache bun install --frozen-lockfile` — exit 0; locked dependencies only, no lockfile change.
2. `mkdir -p /tmp/zgw-task5-notices/baseline && git archive a547f246ff9a787bee9795b173dc2700424f7930 src scripts assets package.json | tar -x -C /tmp/zgw-task5-notices/baseline` — exit 0; original-source snapshot only.
3. `env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_OMO_BIN -u ZGW_DATA_DIR -u ZGW_OMO_URL -u ZGW_OMO_TOKEN_FILE TMPDIR=/tmp/zgw-task5-notices bun run heavy test -- bun -e 'import {GUARDS,load} from "./test/unit/compaction-notices.guards.ts"; const m=await load("/tmp/zgw-task5-notices/baseline/src"); let failures=0; for(const guard of GUARDS){try{await guard.run(m);console.log("BASELINE_UNEXPECTED_PASS "+guard.name)}catch{failures++;console.log("BASELINE_REPRODUCED "+guard.name)}} console.log("BASELINE_FAILURES "+failures+"/"+GUARDS.length); process.exitCode=failures===GUARDS.length?1:2;'` — exit 1 as expected; all five guards reproduced the baseline defects.
4. `env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_OMO_BIN -u ZGW_DATA_DIR -u ZGW_OMO_URL -u ZGW_OMO_TOKEN_FILE TMPDIR=/tmp/zgw-task5-notices bun run heavy test -- bun test test/unit/hub.test.ts test/unit/work-watch.test.ts` — exit 0; 138 passed, zero failed, 566 ms.
5. `env -u ZIGMINI_HOME -u ZGW_HOME TMPDIR=/tmp/zgw-task5-notices bun run typecheck` — exit 0; genuine TypeScript 7.0.2 `tsc --noEmit`. LSP was attempted first but this compiler distribution has no `tsserver.js`. Kotlin and Biome language servers were also absent; no dependency was installed to change that. Kotlin execution is task 7.
6. `env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_OMO_BIN -u ZGW_DATA_DIR -u ZGW_OMO_URL -u ZGW_OMO_TOKEN_FILE TMPDIR=/tmp/zgw-task5-notices ZGW_MUTATION_FILE_S=150 ZGW_MUTATION_TOTAL_S=150 ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/gateway-provider-compaction/attempt-01 bun run heavy mutation -- bun run test:mutation compaction-notices` — exit 0; seed 1701652942; eight of 35 actual code mutants sampled; eight killed; zero survived; zero equivalent exclusions; 1,122 ms; control passed.
7. `GIT_PAGER= git diff --check` and `GIT_PAGER= git diff --cached --check` — exit 0.
8. `env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_OMO_BIN -u ZGW_DATA_DIR -u ZGW_OMO_URL -u ZGW_OMO_TOKEN_FILE TMPDIR=/tmp/zgw-task5-notices bun run heavy test -- bun test test/unit/private-strings.test.ts` — exit 0; 19 passed, zero failed, 42.80 seconds. The fixed checks found zero findings in staged/tracked files, all ref-reachable file contents and commit/tag/ref surfaces, npm package contents and Android sources. No allowlist or ad hoc scanner was added. A final tracked-file scan includes this claim after staging it.
9. `env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_OMO_BIN -u ZGW_DATA_DIR -u ZGW_OMO_URL -u ZGW_OMO_TOKEN_FILE TMPDIR=/tmp/zgw-task5-notices ZGW_MUTATION_SLICE=1/1 ZGW_MUTATION_FILE_S=150 ZGW_MUTATION_TOTAL_S=150 ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/gateway-provider-compaction/attempt-01 bun run heavy mutation -- bun run test:mutation compaction-notices && env -u ZIGMINI_HOME -u ZGW_HOME TMPDIR=/tmp/zgw-task5-notices bun run typecheck` — exit 0 after explicitly capping the existing runner's slice result as well. Fresh seed 1527634371; eight sampled and killed, zero survived, 1,096 ms; control passed in 104 ms. The final source typecheck also passed. This is a changed sampling input, not an arbitrary repeat of the default run.

Mutation designation: five shared guard tests out of eight new executable gateway behavior tests (62.5%). Counting the two deferred Android behavior scenarios as well gives five out of ten (50%), still above 20%. The mutation test itself is not counted as a behavior test. The fresh seed can be replayed by adding `ZGW_MUTATION_SEED=1701652942` to command 6.

## Failures and corrections

The initial regression monitor timed out at 150 seconds while waiting for other owners' shared test slots; it did not supply baseline evidence. The later original-source run supplied the five expected failures. Preliminary tests found two stale public-message assertions, one nullable proxy session ID and one guard helper name shadowed by a numeric local. All were corrected before the final 138-test/typecheck result. Inspection of the existing runner showed that slice mode can ignore the requested sample count; the new suite now caps that result explicitly and passed the changed-input check in command 9. A read-only Git pager command was interrupted; the non-paged diff checks then passed. No test was skipped or weakened to hide a failure. No pre-existing failing test remains in the scoped result.

## Cleanup receipt

`rm -rf -- /tmp/zgw-task5-notices` followed by the explicit absence check exited 0 and printed `TASK5_TEMP_ROOT_REMOVED`. This removed the archived baseline, locked-restore cache and disposable test roots. `pgrep -fl '[b]un.*compaction-notices.test.ts|[z]gw-task5-notices'` found no matching process; the wrapper exited 0 and printed `TASK5_OWNED_PROCESSES=0`. All owned monitors completed or were stopped. No task-owned gateway, provider, browser, Android process or persistent watcher was started. The mutation fixture runner removed its mutant trees and subprocess groups. The worktree, dependencies and sanitized evidence are retained for parent integration; the read-only source candidate and pristine sibling remain untouched.

Observed disk headroom was about 45 GiB before work and 44 GiB later on this shared workstation. The largest observed Bun RSS decreased from about 3.1 GiB during other concurrent work to about 1.9 GiB at the final resource probe. Final fseventsd RSS was 9,376 KiB; its initial RSS was not captured. No runaway resource condition was observed. These are shared-machine observations, not attribution to this unit.

## Task 7 handoff

Task 7 must use the actual task 6 candidate in `ZGW_OMO_BIN`, then execute the approved web fixture/Aside viewport-theme matrix, `./android/build.sh test-live`, `./android/build.sh app-test dev.zigmini.app.CompactionNoticeScreenTest`, and `./android/build.sh test`. It must inspect the produced images and execute the candidate/provider/runtime continuity gates. It must verify fixture cleanup and FIFO CLEANED acknowledgements. This unit claims none of those results. Independent final review, cross-lane integration and any dev operation remain with the parent.
