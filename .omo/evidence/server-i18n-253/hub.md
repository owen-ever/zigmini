# Improvement 253 - hub area handoff (node: hub)

Worktree `~/Developer/zigmini-gateway-wt/server-i18n-c9d7a5e6`. Files changed: src/hub.ts, src/protocol.ts, src/approvals.ts, src/decisions.ts, src/transcript.ts, src/cli/rotate-main.ts, test/unit/hub.test.ts, test/unit/manual-compact.guards.ts, test/unit/forced-rotation.guards.ts, test/unit/decisions.test.ts, test/unit/rotate-main.test.ts, new test/unit/hub-text.guards.ts, new test/unit/hub-text.test.ts, new test/mutation/hub-text.test.ts. No commit made.

## 1. Translated texts (file:line -> English; the Korean text is kept unchanged as `ko`)

All are `Text` consts; `say(...)` is called when the event is made (rule 7).

src/hub.ts
- 89-102 `COMPACTION_RECOVERY.*.message` (compaction failure recovery advice, 14 kinds), e.g. 95 refused -> "The provider refused the summary. Fix the cause, then try again."; 101 provider -> "Fix the cause, then try again."
- 107-111 `COMPACT_REFUSED` (`/compact` refused notice), e.g. 107 engine -> "The conversation was not summarized because the engine is not connected. Send /compact again after the connection returns."
- 114 `COMPACTION_FAILED` -> "Could not summarize the conversation. The earlier content was kept. {recovery}" (used at 2296 and in `compactNotReported()` 117-119)
- 235 `COMPACTION_REQUIRED_MESSAGE` -> "The engine did not receive this message because the conversation summary did not finish. ... press 'New session'."
- 241-284 `HUB_TEXT` (exported):
  - 242 newConversation -> "New conversation" (default title, used 886)
  - 243 engineDisconnected -> "The engine connection was lost." (dialog cancel reason, 949)
  - 244 recoveryFailed -> "Could not recover the previous work: {error}" (1012)
  - 245 closeChecking -> "Checking whether the session closed. The message will be delivered after the check." (1069)
  - 246 workNotifyFailed -> "Could not send the work result notification: {error}" (1126)
  - 247 workReceiptUnknown -> "Could not confirm that the work result notification was received. The result record is kept." (1188)
  - 248 workReconcileFailed -> "Could not check the work result notifications: {error}" (1233, 1253)
  - 249 inputQueued / 250 inputConsumptionUnknown (1314)
  - 251 queuedResumeFailed (1325), 252 userInputReconcileFailed (1349)
  - 253 sessionTransition -> "Switching session" (session.transition label, 1392, 1516; same label as web/i18n/main.js head.sessionTransition)
  - 254 sessionRotated -> "Switched to a new engine session ({reason}). ...{extra}"; 256 rotatedAfterFailure (1611-1612)
  - 257 closeResolved (1682); 258 closeRecoveryExhausted (keeps the `session_close_recovery_exhausted:` code prefix, 1689)
  - 260 rotationQuestionClosed -> "This question was closed by a session switch. If you answer it in the inbox, the answer goes to the new session." (action.resolved reason, 1852)
  - 261 continuityProtected -> "{message}. The same engine session is kept. ..." (2004)
  - 263 userStopped -> "The user stopped the task." (dialog cancel reason, 2030)
  - 264 stopped -> "Stopped the task." (2242); 265 modelResponseError -> "Model response error" (2244)
  - 266 compactionStarted (2277), 267 compactionCancelled (2291), 269 compactionCompleted (2304)
  - 270 turnEnded -> "The task finished." (dialog cancel reason, 2315)
  - 271 permissionTitle -> "Permission request: {tool}" (action.request dialog title, 2392; web label approval.permissionRequest)
  - 272 endedWhileOff -> "This question ended while the gateway was off." (action.resolved reason, 2504, 2509)
  - 273 reattached (2643), 274 sendReceiptUnknown (2665), 276 recovered (2670), 277 interrupted (2680), 279 autoContinue (2690)
  - 280/281 recoveredOne/recoveredMany -> " Filled in 1 missed answer." / " Filled in {count} missed answers." (`recoveredNote`, 3146-3150, now exported for tests)
  - 282 multiSelect -> " (multiple choices allowed)"; 283 questionUnreachable -> "The question window did not reach the web. Press Stop, then answer in the chat." (question fallback notice, 3073-3075)
- 287-293 `ROTATION_REASON` (reasonLabel 1886-1892): size -> "the session file reached {mb} MB", compactions -> "compaction ran {count} more times", compaction_failed -> "the conversation summary failed {count} times in a row", manual -> "requested directly", age -> "the session passed {hours} hours and is idle". The user notice (1611) uses `reasonLabel(reason, serverLanguage())`; the engine context (`[게이트웨이 알림]` hand-off) uses `reasonLabel(reason, "ko")`, so its Korean text is unchanged.

src/protocol.ts:9-12 `ROTATION_HELD_MESSAGE` is now a `Text`: "The same session is kept because some work is in progress or not yet confirmed."
src/cli/rotate-main.ts:301 compares with `isTextOf(text, ROTATION_HELD_MESSAGE)` (both languages).
src/approvals.ts:4 `DIALOG_TIMEOUT_REASON` -> "Cancelled automatically because the deadline passed." (used 49)
src/decisions.ts:70-73 `DISMISSED_REASONS` (exported): user_cancelled -> "Deleted from the inbox, so the question was cancelled", user_dismissed -> "Deleted from the inbox"; lookup now uses `Object.hasOwn` and `say` (579-581).
src/transcript.ts:20 `SESSION_ROTATED_TEXT` -> "Engine session switched ({reason}): {from} -> {to}" (68).

