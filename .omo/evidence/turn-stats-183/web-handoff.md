# 완료 답변 통계 웹 인계

## 작업 범위

- 기준: `a547f246ff9a787bee9795b173dc2700424f7930`.
- 작업 폴더: `~/Developer/zigmini-tps-4e82ccb4`.
- 웹 구현과 `turn-stats-web` 검사만 수정했습니다.
- 다른 작업의 변경은 그대로 두었습니다. 커밋과 push는 하지 않았습니다.
- 운영 DB, current 링크, 서비스, 폰, 공급자 API는 사용하지 않았습니다.
- 의존성을 추가하지 않았고 보안검사 목록이나 사고 기록을 읽지 않았습니다.

## 변경 경로

- `web/app.js`: 완료 답변과 통계 이벤트를 공통 렌더러에서 연결합니다. 대화 초기화 때 통계 결합 상태를 지웁니다.
- `web/style.css`: 기존 `--muted`, 글꼴, 12px 메타데이터 크기를 재사용합니다. 좁은 화면에서는 줄바꿈을 허용합니다.
- `web/turn-stats.js`: 표시용 숫자 검사, 소수점 한 자리 변환, 정확한 메시지 결합을 구현합니다.
- `web/turn-stats.d.ts`: 웹 모듈과 검사 코드의 계약입니다.
- `test/unit/turn-stats-web.guards.ts`: 격리, 순서, 재생, 잘못된 값, 접근성, 텍스트 분리를 검사합니다.
- `test/unit/turn-stats-web.test.ts`: 감시 사례와 실제 `renderEvent`, `clearMessages` 함수의 연결을 실행합니다.
- `test/mutation/turn-stats-web.test.ts`: 기존 변이 fixture로 소스 변이를 생성하고 별도 제한 시간 자식 프로세스에서 검사합니다.
- `.omo/evidence/turn-stats-183/web-handoff.md`: 이 문서입니다.

## 구현 경계

`message.stats`는 현재 대화와 같은 envelope에서만 받습니다. 대상 키는
`[itemId, messageSeq]`이며, 완료 답변의 `[itemId, seq]`와 정확히 일치해야 합니다.
통계가 먼저 오거나 답변이 이전 이력 페이지에 있어도 결합할 수 있습니다.
맞는 답변이 없으면 최신 답변으로 대체하지 않습니다.
같은 통계의 재생은 같은 답변에 줄을 추가하지 않습니다.

최초 이력, 이전 페이지, 재접속 이력, 실시간 이벤트는 기존 `renderEvent` 경로를
공유합니다. 재접속은 결합 상태를 유지하고, 대화를 다시 여는 초기화는 결합 상태를
지웁니다. 게이트웨이별 브라우저 app 인스턴스가 별도 상태를 가지며, 모듈은 전역 저장소나
localStorage에 통계를 저장하지 않습니다. 현재 웹 앱은 접속 origin의 게이트웨이를
사용합니다. 단일 app 인스턴스의 게이트웨이 교체 기능은 이번 작업 범위에 없습니다.

값이 모두 없거나 유효하지 않으면 DOM 줄을 만들지 않습니다. TPS는 `tok/s`,
모델 처리 시간은 밀리초를 초로 변환하고, 캐시 적중률은 0~100%만 표시합니다.
도구 시간이나 전체 경과 시간을 웹에서 계산하지 않습니다.
실패·취소의 성공 통계 미발행은 상위 저장 계약의 책임입니다. 웹은 완료 답변과
저장된 통계가 모두 일치할 때만 표시하며, `turn.completed`나 부분 출력만으로
통계를 생성하지 않습니다.

메타데이터는 `.msg-text` 밖의 `.turn-stats` 요소에 있습니다. CSS 생성 콘텐츠로
표시하고 `aria-label`과 `role=note`로 접근 가능한 이름을 제공합니다.
DOM의 일반 텍스트에는 숫자를 추가하지 않습니다. 기존 답변 원문과 참조 payload는
그대로 유지하며, 알림이나 모델 입력 생성 경로에는 통계를 추가하지 않았습니다.
브라우저 선택 복사의 실제 확인은 아래 QA 미완료 항목에 포함됩니다.

## 검사 명령과 결과

