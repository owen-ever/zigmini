# 버그 606과 537: 테스트 환경 변수와 임시 폴더 (작업 b4c3e1ea, tests 레인)

- 실행: 2026-12-26 KST, 맥, Bun 1.4.2. 기준은 dev `2cf61d5c9`입니다.
- 커밋, push, 머지는 하지 않았습니다. 바꾼 파일은 작업트리에 그대로 있습니다.
- 운영 게이트웨이, 운영 DB, launchd는 쓰지 않았습니다. 유료 모델도 부르지 않았습니다.
- 원본 출력은 [`tests/`](tests/)에 있습니다.

## 1. 바꾼 것과 이유

### 606: 작업 세션의 변수가 테스트로 새는 문제

| 파일 | 바꾼 것 | 이유 |
| --- | --- | --- |
| `test/fixtures/production-env.ts` | 지울 이름의 목록을 없앴습니다. 이제 남길 이름의 목록(`TEST_INPUTS`)이 있습니다. `cleanEnv`가 남기는 변수와 이 목록만 남습니다. | 지울 이름의 목록은 새 변수가 생길 때마다 샙니다. |
| `test/preload.ts` | 테스트 파일을 읽기 전에 `process.env`를 한 번 정리합니다(`cleanTestProcess`). | `process.env`로 띄우는 모든 자식도 깨끗해집니다. |
| `test/contract/harness.ts` | 이 파일을 읽을 때도 같은 정리를 합니다. | 화면 확인 스크립트는 preload 없이 이 파일로 엔진을 띄웁니다. |
| `test/fixtures/inbox-server.ts` | 게이트웨이에 넘길 환경을 만드는 함수가 받은 환경을 같은 목록으로 정리합니다. | 단위 테스트가 이 함수에 정리하지 않은 환경을 직접 넣어 확인합니다. |
| `AGENTS.md` | dev 머지 전 검사 명령을 `bun run heavy test --clean-env -- bun run test:all`로 고쳤습니다. 이 명령이 나오는 곳은 한 곳입니다. | `docs/operator.md`, `docs/operator.ko.md`와 같은 명령입니다. |

- 함수 이름 `withoutProductionInstall`은 그대로입니다. 그래서 `scripts/`의 `test-split.ts`, `mutation-run.ts`, `mutation-select.ts`, `windows-tests.ts`는 고치지 않았는데도 같은 정리를 받습니다.
- `src/`는 고치지 않았습니다. `cleanEnv`는 이미 export되어 있습니다.
- 테스트가 띄운 자식은 받은 변수를 모두 받습니다. 그 환경은 깨끗한 프로세스에서 나왔고, 나머지는 테스트가 일부러 넣은 것입니다. 구별은 `guardSpawn`이 모든 자식에게 이미 주는 `ZGW_TAILSCALE_ROOT`로 합니다. 새 변수는 만들지 않았습니다.
- `ZIGMINI_HOME`과 `ZGW_HOME`은 설치된 게이트웨이의 홈이 아닐 때만 남습니다. 격리된 홈을 지우면 테스트가 진짜 홈을 보게 됩니다.
- 이제 깨끗한 환경에는 git 보안 검사의 변수도 없습니다. 테스트는 임시 저장소에만 커밋합니다. 전에도 `test:all`은 이 변수를 지웠습니다. `bun test <파일>`을 직접 돌릴 때만 남아 있었습니다.

다른 방법과 견준 결과입니다.

| 방법 | 고르지 않은 이유 |
| --- | --- |
| 지울 목록에 `ZGW_LAN_PORT` 등을 더하기 | 다음 변수에서 또 생깁니다. 버그 306, 309, 756, 606이 모두 이 종류입니다. |
| 계약 테스트의 harness에서만 정리하기 | 실패한 두 테스트는 harness를 거치지 않고 `process.env`를 게이트웨이에 넘깁니다. |
| 자식을 띄울 때마다 정리하기 | 테스트가 일부러 넣은 변수와 새어 들어온 변수를 구별할 수 없습니다. |
| 문서의 명령만 고치기 | `bun test <파일>`을 직접 돌리는 사람은 계속 겪습니다. |

