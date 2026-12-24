# 버그 754: 넘기는 중인 작업을 멈춘 것으로 적음 (2026-12-24 KST)

시험은 `test/contract/update-step-handoff.contract.test.ts`의 첫 경우입니다. 도는 작업을 두고 업데이트를 여섯 번 이어서 합니다. 엔진은 묶은 5.1.188입니다.

## 고치기 전 (06:44, 06:50, 06:54에 모두 첫 번째 업데이트에서 멈춤)

게이트웨이의 사본에 추적 줄을 넣어 얻은 기록입니다. 시각은 분:초입니다. `all`은 [작업, 상태, 연결됨, 하던 중]입니다.

```text
54:22.281 gen event agent_settled reason=undefined slot=a active=a session=rpc-aed50584-ede0-1
54:25.559 gen event session_closed reason=handoff_parked slot=a active=b session=rpc-aed50584-ede0-1
54:25.560 releaseRecovery running=false
54:26.105 hub.recover done
54:26.106 reopen goingOn=[] all=[["44dcb95b","running",true,true]]
54:26.106 reopenReleased done
54:26.268 gen event agent_settled reason=undefined slot=a active=b session=rpc-aed50584-ede0-2
54:26.411 gen event agent_settled reason=undefined slot=b active=b session=rpc-ee07257d-f973-2
54:26.474 gen event agent_settled reason=undefined slot=b active=b session=rpc-ee07257d-f973-2
54:28.132 gen event session_closed reason=handoff_parked slot=a active=b session=rpc-aed50584-ede0-2
54:28.132 releaseRecovery running=false
54:28.133 hub.recover done
54:28.133 reopen goingOn=[] all=[["44dcb95b","unknown",false,false]]
54:28.133 reopenReleased done
```

- `54:26.268`: 옛 엔진(slot a)이 차례를 끝냄. 게이트웨이가 상태를 묻고, 조용한 대화를 `unknown`으로 적음.
- `54:28.132`: 옛 엔진이 대화를 닫음. 하던 중인 작업만 다시 여는데, 이 작업은 이미 `unknown`이라 빠짐(`goingOn=[]`).

## 고친 뒤 (07:07)

| 업데이트가 온 때 | 새 엔진에서 열림 | 걸린 시간 | 일을 이어 감 | 업데이트 |
| --- | --- | --- | --- | --- |
| while the answer is written | yes | 2307 ms | yes | promoted |
| while a cell runs | yes | 635 ms | yes | promoted |
| between two steps | yes | 574 ms | yes | promoted |
| while the answer is written | yes | 919 ms | yes | promoted |
| while a cell runs | yes | 593 ms | yes | promoted |
| between two steps | yes | 665 ms | yes | promoted |

100단계가 순서대로 한 번씩 돌았고, 셸 명령은 한 번만 시작했습니다. 시험 전체는 67초에 통과했습니다.

## 새 엔진에서만 생기는 까닭 (08:55, 코드)

- 닫기로 정한 대화에 온 물음은 거절합니다(`session-router-routing.ts:86`, `handoffClosed`). 위 기록에서 게이트웨이는 답을 받았으므로, 물음은 차례가 끝난 뒤 닫기로 정하기 전에 들어갔습니다.
- 5.1.79의 `sweepDrain`은 확인과 닫기 표시(`parkForHandoff`)를 한 번에 합니다. 5.1.188의 `drainOnce`는 먼저 `removedSessionDirectories`(폴더 읽기)를 기다립니다. 그 사이가 틈입니다.
- 작업 59756b65가 고치지 않은 dev와 5.1.79-zgw.24에서 닫기를 붙잡고 검사 간격을 늘려도 생기지 않는 것을 확인했습니다.
- 1.9초 가운데 틈이 얼마였는지는 재지 않았습니다.
