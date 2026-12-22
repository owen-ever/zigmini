# 증거: 개선 680 (업데이트 꾸러미를 「정리」 후보로 내기), 작업 6a92dec6

- 바꾼 코드: `src/housekeeping/collectors/update-file.ts`. `target-*.tgz` 전부와, 파일 시각으로 가장 최근 1개를 뺀 `prev-*.tgz`를 "업데이트 남은 파일" 후보로 냅니다. 진행 중인 업데이트(`state.json`, `updateRunning`)의 `prev-<from>.tgz`, `target-<to>.tgz`는 뺍니다.
- 고치기 전: `before-fix.txt`. 새 감시 시험 2개 실패(origin/dev cb891beec 소스 + 새 시험).
- 고친 뒤: `after-fix.txt`(3 pass), `related-unit.txt`(정리 관련 시험 파일 7개, 104 pass).
- 격리 게이트웨이 확인: `surface.json`. 임시 홈의 npm 설치 형태 게이트웨이(코드를 `<home>/generations/g1`에 복사, 가짜 휴지통 `ZGW_TRASH_BIN`, 격리 포트)에서 `GET /api/housekeeping`과 `POST /api/housekeeping/clean`을 불렀습니다.
  - 끝난 업데이트: 후보는 `prev-2.5.0-beta.tgz`, `prev-2.6.0-beta.tgz`, `target-2.6.0-beta.tgz`, `target-2.6.2-beta.tgz`, `update-old.log`. 가장 최근 `prev-2.6.1-beta.tgz`는 후보가 아님.
  - 운영자가 고른 2개만 휴지통으로 갔고 나머지는 그대로 남음. 감사 기록에 operator act 2줄.
  - 진행 중 업데이트(2.6.0-beta → 2.6.2-beta)로 바꾸면 그 두 꾸러미가 후보에서 빠지고, 예전 선택으로 정리를 눌러도 `missing`으로 답하고 파일이 남음.
  - 실행 전후 `~/.zigmini`(깊이 2, heavy-slots·logs 제외)에 새 항목 없음. 임시 폴더는 폴더째 휴지통으로 옮김.
- 뮤테이션: `mutation/`. `bun run test:mutation`(새 무작위 시드, mutation 슬롯).
  - gc 시드 1086575897: 표본 20/후보 160, 20개 모두 죽음. 바뀐 코드의 변이 1개(update-file.ts 30줄 equality-flip)는 새 감시 시험 `update-packages-of-a-running-update-are-kept`가 죽임.
  - settings-text 시드 839824123: 8/8 죽음. accounts-api(대상 미상으로 선택됨) 시드 2060456029: 133/133 죽음.
  - 앵커 확인 checked=3386 missing=0.
- 새 시험 3건(새 감시 시험 2개 + 기존 실제 파일 정리 감시 시험 확장)은 모두 `test/unit/gc.guards.ts`의 뮤테이션 감시 시험입니다(100%).
