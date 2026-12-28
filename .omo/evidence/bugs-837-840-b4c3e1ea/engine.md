# 엔진 갈래 보고: 버그 839 (번호가 같고 내용이 다른 엔진 파일은 업데이트가 받지 않음)

2026-12-26 KST. 작업트리 `~/Developer/zigmini-gateway-wt/lane-engine-b4c3e1ea`, 브랜치 `fix/lane-engine-b4c3e1ea`, 기준 커밋 `2cf61d5c9`. 커밋, push, 업로드는 하지 않았습니다.

결과: 엔진을 `0.0.2-beta`(revision 3)로 다시 빌드해 고정했습니다. dev에 있는 엔진의 번호를 내용이 다른 엔진이 다시 쓰면 실패하는 테스트를 넣었습니다.

- 새 엔진 파일 sha256: `e3ee04b544602013b452184730d883cc616a3a1d0c790620484f0ff65a596730`
- 크기: 39,475,751바이트
- 공용 캐시 `zgw-engine-artifact/<sha256>.tar.gz`에 넣었습니다. 옛 파일 15개는 그대로입니다.

## 1. 바꾼 것

| 파일 | 바꾼 것과 까닭 |
| --- | --- |
| `host/omo-check/patches/omo-5.1.188-gateway-port.manifest.json` | 버전, revision, sha256, 크기, 주소 두 개를 새 엔진으로 바꿨습니다. |
| `test/fixtures/engine-number.ts` (새 파일) | `reusedNumbers()`가 두 상태의 매니페스트를 견줍니다. 나머지 함수는 git과 작업트리에서 매니페스트를 읽습니다. |
| `test/unit/engine-revision.test.ts`, `engine-revision.guards.ts`, `test/mutation/engine-revision.test.ts` | 새 테스트와 감시 시험. `REVISIONS`에 3번을 더했습니다. 발행판 테스트는 이제 고정한 엔진을 보고, `0.0.1-beta` 설치가 새 엔진을 받는 것도 봅니다. |
| `host/omo-check/source/README.md` | 번호 규칙과 테스트 이름을 적고, `0.0.1-beta`를 첫 엔진이라고 한 문장을 고쳤습니다. |
| `host/omo-check/patches/README.md` | 버그 809의 수정이 처음 나가는 엔진을 `0.0.2-beta`로 고쳤습니다. |
| **범위 밖** `host/omo-check/source/build.ts`, `inputs.json`, `test/unit/engine-build.guards.ts` | 빌드가 막혀서 고쳤습니다(3절). |
| **범위 밖** `test/contract/engine-handoff-chain.contract.test.ts` | 옛 엔진이 `0.0.1-beta`이면 틀린 기대값을 고쳤습니다(4절). |

엔진 패치(`series.json`, `senpi/*.patch`, `omo/*.patch`)는 바꾸지 않았습니다. 두 엔진 파일에 적힌 패치 83개의 목록과 해시, 소스 커밋, 도구 버전이 같습니다.

### 새 테스트가 하는 일

- 기준은 HEAD와 `origin/dev`의 merge base에 있는 매니페스트입니다. `origin/dev`가 없으면 HEAD입니다.
- 버전이 같은데 sha256이 다르면 실패합니다. 같은 OMO 버전에서 revision이 같은데 버전이나 sha256이 다르면 실패합니다. 실패 글은 버전과 revision을 올리고 다시 빌드하라고 말합니다.
- 파일 이름과 관계없이 모든 매니페스트를 견줍니다. 그래서 새 매니페스트가 옛 번호를 써도 잡습니다.
- 새 번호가 dev에 들어가기 전에는 브랜치에서 여러 번 빌드해도 됩니다.
- git이 답하지 못하면 통과하지 않고 오류를 냅니다.
- CI는 커밋 하나만 받으므로 `origin/dev`가 없습니다. 그때는 HEAD와 견주어 통과합니다. 그래서 CI에서는 이미 커밋한 번호 재사용을 잡지 못합니다. 이 검사는 로컬 전체 시험이 맡습니다.

## 2. 고치기 전과 후 (확인됨)

