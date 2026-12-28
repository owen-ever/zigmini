# 엔진 갈래 보고: 버그 836 (따옴표로 묶은 긴 한국어 글을 엔진이 거절함)

2026-12-26 KST. 작업트리 `~/Developer/zigmini-gateway-wt/lane-engine-85c26181`, 브랜치 `fix/lane-engine-836-85c26181`, 기준 커밋 `6d8b9190b`. 커밋, push, 업로드는 하지 않았습니다.

결과: 버그 836을 고쳤고 엔진 `0.0.1-beta`(revision 2)를 다시 빌드해 고정했습니다.

- 새 엔진 파일 sha256: `ff94bf8b18d9fae7b7aca608d0f2afb49db4ef0aa34f3979c3581e641fc69a1c`
- 크기: 39,469,629바이트

## 1. 바꾼 것

| 파일 | 바꾼 것과 까닭 |
| --- | --- |
| `host/omo-check/source/senpi/text-is-no-path.patch` | `isImpossibleName()`이 이름을 반씩 줄이지 않고, 너무 긴 가장 짧은 앞부분을 이진 탐색으로 찾습니다. 그 길이 하나로 판정합니다. 가장 짧은 앞부분이 경로 전체의 한도까지 여유를 가장 많이 남기므로, 이것으로 증명하지 못하면 다른 앞부분으로도 못 합니다. 증명하지 못한 것은 전처럼 거절합니다. |
| `host/omo-check/patches/omo-5.1.188-gateway-port.manifest.json` | 새 파일의 sha256과 크기. 버전, revision, 주소는 그대로입니다. |
| `host/omo-check/source/README.md` | 패치 표의 `text-is-no-path` 행에 버그 836을 더했습니다. |
| `test/engine-source/text-is-no-path.guards.ts` | 수정이 있어야 통과하는 감시 시험 6개, 계속 거절해야 하는 것의 감시 시험 2개, 뮤테이션 영역 2곳과 연산자 1개(`wrong-half`). 아래쪽 경계의 걸음은 이미 있던 `half-kept`가 바꿉니다. |
| `test/contract/text-is-no-path.contract.test.ts` (새 파일) | 묶은 엔진과 가짜 모델로 도구를 실제로 부르는 시험 4개. 약 5.5초 걸립니다. |

옛 sha256을 고정한 곳은 매니페스트 하나였습니다. 옛 값이 남은 곳은 `docs/patch-notes-next.md`와 지난 작업의 증거이고, 문서는 부모 작업의 몫이라 고치지 않았습니다.

## 2. 고치기 전과 후 (확인됨)

엔진 소스:

```sh
bun run heavy omo-check --clean-env -- bun test ./test/engine-source/text-is-no-path.test.ts
```

- 전: 40개 통과, 6개 실패. 실패한 것은 새 시험 6개이고 모두 `ENAMETOOLONG` 거절입니다([red.txt](engine/red.txt)).
- 후: 46개 통과, 실패 0([green.txt](engine/green.txt)). 기존의 "거절해야 하는 것은 계속 거절한다" 시험도 모두 통과합니다.

묶은 엔진. 설치기로 설치한 두 파일에 같은 시험을 돌렸습니다. 이전 엔진은 `ZGW_OMO_BIN`으로 지정했습니다.

```sh
bun run heavy test --clean-env -- bun test ./test/contract/text-is-no-path.contract.test.ts
```

| 부른 것 | 이전 파일 `47db5ff7` | 새 파일 `ff94bf8b` |
| --- | --- | --- |
| `bash`, 첫 `/` 앞의 한글 313자 | 실행 | 실행 |
| 314, 317, 400, 511자 | **거절 4** | 실행 4 |
| 512자 | 실행 | 실행 |
| 테스트 파일 31, 35, 63개를 따옴표에 넣은 명령 | 실행 3 | 실행 3 |
| 한글 400자를 따옴표에 넣은 `zgw_work_report` | **거절** | 도구까지 감 |
| 옮긴 폴더의 경로 8개(짧은 것, 한글 400자, 이름 2,000개, 홈 경로와 링크) | 링크 뒤 한글 400자에서 새 위치를 알리지 못함(여기서 시험이 멈춤) | 8개 모두 새 위치를 알리며 거절 |

- 앞 경계 313/314자는 시험 폴더의 길이에서 계산한 값입니다. 버그 기록의 316/317자는 그 작업 폴더의 값입니다.
- 작업 2da34a52의 명령은 원문이 아니라 같은 모양(파일 개수)으로 만들었습니다. 버그 813의 수정으로 이전 파일에서도 이미 실행되던 것입니다.
- 작업 보고 시험은 게이트웨이 없이 돌아서, 도구가 자기 오류 `report_command_not_received`를 내는 것으로 "도구까지 갔음"을 확인합니다.
- 출력: [bundled-before.txt](engine/bundled-before.txt), [bundled-after.txt](engine/bundled-after.txt)

## 3. 빌드와 내용 비교 (확인됨)

