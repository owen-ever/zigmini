# 수동 세션 교체 거부 조사

- CONFIRMED — 조사 대상은 2026-10-29 09:50–10:00 UTC의 `conversation.rotate`입니다. 작업 트리는 `~/Developer/zigmini-gateway-wt/compaction-recovery-a2a758aa`입니다. 아래 상대 경로는 이 작업 트리 기준입니다. 조사에서는 코드와 로그를 읽고 `/api/health`를 한 번 조회했습니다. 운영 변경과 모델 호출은 하지 않았습니다.
- CONFIRMED — **코드상 직접 차단은 잔여 `main_turn:waking` 또는 `main_turn:unfinished_turn` → `turn_running`입니다. 이 차단이 있으면 `session_native_busy` 검사에 도달하지 않습니다.** 다만 당시 버튼 요청의 응답 프레임은 제공된 gateway 로그에 없습니다. 따라서 특정 요청에서 실제 반환한 오류는 독립적으로 확정할 수 없습니다. 근거: `src/hub.ts:1182-1189,1199-1249`, `src/main.ts:514-519`; 운영 로그 조사 결과는 4절입니다.
- GUESS — 최소 수정 방향은 수동 교체만 별도 판단하는 것입니다. 현재 엔진이 확실히 유휴이고 소유권이 확인되며 새 입력 경쟁이 없을 때, 회복 과정에서 잔여 상태로 확인한 `unfinished_turn`과 종료된 wake만 교체 보류에서 제외합니다. 실제 실행·압축·재시도·질문·불명확한 소유권은 계속 거부합니다. 제안이며 구현하거나 시험하지 않았습니다. 적용 지점: `src/hub.ts:1188,1230-1249,1528-1531`.

## 1) 현재 교체 결정 코드

### 진입과 검사 순서

| 구간 | 확인한 동작 |
| --- | --- |
| `src/protocol.ts:3-4,149-158` | CONFIRMED — 클라이언트 메시지는 `{type:"conversation.rotate", conv}`입니다. 별도 force 플래그가 없습니다. `ROTATION_HELD_MESSAGE`는 `turn_running`의 화면 문구입니다. |
| `src/main.ts:514-519` | CONFIRMED — `conversation.rotate`를 `hub.rotateSession(conv, "manual")`로 보냅니다. `turn_running`만 위 문구로 바꿉니다. 나머지 오류는 `String(e)`로 `error` 응답에 보냅니다. 여기에는 요청별 거부 로그를 남기는 코드가 없습니다. |
| `src/hub.ts:1182-1190` | CONFIRMED — maintenance, 대화 존재 여부, `rt.rotating` 또는 `rotationHeldFor`를 먼저 검사합니다. 여기서 `turn_running`이 날 수 있습니다. 그 뒤에 엔진 ready와 `closeUncertain`을 검사하여 `session_ownership_unknown`을 냅니다. |
| `src/hub.ts:1187,1191-1208` | CONFIRMED — `forced`는 사유가 `size` 또는 `compactions`일 때만 참입니다. manual은 거짓입니다. 세대·원본 파일·마지막 사용자 seq를 잡고 rotation latch를 설정합니다. `ensureSession` 다음에 일반 `zgw.continuity_readiness`를 요청합니다. |
| `src/hub.ts:1209-1229` | CONFIRMED — `get_state`를 읽습니다. readiness 버전 1, ready 상태, readiness의 session ID와 파일 경로, native state의 ID와 파일 경로, 저장된 원본 경로가 일치해야 합니다. 빠지거나 어긋나면 `session_ownership_unknown:<reason>`입니다. |
| `src/hub.ts:1230-1240` | CONFIRMED — `isStreaming === false`, `isCompacting === false`, `isBashRunning === false`, `pendingMessageCount === 0`, `retryAttempt === 0`, 배열인 `pendingQuestions`가 필요합니다. manual에서는 질문 배열도 비어야 합니다. 하나라도 충족하지 못하면 `session_native_busy`입니다. 필드 누락도 통과시키지 않습니다. |
| `src/hub.ts:1241-1249` | CONFIRMED — close 직전에 세대, ready, runtime session ID, 원본 경로, 사용자 seq, rotation hold를 다시 검사합니다. 바뀌면 `turn_running`입니다. |
| `src/hub.ts:1251-1278,1292-1326` | CONFIRMED — 기존 질문 인계를 준비하고 `close_session` 뒤 `list_sessions`에서 대상 ID/경로의 부재를 확인합니다. 불확실하면 `session.close.unknown`을 기록하고 복구를 예약합니다. 성공 확인 뒤에만 원본 연결을 해제하고 새 파일 경로와 `session.rotated`를 기록합니다. |

