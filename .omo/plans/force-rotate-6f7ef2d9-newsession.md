# Work 6f7ef2d9, command 2: one "New session" button (replaces the separate forced button)

Operator decision (2026-12-18): no separate "Force a new session" button. The existing New session button stays.
When nothing holds the rotation it works as today. When the rotation is held, a confirm card shows why it is held,
what moves to the new session and what stops; on approval the forced (scheduled) rotation runs.
CLI `zigmini rotate-main --force` stays as it is.

## Gateway contract (owned by the parent session; clients rely on it)

- `{"type":"conversation.force.preview","conv":C}` answers `conversation.force.preview` with the existing ForcePreview
  data plus one new field: `blockers: string[]`. Empty means a plain New session goes through now. Kinds (fixed set, in
  this order; a client shows unknown kinds with the `other` label):
  `main_turn`, `dialog`, `question`, `goal`, `todo`, `children`, `eval_cells`, `terminals`, `tool_calls`,
  `in_process_children`, `other`.
- A plain `{"type":"conversation.rotate","conv":C}` that the gateway holds is refused with an `error` frame for that conv:
  `code: "turn_running"` (as today) or `code: "rotation_held"` (new: the engine-side checks held it). Both mean "held".
- `{"type":"conversation.rotate","conv":C,"force":true}` is unchanged (scheduled forced rotation, `session.force` frames).
  An agent conversation is refused with `code: "force_agent_unsupported"`.

## Client flow (web and Android, the same)

1. New session pressed in an agent conversation: unchanged (web: today's confirm, then the plain rotate).
2. New session pressed in `main`: send the preview request. When its answer arrives for that conversation:
   - `available` false: show the unavailable card (reason line, only Cancel), as the forced card did.
   - `blockers` empty: today's plain confirm, then the plain `conversation.rotate`.
   - `blockers` not empty: the held card (below). Confirm sends `conversation.rotate` with `force: true`.
3. A plain rotate refused with `turn_running` or `rotation_held` for `main` (a race after the preview): ask the preview
   again and open the held card from that answer.
4. `session.force` status line and the chat notices: unchanged.

## Held card copy (English / Korean)

- Title: "New session is held" / "새 세션이 막혀 있습니다"
- Intro: "A plain new session waits until these end. Change anyway: the gateway schedules the change, and the new session
  continues the work with a handoff note." / "보통 새 세션은 이 일들이 끝날 때까지 기다립니다. 강제로 바꾸면 게이트웨이가
  교체를 예약하고, 새 세션이 인계 메모로 일을 이어서 합니다."
- New first section heading: "Why it is held" / "막힌 이유", one line per blocker kind:
  - main_turn: "A turn is running" / "차례가 진행 중입니다"
  - dialog: "An approval dialog is open" / "승인 창이 열려 있습니다"
  - question: "A question is open" / "질문이 열려 있습니다"
  - goal: "An unfinished goal" / "끝나지 않은 목표가 있습니다"
  - todo: "Unfinished todo items" / "끝나지 않은 할 일이 있습니다"
  - children: "Subtasks are running" / "하위 작업이 돌고 있습니다"
  - eval_cells: "Eval cells are running" / "eval 셀이 돌고 있습니다"
  - terminals: "Background terminals are running" / "백그라운드 터미널이 돌고 있습니다"
  - tool_calls: "A tool call has no result yet" / "결과를 기다리는 도구 호출이 있습니다"
  - in_process_children: "Subtasks run inside the main session" / "main 안에서 하위 작업이 돌고 있습니다"
  - other: "Other background work" / "다른 백그라운드 작업이 있습니다"
- The existing sections stay after it: When, Moves to the new session, Stops when the old session closes, the wait note.
- Buttons: "Change anyway" / "강제로 바꾸기" (danger style) and "Cancel" / "취소" (focused first).
- The unavailable card keeps its existing title text from the forced card, retitled "New session" / "새 세션".
- Removed everywhere: the separate header button / menu entry "Force a new session" / "강제 새 세션" and its tooltip.
  The status line texts ("Forced change scheduled" / "강제 교체 예약됨", the waiting text) stay.
