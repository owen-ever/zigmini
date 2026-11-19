# A. 패치 엔진 압축 흐름 (5.1.51-zgw.6)

파일 기준: `~/.zigmini/omo/5.1.51-zgw.6/node_modules/@code-yeongyu/senpi/dist/core/extensions/builtin/compaction/`. 줄 번호는 이 설치본 기준입니다.

## 1. 시작 조건

| 경로 | 위치 | 조건 | 결과 |
| --- | --- | --- | --- |
| 차례 시작 전 hard limit | `index.js:490-497` | `policy.isAtHardLimit` (창 - 예약 토큰 초과) | `applyBlockingCompaction(EMERGENCY)`; 실패하면 `ctx.abort("system")`로 그 차례 중단 |
| 차례 시작 전 임계값 | `index.js:499-517` | 차단기 열림 아님, 압축 켜짐, `shouldTriggerCompaction` 참, grace band 연기 아님 | `applyBlockingCompaction(PROACTIVE)`; 실패하면 그 차례 중단(`:517`). 엔진 로그 `threshold_trigger` |
| 차례 시작 전 미리 요약 | `index.js:526-533` | 임계값 아래, lead 구간 진입(`shouldStartSpeculativeCompaction`) | `startSpeculativeCompaction` (`:194`); 로그 `speculative_started` |
| 차례 끝 idle | `index.js:606-650` | `idle.shouldRunIdleCompaction` 또는 `resolveIdleWarmAction`이 start/replace | 미리 요약 시작 + `armIdleApply`(`:110`); 끝났을 때 아직 idle이고 임계값 이상이면 바로 적용(로그 `idle_applied`) |
| 엔진 core 경로 | `index.js:337-397` (`session_before_compact`) | 엔진 본체의 압축(수동, 공급자 overflow 등) | warm 작업을 넘겨받거나 새로 요약 |
| 문맥 이벤트 축소 | `index.js:556-570`, `context-reduction-lifecycle.js:98` | 차단기 열림 상태에서 요청 직전 | 결정적 축소(로그 `breaker_deterministic_fallback`), 세션 압축은 아님 |

차단기: 연속 실패 3번이면 열리고 60초 뒤 닫힙니다(`circuit-breaker.js:1-2`). 성공 1번이면 0으로 돌아갑니다.

## 2. 차단 압축 (`applyBlockingCompaction`, `index.js:272-335`)

1. 압축 꺼짐 또는 요약 모델 차단(quota·account_blocked) → 결정적 resume slice 적용(`:275-283`). 이번 사건과 무관.
2. 차단기 열림·턴 상한 → `provider` 실패(`:287-288`).
3. 미리 만든 작업(`speculativeJob`)이 있으면 그 결과와 실패를 그대로 넘겨받습니다(`:289-301`). 새 요청을 보내지 않습니다. 작업이 아직 돌면 끝날 때까지 기다립니다.
4. 없으면 새 스냅샷(`origin: "blocking"`)으로 요약을 만듭니다(`:304-322`).
5. 결과를 `applyGeneratedCompaction`(`speculative.js:438-`)으로 적용합니다. 세대·revision·anchor가 다르면 `stale`.
6. 예외는 `compactionFailure`(`speculative.js:106`)로 정리해 `endCompaction`에 "Compaction failed; previous context retained"와 함께 넘기고, 차단기에 실패 1번을 더합니다(`index.js:327-334`). 게이트웨이 작업 감시자는 이 `compaction_end`를 보고 `compaction_failed`로 판정합니다(dev `src/work-watch.ts:442-451`).

## 3. 요약 생성 (`runExtensionCompaction`, `speculative.js:260-`)