### 537: 남는 임시 폴더

- `test/unit/update-text.test.ts`: 폴더 두 개를 하나로 줄이고 `finally`에서 지웁니다.
- `engine-image-replay.guards.ts`, `engine-phantom-attach.guards.ts`, `engine-question-capability.guards.ts`: 폴더를 만든 함수가 `finally`에서 지웁니다. 모듈은 이미 메모리에 있습니다. 나중에 폴더를 읽는 코드는 없습니다. 같은 파일을 쓰는 뮤테이션 세 개도 통과했습니다.

## 2. 전과 후

| 확인한 것 | 고치기 전 | 고친 뒤 | 원본 |
| --- | --- | --- | --- |
| 새 테스트 두 파일(`session-env`, `temp-folders-left`의 직접 실행) | 4개 실패 | 4개 통과 | `01`, `02` |
| `accounts-attention-gateway`, `accounts-partial-block`(`--clean-env` 없음, 앱 포트는 이미 쓰는 포트) | 두 파일 모두 실패 | 3개 통과 | `01`, `02` |
| `attachment-api.test.ts`(같은 실행) | 통과 | 통과 | `01`, `02` |
| 직접 돌린 뒤 남은 폴더(update-text, image-replay, phantom-attach, question-capability) | 2, 5, 5, 7개 | 0, 0, 0, 0개 | `01`, `02` |
| 단위 테스트 전체(`--clean-env`) | 9,222개 통과, 건너뜀 12 (dev `8e405f88b`의 기록. 그 뒤로 문서만 바뀜) | 파일 517개, 9,236개 통과, 1개 실패, 건너뜀 12. 실패한 하나는 고친 뒤 통과했습니다(`02`). 합하면 9,222 + 15 = 9,237개입니다. | `05` |
| 계약 테스트 10개 파일(`--clean-env`, 엔진을 `ZGW_OMO_BIN`으로 줌) | 22개 통과, 건너뜀 0 | 22개 통과, 건너뜀 0 | `06` |
| 같은 10개 파일, `--clean-env` 없음(세션 변수 40개가 있는 셸) | 돌리지 않음 | 22개 통과, 건너뜀 0 | `07` |
| 테스트가 자기 파일을 다시 띄우는 계약 테스트 2개 파일, `--clean-env` 없음 | 돌리지 않음 | 통과(안쪽 테스트 4개와 3개) | `09` |
| 타입 검사 | - | 통과 | `02` |

단위 테스트 전체에서 실패한 하나는 `attachment-live-q03-env.test.ts`입니다. 옛 목록에 맞춘 기대값이었습니다. `inbox-server.ts`와 이 테스트를 고친 뒤 이 파일과 관련 파일만 다시 돌렸습니다. 단위 테스트 전체는 다시 돌리지 않았습니다.

명령은 각 원본 파일의 첫 줄에 있습니다. 실행 묶음의 내용은 [`tests/scripts/`](tests/scripts/)에 있습니다. 고치기 전의 실행은 기준 커밋의 사본에서 했습니다.

세션 변수의 이름은 [`tests/03-session-variable-names.txt`](tests/03-session-variable-names.txt)에 있습니다. 값은 적지 않았습니다.

- 이 세션에는 zigmini 6개, 엔진 34개, git 6개가 있습니다. launchd(`XPC_*`)는 없습니다.
- 고치기 전에는 46개 모두 테스트의 자식에 들어갔습니다. 지금은 하나도 들어가지 않습니다.

## 3. 더한 테스트

단위 테스트 15개를 더했습니다. 그 가운데 10개(67%)를 뮤테이션으로 감시합니다.

