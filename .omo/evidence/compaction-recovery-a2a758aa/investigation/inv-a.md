# Main input의 확정 거절 종료 조사

조사일: 2026-10-29. 대상: gateway worktree와 설치된 engine `5.1.48-zgw.2`.

표기:
- `W` = `~/Developer/zigmini-gateway-wt/compaction-recovery-a2a758aa`
- `E` = `~/.zigmini/omo/5.1.48-zgw.2/node_modules/@code-yeongyu/senpi/dist`
- `CONFIRMED` = 해당 소스 범위를 직접 읽은 사실 또는 그 실행 순서에서 확인한 결론.
- `GUESS / PROPOSAL` = 아직 구현하거나 실행하지 않은 설계와 시험 제안.

검증 범위: 아래 인용 소스를 열어 확인했습니다. 운영 DB, 운영 변경 API, 모델 호출을 사용하지 않았습니다. 보고서만 작성했습니다. 회귀 시험은 제안이며 실행 결과가 아닙니다.

## 1) 사용자 메시지부터 prompt RPC와 catch까지

### 진입점과 기록 순서

**CONFIRMED:** 현 소스의 공개 사용자 진입점 이름은 `sendUser`가 아니라 `Hub.sendText`입니다. `send` closure가 `store.acceptMainUser`를 호출하고 반환된 이벤트를 발행합니다. 그 뒤 `prompt(..., input.seq, true, ...)`를 호출합니다. 여기의 `true`가 `admitted`입니다. 이 값은 gateway가 사용자 의도를 저장했다는 뜻입니다. 엔진 수락의 증거가 아닙니다. (`W/src/hub.ts:831-879`)

**CONFIRMED:** `Store.acceptMainUser`는 하나의 트랜잭션에서 `message.user`와 `main.user.pending`을 저장합니다. 원문과 첨부 정보는 `message.user`의 데이터에 남습니다. (`W/src/store.ts:1174-1180`, `W/src/hub.ts:861-866`)

**CONFIRMED:** `Hub.prompt`의 순서는 다음과 같습니다. (`W/src/hub.ts:1632-1684`)

1. 세션을 확보하고 generation/ready 상태를 확인합니다. 이미 `main.user.dispatched`인 admitted 메시지는 다시 보내지 않습니다. (`W/src/hub.ts:1639-1648`)
2. native command 여부를 정합니다. 본문 `"."`와 등록된 slash command는 native 경로입니다. 사용자 본문, 첨부 설명, handoff를 합칩니다. 엔진 기능에 따라 `clientInputId` 또는 `ZGW_MAIN_INPUT` wire envelope로 입력을 식별합니다. (`W/src/hub.ts:1644-1662`)
3. `main.input`을 먼저 저장합니다. `origin`, `input_ref.message_seq`, `session_path`, `handoff`, 해당 시 `input_id`, `wire_message`, `native_identity`를 포함합니다. (`W/src/hub.ts:1663-1669`)
4. `admitted`라면 `main.user.dispatched`를 저장합니다. 이 기록도 RPC보다 먼저입니다. (`W/src/hub.ts:1670`)
5. `command("prompt", params)`를 기다립니다. 성공 시에만 `ackMainInput(input)`을 호출합니다. native command가 `disposition: "handled"`를 반환한 경우에만 이 위치에서 `main.input.handled`를 발행합니다. (`W/src/hub.ts:1671-1675`)
6. catch는 generation/ready 상태가 달라졌으면 반환합니다. 보호된 payload이면 `SecurityRuntimeError("dispatch_unknown")`을 던집니다. 그 외에는 `error`를 발행합니다. 거절된 input을 닫거나 dispatch 기록을 취소하지 않습니다. (`W/src/hub.ts:1678-1684`)

### 미완료 상태가 유지되는 이유

**CONFIRMED:** `Store.mainTurn`은 마지막 `turn.completed`가 넘긴 `pending_input_seqs`와 그 이후 `main.input`을 합칩니다. 이후 `main.input.handled.input_seq`에 있는 입력만 제거합니다. 입력 또는 `turn.started`가 하나라도 있으면 `MainTurn`을 반환합니다. 오류 이벤트와 `main.user.dispatched`는 이 계산에서 입력을 종료하지 않습니다. (`W/src/store.ts:1018-1044`)