## 2. Texts left untranslated, with reason

- src/hub.ts:226 `(제목 없음)` in `decisionTitle`: CONFIRMED its only caller is `handoffOpenItems` (1866), which builds the engine hand-off context. Engine-facing, kept.
- src/hub.ts:436 `CONTINUE_PROMPT` `[게이트웨이 알림] ...`: prompt sent to the engine.
- src/hub.ts:1367 `[첨부 이미지 N장: ...]`: image note sent to the engine.
- src/hub.ts:1863-1866, 1912-1915 hand-off lines (`끝나지 않은 작업은...`, `열린 결정(받은편지함)...`, `[게이트웨이 알림] 이 대화는 새 엔진 세션으로...`, `이전 세션의 전체 기록은...`, `아래는 직전 대화의...`): engine context.
- src/hub.ts:1957 `[이번 메시지]`: engine prompt marker.
- Dialog cancel reasons (`cancelScope`): CONFIRMED they do not reach the engine (onDialogResolved 2409-2420 sends only `cancelled: true`); they reach the web as action.resolved, so they were translated, not kept.
- src/cli/rotate-main.ts help, log and result lines: terminal CLI output, out of scope by design rule 4.
- Log lines (`console.error`) unchanged.

## 3. Tests and commands

Added: test/unit/hub-text.guards.ts (6 guards), test/unit/hub-text.test.ts (runs the 6 guards + 4 tests: placeholder/no-Hangul check of every HUB_TEXT, ROTATION_HELD_MESSAGE in both languages, DISMISSED_REASONS in both languages, permission title + cancel reason through a real Hub in both languages), test/mutation/hub-text.test.ts. Guards are 6 of 10 new tests (60%).
Updated: rotate-main.test.ts (held message recognized in en and ko; main.ts source check accepts `ROTATION_HELD_MESSAGE` or `say(ROTATION_HELD_MESSAGE)`), hub.test.ts (English expectations; the Android shipped-fixture test runs with `setServerLanguage(() => "ko")` and restores "en"), manual-compact.guards.ts, forced-rotation.guards.ts, decisions.test.ts (English expectations).

Commands (in the worktree):
- `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$USER" SHELL=/bin/zsh TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/hub-text.test.ts` -> 10 pass, 0 fail.
- Same env, `bun test` on the 32 unit files that load the changed modules or their guards (activity-web, approvals, blocked-main-question, compaction-deadlock, compaction-failure-log, decision-reconcile, decisions-web, decisions, forced-rotation, history, hub, inbox-chat-question, ledger, main-question-release, reobserved-question-review, work-watch, manual-compact, notification-history, persona-api, persona-compaction, persona-session, store, persona-web, question-deadlock, question-rebind, replacement-question-ids, rotation-hold, rotation-ownership, update-helper, work-question-handoff, rotate-main, hub-text) -> 624 pass, 0 fail.

## 4. Mutation

`perl -e 'alarm shift; exec @ARGV' 900 env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- env -i ... bun run test:mutation hub-text`
- Seed 1044153418, sample 8 of 16 candidates, killed 8/8, 0 survivors, EQUIVALENT empty.
- Evidence: `.omo/evidence/mutation/2026-11-01T110548.353Z-hub-text-seed1044153418.json`.
- Regions: hub.ts reasonLabel, refuseCompact, recoveredNote; transcript.ts session.rotated branch; approvals.ts dialog timeout.

## 5. tsc

`env -i ... bunx tsc --noEmit`: 0 errors in my files. Errors seen at the time of the run were only in other areas' files: test/unit/commands-text.guards.ts (55-111) and test/unit/web-i18n-c.test.ts (58-61).

## 6. Changes other areas must make

- REQUIRED, src/main.ts:537 (not in my scope): `ROTATION_HELD_MESSAGE` is now a `Text` object. main.ts still sends it as `{ message: ROTATION_HELD_MESSAGE }`, so the web would receive an object instead of a string. tsc does not catch this (the data field is untyped). Change it to `say(ROTATION_HELD_MESSAGE)` and import `say` from ./server-text.ts. test/unit/rotate-main.test.ts:150 accepts both the current and the fixed form.
- test/runtime/session-continuity-protection.test.ts:295 expects `label: "세션 교체 중"`; with the default English language the label is "Switching session". It needs `setServerLanguage(() => "ko")` or the English label (runtime test, not in my scope; not run by me).
- test/fixtures/persona-web-qa.ts:184 waits for `/대화 요약을 완료/`; in English the notice is "Finished summarizing the conversation. Continuing in the same session." (browser QA fixture, not run by me).
- Static fixtures with Korean copies (test/fixtures/scroll-nav-server.ts:21, transition-ui-server.ts:27, inbox-ui-server.ts:57, android/core/src/test/resources/compaction-envelopes.json) are hand-written data, not compared to the Hub at runtime except the Android fixture, which hub.test.ts now checks under Korean.
- Hand-off names in hub.test.ts (1549, 1574) now expect "Me"/"Zig": this follows the profile area's language-aware default names (src/profile.ts NICKNAME_DEFAULT), not a hub change.
- No contract test (test/contract/**) asserts any of these Korean texts (grep over test/ found none).