- 빌드 직전(19:03:07 KST)에 npm 목록에 `0.0.1-beta`가 없었고 GitHub 릴리스 페이지는 404였습니다.
- Bun 1.5.0은 공식 릴리스 파일이며 sha256이 `SHASUMS256.txt`와 같습니다. Node는 25.5.0입니다([build.txt](engine/build.txt)).
- 새 파일은 공용 캐시 `zgw-engine-artifact/<sha256>.tar.gz`에 있습니다. 이전 파일들은 그대로 두었습니다.
- 두 엔진 파일의 내용 비교([compare.txt](engine/compare.txt)): 7,273개 가운데 7,238개는 바이트까지 같고 31개는 해시와 거기서 나온 이름만 다릅니다. 나머지 4개는 아래와 같습니다.
  - 코드 묶음 2개(`chunk-*.js`, `session-worker.js`): `isImpossibleName()` 하나만 다릅니다.
  - `engine.json`의 묶음 크기, `runtime-manifest.json`의 `buildId`.

## 4. 시험과 뮤테이션

모두 맥에서 돌렸습니다.

| 검사 | 결과 |
| --- | --- |
| 뮤테이션, 새 무작위 시드 1842406367 | 4/4 잡음 |
| 뮤테이션 전체(`ZGW_MUTATION_SLICE=1/1`), 시드 1364678542 | 35/35 잡음, 생존 0. 1개는 60초 한도로 판정했고, 이번에 바꾼 줄이 아닙니다 |
| 뮤테이션 기준 줄(`mutation-run.ts --list`) | 4,811개, 빠진 것 0 |
| 단위 시험 `engine-*`, `contract-engine`, `cli-doctor` | 804개 통과, 실패 0 |
| `bun run typecheck` | 통과 |
| 고친 엔진 파일의 `bun fmt --check`, `bun lint` (Bun 1.5.0) | 통과 |

- 새 시험 12개 가운데 8개가 뮤테이션으로 감시됩니다(67%). 이진 탐색 줄의 변이는 모두 잡혔습니다. 제외한 동등 변이는 없습니다.
- 탐색 구간의 시작 값 두 줄(`low = 0`, `high = name.length`)은 뮤테이션 영역에 없습니다. 이 줄을 바꾸는 연산자가 없습니다.
- "앞부분이 길어지면 너무 길다는 답이 뒤집히지 않는다"는 전제를 이 맥의 파일 시스템에서 한 글자씩 늘려 확인했습니다. 한글, 자모, 결합 문자, 이모지, 배정되지 않은 문자에서 모두 맞았습니다.
- 이름 16,000자의 조회 수는 60번 미만이어야 한다고 시험이 정합니다.
- 뮤테이션을 돌린 뒤 감시 파일의 `proving` 함수에 `export`만 붙였습니다. 이후 형 검사와 계약 시험이 그 파일을 읽고 통과했습니다.

## 5. 확인하지 못한 것

- `bun run test:engine-source` 전체, `test:all`, `test:parked`는 돌리지 않았습니다. 저장소 규칙상 엔진 패치를 바꾼 브랜치는 dev 머지 전에 `test:engine-source`와 `test:parked`를 통과해야 합니다. 이 패치는 senpi 목록의 마지막이라 다른 패치의 소스는 바뀌지 않습니다.
- 윈도우와 리눅스에서는 돌리지 않았습니다.
- 엔진 원본의 `moved-path` 시험(vitest)은 다시 돌리지 않았습니다.
- `zigmini scan`은 돌리지 않았습니다. 증거 파일에서 홈 절대경로, 사용자 이름, 임시 폴더의 식별자를 찾는 검색만 했고 0건입니다.

## 6. 새로 찾은 문제

없습니다. 작업 폴더가 아주 길어 남은 길이가 모자라면 한국어 글을 계속 거절합니다. 알려진 한계이며 시험으로 고정했습니다.

문서 제안(CHANGELOG `Unreleased`): "따옴표로 묶은 300~500자쯤의 한국어·일본어·중국어 글이 든 도구 호출을 엔진이 더는 거절하지 않습니다(버그 836). 이름이 너무 긴지 볼 때 반씩 줄여 보던 것을 이진 탐색으로 바꿨습니다. 옮긴 폴더의 경로는 전처럼 새 위치를 알리며 거절합니다. 엔진 `0.0.1-beta`를 공개 전에 다시 빌드했습니다."

## 7. 정리

- 지운 것: 엔진 체크아웃과 빌드 결과, Bun 1.5.0, 시험이 남긴 엔진 소스 사본 6개, `--list`가 만든 선택 기록 1개. 지우기 전에 대화 기록과 토큰 사용량 기록을 찾았고 없었습니다.
- 남긴 것: 공용 캐시의 새 엔진 파일과 그것을 설치한 계약 시험용 엔진(`zgw-contract-engine/5.1.188-ab02782724346bb0`).
- 제가 띄운 프로세스는 남아 있지 않습니다. 임시 폴더의 `zgw-contract-*` 2개(12월 18일, 22일)와 `zgw-mutant-*`는 제 것이 아니라서 두었습니다.
