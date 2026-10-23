# Task 4 DoneClaim

승인된 task4의 whole/split/repeated durable-intent 보존을 구현하고 검증했습니다. 필수 검사, 원자 커밋과 소유 자원 정리를 끝낸 뒤 이 보고서를 작성했습니다.

## 소스와 원자 커밋

- 작업 트리: `~/Developer/zigmini-gateway-compaction-784504a7-preservation`
- 브랜치: `fix/compaction-preservation`
- 선행 판정: canonical `task-3-independent-verification.md`의 `confirmed`, task3 입력 HEAD `343d045ad430a0b3ac3c60ff1d577dc807596dad`.
- 커밋: `d469fc69be40eda53d9c00ab80a2ccdf811b8985`
- 트리: `2f0e546d437efafa9e4aa068ce1ac544d7a8ae66`
- 제목: `fix(engine): retain durable intent in split-turn summaries`
- 작성자와 committer: `owen-ever <215776236+owen-ever@users.noreply.github.com>`
- 커밋 파일: 31개. 코드, 실제 모듈 fixture, 검사와 실패 이력을 포함한 증거, `CHANGELOG.md`의 `Unreleased`를 함께 넣었습니다.
- 최종 intent 패치 SHA-256: `0a17c01c7333b41d13724611f378cd8a1793c118e4a7a67b91ad37f01605c679`.

이 DoneClaim은 자기 커밋 SHA와 완료된 정리를 기록하는 커밋 후 로컬 인계 문서입니다. 원자 커밋에는 포함하지 않았습니다. 기존 canonical task3 독립 판정도 원래의 미추적 상태로 보존했습니다. 추적 파일의 미커밋 변경은 없습니다.

## 구현 결과

텍스트 경로는 파싱한 전체 task-intent를 저장 summary 본문과 실제 다음 `convertToLlm` 입력에 정확히 한 번 넣습니다. 표시용 `details.taskIntent`만 UTF-8 4096바이트 이하로 제한합니다. 재압축에서는 capped metadata보다 저장 본문의 전체 anchor를 우선합니다. 기존 anchor를 모델이 바꾸면 `incomplete`로 거절합니다. 빈 parsed body, length/partial 출력과 실제 모델 예산을 넘는 본문도 이전 문맥을 지우지 않고 거절합니다.

split 경로는 즉시 필요한 앞부분만의 지시 대신 전체 이력과 split 연결 정보를 함께 요약합니다. 원래 요청과 지속 조건은 인용된 출처로 남고, 최신 명시적 방향 전환이 현재 목표와 다음 행동을 정합니다. 답변 한 번의 제한은 지속 조건으로 승격하지 않습니다. Claude/GPT control prompt의 설명은 불변 anchor 밖에 둡니다.

native 경로는 opaque encrypted item을 읽거나 바꾸지 않습니다. source ID와 원문이 일치하는 실제 입력 receipt 또는 검증된 canonical source block만 통합합니다. 같은 ID라도 변환된 원문은 보존하고, 원문만 같고 출처가 다른 retained user item도 보존합니다. 저장된 source 순서를 먼저 복원하므로 restart의 retained tail이 과거/현재 steering 순서를 뒤집지 않습니다. 수락된 envelope가 이미 포함한 이전 checkpoint의 동일 원문 사본은 제거하고 전체 anchor와 user-source provenance를 envelope 밖의 유효한 user block으로 한 번 전달합니다.

저장 metadata의 선택 모델은 `requestedProvider/requestedModel`입니다. 응답에서 실제 관측 필드가 제공된 경우에만 별도의 observed 필드를 씁니다. 실제 제공자 결과를 꾸미지 않았습니다. 전송 전 보호/전체 request 예산 초과만 ineligible이며 기존 같은 모델 text 경로를 고려할 수 있습니다. 전송 후 실패는 task3의 failed tagged result로 끝납니다. 최종 fit은 native replacement, 보호 정보와 pending 입력을 포함합니다. 검사는 실제 Responses converter, provenance sealing과 최종 payload rewrite 결과를 봅니다.

## 실제 모듈 검사와 한계

동일 공개 software transcript에 source IDs, 원래 요청, 지속 조건, 명시적 방향 전환, 답변 한 번의 제한, Unicode와 4096바이트를 넘는 보호 block을 사용했습니다. 실제 preparation으로 whole, 여러 split keep 경계와 update/restart/recompaction을 검사했습니다. 실제 producer와 공통 `_executeCompaction`/fit 경계, session projection, `convertToLlm`, native 변환과 rewrite 본문을 실행했습니다. Network/auth/persistence 경계는 합성입니다.