**CONFIRMED:** 따라서 idle 상태에서 일반 prompt가 압축 사전 검사에 거절되면 `main.input`은 있지만 ACK/consumption/handled는 없습니다. 엔진 run을 시작하지 않아도 `mainTurn !== null`입니다. `hasUnfinishedTurn`은 `mainTurn !== null || pendingMainUsers.length > 0`이므로 참입니다. (`W/src/hub.ts:1663-1684`, `W/src/store.ts:1018-1044`, `W/src/hub.ts:2305-2307`; 엔진 사전 검사: `E/core/agent-session.js:4615-4618`)

**CONFIRMED:** 반대로 이 메시지는 `pendingMainUsers`에는 남지 않습니다. 이 조회는 `main.user.pending` 중 `main.user.dispatched`가 없는 메시지만 반환합니다. `dispatched`가 RPC 전에 저장되기 때문입니다. 재전송 방지와 미완료 턴 판정은 별개입니다. (`W/src/store.ts:1199-1220`, `W/src/hub.ts:1670-1671`)

**CONFIRMED:** `rotationBlockers`는 이 상태를 `main_turn / unfinished_turn`으로 표시합니다. `rt.waking || rt.wake`는 별도 `main_turn / waking`입니다. 따라서 사용자 input 하나를 종료해도 다른 wake나 기존 실행이 있으면 모든 blocker가 사라진다고 보장할 수 없습니다. (`W/src/hub.ts:1415-1422`)

## 2) 엔진 오류 형태, 수락 경계, 엔진 이력

### Wire 오류의 전체 형태와 한계

**CONFIRMED:** prompt RPC는 `handleClientInput`에서 처리합니다. 엔진이 `promptDisposition`을 알리고 `preflightResult(true)`를 호출하면 즉시 `success: true`, `data.disposition`, 선택적 `admission`을 응답합니다. 이 응답은 전체 모델 실행 종료보다 앞섭니다. 이후 run 실패는 이미 성공한 prompt 응답을 실패로 바꾸지 않습니다. (`E/modes/rpc/client-input-handler.js:15-64`, `E/core/agent-session.js:4696-4713`)

**CONFIRMED:** prompt의 사전 실패 응답은 `{ id, type: "response", command, success: false, error: string }`입니다. 일반 Error는 `message`, Error가 아닌 throw 값은 `String(error)`가 됩니다. `AgentBusyError`와 `ClientMessageIdConflict`에는 `errorCode`가 붙습니다. `UnknownCommandError`에는 별도 `errorCode`와 `{ command, suggestions, reason }`인 `errorData`가 붙습니다. 클래스 이름과 stack은 전달되지 않습니다. (`E/modes/rpc/client-input-handler.js:108-130`)

**CONFIRMED:** `send_custom_message`는 `session.sendCustomMessage` 전체를 await한 다음 성공을 반환합니다. 따라서 이 명령의 실패 응답은 사전 거절뿐 아니라 큐 보존 후 실패, 실행 후 실패도 포함합니다. 일반 catch는 Error.message 또는 String(value)를 같은 실패 봉투로 보냅니다. (`E/modes/rpc/connection-handler.js:955-965`, `E/modes/rpc/connection-handler.js:1754-1764`)

**CONFIRMED:** gateway의 `OmoCommandError(command, code, errorData)`에서 `code`는 wire의 `error` 문자열입니다. wire `errorCode`가 아닙니다. `message`는 `${command}: ${code}`입니다. `handleLine`은 pending command 이름과 `response.error`, `response.errorData`만 전달합니다. 현 `OmoResponse`에는 `errorCode` 필드도 없습니다. 따라서 문자열 앞의 `"prompt: "`를 분석하지 말고 `instanceof OmoCommandError`, `.command`, `.code`를 사용해야 합니다. (`W/src/omo/client.ts:52-61`, `W/src/omo/client.ts:72-80`, `W/src/omo/client.ts:232-253`)

**CONFIRMED:** 가능한 문자열의 닫힌 목록은 없습니다. 확장 command/input/before-agent-start, 인증·세션 복원, 파일 저장과 worker 경계에서 임의 Error 또는 비 Error throw가 위 봉투로 변환됩니다. 아래 표는 수락 상태가 다른 오류 발생 경로 전체를 분류한 목록입니다. 임의 오류의 문구까지 열거할 수 있다는 뜻은 아닙니다. 모든 `OmoCommandError`를 확정 미전달로 취급하면 안 됩니다. (`E/core/agent-session.js:4243-4259`, `E/core/agent-session.js:4452-4456`, `E/core/agent-session.js:4613-4618`, `E/core/agent-session.js:4658-4689`, `E/modes/rpc/client-input-handler.js:108-130`, `E/modes/rpc/connection-handler.js:1761-1764`)

