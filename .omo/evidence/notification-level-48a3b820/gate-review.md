# Notification levels final gate review

Date: 2026-10-21. Baseline: origin/dev `fad5f03b`.
Scope: the isolated notification-level-48a3b820 worktree. This reviewer modified only this report. No source changes, commits, deployment, production database access or phone operations were performed.

## Recommendation

recommendation: APPROVE

sourceRecommendation: APPROVE

blockers: []

wholeSuiteGate: PASS

Both findings from the interim review are corrected in the actual source/index. No remaining demonstrated failure of the notification contract was found. This is the ONE final source review. The parent subsequently observed the frozen full-suite and final security checks complete successfully, as recorded below; no source changed after the approved correction.

## Original intent and desired outcome

originalIntent: Choose inbox-only by default or all completed agent replies from web settings or Android work status, with one persisted value per gateway and unchanged existing inbox, explicit-notice, schedule and vibration policy.

desiredOutcome: Exactly two choices synchronized through the gateway. Every completed native main/work assistant message and every distinct explicit main publication notifies once logically. Replay preserves identity; identical text from different messages stays distinct. No user, streaming, incomplete-error or progress-precomment notifications, stale cross-gateway settings, or regressions to existing work behavior.

userOutcomeReview: The reviewed settings/occurrence code and actual UI captures satisfy the requested notification behavior. The authoritative `final-contract.md` correctly treats explicit work-result publication as a separate completed chat message, unlike generic rendering or progress. The corrected WorkRouter directly collects persisted entries without adding per-message runtime-state reconciliation. Both previously identified regressions are resolved at the source level; final aggregate verification is parent-observed evidence recorded below.

## Resolved findings

### C-ANDROID-CHECK: executable entrypoint restored

Original evidence: `android/build.sh:1` had changed Git mode `100755 => 100644`; direct invocation failed before executing code with `Permission denied`, exit 126.

Correction independently verified: `git ls-files -s android/build.sh` now reports `100755`; `test -x android/build.sh` returns 0; `git diff --summary origin/dev -- android/build.sh` produces no mode change. Script contents retain the focused command and mutation-slot changes. The documented entrypoint in `plan.md` and `AGENTS.md:8-9` is restored. This finding is CLOSED, not a current blocker.

### C-EXISTING-BEHAVIOR: notification events no longer resample work runtime state

Original evidence: the new blanket `message_end`/`entry_appended` branch called full `reconcile`, whose delayed `get_state` result could change a running work to `unknown`. The parent reproduced this in the unchanged `test/contract/update-restart-continuity.contract.test.ts:247`; the first frozen run ended with unit 1953 passing and contract 119 passing / 1 failing.

Correction independently inspected: `src/work.ts:661-669` collects the persisted `entry_appended` through the existing owner/revision observer and does not queue full reconciliation on either per-message event. The normal settled path at `src/work.ts:699-703` and startup reconciliation remain. The new work unit fixture at `test/unit/work.test.ts:247-252` now emits each actual persisted entry, preserving coverage of all same-text distinct messages instead of depending on the removed side effect. `git diff --name-only origin/dev -- test/contract/update-restart-continuity.contract.test.ts` is empty: the existing failing contract was not edited green.

Parent-reported focused verification: `test/unit/work.test.ts`, `test/contract/update-restart-continuity.contract.test.ts`, and `test/contract/notification-server.contract.test.ts`, 85 pass / 0 fail, exit 0 in 12.23 seconds, monitor `mon_T6XRNW80SFCJ1W3B`. This was not rerun by the reviewer, as requested. Source inspection confirms removal of the regression path. This finding is CLOSED at the source-review level; aggregate verification is tracked below.

## Contract and adversarial review

| Criterion | Inspected source/test evidence | Result |
| --- | --- | --- |
| Exactly two gateway-persisted values and default | `src/protocol.ts:121-132`, `src/reply-notifications.ts:56-62,125-143`, Store settings writes; strict API/body/method cases | No blocking defect found |
| Authentication and ACK authorization | Existing app/origin admission precedes the settings route in `src/main.ts:572-640`; approved notify-only ACK plus sent-ID check; real contract exercises anonymous, foreign-origin and wrong-channel ACK rejection | No blocking defect found |
| Each native message and current owner | Hub/WorkRouter ownership guards, raw completion/error selection, direct persisted entry hooks, same-text distinct entry IDs, persistence-before-park tests | No blocking defect found |
| Main publication and replay | `src/store.ts:1495-1533` admits one occurrence in the publication transaction and returns original events on retry; publication guard checks default non-backfill; rendering/precomment paths do not admit | No blocking defect found |
| Toggle and recovery boundaries | Baselines before enable, revision rejection, atomic pending cancellation on disable, startup terminal-work-tail recovery, restart and receipt tests | No blocking defect found |
| Web concurrency and failure | Connection epochs/generations, serialized PUT, confirmed-value rendering; deferred GET/PUT/event/parse/error/reconnect guards | No blocking defect found |
| Android active-gateway isolation | Session/API/generation capture, activation reset, noncancellable old-gateway read/write tests, active-gateway-only control and retained picker | No blocking defect found |
| Android durable replay | Per-gateway committed handled receipts, replay re-ACK without repost, distinct IDs, blocked-channel/no-reservation behavior, gateway chat routing | Accepted with crash limitation below |
| Existing behavior | Question-presence policy, explicit `/api/notify`, schedules, security-check setting and gateway picker are retained; corrected notification events do not add runtime-state sampling | No blocking defect found |
| Runtime/privacy/scope | No new dependency, production/version/phone operation or exposed credential/personal path identified in the reviewed artifacts; resource costs recorded below | No demonstrated criterion failure |

