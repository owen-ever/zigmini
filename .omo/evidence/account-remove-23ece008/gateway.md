# 개선 913(허가된 폰에서 모델 계정 삭제): 게이트웨이 검증 기록

- 날짜: 2026-12-30 (시각은 모두 KST)
- 대상: 커밋 8735b5c40 위의 커밋하지 않은 변경. `src/accounts/api.ts`, `src/accounts/service.ts`, `src/accounts/types.ts`와 시험 파일 3개
- 결과: 타입 검사, 단위 시험 162개, 계약 시험 7개 통과. 변이 410개 중 살아남은 변이 0개

## 1. 타입 검사, 단위 시험, 계약 시험

명령(작업트리에서, `TMPDIR`은 이 확인만의 임시 폴더):

```sh
bun run heavy test --clean-env -- sh -c 'bun run typecheck && bun test ./test/unit/accounts-api.test.ts ./test/unit/accounts-service.test.ts ./test/unit/accounts-attention.test.ts ./test/unit/accounts-sign-in-language.test.ts ./test/unit/accounts-web.test.ts ./test/unit/lan-encrypted.test.ts && ZGW_OMO_BIN=$(bun test/fixtures/contract-engine.ts | sed -n "s/^CONTRACT_ENGINE \//\//p") && export ZGW_OMO_BIN && bun test ./test/contract/accounts-api.contract.test.ts'
```

| 실행 | 시각 | 종료 코드 | 단위 시험 | 계약 시험 |
|---|---|---|---|---|
| 첫 실행 | 10:19:13 - 10:19:38 | 1 | 파일 6개, 162개 통과 | 파일 1개, 6개 통과, 1개 실패 |
| 고친 뒤 | 11:02:34 - 11:03:09 | 0 | 파일 6개, 162개 통과 | 파일 1개, 7개 통과 |

첫 실행이 실패한 원인은 시험의 비교 기준이었습니다. 엔진은 로그인할 때마다 제공자의 `loginId`를 새로 만듭니다(엔진 코드 `stampLogin`).
시험은 계정을 추가하기 전의 저장소와 비교했으므로 이 값만 달랐습니다. 비교에서 빼지 않고, 삭제 직전의 `loginId`와 같아야 한다고 고쳤습니다.
나머지는 추가 전과 완전히 같아야 합니다.

## 2. 실제 엔진으로 삭제

실행 중 출력한 줄입니다. `<cache>`는 `getconf DARWIN_USER_CACHE_DIR`, `<tmp>`는 이 확인의 임시 폴더입니다.

```text
ACCOUNTS_API_ENGINE version=0.0.5-beta omo=5.1.188-zigmini.0.0.5-beta path=<cache>/zgw-contract-engine/5.1.188-9e2fcb5ae9b5b1da/omo/0.0.5-beta/node_modules/.bin/omo
ACCOUNTS_API_ENV ZIGMINI_HOME=<tmp>/zgw-contract-sRuk1K/gateway installed=~/.zigmini
ACCOUNTS_API_ENV ZGW_HOME=<tmp>/zgw-contract-sRuk1K/gateway installed=~/.zigmini
ACCOUNTS_API_ENV ZGW_PORT=57321 installed=8700
ACCOUNTS_API_ENV ZIGMINI_LAUNCHD_PREFIX=com.zigmini.accounts-api-contract installed=com.zigmini
ACCOUNTS_API_ENV BUN_INSTALL=<tmp>/zgw-contract-accounts-api-6pvBn4/bun installed=~/.bun
ACCOUNTS_API_REMOVED login-2 pinned=false store with it=[["zgw-fake-oauth",["default","login-2"]],["zgw-fake-key","api_key"]] after=[["zgw-fake-oauth",["default"]],["zgw-fake-key","api_key"]]
ACCOUNTS_API_REMOVED login-2 pinned=true store with it=[["zgw-fake-oauth",["default","login-2"]],["zgw-fake-key","api_key"]] after=[["zgw-fake-oauth",["default"]],["zgw-fake-key","api_key"]]
```

