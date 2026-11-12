# T2 AdversarialVerify — attempt 3 / command 10

- **recommendation: REJECT**
- **AdversarialVerify: needs-fix**
- **failure_class: product_contract_violation**
- **normalized_failure_signature:** `T2/reply_parent_cancel_without_quiescence+reply_decision_reopens_child+reply_stage_uses_completed_child`
- 실제 환경: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`.
- 파일 수정과 신규 런타임 시험은 하지 않았습니다. 이 응답 전체를 부모가 `task-2/verification.md`에 보존하면 됩니다.

**기존 B1·B2 수정과 E1 문서 생성은 확인했습니다. 다만 같은 child-reply continuation을 취소·질문·stage에서 잘못 귀속하는 세 경로가 남아 있어 T2 전체를 승인할 수 없습니다.** 아래 신규 결함은 현재 소스의 직접 대조 결과이며, 신규 런타임 재현은 미실행입니다.

## blockers

| ID | violatedCriterion | 관찰 | evidencePointer |
|---|---|---|---|
| B3 | C-9, T2/Q-11: 활성 실행은 정확한 quiescence 전 `cancel_requested` 유지 | 부모가 child reply를 소비해 실행 중이어도 취소는 완료된 child를 먼저 건너뜁니다. 부모의 원 activation은 이미 settled이고 현재 reply는 child 소속이므로, 활성 reply를 검사하지 않고 부모를 `cancelled`로 확정합니다. | `src/store.ts:1359-1370`; 정상 continuation 구성 `test/fixtures/agent-collaboration-store-repairs.ts:10-25`; 계획 `agent-collaboration-292.md:229-231` |
| B4 | C-5/C-6, T2/Q-06: 질문을 현재 실행 요청에 연결하고 완료 결과를 보존 | 부모 continuation에서 `linkAgentDecision`을 호출하면 `activation.requestId`인 완료 child에 질문을 연결하고 그 child를 `waiting_owner`로 변경합니다. 현재 실행 중인 부모는 그대로 `running`입니다. | `src/store.ts:1301-1308`; 부모 귀속을 올바르게 구별하는 비교 경로 `src/store.ts:1267-1272,1398-1401`; 계획 `:174,193` |
| B5 | C-6/N2: 부모 continuation의 정상 stage와 정확한 origin 귀속 | `beginAgentStage`는 reply의 완료 child를 `originRequestId`로 저장합니다. 이어 `assertAgentStage`가 그 terminal child를 검사하여 정상 부모의 stage를 `transfer_scope_changed`로 거절합니다. | `src/store.ts:1072-1074,1130-1136`; 보충서 `agent-collaboration-292-contract.md:42`; 계획 `:193,349` |

이들은 API나 미래 helper 구현을 요구하는 사항이 아닙니다. 이미 T2가 제공한 Store 메서드와 실제로 사용하는 reply activation 표현 사이의 불일치입니다.

### B3의 상태 흐름

기존 B2 fixture의 `resumeParent()`가 만드는 상태는 다음과 같습니다.

1. 부모 request의 최초 activation은 settled입니다.
2. child request는 completed입니다.
3. child의 reply activation은 consumed이고 **아직 quiesced가 아닙니다**.
4. 부모 request는 running입니다.

그 상태에서 부모를 취소하면 `cancelAgentRequest`는 completed child를 `continue`로 건너뜁니다. 부모 검사에는 `agentActivations(parent.id)`만 들어가므로 현재 실행인 `child.reply`가 빠집니다. 따라서 정확한 현재 실행의 정산 없이 terminal 취소가 가능합니다.

### B4·B5의 공통 원인

결과 준비는 이번에 `replyParent`를 인정하도록 수정됐지만, 질문 연결과 stage의 origin 계산은 여전히 `activation.requestId`를 현재 실행 요청으로 간주합니다. 같은 continuation이 결과 게시에서는 부모 실행이고 다른 저장 연산에서는 완료 child 실행인 상태입니다.

## originalIntent / desiredOutcome / userOutcomeReview

**originalIntent:** 협업 요청의 접수·실행·결과·취소·파일 권한을 SQLite에 정확히 저장하고, 중복·재시작·늦은 증거에서도 귀속과 상태를 보존하려는 작업입니다.

**desiredOutcome:** 후속 router/Hub가 사용할 검증된 T2 저장 계약입니다. API/native/PDF reader 또는 293/294 전체 기능 완료가 아닙니다.

**userOutcomeReview:** 기존 취소 확정 뒤 release 결함과 부모 결과 파일 준비 결함은 실제 red/green 증거로 닫혔습니다. 그러나 부모 continuation의 활성 취소와 질문·stage 귀속이 일관되지 않습니다. 사용자는 실행 중인데 취소 완료로 표시되거나, 완료된 child 상태가 되돌아가거나, 정상 후속 파일 stage가 거절되는 결과를 받을 수 있습니다.

## 기존 B1/B2/E1 재검증

| 항목 | 판정 | 직접 대조한 근거 |
|---|---|---|
| B1 취소 확정 뒤 late release | **수정 확인** | `src/store.ts:1433`이 `cancel_requested`와 `cancelled`를 모두 차단합니다. repair fixture `:28-62`는 실제 취소·settle·reader 정산 전이를 사용하고 정확한 `read_cancelled`, release event 0을 단언합니다. |
| B2 부모 prepare → commit | **수정 확인** | `src/store.ts:1398-1401`의 부모 관계 검사와 fixture `:65-92`의 실제 prepare·settle·commit을 대조했습니다. manifest, producedBy, persisted artifact, 부모 resultId, read grant와 reply 한 개를 확인합니다. |
| B2 부정 경로 | **확인** | fixture `:94-134`에서 무관한 부모, revision, 이전 binding, 변경된 현재 binding, lifecycle 변경을 정확한 오류 코드로 검사합니다. |
| E1 문서 | **기존 누락 해소** | `task-2/docs.md`가 존재합니다. `CHANGELOG.md:6`, `docs/patch-notes-next.md:1094-1103`은 Store 증분과 미연결 범위를 구분합니다. API/native/293/294 전체 완료 주장은 없습니다. |

`attempt-3/red.log:6-33`은 B1의 실제 누락 예외와 B2의 `result_conflict`를 기록합니다. `attempt-3/green.log:65-81`은 수정 후 해당 경로와 부정 경로의 성공을 기록합니다. 강제 SQL 상태 변경으로 정상 전이를 대신하지 않았습니다.

문서의 `docs.md:7`에는 repair brief를 잘못된 경로에서 찾았다는 작성 이력이 있지만, 실제 출력은 지정된 세 문서 경로에 있습니다. 이것을 다시 경로 선택이나 승인 문제로 만들지 않았습니다.

## 다섯 게이트

| 게이트 | 판정 | 확인 범위 |
|---|---|---|
| G1 계획 대응 | **불충족** | 주 계획 전체, 보충서 전체, 불변 승인문 전체와 범위 보완을 읽었습니다. B3–B5는 승인된 Store 계약에 직접 해당합니다. |
| G2 시험·타입·변이 | **제출된 실행 통과 확인** | 현재 Store 41 pass/0 fail, 현재 `tsc --noEmit` exit 0, fresh seed `2215332850`의 실제 소스 변이 21 killed/0 survivors/0 exclusions입니다. |
| G3 실제 SQLite 증거 | **명시된 범위 확인** | 원자 admission rows/events, 독립 writer, 양방향 result/cancel 경쟁, migration rollback과 reopen 증거를 코드·로그에 대조했습니다. |
| G4 적대적 사례 | **불충족** | 기존 stale/late/unknown/malformed 검사는 확인했습니다. 현재 부모 reply 실행의 취소·질문·stage 경로는 B3–B5를 놓칩니다. |
| G5 자원 정리 | **확인** | DB close, writer CLOSED/exit, nonempty cleanup receipt 및 정확한 원본 경로 부재·Trash inode·기록 PID 부재를 확인했습니다. |

### 실행 증거의 범위

- `attempt-3/commands.json`의 명령은 clean environment, 공유 heavy 슬롯, 격리 runtime home/cache, unit/type 300초와 mutation 600초 상한을 기록합니다. 네 실행의 종료 코드가 각 raw log와 일치합니다.
- 기존 관련 Store/decision/security 시험은 `unit-before-guard-strengthening.log`의 **242개 성공분**을 재사용했습니다. 전체 276개 중 당시 직접 Store 34개와 구분했습니다.
- 현재 mutation의 서로 다른 실제 검출 guard는 **11/42 = 26.19%**입니다. 등록 수를 검출 수로 세지 않았습니다. 추가 repair 조건 변이 7개는 해당 guard만으로 검출됐습니다.
- 과거 seed `1006838813`의 survivor와 같은 seed 재검증, 별도 fresh seed `3100350994`도 확인했습니다. 생존 변이를 제외하거나 seed만 바꿔 숨긴 증거는 없습니다.
- Q-03은 실제 request 1, activation/input 1, 양쪽 card 2, read grant 1을 SELECT합니다. ID 관계는 `state.json`과 raw log가 일치합니다.
- writer 경쟁은 첫 `BEGIN IMMEDIATE/LOCKED` 뒤 두 번째 호출의 `ATTEMPT`를 관찰하는 **독립 프로세스의 겹친 호출**입니다. SQLite 내부 busy 진입까지 계측했다고 해석하지 않았습니다.
- `world.reopen()`은 기존 연결을 유지한 추가 연결입니다. 전체 프로세스 crash/restart 증거가 아닙니다. migration 시험에는 Store close 후 reopen이 있습니다.
- PDF digest와 파일 metadata는 Store fixture 입력입니다. 실제 봉인 bytes/PDF/OCR 성공으로 확대하지 않았습니다.

### 현재 입력 식별

직접 확인한 브랜치는 `feat/collaboration292-wave1-5b22e7fc`, HEAD는 `2ee7792c3480abfc0bbfb033ee36734f94f212f1`입니다.

현재 Store blob `d47a660447702daf5e3d61feb02dbbfd79f2cecf`와 나머지 제품 5개, repair fixture·guard·mutation driver의 blob이 `state.json`과 일치했습니다. 문서가 참조한 `attempt-3/{state,mutation,cleanup}.json`은 각각 현재 root의 대응 파일과 SHA256이 같습니다.

불변 승인문 SHA256은 직접 계산한 `1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de`입니다. T1 체크박스 차이와 공유 hunk 범위 해소, command 10의 미래 T4 소유권 변경을 재승인 문제로 취급하지 않았습니다.

## 적대적·품질 검토

`remove-ai-slops`와 `programming`은 제공된 skill 목록 및 확인한 설치 skill 경로에서 사용할 수 없었습니다. 요청에 명시된 기준을 직접 적용했습니다.

- **삭제만 확인하는 시험·제거 요구 고정·prose pinning:** 발견하지 못했습니다.
- **tautological/implementation-mirroring 시험:** repair 시험은 실제 Store 전이와 저장 결과를 단언하며 생산 조건식을 복제한 판정기로 성공을 합성하지 않습니다. mutation의 소스 anchor는 실제 조건 변경용입니다.
- **과도하거나 무용한 시험:** B2의 서로 다른 stale dimension은 별개 조건을 검증하며 관련 변이도 검출합니다. 단순 wrapper 반복을 case 수에 더하지 않았습니다.
- **불필요한 추출·파싱·정규화:** 이번 수리에는 새 제품 helper가 없습니다. 기존 digest/fingerprint 정규화는 C-3 계약에 대응합니다.
- **유지보수·거짓 확신:** 부모 귀속 판단이 저장 연산마다 달라 B3–B5를 만들고 있습니다. prepare/commit 성공만으로 continuation 전체가 안전하다고 판단할 수 없습니다.
- **기존 광범위한 `throws()`:** 일부 과거 guard는 오류 종류를 한정하지 않습니다. 별도 차단 사유로 삼지는 않았지만, 신규 재현에서는 예상 계약 결과와 정확한 상태를 단언해야 합니다.
- **리뷰 보고서 대조:** `attempt-2/verification.md`에는 skill 관점, 삭제/prose 시험, 실제 소스 변이, 정규화·추상화와 시험 누락 검토가 명시되어 있습니다. 현재 DoneClaim의 자체 검토도 읽었습니다. 다만 별도의 attempt-3 코드 리뷰 산출물은 제공되지 않았으므로 있다고 주장하지 않습니다. 이번 직접 검토가 그 보고서의 결론을 승계하지 않습니다.
- **notepad:** `attempt-3/journal.md`를 확인했습니다.

`stale_state`는 현재 blob·binding/revision/epoch와 원시 실패 이력으로, `dirty_worktree`는 실제 status/diff로, `misleading_success_output`은 assertions·rows/events·변이 before/after·command exit의 대조로 확인했습니다. 현재 변경을 커밋된 제품이나 전체 협업 완료로 취급하지 않았습니다.

## 부모에게 반환하는 정확한 미실행 probe

다음 명령은 **제안이며 이번 검증자가 실행하지 않았습니다.** 부모의 tracked background/completion monitor에서 실행해야 합니다. 기존 fixture와 생산 Store 호출만 사용하며 요청/activation 상태를 SQL로 주입하지 않습니다.

세 사례 모두 독립 DB에서 실행하고, 하나가 실패해도 나머지를 확인합니다.

```sh
cd ~/Developer/zigmini-gateway-wt/collaboration292-wave1-5b22e7fc
RUN_TMP=$(mktemp -d /tmp/zgw-t2-reply-gate.XXXXXX)

