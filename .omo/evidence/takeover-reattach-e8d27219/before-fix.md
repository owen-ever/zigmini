# 버그 633 고치기 전 측정 (작업 e8d27219)

- 대상 코드: origin/dev `2441827f` (고치기 전). 시험: `test/contract/forced-takeover.contract.test.ts` 사례 2(강제 교체 중 도는 카테고리 하위 작업 다시 연결).
- 실행: 한 번에 한 파일, 명령마다 무거운 명령 슬롯 하나.
  `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- sh -c "export ZGW_OMO_BIN=$(bun -e '<buildContractEngine>' | tail -1); export ZGW_TEST_EVIDENCE_DIR=<회차 폴더>; bun test <시험 파일>"`
- 계약 엔진: 5.1.79-zgw.19 (`omo-task.js` sha256 `894b1cf8…`, 운영 5.1.79-zgw.18과 같은 파일).
- 관측(시험 도구에만 잠시 넣고 커밋하지 않음): rpc 기록에 받은 시각을 붙이고, 게이트웨이가 `close_session`·`zgw.continuity_reattach`를 보낼 때와 닫기 응답을 받을 때 하위 작업 기록 파일(`senpi-task/tasks/*.json`, `logs/*.jsonl`)을 그 자리에서 읽었습니다. 엔진과 게이트웨이 동작에는 손대지 않았습니다.
- 회차 수의 근거: 작업 b2521145는 4회 중 3회 실패를 봤습니다. 10회면 실패율 10% 이상을 높은 확률로 잡고, 고친 뒤 같은 10회 실패 0과 비교할 수 있습니다. 같은 날 부하가 달라 1차와 2차를 따로 적습니다.

### 1차: forced-takeover.contract.test.ts 10회 (고치기 전)

| 회차 | 결과 | 옛 main 닫기(ms) | 닫기 응답→다시 연결(ms) | 다시 연결 결과 |
|---|---|---|---|---|
| 1 | 실패 | 5166 | 357 | not_continuable |
| 2 | 실패 | 5040 | 240 | not_continuable |
| 3 | 통과 | 4734 | 186 | revived |
| 4 | 통과 | 4029 | 158 | revived |
| 5 | 통과 | 4738 | 171 | revived |
| 6 | 통과 | 4576 | 196 | revived |
| 7 | 통과 | 5033 | 178 | revived |
| 8 | 통과 | 4843 | 175 | revived |
| 9 | 통과 | 4418 | 178 | revived |
| 10 | 통과 | 4927 | 181 | revived |

실패 2/10

### 2차: 같은 시험 10회 (고치기 전, 진단 관측 포함)

| 회차 | 결과 | 옛 main 닫기(ms) | 닫기 응답→다시 연결(ms) | 다시 연결 결과 |
|---|---|---|---|---|
| 1 | 통과 | 4777 | 193 | revived |
| 2 | 통과 | 4950 | 205 | revived |
| 3 | 통과 | 4660 | 170 | revived |
| 4 | 통과 | 4088 | 155 | revived |
| 5 | 통과 | 4282 | 184 | revived |
| 6 | 통과 | 4013 | 183 | revived |
| 7 | 통과 | 3992 | 210 | revived |
| 8 | 통과 | 3994 | 155 | revived |
| 9 | 통과 | 3938 | 154 | revived |
| 10 | 통과 | 3983 | 158 | revived |

실패 0/10

- 합계: 고치기 전 20회 중 2회 실패(1차 1·2회차). 두 실패 모두 다른 작업의 `test:all`이 막 시작한 때였습니다(맥 부하, 추정).
- 실패 회차의 닫기 시간은 5040~5166ms, 통과 회차는 3938~5033ms입니다. 엔진은 부모 세션을 닫을 때 시작 중인 하위 작업을 5초까지 기다립니다(`omo-task.js` 2:1256260 `settleLaunchesForShutdown(5e3)`). 실패 회차는 이 5초를 다 쓰고 끝났습니다.

## 통과 회차의 하위 작업 기록(1차 5회차)

닫기 직전에는 하위 작업 기록에 child_session_id가 없습니다(시작 중). 닫기 응답 직전에 시작이 끝나고 엔진이 `rpc_detached`로 넘깁니다.