- 엔진 경로는 브리지가 출력한 `omo bridge: using ...` 줄에서 읽고, 고정한 엔진과 같은 파일인지 시험이 확인합니다.
- 위 다섯 값은 게이트웨이의 것입니다. 시험은 게이트웨이를 띄우기 전에 운영 기본값과 하나씩 비교하고, 하나라도 같으면 실패합니다.
- 브리지는 하네스의 기존 선택지 `inheritedEnv`로 같은 `BUN_INSTALL`과 `ZIGMINI_LAUNCHD_PREFIX`를 받습니다. `test/contract/harness.ts`는 고치지 않았습니다.
- 비교한 것: 격리된 에이전트 폴더의 `auth.json` 전체. 고정하지 않은 계정과 고정한 계정을 각각 폰에서 지웠습니다.
  두 번 모두 그 계정만 빠졌고, 같은 제공자의 `default` 계정과 다른 제공자의 키는 그대로였습니다. 고정한 계정을 지우면 고정도 함께 없어졌습니다.
- 허가되지 않은 기기의 삭제는 401이고 계정이 남았습니다. 이미 지운 계정을 다시 지우면 502와 엔진의 이유가 오고 저장소는 그대로였습니다.
- `~/.zigmini`의 최상위 이름은 실행 전후가 같았습니다. 계정은 모두 시험용으로 만든 것입니다.

## 3. 변경 전 소스에서의 실패

8735b5c40의 임시 작업트리에 바뀐 시험 파일 3개를 복사해 돌렸습니다(10:51:34 - 10:52:00). 임시 작업트리는 지웠습니다.
단위 시험 파일 2개는 75개 중 5개 실패, 계약 시험은 7개 중 1개 실패입니다.

| 시험 | 실패한 단언 | 이유 |
|---|---|---|
| api `routing: every route x caller class ...` | `accounts-api.guards.ts` 274행, 404 !== 200 | 폰의 `/remove` 경로가 없음 |
| api `writes: a phone removes one account ...` | `accounts-api.guards.ts` 713행, 404 `not_found` | 같음 |
| service `start: a re-login always passes slotId ...` | `accounts-service.guards.ts` 182행 | 로그인 보기에 `slotId`가 없음 |
| service `view: account rows keep only ...` | `accounts-service.guards.ts` 923행 | 계정 줄에 `canRemove`가 없음 |
| service `test: a ChatGPT account is tested ...` | `accounts-service.guards.ts` 1329행 | 같음 |
| 계약 `phone: an approved phone reads and is limited ...` | `accounts-api.contract.test.ts` 302행, `[undefined, undefined]` | 같음 |

계약 시험은 `canRemove`에서 먼저 멈춰, 변경 전 소스의 삭제 요청까지 가지 않았습니다. 경로가 없다는 것은 위 두 단위 시험이 보입니다.
바뀐 단언 중 두 곳은 변경 전에도 통과합니다. `listing`의 `canRemove`(가짜 서비스가 준 줄을 그대로 전달)와, 폰이 못 쓰는 경로 목록에서 `remove`를 뺀 곳입니다.

## 4. 뮤테이션

`bun run heavy mutation --clean-env -- sh -c 'bun run test:mutation --base 8735b5c40'`, 11:10:32 - 11:13:39, 종료 코드 0.

- 먼저 `--list`로 커밋하지 않은 변경이 보이는 것을 확인했습니다. 뮤테이션 시험 파일 555개 중 3개를 골랐습니다.
- 모든 뮤테이션 시험이 대상 코드를 찾았습니다: 기준 줄 5286개 확인, 누락 0. 직접 물어본 파일 72개 중 못 읽은 것 0.

| 파일 | 시드 | 변이 | 살아남음 |
|---|---|---|---|
| `accounts-api.test.ts` | 1520207375 | 141 | 0 |
| `accounts-change-notice.test.ts` | 1468329949 | 17 | 0 |
| `accounts-service.test.ts` | 1840270936 | 252 | 0 |

- 바뀐 줄의 변이 6개가 모두 만들어졌고 잡혔습니다: `api.ts` 188행 1개, `service.ts` 163행 2개, 169행 2개, 756행 1개.
- `accountCanRemove`는 감시 영역에 없었습니다. `accounts-service.guards.ts`의 `view` 영역에 추가했습니다.
- 변이 4개는 30초 한도로 잡힌 것으로 셌습니다(`service.ts` 296행 2개, 504행, 579행). 모두 이번에 바꾸지 않은 줄입니다.
- 기록: `.omo/evidence/mutation/`의 `2026-12-30T021037.627Z-mutation-select.json`, `web-onboarding-login-task-4-seed1520207375.json`,
  `web-onboarding-login-task-16-seed1468329949.json`, `web-onboarding-login-task-2-seed1840270936.json`