### 발생 지점별 판정

| 상태 | 오류 형태 / 발생 위치 | gateway가 내릴 수 있는 판정 |
| --- | --- | --- |
| CONFIRMED: 일반 prompt 사전 거절 | `RequiredCompactionError`: 정확한 메시지는 `"Context remains above the compaction threshold because compaction did not complete"`. 정의 `E/core/agent-session.js:281-288`. `_assertModelReadyForTurn` 다음, 사용자 메시지를 만들기 전에 `_enforceCompactionBeforeProvider` 호출: `:4615-4618`. blocked admission, resume requirement, threshold 검사 throw: `:8431-8487`. custom additions/late queue를 포함한 최종 admission throw: `:8538-8580`. | 일반 user prompt의 실패 응답이라면 이번 user 입력은 모델 실행/일반 user history에 들어가지 않았습니다. 단, 아래 `"."`/custom 경로에는 같은 결론을 적용할 수 없습니다. |
| CONFIRMED: 일반 prompt 사전 거절 | 수동 compaction 중 `"Cannot submit a prompt while compaction is in progress. Wait for compaction to finish and retry."` (`E/core/agent-session.js:4261-4263`). | 이 시점의 prompt는 큐 삽입 전에 거절됩니다. 자동 compaction의 queueable 입력은 별도 큐 경로가 있으므로 모든 compaction 중 입력을 거절로 추정하면 안 됩니다. (`:4330-4340`, `:4536-4556`) |
| CONFIRMED: 일반 prompt 사전 거절 | `ModelNotReadyError`: 모델 미선택, OAuth 인증 불가, API key 부재. (`E/core/agent-session.js:8394-8410`, 호출 `:4615`) | 해당 일반 prompt는 아직 수락하지 않았습니다. 인증 실패 문구 자체는 네트워크 원인을 포함할 수 있지만 이 throw 지점은 provider send 전입니다. |
| CONFIRMED: 일반 prompt 사전 거절 / 같은 문구의 후속 실행 오류는 별개 | 이미 spent인 provider이고 fallback이 실패하면 `AccountUsageLimitError(model.provider, errorMessage)`를 던집니다. (`E/core/agent-session.js:4353-4367`; 사용자용 메시지 생성 `E/core/retry-fallback/usage-limit.js:4-9`) | 이 특정 throw는 큐/입력 생성 전입니다. 그러나 일반 usage-limit/provider 오류 전체를 사전 거절로 분류하면 안 됩니다. |
| CONFIRMED: provider 요청만 미발송 | 계정 선택이 불가하면 `AllAccountsBlockedError`를 던집니다. (`E/core/extensions/builtin/anthropic-subscription/affinity.js:93-122`) 안내 생성은 `guidance.js:14-39,63-97`; `stream-guidance.js:4-8`이 이를 선택합니다. `"No request was sent: the account pool refused it locally."`의 정의와 의미는 `E/core/credential-pool/classify.js:13-20`입니다. | 이 문구는 provider network request 미발송 증거이지 gateway 입력 미수락 증거가 아닙니다. provider stream catch는 이를 `stopReason`/`errorMessage`로 바꿔 error event를 보냅니다. 이때 이미 입력이 수락되고 저장됐을 수 있습니다. (`E/core/extensions/builtin/anthropic-subscription/stream.js:250-269`) |
| CONFIRMED: prompt 사전 검증 거절 | `AgentBusyError`(streamingBehavior 없음), queued prompt의 thinkingLevel 금지. (`E/core/agent-session.js:4491-4497,4516-4519,4539-4542,4567-4570`; RPC 선검사 `E/modes/rpc/client-input-handler.js:68-74`) | 큐 삽입 전 해당 호출을 거절합니다. gateway는 현재 steer를 보내고 thinkingLevel을 넣지 않으므로 정상 생성 요청에서는 이 조합을 사용하지 않습니다. (`W/src/hub.ts:1656-1662`) |
| CONFIRMED: prompt 사전 검증 거절 | unknown slash command: `_rejectUnknownCommand` (`E/core/agent-session.js:4803-4818`); 잘못된 toolBarrier (`:4084-4087`); `"Prompt cancelled before acceptance"` (`:4223-4230`); identity conflict (`E/modes/rpc/client-admissions.js:233-240`, `client-admission-record.js:49-55`). | 이번 호출의 거절입니다. 다만 identity conflict는 같은 identity의 기존 입력 수락 상태를 취소한다는 뜻이 아닙니다. 임의 확장 command는 부수 효과가 있을 수 있으므로 일반 거절 allowlist에 넣지 않습니다. |
| CONFIRMED: RPC payload 사전 거절 | identity/toolBarrier 검증 (`E/modes/rpc/rpc-input-validation.js:73-96`), 1,000,000자 message 제한 (`:282-293`), 파싱/shape 거절과 dispatch 전 응답 (`E/modes/rpc/connection-handler.js:1692-1706,1746-1752`). | 세션 prompt 호출 전 거절입니다. parse/shape 오류는 id 없는 `command: "parse"` 응답이라 gateway pending prompt와 대응되지 않을 수 있습니다. (`W/src/omo/client.ts:238-248`) |
| CONFIRMED: host/attachment 사전 거절 | `missing_session_id`, sealed output의 `session_output_overflow` (`E/modes/rpc/session-router-routing.js:221-228`), `unknown_session`/`session_closing` registry guard (`E/modes/rpc/worker-session-registry.js:50-60`), foreign writer `session_held` (`E/modes/rpc/session-held.js:111-142`), 조건부 `session_not_attached` (`E/modes/rpc/session-attachment-gate.js:43-59`). | 이들 guard 지점은 binding dispatch 전입니다. 그러나 텍스트가 같다는 이유만으로 어느 단계에서 발생했는지 추정하지 않습니다. 특히 `session_closing`은 pending worker 요청에도 쓰입니다. |
| CONFIRMED: bridge/host 사전 거절 | bridge `maintenance_held`는 engine write 전 응답 (`W/host/omo-bridge/bridge.ts:494-507`). host stopping 봉투는 `error`/`errorCode: "host_stopping"`와 `errorData` (`E/modes/rpc/host-admission.js:48-57`). | 압축 오류와 다른 사전 거절입니다. 이 보고서의 최소 변경 allowlist에는 넣지 않습니다. |
| CONFIRMED: worker의 사전 한도 또는 전달 불명 | worker closed 시 `session_closing`, write 전 `session_worker_request_limit`, send 자체의 임의 오류, worker result의 임의 문자열 (`E/modes/rpc/session-worker-requests.js:21-64`). exit는 pending 요청을 `session_worker_exited`로 reject (`E/modes/rpc/session-worker-client.js:29-44`). | 요청 한도 지점은 미발송이지만 worker exit와 pending close는 이미 실행했을 수 있습니다. router는 임의 Error를 `open_failed: ...`로 감쌀 수 있습니다. (`E/modes/rpc/session-router-errors.js:15-27`, `session-router-routing.js:232-238`) 접두어 전체를 확정 거절로 취급하지 않습니다. |
| CONFIRMED: custom admission의 custody 오류 | unknown delivery ticket의 `CustodyViolation`; itemized `DeliveryTicketRefused`는 callback 경로이며, settled ticket은 no-op입니다. (`E/core/agent-session.js:5330-5352`) | gateway의 일반 `send_custom_message`는 ticket을 지정하지 않습니다. 이 오류들이 생기는 API와 일반 prompt를 합치지 않습니다. (`W/src/hub.ts:969-979`, `E/modes/rpc/connection-handler.js:959-964`) |
| CONFIRMED: 시작/실행 중 오류 | `_promptAgent`의 human continuation guard, transcript write failure, post-run required compaction error (`E/core/agent-session.js:2140-2190`). model usability는 `ModelUsabilityBudgetError`를 던지며 start/switch/resume 문구가 다릅니다 (`E/core/extensions/builtin/compaction/model-usability-budget.js:88-100`, `E/core/agent-session.js:6762-6775,7046-7062`). | 일반 prompt는 사전 성공 응답 이후 `_promptAgent`를 실행하므로 이 전체 집합을 prompt 미수락으로 볼 수 없습니다. custom RPC는 종료까지 기다리므로 이 오류가 명령 실패로도 노출됩니다. 모델 변경 중 오류를 사용자 입력 거절로 혼동하지 않습니다. |
| CONFIRMED: 전달 불명 / 로컬 미연결 | gateway는 WS open이 아니면 `Error("omo_not_connected")`로 즉시 reject합니다. 연결이 닫히면 모든 pending 요청을 `Error("omo_disconnected")`로 reject합니다. (`W/src/omo/client.ts:135-151,210-219`) | `not_connected`는 해당 command의 write 전이지만 일반 Error이며 어느 준비 단계인지 별개입니다. `disconnected`, socket close/send failure, timeout은 수락 여부를 입증하지 않습니다. 현 `OmoClient.command`에는 per-command timeout도 없습니다. (`:135-151`) |
| CONFIRMED: 임의 runtime/extension/storage 오류 | 위 RPC catch들이 임의 throw 값을 문자열로 전달합니다. custom RPC는 whole-run await입니다. (`E/modes/rpc/client-input-handler.js:108-130`, `E/modes/rpc/connection-handler.js:955-965,1761-1764`) | 알려진 오류에 맞지 않으면 unknown으로 남깁니다. `success:false`나 오류 문구의 `timeout`만으로 입력을 종료하지 않습니다. |

