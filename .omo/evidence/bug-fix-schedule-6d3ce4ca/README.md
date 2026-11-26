# 개선 443 정기 버그 수정 예약: 작업 6d3ce4ca 검증 증거

시각은 모두 한국 시간(KST)입니다. 홈 폴더는 `~`로 씁니다.

## 접점·겹침 확인 (2026-11-25)

| 대상 | 다른 작업 | 겹치는 파일 | 처리 |
| --- | --- | --- | --- |
| release/1.2.1-beta (작업 e7cf661c) | 배포 | CHANGELOG.md, docs/patch-notes-next.md | dev 머지(42a00c85) 뒤 최신 origin/dev를 합쳐 충돌을 풂 |
| feat/agent-isolation-8a5b5044* | 격리 | src/hub.ts, src/main.ts, web/app.js | hub.ts는 고치지 않음. main.ts·app.js는 기존 패턴 옆에 몇 줄만 추가 |
| fix/setup-license-prompt-64d30bb7, feat/tour-profile-next-08362dce, feat/question-input-split-f94a15dd | 각자 | 없음(시작 시 dev와 같음) | - |

번호: 버그 441은 64d30bb7, 442는 b8fa7f78, 434-440은 8a5b5044가 씁니다(main 알림). 모든 로컬·origin 브랜치와 worktree의 patch-notes-next.md·CHANGELOG.md에 443 이상이 없음을 확인하고 443을 씁니다.

## 실제 계정 조회 (읽기 전용 1회, 확인됨)

- 명령: worktree의 `weeklyReset({ dir: agentDir() }, "anthropic-subscription", "default", now)` 한 번. 토큰·이메일은 출력하지 않음.
- 결과: `ok: true`, 다음 7일 초기화 2026-12-02 10:00 KST(미래), 따라서 첫 확인은 2026-12-03 10:00 KST.
- Claude CLI 칸(`store: claude-cli`)이라 키체인에서 토큰을 읽었고 macOS 확인 창은 뜨지 않았습니다.

## 단위·뮤테이션 감시 시험

- 새 시험 15개: 뮤테이션 감시 guard 14개(`test/unit/bug-fix-schedule.guards.ts`, 시계는 tick에 넘기는 now로 주입, sleep 없음) + 실제 게이트웨이 계약 시험 1개. 감시 비율 14/15(93%).
- 1회차 시드 522836544: 24개 중 20개 잡음, 4개 살아남음.
  1. `src/usage.ts` 깨진 auth.json 줄 삭제: 결과는 실패지만 이유가 달라짐. 깨진 auth.json 사례를 guard에 추가.
  2. `resetsAt > now` → `>=`: 조회 시각과 초기화 시각이 같을 때 다음 초기화로 저장하는지. 경계 사례 guard 추가.
  3. 초기화가 지난 뒤 due를 저장하는 `this.save(state)` 삭제: 상태 API의 dueCycle이 틀려짐. 저장 상태를 검사하도록 guard 보강.
  4. `send`에서 다른 쓰기가 먼저 주기를 닫았을 때의 `this.save(closed)` 삭제: 실행 세대 2개가 같은 DB를 쓸 때의 경합. 조회 중에 다른 쓰기가 주기를 닫는 guard 추가(skip 경로 포함).
