# T2 AdversarialVerify

- **recommendation: REJECT**
- **AdversarialVerify: needs-fix**
- **failure_class: product_contract_violation**
- **normalized_failure_signature: `T2/cancelled_artifact_release_allowed+parent_reply_result_prepare_rejected`**
- 검증 모델: 실제 환경의 `chatgpt-subscription / gpt-6-astra`.
- 읽기 전용으로 검토했습니다. 파일 작성·수정과 새로운 시험 실행은 하지 않았습니다. 부모가 이 응답을 `task-2/verification.md`로 보존하면 됩니다.

## 차단 사항

| ID | violatedCriterion | 관찰 | evidencePointer |
|---|---|---|---|
| B1 | C-9, N4/N5: 취소가 선행하면 늦은 content release를 차단 | `assertArtifactGrant`는 `cancel_requested`만 차단합니다. 취소가 `cancelled`로 확정되면 같은 grant/binding의 늦은 release가 다시 검사에 통과할 수 있습니다. 취소 코드는 grant를 철회하거나 binding을 폐기하지 않습니다. | `src/store.ts:1351-1375`, `src/store.ts:1424-1438`, `src/store.ts:1465-1479` |
| B2 | C-6, T2: 정확한 continuation에서 결과와 파일을 게시 | 자식 회신 activation으로 재개한 부모는 `commitAgentResult`에서 인정되지만, 파일을 준비하는 `prepareAgentResult`에서는 `activation.requestId !== request.id` 때문에 거절됩니다. 정상적인 A→B 질문·회신 후 A의 결과 파일 게시가 막힙니다. | `src/store.ts:1319-1321`, `src/store.ts:1393-1399`; 기존 정상 회신 구성은 `test/fixtures/agent-collaboration-store-boundaries.ts:66-90` |
| E1 | `wave1-t2.md` 문서 인수 범위 | 필수 `task-2/docs.md`가 읽기 시점에 없었습니다. CHANGELOG와 개선292는 T1 설명만 있으며, 개선292는 Store도 미구현이라고 기록합니다. T2 문서 인수는 아직 확인할 수 없습니다. | `.omo/evidence/agent-collaboration-292/task-2/docs.md` → ENOENT; `CHANGELOG.md:6`, `docs/patch-notes-next.md:1094-1101` |

B1/B2는 현재 소스의 조건을 대조해 확인한 계약 불일치입니다. 해당 입력의 **새 런타임 재현은 미실행**이며, 아래 정확한 probe를 부모에게 반환합니다. 기존 성공 로그에는 두 경로를 검증하는 단언이 없습니다.

## originalIntent / desiredOutcome / userOutcomeReview

**originalIntent:** 승인된 협업 계약 중 T2의 SQLite 저장 경계를 구현하고, 중복·순환·취소·늦은 증거·재시작에도 요청과 권한의 귀속을 보존하려는 작업입니다.

**desiredOutcome:** 후속 router/Hub가 사용할 실제 저장 계약과 검증 증거입니다. API/native/PDF reader 또는293/294 전체 기능 완료가 아닙니다.

**userOutcomeReview:** 원자 접수, 기본 결과·취소 CAS, scoped stage/grant와 hold 원장은 구현되어 있습니다. 그러나 취소 확정 뒤 release 차단이 풀리는 조건과 부모 continuation의 결과 파일 준비 거절이 남아 있으므로, 후속 소비자가 믿고 사용할 T2 계약으로 승인할 수 없습니다.

## 다섯 게이트

| 게이트 | 판정 | 확인 범위 |
|---|---|---|
| G1 계획·현재 소스 대응 | 부분 확인, 차단 있음 | 주 계획 전체, N0~N7, 불변 보완문 전체, 범위 보완을 읽었습니다. 공유 타입 hunk는 승인된 T2 범위입니다. B1/B2 및 문서 E1이 남습니다. |
| G2 시험·타입·변이 | 제출된 실행은 통과 확인 | 직접 Store 34/0, 관련 기존 시험 242/0, 최종 타입 검사 exit0. fresh seed `3100350994`에서14 killed/0 survivors/0 exclusions. |
| G3 실제 SQLite 증거 | 명시된 Store 범위에서 확인 | Q-03 실제 request1/activation1/card2/grant1과 ID 관계, 두 독립 writer, 양방향 result/cancel 경합, DDL fault rollback, 추가 연결 reopen을 코드·로그와 대조했습니다. |
| G4 적대적 사례 | 불충족 | 기존 stale revision/binding/epoch, unknown, late ACK 검사는 확인했습니다. 취소 확정 뒤 release와 부모 회신 뒤 파일 결과 경로는 누락되어 B1/B2를 놓칩니다. |
| G5 자원 정리 | 확인 | DB close 코드, writer CLOSED/exit0, 정리 영수증을 확인했고 정확한 두 원본 경로 부재·Trash 항목 존재·기록된 writer PID 부재를 독립 조회했습니다. |