### 이력이 남는 곳과 남지 않는 곳

**CONFIRMED:** 일반 prompt의 압축 사전 거절은 엔진의 일반 user message를 저장하지 않습니다. pre-prompt compaction 검사는 `userMessage` 구성보다 먼저이고, final admission도 `_promptAgent`보다 먼저입니다. user history 저장은 이후 `message_end`에서 `appendOwnedMessage`로 수행합니다. 실패한 compaction 자체의 진단이나 메타데이터가 남는 것과 사용자 메시지가 남는 것은 다릅니다. (`E/core/agent-session.js:4615-4649,4658-4713,2580-2608`)

**CONFIRMED:** identity가 있으면 `clientInputId`를 `clientMessageId`로 정규화합니다. durable admission은 queued/accepted hook에서 저장합니다. 사전 거절 catch는 promise를 reject하고 pending을 제거할 뿐, rejected user payload를 저장하지 않습니다. 따라서 native identity가 있다는 이유로 거절 원문이 엔진에 보존됐다고 가정할 수 없습니다. (`E/core/client-message-identity.js:8-14`, `E/modes/rpc/client-admissions.js:215-218,220-291`)

**CONFIRMED: 중요한 예외:** `sendCustomMessage`의 triggerTurn admission이 실패하면 `queueTriggerForLater()`로 `agent.followUp(appMessage)` 또는 `agent.steer(appMessage)`를 호출한 뒤 같은 오류를 다시 던집니다. 즉 `RequiredCompactionError`도 “실행 시작 거절 + payload는 이후 실행용 큐에 보존”일 수 있습니다. 큐 삽입은 일반 custom history append와 다릅니다. 이후 custom `message_end`가 발생하면 `appendCustomMessageEntry`로 저장합니다. 자동 ticket/custody payload도 admission 검사보다 먼저 생성·queue됩니다. (`E/core/agent-session.js:5319-5363,5590-5655,2587-2597`)

