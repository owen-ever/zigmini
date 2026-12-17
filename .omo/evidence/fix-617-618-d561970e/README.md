# 작업 d561970e: 버그 617·618 수정 (엔진 패치 `omo-5.1.79-rpc-login.patch`, 매니페스트 19판 `5.1.79-zgw.19`)

2026-12-16 KST. 원인 조사는 작업 c62dbbe1(`.omo/evidence/c62dbbe1/`)입니다.

## 고친 곳

| 버그 | 엔진 파일(패치 뒤 줄) | 바꾼 내용 |
| --- | --- | --- |
| 617 | `modes/rpc/connection-handler.js` `startLogin` | `slotId`가 Claude CLI 계정이면 `selectedOAuthAccount`(토큰 찾기)를 건너뛰고 `ModelRuntime.login`(`reauthorizeSlot`)으로 공급자 자신의 로그인을 돌림 |
| 617 | `core/credential-accounts.js` `isClaudeCliAccount` | 저장된 칸이 그 이름의 `store: "claude-cli"` 칸인지 확인 |
| 618 | `core/auth-storage.js` `login` | 받은 옵션을 `oauth.login(interaction, options)`으로 넘김 |
| 618 | `modes/rpc/connection-handler.js` `startLogin` | 새 로그인과 다시 로그인 모두 `getDeviceId: () => session.settingsManager.getOrCreateDeviceId()`를 넘김 |
| 618 함께 | `modes/rpc/login-prompts.js` `loginEndError` | 클라이언트가 취소한 로그인(`login_cancel`, 같은 공급자의 새 `login_start`)은 `Login cancelled`로 끝냄 |

게이트웨이 코드(`src/`)는 바꾸지 않았습니다. Claude 다시 로그인의 이름 질문은 게이트웨이가 원래대로 계정 이름으로 답합니다(`src/accounts/service.ts` `dialog`).

## 고치기 전 실패와 고친 뒤 통과 (같은 시험, 엔진 판만 다름)

시험: `test/contract/accounts-relogin.contract.test.ts`. 격리 홈, 가짜 저장 계정만 씀. 로그인은 주소나 방식 선택에서 취소하므로 브라우저·Claude Code CLI·공급자에 닿지 않습니다.

| 경우 | 18판 (`runs/before-rev18.raw.txt`) | 19판 (`runs/after-rev19.raw.txt`) |
| --- | --- | --- |
| 617 Claude CLI 계정 다시 로그인 | 실패: `OAuth account not found: default` | 통과: 이름 질문 → 방식 선택 → 취소 `Login cancelled` → 계정 그대로 |
| 617 없는 이름 다시 로그인 | 통과(`OAuth account not found: ghost`) | 통과(같음) |
| 618 새 Continue with ChatGPT 로그인 | 실패: `requires a device ID` | 통과: 로그인 주소, 두 번 같은 기기 ID, 엔진 설정 `deviceId`와 같음 |
| 618 siwc 계정 다시 로그인 | 실패: `requires a device ID` | 통과: 그 계정의 `client_id`로 로그인 주소 |
| 618 예전 경로 다시 로그인 취소 | 실패: `The operation was aborted.` | 통과: `Login cancelled` |

18판은 작업 브랜치의 매니페스트를 바꾸기 전(18판) 계약 엔진입니다. 19판 엔진 빌드: `runs/build-engine-rev19.raw.txt`. `runs/after-rev19-attempt1-engine-not-built.raw.txt`는 엔진을 빌드하기 전에 시험을 돌려 시작하지 못한 기록입니다(시험 결과 아님).

## 단위 감시

`test/unit/engine-5179-rpc-login.test.ts` 6개 통과(`runs/unit-guards.raw.txt`). 첫 실행의 실패 1건은 감시의 기대값 잘못이었습니다. 엔진 저장소는 옛 Claude 토큰 칸을 `legacy_sign_in_retired` Claude CLI 칸으로 바꿉니다(`core/anthropic-legacy-sign-out.js`). 그래서 토큰 칸도 Claude CLI 계정으로 보는 것이 맞고, 감시를 그렇게 고쳤습니다.

## 뮤테이션 감시 전체 후보 확인

`ZGW_MUTATION_SLICE=1/1 bun run test:mutation engine-5179-rpc-login`(무거운 명령 mutation 슬롯): 후보 18개를 모두 돌려 18/18을 잡았습니다. 시드 904826533, 살아남은 변이 없음(`runs/mutation-sweep.raw.txt`, `mutation-sweep/engine-5179-rpc-login-seed904826533.json`). 새 시험 13개(계약 5, 단위 6, 무결성 포함) 중 뮤테이션 감시는 단위 감시 5개(`BEHAVIOR_GUARDS`)를 쓰는 시험 파일 1개입니다. dev 머지 전 새 시드 실행은 별도로 남깁니다.