### 실행 증거의 해석

- `unit.log:70-83`의 Q-03 및 두 result/cancel 결과는 실제 SELECT와 실행 단언에 연결됩니다. PASS 문자열만으로 승인하지 않았습니다.
- writer fixture는 첫 writer의 `BEGIN IMMEDIATE` 이후 `LOCKED`, 두 번째의 호출 직전 `ATTEMPT`, 첫 writer 해제 순서를 제어합니다. **독립 프로세스의 겹친 호출 증거**이며, SQLite 내부 busy 진입까지 계측한 증거라고 확대하지 않습니다.
- `world.reopen()`은 기존 연결을 닫지 않고 추가 Store 연결을 엽니다. 이를 전체 프로세스 crash/restart 시험으로 해석하지 않았습니다. migration 시험에는 닫기 후 재열기가 있습니다.
- fresh 변이 로그에서 실제 `killedBy`가 확인되는 서로 다른 guard는 **7개**, 보수적 비율은 **7/35=20%**입니다. `mutation.json`의31/35는 등록 guard 비율이지31개 각각의 검출 증거는 아닙니다. 최소20% 조건은 충족합니다.
- 실패 seed `1006838813`의 survivor와 같은 seed 재검증14/0을 모두 읽었습니다. 제외로 숨기지 않았고, 별도 fresh seed도 있습니다.
- 최종 제품6개 Git blob은 `state.json`과 모두 일치했습니다. HEAD는 `2ee7792c3480abfc0bbfb033ee36734f94f212f1`입니다.
- 현재 계획·보충서·불변 승인문 SHA256도 영수증과 일치했습니다. T1 체크박스 차이와 공유 hunk의 범위 해소를 다시 승인 문제로 만들지 않았습니다.

## 적대적·품질 검토

`remove-ai-slops`와 `programming`은 제공된 skill 목록 및 확인한 설치 경로에서 사용할 수 없었습니다. 요청에 명시된 기준을 직접 적용했습니다.

- 삭제 여부만 검사하는 시험, prose 고정 시험, 요청된 제거만 확인하는 시험은 발견하지 못했습니다.
- 실제 Store와 SQLite를 사용하며 production source copy를 변이합니다. 별도 그림자 Store로 성공을 합성하지 않습니다.
- canonical digest와 fingerprint 정규화는 C-3의 요구 범위에 대응합니다. 별도 권한 DB나 범용 workflow 추출은 없습니다.
- 시험의 정상 경로가 `publication()`의 최초 request activation에 집중되어 있습니다. 부모 회신 시험은 다음 child 접수까지만 확인하여 **B2를 검출하지 못합니다**.
- 취소 시험은 late result를 확인하지만, 취소 확정 이후 artifact release를 확인하지 않아 **B1을 검출하지 못합니다**.
- 일부 `throws()`는 오류 종류를 한정하지 않습니다. 이 자체를 별도 차단 사유로 삼지는 않았지만, B1/B2 보완에서는 관계없는 예외를 성공으로 세지 않아야 합니다.
- 별도의 코드 리뷰 보고서·notepad 경로는 제공되지 않았습니다. `DoneClaim.md`의 자체 검토는 읽었지만, 독립 코드 리뷰가 같은 skill 관점과 overfit 기준을 명시적으로 검토했다는 증거로 인정하지 않았습니다.

## 부모에게 반환하는 미실행 probe

아래는 B1/B2만 확인하는 제안입니다. 생산 DB나 상태 강제 UPDATE를 사용하지 않습니다. 기존 fixture와 제품 Store 호출로 전이를 만들며, 두 사례 모두 수행한 뒤 실패를 반환합니다. 부모의 tracked background/completion monitor에서 실행해야 합니다.