env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL="$SHELL" TMPDIR="$RUN_TMP" LANG=en_US.UTF-8 \
  NODE_COMPILE_CACHE="$RUN_TMP/node" \
  BUN_RUNTIME_TRANSPILER_CACHE_PATH="$RUN_TMP/bun" \
  XDG_CACHE_HOME="$RUN_TMP/cache" \
  perl -e 'alarm shift; exec @ARGV' 330 \
  bun run heavy test -- \
  env ZIGMINI_HOME="$RUN_TMP/home" ZGW_HOME="$RUN_TMP/home" \
  perl -e 'alarm shift; exec @ARGV' 300 bun -e '
import { ok, strictEqual, deepStrictEqual } from "node:assert/strict";
import * as storage from "./src/store.ts";
import {
  world, request, consume, settle, finish
} from "./test/fixtures/agent-collaboration-store.ts";

function resumed(w) {
  const root = w.store.acceptAgentRequest(request(), w.main, w.gate);
  const a = consume(w, root.requestId);
  const child = w.store.acceptAgentRequest(request("child", "B"), a, w.gate);
  settle(w, a);
  finish(w, consume(w, child.requestId));
  const reply = w.store.agentActivations(child.requestId)
    .find(item => item.direction === "reply");
  ok(reply);
  const binding = { ...a, inputId: reply.inputId, activationId: reply.id };
  w.store.recordAgentBinding(binding);
  const childBefore = w.store.getAgentRequest(child.requestId);
  ok(childBefore);
  strictEqual(childBefore.state, "completed");
  const claimed = w.store.claimAgentActivation({
    activationId: reply.id,
    expectedRevision: reply.revision,
    requestRevision: childBefore.revision
  }, binding, w.gate);
  w.store.recordAgentActivationEvidence({
    activationId: reply.id,
    expectedRevision: claimed.revision,
    state: "consumed",
    consumedEntry: "gate-parent-reply"
  }, binding);
  const parent = w.store.getAgentRequest(root.requestId);
  ok(parent);
  strictEqual(parent.state, "running");
  strictEqual(w.store.getAgentActivation(reply.id)?.quiesced, false);
  return { parent, childBefore, reply, binding };
}