### `rotationBlockers`, `rotationHoldsFor`, `hasUnfinishedTurn`

- CONFIRMED — `rotationBlockers`는 `running`, `opening`, `admitting`, `waking`, `unfinished_turn`을 모두 `kind:"main_turn"`으로 만듭니다. `waking`은 `rt.waking || rt.wake`입니다. 작업, 미보고 업데이트, 대화상자, 질문, 선택적으로 inbox 결정도 전체 목록에 넣습니다. 근거: `src/hub.ts:1415-1433`.
- CONFIRMED — 실제 회전 보류 필터는 모든 `main_turn`을 무조건 유지합니다. 일반/manual은 대화상자·질문도 유지합니다. 강제(size/compactions)만 대화상자·질문을 제외합니다. 작업·미보고 업데이트·inbox 결정 자체는 현재 회전 보류가 아닙니다. 따라서 **manual을 forced로 바꾸는 것만으로 잔여 main_turn 문제를 풀 수 없습니다.** 근거: `src/hub.ts:1519-1531`.
- CONFIRMED — `hasUnfinishedTurn`은 `store.mainTurn(conv) !== null || pendingMainUsers(conv).length > 0`입니다. `mainTurn`은 마지막 `turn.completed` 뒤의 입력과 이월 입력에서 `main.input.handled`가 없는 것을 셉니다. 엔진 스트리밍 여부를 읽지 않습니다. 즉 durable 미완료 상태와 native 실행 상태는 다른 관찰입니다. 근거: `src/hub.ts:2305-2307`; `src/store.ts:1018-1044`.
- CONFIRMED — health의 `rotation`은 native `get_state` 결과가 아닙니다. `rotationHoldsFor(conv,false)`에 close-unknown을 합친 값입니다. `blockedSince`는 이 프로세스의 sweep이 보류를 처음 관찰한 시각입니다. 버튼 요청 시각이나 native busy 시작 시각이 아닙니다. 근거: `src/hub.ts:1450-1483`.
- CONFIRMED — 자동 강제 교체도 main-turn 보류를 먼저 보고 건너뜁니다. `forced`는 현재 50 MiB 또는 첫 압축을 뺀 완료 압축 10회 기준입니다. 근거: `src/hub.ts:1486-1500,1535-1542`.

### `waking`은 어디서 설정하고 해제하는가

- CONFIRMED — `notifyWorkUpdates`는 기존 `rt.waking`이 있으면 같은 promise를 반환합니다. `rt.wake`가 남아 있으면 새 알림을 시작하지 않습니다. `injectWorkUpdates`의 flight를 `rt.waking`에 저장하고 그 flight의 `finally`에서 같은 flight일 때만 null로 만듭니다. 근거: `src/hub.ts:922-945`.
- CONFIRMED — `injectWorkUpdates`는 `main.input`을 만든 뒤 `rt.wake`를 설정하고 `send_custom_message`를 전송합니다. ACK는 입력 ACK 기록을 남깁니다. ACK·release·timeout 경쟁의 `finally`는 타이머만 지웁니다. 전송 reject만으로 `rt.wake`를 지우는 코드는 없습니다. 따라서 flight가 끝나 `rt.waking`이 null이어도, 남은 `rt.wake` 때문에 health는 계속 `waking`을 표시할 수 있습니다. 근거: `src/hub.ts:948-1004,1421`.
- CONFIRMED — `agent_settled`는 `rt.running=false`로 바꾸고 `settleMainTurn`을 호출합니다. 이 함수는 wake 입력 소비를 대조합니다. 미소비 `pendingWake`가 남으면 wake를 유지합니다. pendingWake가 없을 때 같은 wake를 해제합니다. idle/settled 하나만으로 알림 입력의 소비를 확정하지 않습니다. 근거: `src/hub.ts:1027-1078,1920-1936`.
- CONFIRMED — 연결이 ready가 아니게 되면 `rt.waking`을 null로 하고 wake를 release/null 처리합니다. `session_closed`/`session_parked`도 wake를 release/null 처리합니다. 회복 경로에는 완료·중단 판정 후 wake를 해제하는 분기가 있습니다. 근거: `src/hub.ts:735-760,1939-1954,2235-2264,2280-2296`.
- GUESS — 이번 잔여 `waking`은 실패한 work-update 전송 뒤 남은 `rt.wake`일 수 있습니다. health는 promise와 wake 객체를 구분하지 않으므로 어느 쪽인지 health만으로 확정할 수 없습니다. 근거: 위 설정·해제 경로와 `src/hub.ts:1421`; 4절의 단일 health 관찰.