```sh
cd ~/Developer/zigmini-gateway-wt/collaboration292-wave1-5b22e7fc
RUN_TMP=$(mktemp -d /tmp/zgw-collab-t2-gate.XXXXXX)

env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" \
  SHELL="$SHELL" TMPDIR="$RUN_TMP" LANG=en_US.UTF-8 \
  NODE_COMPILE_CACHE="$RUN_TMP/node" \
  BUN_RUNTIME_TRANSPILER_CACHE_PATH="$RUN_TMP/bun" \
  XDG_CACHE_HOME="$RUN_TMP/cache" \
  bun run heavy test -- perl -e 'alarm shift; exec @ARGV' 300 bun -e '
import { ok, strictEqual, throws } from "node:assert/strict";
import * as storage from "./src/store.ts";
import { world, request, consume, settle, finish } from "./test/fixtures/agent-collaboration-store.ts";
import { publication } from "./test/fixtures/agent-collaboration-store-artifacts.ts";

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

check("B1_cancelled_release", w => {
  const p = publication(w);
  const pending = w.store.beginAgentStage({
    operationKey: "gate-scoped-copy",
    source: {
      kind: "artifact", requestId: p.requestId, artifactId: p.artifact.id,
      grantId: p.grant.grantId, grantRevision: p.grant.revision,
      sha256: p.artifact.sha256
    },
    target: { agentId: "B", convId: "B", lifecycleEpoch: 1 },
    ownerPrincipalRef: "owner:fixture", authority: null
  }, w.main, w.gate);
  const ready = w.store.answerAgentStage({
    transferId: pending.transferId, expectedRevision: pending.decisionRevision,
    submissionId: crypto.randomUUID(), scopeDigest: pending.scopeDigest,
    choice: "allow", ownerPrincipalRef: "owner:fixture"
  }, w.gate);
  const staging = w.store.claimAgentStage(ready.transferId, ready.revision, w.gate);
  const artifact = w.store.sealAgentStage({
    transferId: staging.transferId, expectedRevision: staging.revision,
    sha256: p.artifact.sha256, bytes: 10, mediaType: "application/pdf",
    name: "copy.pdf", sealedName: "gate-copy"
  }, w.gate);
  const accepted = w.store.acceptAgentRequest({
    ...request("gate-copy-request", "B"), files: [artifact.id]
  }, w.main, w.gate);
  const binding = consume(w, accepted.requestId);
  const reader = w.store.beginAgentArtifactRead({
    requestId: accepted.requestId, artifactId: artifact.id,
    readOperationId: "gate-read"
  }, binding, w.gate);
  const running = w.store.getAgentRequest(accepted.requestId); ok(running);
  const cancelling = w.store.cancelAgentRequest({
    requestId: running.id, expectedRevision: running.revision, reason: "gate"
  }, w.main);
  strictEqual(cancelling.state, "cancel_requested");
  settle(w, binding);
  w.store.settleAgentArtifactReader(reader.readId, {
    helperStopped: true, leaseReleased: true
  });
  const cancelled = w.store.cancelAgentRequest({
    requestId: running.id, expectedRevision: cancelling.revision, reason: "gate"
  }, w.main);
  strictEqual(cancelled.state, "cancelled");
  console.log("B1_STATE", JSON.stringify(cancelled));
  throws(() => {
    const released = w.store.claimAgentArtifactReadRelease(
      reader.readId, binding, w.gate
    );
    console.log("B1_UNEXPECTED_RELEASE", JSON.stringify(released));
  }, { code: "read_cancelled" });
});

check("B2_parent_reply_result_files", w => {
  const root = w.store.acceptAgentRequest(request(), w.main, w.gate);
  const a = consume(w, root.requestId);
  const child = w.store.acceptAgentRequest(request("gate-child", "B"), a, w.gate);
  settle(w, a);
  const b = consume(w, child.requestId);
  finish(w, b);
  const reply = w.store.agentActivations(child.requestId)
    .find(item => item.direction === "reply"); ok(reply);
  const binding = { ...a, inputId: reply.inputId, activationId: reply.id };
  w.store.recordAgentBinding(binding);
  const childRequest = w.store.getAgentRequest(child.requestId); ok(childRequest);
  const claimed = w.store.claimAgentActivation({
    activationId: reply.id, expectedRevision: reply.revision,
    requestRevision: childRequest.revision
  }, binding, w.gate);
  w.store.recordAgentActivationEvidence({
    activationId: reply.id, expectedRevision: claimed.revision,
    state: "consumed", consumedEntry: "gate-reply-entry"
  }, binding);
  const parent = w.store.getAgentRequest(root.requestId); ok(parent);
  strictEqual(parent.state, "running");
  console.log("B2_BINDING", JSON.stringify({
    parentRequestId: parent.id, activationRequestId: reply.requestId
  }));
  const artifacts = w.store.prepareAgentResult({
    requestId: parent.id, expectedRevision: parent.revision,
    files: [{
      sha256: "c".repeat(64), bytes: 10, mediaType: "text/plain",
      name: "answer.txt", sealedName: "gate-parent-result"
    }]
  }, binding);
  strictEqual(artifacts.length, 1);
});

process.exitCode = failures === 0 ? 0 : 1;
'
code=$?

stat -f 'OWNED_ROOT=%N INODE=%i TYPE=%HT' "$RUN_TMP"
if lsof -nP +D "$RUN_TMP"; then
  printf 'CLEANUP_BLOCKED_OPEN_HANDLES\n'
  exit 2
fi
osascript -e 'on run argv' \
  -e 'tell application "Finder" to delete POSIX file (item 1 of argv)' \
  -e 'end run' "$RUN_TMP"
cleanup_code=$?
printf 'PROBE_EXIT=%s CLEANUP_EXIT=%s\n' "$code" "$cleanup_code"
test "$cleanup_code" -eq 0 || exit "$cleanup_code"
exit "$code"
```

