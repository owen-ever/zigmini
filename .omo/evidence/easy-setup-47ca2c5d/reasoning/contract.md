# Main chat thinking level | 메인 대화 사고 수준

Android implementation target, not a verification record. Use the existing authenticated model connection. This operation never takes an agent or work ID.

## Wire format

`GET /api/model` has no body. `PUT /api/model/thinking` takes `Content-Type: application/json` and a body such as `{"level":"high"}`. Send the exact string, not its label or an index. Do not send `conv`. Both return HTTP 200 with the complete main `ModelInfo`, not a delta.

```json
{
  "current": {"provider":"fake","id":"fake-1","name":"Example"},
  "thinkingLevel":"high",
  "thinkingLevels":["low","medium","high"],
  "options":[{"provider":"fake","id":"fake-1","name":"Example"}],
  "pending":null
}
```

`current` and `pending` are nullable model objects. `options` is an array of those objects. Each has string `provider`, `id`, `name` and optionally `agentUnavailable: "agent_model_lane_unsupported"`. `pending` is a future model, not the model whose levels are shown. `thinkingLevel` is the effective string or null. `thinkingLevels` is an array of supported strings in engine order. A failed capability lookup yields `[]`, not a failed model read. Treat a missing list from older gateways the same way. `GET /api/model?conv=main` additionally includes `conv: "main"`, `source: "global"`, `dedicated: null` and Boolean `sessionActive`.

* HTTP 400 `{"error":"unknown_thinking_level"}`: invalid body, missing, nonstring, unknown or unsupported level. Nothing changes. Refresh the model before offering another choice.
* HTTP 400 `{"error":"model_change_scope_unsupported"}`: `conv` is present and is not `main`.
* HTTP 409 `{"error":"session_rotating"}`: admission closed for session rotation. HTTP 503 `{"error":"maintenance_held"}`: maintenance in progress. Other service failures use HTTP 503 with a string `error`. Refresh after recovery. Do not assume a failed response means the engine did not apply the change.
* On success the gateway broadcasts `{"conv":"*","type":"model.changed","data":<ModelInfo>}` using the existing event envelope. Apply the snapshot to main only. An event can precede the PUT response. Discard stale reads and responses for a previous conversation. Refresh on reconnect.

## Labels

The Korean words changed after this target was written: the screens say **추론 수준**, and the line after a model change also says why it changed (`web/i18n/main.js`, `android/core/src/main/kotlin/dev/zigmini/core/strings/`).

Use the existing field title **Thinking level** / **사고 수준**. The agent editor currently displays the raw values. Use these localized labels for the picker.

| Value | English | 한국어 |
| --- | --- | --- |
| `off` | Off | 끄기 |
| `minimal` | Minimal | 최소 |
| `low` | Low | 낮음 |
| `medium` | Medium | 보통 |
| `high` | High | 높음 |
| `xhigh` | Very high | 매우 높음 |
| `max` | Maximum | 최대 |

## Interaction

Place the picker immediately after the model. Hide it outside main or with fewer than two supported levels. Never infer a level from the list position. Disable both pickers while loading, saving or disconnected. On error reload the effective value and show a local message. Agents use their own editor.

The next model request uses the choice. Do not cancel a running answer. Preserve the level across a new session, restart and compatible model change. On a model change that no longer supports the previous level, use the engine's returned value, even if the picker is hidden. Say once: “Thinking level changed to {level}.” / “사고 수준이 {level}(으)로 바뀌었습니다.” Do not send a corrective PUT.