### 잔여 미완료 턴과 다른 계층의 추가 보류

- CONFIRMED — `prompt`는 전송 전에 `main.input`과 admitted 사용자에 대한 `main.user.dispatched`를 기록합니다. catch는 오류를 내보냅니다. 해당 입력 종료 방법은 다른 조사 노드 범위이므로 여기서는 변경안을 다루지 않습니다. 근거: `src/hub.ts:1663-1683`; 기존 분석 `docs/patch-notes-next.md:95-117`.
- CONFIRMED — 기존 버그 72 회복은 엔진이 idle이고 queue가 비며 그 입력을 적어도 두 completed turn 동안 이월했을 때 `unconsumed_released`로 해제합니다. 새 turn 자체가 계속 시작하지 못하는 상황에서는 그 두 턴을 기다리는 정책이 탈출 수단이 되지 못합니다. 근거: `src/hub.ts:1137-1143`; 회귀 사례 `test/unit/forced-rotation.guards.ts:160-176`.
- CONFIRMED — 일반 continuity readiness는 native idle, queue 없음, 압축 없음, 초기화된 task wake registry, monitor 외 live wake owner 없음뿐 아니라 durable goal/todo와 미해결 tool result도 검사합니다. `unfinished_goal`, `unfinished_todo`, `tool_result_unresolved` 등은 gateway 잔여 턴을 넘긴 뒤에도 별도 거부 원인이 될 수 있습니다. forced readiness는 durable 검사를 생략하지만 live ownership 검사는 유지합니다. 근거: `host/omo-bridge/continuity-control.ts:50-115,149-170`.

## 2) Git 이력과 이전 강제 교체 요구

- CONFIRMED — 작업 브랜치 HEAD는 `73d32b9f`입니다. 아래 변경은 이 작업 트리에서 `git log -S`, `git log --grep`, `git show`로 읽었습니다. 표의 모든 커밋 ID에 대해 `git show --stat`가 해석되었습니다. 이력 검색은 실행 허가나 운영 배포 허가로 취급하지 않았습니다.

