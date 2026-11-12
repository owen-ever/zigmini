# Gap notify 56c69b17: C-4 collaboration fallback notice and the Q-18 notification assertion

Base eb8c6305. All test commands ran under `bun run heavy <test|mutation>` with a minimal environment.
The worktree has no final/F1.md; the plan text came from commit 4e583337 (.omo/plans/agent-collaboration-292.md).

## Plan lines implemented
- C-4 (plan line 137): "새 이벤트를 모르는 앱에는 `notice {kind:"collaboration",requestId,direction,message}`를 보내되 웹은 같은
  request/direction notice를 카드와 중복 렌더하지 않는다. 같은 conv의 fallback만 보이며 다른 agent conv는 기존 필터가 버린다."
- Q-18 (plan line 268): "기존 main/work 질문·작업·알림·Android 현재 conv 필터 시험 | 기존 계약 불변; peer 중간 결과 추가 진동 없음".

## Design
- src/hub.ts `collaborationNotice()`: maps one stored `message.collaboration` event to exactly
  `{kind:"collaboration",requestId,direction,message}`; anything else gives null. Four HUB_TEXT entries (en/ko) name the four sides
  (request sent/received, result sent/received); the message text follows after a colon when present.
- src/hub.ts `noticeCollaboration()`: emits that notice through the existing `emit(conv,"notice",…)` path (stored and broadcast) in
  the same conversation as the message, once, when the message is first published:
  - request: `collaborationQueued()` right after each side's message is published;
  - reply: `finalizeCollaboration()` after a result commit, for the result's message (matched by resultId) on both sides.
  A replay publishes nothing new, so no second notice is made.
- web/collaboration.js `isCollaborationFallback()` and web/app.js `case "notice"`: the web skips a well-formed collaboration notice,
  because the same request/direction is drawn as its card. Android needs no change: its existing conversation filter drops other
  conversations (AgentConversationGuardTest).

## Fail before (base src/hub.ts and web files, new tests)
- fail-before-unit.log: N1..N5 fail (0 pass, 5 fail).
- fail-before-contract.log: C-4 fails (no notices); Q-18 fails at the notice count (0 of 4). Q-18's notification assertions pass
  on the base too: they pin existing behavior (no notification from the peer turn, none in inbox-only mode).

## Pass after
- typecheck.log: exit 0.
- verify-tests.log: test/unit/agent-collaboration-*, hub, notification*, test/contract/agent-collaboration-*: 553 pass, 0 fail.
- The existing web pins were updated to the new export: the exact app.js import line (C-10) and a mutation region plus guard
  for `isCollaborationFallback` (every export of web/collaboration.js must be covered).

## Mutation (fresh random seeds)
- test/mutation/agent-collaboration-notice.test.ts: seed 2638245098 (mutation-notice.log) and seed 4275798967
  (mutation-web-and-notice.log): each 10 created, 10 killed, 0 survivors. Excluded/equivalent: none.
- test/mutation/agent-collaboration-web.test.ts (the new region joins its sample): seed 1401096899, 24/24 killed
  (mutation/…-agent-collaboration-web-seed1401096899.json).
- Watcher ratio: 10 watchers over 8 new cases (5 unit guards, 2 contract tests, 1 mutation test) plus 1 new web guard.
- Not covered by a mutation watcher: the reply-side loop in finalizeCollaboration (only the engine contract test reaches it).