**CONFIRMED:** bare `"."` prompt도 내부적으로 hidden `sendCustomMessage`를 사용합니다. 이 경로의 실패 응답을 일반 user prompt와 같은 “아무것도 수락하지 않음”으로 취급하면 보존된 continuation을 놓칩니다. (`E/core/agent-session.js:4398-4448`)

**CONFIRMED:** gateway의 work wake도 동일한 문제를 가집니다. `injectWorkUpdates`는 RPC 전에 `main.input`, `rt.wake`, `rt.notified`를 설정합니다. receipt 실패를 외부 catch가 오류로 발행하지만 이 실패 경로가 wake를 해제하지는 않습니다. 단순히 이 input을 handled로 바꾸더라도 `rt.wake` blocker와 엔진 큐 payload가 남을 수 있습니다. 이 경로에 사용자 prompt용 종료 규칙을 복사하지 않아야 합니다. (`W/src/hub.ts:928-941,961-979,988-1001`, `W/src/hub.ts:1421-1422`)

## 3) 기존 handled 사유와 버그 72

**CONFIRMED:** `src`의 `main.input.handled` 발행 지점은 세 곳입니다. Store는 reason 문자열을 검사하지 않고 `input_seq`로만 해당 input을 제외합니다. (`W/src/store.ts:1024-1028`)