| 커밋 | 보류 규칙의 변화와 현재 근거 |
| --- | --- |
| `a86ee6da` | CONFIRMED — proven-idle retirement 도입입니다. manual에 age를 추가하고 main unfinished/admission/question 보류, continuity readiness, native streaming/compaction/retry 검사, close 확인을 넣었습니다. idle을 추정하지 않는 설계의 출발점입니다. 현재 대응: `src/hub.ts:1182-1278`. |
| `8dbffde5` | CONFIRMED — 버그 72 최초 조사와 이전 강제 교체 요구를 문서화했습니다. 파일 크기가 커지면 작업·질문이 열려 있어도 main 턴 사이에서 교체하고, 작업 소유권은 conv에 남긴다는 요구입니다. 확정한 당시 기준은 50 MiB 또는 update 압축 10회입니다. 코드 변경은 없습니다. 현재 기록: `CHANGELOG.md:722`; 후속 현재 기준 문서 `docs/patch-notes-next.md:988-1001`. |
| `c64f7220` | CONFIRMED — 버그 72 제안 2·5입니다. `cancel_stopped`를 저장 상태 `cancelled`로 맞췄습니다. `rotationBlockers`, health rotation, 6시간 보류 로그를 추가했습니다. 당시에는 작업·결정도 보류 목록에 있었습니다. 현재 대응: `src/hub.ts:1415-1483`; 출하 기록 `CHANGELOG.md:714`. |
| `607965cd` | CONFIRMED — 버그 72 후속입니다. 2회 idle settle 뒤 carried input 해제와 size/compactions 강제 교체를 넣었습니다. 강제 교체는 모든 main_turn을 계속 기다리지만 작업·결정·질문 보류를 우회합니다. 별도 forced readiness와 질문 인계를 추가했습니다. 현재 대응: `src/hub.ts:1137-1143,1187,1207,1237,1486-1542`; 출하 기록 `CHANGELOG.md:670,682`. |
| `8e12f0b2` | CONFIRMED — 버그 86 일부입니다. sweep의 실패 재시도 간격을 30분으로 하고 같은 실패 로그를 억제했습니다. main 질문의 native wait를 inbox 방식으로 해제하는 경로를 추가했습니다. settled ask-user 기록으로 회전을 막던 bridge 검사도 좁혔습니다. 다른 tool-history 거부는 남았습니다. 현재 대응: `src/hub.ts:1506-1516`; 출하 기록 `CHANGELOG.md:442`. |
| `1bcf1d8b` | CONFIRMED — 버그 72·86 핵심 수정입니다. 일반/manual/age도 작업·미보고 결과·inbox 결정을 더는 기다리지 않습니다. main_turn과 main 대화상자·질문만 기다립니다. 모든 교체에 질문 인계를 적용했습니다. bridge는 도구 이름 허용 목록 대신 미해결 tool call과 live wake ownership을 검사하게 됐습니다. 현재 대응: `src/hub.ts:1251-1252,1523-1531`; `host/omo-bridge/continuity-control.ts:99-115,160-170`; 출하 기록 `CHANGELOG.md:372`. |
| `70a33e72` | CONFIRMED — 버그 152·153입니다. 152는 close 결과 불확실 상태에 bounded 재대조·시작 시 회복·입력 보관·health 상태를 추가했습니다. 153은 continuity readiness에서 `terminal-monitors`만 live-wake 보류에서 제외했습니다. 하위 작업·분리 eval·백그라운드 터미널 등 다른 live owner는 계속 기다립니다. 잔여 `main_turn` 우회는 넣지 않았습니다. 현재 대응: `src/hub.ts:1292-1405`; `host/omo-bridge/continuity-control.ts:165-170`; 출하 기록 `CHANGELOG.md:326-327`. |
| `04c6ceda` | CONFIRMED — 버그 156입니다. 후속 host가 owner 없이 parked session을 열 때 생긴 phantom attachment를 detach 방식으로 반환했습니다. 진짜 소유자의 close 후에도 세션이 남아 retirement 확인이 실패하던 엔진 버그입니다. gateway의 main_turn/native-busy 필터는 바꾸지 않았습니다. 근거: 이 커밋의 `host/omo-check/patches/omo-5.1.35-phantom-attach.patch:1-31`; 출하 기록 `CHANGELOG.md:293`. |
| `a79c376c` | CONFIRMED — 이전 개선 138, 현재 번호 144의 요구를 기록한 문서 커밋입니다. age를 48시간 초과, 강제 크기를 10 MB, 직접 교체는 유지하는 요청입니다. 현재도 미착수입니다. 이 요구는 살아 있는 main 턴이나 압축을 강제로 끊으라는 구현 근거가 아닙니다. 근거: `docs/patch-notes-next.md:986-1001`. |

- CONFIRMED — 사용한 좁은 검색은 `git log --oneline -S 'rotationHoldsFor' -- src/hub.ts`, `git log --oneline -S '강제 교체' -- docs/patch-notes-next.md CHANGELOG.md docs/open-issues.md`, `git log --oneline -S 'continuity_readiness' -- host/omo-bridge/continuity-control.ts`, 그리고 `--extended-regexp --grep='(72|86|152|153|156)'`입니다. `docs/open-issues.md`의 현재 내용과 해당 파일의 `-S '강제'` 검색에서는 추가 강제 교체 요청을 찾지 못했습니다. 현재 이 문서는 Opus 압축·모델 전환 문제를 설명합니다. 근거: `docs/open-issues.md:1-60`; 위 이력 검색 결과. 검색 부재를 과거 모든 대화의 부재로 확대하지 않습니다.