let failures = 0;
function check(name, body) {
  const w = world(storage);
  try {
    body(w);
    console.log(name, "PASS");
  } catch (error) {
    failures++;
    console.error(name, error instanceof Error ? error.message : String(error));
  } finally {
    w.close();
  }
}

check("B3_reply_parent_cancel_requires_settle", w => {
  const { parent, childBefore, reply, binding } = resumed(w);
  const receipt = w.store.cancelAgentRequest({
    requestId: parent.id,
    expectedRevision: parent.revision,
    reason: "gate"
  }, w.main);
  console.log("B3_STATE", JSON.stringify({
    receipt,
    activeReply: w.store.getAgentActivation(reply.id),
    child: w.store.getAgentRequest(childBefore.id)
  }));
  strictEqual(receipt.state, "cancel_requested");
  deepStrictEqual(w.store.getAgentRequest(childBefore.id), childBefore);
  settle(w, binding);
  const terminal = w.store.cancelAgentRequest({
    requestId: parent.id,
    expectedRevision: receipt.revision,
    reason: "gate"
  }, w.main);
  strictEqual(terminal.state, "cancelled");
});

check("B4_reply_question_belongs_to_parent", w => {
  const { parent, childBefore, reply, binding } = resumed(w);
  const decision = w.store.createDecision({
    ownerConv: binding.convId,
    scope: "conv:A",
    sourceSessionPath: binding.sessionPath,
    sourceRequestId: "gate-parent-question",
    method: "confirm",
    required: true,
    bindingState: "live",
    payload: {}
  });
  w.store.linkAgentDecision(decision.id, reply.id);
  const link = w.db.query(
    "SELECT request_id,activation_id FROM agent_question_links WHERE decision_id=?"
  ).get(decision.id);
  console.log("B4_STATE", JSON.stringify({
    parent: w.store.getAgentRequest(parent.id),
    child: w.store.getAgentRequest(childBefore.id),
    link
  }));
  deepStrictEqual(w.store.getAgentRequest(childBefore.id), childBefore);
  strictEqual(w.store.getAgentRequest(parent.id)?.state, "waiting_owner");
  strictEqual(link?.request_id, parent.id);
  strictEqual(link?.activation_id, reply.id);
});

