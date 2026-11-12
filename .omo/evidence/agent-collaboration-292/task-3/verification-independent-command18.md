st_01a1af25 [completed] model chatgpt-subscription/gpt-6-astra (planned chatgpt-subscription/gpt-6-astra-fast)
# 재개된 T3 command18 독립 게이트 보고서

**recommendation: APPROVE — command18 배정 컴포넌트에 한정**  
**판정: confirmed**  
**blockers: []**  
**NeedsFix: 이번 범위에서 확인된 필수 수정 없음**  
**NOT_READY: 전체 T3, live native snapshot, 실제 293/294 결합 및 협업 E2E**

기존 B2–B4의 구현 누락은 현재 소스에서 해소됐다. DoneClaim과 command18 종료 증거도 존재한다. 이번 승인은 Store 계보·stage 재검사·release fence와 로컬 artifacts 연결 증분만 대상으로 하며, 전체 기능 완료를 뜻하지 않는다.

## 1. 원래 의도와 사용자 결과

**originalIntent:** 선택 파일과 명시 결과를 변경 가능한 경로가 아닌 독립 봉인 bytes로 전달하면서, scoped 입력이 결과 이름 변경·text-only child reply·관리 outputs 재입력을 통해 일반 source 권한으로 승격되지 않게 하는 것이다.

**desiredOutcome:** 기존 업로드·이름 충돌·사본·Trash 동작을 보존하고, command16에서 T3에 배정한 실제 release/consumed-child 계보와 freeze 이후 payload0 경계를 닫는 것이다.

**userOutcomeReview:** 현재 Store는 직접 입력뿐 아니라 해당 실행의 실제 release와 소비된 child reply를 합산한다. 관리 outputs는 stage의 각 Store 경계에서 다시 검사하며, 결과 준비가 먼저 확정되면 새로운 release를 거절한다. 실제 파일 봉인·requester readback·scoped source materialization 금지와 연결한 시험도 있다.

## 2. 검토 기준과 입력 동일성

경로 기준:

- **T3:** `~/Developer/zigmini-gateway-wt/collaboration292-artifacts-5b22e7fc`
- **부모:** `~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc`
- **증거:** T3의 `.omo/evidence/agent-collaboration-292/task-3/`

읽기 전용으로 HEAD, 현재 diff, SHA-256과 Git blob을 직접 대조했다.

| 입력 | 직접 확인한 값 |
|---|---|
| HEAD | `e52ed56c4e35b0df9db20bc988f86622ea90bf18` |
| `src/store.ts` SHA-256 | `49b3b9084b7bbd3385fa93f0cd5c37a2d7f08f25456ed2c6e04a148224403b8d` |
| `src/agent/artifacts.ts` SHA-256 | `40c3dcd26594d93559bad992ffb3a921f48be6031b1b719ab7c07d3b4d75356f` |
| 실행 계획 SHA-256 | `49c01ba0ee02eca2578914f4fe149bb29d9f8ec804176318da5873bcdaa43c3a` |
| 규범 계약 SHA-256 | `9af1b014e008e867227cd25310cb6c83d6bd67ef08925ca2a4228795d222c4ae` |
| 채택 snapshot 경계 SHA-256 | `9364bd28e5474ff16a13313695bbbf2f7e01d92421399fd55666eb99abb0ac18` |

`command18-inputs.json`의 9개 현재 입력은 SHA-256/blob이 모두 일치했다. 과거 9개 입력 중 현재 변경된 것은 `artifacts.ts`이며, 나머지 8개는 과거 manifest와 일치한다. Store와 artifacts 변경에는 새 focused 검증이 제공됐다. `git diff --check`도 종료 코드 0이었다.

## 3. B1–B4 판정

### B1 — 완료 보고와 실행 결과: confirmed

`DoneClaim.md`, `recovery-runtime-command18.json`, `execution-command18.json`이 실제로 존재한다. 실행 목록에는 각 명령의 종료 결과가 있으며 pending 시험을 성공으로 계산한 항목은 확인하지 못했다.

DoneClaim은 승인 범위를 배정된 컴포넌트로 제한하고 `fullT3:false`, `wholeCollaboration:false`를 유지한다.

### B2 — direct/released/consumed-child 계보: confirmed

