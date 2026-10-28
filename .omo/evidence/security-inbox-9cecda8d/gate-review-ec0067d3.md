# 보안 확인함 B1/B2 수정분 최종 재검토

<verdict>REJECT</verdict>

- recommendation: REJECT
- confidence: 높음. 원래 receipt 쓰기 실패와 인용 경계 수정은 코드·실행 산출물로 확인했다. 그러나 이번 검토 중 추가로 지정된 접수 후 회전 복구 오류 경로는 R2/R4를 여전히 위반한다. 검토자의 실제 Hub/MessageGuard probe와 부모의 실제 Hub+Store 회전 회귀시험 red log가 같은 결과를 보인다.
- reviewCommit: `ec0067d3be0ca9114c277cb977674329d6779435`
- reviewTree: `c39212e629885d15808e3cc1afee49acfea1775f`
- deltaBase: `b045bae17237be27ff30575b4eda796dca9a4834`
- featureBase: `55fd077a29e5084f84123f5c6cd498918d93a984`
- reviewRoot: `~/Developer/zigmini-security-review-9cecda8d`
- localEvidenceRoot: `~/Developer/zigmini-security-9cecda8d/.omo/evidence/security-inbox-9cecda8d`
- originalIntent: 기존 웹/Android 확인함에서 같은 보류 전송을 명시적으로 승인하거나 취소하고, 승인한 전체 정확값만 설치별로 기억·관리하며, 전송 결과를 HTTP/event/reconnect 어디서나 사실대로 확인하는 기능이다. 취소는 해당 전송에만 적용하고 원래 질문과 새 초안을 보존해야 한다.
- desiredOutcome: 실패로 표시된 전송이 나중에 몰래 복구 전송되지 않고, 서로 독립된 탐지값을 각각 정확하게 설명·기억·재사용하는 dev 반영 후보. detector/auth, repository/release 검사, legacy send-only, 원문 보호와 배포 경계도 유지되어야 한다.
- userOutcomeReview: receipt 저장 실패 시 원본이 복구 큐에 남는 기존 B1과 독립 인용값을 합치는 B2는 수정됐다. 하지만 정상 접수 후 close-recovery exhausted 분기에서는 failed 표시와 나중 전송이 여전히 공존한다. 따라서 사용자에게 정확한 실패 결과를 보장하는 후보로 승인할 수 없다.

## blockers

### B1-ADMISSION. 정상 접수 후 회전 복구 소진을 확정 실패로 표시하지만 복구 입력은 남는다