## 3) 운영 설치본과 작업 트리 비교

- CONFIRMED — 운영 설치본 `~/.zigmini/generations/0.9.0-beta.2-b6b524c53dba/src/hub.ts`와 작업 트리 `src/hub.ts` 전체를 비교했습니다. `diff -u` 출력은 비어 있었고 `cmp -s` 종료 코드는 0이었습니다. **두 파일은 바이트 단위로 같습니다.**
- CONFIRMED — 따라서 `rotateSession`(1182행), `rotationBlockers`(1415행), `rotationHoldsFor`(1528행), `hasUnfinishedTurn`(2305행), wake 설정·해제 코드에도 차이가 없습니다. 이 보고서의 hub 행 번호는 설치본에도 그대로 적용됩니다. 근거: 위 전체 파일 비교와 `src/hub.ts:922-1004,1182-1290,1415-1433,1528-1531,2305-2307`.
- CONFIRMED — 버그 224 문서의 `54b90969` 기준 주요 hub 행 번호는 이번 트리에서도 맞습니다. 단, 그 문서는 다른 화면의 실제 새 세션 오류 문구를 확인하지 않았다고 명시합니다. 그 문서의 `session_native_busy` 후보를 이번 운영 요청에서 관찰한 오류로 읽으면 안 됩니다. 근거: `docs/patch-notes-next.md:97-108`.

## 4) 운영 증거와 실제 거부 사유의 확실성

### Gateway 로그

- CONFIRMED — `~/.zigmini/logs/gateway.log`에서 `rotation`, `rotate`, `turn_running`, `session_native_busy`, `held`, `unfinished_turn`, `waking`을 조사했습니다. 로그에는 ISO 시각이 붙지 않은 줄도 있고 lifecycle JSON은 `at` epoch milliseconds를 씁니다. 따라서 날짜 문자열 grep만으로 판단하지 않고 사건 부근을 읽었습니다. `omo history read`는 상태 거부 증거에서 제외했습니다.
- CONFIRMED — 사건 부근의 시각 있는 줄은 다음과 같습니다. 내용은 기술적 이벤트 이름만 옮겼습니다.

| 로그 위치 | UTC 시각 | 이벤트 |
| --- | --- | --- |
| `~/.zigmini/logs/gateway.log:9058-9059` | 2026-10-29 09:30:04.003 / .320 | `open_session requested / acknowledged` |
| `~/.zigmini/logs/gateway.log:9076-9077` | 2026-10-29 09:33:07.986 / 09:33:08.236 | `open_session requested / acknowledged` |
| `~/.zigmini/logs/gateway.log:9101` | 2026-10-29 09:36:03.053 | `session_parked` |
| `~/.zigmini/logs/gateway.log:9111-9112` | 2026-10-29 09:38:08.182 / .535 | `open_session requested / acknowledged` |
| `~/.zigmini/logs/gateway.log:9131` | 2026-10-29 09:48:13.309 | `session_parked` |
| `~/.zigmini/logs/gateway.log:9166` | 2026-10-29 10:03:18.451 | `session_parked` |

- CONFIRMED — 9058–9170행에서 history-read를 제외한 줄에는 위 native lifecycle/open receipt 외에 이번 교체 거부를 특정하는 기록이 없습니다. 09:50–10:00의 버튼 요청이나 `turn_running` / `session_native_busy` 응답도 없습니다. 위 parked/open이 main의 수동 교체를 뜻하는지는 확인할 수 없습니다. 과거의 일반 rotation failure 줄을 이번 사건에 귀속하지 않았습니다.
- CONFIRMED — 요청한 조사 구간의 끝인 10:10 UTC는 이번 검증 시계 `2026-10-29T10:05:53Z`보다 뒤입니다. 조사 시점까지 존재한 로그만 읽었습니다. 미래인 10:10까지 관찰했다고 주장하지 않습니다.
- CONFIRMED — 로그가 조용하다고 거부가 없었다는 뜻은 아닙니다. manual handler는 WS로 오류를 보내기만 합니다. 보류 로그는 6시간 경과 뒤 한 번만 나오므로 이번 짧은 보류를 즉시 기록하지 않습니다. sweep도 보류 중에는 시도를 건너뜁니다. 근거: `src/main.ts:514-519`; `src/hub.ts:1455-1465,1486-1502`.