**기준:** N4, 채택 snapshot 경계 §6 및 `snapshot-boundary-accepted.md:225`.

**소스:** `src/store.ts:1431-1476`, `1488-1499`.

직접 확인한 동작:

- 직접 `payload.files`를 포함한다.
- reader와 실제 release를 `readOperationId`로 연결한다.
- held release는 저장된 `releaseReceiptId`와 실제 event seq를 대조한다.
- 원 execution의 consumed activation binding과 일치하는 release만 포함한다.
- consumed child reply의 manifest와 child 입력을 순회한다. text-only reply도 입력 계보가 남는다.
- 단순 reader 시작, 이전 owner 턴, 미소비 child reply는 포함하지 않는다.
- grant가 나중에 revoked돼도 기존 release 계보를 제거하지 않는다.
- 정렬·중복 제거한 입력 집합과 storageClass를 prepare transaction 안에서 모든 명시 파일에 적용한다.

**시험:** `test/unit/agent-collaboration-lineage.guards.ts:14-129`. DB 재개방, raw release 전후, revoke 이후, child 파일 유무, 원/fresh held binding을 구분한다. 생산 함수의 계산을 테스트 안에서 복제해 기대값으로 쓰지 않는다.

### B3 — 관리 outputs stage 재검사: confirmed

**기준:** N4의 관리 경로 재입력에 의한 scope 승격 금지, 채택 경계 §6.

**소스:** `src/store.ts:1093-1097`.

공통 검사가 실제로 호출되는 위치를 확인했다.

- begin: `src/store.ts:1157`
- claim: `src/store.ts:1204`
- seal: `src/store.ts:1215`
- request admission: `src/store.ts:1033`

`originRequestId`가 있는 논리 `outputs`만 서버 계보로 검사한다. 무관한 `source`는 계속 허용하며, 나중 release가 앞서 commit된 독립 사본을 소급 철회하지 않는다.

**시험:** `agent-collaboration-lineage.guards.ts:132-199`, `agent-collaboration-lineage-files.guards.ts:30-52`.

후자는 실제 artifacts provider를 promise barrier에서 멈춘 뒤 scoped release를 먼저 실행한다. provider 반환 후 stage는 거절되고 accepted artifact와 C의 recipient grant는 생성되지 않는다. 고정 sleep이나 상태 강제 주입은 없다.

### B4 — freeze-before-release payload0: confirmed

**기준:** 채택 경계 §6의 “선행 release는 계보 포함, 선행 freeze는 payload0”.

**소스:** `src/store.ts:1536`.

`result_preparing` 거절이 raw 최종 release(`1575`), 늦은 hold 생성(`1652`), held resume/dispatch(`1752`, `1771`), held 최종 release(`1792`)가 사용하는 공통 검사에 있다.

**시험:** `agent-collaboration-lineage-fences.guards.ts:10-61`.

- 시작된 raw reader보다 prepare가 먼저면 release가 거절되고 release event는 0이다.
- 늦은 scanner가 hold를 만들어 frozen request를 `waiting_owner`로 되돌리지 못한다.
- 이미 열린 hold는 prepare 자체를 막는다.

따라서 정상 Store 전이로 만들 수 없는 “열린 hold와 성공한 freeze의 동시 상태”를 조작한 시험을 요구하거나 성공 근거로 인정하지 않았다. held 최종 release의 공통 fence는 소스로 확인했고, 원/fresh held release 및 기존 parent cancellation 사례의 실행 증거를 별도로 확인했다.

## 4. 변경 입력의 실행 증거

시험을 재실행하지 않고, 실제 파일의 진단·종료 결과와 현재 시험 본문을 대조했다.

| 검사 | 확인한 결과 | 증거 |
|---|---|---|
| 수정 전 새 Store 사례 | 7 pass / 12 fail. 11개 제품 실패와 1개 fixture 실패를 구분 | `command18-red.log:27-76` |
| fresh fixture 수정 후 red | `source_copy` 대 `scoped_document` assertion 실패, exit 1 | `command18-fresh-red.log:25-43` |
| 새 계보/fence + 기존 artifacts | 42 pass / 0 fail, exit 0 | `command18-checks.log:28-51` |
| 실제 파일 연결 + 영향 Store 사례 | 11 pass / 0 fail, exit 0 | `command18-checks.log:92-107` |
| 최종 타입 | `tsc --noEmit`, exit 0 | `command18-type-final.log:46-68` |
| 새 실제 소스 변이 | seed `2787013236`, 8 killed, survivors 0 | `command18-mutation.json`, `command18-mutation-resources.log:25-33` |