- severity: HIGH
- violatedCriterion: R2(정확한 HTTP/event/reconnect 상태), R4(저장과 dispatch의 부분 실패 구분). R 번호는 `plan.md` Requirement ledger 2/4다. `contract.md:108-119`도 receipt 없는 전송 결과를 unconfirmed로 유지하고, 이미 예약된 전송을 실패 저장 때문에 다시 선택 가능하게 만들지 않도록 한다.
- evidencePointer: `src/hub.ts:849-860`, `src/store.ts:1175-1181,1206-1222`, `src/security-check.ts:337-348,438-447`, `src/hub.ts:737-742,786-798,1335-1386`; 아래 P2 및 localEvidenceRoot의 `gate-exhaustion-red.log:7-39`.
- observation: `acceptMainUser`가 메시지·pending·receipt를 정상 커밋한 뒤 `Hub.sendText`는 close uncertainty와 exhausted가 함께 있으면 `SecurityRuntimeError("dispatch_failed")`를 던진다. `MessageGuard.dispatch`는 이를 failed로 영속화한다. 이 분기에는 pending 취소/제거가 없다. 연결 해제 시 exhausted 메모리는 초기화되고, 재연결의 정상 inventory로 close uncertainty가 해소되면 `recover()`가 pending 원본을 전송한다. 이후 ACK가 있어도 reconcile은 processing/unconfirmed만 처리하므로 failed hold는 sent로 갱신되지 않는다.
- userImpact: 사용자는 미전송 실패와 복구된 초안을 받지만 원본은 뒤에 전송될 수 있다. 웹의 `canRestoreHeld` 및 composer 복구는 failed를 확정 미전송으로 취급한다(`web/security-inbox.js:12-14`, `web/app.js:2681-2685`). 수동 재전송까지 하면 중복 원본 전송 위험이 있다.
- scope: 이 exhausted 분기는 이번 delta가 새로 만든 코드가 아니다. 사용자가 재검토 도중 B1의 접수/terminal-state 불변식에 포함하라고 명시한 인접 경로다. 수정된 receipt 실패 경로를 다시 실패로 오인하거나 범위 밖 취향으로 차단한 것이 아니다.
- exactFix: durable 접수가 끝나 복구 전송이 가능한 held 입력에는 `dispatch_failed`를 사용하지 말고 `dispatch_unknown`/unconfirmed를 유지하여 정확한 receipt ACK가 sent로 전환되게 한다. 확정 failed를 선택한다면 복구 가능한 입력이 남지 않는 경계에서 실패를 결정해야 한다. ordinary send의 기존 `session_close_recovery_exhausted` 계약은 유지한다.
- requiredEvidence: 실제 Hub+Store와 기존 회전 fixture로 inventory 오류를 exhausted까지 진행한 후 보안 승인, 연결 해제/재연결 또는 Store 재시작, inventory 정상화, 복구 ACK까지 확인하는 회귀시험. durable pending이 있으면 failed/초안 복구가 되지 않고, 복구 전송은 한 번이며 hold가 sent로 수렴해야 한다. 기존 receipt-write rollback 및 정상 승인 양성 대조도 유지한다.
- currentTestGap: 검토 commit의 `test/unit/rotation-recovery.guards.ts:140-149`는 일반 메시지의 오류만 확인한다. `test/unit/hub.test.ts:2061-2117`의 새 회귀시험은 receipt write 자체를 실패시켜 커밋을 막으므로 정상 커밋 후 exhausted 경로를 지나지 않는다. 196/196 및 전체 suite 통과가 이 인접 결함을 반증하지 않는다. 부모가 뒤에 추가한 별도 회귀시험은 바로 이 누락을 red로 증명했다.

## B1/B2 수정 자체의 판정

### 원래 B1 receipt 저장 실패: 해결 확인

`src/store.ts:1175-1181`은 기존 즉시 transaction 안에서 메시지, pending marker, receipt callback을 순서대로 실행한다. callback이 호출하는 `updateSecurityHold`도 같은 Store의 DB에 대한 중첩 transaction이다(`src/store.ts:754-760`). receipt-bearing UPDATE가 실패하면 예외가 외부 acceptance transaction까지 전파되어 메시지와 pending을 롤백한다. `appendEvent`는 INSERT만 하고 외부 dispatch하지 않는다(`src/store.ts:1144-1147`). Hub의 publish와 prompt는 acceptance 반환 뒤다(`src/hub.ts:849-867`).

기억과 dispatch reservation은 그보다 먼저 별도 commit된다(`src/security-check.ts:382-391`, `src/store.ts:728-751`). 따라서 receipt 실패 뒤 remembered=true를 유지하면서 failed/state_persist_failed를 표시하는 것은 맞다. receipt callback의 state 알림은 처리 상태만 발행하며 엔진 prompt를 호출하지 않는다(`src/main.ts:154-163`).

새 Hub 시험은 실제 Store를 사용하고 receipt 쓰기 경계만 주입한다. 실패 상태 signal을 동작 전에 등록하고 bounded timeout으로 기다린다. 복구 전 pending, 복구 prompt, Store reopen 후 prompt/pending/message가 모두 0이며 remembered 값은 남는지 확인한다. red log는 실제 pending=1, recoveryDispatches=1, storedMessages=1의 이전 실패를 보존한다. green/full log에서 같은 시험이 통과한다. 새 회귀시험의 기대값을 낮추거나 기존 시험을 제거한 delta는 없다.

공유 함수의 다른 호출자인 `src/store.ts:1862-1867`은 callback 없이 기존 transaction 내에서 호출한다. 선택적 인자이므로 기존 일반 decision admission을 바꾸지 않는다. 기록된 일반 Hub/rotation 시험과 실제 security contract, 새 정상 UI 승인 양성 대조가 정상 접수를 뒷받침한다. 단, 위 B1-ADMISSION은 정상 커밋 이후 상태 분류에 남은 별도 경로다.

### B2 독립 인용값의 경계: 해결 확인