```
1797582780294 before close_session g0303a3 status=running res=resident pid=None child_session_id=None host_session=None host_liveness=None start_queued=None runner=None started_at=2026-12-18T08:32:59.630Z
1797582785032 after close g0303a3fb-5672-4 status=running res=rpc_detached pid=None child_session_id=01a28848-882 host_session=yes host_liveness=None start_queued=None runner=host-session started_at=2026-12-18T08:32:59.630Z
1797582785203 before extension_request g03 status=running res=rpc_detached pid=None child_session_id=01a28848-882 host_session=yes host_liveness=None start_queued=None runner=host-session started_at=2026-12-18T08:32:59.630Z
```

하위 작업 세션 기록 파일은 띄운 뒤 약 4.9초에 처음 생겼습니다(08:32:59.6 띄움, 08:33:04.5 세션 시작). 게이트웨이는 띄운 뒤 약 0.7초에 옛 세션을 닫기 시작했습니다.

## 결정적 재현 (고치기 전)

`test/fixtures/slow-child-launch.ts`가 하위 작업 세션의 시작만 8초 늦춥니다(main 세션은 그대로). 새 시험 `test/contract/forced-takeover-launch.contract.test.ts`가 하위 작업을 띄우자마자 강제 교체를 요청합니다.

### 결정적 재현: forced-takeover-launch.contract.test.ts 2회 (고치기 전)

| 회차 | 결과 | 옛 main 닫기(ms) | 닫기 응답→다시 연결(ms) | 다시 연결 결과 |
|---|---|---|---|---|
| 1 | 실패 | 5054 | 282 | not_continuable |
| 2 | 실패 | 5057 | 296 | not_continuable |

실패 2/2

닫기는 5초 한도에서 끝났고(5054·5057ms), 하위 작업은 끝까지 넘겨지지 않았습니다(`rpc_detached` 없음). 다시 연결 뒤 1초·3초에도 기록은 `running`/`resident`이고 child_session_id가 없습니다.

```
1797584310975 before close_session ga5852e status=running res=resident pid=None child_session_id=None host_session=None host_liveness=None start_queued=None runner=None started_at=2026-12-18T08:58:30.605Z
1797584316029 after close ga5852ef3-84ef-4 status=running res=resident pid=None child_session_id=None host_session=None host_liveness=None start_queued=None runner=None started_at=2026-12-18T08:58:36.011Z
1797584316311 before extension_request ga5 status=running res=resident pid=None child_session_id=None host_session=None host_liveness=None start_queued=None runner=None started_at=2026-12-18T08:58:36.011Z
1797584316321 after reattach status=running res=resident pid=None child_session_id=None host_session=None host_liveness=None start_queued=None runner=None started_at=2026-12-18T08:58:36.011Z
1797584317324 reattach+1000 status=running res=resident pid=None child_session_id=None host_session=None host_liveness=None start_queued=None runner=None started_at=2026-12-18T08:58:36.011Z
1797584319323 reattach+3000 status=running res=resident pid=None child_session_id=None host_session=None host_liveness=None start_queued=None runner=None started_at=2026-12-18T08:58:36.011Z
```

## 원인

- 확인됨(코드 흐름 + 결정적 재현 2/2 + 실패 회차의 5초 닫기 시간):
  1. 엔진 `omo-task.js`의 세션 종료 처리(2:1256260)는 시작 중인 하위 작업을 최대 5초 기다리고(2:819008), 그 뒤 자기 등록부에 있는 하위 작업만 `rpc_detached`로 넘깁니다(2:866089, 2:867152).
  2. 5초 안에 시작이 끝나지 않은 하위 작업은 넘겨지지 않습니다. 기록은 `running`/`resident`로 남고 어느 세션에도 연결이 없습니다.
  3. 새 세션의 all_scope `task_send`는 live handle이 없고 `rpc_detached`도 아니어서 `not_continuable`("no resident session in this process", 2:701198)을 받습니다.
  4. 게이트웨이(`src/hub.ts` rotateSession)는 하위 작업이 시작 중인지 보지 않고 옛 세션을 닫았습니다.
- 추정: 1차 1·2회차 실패는 위와 같은 길입니다(닫기 시간이 5초 한도와 같고 결과 문구가 같음). 그 두 회차는 기록 파일 관측을 넣기 전이라 기록 상태는 보지 못했습니다.
- 처음 추정(옛 세션 닫기와 다시 연결 사이의 경합)과 다릅니다: 실패 회차의 다시 연결은 통과 회차보다 늦게 갔습니다(240·357ms 대 154~210ms). 기다려도 상태가 바뀌지 않으므로, 다시 연결을 늦추거나 다시 시도하는 방법은 원인을 고치지 못합니다.