Native selection rejects users, tools, custom entries, thinking-only content, empty text, absent completion evidence, aborted messages and native errors. Successful text with `stop`, `toolUse` or `length` is eligible. Identity is native session plus entry ID, not text. Generic `message.final` rendering does not feed the collector. Publication admission is separate and transactional, as the final contract requires.

## Actual visual inspection

I opened all twelve PNGs under `.omo/evidence/notification-level-48a3b820/`, not merely their reports or filenames:

- `web-desktop-inbox.png`, `web-desktop-all.png`, `web-mobile-inbox.png`, `web-mobile-all.png`.
- `notifications-inbox-only-single-320.png`, `notifications-all-replies-single-320.png`, `notifications-inbox-only-multi-320.png`, `notifications-all-replies-multi-320.png`.
- `notifications-inbox-only-single-390.png`, `notifications-all-replies-single-390.png`, `notifications-inbox-only-multi-390.png`, `notifications-all-replies-multi-390.png`.

Both choices are readable and selection is clear. No notification control overlaps or clips. Single-gateway settings remain visible; the multiple-gateway picker remains above them. The short diagram uses the existing independent scrolling region. No personal path or credential is visible in the displayed captures. The engine-disconnected fixture label was observed and is not confused with gateway transport readiness.

Whole-web-page layout/console claims remain parent QA evidence because committed web PNGs are notification-section crops. `web-qa.md` records the full-viewport inspection and expected fixture/browser errors. Failed PUT was exercised in deterministic guards rather than injected during the manual browser run.

## Direct remove-ai-slops and programming review

Loaded the available `remove-ai-slops/SKILL.md`, `programming/SKILL.md` and TypeScript reference. Applied their review criteria without running an unrelated refactor workflow.

- Existence/reuse: occurrence collection, shared settings synchronization and durable Android receipt handling serve the requested outcome. Existing API auth, notification posting owner, mutation framework, ledger reads, native select and PillButton are reused. No dependency or speculative generic framework was added.
- Excessive/useless/removal-only tests: no deletion-only tests, removal-certification tests or prompt/prose pins were found. Wire parser/ACK assertions cover machine-consumed data; UI labels locate shipped controls. The exported web route-constant assertion is redundant with an actual request assertion, but is not its test's only behavioral evidence and does not block this goal.
- Tautology/implementation mirroring: same-text inputs have distinct native IDs; stale results differ from newer confirmed values; failed writes preserve the opposite confirmed mode. Expected outcomes are independent of output under test. Tests observe delivered identities, persistence, posted notifications, selected state or wire requests.
- Async/isolation: new TypeScript tests use deferred requests/events, Android model tests use deferred completion and looper draining, and enclosing timeouts bound failure rather than success. No new sleep-based success wait was found. Existing tests were not removed, skipped or weakened. The existing continuity contract was kept unchanged through the correction.
- Guards: current server source has 12 shared guards / 26 ordinary cases including API, Hub, WorkRouter and contracts; Web 23/23; Android 9/39. Each exceeds 20%. The ledger's server 11/25 count predates the final publication guard and does not affect compliance. Counts alone are not approval evidence.
- Production extraction/parsing/normalization: new parsing occurs at actual HTTP/native/socket boundaries. Text filtering does not collapse equal replies or synthesize native identities. The unnecessary full WorkRouter reconciliation per message identified during review has been removed; direct persisted-entry collection preserves the intended behavior without the unrelated runtime-state mutation.
- Programming/maintenance: new protocol/observer inputs are readonly. Existing plain-ID, JSON assertion, broad boundary-error and large legacy-module patterns are noted, not used to impose an unrelated architectural rewrite. No new compatibility layer or fallback for an invented contract was required.
- Scope: only the report was written by this reviewer. The reviewed task diff adds no version bump, production deployment or phone operation.

Previous-report coverage check: `verify-server.md` and `verify-clients.md` are component verifications and do not explicitly document both skills or the full requested overfit/slop taxonomy. No separate code-review report or notepad path was supplied/found in the evidence directory. This final report supplies the direct skill-perspective review. I do not claim earlier reports performed it. That input gap is a NOTE, not an invented blocker or reason for a second final review.

## Verification evidence and exact gaps

Independently observed:

