# Forced new session: client contract and copy (work 6f7ef2d9)

The main conversation can be moved to a new engine session even while it works ("forced new session"). The gateway
waits for a running turn to end, carries the goal, todo items and subtasks over in a handoff memo, and stops background
items after waiting up to a cap. Only the main (non-agent) conversation has it.

## Wire protocol

Client to gateway (WebSocket):

- `{ "type": "conversation.force.preview", "conv": "<id>" }` asks what a forced change would move and stop now. The
  gateway answers only this socket with frame type `conversation.force.preview` (conv set) and `data: ForcePreview`.
- `{ "type": "conversation.rotate", "conv": "<id>", "force": true }` schedules the forced change. A refusal is an
  `error` frame sent only to this socket (no `seq`) with data `{ message, code }`; `code: "force_agent_unsupported"` for an
  agent conversation.

Gateway to clients (broadcast, live only, never stored): frame type `session.force`, conv set, data
`{ state: "scheduled" | "waiting" | "done" | "failed", requestedAt: ISO, waitUntil?: ISO, waiting?: string[], message?: string }`.
Stored `notice` events and `session.rotated` (reason `manual_force`) also appear; the existing chat code shows them.

```ts
interface ForcePreviewItem { id: string; label?: string; startedAt?: string }
interface ForcePreview {
  available: boolean;                 // false: agent conversation, engine not ready, maintenance
  reason: "agent" | "engine_not_ready" | "maintenance" | null;
  scheduled: { requestedAt: string; waitUntil: string | null } | null;
  turnRunning: boolean;
  dialogs: number;
  questions: number;
  waitMs: number;                     // cap the gateway waits for background items (300000)
  carry: { works: number; decisions: number; goal: { objective: string; status: string } | null;
    todos: { phase: string; content: string; status: string }[]; children: ForcePreviewItem[] };
  cut: { cells: ForcePreviewItem[]; terminals: ForcePreviewItem[]; monitors: ForcePreviewItem[];
    tools: { id: string; name: string; args: string }[]; inProcess: ForcePreviewItem[]; other: ForcePreviewItem[] };
  unknown: string[];
}
```

Clients must parse tolerantly: a missing or malformed field becomes its empty default.

## Copy (en / ko; {x} are placeholders)

- Entry label and card title: "Force a new session" / "강제 새 세션".
- Entry tooltip (web): "Moves this conversation to a new engine session even while it works. A running turn finishes first." /
  "일하는 중이어도 이 대화를 새 엔진 세션으로 옮깁니다. 진행 중인 차례는 먼저 끝냅니다."
- Intro: "The transcript on screen stays. The new session gets a handoff note and continues the work." /
  "화면 기록은 그대로 남습니다. 새 세션은 인계 메모를 받고 일을 이어서 합니다."
- Section "When" / "언제 바꾸나요" (several lines may show):
  - scheduled: "A forced change is already scheduled (requested {time})." / "강제 교체가 이미 예약되어 있습니다(요청 {time})."
  - turnRunning: "A turn is running now. The session changes right after this turn ends." / "지금 차례가 진행 중입니다. 이 차례가 끝나면 바로 바꿉니다."
  - dialogs + questions > 0: "{count} open confirmations or questions must close first." / "열린 확인 창이나 질문 {count}개가 먼저 닫혀야 합니다."
  - none of these: "Now." / "바로 바꿉니다."
- Section "Moves to the new session" / "새 세션으로 넘어가는 것":
  - always: "Part of the recent conversation" / "최근 대화 일부"
  - works > 0: "Open works: {count}" / "열린 작업 {count}개"
  - decisions > 0: "Open decisions: {count}" / "열린 결정 {count}개"
  - goal: "Unfinished goal: {objective}" / "끝나지 않은 목표: {objective}"
  - todos: "Unfinished todo items: {count}" / "끝나지 않은 할 일 {count}개"
  - children: "Subtasks that keep running: {count} (reconnected to the new session)" / "계속 도는 하위 작업 {count}개(새 세션에 다시 연결)"
- Section "Stops when the old session closes" / "이전 세션이 닫힐 때 멈추는 것":
  - cells: "Eval cells: {count}" / "eval 셀 {count}개"
  - terminals: "Background terminals: {count}" / "백그라운드 터미널 {count}개"
  - monitors: "Monitors: {count}" / "감시 {count}개"
  - tools: "Tool calls without a result: {count}" / "결과 없는 도구 호출 {count}개"
  - inProcess: "Subtasks inside the main session: {count}" / "main 안에서 도는 하위 작업 {count}개"
  - other: "Other background work: {count}" / "다른 백그라운드 작업 {count}개"
  - all empty: "Nothing stops." / "멈추는 일이 없습니다."
  - any of cells, terminals, tools, inProcess, other non-empty: "The gateway waits up to {minutes} min for these to end, then closes the old session." /
    "게이트웨이는 이 일들이 끝나기를 최대 {minutes}분 기다린 뒤 이전 세션을 닫습니다." (minutes = waitMs / 60000)
  - unknown non-empty: "Some state could not be read: {items}." / "일부 상태를 읽지 못했습니다: {items}."
- Each count line of children, cells, terminals, monitors, tools, inProcess and other appends up to 3 names (item label,
  else id; tools use the name) after ": ", joined with ", ", plus "…" when there are more.
- Buttons: "Force change" / "강제 교체" (sends the force frame and closes), "Cancel" / "취소".
- available = false: only the reason line and Cancel:
  - agent: "An agent conversation cannot be forced. Use New session." / "에이전트 대화는 강제 교체를 쓸 수 없습니다. 새 세션을 쓰세요."
  - engine_not_ready: "The engine is not ready. Try again later." / "엔진이 아직 준비되지 않았습니다. 잠시 뒤 다시 시도하세요."
  - maintenance: "An update or maintenance is running. Try again later." / "업데이트나 유지보수가 진행 중입니다. 잠시 뒤 다시 시도하세요."
- `session.force` status line: scheduled "Forced change scheduled" / "강제 교체 예약됨"; waiting
  "Forced change: waiting for background work (until {time})" / "강제 교체: 백그라운드 작업을 기다리는 중({time}까지)";
  done and failed clear it (failed: the server also stores a notice).
