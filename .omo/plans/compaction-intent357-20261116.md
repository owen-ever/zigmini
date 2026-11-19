# compaction-intent357-20261116 - Work Plan

## TL;DR (For humans)
**Who this is for and what changes for them:** 긴 대화를 이어가는 운영자와 에이전트가 대상입니다. 요약 뒤에도 확정된 요청과 최신 지시를 원문 그대로 받습니다.

**What you'll get:** 코드가 원문을 보존하고 모델은 작업 경과를 요약합니다. 저장 내용과 다음 모델 입력의 누락·잘림을 검사하고, 두 구독 경로에서 제한된 반복 요약으로 확인합니다.

**Why this approach:** 원문 보존을 모델의 재작성에 맡기지 않습니다. 입력 출처와 원문을 함께 보존해 실제 사용자 변경과 요약의 임의 변경을 구분합니다.

**What it will NOT do:** 새 세션 복구, 화면·설정·계정 변경, 엔진 전체 업그레이드나 운영 배포는 하지 않습니다.

**Effort:** Large
**Risk:** High - 입력 출처, 세션 저장, 여러 모델 전송 경계를 함께 맞춰야 합니다.
**Decisions to sanity-check:** 출처를 검증할 수 없는 기존 세션은 문맥을 유지하고 요약을 중단합니다. 실제 시험은 기존 GPT·Claude 구독에 한정하며 승인된 호출·시간·입력 한도를 넘지 않습니다.

Your next move: 계획 검토를 마친 뒤 별도로 구현 시작을 지시해 주세요. 계획 작성 승인은 구현이나 실제 모델 시험 실행 승인이 아닙니다.

---

> TL;DR (machine): Large / High / 원문 출처·갱신·저장·전송 보호와 현재 엔진 후보, TDD 및 제한된 두 경로 실제 검증.

## 개정 2026-11-19: 엔진 방향 (작업 d554746c)

근거: 운영자 결정 "357 구현" 답 "계획 보강 뒤 구현". 앞선 방향 원문: "엔진 방향으로 게이트웨이를 다시 수정한다." "원래 요청 바꾸지 않고 덧붙이기만 하는 방향". 원인 확정: `docs/patch-notes-next.md` 버그 385, 증거 `.omo/evidence/compaction-cause-485f6715/`. 이 절은 아래 본문보다 우선한다. 이 절이 바꾸지 않은 본문 계약(출처 영수증, 위임 구분, 큐, digest, 예산, 구세션 결정, live 한도)은 그대로 유효하다.

