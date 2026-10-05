# OMO 검증 전용 예약 구현·검사 계획

work `14bc7a50`, command 1~4. 기준 소스: dev `5805266`.
작업 브랜치: `feat/omo-check-only-14bc7a50`.

## 범위와 완료 기준

- 매일 04:00 KST 최신 출시 버전을 조회한다. 마지막 시도 버전과 같거나
  조회에 실패하면 검증·새 작업·사용자 알림 없이 종료한다.
- 최초 시도 기준은 ee398023의 5.1.19이다. 기존 체크 JSON과 비교 결과를
  재사용한다. 운영 current를 중복 판단 기준으로 쓰지 않는다.
- 변경된 버전만 고정하여 기존 durable OMO 작업으로 위임한다. 후보 패치의
  상류 반영 조사, 포팅, buildPatched, check.ts, 동일 소스의 운영/후보
  test:all 비교, 판정과 증거 보존·정리를 모두 포함한다.
- 운영 current·compat·서비스·인증은 변경하지 않는다. 제품 코드·테스트 변경은
  적용 전에 확인함으로 컨펌받는다. 자동 수정·머지는 허용하지 않는다.
- 야간 진행 기록은 작업 상태에만 남긴다. 성공은 알리지 않는다.
  사용자 조치가 필요한 문제만 07:00 KST 이후 기존 경로로 알린다.
- command 4의 최신 종료 범위는 구현·검사·dev 머지/push·CI 확인이다.
  main 반영·배포·plist 교체·enable·bootstrap을 하지 않는다.
  예약을 disabled·미등록 상태로 보존한다. 운영 반영은 별도 허가 대상이다.

## 구현 전 확인한 제약

- `host/omo-check/check.ts`의 옵션 없는 검증은 운영을 바꾸지 않는다.
  `--nightly`와 `--accept`는 운영을 바꿀 수 있으므로 예약에서 호출하지 않는다.
- 기존 `installNightly`는 실행한 저장소 ROOT를 plist에 직접 기록한다.
  별도 영속 배포 복사 경로는 없다. worktree를 live 대상으로 쓰지 않는다.
- `/internal/work`는 현재 native main 세션의 신원을 확인한 뒤 작업 생성을
  허용한다(`src/work.ts`, `owner`와 `request`). 호스트 스케줄러의 신원 계약은
  없다. main 세션 경로를 임의로 가장하지 않는다.
- 작업 보고는 `main.ts`의 `onUpdate`에서 `Hub.notifyWorkUpdates`로 전달된다.
  Hub는 미보고 결과를 main 턴에 즉시 주입한다. 확인함 질문 알림에도 07시
  지연 계약이 없었다. command 4에서 예약 위임·무알림 계약 변경과 관련 테스트를
  허가받았다. 일반 알림 정책은 그대로 두고 예약 작업만 구분한다.

## 최소 검사

담당: 이 작업. 구현 전 정한 범위이며 실제 결과는 아래에 이어서 기록한다.
실제 최신 후보 전체 검사나 유료 모델 호출은 이번 자동화 검사에 포함하지 않는다.

| 대상 | 실행·입력 | 통과 기준과 증거 |
| --- | --- | --- |
| 버전 상태·중복 계약 | Bun 단위/CLI fixture, 임시 HOME, 가짜 npm 응답, 최초 5.1.19 증거 | 같은 버전·조회 실패는 호출 0회, 변경된 버전은 한 번만 고정·위임, 동시 실행/실패/컨펌 대기에서도 중복 없음 |
| 운영 변경 차단 | 실제 예약 엔트리를 fake 프로세스·HTTP와 연결, 임시 current와 compat | 성공·실패·컨펌 필요 모두 링크/파일 불변, maintenance·accept·restart·notify 호출 0회 |
| 예약과 위임·보고 연결 | fake launchctl/plist와 기존 작업 fixture, 고정 시계 | 올바른 검증 엔트리, 04:00, RunAtLoad/KeepAlive 없음, 조치만 07시 이후, 성공 무알림 |
| 저장소 회귀 | 최종 최신 dev 통합 트리에서 `bun run test:all`, 운영 5.1.10-zgw/fake-model | 타입·단위·계약 종료 코드 0. 제품 회귀는 기존 실패와 구분 |
| 독립 검토 | 최종 diff와 위 증거에 대한 별도 코드 검토 | 미해결 범위 내 결함 없음 |
| dev 원격 | dev 통합/push 후 해당 SHA CI | unit·contract·android 결과 기록. 후보 CI 통과라고 표현하지 않음 |
| 실제 예약 | command 4로 등록 검사를 제외. 보존 plist·launchctl 읽기만 수행 | 기존 disabled·미등록 유지. 별도 운영 허가 후 필요한 단계 문서화 |

비동기 검사는 동작 전에 완료 이벤트를 구독하고 제한 시간 안에 그 이벤트를
기다린다. 고정 sleep으로 동기화하지 않는다. 관련 검사를 한 번 실행하고,
변경 또는 실패가 있을 때만 해당 범위를 재실행한다.

## 정리