| 발행 위치 | reason | 의미 |
| --- | --- | --- |
| CONFIRMED: `W/src/hub.ts:1063-1067` | `consumed_in_settled_run` | 이미 끝난 user run에 속한 work wake의 뒤늦은 consumption 증거입니다. 별도 두 번째 턴으로 남기지 않습니다. |
| CONFIRMED: `W/src/hub.ts:1137-1143` | `unconsumed_released` | 두 번 이상 carry한 입력이 engine queue에도 없고 idle이면 턴에서 해제합니다. |
| CONFIRMED: `W/src/hub.ts:1672-1675` | 없음 | native command RPC가 `disposition: "handled"`로 성공했습니다. |

**CONFIRMED:** 버그 72는 무조건 idle을 보고 해제하지 않습니다. native ledger에서 입력을 찾지 못하고, 해당 입력이 queued가 아니고, `state.isStreaming === false`, `pendingMessageCount === 0`, `!rt.running`, `carriedTurns >= 2`여야 합니다. 상수는 `UNCONSUMED_INPUT_RELEASE_TURNS = 2`입니다. `carriedTurns`는 실제 `turn.completed.pending_input_seqs`를 셉니다. (`W/src/hub.ts:108,1103-1143`, `W/src/store.ts:1191-1197`)

**CONFIRMED:** settle은 consumed source가 있어야 pending input을 넘기며 `completeTurn`을 호출합니다. 압축 사전 거절만 반복하면 새 consumed source/run이 없어 두 번의 completed carry를 만들지 못합니다. 이것이 버그 72 경로만으로 현재 교착을 풀 수 없는 이유입니다. (`W/src/hub.ts:1042-1052,2309-2317`, `E/core/agent-session.js:4615-4618`)

**CONFIRMED:** 기존 guard는 한 settle에서는 해제하지 않고 두 번째 settle 후 해제하는지, queue/running이면 해제하지 않는지 검사합니다. 호출 수가 늘지 않아 재전송이 없다는 assertion도 있습니다. 기존 정책을 약화할 필요가 없습니다. (`W/test/unit/forced-rotation.guards.ts:160-198`)

## 4) 최소 변경 제안과 정확한 회귀 시험

### 최소 종료 규칙

**GUESS / PROPOSAL:** 변경 위치는 `W/src/hub.ts`, `Hub.prompt`의 input 생성부와 catch입니다. Store의 projection은 이미 handled input을 제외하므로 Store 변경이나 가짜 `turn.completed`는 필요하지 않습니다. 근거: `W/src/hub.ts:1632-1684`, `W/src/store.ts:1018-1044`.

**GUESS / PROPOSAL:** reason은 `prompt_rejected`로 정합니다. 초기 allowlist는 일반 사용자 prompt에 대한 정확한 required-compaction 문구 하나로 제한합니다. code가 안정적인 typed admission verdict를 제공하지 않는 현재 계약에서 모든 provider/account/auth 오류를 함께 닫지 않습니다. 근거: 2절의 RPC 문자열화 경계와 custom retention 예외.

**GUESS / PROPOSAL:** 구현 조건은 다음과 같습니다.

1. 이번 dispatch가 만든 `StoredEvent | null`과 nativeCommand 여부를 catch에서도 참조할 수 있게 함수 지역 변수로 둡니다. 준비 단계 실패에는 input이 없으므로 기존 처리를 유지합니다. (`W/src/hub.ts:1639-1671`)
2. 기존 generation/ready guard를 유지합니다. 추가로 input의 session_path가 현재 대화의 threadId와 일치해야 합니다. 이 호출의 일반 user input만 대상으로 하고 native command/`"."`는 제외합니다. (`W/src/hub.ts:1644-1646,1663-1669,1678-1679`; custom 예외 `E/core/agent-session.js:4398-4448`)
3. `error instanceof OmoCommandError && error.command === "prompt" && error.code === REQUIRED_COMPACTION_MESSAGE`만 종료합니다. 소비 증거가 이미 있는 input은 종료하지 않는 보수적 guard도 둡니다. `error.message.includes(...)`나 `CONTEXT_OVERFLOW` 같은 넓은 정규식으로 판정하지 않습니다. (`W/src/omo/client.ts:72-80,252`, `W/src/store.ts:1047-1050`)
4. 해당 input에만 `main.input.handled { input_seq, reason: "prompt_rejected" }`를 발행합니다. 기존 오류 발행은 유지합니다. raw error나 원문을 handled 데이터에 복제하지 않습니다. (`W/src/hub.ts:1678-1694`)
5. `message.user`, `main.user.pending`, `main.user.dispatched`, `main.input`, wire identity, 원문·첨부 정보는 그대로 둡니다. ACK/consumed/turn completion을 만들지 않고, dispatch를 삭제하거나 자동 재전송하지 않습니다. 기존 `mainTurn` projection이 이 input만 제외합니다. (`W/src/store.ts:1018-1028,1174-1180,1199-1220`)
6. 보호 payload의 기존 `dispatch_unknown` 처리와 알림 정책은 이 변경에서 넓히지 않습니다. 종료 기록은 확정 input에만 남길 수 있지만 security receipt의 재시도 의미 변경은 별도 검토 대상입니다. (`W/src/hub.ts:1678-1683`)