`src/security-allow.ts:107-112`는 현재 hit를 감싼 quoted unit의 시작점 뒤에서 출발한 path에만 그 quote의 끝을 사용한다. 앞선 다른 path는 자기 match 길이로 끝난다. 반환 조건의 `match.index <= start < finish`와 enclosing hit 조건을 함께 보면, 뒤쪽의 관계없는 path가 이 수정 때문에 현재 hit를 소유할 수도 없다.

`test/unit/security-check.backend.guards.ts:45-60`의 두 사례는 같은 줄/다른 줄에서 address와 path의 정확값, 실제 Store 저장값, 각 값의 단독 재사용, 새로운 값의 재보류까지 확인한다. 기존 nested quoted path 검사는 `:130-131`에 유지된다. detector 코드·규칙·allow 파일은 이 delta에 없으며 직접 P1 probe에서도 raw occurrence 결과가 같았다.

### Android retry UUID 문서

`contract.md:129-133`은 웹의 request identity 유지와 Android의 명시적 재선택 시 새 UUID를 구분한다. 첫 gate가 확인한 실제 동작에 문서를 맞춘 변경이다. Android/web 소스는 이번 delta에서 바뀌지 않았다. 동일 hold/current revision과 durable claim의 중복 전송 방지 계약을 낮추는 변경은 아니다.

## 직접 실행한 probe와 추가 red 증거

### P1: 실제 canonical/detector 함수

검토 commit에서 `defaultChecker()`와 기존 `SAMPLES`로 두 독립 인용 사례 및 quoted path 내부 nested email을 실행했다. 검출 원문은 출력하지 않았다. canonical 확장 속성을 제외한 runtime 결과를 raw `occurrences()`와 deep equality로 비교했다.

```json
{"layout":"same-line","addressExact":true,"pathExact":true,"rawPreserved":true}
{"layout":"separate-lines","addressExact":true,"pathExact":true,"rawPreserved":true}
{"nestedQuotedPathPreserved":true}
```

명령 exit 0. 실제 테스트 suite나 브라우저를 새로 실행한 증거는 아니다.

### P2: 실제 Hub/MessageGuard의 접수 후 exhausted 분기

`Hub.prototype.sendText.call`, `MessageGuard.resolve`, `Hub.prototype.recover.call`을 호출했다. Store 대신 메모리 큐 double이 input을 넣고 receipt callback을 실행했다. `closeUncertain=true`, `closeRecoveries.exhausted=true`로 승인하여 실제 production 분기의 오류 분류를 확인했다. 이후 close uncertainty가 해소된 상태에서 실제 recover 함수를 호출했다. prompt transport는 호출 수만 세었다. 실제 SQLite·엔진·provider는 사용하지 않았다.

```json
{"probe":"real Hub/MessageGuard with memory queue double; close uncertainty cleared for recovery","statusBeforeRecovery":"failed","errorCode":"dispatch_failed","receiptLinked":true,"pendingAfterFailure":1,"recoveryDispatches":1,"statusAfterRecovery":"failed"}
```

명령 exit 0. 이 probe는 오류 분류와 복구 선택을 직접 재현한다. SQLite durability와 실제 연결 재시작까지 실행했다는 주장은 하지 않는다. durable 입력을 남기는 실제 Store SQL과, disconnect의 exhausted 초기화 및 inventory 회복 경로는 위 소스 위치에서 별도로 대조했다.

### P3: 부모의 실제 Hub+Store 회전 회귀시험

최종 판정 전에 추가된 localEvidenceRoot의 `gate-exhaustion-red.log`를 직접 읽었다. 명령은 `bun test test/unit/rotation-recovery.test.ts --test-name-pattern "admitted security input"`이며, 로그는 1 fail, `heavy` exit code 1을 기록한다. 시험명은 `admitted security input stays unconfirmed after close recovery exhaustion and follows its receipt`다.

출력된 시험 구간은 disconnected 후 inventory를 정상 목록으로 바꾸고 ready를 기다린다. 실제 수치는 다음과 같다.

```json
{"before":"failed","error":"dispatch_failed","pendingBeforeRecovery":1,"after":"failed","prompts":1}
```

