# Improvement 349: work model record, data contract

Work 5e0ea718. Shared by the gateway, web and Android lanes. Paths are relative to the repository root.

## Source of the values

- The gateway reads the work session's engine state (`get_state`, and the `state` that `open_session` returns).
  `model.provider`, `model.id` and `thinkingLevel` are the values the engine actually applies.
- The gateway reads the state when a work session binds, after each reconcile, and when the engine appends a
  `model_change` or `thinking_level_change` entry to the work session.
- A new history row is written only when (provider, id, thinkingLevel) differs from the work's last row.
- Works created before this change have no rows. Clients show "no record" for them and never guess a model.

## Work status item (`/api/work-status`, `state.snapshot.workStatus`, `work.status` frame)

Work items (kind `work`) get one optional field. It is absent when the work has no record.

```ts
model?: {
  provider: string;            // e.g. "anthropic"
  id: string;                  // model id, e.g. "claude-opus-5-5"
  thinkingLevel: string | null; // applied thinking level, e.g. "high"
  at: string;                  // ISO time this model was first recorded for the work
}
```

## Model history: `GET /api/work-status/models?id=<workId>`

- 200: `{ "id": "<workId>", "models": WorkModelEntry[] }`, oldest first. `models` is `[]` for a work without a record.
- 400: `{ "error": "id_required" }` when `id` is missing or empty.
- 404: `{ "error": "work_not_found" }` for an unknown work id.

```ts
interface WorkModelEntry {
  provider: string;
  id: string;
  thinkingLevel: string | null;
  /** Why the model changed. null when the engine left no reason. */
  reason: "start" | "fallback" | "fallback_revert" | "changed" | null;
  at: string; // ISO time of the change
}
```

Reason meaning (labels for clients):

| reason | en | ko |
|---|---|---|
| start | Work started | 작업 시작 |
| fallback | Switched to a fallback model | 대체 모델로 전환 |
| fallback_revert | Returned to the original model | 원래 모델로 복귀 |
| changed | Model changed | 모델 변경 |
| null | (no reason line) | (이유 줄 없음) |

## Main tool (`zgw_work_list`, `zgw_work_get`)

- Each list row gets `model: { provider, model_id, thinking_level } | null`.
- `zgw_work_get` returns `models` (the history above, oldest first, newest 20).