최종 task4 검사는 40개 통과입니다. 36개의 수락 관측과 12개의 거절 관측을 저장했습니다. 반복 guard 하나가 여러 번 압축하므로 관측 수가 검사 수보다 큽니다. 기존 model/refusal/preservation/request-rules loader의 224개 guard도 통과 증거가 있습니다. 이전 묶음과 task4의 당시 30개 검사는 함께 254개가 통과했고, 이후 추가된 task4 guard를 포함한 최종 40개는 별도로 통과했습니다. 이전 loader가 task4까지 조립한 후보 엔진을 실행했다고 주장하지 않습니다.

합성 text provider는 handoff를 반환합니다. 테스트는 보호 데이터와 handoff가 실제 다음 입력에 남는지를 증명합니다. 실제 모델의 첫 답변, 의미적 recall, 실제 자동/대규모 압축 또는 UI 통과 증거가 아닙니다. 기대 continuation 답변을 요청에 넣지 않았고, encrypted fixture 안에 사실 plaintext를 꾸며 넣지 않았습니다. 이미 사라진 과거 사실을 복원했다고 주장하지 않습니다.

## 명령과 종료 코드

실행 cwd는 위 소유 작업 트리입니다. inherited `ZIGMINI_*`, `ZGW_*`, `OMO_RPC_*`, `SENPI_RPC_*` 제어 변수를 제거했습니다. 긴 명령은 native monitor와 기존 shared heavy wrapper를 사용했습니다. 정확한 환경 prefix와 명령 receipt는 `task-4-checks.json`에 있습니다.

| 명령 | 종료 코드 | 결과 |
| --- | --- | --- |
| `env ZGW_COMPACTION_BASELINE=1 bun test test/unit/engine-compaction-intent.test.ts -t "full original intent survives actual default and keep 2048"` | 1, 예상 실패 | task4 없는 실제 모듈에서 본문 보호 누락 재현 |
| `bun test test/unit/engine-compaction-intent.test.ts` | 0 | 최종 40 passed, 0 failed |
| `bun test test/unit/engine-compaction-intent.test.ts test/unit/engine-compaction-preservation.test.ts test/unit/engine-compaction-model.test.ts test/unit/engine-compaction-refusal.test.ts test/unit/engine-request-rules.test.ts` | 0 | 해당 입력에서 254 passed, 0 failed |
| `bun run typecheck` | 0 | 실제 TypeScript 7 `tsc --noEmit` |
| `bun scripts/mutation-run.ts engine-compaction-intent` | 0 | 실패 시드 replay 8/8, 새 시드 8/8 검출 |
| `bun test test/unit/private-strings.test.ts` | 0 | 고정 tracked/history/package/APK-source 보안 검사 19 passed |
| `bun scripts/secret-scan.ts --pack .omo/evidence/gateway-provider-compaction/attempt-01/task-4-shippable.txt --out .omo/evidence/gateway-provider-compaction/attempt-01/task-4-security.json` | 0 | 커밋 직전 전체 31개 출하 파일, 발견 0건 |
| `git diff --cached --check` | 0 | 공백 오류 없음 |
| `git -c user.name=owen-ever -c user.email=215776236+owen-ever@users.noreply.github.com commit --author="owen-ever <215776236+owen-ever@users.noreply.github.com>" -m "fix(engine): retain durable intent in split-turn summaries"` | 0 | 위 원자 커밋 생성 |

LSP는 잠긴 TypeScript 7에 `tsserver.js`가 없어 시작하지 못했습니다. 새 의존성을 설치하지 않고 실제 tsc로 확인했습니다. 초기 loader/tagged-result/fixture 입력 실패, callback 추론 타입 오류, native checkpoint 중복 재현과 공백 수정은 `task-4-verification.md`에 남겼습니다. 실패한 검사를 삭제하거나 약화하지 않았습니다.

## Mutation

- 최종 guard 비율: 40/41 = 97.56% (별도 mutation driver 포함).
- 최초 새 시드 `1638999921`: 실제 mutant 8개 중 7개 검출, survivor 1개. 원본 실패 JSON을 보존했습니다.
- 부정 대조군 추가 후 같은 시드 replay: 동일 mutant ID 8개, 8/8 검출, 생존 0.
- 최종 새 시드 `3853458976`: 실제 코드 변이 8/8 검출, 생존 0, timeout kill 0, 동등 변이 제외 0.
- control 250ms/244ms, child 한도 10000ms. 내부 test 한도 120초, 파일/전체 runner 한도 각각 150초입니다. shared 슬롯 획득 뒤 task-local `ZGW_HEAVY_LOCK`과 한도를 적용했습니다. retired global mutation lock을 쓰지 않았습니다.

## Provenance와 정리