```sh
bun test ./test/unit/engine-revision.test.ts
```

| 상태 | 결과 |
| --- | --- |
| 옛 기록: HEAD `837fc98ac`, `origin/dev` `c25676d6e`인 복제본 | 새 테스트가 **실패**. `47db5ff7`과 `ff94bf8b`가 같은 번호라고 보고합니다([red-history.txt](engine/red-history.txt)) |
| 새 파일을 옛 번호(`0.0.1-beta`, revision 2)로 고정 | 새 테스트가 **실패**([red-samenumber.txt](engine/red-samenumber.txt)) |
| 고치지 않은 트리 | 고정한 엔진을 보는 테스트가 **실패**([red-tree.txt](engine/red-tree.txt)) |
| `0.0.2-beta`, revision 3으로 고정 | 17개 통과([green-revision.txt](engine/green-revision.txt)) |

`red-tree.txt`의 다른 실패 하나는 제가 쓴 감시 시험의 실수였습니다. 같은 내용의 커밋 두 개를 1초 안에 만들면 해시가 같아집니다. 내용을 다르게 해서 고쳤습니다.

## 3. 빌드와 내용 비교 (확인됨)

- 빌드 직전에 npm 목록은 `0.0.0-stage`, `0.0.0`, `5.1.188-zgw.1`뿐이었습니다. `0.0.2-beta`의 GitHub 릴리스는 404였습니다.
- Bun 1.5.0은 공식 릴리스 파일이고 sha256이 `SHASUMS256.txt`와 같습니다. Node는 앞 빌드와 같은 25.5.0입니다([build.txt](engine/build.txt)).

```sh
bun run heavy build --clean-env -- bun host/omo-check/source/build.ts --version 0.0.2-beta --out <폴더> --node <node 25.5.0> --npm <npm> --bun <bun 1.5.0>
```

**첫 빌드는 버렸습니다.** `bun.lock`의 `fast-deep-equal`이 3.1.3에서 3.1.5로 바뀌어 있었습니다([compare-rejected.txt](engine/compare-rejected.txt)).

- 원인: 빌드의 `lock` 단계가 그때 npm에 있는 가장 새 버전을 받았습니다. 3.1.5는 2026-12-26 19:15 KST에 나왔고, 앞 엔진은 19:08에 빌드했습니다.
- 3.1.5의 코드를 3.1.3과 견주어 읽었습니다. 설치 스크립트가 없고, 원래 저장소의 출처 증명이 있고, `valueOf`와 `toString`이 함수인지 보는 작은 수정입니다. 위험한 코드는 보이지 않았습니다. 하지만 "코드 차이 없음"이라는 조건에 어긋납니다.
- 고친 방법: `inputs.json`에 날짜 `packagesUntil`(2026-12-26T10:00:00Z)을 두고, `lock` 단계가 그 뒤에 나온 패키지를 받지 않게 했습니다. 이 날짜로 풀면 앞 엔진과 같은 버전들이 나옵니다. 감시 시험은 고치기 전에 실패했습니다([red-lock.txt](engine/red-lock.txt)).

두 번째 빌드와 `ff94bf8b`의 비교([compare.txt](engine/compare.txt)). 안에 든 패키지까지 풀어서 견주었습니다.

| 파일 7,273개 | 수 |
| --- | --- |
| 바이트까지 같음(코드 파일 전부) | 7,251 |
| 버전 이름과 해시만 다름(`package.json`, `ZIGMINI-MODIFIED.md`, `bun.lock`) | 21 |
| 그 밖에 안쪽 패키지 5개의 크기 숫자가 다름(`engine.json`) | 1 |

옛 해시 하나는 어디서나 새 해시 하나로만 바뀌었습니다. 비교 방법은 `47db5ff7`과 `ff94bf8b`로 먼저 확인했고, 알려진 버그 836의 코드 차이를 찾아냈습니다.

저장소의 설치기로 임시 홈에 설치했습니다. 엔진은 `omo 5.1.188-zigmini.0.0.2-beta (engine: senpi 2026.12.23-4.zigmini.0.0.2-beta)`라고 답합니다([install.txt](engine/install.txt)).

