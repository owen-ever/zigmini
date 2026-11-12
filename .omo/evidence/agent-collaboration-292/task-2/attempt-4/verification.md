# T2 AdversarialVerify — attempt 4 / command 10

- **recommendation: REJECT**
- **AdversarialVerify: needs-fix**
- **failure_class: product_contract_violation**
- **normalized_failure_signature:** `T2/released_read_continuation_cancels_parent_before_exact_settlement`
- 실제 환경: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`.
- 읽기 전용 검토입니다. 파일 수정·신규 런타임 시험은 하지 않았습니다. 부모가 이 응답을 검증 산출물로 보존하면 됩니다.

**B1–B5와 E1의 보완은 확인했습니다. 다만 content delivery가 `released`인 read-only continuation을 취소 정산 대상에서 제외하는 B6이 남아 있습니다. 전달 완료는 실행 종료 증거가 아니므로 현재 T2를 confirmed로 승인할 수 없습니다.**

## blockers

| ID | violatedCriterion | 관찰 | evidencePointer |
|---|---|---|---|
| B6 | C-9/Q-11, N5, 실행 소유권 수리 지침: 소유 실행의 정확한 settle 전에는 `cancel_requested` 유지 | read-only continuation의 content delivery를 `released`로 기록하면, fresh 실행의 settle 증거가 없어도 부모 취소가 그 실행을 건너뜁니다. 원 activation과 원 reader가 이미 정산된 정상 resume 경로에서는 부모를 조기 `cancelled`로 확정할 수 있습니다. | `src/store.ts:1397-1403`, `src/store.ts:1753-1763`; 별도 fresh settle 원장 `src/store.ts:1661-1672`; 정상 구성 `test/fixtures/agent-collaboration-store-continuation.ts:46-54` |

계약 근거는 통합 트리의 다음 위치입니다.

- `.omo/plans/agent-collaboration-292.md:229-231`: `cancelled`에는 native quiescence 근거가 필요합니다.
- `.omo/ulw-execute/wave1-t2-execution-owner-repair.md:15-16`: 실제 settle·정산 전에는 `cancel_requested`이며 read-only 실행도 구별하여 처리해야 합니다.

### B6의 구체적 경로

1. 기존 `parentHold()`와 `queueParentRead()`로 부모의 held read를 만듭니다. 원 reply activation, 원 reader와 원 read는 정상적으로 정산됩니다.
2. `dispatchArtifactRead()`가 별도 fresh read-only binding을 배정합니다. 이 binding의 `activationId`는 null입니다.
3. `claimArtifactRelease()`와 `recordArtifactDelivery(...state:"released")`로 내용 전달을 확인합니다. **이 두 메서드는 fresh 실행의 settle을 기록하지 않습니다.**
4. fresh binding에 대한 `settleArtifactRead()`를 호출하지 않은 상태에서 부모를 취소합니다.
5. `cancelAgentRequest()`의 hold 조회는 `continuation.state <> 'released'` 조건 때문에 이 실행을 제외합니다. 원 activation과 reader도 이미 정산됐으므로 `active=false`가 되어 조기 `cancelled`를 선택합니다.

기존 정상 시험 `agent-collaboration-store-read-ownership.ts:68-104`는 release 성공까지, 취소 시험 `:105-129`는 release 이전 취소를 검사합니다. **release 이후이면서 fresh settle 이전인 구간은 검사하지 않습니다.**

이는 현재 소스에서 확인한 계약 불일치입니다. 이 경로의 신규 실행 결과는 아직 없으며, 아래 probe의 예상 결과를 관측 로그로 주장하지 않습니다.

## originalIntent / desiredOutcome / userOutcomeReview

**originalIntent:** 협업 요청·결과·취소·파일 권한의 SQLite 저장 계약을 구현하여 중복, 늦은 증거와 재시작에도 정확한 귀속을 보존하는 것입니다.

**desiredOutcome:** 후속 Hub/router가 신뢰할 수 있는 T2 Store 계약과 실제 검증 증거입니다. API/native 또는 293/294 전체 기능 완료가 아닙니다.

**userOutcomeReview:** child correlation과 실행 부모의 분리는 여러 소비부에 일관되게 적용됐습니다. 그러나 read-only 내용 전달 직후 실행이 남아 있는데도 취소 완료로 표시할 수 있어, 사용자가 기대하는 “실제 정산 후 취소 완료”를 아직 충족하지 못합니다.

## 기존 결함의 보완 확인

| 항목 | 판정 | 직접 확인한 근거 |
|---|---|---|
| B1 취소 후 late release | 확인 | `src/store.ts:1461-1486`의 grant·실행 취소 검사를 구별합니다. 기존 repair와 새 owner-turn 두 변형이 각각 정확한 `read_cancelled`를 단언합니다. |
| B2 부모 결과 prepare→commit | 확인 | `src/store.ts:1336-1373,1428-1454`; repair fixture `:65-134`의 정상 manifest/grant/reply 및 무관한 부모·revision·binding·epoch 거절을 대조했습니다. |
| B3 consumed reply 취소 정산 | 확인 | `src/store.ts:1387-1389`가 child reply의 실제 실행 부모를 검사합니다. ownership fixture `:11-28`은 exact settle 전후 상태와 child/result 보존을 단언합니다. |
| B4 질문의 부모 귀속 | 확인 | `src/store.ts:1321-1333`; ownership fixture `:30-47`은 부모 link와 `waiting_owner`, 완료 child 불변을 확인합니다. |
| B5 stage origin과 다음 child | 확인 | `src/store.ts:1079-1092,1147-1156`; ownership fixture `:49-76`은 stage→claim→seal→admission→새 child 결과까지 검사합니다. |
| E1 문서 | 확인 | 지정된 `docs.md`, CHANGELOG와 개선292가 존재합니다. Store 증분과 후속 API/native/293/294 연결을 구별합니다. |

B3–B5의 최초 red는 **발췌 로그**입니다. 전체 raw 로그라고 인정하지 않았습니다. 별도의 read ownership 및 session replacement red는 전체 보존 로그를 읽었습니다.

## 다섯 게이트

| 게이트 | 판정 | 근거 |
|---|---|---|
| G1 계획 대응 | **불충족 — B6** | 주 계획·규범 보충서·불변 승인문 전체와 수리 지침을 대조했습니다. B6은 기존 T2 취소·read-only 저장 계약입니다. |
| G2 시험·타입·변이 | 제출된 현재 실행 통과 확인 | 직접 Store **64 pass / 0 fail**, `tsc --noEmit` 종료 0. fresh seed **3905212148**, 실제 source mutation **38 killed / 0 survivors / 0 exclusions**입니다. |
| G3 SQLite rows/events | 명시된 범위 확인 | 실제 admission rows, 두 writer, 양방향 result/cancel 경쟁, migration rollback과 reopen 단언을 확인했습니다. |
| G4 적대적 사례 | **불충족 — B6** | stale/unknown/late/cancel/malformed와 ownership 회귀는 확인했지만, released→fresh settle 사이 취소가 빠졌습니다. |
| G5 자원 정리 | 확인 | nonempty cleanup, DB close·writer 종료 코드, 원본 root 부재와 동일 inode의 Trash 항목을 확인했습니다. |

### 실행 증거의 정확한 범위

- `attempt-4/commands.json`의 clean environment, 공유 heavy 슬롯, 격리 home/cache와 실행 상한을 로그와 대조했습니다. 현재 unit/type 명령은 함께 실행되며 종료 0이 기록돼 있습니다.
- 변경 없는 기존 Store/decision/security **242개**는 `unit-before-guard-strengthening.log`에서 재사용했습니다. 당시 전체 276개 중 직접 Store 34개와 구별했습니다.
- fresh 변이의 실제 검출 guard는 **31/65 = 47.69%**, 이번 추가 guard는 **19/23 = 82.61%**입니다. 등록 수가 아닌 `killedBy`를 기준으로 확인했습니다.
- 실패 seed **2415313341**의 두 실패와 같은 seed 최종 38 killed를 읽었습니다. 잘못 매칭된 queued-hold 변이는 버리지 않고 별도 guard로 검출했고, grant fence를 가리던 실행 fence 문제도 독립 owner-turn 시험으로 구별했습니다.
- 현재 변이 결과에는 timeout/crash를 검출 성공으로 센 항목이 없습니다.
- Q-03은 request 1, activation/input 1, 양쪽 card 2, grant 1의 실제 SELECT 결과와 관계를 기록합니다.
- writer 시험은 첫 writer의 `LOCKED` 이후 두 번째의 `ATTEMPT`를 확인하는 독립 프로세스 시험입니다. SQLite 내부 busy 진입까지 계측했다고 확대하지 않았습니다.
- `world.reopen()`은 기존 연결을 유지한 추가 연결입니다. 전체 프로세스 crash/restart 시험이 아닙니다. migration 시험에는 close 후 reopen이 있습니다.
- PDF digest·metadata는 Store 입력 fixture입니다. 실제 봉인 bytes/PDF/OCR 증거가 아닙니다.

## 현재 입력과 소비부 검토

직접 확인한 브랜치는 `feat/collaboration292-wave1-5b22e7fc`, HEAD는 `2ee7792c3480abfc0bbfb033ee36734f94f212f1`입니다.

현재 Store blob은 **`c16b2c5cd29b8c0cf6ab5fb5a932d2207cbd768a`**이며, 제품 6개와 변경된 fixture/guard/mutation 파일의 해시가 `attempt-4/state.json`과 일치합니다. root의 `state.json`, `mutation.json`, `cleanup.json`도 attempt-4 대응 파일과 바이트 해시가 같습니다.

통합 계약의 직접 계산 해시도 제출 영수증과 일치했습니다.

- 현재 주 계획: `d1f4fca9afe86c98703d4deb0826aecc22c9679651b5a3189f7de56f8ad2a73a`
- 현재 보충서: `9af1b014e008e867227cd25310cb6c83d6bd67ef08925ca2a4228795d222c4ae`
- 불변 승인문: `1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de`
- execution-owner repair: `56d8d1b60795133c07f4f7bea4bd5c1b9c1d8c0830b3ad531c8dad6964bfa21c`

소비부는 admission, stage, activation claim/evidence/settle, decision link, result prepare/commit, cancel, raw reader/release, hold/review/resume/dispatch/release, permission outcome까지 확인했습니다. delivery correlation과 grant resource 귀속을 부모 ID로 덮어쓰지 않습니다. parentless reply와 read-only 제한도 시험에 있습니다.

현재 공개 Store에 없는 `owner_answer` 생산자를 SQL 주입으로 만들어 검증하지 않았습니다. 이 direction의 해석은 소스로 확인했으며 실제 생산·dispatch는 후속 범위입니다.

## 적대적·품질 검토

`remove-ai-slops`와 `programming`은 제공 목록과 조회한 설치 skill 경로에서 사용할 수 없었습니다. 요청에 명시된 기준을 직접 적용했습니다.

- **삭제만 확인하는 시험, 요청된 제거 고정, prose pinning:** 발견하지 못했습니다.
- **tautology·구현 복제 판정기:** 새 ownership 시험은 실제 Store 전이와 SQLite 상태를 검사합니다. 생산 조건식을 복사하여 성공을 합성하지 않습니다.
- **과도하거나 무용한 시험:** binding·session·epoch·cancel과 grant/execution fence는 서로 다른 실패 조건이며 실제 변이 검출이 있습니다.
- **불필요한 추출·정규화:** 작은 실행 귀속 해석은 여러 기존 소비자가 사용합니다. 새 범용 workflow나 권한 원장은 없습니다. canonical payload/fingerprint 정규화는 C-3에 대응합니다.
- **거짓 확신:** release 성공과 fresh execution settle을 분리한 시험이 없어 B6을 놓칩니다. 64개 성공이나 변이 비율만으로 이 구간을 승인할 수 없습니다.
- **기존 약한 부정 단언:** 일부 이전 guard의 제한 없는 `throws()`는 남아 있습니다. 별도 차단 사유로 삼지 않았습니다.
- **보고서 대조:** `attempt-2/verification.md`, `attempt-3/verification.md`에는 같은 skill 관점과 overfit/slop 기준이 명시돼 있습니다. 현재 DoneClaim의 자체 검토도 읽었습니다. 별도의 attempt-4 독립 코드 리뷰 보고서는 제공되지 않았습니다.
- **notepad:** `attempt-4/journal.md`를 확인했습니다.

`stale_state`는 실제 blob과 revision/binding/session/epoch로, `dirty_worktree`는 status/diff로, `misleading_success_output`은 assertions·rows/events·변이 원문·종료 기록으로 대조했습니다.

문서는 API/native/293/294 완료를 주장하지 않습니다. 다만 “정확한 read-only 정산까지 취소가 기다린다”는 현재 문구는 B6이 해소돼야 온전히 성립합니다.

## 부모에게 반환하는 정확한 미실행 probe

**공백:** content delivery가 released지만 fresh read-only 실행은 아직 settled가 아닌 상태의 부모 취소입니다.

아래는 제안이며 실행하지 않았습니다. 부모의 tracked background/completion monitor에서 실행하고, 전체 출력을 보존하십시오. 기존 fixture와 공개 Store 전이만 사용합니다.

```sh
cd ~/Developer/zigmini-gateway-wt/collaboration292-wave1-5b22e7fc || exit
RUN_TMP=$(mktemp -d /tmp/zgw-t2-release-gate.XXXXXX) || exit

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
import { world } from "./test/fixtures/agent-collaboration-store.ts";
import {
  parentHold, queueParentRead
} from "./test/fixtures/agent-collaboration-store-continuation.ts";