기대값은 before=unconfirmed, error=dispatch_unknown, after=sent, pendingBeforeRecovery=1, prompts=1이다. 실패 stack은 기존 `rotation-recovery.guards.ts:82`의 rig를 통과한다. 실제 Hub+Store 및 결정적 recovery ticks를 사용했다는 부모의 설명은 이미 읽은 기존 rig와 일치한다. 새 시험 전체와 아직 커밋되지 않은 부모의 수정 코드는 읽지 않았다. 부모는 이 red가 ec0067d3에 대한 결과임을 명시했으며, 검토자는 고정 worktree의 같은 실패 경로와 독립 P2 결과로 교차 확인했다. 이후 수정 예정/green 주장을 이 후보의 증거로 대체하지 않는다.

## 현재 실행 증거 감사

아래 raw log는 localEvidenceRoot, 추적 문서는 reviewRoot의 `.omo/evidence/security-inbox-9cecda8d` 기준이다. 실행기를 새로 돌렸다고 표현하지 않는다.

| 증거 | 직접 확인한 내용 |
| --- | --- |
| `gate-regressions-red.log` | 새 세 사례 3 fail. 두 canonical equality 실패와 실제 Hub/Store의 pending=1, recoveryDispatches=1, storedMessages=1이 출력된다. |
| `gate-regressions-green.log:1-4,20-21,240-252` | typecheck 명령 뒤 세 회귀사례 포함 196 pass/0 fail. |
| `gate-corrected-full-suite.log:1-4,2131-2134,2717-2718,3011-3023,3169-3170,3319-3322` | `tsc --noEmit && bun test test/unit && bun test test/contract`; 2546 unit/0 fail, 133 contract/0 fail. 보안 contract도 실제로 실행됐다. tracked/모든 reachable Git metadata·objects/npm·APK-source 검사 통과. |
| tested/review tree 비교 | `679dcb875d55eaf29941c37934eb12c206143bab` 대 `c39212e629885d15808e3cc1afee49acfea1775f`의 실제 git diff는 QA JSON/MD, fresh mutation JSON, verification MD 네 증거 파일뿐이다. 제품/시험 코드 차이는 없다. |
| `gate-security-before-commit.log` | tracked 및 pack/APK 검사 2 pass/0 fail. 새 metadata 전체 검사 완료를 이 파일로 주장하지 않는다. |
| `gate-security-fixed-commit.log:1-32` | 검토 중 실제 파일이 존재함을 확인했다. private-list 존재 확인, USER/LOGNAME 및 명시적 private-list 전달 후 20 pass/0 fail; reachable refs/objects 검사 포함. monitor 완료 exit 자체는 이 검토자가 조회하지 않았다. |
| `mutation/2026-10-23T232640.194Z-security-check-seed1523557096.json` | seed 1523557096, 16 결과, survivors 0, 11938 ms. 정확히는 assertion/error kill 15개와 bounded timeout 1개다. 16개 전부 assertion kill이라고 해석하지 않는다. 기존 여섯 equivalent 사유와 표본/예산은 유지됐다. |
| `verification.md` 및 첫 gate | 이전 Android build/mutation, web mutation, 원래 19행 QA의 증거와 한계를 보존한다. 이번에는 해당 unchanged 입력을 다시 빌드/실행하거나 모든 옛 파일을 재감사하지 않았다. |
| `gate-exhaustion-red.log` | 위 P3의 추가 회귀시험 1 fail. 이전 전체 suite가 놓친 B1-ADMISSION의 구체적 실패 증거다. |

실제 delta의 `git diff --check b045bae1 ec0067d3`는 exit 0이었다. 첫 상태 조회에서 검토 worktree는 clean detached HEAD였다. 최종 `rev-parse`로 commit/tree를 다시 확인했고, status에는 이 보고서 하나만 untracked로 나타났다. 전체 14개 변경 목록과 diff를 확인했고, 제품 코드는 Hub/Store/canonical 조건에 한정된다. detector/auth/engine, 버전·배포 파일, Android/web 소스, 200-202 항목 변경은 없다.

## 새 실제 화면 QA 감사

다섯 PNG를 모두 image read로 직접 열었다. 크기는 2880 x 1800이며 기록된 1440 x 900 CSS viewport, scale 2와 일치한다. JSON/MD의 동작 수치와 스크린샷이 입증하는 화면 범위를 구분했다.