테스트가 만든 프로세스·서버·임시 HOME·디렉터리만 finally에서 정리한다.
운영 서비스와 다른 작업 자원은 보존한다. 후보 설치, 원본 설치, 패치,
manifest, 검사 로그와 결과 JSON은 보존한다.

## 결과

- 사전 확인: gui/501의 `com.zigmini.omo-check`는 disabled·미등록.
  보존 plist는 `check.ts latest --nightly`, Hour 4 / Minute 0,
  RunAtLoad/KeepAlive 없음. 시스템 시간대는 KST(+0900).
- 기존 증거 확인: `2026-10-05T14-06-25-055Z-5.1.19-zgw.json`,
  선택 계약 29/0, 단위 588/0. 전체 비교의 후보 versions 실패는
  기준 문서대로 조건부 교체 가능으로 유지한다.
- 실제 예약 등록: command 4로 범위에서 제외. 구현·검사·dev 반영 결과는 아래 기록한다.

### 자동화 동작 검사 증거

증거 디렉터리는 작업 worktree의
`.omo/evidence/omo-check-only-14bc7a50/`이다. 전체 검사는 Bun 1.4.2,
기존 운영 기준 OMO 5.1.10-zgw와 fake-model을 사용한다.
새 최신 후보를 설치하거나 유료 테스트 모델을 호출하지 않았다.

| 시나리오 | 실제 실행 표면 | 결과 | 증거 |
| --- | --- | --- | --- |
| 5.1.19 재사용·조회 실패 | scheduler.ts CLI 프로세스 + fake npm/HTTP | POST·검증·운영 변경 없음 | test-all.log, omo-check-scheduler.test.ts |
| 변경 버전 고정·중복 | 인증 API + 실제 임시 Store, 동시 요청 | WorkItem·start 명령 1건, 재조회·실패 대기 재실행 없음 | test-all.log, omo-check-admission.test.ts |
| 위임부터 native 보고까지 | OmoCheckScheduler + 실제 WorkRouter/Hub + FakeOmo | prompt 1회, 보고 저장, 성공 무알림, 실패는 07시부터 main wake | test-all.log, work.test.ts |
| 조치·컨펌 전달 | 실제 Store + 알림 gate + QuestionNotifications, 고정 KST 시계 | 06:59 무전달, 07:00 동일 ID 전달, Store/gate 재생성·만료 보존, 닫힌 질문 무전달 | test-all.log, notification-delta.log |
| 운영 불변·잘못된 입력 | CLI fake current/plist와 명령 감시, API 옵션 주입 거절 | current·plist 불변, 서비스 명령 0회, 일반 작업 보고 정책 유지 | test-all.log |
| 미래 plist | 실제 renderer 출력 | scheduler.ts와 04:00, 즉시 시작/자동 재시작 없음 | test-all.log |

- 단위 검사: 638 통과, 0 실패.
- 검토 중 실제 결함을 발견했다. 알림 gate가 전송 전에 보류 기록을 지웠다.
  전송 후 제거하도록 고쳤고 실패 주입 회귀 검사를 추가했다.
  변경 후 `bun run typecheck`와 해당 알림 검사 12건은 통과했다
  (`notification-delta.log`). 이 변경만 영향 범위를 다시 검사했다.
- LSP는 저장소 TypeScript 7.0.2에 `tsserver.js`가 없어 실행하지 못했다.
  `tsc --noEmit`으로 타입을 확인했다. YAML LSP도 설치되어 있지 않다.
- 전체 계약 검사: 68 통과, 0 실패. `bun run test:all` 종료 코드 0.
- 첫 독립 검토에서 예약 native `notify`가 main `notice`로 즉시 전달되는
  누락을 발견했다. 작업 식별자가 남아 있는 WorkRouter에서 예약 알림을
  기록 전용으로 처리한다. error 수준은 명령 수신·작업 상태를 바꾸지 않는
  기존 runtime alert로 남겨 07시 이후 보고 경로에 전달한다.
  일반 worker 알림은 보존한다. 영향받은 WorkRouter 검사와 재검토 결과를 기록한다.
- native 알림 수정 뒤 `bun run typecheck`와 WorkRouter·예약 입장·알림 검사
  89건이 통과했다. 실패 0, 종료 코드 0(`native-notice-delta.log`).
- 위 알림 재시작 검사는 Store/gate의 재생성을 증명한다.
  전체 게이트웨이·폰 알림 프로세스 재시작 시험으로 표현하지 않는다.
- 독립 delta gate: `574b6c1`을 검토해 APPROVE. 검토자가 native 알림 회귀
  3건을 독립 실행해 통과했다. 최초 기능 커밋은 `a41b13a`이다.
- dev 통합은 전체 검사를 통과한 기준 `5805266`에 위 두 커밋과 이 결과 문서를
  한 번에 머지한다. 원격 dev의 unit·contract·android CI와 실제 dev SHA는
  이 작업의 완료 보고에 남긴다. 후보 버전 CI로 해석하지 않는다.
- 별도 운영 단계는 기준 문서에 있다. main PR/CI·게이트웨이 배포와 검증 전용
  plist 교체·활성화는 이번 작업 밖이다. 마지막 읽기에서 current는
  5.1.10-zgw, launchd는 disabled·미등록이었다.