1. `selectSummaryModel`(`:229-245`): 프롬프트를 만듭니다. `taskIntent`는 `resolveInheritedTaskIntent(branchEntries)`(`task-intent.js:33-56`)입니다. 마지막 요약 항목의 `summary` 본문에서 `<task-intent>` 블록을 그대로(상한 없이) 꺼냅니다(`:46`).
2. 프롬프트(`prompts.js:209-213`): 이전 요약이 있으면 update 경로입니다. 블록을 넣고 바로 뒤에 "Immutable provenance of the original task. Do not rewrite it. Newer explicit user steering overrides it."(`:7-14`)를 붙입니다. 출력 지시는 `<task-intent>…</task-intent>`와 `<summary>…</summary>` 두 블록입니다. 시스템 R3는 "Latest explicit user steering governs the current goal and next action."(`:22`)입니다.
3. 요약 모델: `context.getCompactionModel(inputTokens)`(`:243`). 이번 사건은 `anthropic-subscription/claude-sonnet-5-5`(Claude SDK 경로).
4. quota·account_blocked면 다음 후보 모델로 한 번 옮깁니다(`:260-278`). 그 밖의 실패는 그대로 던집니다.
5. 재시도는 차단 경로(`blocking`, `core-route`)의 일시 오류만 합니다(`:336`). 미리 요약은 재시도하지 않습니다.

## 4. 응답 검사와 실패 조건

| 순서 | 위치 | 실패 조건 | 실패 종류 | 이번 사건 |
| --- | --- | --- | --- | --- |
| 1 | `speculative.js:368-389` | 공급자 `error` 응답, 거절 | 원인별(quota, refused, `upstream_stream_truncated`→`incomplete` `:103` 등) | 없음 |
| 2 | `:393-396` | 응답이 맥락 초과 | `context_budget` | 없음 |
| 3 | `validateSummaryResponse` `:124-129` | 응답 없음, `stopReason !== "stop"`, 도구 호출 포함 | `incomplete` "did not finish normally" (`:129`) | 없음 (12건 모두 `end_turn`, 텍스트만) |
| 4 | 같은 함수 `:130-132` | 요약 본문 비어 있음 | `empty` | 없음 |
| 5 | `:403-405` | 저장된 의도가 있고, 응답에 `<task-intent>`가 있고, 두 문자열이 `!==` | `incomplete` "Compaction changed protected task intent" | **11건 모두 여기서 실패** |
| 6 | `index.js:361-363` | core 경로에서 넘겨받은 warm 결과가 비어 있음 | `incomplete` | 없음 |
| 7 | `index.js:385-386` | core 경로 요약이 비어 있음 | `incomplete` | 없음 |

5번을 통과하면 저장 의도를 요약 앞에 다시 붙여(`taskIntentSummary`, `task-intent.js:95-103`) 반환합니다. 응답에 블록이 없으면 검사를 건너뛰고 저장 의도를 씁니다.

## 5. 실패 뒤 흐름

- 이전 맥락을 그대로 둡니다. 세션 파일에는 실패 기록을 남기지 않습니다.
- 차례 시작 전 압축이면 그 차례를 중단합니다(`index.js:497`, `:517`).
- 연속 3번 실패면 차단기가 60초 열리고, 그동안 요청 직전 결정적 축소가 돕니다(이번 사건 20:14:55, 20:24:02, 20:38:33 KST).
- 다음 idle에서 새 미리 요약이 다시 같은 프롬프트로 나갑니다. 모델이 의도를 글자 그대로 복사할 때까지 반복합니다(이번 사건 12번째에 성공).

## 6. 흐름도

```text
before_agent_start (index.js:467)
 ├─ 임계값 이상 ─► applyBlockingCompaction (272)
 │                 ├─ 미리 만든 작업 있음 ─► 그 결과/실패를 넘겨받음 (289-301)
 │                 └─ 없음 ─► runExtensionCompaction (speculative.js:260)
 │                             └─ 요약 요청 ─► 응답 검사
 │                                 ├─ 정상 종료 아님 ─► incomplete (129)
 │                                 ├─ 의도 블록 글자 다름 ─► incomplete (405)  ◄ 이번 사건
 │                                 └─ 통과 ─► applyGeneratedCompaction ─► compaction 항목
 │                 실패 ─► endCompaction(failure) + 차단기 +1 ─► ctx.abort("system") (497/517)
 └─ lead 구간 ─► startSpeculativeCompaction (194)
agent_end (606) ─► idle 미리 요약 + armIdleApply (110) ─► 성공 시 idle_applied
```
