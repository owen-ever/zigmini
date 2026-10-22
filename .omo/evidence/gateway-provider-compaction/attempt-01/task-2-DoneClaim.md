# Task 2 DoneClaim

## 완료 범위와 커밋

승인된 작업 2를 완료했습니다. 원자적 커밋은 **`324bf75dee8630426c330d413bf187a06a64388d`**입니다.

- 제목: `fix(engine): preserve structured compaction refusals`
- 작성자: `owen-ever <215776236+owen-ever@users.noreply.github.com>`
- 부모: `a547f246ff9a787bee9795b173dc2700424f7930`
- 브랜치: `fix/compaction-refusal`
- 작업 트리: `~/Developer/zigmini-gateway-compaction-784504a7-refusal`
- 커밋 범위: 29개 파일, 3,714줄 추가입니다. 대부분은 원본 그대로 보존한 실행용 upstream fixture입니다.

이 DoneClaim은 정확한 커밋 번호를 기록하기 위해 커밋 후 작성한 별도 증거 파일입니다. 추가 커밋이나 amend를 하지 않았습니다. 커밋 직후 추적 파일과 인덱스는 깨끗했습니다. 이 보고서만 미추적 파일로 남깁니다.

## 구현 결과

`ClaudeSdkRefusalError`와 기존 wrapper의 `original`을 문자열 분류보다 먼저 확인합니다. 거절 설명에 `429`, 연결 오류 또는 긴 문맥 사용량 문구가 있어도 재시도나 계정 소진으로 분류하지 않습니다.

실제 Claude 어댑터가 오류를 AssistantMessage로 바꿀 때 `stopDetails.type="refusal"`과 설명을 남깁니다. 기존 retry-suppression 접두사도 유지합니다. 실제 요약 producer가 이 응답으로 만든 `SummaryRequestError`를 재생성하지 않고 관찰했습니다. `refused=true`, `transient=false`이며 fallback 분류기는 다른 승인 조건보다 먼저 거절을 배제합니다.

출력 전·후 거절에서 dispatch는 1회이고 retry, account-spent, account-failover, fallback은 각각 0회입니다. 정상 완료의 stop 상태, 텍스트와 token usage 필드는 유지됩니다. 가격 계산 경계는 합성입니다. 실제 청구액은 검사하지 않았습니다.

## 변경 파일

- `host/omo-check/patches/omo-5.1.35-compaction-refusal.patch`
- `test/fixtures/engine-compaction-refusal.ts`
- `test/unit/engine-compaction-refusal.test.ts`
- `test/unit/engine-compaction-refusal.guards.ts`
- `test/mutation/engine-compaction-refusal.test.ts`
- `CHANGELOG.md`의 `Unreleased`
- `test/fixtures/engine/compaction-refusal/`:
  `auth-attempt.js.txt`, `auth-lane.js.txt`, `deterministic-fallback.js.txt`, `errors.js.txt`,
  `failover.js.txt`, `pi-event-stream.js.txt`, `pi-retry.js.txt`, `refusal.js.txt`,
  `sdk-boundary.js.txt`, `sources.json`, `speculative.js.txt`, `stream-events.js.txt`,
  `stream-protocol.js.txt`, `stream.js.txt`
- `.omo/evidence/gateway-provider-compaction/attempt-01/`:
  `task-2-mutation-seed1406624816.json`, `task-2-mutation-seed851236399.json`,
  `task-2-normal.json`, `task-2-provenance.json`, `task-2-refusal.json`,
  `task-2-reproduction.md`, `task-2-security.json`, `task-2-shippable.txt`,
  `task-2-verification.md`

## 기준 소스와 패치 연결

승인 계획 전체와 execution delta를 읽었습니다. 계획 SHA-256은 `418926aa92b9a1eed95f77714e4aa6db725c4849318b01de7a06377bbda7ad14`입니다.

읽기 전용 `/tmp/zgw-request-rules-d7b6cc2e/5.1.35`와 형제 `5.1.35-zgw.5`를 사용했습니다. manifest 36개 항목의 원본·후보 해시가 모두 일치했습니다. 설치된 `.4`를 `.5` 원본으로 사용하지 않았습니다.

fixture loader는 기존 저장소 적용기로 pristine fixture에 `.5` request-rules 패치를 먼저 적용하고 각 baseline 해시를 검사한 뒤 거절 패치를 적용합니다. 실제 어댑터·auth lane·failover·stream protocol·event stream·요약 오류 경로를 실행합니다. SDK boundary override와 합성 I/O 경계 때문에 운영 설정·자격 증명·SDK subprocess·live provider를 사용하지 않습니다.

패치는 `refusal.js`, `errors.js`, `stream.js`, `deterministic-fallback.js`만 바꿉니다. `.5`의 async Claude `onPayload`, `streamKind` purpose와 request-rules 패치를 보존했습니다. 요청 주입·이력·compaction injection·`snapshot:false` 관련 구현은 수정하지 않았습니다. manifest, compat, 버전과 다른 엔진 파일도 수정하지 않았습니다. 입력·출력 해시는 `task-2-provenance.json`에 있습니다.

## 검사 명령과 종료 코드

작업 트리에서 실행한 명령입니다. 긴 검사는 native monitor와 공유 heavy slot을 사용했습니다. 테스트 자식에는 production gateway/provider/RPC 제어 환경을 전달하지 않았습니다.