| ID | 바뀐 계약 | 대체하는 본문 |
| --- | --- | --- |
| R-1 | 요약 프롬프트는 `<task-intent>` 블록을 요구하지 않는다. `TASK_INTENT_ACQUISITION_*`, `TASK_INTENT_UPDATE_*` 지시와 anchor를 프롬프트에서 뺀다. 모델에게 주는 이전 요약에서는 코드 소유 보호 영역을 떼어 낸다. 코드는 요약 본문 앞에 `renderProtectedOriginal(snapshot)`을 그대로 붙인다. 모델 출력의 `<task-intent>`는 본문에서 떼어 버린다(저장·비교하지 않음). | 작업 3 Producer contract의 "task-intent와 상속 원문의 문자열 비교는 없앤다"를 구체화. |
| R-2 | `speculative.js`의 `parsedSummary.taskIntent !== inheritedIntent` 검사를 지운다. 대신 두 검사를 둔다. (a) 저장 검사: 저장할 compaction의 `summary`가 렌더링한 보호 영역으로 시작하고 `details.protectedOriginal`이 기대 기록과 같은지, JSON 직렬화 왕복과 세션 파일 재읽기 뒤에도 같은지 본다. (b) 다음 입력 검사: 투영한 문맥과 최종 공급자 입력에 보호 영역이 정확히 한 번, 자르지 않고 들어 있는지 본다. | GAP-1, 작업 3·4·5의 검사 위치는 그대로. |
| R-3 | 시스템 R3를 원래 OMO 문장으로 되돌리고 덧붙이기만 허용한다: "R3. Where a previous summary is supplied, treat its User Requests, Final Goal, and Constraints fields as IMMUTABLE. Append, never rewrite, those three sections. Record newer explicit user steering by appending it to those sections." R3 enforcement 줄도 같은 문장으로 맞춘다. `taskIntentSummary`의 "Latest explicit user steering governs current action" 서문은 코드 소유 서문으로 바꾼다: 보호 기록은 접수 순서대로 원문이고, 뒤 기록이 앞 기록보다 현재 행동에 우선한다. 우선순위는 기록 순서(코드)로 정하고 모델 문장으로 정하지 않는다. | 기존 패치 R3("Latest explicit user steering governs..."). |
| R-4 | 요약이 실제로 실패하면 원래 OMO의 결정적 대체 압축을 쓴다. 대상: 시간 초과, 스트림 잘림, 입력 초과 소진, 빈 요약(`empty`), 비정상 종료(`incomplete`: stop 아님·도구 호출), 종료성 공급자 오류. 대상 아님: 거절(`refused`, 버그 177 결정 유지), quota·account_blocked(기존 다음 모델·resume slice 경로), 인증 오류, 취소, stale, 보호 검사 실패, `original_provenance_unverified`, 원문만으로 예산 초과(`context_budget`). 대체 압축 요약에도 같은 보호 영역과 `details.protectedOriginal`을 넣고 R-2(a) 저장 검사를 거친다. 경로: 차단 압축 새 요청 실패, 차단 압축이 넘겨받은 미리 요약 실패, core 경로(`session_before_compact`) 실패. 사용자 알림은 원래 OMO의 `formatRequiredCompactionFallbackNotice`를 쓴다. | IS-6의 "실제 요약 실패는 부분 문맥을 적용하지 않는다"를 "실제 요약 실패는 보호 원문을 포함한 결정적 대체 압축을 적용한다. 보호 검사 실패만 미적용한다"로 바꾼다. |
| R-5 | 같은 원인의 반복 요청을 막는다. 세션마다 마지막 요약 실패 `{kind, provider, model, firstKeptEntryId}`를 메모리에 둔다. 이 값이 있고 그 뒤 성공 압축이 없으면 (1) 같은 요약 모델로 미리 요약(speculative·idle)을 새로 시작하지 않는다. (2) 차단 압축은 R-4 대상 실패이면 공급자 요청 없이 대체 압축을 바로 적용한다. 성공 압축, 요약 모델 변경, 세션 재시작이 이 값을 지운다. | 새 계약. 기존 차단기(3회·60초)는 그대로. |
| R-6 | **운영자 결정(2026-11-19, command_seq 4, 확인함 "357 구세션": 빈 상태로 시작, 후보 B)이 11-16 결정을 대체한다.** 영수증 없는 기존 세션은 보호 원문 기록을 빈 상태로 시작한다. 요약 모델이 쓴 옛 `<task-intent>` 해석문은 보호 원문으로 쓰지 않고 이전 요약 본문의 일반 내용으로만 남긴다(지우지 않음). 요약과 결정적 대체 압축은 정상 적용한다. 업그레이드 뒤 영수증 있는 실제 입력부터 보호 원문으로 저장한다. `original_provenance_unverified` 중단은 쓰지 않는다. 새 스키마의 손상(검증된 checkpoint의 digest 불일치)은 여전히 저장 검사 실패다. 시험(영수증 없는 구세션 사본): (1) 고치기 전 chain에서 요약 미적용으로 멈춤 재현, (2) 고친 뒤 요약·대체 압축 적용, (3) 옛 해석문이 보호 영역에 없고 요약 본문에 남음, (4) 다음 실제 입력이 보호 원문으로 저장됨. 아래 줄은 이 결정 전 기록이다: 구세션은 11-16 운영자 답대로 처리한다(검증 불가 → `original_provenance_unverified`, 요약·대체 압축 미적용, 기존 문맥 보존). 영향(모든 기존 세션이 다음 압축부터 요약을 못 함)은 main에 결정 후보로 보고했다(2026-11-19 progress). 이 분기는 `resolveProtectedOriginal` 한 함수에 둔다. 운영자 결정 전까지(command_seq 3) 기본값은 A(현재 결정)이다. 같은 함수에 B(검증 불가 구간은 빈 보호 기록에서 시작, 업그레이드 뒤 영수증 입력부터 보호, 옛 모델 작성 의도는 이전 요약 본문으로만 남김)를 매개변수 `legacyPolicy: "stop" | "fresh"`로 구현하고 두 값 모두 시험한다. 운영 기본값은 결정에 따라 한 줄만 바꾼다. | 본문 구세션 계약 유지. |
| R-7 | 버그 383 고칠 방향 1번(작업 세션 차단 압축 실패를 main과 같은 `compaction_failed` 로그 한 줄로 남김)은 작업 10으로 둔다. main 승인이 있을 때만 수행한다. | 새 작업. |
| R-8 | 엔진 패치는 한 소유자가 만든다. `omo-5.1.51-compaction-original.patch`(작업 1·3·R-4·R-5: task-intent, prompts, speculative, index, deterministic-fallback, agent-session, session-manager, rpc 입력 경로)와 `omo-5.1.51-compaction-original-payload.patch`(작업 4·5: openai-remote 계열, anthropic-subscription stream·session-stream)를 revision 7 chain 뒤에 이 순서로 붙인다. manifest는 revision 8, 후보 `5.1.51-zgw.8`(dev·모든 브랜치·worktree에서 미사용 확인). 빌드와 바이트 검사는 `host/omo-check/check.ts`가 쓰는 `src/engine/install.ts` 경로로 한다. 운영 엔진 `~/.zigmini/omo/current`는 바꾸지 않는다. 본문의 패치 네 개 이름(original-core 등)은 이 두 개로 대체한다. | 본문 "패치 작성" 문단, 작업 1·3·4·5의 패치 파일 이름. |
| R-9 | 실패를 먼저 재현한다. (a) 실제 응답 재현: `test/runtime/compaction-replay-385.ts`(test:all 밖, 커밋함)가 `REPLAY_ROOT`의 사건 응답 12건을 엔진 요약 코드에 넣는다. revision 7 엔진은 11건 실패·1건 수용, 새 엔진은 12건 수용이고 저장 summary 앞의 보호 영역이 입력 기록과 바이트 단위로 같아야 통과한다. 응답 원문은 커밋하지 않는다(대화 내용). 결과는 건수·해시·종류만 `$EV/replay-385.json`에 남긴다. (b) 같은 모양의 합성 시험(이전 의도와 다른 `<task-intent>`를 넣은 정상 응답)을 단위 guard에 넣어, 고치기 전 chain에서 실패하고 고친 뒤 통과함을 기록한다. | 작업 3 QA에 추가. |
| R-10 | 새 시험의 20% 이상을 뮤테이션 감시로 둔다. 대상 파일은 바뀐 패치와 바뀐 게이트웨이 파일만이다. 명령: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun test test/mutation/engine-compaction-original.test.ts`(새 무작위 시드). | M1 명령을 heavy 슬롯 형식으로 정정. |

### 개정 보충: 대체 검토 반영 (2026-11-19, 검토 작업 st_01a1f425 REJECT 10건)

plan-reviewer는 이 세션에서 잠겨 있어 대체 검토(ultrabrain)를 썼다. 아래 행은 위 R-표와 본문보다 우선한다.

| ID | 계약 | 검토 항목 |
| --- | --- | --- |
| R-4' | 대체 압축 자격은 오류 종류 이름이 아니라 오류가 나는 자리로 정한다. E1이 `deterministic-fallback.js`의 `classifyRequiredCompactionFallbackFailure`를 이 표대로 고친다. **자격 있음:** watchdog 오류 클래스와 공급자 `timeout` → `summarization-timeout`; failureKind `upstream-stream-truncated`(transient 값과 무관); 공급자 overflow(`speculative.js` 최종 응답 맥락 초과)와 전송 전 예산 초과(`speculative-summary.js` "request exceeds selected model budget") → `summarization-overflow-exhausted`; 빈 본문(`empty`, validateSummaryResponse) → `summarization-empty-summary`; 비정상 종료(validateSummaryResponse의 `incomplete`) → 새 `summarization-incomplete`(새 `FALLBACK_FAILURE_CAUSE` 문구 포함); 종료성 공급자·CredentialFailover·retry-suppression 오류(현행). **자격 없음(클래스 일치보다 우선):** `failure.kind`가 refused·quota·account_blocked·auth_*·org_denied·model_unavailable·invalid_model·stale; 취소된 signal 또는 undefined 결과(index.js "Warm compaction returned no result"·"Compaction returned no summary"); resume-slice 실패("No replay-safe context suffix"), cursor busy, 차단기·cap 차단, "No compaction source available"; 보호 검사 실패; 보호 원문만으로 예산 초과(내부 원인 `protected_original_budget`, 공개 kind `context_budget`); native "Remote compaction failed"(현행 유지, 후속 항목으로 기록). **core 경로:** 원래 OMO의 `requiresDeterministicCompactionFallback(event, usage)` 또는 `summarization-provider-failure`일 때만 적용. 원래 OMO의 stale·abort 가드(상속 실패는 generation·revision이 같을 때만)를 그대로 옴긴다. **대체 압축을 만들 수 없으면:** 문맥 유지, 거절 이유로 `endCompactionFeedback`, 현행 차례 중단 유지. | 1 |
| R-11 | 대체 압축과 resume slice의 summary는 `renderProtectedOriginal(snapshot)` + 기존 표식(marker) + R-1 stripper로 보호 영역을 떼어 낸 이전 checkpoint 순서로 만든다. 이 값을 `metadata.summary`로 넘겨 이전 checkpoint가 두 번 붙지 않게 한다. 바이트 상한과 trim은 보호 영역 밖에만 적용한다. `details.protectedOriginal`을 둔다. `resolveProtectedOriginal`은 `summary.v1`, `openai-remote.v1`, `deterministic-fallback.v1`, `resume-slice.v1` checkpoint를 모두 읽는다. 시험: 보호 압축 1회 뒤 두 경로 각각 바이트가 같은 보호 영역을 정확히 하나 저장하고, 9900바이트 원문이 남는다. | 2 |
| R-5' | 반복 중단 키는 {provider, model, R-4' 원인}이다. `firstKeptEntryId`는 진단에만 쓴다. 저장은 기존 `summaryAvailability`(세션 파일 키) 옆에 둔다. **지우는 조건:** 모델이 만든 압축 적용(`summary.v1` 또는 remote schema), 결정 시점의 `selectSummaryModel(...).selectedModel`이 다름, 프로세스 재시작(메모리 값), 30분 경과. 대체 압축은 지우지 않는다. **규칙 1:** `startSpeculativeCompaction`의 `canStartSummary` 옆에서 같은 키면 시작하지 않는다. **규칙 2:** 필수 호출(하드 한계·임계값 차례 시작 압축, `reduceContext`)은 요청 없이 대체 압축을 바로 적용한다. 선택 호출(turn_end 회복, message_end degradation)은 요청 없이 `rejected`를 돌려준다. **규칙 3:** `session_before_compact`에서 manual이 아닌 이유는 원래 OMO 게이트를 통과하면 바로 대체 압축, manual은 요청 1회를 허용한다. 시험: 반복 때 공급자 호출 0, 지우는 조건별 동작, 선택 호출의 요청 0·문맥 유지. | 3 |
| R-12 | 대체 압축과 반복 중단을 게이트웨이가 볼 수 있게 한다. 엔진(E1): 대체 압축 항목 `details.summaryFailure = compactionFailure(error)`(정리한 값)와 `details.skippedRequest`(반복 중단 때 true)를 두고, 같은 값을 `compaction_end`의 `fallback` 필드로 낸다. compaction.log에 `fallback_applied`, `summary_skipped_repeat_failure`({kind, provider, model, route})를 남긴다. 게이트웨이: hub(G1)와 work-watch(작업 10)는 `compaction_failed`와 같은 형식의 `compaction_fallback` 한 줄을 남긴다. 회전(버그 224) 실패 횟수에는 넣지 않는다. 작업 10 통과 기준: 실패 1줄, 대체 압축 1줄, 진짜 성공·미리 요약 실패 0줄. | 4 |
| R-13 | 보호 영역은 구조로 정한다: compaction summary의 코드 소유 접두부(또는 native item). 저장 전에 모델이 쓴 모든 텍스트에서 보호 영역 구분자를 `sanitizeTaskIntent` 방식으로 바꾼다. 모델 텍스트 안의 사본은 세지 않고 실패 원인도 아니다. R-2(b) "정확히 한 번"은 구조 위치의 영역 수로 센다. Claude 상주·WebSocket delta 전송은 작업 5의 검증된 prefix fingerprint로 본다. 시험: 영역의 정확한 사본과 잘린 사본이 든 본문을 받아들이고, 바꾼 형태로 저장하며, 다음 입력 검사를 통과한다. | 5 |
| R-6' | 후보 B만 구현한다(`legacyPolicy` 매개변수와 "stop" 시험은 만들지 않는다). 섞인 세션은 검증된 영수증만 보호하고 멈추지 않는다. 빈 기록: 영역을 렌더링하지 않고 `details.protectedOriginal = {version:1, revision:0, records: [], ...}`를 저장하며, R-2(b)는 영역 0개를 기대한다. 프롬프트를 만들기 전에 이전 요약의 옛 `<task-intent>`·`</task-intent>` 태그를 `[task-intent]`·`[/task-intent]`로 바꾼다(내용은 지우지 않음). 시험 (3)은 프롬프트에서 확인한다: 868자 해석문이 바이트 그대로 들어 있고 보호 영역에는 없다. 다음 본문 줄은 B로 대체한다: 개정 절 첫 문단의 "구세션 결정", R-6의 legacyPolicy 문장, R-4의 `original_provenance_unverified`, 승인과 기준 소스의 구세션 줄, 고정 인터페이스 표의 구세션 행, 작업 1의 Legacy contract·Legacy completeness·Acceptance·QA failure의 "unknown legacy 거부", 작업 8 Content의 "출처 불명 구세션의 요약 미적용", Success criteria IS-8 행의 "구세션 미적용"(→ "구세션 빈 기록 시작"). | 6 |
| R-9' | R-9를 두 번 돌린다. 단계 A: lab chain(revision 7 chain + E1 패치를 임시 엔진 사본에 적용). 단계 C: 최종 `zgw.8` 바이트. 기대값: revision 7은 11건 실패·1건 수용, 새 chain은 12건 수용이고 빈 기록 형태(영역 0개, records []), 프롬프트에 868자 해석문이 바이트 그대로 있음. 이어 합성 영수증 입력 하나를 넣고 한 번 더 압축해 그 입력이 보호 영역에 바이트 그대로 저장됨을 보인다(R-6 시험 4). | 6 |
| R-14 | 작업 3의 QA를 나눈다: `-t "eligible summary failure applies protected fallback"`, `-t "ineligible failure or stored protection loss keeps context"`, `-t "repeat failure sends no second summary request"`. 증거 `task-3-fallback.json`, `task-3-repeat.json`을 IS-6 행에 더한다. 작업 3 Acceptance의 "빈/비정상 응답 ... 문맥 교체·성공 이벤트 0"은 "R-4' 자격 실패는 보호 대체 압축 적용, 자격 없는 실패·저장 검사 실패는 문맥 유지"로 바꾼다. 기존 empty·incomplete guard의 기대를 "보호 대체 압축"으로 옮기는 것은 R-4의 계약 변경이며 약화가 아니다. 작업 8의 "실제 요약 실패 보존"은 "실제 요약 실패는 보호 원문을 포함한 대체 압축"으로 바꾼다. | 7 |
| R-15 | `host/omo-check/patches/README.md`는 P만 고친다. 작업 8(D)에서 뺀다. | 8 |
| R-16 | 단계 E(최신 dev 결합 tree, 머지 전): G1 → `env -u ZIGMINI_HOME -u ZGW_HOME ZGW_MUTATION_EVIDENCE_DIR="$EV/mutation" bun run test:mutation`(새 시드, 실행기가 heavy 잠금을 잡음) → S1. R-10은 같은 실행기를 `engine-compaction-original` 등 새 파일 필터로 쓴다(실행기 필터 방식은 `scripts/mutation-run.ts`를 따름). 커밋은 단계 E에서 D 뒤에 만들고 각 커밋에 CHANGELOG 줄을 넣는다. 각 작업의 "Commit: 현재 N"은 이 문장으로 대체한다. | 9 |
| R-3' | R-3에 turn_prefix 프롬프트(패치 `prompts.js` "Latest explicit steering governs the current goal and next action")를 더해 원래 문장 "Silently determine the current task intent and the minimum context needed for the next turn."으로 되돌린다. 보호 영역의 코드 소유 서문은 기록마다 origin을 보이고, 순서 우선은 같은 origin 안에서만 적용하며 delegated는 human보다 높지 않다고 쓴다. | 10, 참고 3 |
| R-17 | 단계 A 파일 소유를 좁힌다. E1: `test/unit/engine-compaction-original.{test,guards}.ts`, `test/unit/engine-compaction-original-summary.{test,guards}.ts`, `test/unit/engine-compaction-original-fallback.{test,guards}.ts`, `test/fixtures/engine/compaction-original/{types,transcript,state,summary,persistence,fallback,lab}.ts`. E2·P는 그 밖의 이름만 쓴다. C1(contract)은 P가 소유하고 G1은 C1에 쓸 입력 캡처 fixture만 `test/fixtures/compaction-original-input.ts`에 둔다. G2(작업 10)는 hub.ts를 고치지 않고 `compactionFailureLog`·`sanitizeProviderError`를 가져다 쓴다. G1은 작업 1의 고정 인터페이스(`OriginalInputV1`, RPC 옵션 `originalInput`, `get_state.originalInputProtectionVersion`)에 맞춰 코딩한다. | 참고 1 |
| R-18 | 후보 빌드는 격리 홈에만 한다. `~/.zigmini/omo/5.1.51`을 `cp -c -R`로 `$QA/gateway/omo/5.1.51`에 복제하고(읽기 전용 원본), `check.ts`가 쓰는 같은 함수 `buildPatched("5.1.51", "$QA/gateway/omo", patchDir)`(`src/engine/install.ts`)를 heavy `omo-check` 슬롯에서 직접 부른다(`check.ts` 전체 실행은 npm 다운로드와 전체 시험을 돌리므로 쓰지 않는다). patchDir: 단계 A·B lab은 `host/omo-check/patches` 임시 사본 + lab manifest(revision 7 목록 + 새 패치), 단계 C는 저장소 패치 폴더. 만든 tree는 `$CANDIDATE`로 복제한 뒤 `$QA`를 정리한다(빌드가 symlink를 상대 경로로 바꿈). 실행 전후 `~/.zigmini/omo` 목록을 기록해 변화 0을 보인다. | 참고 2, 재검토 1 |
| R-19 | R-14의 세 시험은 `test/unit/engine-compaction-original-fallback.test.ts`에 둔다. 검사 행 U3b 추가: `h test bun test test/unit/engine-compaction-original-fallback.test.ts`, 증거 `task-3-fallback.json`·`task-3-repeat.json`. 작업 3 QA 명령도 이 파일을 업다. 단계 표 E1 행의 파일 소유는 R-17 목록을 따른다. | 재검토 2 |

개정한 실행 순서(같은 파일을 고치는 작업은 같은 단계에서 돌리지 않는다):

| 단계 | 작업 | 파일 소유 |
| --- | --- | --- |
| A | 엔진 핵심 E1(작업 1·3·R-4·R-5·R-9) | `host/omo-check/patches/omo-5.1.51-compaction-original.patch`, R-17의 E1 파일 목록, `test/runtime/compaction-replay-385.ts` |
| A | 게이트웨이 영수증 G1(작업 2) | `src/engine/original-input.ts`, `src/hub.ts`, `src/work.ts`, `test/unit/compaction-original-input.*` |
| A | 버그 383 로그 G2(작업 10, 운영자 승인됨) | `src/work-watch.ts`, `test/unit/work-watch-compaction-log.*` |
| B | 최종 입력 E2(작업 4·5) | `host/omo-check/patches/omo-5.1.51-compaction-original-payload.patch`, payload·claude 시험 |
| C | 후보 P(작업 6) | manifest, `host/omo-check/patches/README.md`, package·contract 시험, `test/mutation/engine-compaction-original.test.ts` |
| C | 문서 D(작업 8) | `CHANGELOG.md`, `docs/patch-notes-next.md`, 매뉴얼·운영 문서 |
| D | 실제 모델 L(작업 7) | live 시나리오, `$EV/live-*` |
| E | 최종 F1~F4, 최신 origin/dev 결합 tree의 G1·S1, dev 머지·push 1회 | orchestrator |

완료 경계 정정: 이번 구현 지시(command_seq 1)는 검증 뒤 단위 브랜치 커밋, 최신 origin/dev 결합 tree 검증, dev 머지·push 1회를 허가한다. 본문 Commit strategy의 "커밋 허가 없음"과 F4의 "dev 반영 안 함"은 이 실행에서 이 문장으로 대체한다. 운영 배포·PR·npm·버전·엔진 설치는 여전히 범위 밖이다.

## Scope
### Affected user and ideal state
| 대상 | 현재 | 완료 뒤 |
| --- | --- | --- |
| 운영자 | 긴 대화의 요청 보존을 요약 모델에 의존한다. | 최신 지시와 지속 조건을 원문 그대로 유지하며 작업을 이어간다. |
| main·작업·등록 에이전트 | 모델이 쓴 intent와 요약을 함께 받는다. | 출처가 확인된 원문 기록과 별도 경과 요약을 받는다. |
| 엔진·provider 어댑터 | 일반 요약과 native 압축의 보호 방식이 다르다. | 동일한 보호 계약을 저장과 실제 다음 입력에서 검사한다. |
| 유지보수 담당 | 옛 소스 fixture와 후보 바인딩을 사용한다. | 변경한 현재 엔진 후보와 같은 바이트를 검증한다. |

| Row | Statement | Reason |
| --- | --- | --- |
| IS-1 | 확정 요청과 지속 조건의 원문을 코드만 보존·조립한다. | 모델 재작성 정확도에 의존하지 않는다. |
| IS-2 | 실제 최신 지시만 보호 상태를 갱신한다. | 인용·기억·도구·요약의 문장을 새 지시로 승격하지 않는다. |
| IS-3 | 모델은 나머지 대화와 경과를 요약한다. | 원문과 요약의 책임을 분리한다. |
| IS-4 | 저장과 같은 세션 재읽기에서 원문 전체와 순서를 증명한다. | 표시 메타데이터 상한을 원문에 적용하지 않는다. |
| IS-5 | 최종 모델 입력에도 원문 전체가 전달된다. | 중간 projection만 검사하는 거짓 성공을 막는다. |
| IS-6 | 실제 요약 실패는 보호 원문을 포함한 결정적 대체 압축을 적용하고, 같은 원인의 큰 요청을 반복하지 않는다. 보호 검사 실패는 부분 문맥을 적용하지 않는다. | 기존 이력과 요약 중 도착한 새 입력을 보존한다. 원래 OMO의 실패 처리로 되돌린다(R-4, R-5). |
| IS-7 | 최신 실제 지시를 포함한 원문이 충돌하는 요약보다 우선한다. | 과거 요청을 영구 고정하거나 지속 조건을 임의로 버리지 않는다. |
| IS-8 | 긴 원문·반복·구세션·오류·실제 모델에서 같은 계약을 검증한다. | 합성 검사와 실제 사용 증거를 구분한다. |
| GAP-1 | 최초 intent를 모델이 쓰며 상속 문자열과 다르면 거부한다. | `K/prompts.js:1-16`, `K/speculative.js:403-408`. |
| GAP-2 | 일반 경로는 옛 intent를 우선하고 native 수집은 role=user만 검사한다. | `K/task-intent.js:33-55,109-125`. |
| GAP-3 | 보호 원문 작성과 경과 요약이 한 모델 출력 계약에 섞인다. | `K/prompts.js:1-68`. |
| GAP-4 | 저장 뒤 entry 타입 확인은 원문 무결성 증명이 아니다. | `E/agent-session.js:8458-8464`. |
| GAP-5 | 마지막 변환 뒤 실제 요청 전체를 검사하는 공통 계약이 없다. | `K/openai-remote.js:341-362,799`, `E/sdk.js:334-340`. |
| GAP-6 | 기존 실패 보존을 새 보호 검사에도 연결해야 한다. | `E/agent-session.js:8408-8484`. |
| GAP-7 | 기존 최신 방향 시험은 fixture가 넣은 문장의 전달만 검사한다. | `test/unit/engine-compaction-intent.guards.ts:40-69`. |
| GAP-8 | 기존 live 도구는 요약 한 번과 회상 한 번만 실행한다. | `test/fixtures/compaction-live.ts:167-189`. |
| GAP-9 | 설치 후보 revision 6의 바이트는 이미 배정돼 있다. | `host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json:1-22`. |
| GAP-10 | 기존 intent fixture와 live binder는 5.1.35에 고정돼 있다. | `test/fixtures/engine/compaction-intent/sources.ts:5,15-46`, `test/fixtures/compaction-live-candidate.ts:7-31`. |
| GAP-11 | RPC 본문에는 참조가 합쳐지고 직접 입력은 후크에서 확장된다. | `src/hub.ts:1384-1433`, `E/agent-session.js:4670-4694`. |
| GAP-12 | Claude SDK 옵션 후크와 실제 prompt는 다르며 상주 경로는 delta를 보낸다. | `A/stream.js:80-168`, `A/session-stream.js:137-178`. |

### 승인과 기준 소스
- 계획 작성 승인: command_seq 3, decision `8c2b264e-ca29-4ce1-b1b6-5c3db5edb7cd`, revision 2, submission `c0d8fa5b-d880-4778-aadd-155ba7d33f4a`. `review_required=true`.
- 승인된 구세션 처리: 검증 불가 시 기존 문맥을 보존하고 요약을 적용하지 않는다. 모델 작성 intent를 원문으로 승격하지 않는다.
- 승인된 미래 live 범위: 기존 GPT·Claude 구독 경로 각각 실제 요약 2회, 실제 전송 최대 6회, 360초, 입력 120000 tokens. 합계 12회·720초. 숨은 요청·재시도도 포함한다. 실행 권한은 추후 구현 지시에서 확인한다.
- 기준 dev, origin/dev, 원격 dev, 문서 worktree HEAD: `ffd751c7706a06251b1f545a70e0168a16e825c1`. 문서 commit 시각은 2026-11-16 00:09:55 KST이다.
- 공유 main `b0f7f6ba4c4c8d6608d39888176760d4c6c1512a`는 구현 기준이 아니다. 기존 변경·미추적 파일은 보존한다.
- 엔진 기준: OMO `5.1.51`, Senpi `2026.10.27-1`, 현재 patch revision `6`. 기존 설치 파일과 배정된 후보는 읽기 전용이다.
- 소스 약칭 `E`: 후보의 `node_modules/@code-yeongyu/senpi/dist/core`; `K`: `E/extensions/builtin/compaction`; `A`: `E/extensions/builtin/anthropic-subscription`. 아래 행 번호는 조사한 5.1.51-zgw.6 파일 기준이다.
- 부모가 직접 대조한 설치 파일의 manifest 일치 해시:

| 파일 | SHA-256 |
| --- | --- |
| K/task-intent.js | `7d720224b2d12fa9e6a4e47b6d1166910e12e853574f1bdbbf892307b9f64204` |
| K/speculative.js | `4dd12f2526c20b7ccace63d8faf7a9128da1c71dd2c1958509b13dc0f43665f5` |
| K/prompts.js | `fd6ab6c45074370905784e202dadc6ddb15f82b48c464982514d3ad21996fbb3` |
| K/openai-remote.js | `4ee9d1e32528b749ade763b14b545f5bf39837ce00498503c2cf3b7cc3eabb0f` |
| K/openai-remote-convert.js | `921aeaaadd7b2d12dd4cf5737f4ff6176006cda976960721216a1b5b4a5126a8` |
| E/agent-session.js | `b4b48626e4feb21bb8e28cd6410363d9c16eeb45cb6d0fcbb14a18493c2efb6c` |

- 이전 증거 `.omo/evidence/gateway-provider-compaction/attempt-01/task-4-verification.md:7-38,60-76`는 9900-byte 원문과 4094-byte 메타데이터 회귀를 설명한다. 이전 합성 PASS는 새 후보 PASS가 아니다.
- 2026-11-15 15:12 KST 실패는 protected intent 문자열 불일치로 거부된 사건이다. 응답 원문이 없어 의미 차이와 서식 차이는 미확정이다. 공백이 원인이었다고 쓰지 않는다.

### Must have
- 접수된 원문, 요약 본문, 실제 전달 증거를 별도로 취급한다.
- 모든 일반·수동·자동·pre-prompt·speculative/idle·split-turn·native endpoint/v2/WebSocket 요약 경로에 같은 계약을 적용한다.
- 보호 원문의 손실 검사는 독립 접수 기록과 비교한다. 모델이 반환한 원문 복사본을 기준으로 삼지 않는다.
- 기존 모델 선택·계정 선택·예산 정책을 보존하고 보호 텍스트의 실제 크기를 예산에 더한다.
- 합성·실제 검증, 코드 검토, 후보 제작, dev 통합, 운영 배포를 구분한다.

### Must NOT have (guardrails, anti-slop, scope boundaries)
- 새 세션으로 실패 요청을 복구하는 기능, 버그 354·319 수정, UI 재설계, 새 사용자 설정, 계정 변경, 엔진 전체 업그레이드를 넣지 않는다.
- 별도 DB·서비스·범용 복구 프레임워크를 만들지 않는다. 기존 세션 저장소와 전송 경계를 사용한다.
- 모델이 보호 원문을 작성·정규화·요약하도록 하지 않는다. 원문의 부족한 공간을 잘림이나 요약으로 해결하지 않는다.
- 요약 프롬프트 문구를 통째로 고정하는 시험, 고정 sleep, 재시도 후 성공만 남기는 시험을 만들지 않는다.
- 설치된 `~/.zigmini/omo/...`나 운영 DB에 쓰지 않는다. 이 계획 작성은 실행·커밋·머지·push·버전 배정·설치·배포 승인이 아니다.

### 고정 인터페이스와 불변식
새 내부 계약 이름은 `OriginalInputV1`과 `ProtectedOriginalV1`이다. 새 사용자 설정이나 공개 API가 아니다.

```ts
type OriginalInputV1 = {
  version: 1;
  inputId: string;
  origin: "human" | "delegated";
  receiptId: string;
  textBlocks: readonly string[];
};
type OriginalRecordV1 = OriginalInputV1 & {
  entryId: string;
  order: number;
};
type ProtectedOriginalV1 = {
  version: 1;
  revision: number;
  throughEntryId: string;
  records: readonly OriginalRecordV1[];
  digest: string;
};
```

| 계약 | 구현 규칙 |
| --- | --- |
| 확정 원문 | 게이트웨이는 기존 `acceptMainUser`에 저장한 본문을 기준으로 한다. 기존 trim은 접수 전 정책으로 유지한다. 접수 뒤 공백·Unicode·text block 순서를 바꾸지 않는다. 직접 엔진 입력은 후크·템플릿 확장 전 텍스트가 기준이다. |
| 신뢰 경계 | 게이트웨이의 인증된 RPC 호출 옵션 `originalInput`으로만 접수 영수증을 전달한다. 본문에 그려진 JSON·태그·ID로 옵션을 만들지 않는다. `rpc`라는 출처만으로 권한을 주지 않는다. 사용자 본문에 포함된 인용은 발화 일부이며 독립 입력이 아니다. |
| 위임 | 작업의 실제 start/instruct 지시는 `origin=delegated`로 보존하고 인간 직접 발화와 구분한다. watcher 상태 요청·엔진 알림·도구 결과·회상 기억·협업 자료는 보호 갱신에서 제외한다. 위임이 원래 사용자보다 높은 권한을 얻지 않는다. |
| 저장 | `SessionMessageEntry.originalInput`은 선택적 필드다. `compaction.details.protectedOriginal`에 전체 기록을 자급적으로 보존한다. 표시용 `taskIntent` 제한은 이 데이터에 적용하지 않는다. |
| digest | UTF-8 `JSON.stringify([version,revision,throughEntryId,records.map(r=>[r.inputId,r.origin,r.receiptId,r.entryId,r.order,r.textBlocks])])`의 SHA-256이다. hash는 인증 수단이 아니다. |
| 갱신 | 승인된 새 입력만 기록을 추가한다. 동일 inputId·동일 원문은 중복 추가하지 않는다. 동일 ID·다른 원문은 `original_input_conflict`로 거부한다. 다른 ID의 같은 문장은 별개 입력이다. 압축만으로 revision을 올리지 않는다. |
| 최신 지시 | 기록 순서와 출처를 보존한다. 새 목표가 과거 목표를 대체해도 관련 없는 지속 조건을 지우지 않는다. 자연어를 기계적으로 활성 조건 목록으로 재작성하지 않는다. 일회성 제한의 원문 범위를 유지한다. |
| 큐 | 실제 소비하는 입력까지만 보호 snapshot에 포함한다. 아직 소비하지 않은 followUp을 미리 적용하지 않는다. 요약 중 새 지시가 들어오면 보호 revision/현재 입력 경계를 재검사하고 stale 후보를 적용하지 않는다. |
| 요약 | 정상 모델 응답에서 `summaryBody`만 얻는다. 모델이 쓴 `<task-intent>`는 보호 데이터가 아니며 무시한다. 원문 재작성 문자열 비교는 제거한다. 정상 본문이 없으면 여전히 실패다. |
| projection | 보호 기록은 코드가 만든 별도 영역으로 렌더링한다. 요약은 참고 자료라고 구분한다. 이후 실제 사용자 지시와 상위 지시의 권한을 유지한다. 모델 요약 속 같은 문자열은 보호 영역의 전달 증거로 세지 않는다. |
| 실패 | empty/error/length/refusal/tool-use/cancel은 저장 전에 실패한다. 저장 보호 검사 실패는 활성 문맥을 교체하지 않는다. 이후 최종 전송 검사 실패는 전송을 막는 별도 실패이며 이미 저장된 이력을 지우지 않는다. 새 입력은 원복 대상이 아니다. |
| 구세션 | 실제 원본과 입력 영수증을 입증한 것만 같은 세션 안에서 재구성한다. 출처 없는 role=user, 과거 model intent, 복사된 source-user-text만 있으면 `original_provenance_unverified`로 요약 미적용한다. 손상된 새 스키마는 legacy로 우회하지 않는다. |
| 예산 | 원문·요약·유지 메시지·대기 입력·system/tools·출력 예약량을 함께 계산한다. 원문만으로 초과하면 `context_budget`으로 중단하고 그대로 보존한다. |

기존 공개 실패 종류를 불필요하게 늘리지 않는다. 내부 원인 코드는 보존하되 UI에는 기존 `incomplete` 또는 `provider` 등 현재 분류로 연결한다. 원문·계정·비밀을 오류 메시지에 넣지 않는다.

```zigmini-diagram
{"version":1,"title":"원문 보존과 요약 적용","nodes":[{"id":"input","label":"확정 입력과 접수 영수증"},{"id":"original","label":"코드 소유 원문 기록"},{"id":"rest","label":"나머지 대화와 경과"},{"id":"summary","label":"모델의 요약 본문"},{"id":"store","label":"저장 원문과 현재 revision 검사"},{"id":"context","label":"검증된 문맥 적용"},{"id":"payload","label":"최종 모델 입력 검사"},{"id":"send","label":"전송"},{"id":"reject","label":"미적용 또는 전송 중단, 원문 보존"}],"edges":[{"from":"input","to":"original"},{"from":"rest","to":"summary"},{"from":"original","to":"store"},{"from":"summary","to":"store"},{"from":"store","to":"context"},{"from":"context","to":"payload"},{"from":"payload","to":"send"},{"from":"store","to":"reject"},{"from":"payload","to":"reject"}]}
```

## Verification strategy
> Zero human intervention - all verification is agent-executed.
- Test decision: **TDD**, 기존 Bun test/contract/guard/mutation 구조를 재사용한다. 실제 오류를 먼저 보이는 baseline 실행, 수정 뒤 한 번의 관련 PASS를 기록한다.
- 계획 작성 중 이 명령을 실행하지 않는다. 아래는 별도 구현 지시 뒤 실행할 명령 계약이다.
- 구현 소유 worktree `WT="$HOME/Developer/zigmini-gateway-wt/compaction-intent357"`를 최신 dev에서 만든다. 같은 경로가 이미 있으면 branch/HEAD/소유 영수증을 확인하고 일치하지 않으면 덮어쓰지 않는다.
- `EV="$WT/.omo/evidence/compaction-intent357"`은 영구 증거다. `QA`는 해당 실행이 `mktemp -d "${TMPDIR:-/tmp}/zgw-intent357.XXXXXX"`로 만든 소유 임시 루트다. 생성된 실제 경로를 영수증에 기록하되 공개 증거에는 홈 경로를 `~`로 바꾼다.
- `CANDIDATE="$WT/.omo/artifacts/compaction-intent357/candidate"`는 보존할 후보 산출물이다. temp 정리로 지우지 않는다. `BIN="$CANDIDATE/node_modules/omo-ai/bin/omo.js"`.
- 모든 코드·설정·fixture·문서 작성은 apply_patch로 한다. 아래 함수는 shell에서 실행 환경만 설정하며 파일을 쓰지 않는다.

```sh
cd "$WT"
h() {
  kind="$1"; shift
  env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
    SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 \
    bun run heavy "$kind" -- env \
    ZIGMINI_HOME="$QA/gateway" ZGW_HOME="$QA/gateway" \
    OMO_CODING_AGENT_DIR="$QA/agent" SENPI_CODING_AGENT_DIR="$QA/agent" \
    ZGW_OMO_BIN="$BIN" ZGW_MUTATION_EVIDENCE_DIR="$EV/mutation" \
    "$@"
}
```

`h`에서 heavy 획득 전에는 ZIGMINI_HOME/ZGW_HOME이 없다. 단위·계약·candidate 검사는 이 함수를 사용한다. 실제 live 실행기는 자체 격리 HOME과 메모리 인증을 쓰므로 별도 live 명령을 사용한다. 실제 보안 게이트는 테스트 격리 기준으로 바꾸지 않는다.

| 코드 | 정확한 명령 | 통과·증거 |
| --- | --- | --- |
| U1 | `h test bun test test/unit/engine-compaction-original.test.ts` | 새 원문 상태 guard 전체 PASS, `task-1-unit.json` |
| U2 | `h test bun test test/unit/compaction-original-input.test.ts` | 게이트웨이 접수/자료 구분 PASS, `task-2-unit.json` |
| U3 | `h test bun test test/unit/engine-compaction-original-summary.test.ts test/unit/engine-compaction-intent.test.ts` | 새 요약 계약과 기존 보호 회귀 PASS, `task-3-unit.json` |
| U4 | `h test bun test test/unit/engine-compaction-original-payload.test.ts` | JSON/native 최종 검사 PASS, `task-4-unit.json` |
| U5 | `h test bun test test/unit/engine-compaction-original-claude.test.ts` | SDK 최종 블록·cold/delta PASS, `task-5-unit.json` |
| C1 | `h test bun test test/contract/compaction-original.contract.test.ts` | 실제 RPC/세션 파일/가짜 HTTP·SDK 경계 PASS, `contract.json` |
| P1 | `h test bun test test/unit/engine-compaction-original-package.test.ts` | pristine→patch chain→hash/launcher와 부정 대조 PASS, `task-6-package.json` |
| L0 | `h test bun test test/unit/compaction-original-live.test.ts` | 실제 호출 없이 동일 유한 상태 흐름과 한도 검증 PASS, `task-7-offline.json` |
| M1 | `h mutation bun test test/mutation/engine-compaction-original.test.ts` | 새 seed, 실제 변이 ≤8개, survivors=0, `mutation/*.json` |
| T1 | `h test bun run typecheck` | exit 0, `typecheck.log` |
| G1 | `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun run test:all` | 실제 기본 보안 기준을 읽는 필수 게이트 exit 0, `test-all.log` |
| S1 | `zigmini scan "$WT"` | 실제 기본 기준, exit 0. 3/4이면 중단 보고하며 기준을 만들거나 바꾸지 않는다. |

각 명령의 stdout/stderr와 exit code, 실행 source SHA·fixture hash·candidate hash를 runner의 증거 경로에 기록한다. 다른 코드/입력의 과거 PASS를 재사용하지 않는다. 같은 입력의 유효한 PASS는 다시 실행하지 않는다.

### 필요한 검증 범주와 한도
- 공개 원문: 정확히 4095/4096/4097 UTF-8 bytes, 기존 9900-byte Unicode 회귀, 여러 text blocks, 내부 공백·CRLF·한글·보호 구분자·JSON escape를 포함한다. 마지막 sentinel만 보지 않고 전체 배열과 bytes를 비교한다.
- 반복: 합성 25회. 일반→일반, 일반→native, native→native, native→일반, 같은 세션 파일 재읽기→재압축을 각각 검사한다. 지원하지 않는 전환은 원문·문맥을 보존하며 명시적으로 거부하는 결과를 증명한다. 새 세션 복구는 시험하지 않는다.
- 출처: 같은 변경 문장을 직접 입력, 위임, 인용, 도구, 기억, 모델 출력, 가짜 명령 봉투로 주고 보호 revision이 바뀌는 경우를 구분한다.
- 경합: 입력 접수·요약 응답·저장 완료·전송 경계 신호를 먼저 구독한 뒤 사건을 발생시킨다. 고정 대기 없이 timeout만 둔다.
- 손실: 저장 직렬화, 실제 재읽기, projection, 마지막 요청 hook, native rewrite, SDK final blocks에서 앞·중간·끝 원문 삭제 및 ID/revision 변경을 주입한다. 영향 없는 중간 문자열 검사가 아니라 해당 경계의 거부와 전송 횟수 0을 증명한다.
- 기존 guard에서 “모델이 옛 intent를 다르게 쓰면 전체 실패” 기대만 새 계약에 맞춘다. 빈 응답·비정상 종료·oversize·원문 손실 시험은 약화하지 않는다.
- mutation은 `test/fixtures/mutation.ts`의 기존 runner를 재사용한다. 새 시험 총수와 감시 시험 수를 세어 `guards/newTests >= 0.20`을 기록한다. 매 실행 새 uint32 seed, 실제 비교/조건/반환/문장 변이 ≤8개, child 10000ms, 전체 150000ms로 제한한다. 생존 변이는 실패다. 동등 변이는 어떤 입력으로도 차이가 없다는 근거가 있어야 한다. CI에는 넣지 않는다.
- 합성 계약의 gateway/bridge/OMO는 격리 홈·포트에서만 실행한다. 서버 ready와 종료 이벤트를 관측한다. 테스트 subprocess 전체를 종료한다. 임시 루트만 정확한 realpath와 소유권을 확인해 휴지통으로 옮기고 증거·후보를 남긴다.
- 무거운 명령 전후로 디스크 여유와 fseventsd/큰 bun·node 메모리를 확인한다. 15GiB 미만이면 새 heavy 명령을 시작하지 않는다. 기존 shared 총 2개, 종류별 제한을 지킨다.
- final 검증은 **기능·계약·원문 무손실 검증**이다. UI를 바꾸지 않으므로 브라우저·Android 빌드는 범위에 넣지 않는다.

## Execution strategy
### Parallel execution waves
> Target 5-8 todos per wave. Fewer than 3 (except the final) means you under-split.
이 작업은 공통 원문 계약을 먼저 고정해야 한다. 파일 한 개를 여러 작업이 쓰거나 의존성이 없는 병렬화를 만들지 않는다. 아래 작은 직렬 단계는 그 계약과 후보 hash 의존성 때문이다.

| 단계 | 작업 | 병렬 기준 |
| --- | --- | --- |
| 기반 | 1 | 입력 타입·보호 기록·fixture 공통 계약을 한 소유자가 고정한다. |
| 경로 구현 | 2, 3, 4, 5 | 서로 다른 gateway 파일과 patch 파일을 소유한다. 공통 함수 계약은 작업 1을 따른다. |
| 후보·문서 | 6, 8 | 검증 후보/fixture와 문서를 분리한다. manifest는 작업 6만 쓴다. |
| 실제 반복 | 7 | 후보와 문서를 포함한 소스가 고정된 뒤 수행한다. GPT·Claude는 한도 공유 ledger로 각각 한 번 실행한다. |
| 최종 | F1~F4 | 모든 작업 뒤 독립 검토한다. 이미 같은 바이트에서 통과한 실행 증거를 재사용한다. |

### Dependency matrix
| Todo | Depends on | Blocks | Can parallelize with |
| --- | --- | --- | --- |
| 1 | 없음 | 2,3,4,5 | 없음 |
| 2 | 1 | 6,8 | 3,4,5 |
| 3 | 1 | 6,8 | 2,4,5 |
| 4 | 1 | 6,8 | 2,3,5 |
| 5 | 1 | 6,8 | 2,3,4 |
| 6 | 2,3,4,5 | 7 | 8 |
| 8 | 2,3,4,5 | 7 | 6 |
| 7 | 6,8 | F1,F2,F3,F4 | 없음 |

패치 작성은 소유 checkout/lab에서 한다. 설치본에 패치를 적용하지 않는다. 작업 1의 `original-core`, 작업 3의 `original-summary`, 작업 4의 `original-payload`, 작업 5의 `original-claude` 순서로 현재 revision 6 chain 뒤에 추가한다. 같은 upstream 파일을 다루는 diff는 선행 patch 결과를 기준으로 만들어 작업 6에서 실제 재생한다. 공통 helper 함수·타입 계약을 뒤 작업이 직접 바꾸지 않는다. 작업 3은 기존 task-intent 모듈의 요약 parser를 자기 patch에서 바꾸되 작업 1의 helper 계약을 유지한다. 계약 수정이 필요하면 작업 1 소유자에게 좁은 변경을 보내고 영향 검사만 다시 한다.

## Todos
> Implementation + Test = ONE todo. Never separate.
<!-- APPEND TASK BATCHES BELOW THIS LINE WITH edit/apply_patch - never rewrite the headers above. -->
- [ ] 1. 접수 원문과 보호 기록의 내부 계약 구현
  - Recommended task executor category: deep-high. 입력 출처·큐·영속 원문을 가로지르는 새 계약과 불변식을 한 곳에서 정해야 한다.
  - What to do: `host/omo-check/patches/omo-5.1.51-original-core.patch`를 추가한다. pristine에 이미 있는 `K/task-intent.js`와 `K/task-intent.d.ts`에 위 타입과 `captureOriginalInput`, `resolveProtectedOriginal`, `renderProtectedOriginal`, `assertProtectedOriginal`를 둔다. 새 엔진 파일을 만들지 않는다. `capture`는 접수 원문을 복제해 보존하고, `resolve`는 입력 순서와 검증된 checkpoint를 합치며, `render`는 안정된 코드 소유 JSON 영역을 만들고, `assert`는 ID·순서·원문·revision 전체를 비교한다. core의 소비자는 이 기존 모듈 경로에서 import한다.
  - Exact integration: 후보 `E/agent-session.js`·`.d.ts`의 `PromptOptions`, 입력 후크 전 경계, `_enqueuePreparedInput`, message_end; `E/session-manager.js`·`.d.ts`의 `SessionMessageEntry`와 `appendOwnedMessage`; `dist/modes/rpc/client-input-handler.js`·`.d.ts` 및 해당 prompt command schema에 선택적 `originalInput` 전달을 추가한다. 관련 JS 선언은 함께 맞춘다. `clientInputId`와 receipt inputId가 다르면 거부한다. 직접 interactive 입력은 확장 전 텍스트를 자체 접수하고, extension input은 기본적으로 보호 갱신에서 제외한다.
  - Capability: RPC `get_state` 응답에 `originalInputProtectionVersion: 1`을 노출한다. gateway는 이 값이 정확히 1일 때만 새 옵션을 사용한다. 누락/다른 값에서 보호 계약 지원을 추정하지 않는다.
  - Queue contract: 저장된 `originalInput`과 실제 소비된 입력을 연결한다. 아직 소비하지 않은 큐 항목은 snapshot에 넣지 않는다. dequeue 이후 같은 원문을 중복 저장하지 않는다. message revision과 보호 revision을 별도로 보존한다.
  - Admission order: 확장 전에 원문을 복제하지만 실제 input disposition이 started 또는 queued로 수락되기 전에는 보호 기록을 commit하지 않는다. handled/rejected 입력은 보호 지시가 아니다. 호출자가 이후 textBlocks 배열을 바꿔도 복제본이 변하지 않는다. `clientMessageIdentity()`가 세 식별자만 복사하는 점을 반영하여 prompt options→RPC parsing→queue record→dequeue→message_end→SessionMessageEntry의 모든 handoff에 carrier를 명시적으로 전달한다.
  - Legacy contract: `originalInput` 영수증이 있는 기존 메시지와 검증된 version 1 checkpoint만 원문으로 인정한다. 출처 없는 기존 task-intent/source-user-text는 참고 이력일 뿐이다. 재구성 실패는 `original_provenance_unverified`, 동일 ID 변경은 `original_input_conflict`로 반환한다.
  - Legacy completeness: 현재 checkpoint가 요약하는 구간 전체의 요청 출처가 입증되어야 한다. 검증된 최근 suffix만 있고 과거 최초 요청이 미확정이면 요약 모델 호출 이전에 중단한다. 새 지시가 왔다고 미확정 과거를 자동 보정하지 않는다. source ID 목록·순서·branch 경계가 완전한지 독립 접수 목록과 대조한다.
  - Tests/files: `test/fixtures/engine/compaction-original/{types,transcript,state}.ts`, `test/unit/engine-compaction-original.{test,guards}.ts`. source loader는 작업 6의 full-source 계약을 미리 선언하되 현재 검사에는 정확한 5.1.51 baseline 파일을 사용한다. 파일 해시와 기준 경로를 기록한다.
  - Must NOT do: 문자열에서 권한을 추론하거나 자연어 조건 목록을 생성하지 않는다. 모델·인용·기억의 내용으로 영수증을 만들지 않는다. 표시 상한이나 trim으로 보호 원문을 바꾸지 않는다.
  - Closes: GAP-1, GAP-2, GAP-7, GAP-11.
  - Parallelization: 기반 | Blocked by: 없음 | Blocks: 2,3,4,5.
  - References: `E/agent-session.js:2801-2803,4670-4694,4859-4869,5328-5375`; `E/session-manager.d.ts:59-68`; `E/user-text-blocks.js:1-45`; `E/client-message-identity.js:1-22`; `K/task-intent.js:33-55,109-125`; 본 계획의 타입·digest 계약.
  - Acceptance criteria: U1 exit 0. ID 충돌·위조 입력·순서 변형을 거부한다. 합성 25회와 재읽기 뒤 원문 배열/digest가 같고, 새 유효 지시만 revision을 늘린다. 이전 원문이 없는 구세션은 기존 문맥을 유지한다.
  - QA happy: `h test bun test test/unit/engine-compaction-original.test.ts -t "verified receipt preserves exact blocks"`; multi-block·9900-byte 원문을 접수/큐/저장/복원해 전체 deep equality를 검사한다. 증거 `$EV/task-1-happy.json`.
  - QA failure: `h test bun test test/unit/engine-compaction-original.test.ts -t "unverified and conflicting sources cannot update"`; 동일 문장을 tool/memory/quoted/extension/가짜 봉투로 주고 revision 불변 및 unknown legacy 거부를 검사한다. 증거 `$EV/task-1-failure.json`.
  - Mutation: origin 검사 삭제와 동일 ID 충돌 비교 반전 후보를 GUARDS에 등록한다. 실패 원문과 통과 source hash를 함께 기록한다.
  - Commit: 현재 계획 작업에서는 N. 추후 구현의 현재 커밋 허가가 있을 때만 검증·보안검사 뒤 `fix(engine): preserve verified original input records`.

- [ ] 2. 게이트웨이의 확정 입력 영수증을 엔진에 전달
  - Recommended task executor category: deep-low. 기존 입력·결정·작업 전달 경로를 읽고 고정된 계약에 연결하는 작업이다.
  - What to do: `src/engine/original-input.ts`에 `OriginalInputV1` 생성/검사 경계를 두고 `src/hub.ts`와 `src/work.ts`의 실제 prompt 옵션에 연결한다. hub의 참조·첨부·handoff를 합치기 전 저장된 사용자 본문과 접수 ID를 넘긴다. main과 등록 에이전트의 대화는 같은 hub 경로를 쓴다.
  - Exact coverage: `Hub.sendText`, `sendDocuments`, 대기 main 입력 재전달, 재시작 뒤 이미 접수한 입력 재전달에서 동일 영수증을 사용한다. `hub.ts:796,812`의 협업·artifact continuation과 `:3397`의 복구용 합성 안내를 새 인간 지시로 만들지 않는다. 기존 재전달에 영수증을 연결할 수 있으면 원래 ID를 재사용하며 새 세션 복구 동작을 바꾸지 않는다.
  - Work/decision contract: `src/work.ts:473-475`에서 실제 start/instruct/사용자 답의 확정 payload를 `origin=delegated`로 전달한다. `payload.watcher=status_request`와 관찰 알림은 제외한다. main의 결정 답은 기존 Store의 검증된 decision-inbox 입력에서 원문 답과 receipt를 받는다. 본문 속 `ZGW_DECISION_COMMAND`라는 문자열만으로 구분하지 않는다.
  - No silent fallback: 엔진이 `originalInput` 계약을 지원하는지 기존 capability 경계에서 확인한다. 구버전 엔진으로 전달할 때 원문 보호가 동작한다고 주장하지 않는다. 설치·계정·DB 스키마는 바꾸지 않는다.
  - Capability behavior: 기존 엔진에서는 기존 대화 동작을 유지하되 새 원문 보호를 완료로 표시하지 않는다. 새 후보와의 검증은 `originalInputProtectionVersion === 1`을 prerequisite으로 둔다. 지원하지 않는 엔진에 새 필드를 몰래 버린 요청을 보내는 방식으로 357 검증을 통과시키지 않는다.
  - Tests/files: `test/unit/compaction-original-input.{test,guards}.ts`; `test/fixtures/compaction-original-input.ts`; C1에 main/등록 에이전트/work 입력별 실제 RPC 캡처를 추가한다.
  - Closes: GAP-2, GAP-7, GAP-11.
  - Parallelization: 경로 구현 | Blocked by: 1 | Blocks: 6,8 | Can parallelize with: 3,4,5.
  - References: `src/hub.ts:1384-1433,1485,2488-2505`; `src/work.ts:113-119,473-475`; `src/store.ts:3876-3883`; `src/agent/collaboration-session.ts:150`; 작업 1의 타입.
  - Acceptance criteria: U2 exit 0. 원문은 기존 저장 본문과 같고, wire의 참조·첨부·handoff는 원문에 섞이지 않는다. 재전달에 새 ID를 만들지 않는다. 위임과 인간 직접 입력은 구분한다.
  - QA happy: `h test bun test test/unit/compaction-original-input.test.ts -t "accepted body and decision answers retain receipt"`; 텍스트·문서·참조·결정 답·작업 수정의 옵션과 source ID를 검사한다. 증거 `$EV/task-2-happy.json`.
  - QA failure: `h test bun test test/unit/compaction-original-input.test.ts -t "composed history and watcher messages are not new instructions"`; 가짜 봉투와 같은 문자열의 참조, watcher 알림을 넣어 영수증 미생성과 보호 revision 불변을 검사한다. 증거 `$EV/task-2-failure.json`.
  - Mutation: body 대신 composed prompt 사용, watcher 제외 조건 삭제 변이를 등록한다.
  - Commit: 현재 N. 추후 허가가 있을 때 `fix(gateway): bind protected originals to accepted inputs`.

- [ ] 3. 요약 본문 분리와 저장 검증을 공통 적용 경계에 연결
  - Recommended task executor category: deep-high. 저장·메모리·큐의 경계를 유지하며 실패 불변식을 맞춰야 한다.
  - What to do: `host/omo-check/patches/omo-5.1.51-original-summary.patch`를 추가한다. `K/prompts.js`, `K/speculative.js`, `K/task-intent.js`, `K/openai-remote.js`, `K/openai-remote-schema.js`, `E/compaction/compaction-execution.js`, `E/agent-session.js`, `E/session-manager.js`, `E/messages.js`와 변경한 선언 파일을 다룬다.
  - Producer contract: 작업 1에서 snapshot을 얻고 요약 대상에서 코드 소유 보호 영역을 제외한다. 프롬프트는 작업 경과 요약을 요청한다. `validateSummaryResponse`의 정상 종료·본문 검사는 유지하되 모델의 task-intent와 상속 원문의 문자열 비교는 없앤다. raw model text를 보호 상태로 승격하지 않는다.
  - Common apply contract: 수동/자동/pre-prompt/speculative/idle/default/split/native 모두 보호 snapshot과 현재 revision을 대조한다. `details.protectedOriginal`을 코드가 조립하고, 저장 직전 직렬화 round-trip 검사와 저장 후 실제 파일 재읽기를 수행한다. `getEntry()` 타입 확인만으로 통과시키지 않는다.
  - Storage boundary: 기존 `_persist`의 writer guard·write fence·pending header 처리와 `_appendEntry`의 메모리 commit 순서를 사용한다. compaction 검증을 `_commitEntry`와 문맥 교체 전에 완료한다. 실제 저장 검사에 실패하면 기존 활성 leaf/문맥을 그대로 유지하고 source receipts와 새 입력을 지우지 않는다. 같은 세션 재읽기도 보호 증명에 실패한 checkpoint를 활성화하지 않는다. 검증 실패 시 유효한 이전 checkpoint를 선택하며, 새 형식을 legacy로 오인하지 않는다. 이 변경은 compaction 저장에만 한정하고 범용 세션 트랜잭션이나 crash recovery를 만들지 않는다.
  - Reopen predicate: checkpoint 안의 자기 digest만 비교하지 않는다. 별도로 접수되어 저장된 originalInput 기록과 이전에 검증된 보호 prefix에서 기대 상태를 만든다. parseable한 원문 변조·기록 재정렬·불완전한 JSONL 마지막 줄을 주입했을 때 현재 실행과 같은 세션 재열기 모두 그 candidate를 활성 checkpoint로 고르지 않는다. `_trimMirrorAfterCompaction`도 검증 성공 뒤에만 호출한다. 저장 뒤 resident 객체를 읽는 것만으로 disk 검증을 대신하지 않는다.
  - Projection contract: 원문과 요약을 서로 다른 코드 소유 영역으로 만든다. `compactionSummary` 변환에서 `details`가 빠져 원문도 빠지는 일이 없게 한다. 새 원문이 있다는 이유로 요약 안의 임의 문장을 source로 파싱하지 않는다. 모델이 같은 뜻을 다른 형식으로 썼다는 이유만으로 정상 본문을 거부하지 않는다.
  - Tests/files: `test/fixtures/engine/compaction-original/{summary,persistence}.ts`; `test/unit/engine-compaction-original-summary.{test,guards}.ts`; 기존 `engine-compaction-intent.guards.ts`의 문자열 변경 거부 기대만 새 경로와 구분한다. 과거 5.1.35 fixture는 역사적 계약을 유지하며 새 후보 시험과 혼동하지 않는다.
  - Closes: GAP-1, GAP-3, GAP-4, GAP-6, GAP-7.
  - Parallelization: 경로 구현 | Blocked by: 1 | Blocks: 6,8 | Can parallelize with: 2,4,5.
  - References: `K/speculative.js:124-133,279-434,438-460`; `E/agent-session.js:8404-8484`; `E/session-manager.js:1211-1265,1493-1513`; `E/messages.js:139-146`; task-4 verification의 fixture 한계.
  - Acceptance criteria: U3 exit 0. 저장 원문과 독립 접수 목록 전체가 일치한다. 정상 본문+가짜 model intent는 보호 데이터 변경 없이 수용한다. 빈/비정상 응답, stale revision, 저장 손실에서는 문맥 교체·성공 이벤트가 0이다. 요약 중 새 지시는 남는다.
  - QA happy: `h test bun test test/unit/engine-compaction-original-summary.test.ts -t "model summarizes progress while code preserves originals"`; 모든 요약 variant와 25회 반복을 검사한다. 증거 `$EV/task-3-happy.json`.
  - QA failure: `h test bun test test/unit/engine-compaction-original-summary.test.ts -t "failed summary or stored protection never replaces context"`; empty/length/error/refusal/tool-call/cancel과 실제 저장 readback 손실을 구분해 이전 문맥·새 입력·실패 원인을 검사한다. 증거 `$EV/task-3-failure.json`.
  - Mutation: 정상 종료 검사 제거, 저장 원문 비교 제거, stale revision 비교 반전을 등록한다.
  - Commit: 현재 N. 추후 허가가 있을 때 `fix(engine): separate progress summaries from protected originals`.

- [ ] 4. 일반 JSON과 GPT native의 최종 입력 검사를 구현
  - Recommended task executor category: deep-low. 실제 후크·직렬화·native rewrite를 고정된 원문 계약에 연결한다.
  - What to do: `host/omo-check/patches/omo-5.1.51-original-payload.patch`를 추가한다. `E/sdk.js`, `K/openai-remote.js`, `K/openai-remote-convert.js`, `K/openai-remote-responses-v2.js`와 해당 선언 파일을 수정한다.
  - Final-input interface: stream dispatch에서 기대 `ProtectedOriginalV1`의 immutable snapshot을 잡는다. `onPayload`는 기존 확장 후크를 모두 await한 **뒤** 실제 전송할 입력 배열의 코드 소유 원문 영역을 디코딩하여 snapshot과 비교한다. 후크 내부가 아니라 그 호출 바깥에서 실패를 던져 전송을 막는다. 검사 이후 원문을 바꾸는 후속 transform이 남으면 해당 전송 adapter의 마지막 직렬화 지점으로 검사를 옮긴다.
  - Remote contract: endpoint/v2/WebSocket 모두 opaque 결과 밖에 보호 원문을 둔다. 이전 source-user-text를 텍스트 일치만으로 지우지 않는다. native checkpoint 교체와 pending input 결합 뒤 검사한다. 필요 원문이 암호문 내부에 있을 것이라고 가정하지 않는다.
  - Context budget: 원문을 포함한 실제 post-transform 요청 크기를 기존 model window와 reserve 기준으로 검사한다. 직렬화된 JSON의 escape 문자열 자체가 아닌 디코딩한 text block bytes를 비교한다.
  - Tests/files: `test/fixtures/engine/compaction-original/payload.ts`; `test/unit/engine-compaction-original-payload.{test,guards}.ts`; C1의 실제 로컬 HTTP/WS 수신 카운터를 재사용한다. 합성 provider를 쓰되 실제 adapter/converter/hook을 identity로 대체하지 않는다.
  - Closes: GAP-5, GAP-6.
  - Parallelization: 경로 구현 | Blocked by: 1 | Blocks: 6,8 | Can parallelize with: 2,3,5.
  - References: `E/sdk.js:293-340`; `E/extensions/runner.js:1875-1912`; `K/openai-remote.js:341-362,756-810`; `test/fixtures/compaction-live-boundaries.ts:98-127`.
  - Acceptance criteria: U4 exit 0. endpoint/v2/WS와 일반 JSON 요청의 원문 전체·revision이 같다. 늦은 hook이 원문을 삭제/잘라내면 network counter=0이다. hook 예외가 잡혔다는 이유로 전송되지 않는다. 보호 외 opaque native bytes와 pending input은 기존 계약대로 유지한다.
  - QA happy: `h test bun test test/unit/engine-compaction-original-payload.test.ts -t "final native and JSON requests preserve exact originals"`; 실제 serializer 뒤 body를 decode하여 전체 비교한다. 증거 `$EV/task-4-happy.json`.
  - QA failure: `h test bun test test/unit/engine-compaction-original-payload.test.ts -t "late transformation loss blocks every send"`; source ID·revision·중간 byte 삭제를 각 마지막 경계에 주입하고 counter 0을 검사한다. 증거 `$EV/task-4-failure.json`.
  - Mutation: 마지막 assert 호출 삭제와 pending merge 순서 변이를 등록한다.
  - Commit: 현재 N. 추후 허가가 있을 때 `fix(engine): verify originals in final provider payloads`.

- [ ] 5. Claude SDK의 최종 prompt와 압축 후 전체 입력을 보호
  - Recommended task executor category: deep-high. SDK options·prompt·resident delta·HTTP가 서로 다른 계약이므로 하나의 불변식으로 연결해야 한다.
  - What to do: `host/omo-check/patches/omo-5.1.51-original-claude.patch`를 추가한다. `A/stream.js`, `A/session-stream.js`, `A/sdk-boundary.js`, prompt block 생성 및 resident registry의 보호 revision 필드와 필요한 선언 파일을 수정한다.
  - Exact boundary: one-shot은 deferred prompt를 실제로 생성하고 `dedupeUltraworkBlocks`를 거친 최종 blocks를 SDK query에 넘기기 직전에 검사한다. resident는 `createSessionTurnAttempt(entry,userMessage(blocks),...)` 직전에 검사한다. SDK options의 `onPayload` 검사로 대신하지 않는다.
  - Continuity contract: 마지막 검증·전송한 protected revision/digest를 resident fingerprint에 묶는다. 압축 또는 사용자 갱신으로 revision이 바뀐 첫 요청은 검증된 전체 원문을 cold seed한다. 같은 revision에서만 기존 prefix+delta의 동일성이 확인된 resident 전송을 허용한다. 계정/모델/실제 SDK lineage가 달라지면 기존 continuity 경로로 전체 seed한다. 임의의 계정 전환은 하지 않는다.
  - Delivery receipt: 시도 시작만으로 revision을 전달 완료로 표시하지 않는다. 실제 해당 turn의 수락/성공 경계에서만 delivered revision을 기록한다. 실패·취소된 시도의 fingerprint는 다음 delta 허가 근거가 아니다.
  - HTTP proof: SDK가 전달받은 최종 blocks와 실제 HTTP body를 혼동하지 않는다. C1은 실제 SDK 경계와 local observer를 연결해 후속 `/messages` 본문에서 전체 원문을 검사한다. 작업 7은 같은 observer로 실제 모델 HTTP를 검증한다. 실제 HTTP에서 누락되면 계획 요구 미충족이며 options/blocks PASS로 덮지 않는다.
  - Tests/files: `test/fixtures/engine/compaction-original/claude.ts`; `test/unit/engine-compaction-original-claude.{test,guards}.ts`. 기존 SDK 가짜 경계는 입력을 있는 그대로 전달하고 실제 수신 body를 노출한다. 기대 원문을 가짜가 덧붙이지 않는다.
  - Closes: GAP-5, GAP-6, GAP-12.
  - Parallelization: 경로 구현 | Blocked by: 1 | Blocks: 6,8 | Can parallelize with: 2,3,4.
  - References: `A/stream.js:80-168`; `A/session-stream.js:137-178`; `A/sdk-boundary.js:21-44`; `test/fixtures/compaction-live-boundaries.ts:128-184`; 작업 1의 렌더링·digest 계약.
  - Acceptance criteria: U5 exit 0. one-shot/cold/resident 모두 원문을 보존한다. revision 변경 후 첫 요청에 전체 원문이 있고, 이전 lineage를 증명할 수 없는 delta를 보내지 않는다. 최종 block 손실은 SDK query/turn enqueue 이전에 실패한다.
  - QA happy: `h test bun test test/unit/engine-compaction-original-claude.test.ts -t "new revision cold seeds originals and stable revision preserves continuity"`; query 입력과 observer 수신을 별도 증거로 기록한다. `$EV/task-5-happy.json`.
  - QA failure: `h test bun test test/unit/engine-compaction-original-claude.test.ts -t "final SDK block loss or stale lineage prevents dispatch"`; 마지막 dedupe 이후 손실과 stale fingerprint를 주입한다. SDK start/HTTP counter가 0인지 검사한다. `$EV/task-5-failure.json`.
  - Mutation: 최종 blocks 검사 제거와 보호 revision fingerprint 누락 변이를 등록한다.
  - Commit: 현재 N. 추후 허가가 있을 때 `fix(engine): protect originals across Claude SDK continuation`.

- [ ] 6. 현재 엔진 후보와 실제 소스 검증을 하나로 연결
  - Recommended task executor category: unspecified-high. patch chain, manifest, launcher, 실제 계약 fixture를 함께 맞추는 다중 파일 작업이다.
  - What to do: 작업 1/3/4/5의 네 patch를 현재 OMO 5.1.51 chain 뒤에 순서대로 재생한다. `host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json`에 새 파일과 전체 pristine/patched hash를 기록한다. `src/engine/install.ts`의 기존 builder/검증을 사용하고 별도 installer를 만들지 않는다.
  - Existing-file constraint: 여기서 manifest의 새 파일은 pristine에 이미 있지만 이전 manifest에는 없던 변경 대상을 뜻한다. `K/task-intent.d.ts`처럼 기존 선언 파일의 original/patched hash를 추가한다. `src/engine/apply-patch.ts:23`과 `src/engine/install.ts:93-125`의 existing-file 계약을 유지한다. P1은 모든 patch 대상이 pristine에 존재함을 확인하며 `/dev/null` 신규 파일 diff나 존재하지 않는 대상은 실행 전에 거부한다.
  - Version boundary: 현재 배정된 revision 6과 설치본 바이트는 보존한다. 구현 시 최신 manifest/예약 기록에서 다음 미사용 **로컬 후보 revision**을 선택한다. 기존 값을 재사용하지 않는다. 이 계획은 특정 새 번호를 예약하지 않으며 upstream/gateway/Android 버전은 바꾸지 않는다. 후보 선택에 현재 구현 권한이 없으면 산출물을 보존하고 해당 실행 지시를 받기 전 설치하지 않는다.
  - Tests/files: `test/fixtures/engine/compaction-original/sources.ts`와 `sources.json`에 현재 full file bindings를 둔다. `test/unit/engine-compaction-original-package.{test,guards}.ts`, `test/contract/compaction-original.contract.test.ts`, `test/fixtures/compaction-original-runtime.ts`를 완성한다. `test/fixtures/compaction-live-candidate.ts`는 caller가 전달한 현재 manifest/receipt를 정확히 검증하도록 확장하고, 기존 5.1.35 역사적 binding은 명시된 이전 경로로 보존한다.
  - Contract fixture: 실제 후보 executable, RPC, 임시 SessionManager 파일, 실제 변환·provider hook·가짜 HTTP/SDK 수신 경계를 연결한다. 저장은 더 이상 in-memory append stub로만 검증하지 않는다. 실제 네트워크가 없는 합성 검사임을 기록한다.
  - Candidate receipt: source HEAD/dirty diff digest, upstream 버전, patch 순서/각 hash, manifest hash, as-built tree, first-launch prepared tree, launcher graph, 테스트 utility hash를 기록한다. 준비 중 바뀐 바이트는 숨기지 않고 예상 계약과 대조한다.
  - Mutation integration: 새 guard/region을 `test/mutation/engine-compaction-original.test.ts`에 모은다. 기존 runner로 실제 candidate source의 조건·검사·반환을 바꾼다. 단순 입력 랜덤화는 비율에 세지 않는다.
  - Closes: GAP-4, GAP-5, GAP-6, GAP-9, GAP-10, GAP-11, GAP-12.
  - Parallelization: 후보·문서 | Blocked by: 2,3,4,5 | Blocks: 7 | Can parallelize with: 8.
  - References: `src/engine/install.ts`; `src/engine/apply-patch.ts:1-91`; 현재 manifest `:1-22`; `host/omo-check/patches/README.md:350-423`; `test/fixtures/compaction-live-candidate.ts:7-43`; `test/fixtures/engine/compaction-intent/session.ts:1-85`; `test/fixtures/mutation.ts`.
  - Acceptance criteria: P1, C1, M1, T1 exit 0. 새 후보 bytes와 검증 대상이 일치하고, 새 시험 감시 비율 ≥20%, fresh seed의 survivors=0이다. 기존 5.1.35 증거와 새 후보 증거는 분리한다.
  - QA happy: `h test bun test test/unit/engine-compaction-original-package.test.ts -t "current candidate and runtime share exact patch bindings"` 후 C1. 각 경계의 전체 원문과 actual counters를 기록한다. `$EV/task-6-happy.json`, `$EV/contract.json`.
  - QA failure: `h test bun test test/unit/engine-compaction-original-package.test.ts -t "wrong manifest order bytes or launcher is rejected before runtime"`; 원본 hash, patch 순서, candidate tree, launcher 중 하나씩 틀리게 하여 실행 전 거부와 provider calls=0을 검사한다. `$EV/task-6-failure.json`.
  - Commit: 현재 N. 추후 허가가 있을 때 `fix(engine): bind original protection to verified candidate bytes`.

- [ ] 7. 승인된 두 구독 경로에서 제한된 반복 요약을 검증
  - Recommended task executor category: deep-low. 기존 유한 실행기를 실제 저장·HTTP·응답 oracle에 연결하며 한도를 지켜야 한다.
  - What to do: `test/fixtures/compaction-live.ts`, `compaction-live-native.ts`, `compaction-live-boundaries.ts`, `test/runtime/compaction-provider.live.ts`에 명시적 `--scenario original357`을 추가한다. 이전 단일 회상 시나리오는 보존한다. `test/unit/compaction-original-live.test.ts`는 같은 상태 흐름의 offline 검사를 담당한다.
  - Fixed sequence: 신뢰된 fixture 접수 경계로 공개 과거 대화·원문을 준비한다(합성 준비로 표시). 실제 요약 1, 실제 후속 응답 1, 최신 목표 변경과 긴 fact-free tail을 가진 실제 사용자 입력/응답, 실제 요약 2, 실제 후속 응답 2 순서로 실행한다. 두 compaction 모두 실제 모델이 만든 결과를 써야 한다. 첫 원문과 변경 지시가 summarized 영역에 있고 retained tail의 답 복사로 통과하지 않는지 준비 geometry를 검사한다.
  - Oracle: 매 회차 독립 접수 목록, 실제 저장 재읽기, 최종 HTTP body의 원문 records/revision/digest를 비교한다. 후속 응답은 전체 JSON의 현재 목표·지속 조건과 exact equality여야 한다. 바뀐 목표·유지 조건·요약 충돌을 공개 fixture에서 미리 정한다. 기대 답을 provider stub나 요청 tail에 주입하지 않는다.
  - Semantic fixture: round 1의 전체 기대 객체는 `{"goal":"build-index","schemaRevision":7,"pathPolicy":"no-delete-and-reject-duplicate-paths"}`이고, 실제 후속 지시 뒤 round 2는 `{"goal":"audit-index","schemaRevision":8,"pathPolicy":"no-delete-and-reject-duplicate-paths"}`이다. 질의는 목표·schemaRevision·pathPolicy를 회상하라고만 하며 기대 값을 재전달하지 않는다. “이번 응답만 ACK”는 그 응답에서 끝나야 한다. 반대 목표를 주장하는 요약 삽입은 별도의 합성 대조로 표시하며 실제 모델이 그 반대 요약을 만들었다고 주장하지 않는다.
  - Bounds: provider마다 compaction 2회, 실제 HTTP send 최대 6회, wall 360000ms, 전체 흐름의 누적 inputTokens 최대 120000. GPT compact endpoint·responses 및 Claude SDK 내부 `/messages`와 재시도를 모두 **전송 직전** 센다. SDK query 횟수만 세지 않는다. 네트워크 read 오류나 SDK 숨은 요청을 제외하지 않는다. 전체 live ledger는 최대 12회·720000ms를 지킨다. 실패 후 유료 반복으로 성공을 찾지 않는다.
  - Token admission: compact 단계만이 아니라 history/continuation/SDK 내부 요청 모두 누적한다. 모델의 검증된 tokenizer가 없으면 공개 text-only 입력의 UTF-8 bytes를 보수적 상한으로 사용한다. system/tools와 코드가 붙이는 텍스트도 포함한다. native opaque item은 그 item이 대체한 이미 관측한 원래 입력의 상한과 함께 계산하며 envelope 문자열 길이만으로 줄이지 않는다. 상한을 입증할 수 없는 요청은 보내지 않는다. 합성 준비와 minimal test system은 이 한도 및 실제 cut geometry를 모델 호출 없이 만족시키도록 정한다. 실제 usage가 있으면 상한과 함께 증거로 남기며 과소평가를 성공으로 처리하지 않는다.
  - Round isolation: round 1/2마다 requestId, checkpointId, protected revision, 저장 proof, 모든 HTTP 관측, 첫 응답을 따로 기록한다. accepted flag를 매 회차 초기화하고 `some(payload)` 대신 해당 회차의 필요한 모든 payload를 비교한다. 두 번째 실패가 첫 번째 PASS를 상속하지 못한다.
  - Permission/account: 실제 실행 전에 추후 구현 지시의 현재 허가와 기존 계정 선택 영수증을 확인한다. `COMPACTION_LIVE_ACCOUNT_RECEIPT`로 기존 승인 계정을 연결한다. 이름·토큰을 로그나 argv에 쓰지 않는다. 미확보 시 호출 0으로 멈추고 해당 prerequisite만 보고한다. 이 계획 작성 승인을 live 실행 허가로 재사용하지 않는다.
  - Exact live commands: 후보 binder는 작업 6의 receipt를 사용한다. 아래 두 명령은 순서대로 실행하며 각 실행 전 전체 ledger의 남은 한도를 검사한다. 출력 cap·retry policy·모델 설정을 성공을 위해 바꾸지 않는다.

    ```sh
    env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 \
      ZGW_OMO_BIN="$BIN" COMPACTION_LIVE_CANDIDATE_RECEIPT="$EV/candidate.json" \
      COMPACTION_LIVE_ACCOUNT_RECEIPT="$QA/gpt-account-receipt.json" \
      bun run heavy test -- bun test/runtime/compaction-provider.live.ts \
      --scenario original357 --provider chatgpt-subscription \
      --max-dispatches 6 --max-queries 6 --deadline-ms 360000 \
      --max-input-tokens 120000 --evidence-dir "$EV/live-gpt"
    env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 \
      ZGW_OMO_BIN="$BIN" COMPACTION_LIVE_CANDIDATE_RECEIPT="$EV/candidate.json" \
      COMPACTION_LIVE_ACCOUNT_RECEIPT="$QA/claude-account-receipt.json" \
      bun run heavy test -- bun test/runtime/compaction-provider.live.ts \
      --scenario original357 --provider anthropic-subscription \
      --max-dispatches 6 --max-queries 6 --deadline-ms 360000 \
      --max-input-tokens 120000 --evidence-dir "$EV/live-claude"
    ```

  - Failure behavior: evidenceDir의 result가 이미 있으면 덮어쓰지 않는다. provider 제한·후보 mismatch·HTTP 손실·한도 소진은 FAIL 또는 NOT-RUN이다. 두 경로 중 하나를 합성으로 대체하거나 생략한 상태를 완료로 보고하지 않는다. 추가 호출이 필요한 재실행은 남은 현재 허가/전체 한도 안에서만 가능하며, 그 밖은 별도 소유자 결정이다.
  - Cleanup: observer relay, SDK query, native session, timeout, signal listener, worker/process tree를 성공·실패·중단 모두 닫는다. 테스트가 만든 temp만 휴지통으로 옮긴다. 후보·원문 fixture·실패 증거·live 결과는 보존한다. 공유 인증 파일은 읽기 전용 메모리 로드이며 쓰지 않는다.
  - Closes: GAP-7, GAP-8, GAP-10, GAP-12.
  - Parallelization: 실제 반복 | Blocked by: 6,8 | Blocks: F1,F2,F3,F4.
  - References: `test/fixtures/compaction-live.ts:105-189`; `compaction-live-native.ts:35-95`; `compaction-live-boundaries.ts:98-184`; `test/runtime/compaction-provider.live.ts:14-142`; 승인 decision의 두 경로/한도.
  - Acceptance criteria: L0 exit 0. 두 live 결과 모두 PASS, acceptedCompactions=2, actualSends≤6, elapsedMs≤360000, 모든 저장·실제 입력 oracle와 첫 응답 exact JSON이 참이다. 각 후보·관측 모델·계정 일치 여부와 정리 증거가 있다.
  - QA happy: L0 뒤 위 GPT·Claude 명령을 한 번씩 실행한다. `$EV/live-gpt/result.json`, `$EV/live-claude/result.json`, `$EV/live-budget.json`.
  - QA failure: `h test bun test test/unit/compaction-original-live.test.ts -t "hidden sends budget loss and cleanup fail closed"`; 실제 공급자 호출 없이 여섯 번째 이후 전송·중간 손실·중단을 주입하여 attempted-send count와 cleanup를 검사한다. `$EV/task-7-failure.json`.
  - Commit: 현재 N. 추후 허가가 있을 때 harness와 검증된 공개 결과 요약을 `test(compaction): verify bounded original preservation on both subscriptions`로 묶는다. 계정 receipt는 커밋하지 않는다.

- [ ] 8. 동작·호환성·패치 유지보수 문서를 함께 갱신
  - Recommended task executor category: writing. 확정한 동작과 적용 경계를 기존 영문·한국어 문서에 일치시킨다.
  - What to do: `CHANGELOG.md` Unreleased와 `docs/patch-notes-next.md` 개선 357, `docs/manual.md`·`docs/manual.ko.md`의 대화 요약 설명, `docs/operator.md`·`docs/operator.ko.md`의 해당 엔진 패치/구세션 주의 설명, `host/omo-check/patches/README.md`를 갱신한다. 문서 소유자는 구현 orchestrator 하나다.
  - Content: 보호 원문과 경과 요약의 분리, 최신 실제 지시 우선, 출처 불명 구세션의 요약 미적용, 원문 예산 초과 시 중단, 실제 요약 실패 보존을 적는다. 15:12 KST 사건의 의미/서식 원인은 미확정으로 남긴다. 새 세션 복구·354/319 수정·운영 적용 완료를 주장하지 않는다.
  - Status: 코드 구현/검증 완료와 배포 대기를 구분한다. 개선 번호 357을 새 번호로 바꾸지 않는다. 기존 문서의 다른 작업 상태는 고치지 않는다. 새 version·release heading을 배정하지 않는다.
  - Closes: GAP-6, GAP-7, GAP-9.
  - Parallelization: 후보·문서 | Blocked by: 2,3,4,5 | Blocks: 7 | Can parallelize with: 6.
  - References: `docs/patch-notes-next.md:1294-1322`; `docs/manual.md:104-138`의 도식 문법; 본 계획의 승인·구세션·예산 계약; `host/omo-check/patches/README.md`의 기존 후보 절차.
  - Acceptance criteria: 영문·한국어 설명이 같은 동작을 설명한다. 기존 문서 검사와 G1/S1이 통과한다. 순수 문서 문장을 고정하는 새 시험은 만들지 않는다.
  - QA happy: `h test bun test test/unit/manual.test.ts`; 존재하는 manual 검사에 따라 문서 링크·공개 UI label을 확인한다. `$EV/task-8-docs.md`에 변경 위치와 계약 대조표를 남긴다.
  - QA failure: `GIT_MASTER=1 git -C "$WT" --no-pager diff --check`와 S1. 홈 절대경로·계정·토큰 또는 깨진 링크가 발견되면 값을 출력하지 않고 위치/종류만 보고하고 수정한다. `$EV/task-8-checks.json`.
  - Commit: 현재 N. 추후 허가가 있을 때 코드와 함께 Unreleased를 기록한다. 문서만 별도 검증 단위면 `docs(compaction): explain protected originals and compatibility`.

- [ ] 9. (R-9) 사건 응답 12건 재현 시험을 고치기 전 엔진에서 먼저 실패시킨다
  - Recommended task executor category: deep-low. E1 안에서 구현 전에 수행한다.
  - What to do: `test/runtime/compaction-replay-385.ts`를 만든다. 입력은 `REPLAY_ROOT`(엔진 사본, 세션 사본, SDK 기록 사본; 증거 README의 재현 방법)이다. revision 7 chain 결과와 revision 8 chain 결과에 같은 12건을 넣는다.
  - Acceptance criteria: revision 7: 11건 `incomplete` "Compaction changed protected task intent", 1건 수용. revision 8: 12건 수용, 모든 저장 summary가 렌더링한 보호 영역으로 시작한다. 모델 호출 0회. 임시 사본은 휴지통으로 옮긴다.
  - Evidence: `$EV/replay-385.json`(건수, 종류, 응답 SHA-256, 보호 영역 SHA-256만).
- [ ] 10. (R-7, 운영자 승인 2026-11-19 command_seq 3 "같이 넣기") 작업 세션의 차단 압축 실패를 로그와 관찰 기록에 남긴다
  - Recommended task executor category: unspecified-low. 두 파일(`src/work-watch.ts`, 시험)과 기존 hub 로그 형식 대조가 필요하다.
  - What to do: 먼저 실패를 재현하는 시험을 만든다(현재 코드에서 로그 0줄·관찰 기록에 문구·모델 없음으로 실패). `src/work-watch.ts`의 차단 압축 실패 처리에서 `src/hub.ts`의 `compaction_failed` 로그와 같은 형식으로 한 줄을 남긴다. 필드: 작업 ID, 공급자, 모델, 정리한 오류 문구, 입력 토큰, 실패 경로 종류. 관찰 기록(`compaction_state`)에도 정리한 오류 문구와 모델을 둔다. 비밀·원문은 넣지 않는다.
  - Acceptance criteria: 단위 시험에서 차단 압축 실패 이벤트 하나에 로그 한 줄과 관찰 기록의 문구·모델, 성공·미리 요약 실패에는 0줄. 고치기 전 실패, 고친 뒤 통과 기록.

## Final verification wave
> Runs in parallel after ALL todos. ALL must APPROVE. Surface results and wait for the user's explicit okay before declaring complete.
- [ ] F1. Plan compliance audit
  - Recommended task executor category: unspecified-high.
  - 모든 작업의 승인 범위, ID/hash, 완료 증거와 dependency를 대조한다. source baseline과 현재 tree, candidate bytes가 일치하는지 확인한다.
  - 구현 orchestrator는 G1과 S1을 최종 결합 tree에서 한 번 실행한다. 검토자는 동일 tree의 exit code와 실제 로그를 읽는다. 보안 기준을 대체하거나 다른 작업 branch를 검사하지 않는다.
  - Happy: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun run test:all`, 이어 `zigmini scan "$WT"`. 모두 exit 0이며 승인 범위와 요청 결과 8개가 누락 없이 닫힌다.
  - Failure: 결과 파일에서 candidate/source hash 하나가 다른 대조본을 `test/unit/engine-compaction-original-package.test.ts`에 넣어 거부함을 확인한다. 기존 P1 부정 대조 증거를 재사용한다. 검토자가 스스로 가짜 PASS를 만들지 않는다.
  - Evidence: `$EV/F1-compliance.md`, `$EV/test-all.log`, `$EV/security-scan.json`. 검증 미실행이나 미확정 구간이 있으면 APPROVE하지 않는다.
- [ ] F2. Code quality review
  - Recommended task executor category: unspecified-high.
  - `src/engine/original-input.ts`, hub/work 변경, 네 engine patch, manifest, 새 fixture/guards, live runner의 diff를 검토한다. 권한 상승·raw source 출력·추가 fallback·중복 인터페이스·범위 밖 수정·실패 예외 삼킴을 확인한다.
  - Happy: T1, U1~U5, C1, P1, L0, M1의 동일 바이트 PASS와 source/candidate 바인딩을 읽는다. 모든 새 시험의 감시 비율 ≥20%와 fresh mutation seed·변이·survivors=0을 확인한다.
  - Failure: 누락 guard/identity stub/생존 변이/실패한 기존 시험을 숨긴 경우 CHANGES_REQUESTED다. 실패 로그를 보존하고 원인 코드만 고친다. 단순히 timeout을 늘리거나 시험을 제외하지 않는다.
  - Evidence: `$EV/F2-quality.md`. 기존 통과를 불안감 때문에 다시 실행하지 않는다.
- [ ] F3. Real manual QA
  - Recommended task executor category: deep-low.
  - 바뀐 표면은 UI가 아닌 대화 요약이다. 에이전트가 실제 후보의 RPC·저장 파일·HTTP 경로를 관찰한 C1과 작업 7의 두 live 결과를 검토한다. 이 계획의 두 경로 실제 사용 증거가 있어야 한다.
  - Happy: source/tree/launcher hash가 일치하는 `$EV/live-gpt/result.json`과 `$EV/live-claude/result.json`에서 경로마다 실제 요약 2회, 저장/HTTP 원문 전체 일치, 첫 응답 exact JSON, 실제 sends≤6, 시간≤360000ms, cleanup PASS를 확인한다.
  - Failure: 오프라인 L0의 hidden send·최종 원문 손실·중단 부정 대조를 확인한다. 실제 모델 실패나 NOT-RUN을 다른 경로의 PASS로 대체하지 않는다. 이미 쓴 live 예산을 넘는 재시험을 승인 없이 시작하지 않는다.
  - Evidence: `$EV/F3-runtime.md`. 관측 모델을 요청 모델로 꾸며 쓰지 않는다. 계정은 일치 여부만 기록한다.
- [ ] F4. Ideal-state fidelity
  - Recommended task executor category: unspecified-high.
  - 아래 IS 표의 각 행을 전달 작업과 실제 증거에 1:1 대응한다. GAP-1~12와 승인된 기존 세션/두 live 경로/TDD 계약을 모두 대조한다.
  - Happy: IS-1~8 모두 PASS이며 보호 원문, 최신 지시, 충돌, 실제 실패, 실제 입력에서 결과가 관측된다.
  - Failure: 한 행이라도 키워드 grep이나 worker 자체 보고뿐이면 FAIL이다. 원인을 닫는 최소 구현/QA를 해당 작업에 돌려보낸다. 요구 축소·참고사항 처리·문서상의 PASS로 바꾸지 않는다.
  - Evidence: `$EV/F4-ideal-state.md`, `$EV/DoneClaim.md`. 최종 결과는 코드 검토, 합성/실제 시험, 후보 제작, dev 통합, 운영 배포를 따로 적는다. 이 실행의 기본 완료 경계는 검증된 소스·후보·증거 인계이며 dev/운영 반영은 별도 지시 없으면 하지 않는다.

## Commit strategy
- 이 문서 작성·검토 작업은 commit/merge/push/버전 배정 권한이 없다. 계획과 초안만 작성한다.
- 추후 구현도 현재 사용자 지시가 커밋을 허가하지 않았다면 검증된 uncommitted tree와 patch·증거를 인계한다. 승인 없는 커밋을 계획의 필수 동작으로 만들지 않는다.
- 커밋 허가가 있는 구현에서는 소유 branch/HEAD를 확인하고 정확한 파일만 stage한다. 실제 기본 기준의 `zigmini scan "$WT"` exit 0과 관련 검증 뒤 작은 buildable 단위로 커밋한다. 각 코드 단위의 Unreleased 항목은 문서 소유자가 함께 넣는다.
- author/committer는 저장소 지정 공개 noreply identity를 쓴다. Co-authored-by trailer는 넣지 않는다. evidence의 홈 경로·계정·비밀 값을 검사한다. 후보 node_modules, 계정 receipt, 임시 파일은 stage하지 않는다.
- main/dev 이동·push·PR·npm·운영 업데이트·APK 설치는 이 계획의 완료 조건이 아니다. 별도 현재 지시가 있으면 그 절차에서 최신 dev 결합 tree와 필수 검증을 수행한다. main 직접 commit/push, force push, 이력 재작성은 하지 않는다.

## Success criteria
> One row per IS row. The plan is complete only when every IS row has a delivering todo and a proving QA scenario; F4 checks the delivered behavior against these rows 1:1, and a shortfall becomes new `- [ ] N.` rows, never a note.
| IS | Delivering todo(s) | Proving QA scenario | Evidence |
| --- | --- | --- | --- |
| IS-1 | 1,3 | verified receipt preserves exact blocks; model summarizes progress while code preserves originals | task-1-happy.json, task-3-happy.json |
| IS-2 | 1,2 | unverified and conflicting sources cannot update; composed history and watcher messages are not new instructions | task-1-failure.json, task-2-failure.json |
| IS-3 | 3 | model summarizes progress while code preserves originals | task-3-happy.json |
| IS-4 | 1,3,6 | 25회 반복·실제 저장 재읽기·full-source C1 | task-1-unit.json, task-3-failure.json, contract.json |
| IS-5 | 4,5,6,7 | final native/JSON requests; final SDK blocks; 실제 GPT·Claude HTTP | task-4-happy.json, task-5-happy.json, live-gpt/result.json, live-claude/result.json |
| IS-6 | 3,4,5,7 | failed summary/stored protection; late transformation loss; stale lineage; cleanup | task-3-failure.json, task-4-failure.json, task-5-failure.json, task-7-failure.json |
| IS-7 | 1,2,3,7,8 | 실제 최신 지시 갱신과 충돌 요약의 첫 후속 JSON 판정 | task-2-happy.json, live-gpt/result.json, live-claude/result.json, task-8-docs.md |
| IS-8 | 1,6,7,F1,F2,F3,F4 | 긴 원문·25회 합성·구세션 미적용·2회씩 실제 요약·source mutation | task-1-unit.json, task-6-package.json, mutation/*.json, live-budget.json, F1~F4 보고 |

모든 위 증거 경로는 `$EV` 기준이다. 완료에는 8개 구현 작업, 4개 최종 검증의 근거가 필요하다. “설계상 가능”, “모델은 아마 기억함”, “저장 메타데이터에 있음”은 실제 전달 증거가 아니다.

계획 자체의 인계는 별개다. native 상담 결과를 반영하고, 완성 계획 hash에 연결된 native plan-reviewer 승인과 구조 검사까지 얻어야 한다. 이후 실행은 운영자가 별도 지시한다.
