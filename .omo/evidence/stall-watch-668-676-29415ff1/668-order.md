# Bug 668, step 1: answer receipt and the next turn on the real engine

Work 29415ff1, 2026-12-22. Branch `test/stall-watch-realengine-29415ff1`, base `4e9304c32`.

## Question

Bug 668's note says: "If the engine's `agent_start` comes before the answer's receipt, the answered case does not happen. The real
engine's order was not checked." This run checks that order.

## Setup

- The real gateway process (`src/main.ts`), the real bridge, and the real engine **5.1.79-zgw.21**: the contract engine that the
  harness builds (`test/fixtures/contract-engine.ts`, `CONTRACT_ENGINE <cache>/zgw-contract-engine/5.1.79-9898bd135e04acab/omo/5.1.79-zgw.21/...`),
  with the scripted model `test/fixtures/work-watch-retest-a-model.ts`. Isolated temp home, read-only permission preset.
- The work runs `fixture:ask-later:probe`: `ask_user_question` with `waitForAnswer: false`, then `zgw_work_report kind=question`,
  then a final reply with no tool call, which ends the turn.
- After the engine settles the work session, the test answers the card through `POST /api/decisions/<id>/answer`
  (`mode: "answer"`).
- Test: `test/contract/work-watch-retest-a.contract.test.ts`, "668 STEP 1". Run through the heavy slot:
  `bun run heavy test --clean-env -- perl -e 'alarm shift; exec @ARGV' 900 sh -c 'bun test/fixtures/contract-engine.ts && bun test test/contract/work-watch-retest-a.contract.test.ts -t "668 STEP 1"'`.
  Result: 1 pass, exit 0.

## Result (confirmed, one run)

- The answer went as **`live_response`**: an `extension_ui_response` frame from the gateway to the engine.
- The receipt comes first. The engine's `question_resolved` (outcome `answered`) reached the gateway **+4 ms** after the
  answer POST. The card became `delivered` (`question_receipt`) at the same time. The work's next `agent_start` came at
  **+126 ms**, about 120 ms later.
- So when the receipt is applied, the gateway still sees the work as stopped. Nothing from the engine says the work runs
  again until `agent_start`. The case in bug 668's note ("the answer is received") can happen on the real engine. The note's
  limitation does not hold for this order.
- The answer starts a new turn of the work. The engine turns the answer into a session message (`send_custom_message`, then
  `agent_start` ... `agent_end`). With this model, the turn ends without a report.

## Raw lines

Times are ms after the answer POST, as the fixture's RPC observer received them (`test/fixtures/inbox-server.ts` `rpcWire`).
Only frames of the work session and engine responses are listed. `message_update` frames are left out.

```
engine 5.1.79-zgw.21; answer route live_response; delivered true; work agent_start after answer true
+1ms native-to-gateway extension_ui_request
+1ms native-to-gateway extension_event
+2ms gateway-to-native extension_ui_response id=9a9bf949-2231-4130-8046-6d382afa01a4
+3ms native-to-gateway entry_appended
+4ms native-to-gateway session_lifecycle
+4ms native-to-gateway question_resolved outcome=answered
+4ms native-to-gateway response command=extension_ui_response success=true
+4ms native-to-gateway entry_appended
+4ms native-to-gateway entry_appended
+4ms native-to-gateway session_lifecycle
+4ms native-to-gateway entry_appended
+4ms native-to-gateway entry_appended
+4ms native-to-gateway session_lifecycle
+44ms native-to-gateway response command=get_entries success=true
+48ms native-to-gateway response command=send_custom_message success=true
+54ms native-to-gateway response command=get_entries success=true
+110ms native-to-gateway agent_settled
+111ms gateway-to-native get_state
+111ms gateway-to-native get_entries
+113ms native-to-gateway response command=get_state success=true
+114ms native-to-gateway response command=get_entries success=true
+114ms native-to-gateway extension_ui_request
+114ms native-to-gateway extension_ui_request
+120ms native-to-gateway entry_appended
+124ms native-to-gateway session_lifecycle
+124ms native-to-gateway extension_ui_request
+125ms native-to-gateway extension_event
+126ms native-to-gateway extension_event
+126ms native-to-gateway agent_start
+126ms native-to-gateway turn_start
+126ms native-to-gateway message_start
+126ms native-to-gateway message_end
+126ms native-to-gateway entry_appended
+126ms native-to-gateway session_lifecycle
+128ms native-to-gateway message_start
+128ms native-to-gateway session_lifecycle
+128ms native-to-gateway message_end
+128ms native-to-gateway entry_appended
+128ms native-to-gateway turn_end
+128ms native-to-gateway entry_appended
+128ms native-to-gateway extension_ui_request
+129ms native-to-gateway extension_event
+129ms native-to-gateway extension_event
+129ms native-to-gateway extension_event
+129ms native-to-gateway agent_end
socket decision.updated status=submitted reason=- route=live_response updatedAt=2026-12-22T01:11:13.236Z
socket decision.updated status=delivered reason=question_receipt route=live_response updatedAt=2026-12-22T01:11:13.240Z
```

The "response" lines with `command=get_entries` and `command=send_custom_message` are engine responses on the same link. The
filter keeps every response, so some of them may belong to other sessions (main).

## What this means for the fix (estimated)

On the receipt, the watcher judges a stopped work whose last command is the status request. Bug 668's cause line
(`src/work-watch.ts:697`, `brokenAt = max(stoppedAt, acceptedAt) + reportResponseMs`) does not count the question's end, so a
question open longer than `reportResponseMs` makes the work broken at the receipt. The engine's `agent_start` comes too late to
prevent that. A fix cannot depend on the next turn's start. It has to count the question's end (`decisionEndedAt`) as
`src/work-watch.ts:708` already does for the status request time.
