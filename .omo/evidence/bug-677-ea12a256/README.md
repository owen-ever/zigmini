# 버그 677 재현 증거 (작업 ea12a256)

Claude 계정을 앱에서 다시 로그인하면 화면이 "시작 중"에서 바뀌지 않는 문제의 재현 기록입니다. 코드는 고치지 않았습니다.

## 환경

- 저장소: origin/dev `3f19abde8`. `v2.6.2-beta`와 계정 코드(`src/accounts`, `web/accounts.js`, `AccountsSettings.kt`, `src/main.ts`), 엔진 설정(`src/engine`, `host/omo-check/patches`)이 같습니다.
- 엔진: 계약 시험용 캐시의 `5.1.79-zgw.21`(패치 목록 revision 21). 운영 2.6.2-beta와 같은 빌드 번호입니다.
- Claude Code CLI 후보:
  - 엔진 내장본 `@anthropic-ai/claude-agent-sdk-darwin-arm64/claude` 2.1.321.
  - 운영 브리지 PATH(`~/Library/LaunchAgents/com.zigmini.bridge-b.plist`)에서 처음 잡히는 `~/.local/bin/claude` 2.1.351. 이 파일은 2026-12-18 01:08 KST에 설치됐습니다(`~/.local/share/claude/versions/2.1.351`의 생성 시각). 그 전 버전은 2.1.318(2026-11-06)입니다.
  - 그다음 `/opt/homebrew/bin/claude` 2.1.193.
- 엔진은 내장본보다 PATH의 첫 `claude`가 더 새 버전이면 그것을 씁니다(엔진 `anthropic-subscription/executable.js:54`, `:114-128`).

## 1. CLI 직접 확인 (`cli-probe.json`)

엔진이 띄우는 방식 그대로 `<claude> auth login --claudeai`를 20초 동안 실행하고 멈췄습니다. 파이프 입출력, 새 임시 `CLAUDE_CONFIG_DIR`, `NO_COLOR=1`, 엔진의 브라우저 도우미(복사 코드는 아무것도 열지 않음, 브라우저는 주소를 파일에 씀)를 썼습니다. 브라우저는 열리지 않았고 코드는 넣지 않았습니다.

| CLI | 주소 줄 모양 | 엔진 정규식(`claude-cli-auth.js:6`) | 브라우저 도우미가 받은 주소 |
| --- | --- | --- | --- |
| 2.1.351 (PATH) | `If the browser didn't open, visit:` 다음 줄에 주소 | 맞지 않음 | 1개(브라우저 방식) |
| 2.1.321 (내장) | 같은 줄에 `visit: <주소>` | 0.2초에 맞음 | 1개(브라우저 방식) |

## 2. 격리 게이트웨이 재현 (`repro-A-production-path.json`, `repro-B-bundled-cli.json`)

- 계약 하네스(`test/contract/harness.ts`, `fakeAuth`)와 실제 게이트웨이(`bun src/main.ts`)를 격리 홈과 빈 포트로 띄웠습니다. 앱 기기는 `test/fixtures/enroll-device.ts`로 등록했습니다.
- 격리 `auth.json`: Claude CLI 계정 `default`와 `hurax`. `hurax`에는 `blockReason: "auth_error"`와 같은 시각의 `authVerdict`를 넣었습니다. 목록에서 `hurax`는 `blocked: true, blockedReason: "auth_error"`로 나왔지만 `signIn`은 `signed_in`이었습니다(운영은 `needs_sign_in`). 다시 로그인 경로는 이 값으로 갈리지 않습니다. 게이트웨이는 `slotId`만 넘기고(`src/accounts/service.ts` startLogin), 엔진은 저장소 종류(`claude-cli`)로만 고릅니다(엔진 `modes/rpc/connection-handler.js:966-970`).
- 앱과 같은 방법으로 읽었습니다: `POST /api/app/accounts/login {provider, slotId: "hurax"}` 뒤 1초마다 `GET /api/app/accounts/login`(앱 `ACCOUNT_LOGIN_POLL_MS`, `AppModel.kt:3107`). 맥 웹은 `POST /api/accounts/login` 뒤 방식 선택에 답했습니다. 각 단계는 45초까지 보고 취소했습니다.
- 실행: `bun run heavy test --clean-env -- bun test <저장소 밖 임시 스크립트>`, 시간 상한 1200초. 2개 시험 통과, 116초.

| 경로 | A: 운영 PATH(CLI 2.1.351) | B: `~/.local/bin`을 뺀 PATH(내장 CLI 2.1.321) |
| --- | --- | --- |
| 앱 다시 로그인(게이트웨이가 복사 코드를 자동 선택) | 1초에 `method: copy_code`, 그 뒤 45초 동안 `phase: starting`, 주소 없음, 질문 없음 | 2.4초에 주소와 코드 입력 질문(`Paste the code Anthropic shows after you sign in:`) |
| 맥 웹, 복사 코드 선택 | 45초 동안 `starting`, 주소 없음, 질문 없음 | 1초에 주소와 코드 입력 질문 |
| 맥 웹, 브라우저 선택 | 1초에 주소(`phase: url`) | 1초에 주소와 예비 코드 입력 질문 |
| 엔진이 띄운 CLI(`ps`) | `~/.local/bin/claude auth login --claudeai` | 엔진 내장본 `claude auth login --claudeai` |
| 취소 뒤 게이트웨이 기록 | `accounts_change {"surface":"device",...,"outcome":"cancelled"}` 1줄, 맥 2줄 | 같음 |

A의 앱 취소 기록은 운영 `gateway.log`의 2026-12-22 09:37 KST 기록과 모양이 같습니다.

## 정리

- 격리 게이트웨이, 브리지, 엔진, CLI 자식 프로세스는 시험 끝에 모두 꺼졌습니다(`claudeChildrenAtEnd: []`, 실행 뒤 `ps` 확인).
- 하네스와 게이트웨이 임시 폴더는 시험이 지웠습니다. 실행 뒤 `$TMPDIR`에 새 `zgw-*`, `senpi-*` 폴더가 없었습니다.
- 실행 전후 `~/.zigmini` 3단계 목록의 차이는 무거운 명령 슬롯 종료 기록 1개뿐입니다. 실제 홈의 `~/.claude.json`과 `~/.claude`는 바뀌지 않았습니다(마지막 변경 2026-12-18).
- 운영 게이트웨이, 운영 DB, 운영 `auth.json`, 운영 엔진은 열거나 바꾸지 않았습니다. 실제 Claude 계정으로 로그인하지 않았습니다.
