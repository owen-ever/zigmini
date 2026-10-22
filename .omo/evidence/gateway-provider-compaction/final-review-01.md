# Independent final review 1

Reviewed source: `99223953a7ff45f715957b6aebe82225cebdb2a9`. Baseline: `a547f246ff9a787bee9795b173dc2700424f7930`. Reviewer: `st_01a16275`. The following is the reviewer's complete returned verdict. No product modification or new heavy/live run was made during this review.

<verdict>REJECT</verdict>

**신뢰도: 높음.** 핵심 압축·문맥 보존·실제 제공자 검증은 확인했지만, **S3의 “사용자 작업을 막는 압축에만 안내” 조건을 위반하는 경로 1건**이 남아 있습니다. 현재 트리는 단일 dev 통합을 승인하기 어렵습니다.

## 차단 사항

### B1 — 유휴 압축 적용을 사용자 대기 작업으로 잘못 안내합니다

- **violatedCriterion:** S3 비차단 압축 안내 제외, IS-5.
- **관찰:** `armIdleApply()`는 세션이 유휴 상태임을 확인하고 적용합니다. 그런데 `applyGeneratedCompaction()`이 출처를 무조건 `reason: "extension"`으로 바꾸고, `AgentSession.applyCompaction()`은 `blocking:false` 없이 시작 이벤트를 보냅니다. 게이트웨이는 이를 blocking으로 분류하여 “완료될 때까지 기다려 주세요” 안내를 저장·전송합니다.
- **evidencePointer:**
  - `test/fixtures/engine/compaction-preservation/extensions--builtin--compaction--index.js.1.txt:174-204`
  - `test/fixtures/engine/compaction-preservation/extensions--builtin--compaction--speculative.js.1.txt:319-340`
  - `test/fixtures/engine/compaction-preservation/agent-session.js.5800.txt:340-362`
  - `src/omo/client.ts:23-24`
  - `src/hub.ts:1835-1840`

네 패치를 적용한 실제 함수 본문으로 읽기 전용 검증을 수행했습니다. 유휴 상태에서 나온 결과는 다음과 같습니다.

```json
{
  "isIdle": true,
  "event": {
    "type": "compaction_start",
    "reason": "extension",
    "requestId": "public-idle-apply"
  },
  "gatewayBlocking": true
}
```

이 검증은 시작 이벤트 생성 이후 실행 결과만 대체했습니다. 실제 전체 압축이나 화면을 재실행했다는 주장은 아닙니다. 사용한 `speculative.js`와 `index.js`의 해시는 출하 manifest와 일치했습니다.

`test/unit/compaction-notices.guards.ts`의 warm-up 검사는 `reason:"idle"`, `"speculative"` 또는 `blocking:false`를 직접 주입합니다. 따라서 **실제 유휴 적용 생산자가 보내는 위 프레임을 검증하지 못합니다.**

**필요한 수정:** 기존 유휴 적용 출처를 시작·종료 이벤트까지 전달하여 blocking 안내에서 제외하고, 실제 생산자 프레임을 사용하는 회귀 검증으로 확인해야 합니다. 수동·실제 blocking 압축의 안내와 중복 방지는 유지해야 합니다.

## 원래 의도와 결과

**originalIntent:** Claude-only/GPT-only 설치가 다른 제공자 계정 없이 압축하고, 명시 설정과 작업 문맥·원래 요청·후속 지시를 보존하며 실패를 안전하게 알리는 것입니다.

**desiredOutcome:** 검증된 동일 후보와 소스로 이미 승인된 단일 dev 통합을 진행할 수 있는 상태입니다.

**userOutcomeReview:** 제공자 선택, 실패 시 보존, native GPT provenance, 실제 다음 요청과 첫 답변 검증은 근거가 있습니다. 다만 유휴 적용 안내가 blocking 안내와 구분되지 않아 사용자 경험 계약이 완전히 충족되지는 않았습니다.

아래 `V/`는 리뷰 트리의 `.omo/evidence/gateway-provider-compaction/`입니다.