**GUESS / PROPOSAL:** 이 규칙은 “엔진에 없어진 거절 입력의 원문을 엔진에 다시 넣는” 기능이 아닙니다. gateway history가 원문의 보관처입니다. 기존 handoff는 gateway의 `message.user`/`message.final`에서 최근 내용을 구성합니다. 이후 전달을 원하면 새 명시적 사용자 메시지로 처리해야 합니다. 근거: `W/src/hub.ts:1599-1628`, `W/src/store.ts:1174-1180`.

**GUESS / PROPOSAL:** custom/work wake에는 동일한 handled 규칙을 적용하지 않습니다. 오류 뒤에도 엔진 큐 custody가 남으므로 확정 취소/대기열 reconciliation 계약 없이 종료하면 중복 실행이나 결과 누락을 만들 수 있습니다. 회전 정책과 compaction 실패 원인 분류는 이 보고서의 변경 범위가 아닙니다. 근거: `E/core/agent-session.js:5590-5655`, `W/src/hub.ts:961-979,1421-1422`.

### 기존 시험 파일과 하네스

**CONFIRMED:** `W/test/unit/hub.test.ts`에는 `FakeOmo`(`:32-145`), `setup`과 이벤트 `next`(`:153-190`), 실제 임시 Store를 사용하는 `rotating()`(`:1480-1521`)이 있습니다. `FakeOmo.failPrompts`는 일반 Error만 던집니다(`:53-70`). 확정 거절 시험은 이를 그대로 쓰면 typed guard를 통과하지 못합니다.

**GUESS / PROPOSAL:** 아래 시험은 `Hub session rotation` describe의 기존 overflow 시험 옆에 추가합니다(`W/test/unit/hub.test.ts:1790-1800`). `rotating()`을 사용하고, 기존 `omo.command`를 bind한 wrapper에서 지정한 prompt만 `new OmoCommandError("prompt", REQUIRED_COMPACTION_MESSAGE)`로 reject합니다. 나머지 명령은 원래 FakeOmo에 위임합니다. 따라서 public `hub.sendText`부터 실제 Store projection까지 실행하며 내부 helper만 mock하지 않습니다.

