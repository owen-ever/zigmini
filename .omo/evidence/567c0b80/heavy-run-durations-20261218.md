# heavy 명령 실행 시간 측정 (2026-12-18 KST)

작업 567c0b80. 읽기 전용 측정이며 시험이나 heavy 명령은 실행하지 않았다. 범위는 2026-12-18 00:00~24:00 KST이고, `*` 표시는 12-19 00:00~03:00 KST의 참고 행이다.

## 1. 방법

- 자료: `~/.zigmini-gateway/omo-agent/sessions/zgw-work-*.jsonl`, 작업 트리의 하위 작업 세션 기록, 남아 있는 원본 로그(작업 트리, `~/Documents/zigmini-output`, `/tmp`). `~/.zigmini/data`는 열지 않았다.
- 시작: 명령을 띄운 도구 호출 시각. 끝: 그 백그라운드 터미널의 완료 알림이나 종료 기록(work-custody) 시각, 또는 DONE 감시 이벤트 시각. 원본 로그가 남은 경우(19일 엔진 확인)는 파일 생성 시각과 수정 시각.
- 슬롯 대기: 도구는 대기 중 10초마다 `슬롯 대기:` 줄을 쓴다(`host/heavy-slot.ts`의 NOTICE_MS). 로그나 결과에서 보이는 경우는 뺐고, 뺀 값을 적었다.
- 한계:
  - 대부분의 로그는 이미 지워졌거나 일부만 남아, 대기 줄을 못 본 행의 시간에는 대기가 섞여 있을 수 있다. "대기 줄 0"이라고 적은 행만 대기가 없었음을 로그로 확인했다.
  - 완료 알림은 늦게 전달될 수 있어 몇 분 이하의 짧은 실행은 오차가 크다.
  - 스크립트 파일로 감싸 띄운 실행은 호출에 명령이 보이지 않는다. e8d27219의 test:all 2회는 따로 찾아 넣었고, 같은 작업의 진단용 반복 스크립트(10~27분)와 도표 QA 서버는 넣지 않았다.
  - "셸 완료 0"은 감싼 셸의 종료 코드이며 시험 통과를 뜻하지 않는다.
  - `…`는 세션 파일 이름의 앞 8자리 뒤를 줄인 표시이고, `L`은 줄 번호다.
  - 같은 줄에 "여러 회"로 묶은 행은 짧은 집중 실행이다.

## 2. 실행 목록

