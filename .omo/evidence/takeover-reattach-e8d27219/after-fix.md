# 버그 633 고친 뒤 측정 (작업 e8d27219)

- 대상 코드: 브랜치 `fix/takeover-reattach-633-629-e8d27219`의 수정(`host/omo-bridge/continuity-control.ts` childKind·takeoverItems, `src/hub.ts` 대기 이름표). 고치기 전과 같은 명령, 같은 관측(시험 도구 쪽 기록 파일 복사, 커밋하지 않음)으로 돌렸습니다.
- 통과 기준: 두 시험 모두 10회 중 실패 0.

### 결정적 재현: forced-takeover-launch.contract.test.ts 10회 (고친 뒤)

| 회차 | 결과 | 옛 main 닫기(ms) | 닫기 응답→다시 연결(ms) | 다시 연결 결과 |
|---|---|---|---|---|
| 1 | 통과 | 29 | 387 | revived |
| 2 | 통과 | 27 | 300 | revived |
| 3 | 통과 | 30 | 301 | revived |
| 4 | 통과 | 23 | 298 | revived |
| 5 | 통과 | 27 | 291 | revived |
| 6 | 통과 | 24 | 284 | revived |
| 7 | 통과 | 31 | 286 | revived |
| 8 | 통과 | 38 | 329 | revived |
| 9 | 통과 | 23 | 283 | revived |
| 10 | 통과 | 41 | 506 | revived |

실패 0/10

- 고치기 전 같은 시험: 2/2 실패(before-fix.md).
- 강제 교체 준비 확인 횟수(회차별, 기다리는 동안 5초마다 다시 확인): [5, 5, 5, 5, 5, 5, 5, 5, 5, 6]. 하위 작업 시작이 8초 늦어서 게이트웨이가 몇 번 다시 확인한 뒤에 닫았습니다.
- 1회차 닫기 직전·직후 하위 작업 기록(닫기 직전에 이미 child_session_id가 있음, 닫기 뒤 rpc_detached):

```
1797586934192 before close_session gbeb11d status=running res=resident pid=None child_session_id=01a28887-ad3 host_session=yes host_liveness=None start_queued=None runner=host-session started_at=2026-12-18T09:41:58.747Z
1797586934221 after close gbeb11d69-423e-4 status=running res=rpc_detached pid=None child_session_id=01a28887-ad3 host_session=yes host_liveness=None start_queued=None runner=host-session started_at=2026-12-18T09:41:58.747Z
1797586934608 before extension_request gbe status=running res=rpc_detached pid=None child_session_id=01a28887-ad3 host_session=yes host_liveness=None start_queued=None runner=host-session started_at=2026-12-18T09:41:58.747Z
```

### 원래 시험: forced-takeover.contract.test.ts 10회 (고친 뒤)

| 회차 | 결과 | 옛 main 닫기(ms) | 닫기 응답→다시 연결(ms) | 다시 연결 결과 |
|---|---|---|---|---|
| 1 | 통과 | 32 | 195 | revived |
| 2 | 통과 | 24 | 175 | revived |
| 3 | 통과 | 24 | 168 | revived |
| 4 | 통과 | 27 | 171 | revived |
| 5 | 통과 | 31 | 158 | revived |
| 6 | 통과 | 22 | 153 | revived |
| 7 | 통과 | 28 | 181 | revived |
| 8 | 통과 | 29 | 176 | revived |
| 9 | 통과 | 28 | 174 | revived |
| 10 | 통과 | 35 | 186 | revived |

실패 0/10

- 고치기 전 같은 시험: 20회 중 2회 실패(before-fix.md).

## 결과

- 결정적 재현 시험: 고치기 전 2/2 실패 → 고친 뒤 0/10 실패.
- 원래 시험: 고치기 전 2/20 실패 → 고친 뒤 0/10 실패.
- 고친 뒤 옛 main 닫기는 시작이 끝난 하위 작업만 만나므로 엔진의 5초 기다림을 다 쓰지 않습니다(위 표의 닫기 시간).