const w = world(storage);
try {
  const p = parentHold(w);
  queueParentRead(w, p);
  const dispatched = w.store.dispatchArtifactRead(
    p.hold.id, p.binding, w.gate
  );
  const fresh = w.store.agentBinding("A");
  ok(fresh);
  ok(dispatched.continuation.targetBinding);

  w.store.claimArtifactRelease({
    holdId: p.hold.id,
    expectedRevision: dispatched.revision,
    representation: p.representation
  }, fresh, w.gate);

  const claimed = w.store.artifactSecurityHold(p.hold.id);
  ok(claimed);
  const delivered = w.store.recordArtifactDelivery({
    holdId: claimed.id,
    dispatchReceiptId: claimed.continuation.dispatchReceiptId,
    releaseReceiptId: claimed.continuation.releaseReceiptId,
    state: "released"
  }, dispatched.continuation.targetBinding);
  strictEqual(delivered.continuation.state, "released");

  const settlements = w.store.recentEvents("A")
    .filter(e => e.type === "agent.collaboration.read.settled");
  strictEqual(settlements.length, 0);

  const parent = w.store.getAgentRequest(p.parent.id);
  ok(parent);
  const receipt = w.store.cancelAgentRequest({
    requestId: parent.id,
    expectedRevision: parent.revision,
    reason: "gate-released-before-settle"
  }, w.main);

  console.log("B6_STATE", JSON.stringify({
    receipt,
    fresh,
    hold: w.store.artifactSecurityHold(p.hold.id),
    settlements,
    child: w.store.getAgentRequest(p.child.id)
  }));
  deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
  deepStrictEqual(
    w.db.query("SELECT data FROM agent_results WHERE id=?").get(p.result.id),
    { data: JSON.stringify(p.result) }
  );
  strictEqual(receipt.state, "cancel_requested");

  w.store.settleArtifactRead(p.hold.id, {
    settlementId: "gate-fresh-settled",
    ownedInFlight: 0,
    reconciled: true
  }, fresh);
  const terminal = w.store.cancelAgentRequest({
    requestId: parent.id,
    expectedRevision: receipt.revision,
    reason: "gate-released-before-settle"
  }, w.main);
  strictEqual(terminal.state, "cancelled");
  deepStrictEqual(w.store.getAgentRequest(p.child.id), p.child);
} finally {
  w.close();
}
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