### `/api/health` 한 번의 현재 관찰

- CONFIRMED — 이번 조사 중 2026-10-29 10:05:53 UTC 전에 `GET /api/health`를 한 번만 실행했습니다. 응답의 관련 값은 아래와 같습니다. 조회할 때 초 단위 시각을 저장하지 않았으므로 정확한 조회 초를 뒤늦게 만들어 쓰지 않았습니다.

```json
{
  "ok": true,
  "omo": "ready",
  "busy": true,
  "maintenanceHeld": false,
  "rotation": {
    "main": {
      "blocked": true,
      "blockedSince": "2026-10-29T09:49:57.546Z",
      "blockers": [
        {"kind": "main_turn", "state": "running"},
        {"kind": "main_turn", "state": "waking"},
        {"kind": "main_turn", "state": "unfinished_turn"}
      ]
    }
  }
}
```

- CONFIRMED — 이 **현재** 상태에서 manual을 호출하면 초기에 `turn_running`이 납니다. native busy 검사까지 가지 않습니다. 이번 조사에서는 manual을 실행하지 않았습니다. health에는 native `isStreaming` / `isCompacting` / `retryAttempt`가 없으므로 그 필드의 현재 값을 보충하지 않았습니다. 근거: 단일 GET 응답; `src/hub.ts:1188,1415-1422,1470-1483`.
- GUESS — 제공된 사건 당시 상태인 native streaming=false, health의 waking·unfinished_turn이 버튼 요청 순간에도 유지됐다면 같은 초기 검사가 `turn_running`을 반환했을 것입니다. 읽은 코드에서 도출한 조건부 추론입니다. 당시 health 원본이나 WS 응답을 이번 gateway 로그에서 다시 확보한 것은 아닙니다.
- GUESS — 제공된 당시 `retryAttempt=2`가 교체 시점에도 남아 있었다면 초기 보류를 제거한 뒤 별도의 native-busy 장벽이 됩니다. 현행은 초기 검사가 먼저입니다. 이번 요청이 실제로 `session_native_busy`를 반환했다는 증거는 찾지 못했습니다. 근거: `src/hub.ts:1188,1230-1240`. 당시 값 자체는 요청 CONTEXT이며 이 로그에서는 독립 확인하지 않았습니다.
- CONFIRMED — **결론의 한계:** 초기 검사가 잔여 main-turn을 거부하는 기구는 확정입니다. 현재 health도 같은 보류를 표시합니다. 그러나 2026-10-29 09:50–10:00 UTC의 특정 버튼 응답이 `turn_running` / `session_native_busy` / 기타 중 무엇이었는지는 읽을 수 있는 gateway 로그만으로 확정할 수 없습니다. 확정하려면 당시 WS `error` 프레임이나 저장된 이벤트가 필요합니다. 금지된 운영 DB는 열지 않았습니다.

## 5) 최소 변경안과 실패 선행 테스트

### 허용 조건과 변경 경계

- GUESS — `rotateSession`의 manual에만 native 상태 확인 뒤 잔여 hold를 다시 판단하는 분기를 넣습니다. `hasUnfinishedTurn`이나 공통 `rotationHoldsFor`를 전체적으로 완화하지 않습니다. age·size·compactions·maintenance 판단은 이번에 바꾸지 않습니다. 변경 대상은 초기 1188행과 close 직전 1246행입니다. 한쪽만 완화하면 다른 검사에서 같은 잔여 hold로 다시 막힙니다. 근거: `src/hub.ts:1188,1241-1249,1528-1531`.
- GUESS — 보류에서 제외할 대상은 같은 원본 세션의 잔여 상태로 확인한 `unfinished_turn`과 종료를 확인한 wake뿐입니다. `pendingMainUsers`에 새 미배송 입력이 있거나 입력의 배송·실행 소유자를 모르면 제외하지 않습니다. idle만으로 미확인 입력을 무해하다고 분류하지 않습니다. 잔여 입력의 분류·종료 처리는 다른 노드의 결과를 사용합니다. 근거가 되는 구분: `src/hub.ts:2305-2307`; `src/store.ts:1018-1044`; `src/hub.ts:1027-1078`.
- GUESS — **실행 중인 `rt.waking` promise는 무조건 무시하지 않습니다.** idle snapshot 직후 선행 RPC가 입력을 배송하는 경쟁이 있을 수 있습니다. 먼저 rotation latch로 새 producer를 막습니다. 이미 들어온 wake/admission의 완료는 이벤트나 promise로 확인합니다. 확인할 수 없으면 거부합니다. 종료한 flight와 같은 원본 session의 잔여 `rt.wake`만 후보로 삼습니다. 단순히 `rt.wake=null`로 바꾼 뒤 native 확인으로 넘어가는 수정은 피합니다. 근거: `src/hub.ts:925-945,950-970,1194-1199`.

