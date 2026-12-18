# Forced main session rotation with takeover (work 6f7ef2d9)

Branch `feat/force-rotate-main-6f7ef2d9`, worktree `~/Developer/zigmini-gateway-wt/force-rotate-6f7ef2d9`, from origin/dev b57d73aa.

## Decisions (operator, 2026-12-18)

1. Entry points: web and Android "강제 새 세션" button with a confirm card (what moves to the new session, what stops); CLI `zigmini rotate-main --force`.
2. A running main turn is never stopped. The forced rotation is scheduled and runs right after that turn ends.
3. An unfinished goal or todo never holds it. They go into the handoff memo.
4. Gateway only (no engine patch):
   - G1: detached eval cells, background terminals, tool calls without a result and in-process children are waited for up to `TAKEOVER_WAIT_MS`; after that the rotation goes ahead and `close_session` ends them.
   - G3: the bridge readiness returns the wake item lists and the unresolved tool calls; the Hub writes them into the handoff memo.
   - G4: the memo names the old child ids and how to take them over (task_send with all_scope; task_output cannot read them from the new session).
   - G5: when the new main session opens, the gateway sends an all_scope task_send to every still-running category (process) child, so later results and completion notices reach the new main.
5. An open approval dialog or native question still holds a forced rotation.
6. Automatic rotation limits: age 6 h -> 3 h, quiet time 20 min -> 10 min, file size 50 MB -> 20 MB, update compactions 10 -> 5.

## Cap

`TAKEOVER_WAIT_MS = 5 min`. Basis: a detached eval cell's own run budget defaults to 300 s
(senpi-codemode `src/config/settings.ts:141` `DEFAULT_RUN_BUDGET_SECONDS = 300`), so a default cell has ended by then.
Background terminals and in-process children have no built-in end, so a longer wait only delays a rotation the user
forced. Poll interval while waiting: `TAKEOVER_POLL_MS = 5 s`.

## Wire protocol

Client to gateway (WebSocket):

- `{ "type": "conversation.rotate", "conv": "<id>", "force": true }`: schedule a forced rotation. `force` must be `true`
  when present (`invalid_force`), and cannot be combined with `open` (`invalid_force`). An agent conversation is refused
  with `error {message, code: "force_agent_unsupported"}`.
- `{ "type": "conversation.force.preview", "conv": "<id>" }`: ask what a forced rotation would move and stop now.

Gateway to client:

- `conversation.force.preview` (only to the requester, `conv` set): data `ForcePreview` below.
- `session.force` (live broadcast, not stored), data:
  `{ state: "scheduled" | "waiting" | "done" | "failed", requestedAt: ISO, waitUntil?: ISO, waiting?: string[], message?: string }`.
  `scheduled` when accepted (also when one was already scheduled), `waiting` while background items run (until
  `waitUntil`), `done` after the rotation, `failed` when it ended without a rotation.
- Stored `notice` kinds for people: `session-force-scheduled`, `session-force-waiting`, `session-force-failed`,
  `session-force-continued`.
- `session.rotated` with `reason: "manual_force"` (unchanged event).

```ts
interface ForcePreviewItem { id: string; label?: string; startedAt?: string }
interface ForcePreview {
  available: boolean;                 // false: agent conversation, engine not ready, maintenance
  reason: "agent" | "engine_not_ready" | "maintenance" | null;
  scheduled: { requestedAt: string; waitUntil: string | null } | null;
  turnRunning: boolean;               // rotation waits for this turn to end
  dialogs: number;                    // open approval dialogs: rotation waits
  questions: number;                  // open native questions: rotation waits
  waitMs: number;                     // TAKEOVER_WAIT_MS
  carry: {                            // moves to the new session
    works: number; decisions: number;
    goal: { objective: string; status: string } | null;
    todos: { phase: string; content: string; status: string }[];
    children: ForcePreviewItem[];     // category children in their own process: keep running, reconnected
  };
  cut: {                              // ends when the old session closes (after waiting up to waitMs)
    cells: ForcePreviewItem[];        // detached eval cells
    terminals: ForcePreviewItem[];    // background terminal sessions
    monitors: ForcePreviewItem[];     // terminal monitors (end at close, never waited for)
    tools: { id: string; name: string; args: string }[];   // tool calls without a result
    inProcess: ForcePreviewItem[];    // children that run inside the main process, or whose kind is unknown
    other: ForcePreviewItem[];        // other background owners (label = source name)
  };
  unknown: string[];                  // "task_registry" | "goal" | "todo" | "readiness"
}
```

## Bridge (host/omo-bridge/continuity-control.ts)

- Keeps each wake source's items (`items`, or legacy `monitors`).
- `zgw.continuity_readiness_takeover`: always returns the lists; `status` is `unknown` with `native_run`,
  `native_queue` or `native_compaction` while the native is busy, else `ready`. `waiting` names the G1 kinds still
  running: `eval_cells`, `terminals`, `in_process_children`, `tool_calls`, `task_registry_unknown`, `native_wake:<source>`.
  A senpi-task child's mode comes from `task_output` (mode tail, tail_lines 1) through `pi.executeTool`, cached per id.
- `zgw.continuity_reattach` `{ tasks: string[], message: string }`: one `task_send {to, message, all_scope: true}` per id
  through `pi.executeTool`; returns `{ version: 1, results: [{ id, outcome, text }] }`.

## Hub (src/hub.ts)

- `requestForcedRotation(conv)`: schedules; `driveTakeover` tries right away, after every settled main turn and every
  `TAKEOVER_POLL_MS`. Work-update wakes wait while a forced rotation is scheduled (they go to the new session).
- `rotateSession(conv, "manual_force")`: holds like a manual rotation (main turn, dialog, question), the takeover
  readiness, waits for `waiting` items up to the cap, then closes; the handoff memo gets the carry lists.
- After the rotation: open the new session, `zgw.continuity_reattach` for the process children, then one
  `send_custom_message` (`zgw.session_takeover`, triggerTurn) with the memo and the reattach results; the handoff is
  released so it is not sent twice.
- `forcedRotationPreview(conv)` for the confirm card; `rotationStatus()` reports `takeover`.

## Lanes

- Me: Hub, bridge, protocol, main.ts, config, store; backend guards and tests; engine evidence; real gateway checks;
  CHANGELOG, patch notes; final gates and merge.
- Child web: header button, preview request, in-page confirm card, `session.force` state, i18n en/ko, unit tests.
- Child android: core frames/parse/text, AppModel, Screens button + AlertDialog, capture tests.
- Child CLI: `--force` in src/cli/rotate-main.ts and its tests.
- Child docs (after backend): manual and operator docs en/ko.