현재 소스에서 예상되는 실패는 `receipt.state`의 **actual `cancelled`, expected `cancel_requested`**입니다. 수정 후에는 exact fresh settle 뒤에만 두 번째 취소가 `cancelled`가 되어야 합니다.

## checked artifact paths / 증거 한계

작업트리 기준은 `~/Developer/zigmini-gateway-wt/collaboration292-wave1-5b22e7fc`입니다.

직접 읽고 대조한 범위:

- 제품: `src/store.ts`의 전체 신규 협업 영역과 변경된 legacy decision/security 경계, `src/agent/collaboration-types.ts`, `src/security-allow.ts`, `src/protocol.ts`, `src/security-check.ts`, `src/decisions.ts`의 변경 hunk와 필요한 소비부.
- 시험: Store unit/guards/mutation 파일, `agent-collaboration-store.ts`와 `-core`, `-artifacts`, `-adversarial`, `-transfers`, `-boundaries`, `-races`, `-writer`, `-repairs`, `-continuation`, `-ownership`, `-read-ownership`.
- 변이 의존성: `test/fixtures/mutation.ts`, `mutation-child.ts`.
- 현재 증거: DoneClaim, docs, attempt-4 state/commands/cleanup/mutation/journal, 최종 green과 mutation 두 성공 로그, mutation 두 실패 로그, red ownership 발췌·read/session 전체 로그, 초기 typecheck 로그.
- 재사용 증거: attempt-2/3 verification, attempt-3 red와 source 식별 부분, 기존 242개 회귀 전체 로그, 과거 artifact/adversarial/epoch 실패와 mutation 실패·재검증, typecheck 기록과 실패 발췌.
- 선행·계약: T1 finalization/verification, 통합 주 계획·보충서·불변 승인문 전체, scope-resolution과 세 T2 실행/수리 지침.
- 문서: CHANGELOG Unreleased, 개선292, 지정 `task-2/docs.md`.