| 제안 시험 이름 | 입력과 동작 | 필수 assertion / 수정 전 실패 |
| --- | --- | --- |
| GUESS / PROPOSAL: `definite compaction rejection closes only its user input` | 일반 fixture user message를 `sendText`로 한 번 보냅니다. prompt만 typed required-compaction error로 거절합니다. agent lifecycle 이벤트는 보내지 않습니다. | prompt RPC가 정확히 한 번이며 sessionId/message/streamingBehavior가 기대값입니다. `main.input.handled`가 해당 input_seq와 `prompt_rejected`를 가집니다. **수정 전 `expect(store.mainTurn("main")).toBeNull()`이 실패합니다.** `pendingMainUsers`는 비어 있고 ACK/consumed/turn.completed는 없습니다. 기존 error는 한 번 남습니다. message.user와 wire_message는 원래 값이며 session path는 바뀌지 않습니다. |
| GUESS / PROPOSAL: `repeated definite rejections preserve history without accumulating open inputs` | 서로 다른 fixture input 두 개를 연속 거절합니다. | message.user와 main.input은 각각 두 개입니다. 각 input에 handled 하나가 연결됩니다. mainTurn은 null이고 prompt는 두 번뿐입니다. gateway history는 두 원문을 유지합니다. 수정 전 mainTurn에 두 input이 남습니다. |
| GUESS / PROPOSAL: `a rejected steer does not close another running input` | 첫 prompt는 성공하고 `agent_start`, `consumePrompt`로 실제 소비를 표시합니다. 두 번째 일반 prompt만 typed 거절합니다. | 두 번째 input만 handled입니다. 첫 input과 consumed source는 유지됩니다. mainTurn은 null이 아니고 running blocker가 남습니다. 첫 input에 handled/turn.completed가 생기면 실패입니다. |
| GUESS / PROPOSAL: `unknown delivery errors keep the input unfinished` | parameterized 오류: `Error("omo_disconnected")`, socket-close fixture Error, timeout fixture Error, `OmoCommandError("prompt", "open_failed: session_worker_exited")`, 알려지지 않은 prompt error, 그리고 required-compaction과 같은 text의 **일반 Error**. | 모두 handled가 없고 mainTurn은 유지됩니다. pendingMainUsers만 비어 있습니다. prompt 재전송, close_session, synthetic completion이 없습니다. 일반 Error의 같은 문구까지 닫는 잘못된 변경을 잡습니다. |
| GUESS / PROPOSAL: `native continuation rejection remains uncertain` | `get_entries`/FakeOmo에 기존 세션 내용을 설정한 후 `"."` prompt를 typed required-compaction error로 거절합니다. 등록된 native slash command도 parameter로 검사합니다. | native 경로의 main.input은 handled로 닫히지 않습니다. 큐에 보존될 수 있는 continuation과 일반 user 거절을 혼동하는 변경을 잡습니다. |
| GUESS / PROPOSAL: `an error before prompt dispatch cannot close an earlier input` | 한 input을 미완료 상태로 둡니다. 다음 `sendText`의 준비 RPC를 `OmoCommandError("get_commands", REQUIRED_COMPACTION_MESSAGE)`로 거절합니다. | 기존 input의 handled가 생기지 않습니다. `.command`와 이번 input 연결을 검사하지 않는 잘못된 catch를 잡습니다. |
| GUESS / PROPOSAL: `wrong-command and post-consumption errors do not release inputs` | command가 `send_custom_message`인 동일 text 오류를 prompt stub에서 반환하는 방어 시험과, exact user echo가 도착한 뒤 prompt stub이 오류를 반환하는 충돌 증거 시험을 각각 구성합니다. | 둘 다 prompt_rejected handled가 없습니다. 소비된 input/source를 보존합니다. 최소 allowlist의 command/consumption guard를 검사합니다. |

**GUESS / PROPOSAL:** 정상 native `disposition:"handled"`, 기존 overflow continuity 오류, 두 settled turn 뒤 unconsumed release 시험은 그대로 유지합니다. 수정된 projection 결과만 추가 시험하며 기존 expected 값을 약화하지 않습니다. 기존 근거: `W/src/hub.ts:1672-1675`, `W/test/unit/hub.test.ts:1790-1800`, `W/test/unit/forced-rotation.guards.ts:160-198`.

**GUESS / PROPOSAL:** 단위 회귀의 우선 실행 대상은 `test/unit/hub.test.ts`와 기존 forced-rotation guard를 로드하는 시험입니다. 구현 시 저장소의 heavy 실행 절차를 사용합니다. 제안된 시험은 `await sendText` 또는 `Promise.withResolvers`/기존 이벤트 `next`를 사용합니다. 비동기 이벤트를 기다릴 때는 트리거 전에 구독합니다. fixed sleep이나 timing polling을 추가하지 않습니다. 하네스 근거: `W/test/unit/hub.test.ts:56-67,176-190`, `W/test/unit/forced-rotation.guards.ts:103-117`.

**GUESS / PROPOSAL:** 새 회귀 시험의 최소 20%를 mutation 감시 대상으로 지정합니다. 최소 대상 변이는 exact-code 비교 제거, OmoCommandError 타입 조건 제거, native-command 제외 조건 제거, handled 발행 삭제입니다. 각 변이가 위 시험에서 실패해야 합니다. 이는 구현 단계의 검증 계획이며 이번 조사에서 mutation 실행을 수행했다는 뜻이 아닙니다.

**CONFIRMED:** 이 보고서의 결론은 제한적입니다. 일반 user prompt의 확정 compaction 사전 거절만 해당 input의 `handled`로 닫을 수 있습니다. 동일 문자열의 custom RPC 실패, provider 미발송 안내, 연결 단절은 그 증거가 아닙니다. 근거: `E/core/agent-session.js:4615-4618,5640-5649`, `E/modes/rpc/client-input-handler.js:40-64`, `W/src/omo/client.ts:210-219`.
