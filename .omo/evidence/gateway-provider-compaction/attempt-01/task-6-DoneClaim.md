# Task 6 DoneClaim

승인된 task6의 패치 패키징, 독립 후보 빌드, 출처 검증과 원자 커밋을 완료했습니다.
task7이나 최종 검토, dev 통합의 완료를 주장하지 않습니다.

## 소스와 커밋

- 작업 트리: `~/Developer/zigmini-gateway-compaction-784504a7-package`
- 브랜치: `build/compaction-package`
- 입력 커밋: `643835c056576cb85180daaf069ef3e3f634d3e1`
- 입력 트리: `c2c4ba482a2290a62b217bcff281a4302e424f16`
- 검증된 소스 전용 트리: `5cd889e876a6b09dec69b31a076876344ebeb596`
- 원자 커밋: `51dd43f32c8e9bd4f226b57bf685df0504f94c7f`
- 최종 커밋 트리: `7c14388d058a5beed12e8524804388707f360842`
- 제목: `build(engine): package verified compaction patches`
- author와 committer: `owen-ever <215776236+owen-ever@users.noreply.github.com>`
- 커밋 파일: 21개. manifest, fixture와 검사, 출처·실패·변이·보안·정리 증거,
  patch README와 `CHANGELOG.md`의 `Unreleased`를 함께 넣었습니다.

소스 전용 트리는 입력 커밋을 읽은 작업 소유 alternate index에 12개 소스 경로만
stage해서 만들었습니다. task6 증거를 제외하므로 증거 자체의 해시를 참조하지 않습니다.
각 소스 파일 SHA와 집계 SHA는 `task-6-candidate.json`에 있습니다.
집계 SHA256은 `1a446d548f143e11135a6af075a704460a21e7ca7117c490687218100f4a6a52`입니다.

이 DoneClaim은 커밋 SHA와 완료된 정리를 기록하는 커밋 후 로컬 인계 문서입니다.
원자 커밋에 포함하지 않았습니다. 커밋 직후 추적 파일은 깨끗했습니다.
커밋을 amend하거나 다른 브랜치에 머지하지 않았습니다.

## 선행 조건과 전체 파일 출처

전체 승인 계획과 실행 delta, task4 DoneClaim과 독립 `confirmed` 판정을 읽었습니다.
계획 SHA256은
`418926aa92b9a1eed95f77714e4aa6db725c4849318b01de7a06377bbda7ad14`로 일치합니다.
command 3이 예약한 `5.1.35-zgw.6`만 사용했습니다.

읽기 전용 입력은 `/tmp/zgw-request-rules-d7b6cc2e/5.1.35`와
`/tmp/zgw-request-rules-d7b6cc2e/5.1.35-zgw.5`입니다.
사용 전에 기존 manifest의 36개 original/patched SHA를 전부 대조했습니다.
각 mismatch는 0입니다. 설치된 .4나 운영 홈을 입력으로 쓰지 않았습니다.

pristine의 완전한 파일에서 기존 다섯 패치와 네 압축 패치를 순서대로 적용했습니다.
기존 `applyPatch`를 사용했습니다. 모든 패치 SHA, 패치별 완전한 입력·출력 SHA,
61개 파일의 pristine/final SHA를 `task-6-candidate.json`에 기록했습니다.
그 출력으로 manifest를 만들었으며 sparse fixture 해시를 대신 넣지 않았습니다.
`test/fixtures/engine-compaction-package.hashes.json`도 같은 전체 파일 영수증을 보존합니다.
새 guard는 실제 아홉 패치 SHA와 그 영수증을 연결합니다.

추가한 패치 순서와 변경하지 않은 SHA256은 다음과 같습니다.

| 순서 | 패치 | SHA256 |
| --- | --- | --- |
| 6 | model | `9277d3d8bfb59a56f4c39e84cf68a66cb058309dfe0007fd3ff347858d38cdcd` |
| 7 | refusal | `a9e6ee6c0f49faf195995d988948d9455fb218a52a369c64ab082db704328dae` |
| 8 | preservation | `c1b0c9c41e9387bab3ec1224f2be080d59d9b0c05c231e05104691416a700b9e` |
| 9 | intent | `0a17c01c7333b41d13724611f378cd8a1793c118e4a7a67b91ad37f01605c679` |

task6은 이 네 패치나 기존 다섯 패치의 바이트를 수정하지 않았습니다.
manifest SHA256은
`0d5edba12fd9db942eff4d1b3dc7f0aee587e2c18447201efa25eae0dc60c949`입니다.