- Changed production/test diff portions and relevant ownership, auth, cursor and session-lifecycle neighbors against origin/dev.
- All twelve actual PNGs.
- Earlier `git diff --check origin/dev` exit 0.
- Original executable-mode failure and its corrected index/filesystem mode.
- Corrected WorkRouter event path, realistic per-entry fixture and unchanged existing continuity contract.
- Actual mutation artifacts: server seed 88436052 has 16 killed / no survivors, including publication admission mutants; Web seed 529579741 has 24 killed / no survivors; Android seed 1326009492 has 12 killed with explicit literal-null/dead-marker equivalent exclusions. Some Web mutants were killed by bounded timeout, not assertions.
- Current Android mutation XML has zero failures/errors/skips and agrees with seed 1326009492. Core notification API XML has three passing cases. GatewayLiveTest XML records the existing separate-live-harness assumption skip.

Preserved artifact paths:

- `.omo/evidence/mutation/notification-server-seed88436052.json`.
- `.omo/evidence/mutation/notification-web-seed529579741.json`.
- `.omo/evidence/mutation/android-notification-settings-20261021-153746-seed1326009492.txt`.
- `android/app/build/test-results/testDebugUnitTest/TEST-dev.zigmini.app.NotificationSettingsMutationTest.xml`.
- `android/core/build/test-results/test/TEST-dev.zigmini.core.NotificationSettingsApiTest.xml`.
- `android/core/build/test-results/test/TEST-dev.zigmini.core.GatewayLiveTest.xml`.

Parent-run evidence, not independently rerun:

- Final Android full test/build: 504 passes, one existing assumption skip, zero failures/errors and debug assembly, exit 0, documented in `android-qa.md`. The later filtered mutation run replaced the full app XML directory, so the aggregate app result is not reconstructable there now.
- Focused server 245-test result before the event correction; final 85-test work/continuity/native-contract correction run described above.
- Heavy mutation execution. I inspected result artifacts but did not launch duplicate runs. The final correction affects WorkRouter event dispatch and file mode, not the sampled collector/Store/Web/Kotlin mutation target regions, so those artifacts retain their stated bounded relevance.
- Final frozen full `test:all`, monitor `mon_MBM2N2X0MH8JJKP5`: parent observed exit 0; typecheck passed, unit 1953 pass / 0 fail across 142 files in 187.67 seconds, contract 120 pass / 0 fail across 42 files in 339.85 seconds. Whole-suite gate is PASS. The earlier frozen failed run and mixed-tree runs are not final success evidence. No source changed after the approved correction.
- Final fixed security command, monitor `mon_HJ3N05GEHEPD8G8K`: parent observed `bun test test/unit/private-strings.test.ts` exit 0, 19 pass / 0 fail; tracked/evidence findings 0 and reachable-history findings 0.
- Language-server limitation remains explicit: TS7 tsserver unavailable and Kotlin server absent. Compiler/build checks are the substitute, not a claimed clean LSP result.

No physical-phone notification or forced-process-crash test was performed. This task explicitly excludes phone operations. No additional tests or heavy checks were launched by this reviewer.

## Residual limitations, not blockers

1. Android handled-receipt commit precedes OS post. A process death between them can lose one alert while preventing duplicate replay. The final contract explicitly accepts that boundary; no atomic distributed exactly-once posting claim is approved.
2. Occurrence rows/ACKs, connection sent-ID sets and Android receipt preferences grow without a cap. Pending queries inspect retained history; activation and enabled startup read historical sources sequentially. These have storage/latency costs but no demonstrated failure of a stated scale or retention ceiling. No speculative pruning requirement is imposed.
3. The final source verdict remains APPROVE; whole-suite and security completion are parent-observed evidence, not independently rerun by this reviewer.

## Checked artifact paths

Evidence root `.omo/evidence/notification-level-48a3b820/`: `final-contract.md`, `plan.md`, `verification.md`, `web-qa.md`, `android-qa.md`, `implement-server.md`, `implement-web.md`, `implement-android.md`, `verify-server.md`, `verify-clients.md`, `mutation-followup.md`, `qa-server.ts`, and all twelve PNGs named above.

Production/test changes: `src/{main,hub,work,store,protocol,reply-notifications}.ts`; `web/{app.js,index.html,notifications.js,notifications.d.ts}`; Android `AppModel.kt`, `MainActivity.kt`, `ReminderNotifier.kt`, `ui/{Screens,NotificationSettings}.kt`, core `{Gateway,NotificationSettings,ReplyNotifications}.kt`, `android/build.sh`; neighboring `NotifyConnections.kt`; `test/unit/{notification-server.guards,notification-server.test,notification-web.guards,notification-web.test,hub.test,work.test}.ts`; `test/contract/{notification-server.contract.test,question-notifications.harness}.ts`; `test/mutation/{notification-server,notification-web}.test.ts`; Android notification API/model/guard/screen/mutation tests and `ReminderNotifierTest.kt`. Existing large files were inspected through all changed portions and relevant neighbors, not unrelated whole-file code.

Existing regression contract: `test/contract/update-restart-continuity.contract.test.ts:180-289`.

Documentation diff: paired root README, Android README, manual and operator files; `CHANGELOG.md`; `docs/patch-notes-next.md`; build requirement `AGENTS.md:8-9`; CI parity `.github/workflows/ci.yml:80`.

This replaces the obsolete provisional findings. No remaining code correction is requested by this final review.