| artifact | 화면에서 직접 확인한 결과 |
| --- | --- |
| `gate-quoted-values.png` | 주소와 경로가 서로 분리된 전체 값으로 표시되고 결합 승인 설명 및 두 선택이 보인다. 중간 설명이 값에 섞이지 않는다. |
| `gate-receipt-failed.png` | 첫 hold는 실패·값 기억됨, 승인 controls 없음. 둘째 hold는 두 값이 분리된 pending이며 원래 첫 입력이 composer에 복구되어 있다. |
| `gate-after-restart.png` | 첫 hold의 실패와 둘째 hold의 취소가 유지되고 composer가 보존된다. 화면만으로 DB pending 수를 증명하지 않는다. |
| `gate-independent-reuse.png` | 주소/경로의 개별 새 메시지와 두 응답이 보이고 이전 실패/취소 카드가 유지된다. |
| `gate-normal-approval.png` | 새로운 값의 실제 메시지/응답과 sent·remembered 상태가 보인다. 단순히 모든 전송을 막아 회귀시험을 통과한 것은 아니다. |

`gate-correction-qa.json:6-23`은 receipt failure 뒤 provider 0, restart 전 pending 0, restart 뒤 provider 0, 개별 재사용 1/2, 새 승인 3을 기록한다. 이 숫자의 별도 raw HTTP/WS/Aside transcript는 입력 artifact 목록에 없다. 따라서 PNG만으로 provider count를 새로 측정했다고 주장하지 않는다. 새 실제 Hub/Store 회귀시험과 정상 gateway contract를 함께 대조했다.

fault injection은 `test/fixtures/security-inbox-qa.ts:9-23,49-53`에만 있다. `startInboxServer`는 seed 뒤 prepare를 실행하고 나중에 gateway를 시작한다(`test/fixtures/inbox-server.ts:235-239,354`). restart는 gateway 종료 및 RPC close를 기다린 후 whileStopped callback을 실행하고 다시 시작한다(`:380-385`). trigger DB는 이 격리 dataDir에서만 열리며 production API나 실행 중 DB의 별도 접근을 추가하지 않는다.

`gate-corrected-qa.log:4-5`의 READY/CLEANED를 직접 읽었다. owned tab=0은 JSON, socket close·Aside exit 0·임시 HOME 제거·남은 process 없음은 verification 기록이다. 별도 정리 명령 transcript는 제공되지 않았다. 이 검토는 새 browser/emulator/server/provider를 실행하지 않았다. 기존 QA는 receipt 실패를 검증하지만 B1-ADMISSION의 정상 접수 후 exhausted는 다루지 않는다.

## remove-ai-slops / programming 직접 점검

다음 skill 및 TypeScript reference를 직접 읽고 이번 diff, 새 시험과 인접 production에 적용했다.

- `~/.zigmini/omo/5.1.35-zgw.8/node_modules/omo-ai/plugin/skills/remove-ai-slops/SKILL.md`
- `~/.zigmini/omo/5.1.35-zgw.8/node_modules/omo-ai/plugin/skills/programming/SKILL.md`
- 같은 programming 디렉터리의 `references/typescript/README.md`

| 관점 | 이번 delta의 판정 |
| --- | --- |
| 과다·무용 시험 | 세 회귀사례는 실제 red를 재현하고 각각 receipt 원자성, 같은 줄/다른 줄 경계를 관찰한다. 무용 사례로 보지 않는다. recovery/reopen 검사는 B1 결과의 지속성을 검증하므로 단순 assertion 수 팽창이 아니다. |
| deletion-only·제거 요청만 검증 | 문자열 부재나 삭제된 호출 자체를 pin하지 않는다. pending/message 부재는 실제로 나중 전송하면 안 된다는 요청 결과이며 정상 전송 양성 대조와 짝이다. |
| tautology·implementation mirroring | 기대값은 입력 fixture와 명시된 0회 전송 불변식에서 나온다. canonical 알고리즘이나 transaction 구현식을 복제해 비교하지 않는다. |
| mock 정직성 | 새 Hub 시험은 실제 Store이며 receipt 쓰기만 실패시킨다. 실제 SQLite trigger QA가 다른 계층에서 같은 오류를 확인한다. 이 시험이 post-commit exhausted까지 검증한다고 확대하면 거짓 신뢰가 되며, 그 누락은 B1-ADMISSION으로 기록했다. |
| 불필요 extraction·parsing·normalization | production helper/계층·새 parsing·정규화 없음. 기존 transaction으로 callback을 옮기고 path 소유 조건 하나를 고친다. fixture helper는 설치/제거 두 호출에 쓰인다. |
| 비결정성·prose pinning | 새 async 시험은 동작 전 상태 구독과 bounded timeout을 사용한다. sleep 성공 대기, prose pinning, skip/only, 오류 suppression은 delta에 없다. |
| 타입·기존 패턴·유지보수 | 선택적 typed receipt 인자는 기존 호출과 맞는다. 새 test의 `FakeOmo as unknown as OmoClient` 및 non-null assertion은 skill의 엄격 기준에는 못 미치지만 인접 repository fixture 패턴이며 이번 사용자 결과 실패의 증거는 아니다. NOTE로만 남긴다. 대형 기존 파일 분리는 이 read-only 수정분 검토 범위가 아니다. |