| manual에서 반드시 확인할 항목 | 불충족 시 |
| --- | --- |
| GUESS — gateway ready. maintenance·close unknown·다른 rotation이 없음. `opening`·`admitting`·실제 `running`이 없음. | 현행처럼 거부합니다. |
| GUESS — 같은 세션의 일반 continuity readiness가 version 1 / ready. ID와 파일이 state·Store·runtime과 일치. | ownership unknown을 거부합니다. goal/todo/tool-result나 live owner의 unknown도 임의로 우회하지 않습니다. |
| GUESS — native `isStreaming=false`, `isCompacting=false`, `retryAttempt=0`, `isBashRunning=false`, `pendingMessageCount=0`, `pendingQuestions=[]`가 명시됨. | busy나 관측 불명을 거부합니다. `false`/0 대신 undefined를 허용하지 않습니다. |
| GUESS — main dialog/question이 없음. native 외부에서 새 입력·wake가 발생하지 않음. | 거부합니다. manual을 forced readiness로 바꿔 질문이나 미확인 소유권을 우회하지 않습니다. |
| GUESS — close 직전에 세대·session·원본 파일·사용자 seq·잔여 대상의 동일성을 재확인. | 경쟁을 찾으면 close하지 않습니다. |
| GUESS — close ACK와 native inventory의 대상 부재 확인. | 원본 파일을 새 파일로 전환하지 않습니다. 기존 close-recovery로 넘깁니다. |

- CONFIRMED — 위 표의 native 조건·소유권 일치·세대 재확인·close 불확실성 보존은 기존 계약입니다. 제안은 이 계약을 유지하고 잔여 gateway hold만 manual의 적절한 단계에서 다시 판단하는 것입니다. 근거: `src/hub.ts:1189-1278`; 소유권·경쟁의 기존 시험 `test/unit/hub.test.ts:1563-1615,1682-1714`.
- GUESS — 잔여 `retryAttempt>0`을 gateway가 임의로 0으로 바꾸는 안은 포함하지 않습니다. engine이 retry의 실행·잔여 여부를 확정하는 별도 계약 없이 native-busy 검사를 삭제하면 안 됩니다. 이번 안의 성공 조건은 retryAttempt=0입니다. 일반 readiness가 goal/todo 때문에 unknown이면 이번 안만으로 성공하지 않습니다. 근거: `src/hub.ts:1230-1240`; `host/omo-bridge/continuity-control.ts:50-96,167-170`.

### 추가할 시험과 수정 전 실패할 assertion

아래는 모두 GUESS(제안·미실행)입니다. 실제 Store와 Hub를 쓰고 외부 engine transport만 대체합니다. 실제 `rotateSession`을 호출합니다. native command 순서·인수, 원본/새 파일, `session.rotated`를 관측합니다. 고정 sleep은 쓰지 않습니다. RPC 도달과 해제 promise를 먼저 만듭니다.