check("B5_reply_stage_uses_parent_origin", w => {
  const { parent, childBefore, binding } = resumed(w);
  const stage = w.store.beginAgentStage({
    operationKey: "gate-parent-stage",
    source: {
      kind: "agent_path",
      path: "outputs/answer.txt",
      sha256: "a".repeat(64)
    },
    target: { agentId: "C", convId: "C", lifecycleEpoch: 1 },
    ownerPrincipalRef: "owner:fixture",
    authority: null
  }, binding, w.gate);
  console.log("B5_STAGE", JSON.stringify(stage));
  strictEqual(stage.state, "ready");
  strictEqual(stage.originRequestId, parent.id);
  const claimed = w.store.claimAgentStage(
    stage.transferId, stage.revision, w.gate
  );
  const artifact = w.store.sealAgentStage({
    transferId: claimed.transferId,
    expectedRevision: claimed.revision,
    sha256: "a".repeat(64),
    bytes: 1,
    mediaType: "text/plain",
    name: "answer.txt",
    sealedName: "gate-parent-file"
  }, w.gate);
  const next = w.store.acceptAgentRequest({
    ...request("gate-next-child", "C"),
    files: [artifact.id]
  }, binding, w.gate);
  strictEqual(w.store.getAgentRequest(next.requestId)?.parentId, parent.id);
  strictEqual(w.store.getAgentRequest(next.requestId)?.rootId, parent.rootId);
  deepStrictEqual(w.store.getAgentRequest(childBefore.id), childBefore);
});