정확한 한계:

1. **B6의 신규 runtime red/green과 회귀·변이 증거가 없습니다.**
2. 최초 ownership red와 초기 attempt-2 일부 실패는 발췌만 보존돼 있습니다. 전체 raw 로그를 복원했다고 주장하지 않습니다.
3. 별도 attempt-4 독립 코드 리뷰 산출물은 없습니다.
4. LSP 조회는 실제로 `TypeScript 7.0.2 ... provides no tsserver.js` 오류로 실패했습니다. 타입 통과 근거는 제출된 실제 `tsc` 종료 기록입니다.
5. 변경 없는 과거 성공 검사는 재실행하지 않았습니다. 이 판정은 현재 source·현재 실행 증거와 명시한 과거 증거의 재사용입니다.

## not-checked scope / cleanup

API·owner 인증·Hub/native dispatcher·실제 파일 봉인·PDF/OCR·293/294 실제 adapter·브라우저·Android·전체 test:all·운영 환경은 검증하지 않았습니다. bug295 상류 수정도 통합하거나 재시험하지 않았습니다.

현재 cleanup receipt는 DB close 63개, migration close 1개, writer CLOSED 6개와 기록 PID 28개의 종료를 기록합니다. 독립 조회에서 `/tmp/zgw-t2-a4.EoNlGT`는 없었고, `~/.Trash/zgw-t2-a4.EoNlGT`의 inode는 영수증과 같은 **333617287**이었습니다. 기록 PID 조회도 출력 없이 종료 1이었습니다. `git diff --check`는 종료 0입니다.

검증자가 만든 임시 root·DB·서버·listener·브라우저 자원은 없습니다. 운영 DB/API/settings, 파일 변경, commit/push/merge를 수행하지 않았습니다.

**최종 판정: REJECT / needs-fix. B1–B5/E1의 확인은 유지하되, B6의 released-before-settle 취소 경로를 해소하기 전에는 T2 confirmed로 전환할 수 없습니다.**