## 4. 시험과 뮤테이션

| 검사 | 결과 |
| --- | --- |
| 단위 시험 `engine-*`, `contract-engine`, `cli-doctor` (29개 파일) | 810개 통과, 실패 0([unit.txt](engine/unit.txt)) |
| 문서 시험 `doc-links`, `doc-tests` (새 파일을 git에 넣은 것으로 침) | 10개 통과, 실패 0 |
| `bun run typecheck` | 통과 |
| 뮤테이션 `engine-revision`, 시드 1783457266과 516175202 | 두 번 모두 44/44 잡음, 생존 0 |
| 뮤테이션 `engine-build` 전체, 시드 2097777900 | 143/143 잡음, 생존 0 |
| 뮤테이션 기준 줄(`mutation-run.ts --list`) | 4,831개, 빠진 것 0. 바뀐 줄을 감시하는 파일은 위의 두 개뿐입니다 |
| 계약 시험 `text-is-no-path`, `engine-handoff-chain`. 옛 엔진 `47db5ff7`(`0.0.1-beta`), 새 엔진 `0.0.2-beta` | 6개 통과, 실패 0, 건너뜀 0([contract.txt](engine/contract.txt)) |
| 계약 시험 `engine-handoff-chain`. 옛 엔진 `5.1.79-zgw.24`, 새 엔진 `0.0.2-beta` | 2개 통과, 실패 0([contract-from-5.1.79.txt](engine/contract-from-5.1.79.txt)) |

```sh
bun run heavy omo-check --clean-env -- env ZGW_STORE_OLD_ENGINE=<임시 홈>/omo/0.0.1-beta ZGW_STORE_NEW_ENGINE=<임시 홈>/omo/0.0.2-beta ZGW_OMO_BIN=<임시 홈>/omo/0.0.2-beta/node_modules/.bin/omo bun test ./test/contract/text-is-no-path.contract.test.ts ./test/contract/engine-handoff-chain.contract.test.ts
bun run heavy test --clean-env -- bun test ./test/unit/engine-*.test.ts ./test/unit/contract-engine.test.ts ./test/unit/cli-doctor.test.ts
bun run heavy mutation --clean-env -- env ZGW_MUTATION_COUNT=60 bun scripts/mutation-run.ts engine-revision
bun run heavy mutation --clean-env -- env ZGW_MUTATION_SLICE=1/1 ZGW_MUTATION_FILE_S=1800 bun scripts/mutation-run.ts engine-build
```

- 새 시험은 5개이고 4개가 뮤테이션으로 감시됩니다(80%). 제외한 동등 변이는 없습니다.
- 단위 시험의 첫 실행은 2개가 실패했습니다. 새 엔진의 시험용 설치를 아직 만들지 않아서였습니다. `bun test/fixtures/contract-engine.ts`를 돌린 뒤 통과했습니다([unit-first-run.txt](engine/unit-first-run.txt)).
- `engine-handoff-chain`의 첫 실행은 1개가 실패했습니다([contract-first-run.txt](engine/contract-first-run.txt)). 넘겨주기는 되었고 기대값이 틀렸습니다. 이 시험은 옛 엔진이 모두 5.1.79라고 보고 "턴을 끝낸 뒤 옮긴다"를 기대했습니다. `0.0.1-beta`는 고정한 엔진처럼 다음 단계에서 옮깁니다. 이제 엔진의 바탕 OMO 버전으로 기대값을 정합니다. 5.1.79의 기대값은 그대로입니다.

## 5. 확인하지 못한 것

- `test:all`, `test:engine-source`, `test:parked`는 돌리지 않았습니다. 저장소 규칙상 `host/omo-check/source/`를 바꾼 브랜치는 dev 머지 전에 `test:engine-source`를 통과해야 합니다. 패치는 바뀌지 않았습니다.
- 윈도우와 리눅스에서는 돌리지 않았습니다. 시험판이 설치된 실제 컴퓨터에서 업데이트해 보지 않았습니다. 엔진을 바꾼다는 판정(`engineChanged: true`)과 두 엔진 사이의 넘겨주기만 확인했습니다.
- `engine-store-*` 계약 시험은 돌리지 않았습니다.
- `zigmini scan`은 돌리지 않았습니다. 증거 파일에서 홈 경로와 사용자 이름만 찾았고 0건입니다.

