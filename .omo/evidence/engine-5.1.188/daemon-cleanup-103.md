# 옛 데몬 정리를 새 엔진에서 확인함 (명령 103, 2026-12-24 KST)

묶은 5.1.188의 진짜 데몬을 격리 폴더에 띄워, 게이트웨이의 정리 코드(`host/omo-bridge/rpc-host-gc.ts`의 `hostActivity`, `src/housekeeping/collectors/rpc-daemon.ts`의 `SilentDaemons`)로 보았습니다. 바탕이 된 5.1.79의 기록은 `.omo/evidence/update-background-704/62-hung-daemon.md`입니다.

| 물음 | 결과 |
| --- | --- |
| `list_sessions`와 `get_state`를 `observe`로 물으면 답하는지 | 답함. 붙지 않은 접속도 됨(senpi `session-attachment-gate.ts:14, 29`) |
| 모델을 기다릴 때의 CPU가 멈춤 기준(50ms 이하 또는 90% 이상)에 걸리는지 | 걸리지 않음. 엔진 60초에 1,260ms, 그동안의 답은 `working` |
| 얼린 엔진의 데몬이 정한 때에 멈춤으로 판단되고 꺼지는지 | 아래 기록. 기준 시간은 15분 대신 90초로 줄임 |
| 정리가 새 엔진의 데몬을 알아보는지 | 알아봄. 새 엔진은 설정 폴더 안의 사본에서 데몬을 띄우고, 게이트웨이는 사본의 `runtime-snapshot.json`에서 설치 폴더를 찾음(`src/engine/omo-ai.ts`의 `daemonScript`, 시험 `rpc-host-gc.guards.ts`, `engine-adapter.guards.ts`) |

```text
FROZEN open {"success":true}
FROZEN waits for the model 60 s {"activity":["working","working"],"hostCpuMs":140,"engineCpuMs":1260}
FROZEN frozen {"s":2,"activity":"unknown","engineCpuMs":3420,"hostCpuMs":250,"verdict":"work-unknown","alive":[true,true]}
FROZEN frozen {"s":18,"activity":"unknown","engineCpuMs":3420,"hostCpuMs":280,"verdict":"work-unknown","alive":[true,true]}
FROZEN frozen {"s":35,"activity":"unknown","engineCpuMs":3420,"hostCpuMs":310,"verdict":"work-unknown","alive":[true,true]}
FROZEN frozen {"s":52,"activity":"unknown","engineCpuMs":3420,"hostCpuMs":340,"verdict":"work-unknown","alive":[true,true]}
FROZEN frozen {"s":69,"activity":"unknown","engineCpuMs":3420,"hostCpuMs":360,"verdict":"work-unknown","alive":[true,true]}
FROZEN frozen {"s":86,"activity":"unknown","engineCpuMs":3420,"hostCpuMs":400,"verdict":"work-unknown","alive":[true,true]}
FROZEN frozen {"s":103,"activity":"unknown","engineCpuMs":3420,"hostCpuMs":430,"verdict":"stuck","alive":[true,true]}
FROZEN after SIGTERM {"ms":5124,"alive":[false,false],"left":0}
FROZEN_EXIT 0
```