보존된 제품 red의 핵심 진단은 다음과 같다.

```text
+ 'source_copy'
- 'scoped_document'
AssertionError: Missing expected exception.
```

변이 시험은 `test/mutation/agent-collaboration-lineage.test.ts`에서 실제 Store 소스를 복사·변경하는 기존 runner를 사용한다. 필수 6개와 seed로 선택한 2개를 실행하며, 각 변이의 원본 control과 지정 guard 검출을 요구한다. 현재 소스의 변이 위치와 JSON의 before/after를 대조했다.

분모는 새 행동 사례 21개와 mutation 시험 1개, 합계 22개다. 명시 assertion 실패만 세어도 **7/22 = 31.8%**로 20%를 넘는다. 여덟 번째는 ordinary source의 잘못된 정책 거절이다. compiler/import/crash/timeout을 watcher로 계산하지 않았다.

최초 `mutation_anchor_missing:direct-input`과 pressure 2로 시작 전에 차단된 두 실행은 실패·미실행으로 보존돼 있다. 이를 성공이나 killed mutant에 포함하지 않았다.

**로그 한계:** `command18-checks.log:1`은 선별된 시험 출력임을 명시하며, mutation 상세는 별도 JSON으로 분리돼 있다. 이 보고서는 보존된 진단·결과 레코드를 대조한 것이며, 원래 monitor의 전체 stdout/stderr를 직접 열람했다고 주장하지 않는다.

## 5. 파일 안전성·업로드·Trash

**confirmed — 기존 수락 범위 유지.**

- `src/agent/file-core.ts:27-40,103-159`: root와 각 조상 descriptor의 no-follow 열기, regular/nlink 검사, 같은 fd의 bounded read, 전후 stamp 및 경로 연결 재검사.
- `file-core.ts:161-195`: 전체 쓰기·fsync·exclusive rename, 기존 대상 비덮어쓰기.
- `src/agent/artifacts.ts:99-139`: 봉인 readback, 실제 grant/release 검사, committed ordinary copy만 materialization, scoped copy 제외.
- `artifacts.ts:146-156`, `src/store.ts:1826-1843`: Store 참조 보호와 tombstone 뒤 명시 Trash.
- `src/agent/api.ts:489-503`: 기존 업로드가 같은 이름 정제·번호 suffix·안전한 publication core를 사용한다.

실제 파일 시험에는 hardlink/symlink/ancestor link/FIFO, read 중 성장, 부분 publication 실패, digest 변조, 원본·사본 독립성, revoked grant, Trash 후 read 거절이 있다. API 출처 시험은 사본을 Trash로 옮긴 뒤 같은 이름으로 업로드하고 원 사본을 복원해 두 파일의 origin을 구분한다.

과거 원시 로그의 unit 23, API/files 53, type exit 0, seed `3354745756`의 9 killed/survivors 0을 확인했다. 과거 변이 증거를 이번 Store 변경의 검증으로 확대하지 않았다.

조상 rename 시험은 private directory helper를 직접 사용한다. 로컬 descriptor 검출 증거로는 인정하지만 실제 SDK writer/snapshot 경합 증거는 아니다.

## 6. 자원 기록과 정리

command18의 red, green, 관련 시험, 타입, mutation 및 차단 실행에 PRE/POST가 있다. disk, fseventsd, 개별 큰 Node/Bun, memory free, swap, pressure 항목을 확인했다. 부모 wrapper의 현재 SHA-256도 기록과 일치한다.

`command18-cleanup-first.log`와 `command18-cleanup-final.log`에는 총 10개 소유 root의 inode, `LSOF_EXIT=1`, wrapper PID 종료 확인과 `TRASH_EXIT=0`이 있다.

부모 `interruption-command13.json:53-65`의 이전 6개 root 정리 영수증도 확인했다. 이미 정리된 root를 다시 검사하거나 이동하지 않았다.

## 7. 과적합·유지보수 직접 검토