| 명령 | 종료 코드 | 결과 |
| --- | --- | --- |
| `env -u ZIGMINI_HOME -u ZGW_HOME bun install --frozen-lockfile` | 0 | 잠긴 의존성 10개 복원, 의존성·lockfile 변경 없음 |
| `task-2-reproduction.md`의 baseline `bun -e` 명령 | 1 | 예상한 결함 재현: stopDetails 없음, refused false, fallback 1 |
| `bun test test/unit/engine-compaction-refusal.test.ts` | 0 | 초기 guard 57개 통과 |
| `bun test test/unit/engine-compaction-refusal.test.ts test/unit/engine-request-rules.test.ts` | 0 | 최종 72개 통과: 거절 58개와 기존 request-rules 14개 |
| `bun run typecheck` | 0 | 실제 `tsc --noEmit` 통과 |
| `bun test test/mutation/engine-compaction-refusal.test.ts` | 0 | 최종 seed 851236399, 8개 kill, survivor 0 |
| `bun scripts/secret-scan.ts --pack .omo/evidence/gateway-provider-compaction/attempt-01/task-2-shippable.txt --out .omo/evidence/gateway-provider-compaction/attempt-01/task-2-security.json` | 0 | 최종 파일 29개, 기존 비공개 목록 사용, 발견 0 |
| `bun test test/unit/private-strings.test.ts` | 0 | 19개 통과: 추적 파일·Git 이력·npm package·APK source |
| `git --no-pager diff --cached --check` | 0 | 공백 오류 없음 |
| `git -c user.name=owen-ever -c user.email=215776236+owen-ever@users.noreply.github.com commit --author='owen-ever <215776236+owen-ever@users.noreply.github.com>' -m 'fix(engine): preserve structured compaction refusals'` | 0 | 위 커밋 1개 생성 |

정확한 heavy/environment wrapper와 deadline은 `task-2-verification.md`에 있습니다. TypeScript 7.0.2에 `tsserver.js`가 없어 LSP 초기화는 실패했습니다. 새 의존성을 설치하지 않고 기존 TypeScript compiler로 검사했습니다.

새 behavior test 58개 모두 mutation guard입니다. 비율은 behavior test 기준 58/58(100%), 별도 mutation-driver test까지 포함하면 58/59(98.3%)입니다. 기존 fixture runner가 실제 patch 코드를 바꿨습니다. 최종 실행은 후보 10개 중 무작위 8개를 선택했습니다. control은 71 ms에 통과했습니다. 내부 상한은 120초, outer 상한은 150초, mutant별 상한은 10초입니다. 동등 변이 제외는 없습니다. 이전 seed 1406624816의 8/8 kill 결과도 보존했습니다.

최종 시드는 다음 환경으로 재현할 수 있습니다.

```sh
ZGW_MUTATION_SEED=851236399 ZGW_MUTATION_COUNT=8 \
bun test test/mutation/engine-compaction-refusal.test.ts
```

같은 shared heavy wrapper와 작업 소유 TMPDIR를 사용해야 합니다.

## 실패와 수정

예상한 red reproduction 외에 두 실행 환경 문제를 고쳤습니다.

1. 첫 mutation 호출은 작업 트리 아래 TMPDIR를 사용했습니다. 기존 안전 실행기가 `mutation_reap_refused`로 거부했습니다. 작업 소유 `/tmp/zgw-mutant-task2-*`로 옮긴 뒤 통과했습니다. 실행기 안전 규칙은 바꾸지 않았습니다.
2. 첫 전체 보안검사는 `USER`를 제거하여 Bun 계정명이 `unknown`이 됐습니다. generic word를 비공개 값으로 검사하여 보안 테스트 2개가 실패했습니다. `USER`/`LOGNAME`과 기존 operator private list를 검사 환경에 명시한 뒤 19개 모두 통과했습니다. 검사 규칙·allowlist·기존 assertion을 바꾸지 않았습니다.

전체 코드·테스트 diff를 직접 검토했습니다. skip/only, type-ignore, 임시 debugger, 미구현 TODO는 없습니다. 독립 검토를 받았다고 주장하지 않습니다.

## 정리 영수증

소유 프로세스 0개를 확인했습니다. 작업 소유 임시 루트 2개와 캐시를 제거했습니다. mutation supervisor가 자식 트리와 mutant 디렉터리를 제거했습니다. 모든 one-shot monitor와 실행 명령이 종료됐습니다.

실제 provider 호출, browser/server 시작, 운영 서비스 변경, 운영 DB 접근, 자격 증명 읽기·복사, 설치 엔진 교체는 각각 0회입니다. 소스 후보, 작업 트리와 정제된 증거는 보존했습니다. 디스크 여유는 실행 전·후 45 GiB였습니다.

## 부모 작업에 남은 게이트

이 단위 작업의 완료를 다음 게이트의 통과로 해석하면 안 됩니다.

- 작업 3·4의 전체 실패 보존·intent 결합과 패치 상호작용
- 작업 6의 manifest 연결, 전체 patch chain과 배포용 후보 build
- 작업 7의 실제 gateway/RPC, resident/restart, UI, Android와 별도 허가 live provider 검사
- 작업 8의 통합 `test:all`, 전체 mutation, 최종 보안검사와 독립 검토
- dev 통합·push, main merge, release, npm publish와 운영 업데이트

이 작업에서는 main/dev merge 또는 push를 하지 않았습니다.