| 파일 | 수 | 뮤테이션 감시 | 보는 것 |
| --- | --- | --- | --- |
| `test/unit/session-env.test.ts` | 2 | 0 | 자식 `bun test`와 harness를 읽는 스크립트가 세션의 변수를 받지 않고, 테스트 입력은 받는지. 아무도 적지 않은 이름 두 개와 이미 쓰는 포트를 줍니다. |
| `test/unit/production-env.test.ts`(`.guards.ts`) | 5 | 4 | 남길 변수의 규칙. 나머지 하나는 목록에서 빠진 입력을 찾아 이름을 알려 줍니다. |
| `test/unit/temp-folders-left.test.ts`(`.guards.ts`) | 8 | 6 | `load()` 세 개의 성공과 실패. 나머지 둘은 네 파일을 직접 돌려 통과한 실행과 실패한 실행 뒤에 폴더가 없는지 봅니다. |

- 직접 돌리는 테스트는 남은 폴더를 하나도 봐주지 않습니다. Bun이나 엔진이 따로 만드는 폴더는 네 파일에서 나오지 않았습니다. 두 테스트는 함께 0.3초 안에 끝납니다.
- 뮤테이션 파일은 `test/mutation/production-env.test.ts`와 `test/mutation/temp-folders-left.test.ts`입니다.
- 옛 목록에 맞춘 기대값 네 곳을 고쳤습니다: `gateway-url.test.ts`, `bridge-omo-pin.test.ts`, `windows-testbase.guards.ts`, `attachment-live-q03-env.test.ts`. 모두 전보다 더 많이 지우는 쪽입니다. 빼거나 건너뛴 테스트는 없습니다.

## 4. 뮤테이션

`bun run test:mutation`이 파일 8개를 골랐습니다. 파일마다 새 무작위 시드입니다. 원본은 `04`와 `08`입니다.

| 파일 | 시드 | 변이 | 생존 |
| --- | --- | --- | --- |
| `engine-image-replay` | 1483516968 | 3 | 0 |
| `engine-phantom-attach` | 623610192 | 10 | 0 |
| `engine-question-capability` | 1563383502 | 10 | 0 |
| `harness-mcp-isolation` | 1046229487 | 4 | 0 |
| `harness-stop` | 1197422481 | 4 | 0 |
| `production-env`(새 파일) | 335446960 | 10 | 0 |
| `windows-testbase` | 1681200352 | 16 | 0 |
| `temp-folders-left`(새 파일), 첫 실행 | 1095751160 | 9 | **3** |
| `temp-folders-left`, 고친 뒤 | 1331306850 | 6 | 0 |

- 첫 실행의 생존 3개는 모두 `rmSync`의 `force: true`를 `false`로 바꾼 것입니다. 방금 만든 폴더를 지우는 자리라서 `force`는 하는 일이 없습니다. 예외 목록에 넣지 않고 그 옵션을 뺐습니다.
- 예외 목록(EQUIVALENT)에 넣은 변이는 없습니다.
- 기준 줄 확인: `bun scripts/mutation-run.ts --list`가 4,832개를 확인했고 못 찾은 것은 0개입니다.

## 5. 확인됨과 추정

확인됨:

- 두 계약 테스트의 실패 원인은 물려받은 `ZGW_LAN_PORT`입니다. 같은 조건에서 전에는 실패하고 뒤에는 통과합니다.
- 606번의 첫 사례(`SENPI_RPC_INTERNAL_KEY_STDIN=1`이면 `attachment-api`가 실패)는 지금 기준에서 다시 생기지 않았습니다. 고치기 전 코드에서도 통과했습니다. 그래서 이 파일로는 전과 후의 차이를 보일 수 없습니다. 이 변수가 전에는 테스트에 들어가고 지금은 들어가지 않는 것은 새 테스트로 확인했습니다.

추정:

- 첫 사례가 사라진 까닭은 그 뒤에 엔진이 5.1.188로 바뀌었기 때문으로 보입니다. 확인하지 않았습니다.

## 6. 확인하지 못한 것