| 목표 | 판정 | 근거 |
|---|---|---|
| IS-1 현재 제공자 자동 선택 | ACHIEVED | 모델 패치, `engine-compaction-model.guards.ts`, `V/attempt-01/task-1-selection.json`, 양 제공자 최종 app 결과 |
| IS-2 명시 설정·우선순위·타사 지정 유지 | ACHIEVED | 모델 패치의 explicit 분기, 설정 계층·잘못된 모델·타사 지정 dispatch 가드 |
| IS-3 실패 시 작업 문맥 보존 | ACHIEVED | preservation 패치의 공통 stale/fit/pending 검사, `V/attempt-04/task-3-preserved.json`, 실제 실패·재시작 증거 |
| IS-4 원래 요청·후속 지시 보존 | ACHIEVED | intent 패치, 전체 본문과 제한된 metadata 분리, native source-ID 보호, 실제 다음 HTTP payload와 첫 답변 |
| IS-5 웹·앱 진행/실패 안내 | PARTIAL | 안전한 분류·취소·중복 방지·렌더링은 확인. B1 미충족 |
| IS-6 같은 세션·진행 작업 연속성 | ACHIEVED | production geometry, resident SDK, pending 입력, restart, goal/todo/child 검증 |
| IS-7 검증 후보와 출하 대상 일치 | ACHIEVED — 통합 전 범위 | 네 패치·manifest 해시 일치, revision 6 체인과 준비 증거. 원격 dev 통합은 부모의 후속 전달 단계 |

## F1–F4 결론

- **F1 — PARTIAL:** S1·S2와 P/A/R/S/G/T/C의 핵심 경계는 확인했습니다. S3에는 B1이 남습니다. `.5` 기준, `.6` 배정, command21 및 command30/32 예외를 적용했습니다.
- **F2 — PARTIAL:** 네 패치의 상호작용과 이후 테스트 수정에서 별도의 문맥 손실·임의 제공자 전환·테스트 약화는 발견하지 못했습니다. 다만 B1과 이를 놓치는 합성 이벤트 검사가 남습니다.
- **F3 — ACHIEVED:** 최종 app-mode Claude/GPT 의미 검증, 화면·Android 실연결·정리 증거를 확인했습니다. 승인된 한계를 넘어 자동/대규모 의미 보존이나 압축률을 주장하지 않았습니다.
- **F4 — PARTIAL:** IS-1/2/3/4/6 및 IS-7의 통합 전 요건은 충족합니다. IS-5는 B1 때문에 부분 충족입니다.

대표 경로로 Claude 자동 선택→인증→요약→공통 적용, GPT native 성공→보호 정보→최종 rewrite, gateway terminal→안전 안내→재시작 복원을 추적했습니다. 추가로 잘못된 명시 모델, 작은 후보, 구조화 refusal, 부분 출력, remote 요청 후 실패, fit 중 revision/모델 변경, 대형 pending 입력, SDK-owned auto stand-down, 반복 native source-ID 보존 및 유휴 적용을 확인했습니다.

## QA 17행 감사