## 6. 새로 찾은 문제

- 빌드가 npm의 그때 상태를 따라가던 문제(3절). 이 갈래에서 고쳤습니다. 버그 번호는 붙이지 않았습니다.
- 추정: 앞의 빌드들도 같은 방식이라 서로 다른 외부 패키지를 받았을 수 있습니다. `47db5ff7`과 `ff94bf8b`는 같았습니다. 더 오래된 파일은 견주지 않았습니다.
- 839의 방향 2(업데이트와 setup이 sha256을 견줌)는 하지 않았습니다. 지시대로 이 작업에 넣지 않았습니다.

## 7. 부모가 고칠 문서

`0.0.1-beta`를 발행할 엔진이나 첫 엔진으로 말하는 곳입니다.

- `docs/operator.md:420`, `docs/operator.ko.md:443`: 자체 버전이 `0.0.1-beta`부터라는 문장과 예로 든 이름.
- `docs/setup.md:268`, `docs/setup.ko.md:267`: "from `0.0.1-beta` on".
- `CHANGELOG.md`: 22, 56, 107, 111, 114, 160, 166, 168, 174, 175, 180, 182줄. 175줄은 올려야 할 파일을 말하므로 꼭 고쳐야 합니다. 171줄은 지난 시험의 기록이라 그대로 두는 것이 맞습니다.
- `docs/patch-notes-next.md`: 상태 줄 3106, 3215, 3223, 3260, 3286, 3384, 3399, 3410, 3464. 본문 3882, 3885, 5862, 5863, 5869. 839 항목 3962-3990.

제안 문장:

- CHANGELOG(영어): "Fix (bug 839): the engine is now `0.0.2-beta`. Why: `0.0.1-beta` was built four times before a release, and an update compares only the number, so a computer with a trial version kept its old engine while the update reported success. The code of the engine is the same as in the last build of `0.0.1-beta`, which is never published. Trial installations get the new engine with the next normal update. No step for users."
- CHANGELOG(영어): "Tests (bug 839): a test fails when an engine that is already in dev changes and keeps its version or revision. The engine build now takes no npm package published after the date in `inputs.json`, so two builds of one source hold the same packages. No change for users."
- CHANGELOG 175줄(영어): "For operators: the file of the engine `0.0.2-beta` isn't uploaded yet. It has to be on npm and in a GitHub release before the next version is published."
- 운영 문서(영어): "An engine zigmini builds has a semantic version of its own. The first published one is `0.0.2-beta`; `0.0.1-beta` exists only in trial installations. Every change of an engine that reached dev raises the number, before a release too."
- 운영 문서(한국어): "zigmini가 묶는 엔진에는 자체 시맨틱 버전이 있습니다. 처음 발행하는 버전은 `0.0.2-beta`이고, `0.0.1-beta`는 시험판 설치에만 있습니다. dev에 들어간 엔진을 바꾸면 발행 전에도 번호를 올립니다."

## 8. 정리

- 지운 것: 이 작업의 임시 폴더(빌드 결과, 버린 첫 엔진 파일, Bun 1.5.0, 임시 홈과 거기 설치한 엔진 2개, 옛 기록의 복제본), 단위 시험 두 번이 남긴 폴더 34개(버그 537의 `zgw-image-replay`, `zgw-phantom-attach`, `zgw-question-capability`). 지우기 전에 대화 기록과 토큰 사용량 기록을 찾았고 없었습니다.
- 남긴 것: 공용 캐시의 새 엔진 파일과, 시험용으로 설치한 엔진(`zgw-contract-engine/5.1.188-798b2c25da902c68`).
- launchd 작업은 만들지 않았습니다. 제가 띄운 프로세스는 남아 있지 않습니다.
- 운영 게이트웨이(8700, 8701)에는 요청을 보내지 않았습니다. 무거운 명령 전후에 디스크 여유는 133GiB 이상, fseventsd는 16MB 이하였습니다.
