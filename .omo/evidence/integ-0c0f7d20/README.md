# 4.2.0-beta 다음 묶음의 통합과 시험 (작업 0c0f7d20, 2027-01-01 KST)

## 합친 것

| 수정 | 브랜치 | 커밋 |
| --- | --- | --- |
| 1002, 1003, 엔진 0.0.7-beta | fix/desktop-engine-1002-5b3fa4a5 | babb8de53 |
| 1001 | fix/early-turn-end-1001-2d65aa05 | 866835d6c |
| 825 | fix/firewall-ports-825-2705c54c | 85ed22978 |
| 990 | fix/mutation-memory-990-da87c973 | 9616bfbc7 |
| 1015 | fix/version-particle-1015-0c0f7d20 | 6be7eb899 |
| 감시 시험 둘 | fix/message-line-guard-0c0f7d20 | 8e0b9886c |

바탕은 dev 74009af41입니다. 충돌은 `CHANGELOG.md`와 `docs/patch-notes-next.md`에서만 났고, 양쪽 항목을 모두 남겼습니다. android 폴더는 바뀌지 않았습니다.

## 시험 (커밋 cb71694c4)

| 시험 | 결과 | 통과 | 실패 | 건너뜀 | 시간 | 기록 |
| --- | --- | --- | --- | --- | --- | --- |
| test:all | 종료 코드 0 | 11,368 | 0 | 25 | 65.6분 | tests/test-all-cb71694c4.txt |
| test:parked | 종료 코드 0 | 231 | 0 | 0 | 17.0분 | tests/test-parked-cb71694c4.txt |
| test:mutation(시험 73개, 시드는 시험마다 새로) | 70개 통과, 3개 실패 | | | | 26.4분 | tests/test-mutation-cb71694c4.txt, mutation/ |
| 이름 확인 check-970(여섯 버전) | 종료 코드 0, 어긋남 0 | | | | | tests/names.txt |

건너뛴 25개는 윈도우에서만 도는 시험과, 옛 엔진을 환경 변수로 줘야 도는 시험입니다. test:engine-source는 엔진 패치가 바뀌지 않아 돌리지 않았습니다(작업 5b3fa4a5가 같은 패치로 통과).

## 뮤테이션에서 실패한 셋

| 시험 | 시드 | 까닭 | 고친 뒤 |
| --- | --- | --- | --- |
| message-line | 92358920 | 살아남은 변이 1개(`src/hub.ts:2955`). 입력 번호가 없는 엔진의 대기열에서 글 전체로 메시지를 찾는 갈래를 보는 시험이 없었습니다. | 감시 시험을 더함. 같은 시드 15/16에서 16/16 |
| mutation-runner | 2046584812 | 살아남은 변이 1개(`test/fixtures/mutation.ts:544`). 메모리를 읽지 못했을 때의 `unknown`을 보는 시험이 없었습니다. | 감시 시험을 더함. 같은 시드 3/4에서 4/4 |
| agent-android | 1662574935 | 270초 시간 초과(버그 327). 새 작업트리에서 앱을 처음부터 빌드했습니다. 살아남은 변이는 없습니다. | 빌드 결과가 있는 같은 작업트리에서 같은 시드로 39초에 12/12 |

두 자리의 코드는 맞았습니다. 변이를 제외하거나 표본을 줄이거나 시간 한도를 늘리지 않았습니다.