| 행 | 감사 결과 | 확인한 증거 |
|---|---|---|
| 1 | PASS | `attempt-01/task-1-selection.json`, `task-1-rejected.json`, provider-boundary 기록과 실제 resolver 가드 |
| 2 | PASS | `attempt-01/task-2-refusal.json`, 실제 adapter/거절 우선 가드 |
| 3 | PASS | `attempt-04/task-3-accepted.json`, `task-3-preserved.json`, fit 후속 수정 및 최신 revision/Cursor 가드 |
| 4 | PASS | `attempt-01/task-4-intent.json`, `task-4-rejected.json`, 독립 검증과 실제 outbound 검사 |
| 5 | **PARTIAL** | 종류·취소·dedupe·watcher 복원은 확인. 실제 유휴 적용 이벤트는 B1 |
| 6 | PASS | `task-6-candidate.json`, `task-6-checks.json`, `task-6-mismatch.json`, manifest 및 fixture provenance |
| 7 | PASS | `task-8-final/runtime-result.json`: 실제 gateway/bridge/RPC 8개 통과. 합성 제공자 경계 |
| 8 | PASS | `app-surface-command21/verification.md`, `completion.md`, 실제 main/work 요청 변경 및 기존 규칙 경계 |
| 9 | PASS | `live-resume/04-anthropic-app/result.json`: 첫 전체 답변 JSON, 다음 payload, 원본 prefix와 18개 저장 record |
| 10 | PASS | `live-resume/06-chatgpt-app/result.json`: native envelope 전달·동일 계정·첫 전체 JSON·15개 저장 record |
| 11 | PASS — 승인 범위 | web 관찰 기록과 PNG 표본 직접 확인. 기존 bug185 겹침 예외 유지 |
| 12 | PASS | Android capture receipt, Compose 테스트 소스와 PNG 표본, 일반 build/test 기록 |
| 13 | PASS | `attempt-09-bug182/verification.json`: 8개 실연결 시나리오, 승인된 두 401 기대값 변경 |
| 14 | PASS — baseline+delta | `final-test-all.json`: exit 0, 단위 2271개 실행 보고, contract 128개 통과 및 이후 대상별 검증 |
| 15 | PASS | 승인된 seed1804153474 전체 replay. 아래 독립 재계산 결과 |
| 16 | PASS — 기록된 snapshot | `final-security.json`: 고정 검사 3개 통과. 새 최종 history 검사는 push 전 부모 단계 |
| 17 | PASS — 실행 정리 증거 | live disposal/observer 종료, UI 정리, Android 정리, replay 슬롯·프로세스·임시 루트 정리 |

뮤테이션 실행은 반복하지 않았습니다. **원본과 replay의 103개 receipt, 1358개 선택 record를 직접 비교하여 순서 및 preflight 해시 전체 일치, survivor 0을 재확인했습니다.** 개별 timeout kill 6개는 기존 판정 그대로이며 bundle timeout으로 바꾸어 해석하지 않았습니다.

## 코드 품질·제약·증거 한계

설치된 `remove-ai-slops`, `programming`, TypeScript 참조를 읽고 직접 검토했습니다.

- 새 검사는 주로 실제 함수·저장소·전송 경계의 행동을 검증합니다. 삭제 확인만 하는 검사, 문구 제거 인증, 새 prose snapshot은 발견하지 못했습니다.
- provenance·source-ID·본문 크기 처리는 명시된 보존 계약에 필요합니다. 별도 router·기억 DB·제공자 관리 계층은 추가하지 않았습니다.
- 최신 테스트 수정은 기존 assertions를 유지하거나 강화했습니다. 중복 revision 가드 제거를 실패 테스트 삭제로 해석하지 않았습니다.
- **B1의 이벤트 가드는 실제 생산자 형식을 놓쳐 잘못된 확신을 줄 수 있습니다.**
- 기존 기능별 독립 검토 보고서에서는 두 스킬과 모든 overfit 분류를 명시적으로 확인한 기록을 찾지 못했습니다. 별도 code-review/notepad 경로도 제공되지 않았습니다. 이는 이번 직접 검토와 구분하는 문서상 증거 공백이며, 별도의 제품 차단 사유로 추가하지 않았습니다.

리뷰 HEAD `99223953a7ff45f715957b6aebe82225cebdb2a9`, 기준 ancestor 및 승인 계획 SHA256을 확인했습니다. `git diff --check`는 통과했고, 네 패치·manifest·최종 live 도구 해시를 대조했습니다. 제품 파일은 `1e8d7c4d` 이후 변경되지 않았습니다. LSP는 유효한 TypeScript 설치를 찾지 못해 사용할 수 없었으며, 기존 실제 typecheck 증거를 재사용했습니다.

추가 실호출·전체 테스트·mutation 실행·Android 빌드·브라우저 재실행·설치·서비스 변경은 하지 않았습니다. 운영 DB·인증 파일·사적 목록도 읽지 않았습니다. 읽기 전용 지시에 따라 보고 파일은 작성하지 않았습니다.

**비차단 참고:** 실호출의 active estimate 증가는 공개된 한계이고 압축률 실패로 새로 판정하지 않았습니다. 저장 record 보존을 materialized 객체 전체 동일성으로 확대하지 않았습니다. bug185는 기록 전용입니다. dev merge/push와 최종 history 검사는 부모의 후속 단계이며, 이번 REJECT의 원인은 통합 미실행이 아니라 **B1 한 건**입니다.