## 격리 설치에서 로그인 주소까지 (2026-12-16 22:37 KST)

격리 게이트웨이(이 브랜치의 `src/main.ts`와 `host/omo-bridge/bridge.ts`, 19판 계약 엔진, 임시 HOME·ZIGMINI_HOME·ZGW_HOME·에이전트 폴더, 빈 포트)를 무거운 명령 test 슬롯에서 띄우고, 웹 화면이 쓰는 계정 API(`/api/accounts/login`, `/answer`, `/cancel`)를 그대로 불렀습니다. 기록은 주소의 origin과 path만 남기고 쿼리는 남기지 않았습니다(`runs/isolated-probe.raw.txt`).

| 단계 | 결과 |
| --- | --- |
| Claude default(Claude CLI, 다시 로그인 필요) 다시 로그인 시작 | 화면의 첫 질문이 로그인 방식 선택. 이름 질문은 게이트웨이가 계정 이름으로 자동 답함 |
| Copy code login 선택 | `https://claude.com/cai/oauth/authorize` 주소와 코드 붙여넣기 질문 |
| 취소 | phase `failed`, error `cancelled`(실패 문구 아님), 계정 그대로 |
| ChatGPT 새 로그인, Continue with ChatGPT | `https://auth.openai.com/api/accounts/authorize`, `ext_agent_host_id` 있음 |
| 취소 | phase `failed`, error `cancelled` |

격리 게이트웨이는 22:50 KST에 껌습니다(운영자가 실제 계정 확인을 지금 할 수 없음, main 지시 command_seq 3). 다시 띄우는 방법은 `isolated-relaunch.md`입니다.

첫 실행은 격리 실행 스크립트의 PATH에 `node`가 없어 엔진이 시작하지 못했습니다(엔진 실행 파일이 `#!/usr/bin/env node`). 스크립트의 PATH만 고쳐 다시 띄웠습니다. 제품 코드와 관계없습니다.

## 전체 시험(test:all)

모두 `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun run test:all`입니다.

| 커밋 | 기준 | 결과 |
| --- | --- | --- |
| `94982010` | origin/dev `848aef12` | 종료 1. 단위 6818 통과, 1 실패(`357 compaction package: current candidate and runtime share exact patch bindings`). 계약 단계는 돌지 않음(`runs/test-all-94982010-unit-fail.txt`) |
| `18794ac6` | origin/dev `848aef12` | 종료 0. 단위 6819 통과·0 실패, 계약 601(건너뜀 1)·0 실패, 따로 도는 파일 모두 통과, 작업 폴더 변화 없음 |
| `c891c135` | origin/dev `82a81e16`을 합친 트리 | 종료 0. 단위·계약 모두 실패 없음, 작업 폴더 변화 없음(2026-12-17 02:4x~03:58 KST) |

실패 1건의 원인(확인됨): 19판이 매니페스트 끝에 `modes/rpc/login-prompts.js` 항목을 더했는데, `test/unit/engine-compaction-original-package.guards.ts`의 뒤쪽 파일 목록에 이 파일이 없어 체인 구간이 한 칸 밀렸습니다. 목록 끝에 이 파일을 넣었고, 고정 체인 해시는 그대로 두고 8/8 통과했습니다(`runs/package-guard-after-fix.raw.txt`).

`c891c135` 시험 도중 origin/dev가 `f284a90f`(작업 d682191c, 계정 고정)로 움직였습니다. `zigmini merge-check --tested c891c135 --target origin/dev`는 종료 3(CHANGELOG.md 충돌)입니다. dev 머지 때 최신 origin/dev를 합치고 충돌을 푼 뒤 최종 시험을 다시 돌려야 합니다.

## 새 시드 뮤테이션 (dev 머지 전 규칙)

`bun run test:mutation --base 82a81e16`(무거운 명령 mutation 슬롯, 트리 `c891c135`): 바뀐 파일을 감시하는 4개 파일, 기준 줄 3,149개 누락 0. 4개 모두 통과, 살아남은 변이 없음(`runs/mutation-fresh-seed.raw.txt`).

| 파일 | 시드 | 결과 |
| --- | --- | --- |
| `accounts-api.test.ts` | 227662190 | 변이 132개, 살아남음 0 |
| `attachment-engine.test.ts` | 3874679310, 780638153 | 모두 잡음 |
| `engine-5179-rpc-login.test.ts` | 418779145 | 4/4 잡음 |
| `required-question-resume.test.ts` | 1674492254 | 15/15 잡음 |

새 시험 사례는 계약 5, 단위 6, 뮤테이션 감시 1파일(실행마다 감시 4개)입니다. 뮤테이션 감시는 15개 중 4개(27%)입니다.