- 윈도우에서는 돌리지 않았습니다. 이름의 대소문자 처리는 코드로만 보았습니다.
- `test:all` 전체, 계약 테스트 전체, `test:parked`, `test:engine-source`는 돌리지 않았습니다. `test:parked`에는 테스트가 자기 파일을 다시 띄우는 파일이 있습니다. 그 가운데 두 개만 돌렸습니다.
- 옛 엔진과 새 엔진을 주는 계약 테스트(`ZGW_STORE_OLD_ENGINE`)는 돌리지 않았습니다. 이 입력이 들어가는지만 새 테스트로 확인했습니다.
- 사람이 손으로 시작하는 화면 확인 스크립트는 하나하나 돌리지 않았습니다.
- `update-text.test.ts`의 정리 코드는 테스트 본문이라 저장소의 변이 방식으로 바꿀 수 없습니다. 파일을 직접 돌리는 테스트가 대신 봅니다. 뮤테이션 감시로 세지 않았습니다.

## 7. 새로 찾은 문제

- 주 체크아웃 `~/Developer/zigmini-gateway` 안에 이름이 `~`인 폴더가 있습니다. 2026-10-21부터 11-30 사이에 다른 작업들이 만들었고 증거 문서가 들어 있습니다. 경로의 `~`를 홈으로 바꾸지 않은 도구가 만든 것으로 보입니다(추정). 이 레인이 만든 것이 아니어서 건드리지 않았습니다. 지울 때 따옴표 없이 `~`를 쓰면 진짜 홈 폴더를 가리킵니다.

## 8. 정리

- 이 레인이 띄운 프로세스는 남지 않았습니다. launchd 작업은 만들지 않았습니다.
- 이 레인이 만든 임시 폴더 하나(기준 커밋의 사본 포함)를 지웠습니다. 사본 안의 대화 기록과 사용량 파일은 저장소에 커밋된 파일의 복사본이었습니다. 원본은 저장소에 있습니다.
- `$TMPDIR`에 `senpi-*` 폴더가 여러 개 있습니다. 엔진이 만드는 폴더입니다. 같은 시간에 다른 레인도 엔진을 띄워서 누구 것인지 알 수 없습니다. 그래서 지우지 않았습니다.
- 디스크 여유는 134~138GiB, fseventsd 메모리는 12~18MB였습니다.
- 뮤테이션 기록은 저장소의 방식대로 `.omo/evidence/mutation/`에 있습니다. 첫 실행의 생존 기록도 남겼습니다.

## 9. 제안하는 문장

CHANGELOG:

> - 테스트가 작업 세션의 환경 변수를 받지 않습니다(버그 606). 전에는 지울 변수의 목록이 있어서 새 변수가 생길 때마다 샜습니다. 이제 남길 변수의 목록(`test/fixtures/production-env.ts`의 `TEST_INPUTS`)만 통과합니다. 운영 게이트웨이의 앱 포트를 물려받은 계약 테스트가 `EADDRINUSE`로 실패하던 문제가 없어집니다. 테스트에 새 입력 변수를 만들면 이 목록에 넣어야 합니다. 빠뜨리면 단위 테스트가 이름을 알려 줍니다. 제품의 동작은 바뀌지 않습니다.
> - 테스트 파일 네 개를 직접 돌려도 임시 폴더가 남지 않습니다(버그 537의 새 경로 네 개). 폴더를 만든 함수가 지웁니다. 제품의 동작은 바뀌지 않습니다.
> - `AGENTS.md`의 dev 머지 전 검사 명령에 `--clean-env`를 넣어 운영 문서와 맞췄습니다.

운영 문서(`docs/operator.ko.md`, `--clean-env` 설명 뒤):

> `--clean-env` 없이 돌려도 테스트는 세션의 변수를 받지 않습니다(버그 606). 테스트에 값을 주는 변수는 `test/fixtures/production-env.ts`의 `TEST_INPUTS`에 적습니다.

운영 문서(`docs/operator.md`, 같은 자리):

> Tests do not get the variables of your session even without `--clean-env` (bug 606). A variable that gives a test a value must be listed in `TEST_INPUTS` in `test/fixtures/production-env.ts`.