현재 소스에서 예상되는 실패는 B1의 `B1_UNEXPECTED_RELEASE`와 B2의 `result_conflict`입니다. **예상값이지 이번 검증자가 관측한 실행 출력은 아닙니다.**

## checked artifact paths / 증거 공백

다음 경로는 지정 wave1 작업트리 기준입니다.

- 제품: `src/store.ts`의 신규 전체 협업 영역·변경된 기존 selector/decision 경계, `src/agent/collaboration-types.ts`, `src/security-allow.ts`, `src/security-check.ts`의 변경과 재시작 소비부, `src/decisions.ts` 변경 diff, `src/protocol.ts` 변경 diff.
- 시험: `test/unit/agent-collaboration-store.test.ts`, `.guards.ts`, `test/mutation/agent-collaboration-store.test.ts`, `test/fixtures/agent-collaboration-store.ts` 및 `-core`, `-artifacts`, `-adversarial`, `-transfers`, `-boundaries`, `-races`, `-writer` 전체.
- 변이 의존성: `test/fixtures/mutation.ts`.
- 인수: `task-2/DoneClaim.md`, `state.json`, `commands-attempt2.json`, `cleanup.json`, `mutation.json`.
- 로그 전체: `baseline-attempt2.log`, `core-attempt2.log`, `artifact-red-attempt2.log`, `artifact-attempt2.log`, `adversarial-red-attempt2.log`, `epoch-red-attempt2.log`, `scoped-before-epoch-fix.log`, `unit-before-guard-strengthening.log`, `unit.log`, 세 mutation 로그, 세 typecheck 로그, `failure-excerpts-attempt2.log`.
- 선행·계약: T1 `finalization.json`과 `verification.md`; 통합 트리의 주 계획·계약 보충서·불변 승인문·`wave1-t2.md`·`scope-resolution.json`.
- 문서: `CHANGELOG.md` Unreleased와 `docs/patch-notes-next.md` 개선292.

정확한 공백은 다음과 같습니다.

1. B1/B2의 실행 증거가 없습니다.
2. `task-2/docs.md`가 없고 T2 문서 갱신이 확인되지 않았습니다.
3. 초기 `bash_5`, `bash_9`, `bash_11` 실패는 발췌만 보존되어 있습니다. 전체 원시 로그를 읽었다고 주장하지 않습니다.
4. 독립 코드 리뷰 보고서와 notepad 경로가 제공되지 않았습니다.
5. LSP 조회는 TypeScript7.0.2의 `tsserver.js` 부재로 실패했습니다. 타입 성공 근거는 제출된 실제 `tsc --noEmit` exit0입니다.

## not-checked scope / cleanup

API·owner 인증·Hub/native dispatcher·실제 파일 봉인·PDF/OCR reader·293/294 실제 adapter·브라우저·Android·전체 suite·운영 환경은 검증하지 않았습니다. 현재 문서와 DoneClaim에서 이 범위의 완료 주장은 발견하지 못했습니다. Attempt1은 역사적 자료로 보존되어 있으며 현재 결함 판정 근거로 재사용하지 않았습니다.

독립 조회에서 두 실행 원본 root는 없고 동일 이름의 Trash 항목은 존재했습니다. 기록된 writer PID22443/22444/22448/22449/22450/22452는 조회되지 않았습니다. 검증자 자신의 신규 임시 root·DB·서버·listener·브라우저 자원은 없습니다.

**결론: 기존 green 검사는 재사용할 수 있지만, B1/B2 수정·표적 실행 증거와 E1 문서 인수가 닫히기 전에는 T2 confirmed로 판정할 수 없습니다.**