현재 제공된 skill 목록에는 `remove-ai-slops`, `programming`이 없다. 요청문에 명시된 기준을 현재 diff와 생산 코드·시험에 직접 적용했다.

- 삭제 사실·문서 문구만 확인하는 시험은 발견하지 못했다.
- begin/claim/seal/admission 사례는 서로 다른 실제 CAS 경계를 검증하므로 단순 중복으로 보지 않았다.
- 기대값은 실제 artifact ID, grant 수, release event, bytes와 class다. 계보 SQL을 테스트에 복제하지 않는다.
- fixture는 정상 Store 전이와 외부 제공자용 fixture ledger를 사용한다. 불가능한 frozen/held 상태를 직접 주입하지 않는다.
- `deriveOutputLineage`는 prepare와 stage의 두 소비자가 공유한다. 새 taint 저장소나 권한 체계를 추가하지 않았다.
- `file-core.ts`는 API 업로드와 artifacts가 실제 공동 사용한다. 불필요한 추출로 판단하지 않았다.
- provider 경합은 명시적인 promise barrier이고, 신규 시험에서 고정 sleep/polling은 발견하지 못했다.

부모 `review-command16.md:159-169`에도 같은 skill 관점과 삭제 전용·동어반복·mock·생산 추출 기준이 명시돼 있다. 다만 이전 입력의 리뷰이므로 이번 변경의 승인을 대신하지 않는다. 별도 command18 코드 리뷰 보고서와 독립 manual QA matrix/notepad는 제공되지 않았다. 현재 직접 검토와 시험별 대응을 대신 완료했으며, 별도 문서 부재 자체를 추가 제품 차단 조건으로 만들지 않았다.

## 8. 남은 실제 인터페이스 — NOT_READY

| 접점 | 아직 필요한 실제 증거 |
|---|---|
| T4 → T3/T8 snapshot | 단일 `SnapshotResult` export, authenticated ticket, `zgw.agent_snapshot`, immutable claim/complete receipt, 같은 SDK queue의 실제 writer/snapshot 경합 |
| T9 → cold reader | lifecycle/admission lease와 exact quiescence, attach/rotate/delete 경합 |
| 293 → stage | 실제 selected metadata/export 및 같은 Store transaction의 eligibility |
| 293 → document read | bounded text/pages/OCR, release callback, 실제 PDF sentinel·coverage·held/resume |
| 294 → Store | 실제 access/authority/outcome 및 revoke-all 연결 |
| T8 → result/settle | durable result intent, 예약된 동일 resultId, 실제 native settle 뒤 terminal commit |

T3 트리의 `host/omo-bridge/agent-collaboration.ts`는 직접 읽기에서 `ENOENT`였다. 현재 bytes 내부 포트를 native snapshot 소비 완료로 인정하지 않는다. 위 외부·native 공백은 T3 전체 수락에 남으며, 이번에 해결된 B2–B4 의무를 면제하는 근거도 아니다.

## 9. 확인한 아티팩트와 실행 범위

직접 확인한 주요 아티팩트:

- 부모 계획·계약, 승인 proposal, 채택 snapshot 경계
- 부모 `task-3/review-command16.md`, `interruption-command13.json`, resource wrapper
- T3 `DoneClaim.md`, runtime/execution/input/interface 문서
- 모든 `command18-*` red·green·타입·mutation·pressure·cleanup 증거
- `file-manifests.json`, 과거 `origin-unit/regression/typecheck/mutation-final.log`
- 변경 Store/API diff, artifacts/file-core, 신규 lineage fixture·unit·mutation 및 관련 기존 파일 시험

이번 검토자의 환경에서 직접 노출된 provider는 `chatgpt-subscription`이다. `PI_MODEL` 값과 account label은 관찰되지 않아 **unknown**으로 남긴다. 생산자 runtime 문서의 `gpt-6-astra`는 생산자 기록이며 검토자의 실제 모델로 옮겨 적지 않았다.

파일 작성, 제품·시험 수정, 테스트 재실행, 커밋, 운영 접근, 모델 probe, 다른 세션 조작은 하지 않았다.

**최종 판정: APPROVE / confirmed — 재개된 command18 T3 배정 컴포넌트만 승인한다. 전체 T3와 native·외부 결합은 NOT_READY다.**