모든 무거운 명령은 환경 home 변수를 해제하고 heavy 슬롯을 사용했습니다.
단위 검사는 180초 monitor 제한과 사례당 10초 제한을 사용했습니다.
변이 검사는 180초 monitor 제한, 검사 전체 150초 제한, 내부 120초 예산,
변이 자식 프로세스당 기존 fixture의 10초 제한을 사용했습니다.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test test/unit/turn-stats-web.test.ts test/unit/chat-order-web.test.ts test/unit/message-reference-web.test.ts test/unit/autocopy-web.test.ts test/unit/read-receipt-web.test.ts --timeout 10000
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run typecheck
env -u ZIGMINI_HOME -u ZGW_HOME ZGW_MUTATION_COUNT=64 bun run heavy mutation -- bun test test/mutation/turn-stats-web.test.ts --timeout 150000
```

- 초기 단위·회귀 검사: 35개 통과, 실패 0개, 종료 코드 0.
- 초기 타입 검사: `tsc --noEmit` 통과, 종료 코드 0.
- 첫 보강 후 단위·회귀 검사: 36개 통과, 실패 0개. 타입 검사도 통과했습니다.
- 최종 단위·회귀 검사: 5개 파일의 38개 검사 통과, 실패 0개, 138개 expect 호출,
  종료 코드 0. 이 중 신규 `turn-stats-web` 사례는 15개입니다.
- 최종 타입 검사: `tsc --noEmit` 통과, 종료 코드 0.
- 최종 변이 검사: seed `923191145`, 후보 전체 37/37개 검출, 생존 0개, 제외 0개,
  종료 코드 0. 증거: `mutation/web-seed923191145.json`.
- `git diff --check`: 통과, 종료 코드 0.

초기 변이 실행의 seed는 `1298629515`입니다. 12개 중 10개를 검출했습니다.
빈 문자열·비문자 메시지 ID가 양쪽 이벤트에서 같을 때도 결합하지 않는 감시 사례를
추가했습니다. 이어 전체 후보 실행 `782665634`에서 39개 중 35개를 검출했습니다.
이 실행으로 순번 경계의 중복 검증과 기간 0 감시 누락을 확인했습니다.
두 이벤트가 같은 순번 검사 경계를 사용하도록 구현을 줄였습니다. 잘못된 순번을
양쪽 이벤트에 적용하는 사례, body 없는 final 재생 사례, 기간 0 사례를 추가했습니다.
최종 변이 후보는 동등 변이를 제외하지 않습니다. 두 번의 실패한 실행 JSON도
보존했습니다.

새 단위 사례 15개 중 12개(80%)가 변이 감시 사례입니다. 입력값만 바꾸는 방식이 아니라
`web/turn-stats.js` 소스의 조건·비교·문장을 실제로 변경합니다.
기본 실행은 새 무작위 seed로 최대 12개를 선택합니다.
`ZGW_MUTATION_SEED`로 같은 표본을 재현합니다. 확장 실행은 최대 64개로 제한합니다.
공유 `scripts/mutation-run.ts` 통합은 부모 작업의 담당입니다.

## 실제 화면 QA와 남은 항목

- Aside CLI 실행 파일은 있습니다.
- 부모의 실제 웹 QA fixture 주소와 실행 환경은 전달되지 않았습니다.
- 별도 서비스를 띄우거나 운영 페이지를 열지 않았습니다.
- 실제 브라우저, 스크린샷, 데스크톱·모바일, 선택 복사, 접근성 트리 검사는 실행하지 않았습니다.
- 실제 화면 통과를 주장하지 않습니다. 부모가 fixture를 준비한 뒤 위 항목을 확인해야 합니다.
- 브라우저 사용 순서는 Aside CLI(`aside guide repl`), 실패 시 BrowserSkill, 이후 소유한
  headless Chrome입니다. Bun.WebView/WebKit과 사용자 탭·쿠키·포커스는 사용하지 않습니다.
- 전체 통합 검사, 보안검사, 공통 변이 실행기 등록, 독립 검토, dev 통합은 부모 담당입니다.

LSP는 저장소 TypeScript 7 설치의 `tsserver.js` 부재와 Biome 미설치로 사용할 수
없었습니다. 의존성 설치 대신 저장소의 `tsc --noEmit`을 실행했습니다.
검사 전후 `vm_stat`과 `df -h .`를 확인했습니다. 디스크 여유는 전후 45GiB입니다.
변이 임시 폴더는 기존 fixture와 `finally`에서 정리합니다. 웹 서비스나 브라우저
프로세스를 시작하지 않았습니다.