process.exitCode = failures === 0 ? 0 : 1;
'
code=$?

stat -f 'OWNED_ROOT=%N INODE=%i TYPE=%HT' "$RUN_TMP"
lsof -nP +D "$RUN_TMP"
handles=$?
if test "$handles" -ne 1; then
  printf 'CLEANUP_BLOCKED_LSOF_EXIT=%s\n' "$handles"
  exit 2
fi

osascript -e 'on run argv' \
  -e 'set ownedFolder to (POSIX file (item 1 of argv)) as alias' \
  -e 'tell application "Finder" to delete ownedFolder' \
  -e 'end run' "/private$RUN_TMP"
cleanup_code=$?
printf 'PROBE_EXIT=%s CLEANUP_EXIT=%s\n' "$code" "$cleanup_code"
test "$cleanup_code" -eq 0 || exit "$cleanup_code"
exit "$code"
```

현재 소스에서 예상되는 결과는 B3의 조기 `cancelled`, B4의 child `waiting_owner`, B5의 `transfer_scope_changed`입니다. **이는 소스에서 도출한 예상이며 새 관측 로그가 아닙니다.** 기존 green 검사는 재실행하지 않고 이 세 공백만 확인하면 됩니다.

## checked artifact paths / 정확한 증거 공백

작업트리 기준은 `~/Developer/zigmini-gateway-wt/collaboration292-wave1-5b22e7fc`입니다.

**읽고 대조한 제품·시험**

- `src/store.ts`: 전체 신규 협업 schema/method 영역과 변경된 기존 decision/security 경계.
- `src/agent/collaboration-types.ts`, `src/security-allow.ts`.
- `src/protocol.ts`, `src/security-check.ts`, `src/decisions.ts`의 변경 hunk와 관련 소비부.
- `test/unit/agent-collaboration-store.test.ts`, `.guards.ts`.
- `test/mutation/agent-collaboration-store.test.ts`.
- `test/fixtures/agent-collaboration-store.ts` 및 `-core`, `-artifacts`, `-adversarial`, `-transfers`, `-boundaries`, `-races`, `-writer`, `-repairs`.
- `test/fixtures/mutation.ts`, `mutation-child.ts`.

**읽고 대조한 인수·실행 자료**

- 현재 `task-2/DoneClaim.md`, `state.json`, `mutation.json`, `cleanup.json`, `docs.md`.
- `attempt-3/commands.json`, `journal.md`, `red.log`, `green.log`, `typecheck.log`, `mutation.log`.
- `attempt-2/DoneClaim.md`, `verification.md`, `cleanup.json`, `state.json`의 소스 식별 부분.
- `commands-attempt2.json`, `baseline-attempt2.log`, `core-attempt2.log`, `artifact-red-attempt2.log`, `artifact-attempt2.log`, `adversarial-red-attempt2.log`, `epoch-red-attempt2.log`, `scoped-before-epoch-fix.log`, `unit-before-guard-strengthening.log`, `unit.log`.
- `mutation-failed-1006838813.log`, `mutation-recheck-1006838813.log`, `mutation.log`.
- `type-before-guard-strengthening.log`, `typecheck.log`, `typecheck-exact-dto.log`, `failure-excerpts-attempt2.log`.
- T1 `finalization.json`, `verification.md`.
- `CHANGELOG.md` Unreleased와 `docs/patch-notes-next.md` 개선 292.

통합 worktree에서는 주 계획·규범 보충서·불변 승인문 전체, `wave1-t2.md`, `wave1-t2-repair.md`, `task-2/scope-resolution.json`을 읽었습니다.

**남은 정확한 공백**

1. B3–B5의 새 실행 증거와 해당 회귀 단언이 없습니다.
2. 초기 attempt-2 `bash_5/9/11` 실패는 명시된 발췌만 존재합니다. 전체 raw log를 읽었다고 주장하지 않습니다.
3. 이전 Store hash `64078c…`는 Git object로 저장되어 있지 않아 old-blob 대 현재 blob의 `+4/-2` 수치 자체는 독립 재현하지 못했습니다. 현재 전체 소스·HEAD diff·현재 blob은 확인했습니다.
4. 별도 attempt-3 코드 리뷰 보고서는 제공되지 않았습니다. 현재 직접 검토와 `journal.md`를 구분합니다.
5. LSP 성공 증거는 없습니다. 타입 성공 근거는 현재 실제 `tsc --noEmit` 종료 로그입니다.

2–5는 현재 제품 결함을 대신하는 차단 사유가 아니라 증거의 한계입니다.

## not-checked scope / cleanup

API·owner 인증·Hub/native dispatcher·실제 파일 봉인·PDF/OCR·293/294 실제 adapter·브라우저·Android·전체 suite·운영 환경은 검증하지 않았습니다. bug 295 상류 수정도 이 트리에 통합하거나 재시험하지 않았습니다.

직접 조회에서 다음 원본 root는 모두 없었고, 대응 Trash 디렉터리는 영수증과 같은 inode였습니다.

- `/tmp/zgw-t2-a3.7W2i8u`: `333595432`
- `/tmp/zgw-collab-t2-attempt2.nFnrul`: `332772253`
- `/tmp/zgw-collab-t2-type-final.cmbqRx`: `333396370`

현재 실행의 기록 PID `60182–60187`, `60246` 조회는 출력 없이 exit 1이었습니다. Finder의 최초 실패와 성공한 대체 호출은 `cleanup.json`에 함께 보존되어 있습니다. 검증자가 새로 만든 임시 root·DB·서버·listener·브라우저 자원은 없습니다.

**최종 판정: B1/B2/E1은 닫혔지만 B3–B5 때문에 T2는 needs-fix입니다. 현재 green 증거는 재사용하되, 위 부모 continuation 경로를 해소하기 전에는 confirmed로 전환할 수 없습니다.**