이전 `gate-review-b045bae1.md`는 두 skill 관점과 overfit/slop 분류를 명시적으로 다뤘음을 직접 확인했다. 별도 `integration-check.md`는 동일 분류의 명시적 절이 없으며 과거 계약 불일치 보고서다. 이 coverage gap은 그대로 기록하고 이번 직접 점검으로 소급 수정하지 않는다. 추가 reviewer를 만들지 않았다.

## checkedArtifactPaths 및 증거 공백

직접 읽은 범위는 위 표의 모든 현재 raw log/JSON/PNG, 추가 `gate-exhaustion-red.log`, 이전 gate 전체, `plan.md`, `contract.md`, `verification.md`, `integration-check.md`, 실제 delta와 다음 인접 파일이다.

- `src/hub.ts` sendText/recover/prompt/close-recovery, `src/store.ts` acceptance/receipt/claim/reservation 및 다른 acceptance caller, `src/security-check.ts` detector와 guard lifecycle, `src/security-allow.ts`, `src/main.ts` state callbacks.
- `test/unit/hub.test.ts` 새 회귀 및 인접 보안 사례, `test/unit/security-check.backend.guards.ts` 새 두 guard와 nested/raw 사례, `test/unit/security-check.guards.ts` fixture, `test/unit/rotation-recovery.guards.ts`, `test/contract/security-check.contract.test.ts`.
- `test/fixtures/security-inbox-qa.ts`, `test/fixtures/inbox-server.ts` startup/restart 경계, `web/security-inbox.js` failed 초안 정책, `web/app.js` composer 복구.
- `CHANGELOG.md`, `docs/patch-notes-next.md`의 delta.

정확한 한계:

1. 부모의 추가 회전 회귀시험은 raw red log와 그 안의 실행 구간을 읽었다. 구현 checkout의 unstaged 시험 전체나 수정 코드는 읽지 않았으며 이 보고서의 검토 대상을 ec0067d3 이후로 바꾸지 않았다. 수정 후 green과 새 후보 판정은 다음 fresh re-review의 몫이다.
2. 전체 suite, mutation, Android/web QA를 검토자가 다시 실행하지 않았다. 기존 증거에서 실제 결과와 same-tree 대응을 확인했다. 추가 설치·대형 테스트·서버 실행 금지를 지켰다.
3. LSP reference 조회는 유효한 TypeScript installation을 찾지 못해 실패했다. 설치하지 않았고 source 검색/인접 코드로 caller를 추적했다. 기록된 tsc 통과와 새 LSP 성공을 혼동하지 않는다.
4. notepad 경로는 제공되지 않았고 검토 `.omo`에서 notepad 파일도 찾지 못했다. plan/contract/verification을 사용했다.
5. JS eval 도구가 없어 `bun -e`로 SDK `agentToolkit.status()`를 조회했다. `ULW_LOOP_PLAN_MISSING`이 반환되어 지정 fallback `.omo/evidence/security-inbox-9cecda8d-gate-review.md`에만 썼다. 새 plan은 만들지 않았다.
6. parent-owned 최종 문서 상태 갱신, 최종 report/commit을 포함한 보안 검사, 필요한 verified commit, 단일 dev 통합과 normal push 및 원격 SHA 확인은 남은 전달 단계다. 이를 별도 구현 blocker로 세지 않았다. 현재 REJECT가 해소되기 전 통합/push 승인으로 사용할 수는 없다.

검토자의 유일한 파일 변경은 이 보고서다. 원본 dirty checkout과 구현 checkout은 수정하지 않았다. B1-ADMISSION을 수정한 다음 해당 delta와 새 증거에 대한 fresh re-review가 필요하다.