| 배치와 시험 이름 제안 | 기대하는 assertion / 수정 전 결과 |
| --- | --- |
| `test/unit/rotation-hold.guards.ts` + `rotation-hold.test.ts`: `manual-rotates-a-proven-idle-residual-main-turn` | 다른 노드가 확정한 잔여 입력을 fixture로 만듭니다. native 조건을 모두 충족하고 manual을 호출합니다. 대상 session의 `close_session` 1회, `list_sessions` 뒤 `session.rotated` 1회, 원본 파일 보존, 새 경로 전환을 assert합니다. 현행은 1188행의 `turn_running`으로 실패합니다. 기존 배치 근거: `test/unit/rotation-hold.guards.ts:99-115`. |
| 같은 파일: `manual-rotates-after-a-rejected-work-wake-has-settled` | 실제 `publish/notify` 경로에서 `send_custom_message`를 확정 reject하고 flight 완료를 기다립니다. gateway wake만 남고 native queue/stream/retry가 빈 fixture에서 manual 성공을 assert합니다. 새 prompt나 이전 알림 재전송 0회, 열린 작업과 미보고 결과 보존을 assert합니다. 현행은 잔여 `rt.wake`가 1421행에서 hold가 되어 실패합니다. 근거: `src/hub.ts:922-1004`. |
| 같은 파일 또는 `hub.test.ts`: `manual-does-not-overtake-an-in-flight-wake` | `send_custom_message` ACK 게이트를 먼저 등록합니다. RPC를 멈추고 idle state를 반환합니다. manual은 선행 flight보다 먼저 close하면 안 됩니다. 게이트 해제 뒤에만 다시 판단합니다. 완화에 대한 안전성 시험이며 현행에서 실패한다고 주장하지 않습니다. 근거: `src/hub.ts:967-1004`; 기존 경쟁 시험 `test/unit/hub.test.ts:1575-1615`. |
| `test/unit/forced-rotation.guards.ts` + `forced-rotation.test.ts`: `residual-recovery-is-manual-only` | 같은 잔여 fixture에서 age/size/compactions는 close 0회, manual만 성공한다고 assert합니다. 전반은 현행에서도 통과합니다. manual 성공 assertion은 수정 전에 실패합니다. 기존 2회 settle 해제와 size-limit 시험을 유지합니다. 근거: `test/unit/forced-rotation.guards.ts:160-224`. |
| `test/unit/hub.test.ts`: `manual-recovery-refuses-native-busy-or-unknown` | 잔여 fixture에 streaming=true, compacting=true, retryAttempt=2, bash=true, queue=1, question 존재, 각 필드 누락을 개별 적용합니다. close 0회와 source 불변을 assert합니다. native 검사까지 도달한 경우 `session_native_busy`를 assert합니다. 현행은 잔여 hold로 먼저 `turn_running`이 나므로 도달한 오류 assertion이 실패합니다. 단순 busy 거부까지 수정 전 실패라고 쓰지 않습니다. 근거: `src/hub.ts:1209-1240`. |
| `test/unit/hub.test.ts`: `manual-recovery-preserves-ownership-and-admission-fences` | unknown/불일치 readiness, 세대 변경, 새 사용자 입력, 실행 중 admission, main dialog/question에서 close 0회를 assert합니다. 기존 unknown readiness와 입력 경쟁 시험을 재사용·확장합니다. 거부 자체는 수정 전에도 통과합니다. 근거: `test/unit/hub.test.ts:1563-1615,1716-1755`; `test/unit/rotation-ownership.guards.ts:290-304`. |
| `test/unit/hub.test.ts` / 기존 `rotation-recovery` 계열: `manual-recovery-keeps-source-on-uncertain-close` | 잔여 manual 후보가 native 확인까지 간 뒤 close 실패·retained attachment·잘못된 inventory를 반환합니다. `session.close.unknown` 존재, `session.rotated` 0회, 원본 파일 불변을 assert합니다. 현행은 1188행에서 멈추므로 close 불명 기록 assertion이 실패합니다. 기존 회복 계약을 완화하지 않습니다. 근거: `test/unit/hub.test.ts:1682-1714`; `src/hub.ts:1257-1278`. |

- CONFIRMED — 이번 조사에서는 테스트와 코드를 바꾸지 않았습니다. 위 내용은 실패 선행 assertion 설계입니다. 실제 실패→통과 결과가 아닙니다.
- GUESS — 구현 담당은 위 성공 사례·native busy·경쟁·close 불확실 시험을 먼저 고정합니다. 새 사례의 20% 이상을 기존 mutation guard 방식에 배정합니다. 두 검사점 중 잔여 hold 제외를 빠뜨린 변이, native compaction/retry 조건 삭제 변이, 소유권 대조 삭제 변이를 검출합니다. 테스트 구현·실행은 이번 조사 범위 밖입니다.