| KST 시작 (일 시:분) | 작업 | 종류 | 명령 | 분 | 결과 | 정상/비정상 | 근거 |
|---|---|---|---|---|---|---|---|
| 18 01:12 | 5accdf5c | test | `bun run test:all` | 78.4 | 셸 완료 0 | 정상 | zgw-work-1c2266d7….jsonl:L273, L405 |
| 18 01:13 | 2cd97c9e | test | `bun test <재현 계약 시험>` | 4.0 | 완료 0 | 정상 | zgw-work-54f74bed….jsonl:L377 |
| 18 01:18 | 2cd97c9e | test | `bun test <재현 계약 시험 2>` | 2.2 | 완료 0 | 정상 | zgw-work-54f74bed….jsonl:L411 |
| 18 01:21 | 2cd97c9e | test | `bun test <재현 계약 시험 3>` | 0.6 | 완료 0 | 정상 | zgw-work-54f74bed….jsonl:L445, L462 |
| 18 01:31 | e86e82b7 | test | `bun test <재현 계약 시험>` | 0.5 | 완료 0 | 정상 | zgw-work-a5e25ab3….jsonl:L154 |
| 18 02:31 | 5accdf5c | mutation | `bun run test:mutation` | 0.4 | exit 0 | 정상 | zgw-work-1c2266d7….jsonl:L843 |
| 18 08:29~08:36 | 6f7ef2d9 | mutation | `bun run test:mutation forced-takeover (여러 회)` | 각 2 이하 (추정) | MUT_EXIT=1 | 정상 (변이 생존으로 실패) | zgw-work-fa111808….jsonl:L731~L1017 |
| 18 08:40 | 6f7ef2d9 | test | `bun test <forced-takeover 계약>` | 2.3 | C_EXIT=1 | 정상 | zgw-work-fa111808….jsonl:L1120, L1241 |
| 18 08:43 | 6f7ef2d9 | test | `bun test <forced-takeover 계약>` | 1.3 | C_EXIT=1 | 정상 | zgw-work-fa111808….jsonl:L1289, L1379 |
| 18 08:53 | 6f7ef2d9 | test | `bun scripts/test-split.ts unit` | 11.3 | 완료 0 (시험 실패 있음) | 정상 | zgw-work-fa111808….jsonl:L1551, L1724 |
| 18 09:04 | 6f7ef2d9 | test | `bun <웹 QA 게이트웨이>` | 8.0 | 완료 0 | QA 서버, 통계 제외 | zgw-work-fa111808….jsonl:L1682 |
| 18 09:24 | 6f7ef2d9 | test | `bun run test:all` | 0.7 | exit 129 | 비정상: 중간에 끊김 | zgw-work-fa111808….jsonl:L2539, L2627 |
| 18 09:25 | 6f7ef2d9 | test | `bun run test:all` | 57.9 | 셸 완료 0 | 정상 | zgw-work-fa111808….jsonl:L2648, L3059 |
| 18 10:45 | 6f7ef2d9 | mutation | `bun scripts/mutation-run.ts <서버 쪽 파일>` | 22.2 | M_EXIT=0 | 정상 | zgw-work-fa111808….jsonl:L3644, L3860 |
| 18 11:00 | 6f7ef2d9 | test | `bun <웹 QA 게이트웨이>` | 16.1 | exit 1 (QA 끝에 내림) | QA 서버, 통계 제외 | zgw-work-fa111808….jsonl:L3812, L4132 |
| 18 11:22 | 6f7ef2d9 | mutation | `bun scripts/mutation-run.ts <웹 쪽 파일>` | 1.4 (추정) | M_EXIT 확인 안 함 | 정상 | zgw-work-fa111808….jsonl:L4285, L4350 |
| 18 11:22 | 6f7ef2d9 | test | `bun run test:all` | 79.9 | 셸 완료 0 | 정상 | zgw-work-fa111808….jsonl:L4299, L4846 |
| 18 12:43 | 6f7ef2d9 | test | `bun run test:all` | 78.9 | 셸 완료 0 | 정상 | zgw-work-fa111808….jsonl:L4879, L5358 |
| 18 13:35 | e9d3f027 | test | `bash -c 'cd ~/Developer/ddicode && bun run test'` | 1.4 | 완료 0 | 정상 (다른 저장소) | zgw-work-1f98a0ad….jsonl:L625 |
| 18 14:13 | b2521145 | test | `bun test <집중 계약 시험> (여러 회)` | 각 2 이하 (추정) | DONE | 정상 | zgw-work-2efe1664….jsonl:L200~L315 |
| 18 14:16 | b2521145 | mutation | `bun run test:mutation` | 16.8 | 셸 완료 0 | 정상 (대기 줄 0) | zgw-work-2efe1664….jsonl:L364, L425 |
| 18 14:28 | bef29f90 | android | `./android/build.sh app-test ProfileL*` | 약 3.0 (대기 약 4.5 제외, 전체 7.6) | EXIT=1 BUILD FAILED | 정상 (고치기 전 실패 확인) | zgw-work-6328e609….jsonl:L101, L157 |
| 18 14:34 | b2521145 | mutation | `bun run test:mutation rotation-ownership 재확인` | 약 0.2 (대기 1.8 제외) | exit 0 | 정상 | zgw-work-2efe1664….jsonl:L482, L528 |
| 18 14:36 | b2521145 | mutation | `bun run test:mutation rotation-ownership` | 0.1 | exit 0 | 정상 | zgw-work-2efe1664….jsonl:L537 |
| 18 14:37 | b2521145 | test | `bun run test:all` | 40.4 | killed, exit 1 | 비정상: 중간에 종료시킴 | zgw-work-2efe1664….jsonl:L591, L678 |
| 18 14:38 | bef29f90 | android | `./android/build.sh test` | 5.3 | 완료 0 | 정상 | zgw-work-6328e609….jsonl:L263 |
| 18 14:38 | bef29f90 | test | `bun run test:all` | 69.0 | killed, exit 1 | 비정상: 중간에 종료시킴 | zgw-work-6328e609….jsonl:L263 |
| 18 15:18 | b2521145 | test | `bun run test:all` | 99.8 | 시험 EXIT 1 | 정상 (대기 줄 0, 스스로 끝남) | zgw-work-2efe1664….jsonl:L709, 로그 test-all.txt |
| 18 15:47 | bef29f90 | test | `bun run test:all` | 90.1 | Alarm clock | 비정상: alarm 5400에 잘림 | zgw-work-6328e609….jsonl:L422 |
| 18 16:58 | b2521145 | test | `bun test <forced-takeover 계약> (4회)` | 1.4~3.4 (bun 표시) | exit 0/1 | 정상 | zgw-work-2efe1664….jsonl:L869~L988 |
| 18 17:18 | bef29f90 | mutation | `./android/build.sh mutation` | 0.9 | 완료 0 | 정상 | zgw-work-6328e609….jsonl:L515 |
| 18 17:19 | bef29f90 | test | `bun run test:all` | 81.9 | 완료 0 | 정상 | zgw-work-6328e609….jsonl:L552 |
| 18 17:59 | 893de5cc | mutation | `bun test test/mutation/diagram-web.test.ts` | 42.7 (거의 전부 대기, 실행 약 0.1 추정) | exit 확인 안 함 | 정상 (시간 통계 제외) | zgw-work-a4b85771….jsonl:L329, L570 |
| 18 18:36 | 893de5cc | android | `./android/build.sh app-test *Diagram*` | 3.6 (대기 5.2 제외, 전체 8.8) | 완료 0 (셸) | 정상 | 하위 작업 st_01a28858:L122 |
| 18 18:42 | 893de5cc | test | `bun test <도표 계약>` | 26.2 (대기 포함, 실행 시간 분리 불가) | 완료 0 | 정상 (시간 통계 제외) | zgw-work-a4b85771….jsonl:L602 |
| 18 18:44 | bef29f90 | test | `bun run test:all` | 86.2 | 완료 0 | 정상 | zgw-work-6328e609….jsonl:L667 |
| 18 18:46 | 893de5cc | android | `./android/build.sh app-test *Diagram*` | 1.8 (대기 8.8 제외, 전체 10.6) | 완료 0 (셸) | 정상 | 하위 작업 st_01a28858:L170 |
| 18 19:07 | e8d27219 | test | `bun run test:all` | 89.6 | TESTALL_EXIT 0 | 정상 | zgw-work-aba3b9a7….jsonl:L1392, L1453 |
| 18 20:37 | e8d27219 | mutation | `bun run test:mutation` | 16.5 | MUTATION_EXIT 1 | 정상 | zgw-work-aba3b9a7….jsonl:L1473, L1499 |
| 18 20:39 | 893de5cc | mutation | `ZGW_MUTANTS=all ./android/build.sh mutation` | 16.2 (대기 여부 불명) | BUILD FAILED | 정상 | 하위 작업 st_01a28858:L323 |
| 18 20:57 | e8d27219 | test | `bun run test:all` | 80.4 | TESTALL_EXIT 0 | 정상 | zgw-work-aba3b9a7….jsonl:L1576, L1617 |
| 18 20:57 | 893de5cc | mutation | `ZGW_MUTANTS=all ./android/build.sh mutation` | 29.5 (대기 포함) | killed, exit 1 | 비정상: 중간에 종료시킴 | 하위 작업 st_01a28858:L352, L383 |
| 18 21:31 | 893de5cc | mutation | `ZGW_MUTANTS=all ./android/build.sh mutation` | 26.8 (대기 1326초 제외, 전체 48.9) | exit=0 | 정상 | 하위 작업 st_01a28858:L406, L429 |
| 18 22:20 | b2521145 | test | `bun run test:all` | 84.7 | EXIT 0 | 정상 (대기 줄 0) | zgw-work-2efe1664….jsonl:L1682, L1826 |
| 18 22:20 | 893de5cc | android | `./android/build.sh test` | 2.9 | 완료 0 | 정상 | 하위 작업 st_01a28858:L440 |
| 18 22:29 | 893de5cc | test | `bun run test:all` | 0.1 | tsc 오류 | 정상 (즉시 실패) | zgw-work-a4b85771….jsonl:L1382 |
| 18 22:29 | 893de5cc | android | `./android/build.sh test` | 5.6 | EXIT=0, BUILD SUCCESSFUL in 5m 28s | 정상 | zgw-work-a4b85771….jsonl:L1382, L1460 |
| 18 22:29 | 893de5cc | test | `bun run test:all` | 17.7 | EXIT=1 | 정상 (스스로 실패) | zgw-work-a4b85771….jsonl:L1439, L1476 |
| 18 22:48 | 893de5cc | test | `bun run test:all` | 84.1 | 셸 완료 0 | 정상 | zgw-work-a4b85771….jsonl:L1540 |
| 18 23:44 | b2521145 | mutation | `bun run test:mutation empty-main-model` | 25.0 | EXIT 142 | 비정상: alarm 1500에 잘림 (대부분 슬롯 대기, 추정) | zgw-work-2efe1664….jsonl:L1844, L1876 |
| 19 00:10 * | b2521145 | mutation | `bun run test:mutation empty-main-model` | 약 0.1 (대기 약 2.5 제외) | exit 0 | 정상 | zgw-work-2efe1664….jsonl:L1884 |
| 19 00:14 * | 893de5cc | test | `bun run test:all` | 81.1 | 셸 완료 0 | 정상 | zgw-work-a4b85771….jsonl:L1743 |
| 19 01:19 * | 9d34a0f1 | test | `bun test <detached-child 계약> (전후 여러 회)` | 0.3~0.7 | exit 0/1 | 정상 | zgw-work-ca770a92….jsonl:L244, L327 |
| 19 01:22 * | 9d34a0f1 | omo-check | `bun test/fixtures/contract-engine.ts (엔진 빌드)` | 0.3 | exit 0 | 정상 | zgw-work-ca770a92….jsonl:로그 build-engine-rev20.raw.txt |
| 19 01:23 * | 9d34a0f1 | omo-check | `./check-omo.sh 5.1.79` | 13.8 | exit 1 | 정상 (시험 실패로 스스로 끝남) | zgw-work-ca770a92….jsonl:로그 engine-check-rev20.raw.txt |
| 19 01:36 * | 893de5cc | mutation | `bun run test:mutation` | 1.8 | 완료 0 | 정상 | zgw-work-a4b85771….jsonl:L1826 |
| 19 01:41 * | 9d34a0f1 | test | `bun run test:all` | 27.4 이상 (측정 때 진행 중) | 미정 | 집계 제외 | zgw-work-ca770a92….jsonl:로그 test-all-aafe0156.raw.txt.tmp |
| 19 02:01 * | 2ccc923d | test | `bun run test:all` | 1.9 | killed, exit 1 | 비정상: 중간에 종료시킴 | zgw-work-bea630b2….jsonl:L141, L197 |
| 19 02:04 * | 2ccc923d | test | `bun run test:all` | 4.7 이상 (측정 때 진행 중) | 미정 | 집계 제외 | zgw-work-bea630b2….jsonl:로그 /tmp/zgw-2ccc923d/test-all.txt |