## 보존한 독립 후보

- 후보: `/tmp/zgw-compaction-task6-784504a7/omo/5.1.35-zgw.6`
- 실행파일: 후보 아래 `node_modules/.bin/omo`
- 실제 실행파일: 후보 아래 `node_modules/omo-ai/bin/omo.js`
- 실제 resolver가 고른 CLI: `node_modules/@code-yeongyu/senpi/dist/cli.js`
- 전체 후보 트리 SHA256:
  `bda5d536432ccecccdf5c44205932f70daf9685f4cfecd896cd2a0835c50510d`
- 전체 후보 파일: 28592개, 심볼릭 링크: 13개, 일반 파일 바이트: 459066951
- launcher 그래프: 1745 nodes, 5915 edges
- 그래프 SHA256:
  `9f1e259c4e6a2118dedca3c1f9a6729f627b1e5896aee3b5385e1279f9490df6`

pristine을 작업 소유 루트에 한 번 복사했습니다.
`src/engine/install.ts`의 기존 `buildPatched("5.1.35", explicitRoot)`를 한 번 호출했습니다.
build ID는 `5.1.35-zgw.6`이며 종료 코드는 0입니다.
완성 후보의 61개 manifest 최종 해시가 모두 일치했습니다.
실제 launcher의 `--version` 출력은
`omo 5.1.35 (engine: senpi 2026.10.16)`이며 종료 코드는 0입니다.

실제 후보 resolver를 호출해 bundled CLI가 아닌 위 unbundled CLI를 확인했습니다.
그래프는 launcher, CLI와 실제로 해석한 pi-ai/pi-agent-core 진입점의 상대 literal
import·worker 경로를 검사합니다. 다른 bare dependency는 external edge로 기록합니다.
이 방식의 범위와 해당 파일 SHA는 후보 JSON에 명시했습니다.
전체 후보 트리 식별 해시는 그 dependency 바이트도 포함합니다.
선언 파일과 의도적으로 import되지 않는 deterministic fallback 파일도 전체 manifest
해시 검사를 통과했습니다. fallback이 실행되었다고 주장하지 않습니다.

## .5 불변성과 설정 보존

전체 트리 식별은 상대 경로, 종류, 권한, 심볼릭 링크 대상과 모든 일반 파일 바이트를
정렬된 recursive JSON-lines로 묶어 SHA256을 계산합니다.
전후 값이 동일합니다.

| 읽기 전용 트리 | 전후 동일한 SHA256 |
| --- | --- |
| pristine | `18b5029557448ae35174344b52d5e289e9731c723a7f523b94b7ba90fb54b704` |
| .5 | `1bb5213395bf405ed9b6c8ffe54f357b3a50c464d647c831e6cc46d52a7f2efb` |

실제 .6의 metadata wrapper, extension request hook, Claude async payload 구성부와
auth-lane 전체 파일을 실제 .5와 직접 비교했습니다. 모두 같은 바이트입니다.
관련 함수별 경계·SHA·바이트 수는 후보 JSON의 `requestHooks`에 있습니다.
기존 응답 전용 규칙 검사는 정확히 한 번 주입, auxiliary/compaction 제외,
이력 미누적과 `snapshot: false`를 확인했습니다.

OMO `5.1.35`, Senpi `2026.10.16`, Claude SDK `0.3.296`, thread schema `7`을 보존했습니다.
gateway `0.8.0-beta.6`, Android `versionName` 같은 값과 `versionCode 25`도 보존했습니다.
후보의 세 package manifest는 pristine과 같은 SHA입니다.

## 명령과 결과

정확한 scrubbed 환경, wrapper와 명령은 `task-6-checks.json`에 있습니다.
긴 명령은 native monitor와 기존 heavy wrapper를 사용했습니다.
슬롯 대기는 실제 명령의 150초 또는 보안 검사의 600초 deadline 밖에 두었습니다.
mutation은 작업 소유 `ZGW_HEAVY_LOCK`을 사용했습니다.
보안 검사는 실제 HOME과 USER를 유지했습니다. 비공개 목록 값은 읽거나 복사하지 않았습니다.