읽기 전용 pristine과 .5 candidate의 manifest 파일 36개를 직접 해시 비교했으며 original/patched mismatch는 각각 0입니다. 전체 .5 파일에 model -> refusal -> preservation -> intent를 exact applier로 적용한 입력/출력 해시가 fixture 출력과 일치합니다. 실제 GPT converter/provenance fixture도 .5 원본 SHA로 고정했습니다. 이전 세 패치 SHA는 승인된 값 그대로입니다. 설치된 .4를 .5 소스로 대체하지 않았습니다.

- `task-4-intent.json`, `task-4-rejected.json`: 실제 module boundary 관측.
- `task-4-provenance.json`: .5 manifest, 이전 패치와 task4의 전체 파일 입력/출력 해시.
- `task-4-mutation-seed1638999921.json`: 보존한 최초 실패.
- `task-4-replay/task-4-mutation-seed1638999921.json`: 같은 변이 replay 성공.
- `task-4-mutation-seed3853458976.json`: 최종 새 시드 성공.
- `task-4-security.json`, `task-4-shippable.txt`: 최종 31개 파일과 보안 발견 0건.
- `task-4-checks.json`, `task-4-verification.md`: 명령·실패·수정·한계.
- `task-4-cleanup.json`: 소유 runtime process 0, persistent watcher 0, pager 종료, 임시 source/tmp/cache/home/local-lock 루트 삭제 완료. 작업 트리와 증거는 보존했습니다. 최종 scanner와 commit 프로세스도 종료했습니다.

운영 서비스, DB, credential, 설치 소스와 current link를 읽거나 바꾸지 않았습니다. manifest/compat, gateway renderer, TPS, 버전은 수정하지 않았습니다. main/dev 머지나 push는 하지 않았습니다.

## 열린 후속 게이트

Task6 candidate/manifest/package, task7 실제 gateway/RPC/provider/web/Android, task8 통합 검사·독립 검토·dev 통합은 열려 있습니다. 이 DoneClaim은 그 게이트들의 통과나 부모의 독립 수락을 대신하지 않습니다.

## 커밋의 변경 파일

- `.omo/evidence/gateway-provider-compaction/attempt-01/task-4-checks.json`
- `.omo/evidence/gateway-provider-compaction/attempt-01/task-4-cleanup.json`
- `.omo/evidence/gateway-provider-compaction/attempt-01/task-4-intent.json`
- `.omo/evidence/gateway-provider-compaction/attempt-01/task-4-mutation-seed1638999921.json`
- `.omo/evidence/gateway-provider-compaction/attempt-01/task-4-mutation-seed3853458976.json`
- `.omo/evidence/gateway-provider-compaction/attempt-01/task-4-provenance.json`
- `.omo/evidence/gateway-provider-compaction/attempt-01/task-4-rejected.json`
- `.omo/evidence/gateway-provider-compaction/attempt-01/task-4-replay/task-4-mutation-seed1638999921.json`
- `.omo/evidence/gateway-provider-compaction/attempt-01/task-4-security.json`
- `.omo/evidence/gateway-provider-compaction/attempt-01/task-4-shippable.txt`
- `.omo/evidence/gateway-provider-compaction/attempt-01/task-4-verification.md`
- `CHANGELOG.md`
- `host/omo-check/patches/omo-5.1.35-compaction-intent.patch`
- `test/fixtures/engine-compaction-intent.ts`
- `test/fixtures/engine/compaction-intent/api--openai-responses-shared.js.txt`
- `test/fixtures/engine/compaction-intent/api--transform-messages.js.txt`
- `test/fixtures/engine/compaction-intent/context-provenance.js.txt`
- `test/fixtures/engine/compaction-intent/evaluator.ts`
- `test/fixtures/engine/compaction-intent/session.ts`
- `test/fixtures/engine/compaction-intent/sources.json`
- `test/fixtures/engine/compaction-intent/sources.ts`
- `test/fixtures/engine/compaction-intent/transcript.ts`
- `test/fixtures/engine/compaction-intent/utils--deferred-tools.js.txt`
- `test/fixtures/engine/compaction-intent/utils--empty-response-errors.js.txt`
- `test/fixtures/engine/compaction-intent/utils--hash.js.txt`
- `test/fixtures/engine/compaction-intent/utils--sanitize-unicode.js.txt`
- `test/fixtures/engine/compaction-intent/utils--text.js.txt`
- `test/fixtures/engine/compaction-intent/utils--transcript.js.txt`
- `test/mutation/engine-compaction-intent.test.ts`
- `test/unit/engine-compaction-intent.guards.ts`
- `test/unit/engine-compaction-intent.test.ts`