## 3. 종류별 요약

개수는 위 표의 행 기준이며 "여러 회" 행은 1로 셌다. p95는 표본이 20개 미만인 집단이 대부분이라 내지 않았다.

| 종류 | 가장 긴 정상 실행 | 가장 긴 비정상 실행 | 비고 |
|---|---|---|---|
| test (`test:all`) | 99.8분 (b2521145, 18 15:18, 대기 줄 0, 시험 실패 EXIT 1) | 90.1분 (bef29f90, alarm 5400에 잘림) | 끝까지 돈 전체 실행 13개(17.7분 조기 실패 1개 포함, tsc 즉시 실패 제외). 17.7분을 뺀 12개는 57.9~99.8분, 중앙값 약 82분 |
| test (그 밖의 부분 시험) | 11.3분 (단위 묶음) | 해당 없음 | 대기가 섞인 26.2분 행과 QA 서버 행은 제외 |
| mutation | 26.8분 (안드로이드 전체 변이, 893de5cc, 대기 제외) | 29.5분 (안드로이드, 종료시킴, 대기 포함) / 25.0분 (alarm 1500) | bun `test:mutation` 최장 16.8분, `mutation-run.ts` 직접 실행 22.2분 |
| android | 5.6분 (`./android/build.sh test`) | 없음 | 대기를 포함한 전체 시간은 최대 10.6분 |
| omo-check | 13.8분 (`check-omo.sh 5.1.79`, 19 01:23 `*`) | 없음 | 12-18 당일에는 실행을 찾지 못했다. 19일 새벽 2행(13.8분, 0.3분)뿐이라 표본이 매우 적다 |

참고(추정): `test:all` 시간의 대부분은 contract 묶음이다(bun 표시 약 66~84분, unit 묶음은 약 8분). 5400초(90분) 한도는 실제로 한 번 실행을 잘랐고, 가장 긴 정상 실행은 99.8분이었다.