- 같은 시드 522836544 재실행: 24/24 잡음(4개 모두 잡힘).
- 새 무작위 시드 1384022301: 24/24 잡음, 살아남은 변이 없음, 동등 변이 제외 없음.
- 결과 파일: `.omo/evidence/mutation/2026-11-25T135817.625Z-bug-fix-schedule-seed522836544.json`, `...T140239.838Z-...seed522836544.json`, `...T140244.227Z-...seed1384022301.json`.
- 실행: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun run test:mutation bug-fix-schedule`(깨끗한 env -i 환경, CI에는 넣지 않음).

## 격리 게이트웨이 확인 (test/contract/bug-fix-schedule.contract.test.ts)

실제 브리지·OMO·게이트웨이(`test/fixtures/bug-fix-schedule-gateway.ts`가 src/main.ts를 그대로 띄움)와 가짜 모델. 시계와 Claude 사용량 API 응답은 제어 파일로 주입하고, 확인 한 번은 stdin의 `tick <n>` 한 줄입니다. 운영 홈·운영 게이트웨이는 쓰지 않았습니다.

| 경우 | 주입 | 결과 |
| --- | --- | --- |
| 시작 | 11-30 12:00, 응답 7일 초기화 12-02 14:00 | refreshed, 상태 API nextResetAt 일치 |
| (b) 작업 있음 | 12-03 10:00, 가짜 모델 게이트로 작업 1개를 붙잡음 | waiting(works), 10:40은 idle(같은 시간), main 지시 0개 |
| (d) 조회 실패 | 작업 끝낸 뒤 11:00, HTTP 401 | waiting(lookup), 조회 1회, main 지시 0개 |
| (a) 작업 없음 | 12:00, HTTP 200 | sent, main에 지시 1개(src gateway/bug-fix-schedule, trust owner), main 모델 호출에 지시 도착 |
| (c) 재시작 | 게이트웨이 정지 뒤 다시 시작, 12:00·13:00·23:00 | 시작 tick idle, 이후 idle, 지시는 여전히 1개, 지시를 마지막 입력으로 한 main 모델 호출 수 변화 없음 |

- 1회차: (a)의 확인 방법이 틀려 실패했습니다. 작업 완료 알림으로 열린 main 턴의 끝(turn.completed)을 지시 턴의 끝으로 잘못 기다렸습니다(로그에서 sent seq 17 확인, 시험 코드 결함). 가짜 모델 기록에서 지시가 든 main 호출을 직접 기다리게 고쳤습니다.
- 2회차: 통과(9.0초).

## 최종 시험과 보안검사

| 대상 트리 | 명령 | 결과 |
| --- | --- | --- |
| c2469f26 (기능 + origin/dev 2ad99a27) | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` | 통과: unit shared 338 alone 4, contract shared 100 alone 3, failed none |
| 8118bcbe (+ origin/dev 6f2a83e2, CHANGELOG 충돌만 풂) | 같은 명령 | 통과: unit shared 339 alone 4, contract shared 100 alone 3, failed none |
| 8118bcbe | `zigmini scan` | 종료 0, didScan true, total 0, revision 6 |

- 작업 3400566e(버그 444)가 이 브랜치의 8118bcbe를 자기 브랜치에 합쳐 c3b4a638로 시험한 뒤 dev에 머지했습니다(origin/dev 9abc94d0). 그래서 기능 코드는 9abc94d0으로 dev에 들어갔습니다.
- `zigmini merge-check --tested 8118bcbe --target origin/dev`: 종료 1(투어·setup 코드가 바뀜). `zigmini merge-check --tested c3b4a638 --target origin/dev`: 종료 0(같음). 그래서 test:all을 다시 돌리지 않고, c3b4a638의 test:all 통과(unit shared 339 alone 4, contract shared 100 alone 3, failed none; dev 머지 커밋 9abc94d0 메시지)를 출처로 씁니다.
- 운영 홈 확인: 시험 전후 `~/.zigmini`(data, logs, heavy-slots, run 제외) 새 파일은 운영 Git 보안검사 가드의 통과 기록(`git-guard/state/pass/*`) 25개뿐입니다. 시험이 만든 파일은 없습니다.

## 웹 설정 화면 확인 (main 지시 4)

- 방식: 1순위 Aside CLI(`aside repl`). 작업이 연 탭 하나만 쓰고 닫았습니다. 격리 시험 게이트웨이(엔진 없음, 임시 홈, 포트 격리, 빈 에이전트 폴더)를 test 슬롯으로 띄웠습니다. 9abc94d0 트리입니다.
- 캡처 PNG는 `.gitignore`가 이미지 증거를 빼므로 저장소에 넣지 않고 작업 worktree의 같은 폴더에만 둡니다.
- 데스크톱 1440×900: "메인 대화" 묶음의 "자동 계속(goal)" 아래에 "Scheduled bug fixes" 스위치가 켜짐으로 보임. 캡처 `settings-switch-desktop-1440.png`.
- 모바일 390×844: 가로 넘침 없음(문서 폭 390), 스위치는 x 338-374, 설명은 줄바꿈됨. 캡처 `settings-switch-mobile-390.png`.
- 저장 확인: 스위치를 끄면 `aria-checked` false, `GET /api/settings/bug-fix-schedule`의 enabled false. 새로 고친 뒤에도 꺼짐 유지. 다시 켜면 true와 enabled true.
- 화면 흉내(뷰포트)는 작업 탭에만 걸었고, 닫기 전에 원래 크기 1440×900으로 되돌린 것을 확인했습니다(CDP 초기화 함수는 Aside에 없음).
- 격리 게이트웨이의 시작 tick은 auth.json이 없어 조회 실패 1회로 기록됐습니다(실패 때 지시 없음과 같은 동작).
- 처음 두 번의 영역 캡처는 Aside의 요소·clip 캡처가 좌표를 따르지 않아 다른 영역(시험 홈 경로와 계정 이름이 보이는 보안검사 목록)이 찍혔습니다. 이 파일은 저장소에 넣지 않고 휴지통으로 옮겼습니다. 최종 캡처는 전체 화면을 받아 스위치 영역만 잘랐습니다.