| 명령 또는 관측 | 종료 코드 | 결과 |
| --- | --- | --- |
| 요청한 package/revision/install 검사와 영향받은 request-rules/phantom 검사 | 0 | 57 passed, 0 failed |
| `bun test test/unit/agent-request-rules.test.ts test/unit/engine-compaction-intent.test.ts` | 0 | 53 passed, 0 failed |
| 최종 patch-SHA 연결 뒤 package 검사 | 0 | 6 passed, 0 failed; 위 package 검사의 최종 입력 |
| `bun run typecheck` | 0 | 실제 `tsc --noEmit`; 최종 guard와 provenance helper 포함 |
| `bun scripts/mutation-run.ts engine-compaction-package` | 0 | 최종 seed 3360341402, 실제 코드 변이 8/8 검출 |
| `bun test test/unit/private-strings.test.ts` | 0 | 고정 tracked/all-ref/package/APK-source 검사 19 passed |
| 기존 `secret-scan.ts --pack ... --out ...` | 0 | 최초 출하 20개 파일, 발견 0건 |
| 같은 scanner의 최종 read-only `--pack task-6-shippable.txt` | 0 | 생성된 보안 보고서까지 21개 파일, 발견·skip 0건 |
| `git diff --cached --check`, `git diff --check HEAD^ HEAD` | 0 | 공백 오류 없음 |
| 요청한 author/title의 `git commit` | 0 | 위 21개 파일 원자 커밋 |

unit fixture는 기존 sparse .5 window와 최소 launcher/license만 만듭니다.
테스트마다 전체 패키지를 복사하거나 설치하지 않습니다.
실제 네 패치를 실제 설치기로 적용하고 original hash, 순서, final hash를 각각
fixture에서만 바꿨습니다. 세 경우 모두 거절했고 candidate/partial은 남지 않았습니다.
`task-6-mismatch.json`에 세 관측을 보존했습니다.

## Mutation과 실패 이력

새 테스트 7개 중 6개가 guard입니다. 비율은 85.71%입니다.
기존 mutation runner가 executable installer 코드를 실제로 변경했습니다.
original/final hash 검사 삭제, hash 비교·논리 반전, hash side 변경, patch 역순과
revision 초기화를 검사했습니다. passing control과 최대 8개 한도를 적용했습니다.

- 최초 fresh seed `2598681711`: 8/8 검출, control 172 ms.
- patch-SHA assertion이 추가된 최종 guard 입력의 fresh seed `3360341402`:
  8/8 검출, control 223 ms, kill 63-143 ms.
- survivors 0, timeout kills 0, 동등 변이 제외 0. 실패한 mutation seed는 없습니다.
- 각 child 10000 ms, test 120000 ms, runner와 outer runtime 각 150초 상한입니다.

첫 단위 검사에는 새 fixture의 경로 별칭 비교 결함으로 실패 1개가 있었습니다.
실제 executable identity 비교로 고친 뒤 같은 묶음이 통과했습니다.
첫 그래프 scanner는 shebang을 거절했습니다. 스캔 입력에서만 shebang을 제외했습니다.
50 KB에서 잘린 읽기 결과를 이용한 증거 편집도 한 번 거절되었습니다.
파일 변경은 없었고 누락 부분을 읽은 뒤 작은 exact hunk로 수정했습니다.
원래 실패와 수정 근거는 `task-6-verification.md`에 남겼습니다.

LSP는 잠긴 TypeScript 7.0.2에 tsserver.js가 없어 시작하지 못했습니다.
JSON biome도 설치되어 있지 않습니다. 새 의존성을 설치하지 않고 실제 tsc로 검사했습니다.
코드 검사에서 TODO, skip/only, 타입 억제나 untyped escape cast는 없었습니다.
가장 큰 변경 소스는 nonblank/noncomment 145행입니다.

## 정리와 한계

`task-6-cleanup.json`은 소유 임시 pristine, home, cache, tmp, mutation lock,
alternate index와 의존성 링크의 삭제 종료 코드 0을 기록합니다.
기존 의존성 링크의 대상은 수정하거나 지우지 않았습니다.
최종 작업 루트에는 `omo/5.1.35-zgw.6`만 남았습니다.
후보·mutation 소유 프로세스는 0이며 모든 monitor 명령이 종료했습니다.
마지막 출하 검사와 Git 명령도 종료했습니다. 디스크 여유는 전후 43 GiB입니다.

standalone 후보는 task7을 위해 보존했습니다.
운영 서비스, DB, credential, 설치 엔진과 current 링크를 변경하지 않았습니다.
provider 호출, UI, 실제 gateway/RPC 연속성, dev 통합, push와 release는 수행하지 않았습니다.
이 문서는 task7의 실제 동작 검사나 부모의 독립 task6 확인을 대신하지 않습니다.
패키징을 막는 production source bug는 발견하지 않았습니다.
