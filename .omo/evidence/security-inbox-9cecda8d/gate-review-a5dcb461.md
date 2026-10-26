# 보안 확인함 최종 한 줄 수정 게이트 검토

<verdict>APPROVE</verdict>

- recommendation: APPROVE
- confidence: 높음. 지정 delta의 실제 코드와 회귀시험, raw red/green 결과, 전체 suite 및 보안 검사 결과, 테스트 트리와 후보의 차이를 대조했다. 전체 기능을 새로 실행한 판정은 아니다.
- blockers: []
- reviewCommit: `a5dcb4613aab1e552f794c59aec35a5b0132a779`
- reviewTree: `17293f897f33aec21fe7d5ec6f207e76d8fb7dea`
- deltaBase: `ec0067d3be0ca9114c277cb977674329d6779435`
- featureBase / localOriginDev: `55fd077a29e5084f84123f5c6cd498918d93a984`
- reviewRoot: `~/Developer/zigmini-security-review-9cecda8d`
- evidenceRoot: reviewRoot의 `.omo/evidence/security-inbox-9cecda8d`
- rawEvidenceRoot: `~/Developer/zigmini-security-9cecda8d/.omo/evidence/security-inbox-9cecda8d`
- originalIntent: 기존 웹/Android 확인함에서 한 전송을 한 identity로 승인·취소하고 즉시 잠그며, 명시적으로 전송·기억한 전체 정확값만 설치별로 보존·관리한다. 원래 질문과 새 초안을 보존하고 미승인 원문을 모델·일반 기록에 노출하지 않는다. legacy send-only, detector/auth 및 repository/release 검사는 독립적으로 유지한다.
- desiredOutcome: 정상 접수된 원본이 복구 대기 중인데도 확정 실패로 표시되어 초안 복구나 재전송을 유도하지 않는다. 동일 receipt로 전송 여부를 추적하여 한 번 복구 전송하고 정확한 ACK 뒤 sent로 수렴하는 dev 반영 후보를 받는다.
- userOutcomeReview: 이번 한 줄은 그 결과를 충족한다. 이전 gate의 유일한 blocker인 B1-ADMISSION은 해결됐다. 원래 receipt-write rollback 및 독립 인용값 수정은 이 delta에서 변경되지 않았고 현재 focused/full 결과에서도 해당 회귀시험이 통과했다. 아직 dev 통합·push 완료를 뜻하지 않는다.

## B1-ADMISSION 판정: 해결

위반 기준이었던 R2(정확한 상태·재연결·중복 전송 방지), R4(기억과 dispatch의 부분 실패 구분)는 `plan.md:18-31` 및 `contract.md:108-123`의 계약에 따라 확인했다.

1. `src/store.ts:1175-1181`은 message, pending marker, receipt link를 같은 transaction에서 커밋한다. `src/hub.ts:849-854`는 그 반환 이후에만 publish한다. 따라서 이 분기의 오류는 접수 전 확정 미전송 오류가 아니다.
2. `src/hub.ts:857-860`의 held 분기는 이제 `SecurityRuntimeError("dispatch_unknown")`이다. 일반 전송의 `session_close_recovery_exhausted`는 그대로다. 접수 전 이미지 검사의 `dispatch_failed`는 `src/hub.ts:848`에 유지되어 있다.
3. `src/security-check.ts:443-451`은 이 오류를 unconfirmed로 저장한다. `changed()`는 live 승인 closure와 alarm을 제거하지만 durable receipt와 예약을 없애거나 승인을 다시 열지 않는다(`:310-324`). 기억 여부를 지우는 변경도 없다.
4. 연결 해제는 exhausted 메모리를 초기화한다(`src/hub.ts:737-743`). 재연결은 close 상태를 확인하고 pending 입력을 복구한다(`:786-798`, `:1335-1395`). `src/store.ts:1206-1222`는 이미 dispatched인 입력을 pending에서 제외하며, `src/hub.ts:1631-1636,1658`에도 dispatch 경계의 중복 방지가 있다.
5. prompt의 성공 응답은 해당 input을 ACK한다(`src/hub.ts:1659-1662`). `src/store.ts:1082-1098`은 ACK 저장 뒤 receipt listener를 알린다. `src/store.ts:776-786`은 같은 messageSeq의 main.input과 그 input.seq의 ACK를 연결한다. `src/security-check.ts:337-348`은 processing뿐 아니라 unconfirmed도 sent로 갱신한다.

**delta 회귀 분석:** 복구 가능 입력의 오류 분류만 failed에서 unconfirmed로 바로잡았으며, 접수·receipt transaction, 복구 대상 선정, 중복 방지, 일반 전송 오류 및 접수 전 실패 경계에는 변경이 없다.

## 새 회귀시험의 직접 검토

`test/unit/rotation-recovery.test.ts:13-42`와 `test/unit/rotation-recovery.guards.ts:45-95` 전체를 읽었다. 실제 Hub, Store, MessageGuard를 쓰고 기존 Native transport fake와 주입된 recovery tick을 재사용한다. optional guard factory와 정리가 rig에 추가됐으며 기존 guard 본문과 기대값은 바뀌지 않았다.

상태 listener는 승인 전에 등록된다. inventory 실패와 세 번의 결정적 tick으로 실제 exhausted 분기를 만든 뒤 승인한다. failed와 unconfirmed 양쪽을 관측하므로 잘못된 failed를 단순 timeout으로 놓치지 않는다. 초기 상태와 pending 수를 보관하고 disconnect, 정상 inventory, reconnect를 거쳐 최종 상태와 prompt 횟수를 함께 검증한다. 기대값은 `{before: unconfirmed, error: dispatch_unknown, pendingBeforeRecovery: 1, after: sent, prompts: 1}`이다. 2초 timer는 실패 상한이며 성공을 기다리는 sleep이 아니다.

- raw `gate-exhaustion-red.log:7-40`: 같은 시험·기대 assertion에서 실제 before/after가 failed, error가 dispatch_failed이며 pending=1, prompts=1이었다. 1 fail 및 heavy exit 1이 기록돼 있다. 이전 `gate-review-ec0067d3.md`의 독립 재현과 일치한다.
- raw `gate-exhaustion-green.log:4,8-18,241-254`: typecheck 다음에 새 회귀, 기존 ordinary exhaustion, receipt-write rollback 등이 통과한다. 합계 197 pass, 0 fail이다. red 로그의 assertion 구간은 현재 소스와 일치한다.
- raw `gate-final-full-suite.log:2425`에서도 새 회귀가 통과한다. 같은 로그 `:2718-2719`에는 독립 인용값 두 사례의 통과가 있다.

이 시험은 오류 문자열 하나만 pin하는 검사가 아니다. 실제 durable 입력과 복구 prompt, receipt에 따른 상태 수렴이 함께 실패해야 한다. 테스트 자체를 이번 검토에서 재실행했다고 주장하지 않는다.

## 실행 증거와 same-tree 감사

| 증거 | 직접 확인한 결과와 범위 |
| --- | --- |
| `gate-final-full-suite.log:1-4,3021-3024,3320-3323` | `tsc --noEmit && bun test test/unit && bun test test/contract`. 2547 unit / 0 fail / 156 files / 196.97 s, 133 contract / 0 fail / 47 files / 373.93 s. |
| 같은 로그 `:3170-3171` | 실제 security inbox contract의 consent, 인증, once dispatch, restart 사례 통과. |
| 같은 로그 `:2131-2134` | tracked 파일, 모든 reachable commit/tag/file/ref, npm 및 APK-source 보안 검사 통과. wrapper는 private-list 존재를 확인하고 그 경로 및 USER/LOGNAME을 isolated HOME에 명시적으로 전달한다. |
| `gate-final-security-before-commit.log:1-14` | 같은 환경 보존 조건에서 tracked 및 npm/APK 검사 2 pass / 0 fail. 전체 ref 검사라고 과장하지 않는다. |
| `gate-final-security-commit.log:1-32` | 최종 commit/ref용 raw 결과 20 pass / 0 fail. reachable Git metadata/objects와 package/source 검사 포함. |
| `mutation/2026-10-23T234530.176Z-rotation-recovery-seed843930964.json` | 16개 개별 mutant의 before/after와 killedBy를 확인했다. 모두 killed, survivors=[], excluded={}. 관련 rotation 불변식의 증거이며 새 오류 분류 한 줄을 직접 mutate한 결과라고 해석하지 않는다. 그 분류는 실제 red/green이 검증한다. |
| tested tree 대 후보 | `git diff 399a17719d687af4c4b9ee8f82981c48a79f2321 HEAD`의 유일한 차이는 `verification.md` 끝의 최종 결과 8줄이다. 코드·시험·fixture·설정은 동일하다. |
| delta 범위 | 실제 diff는 9개 파일이다. production은 Hub 한 줄, 시험은 regression 및 rig, 나머지는 이전 보고서·mutation 결과·계약·검증 기록·203/204 관련 문서다. detector/scanner/예외/예산, web/Android, engine, 버전·배포 파일 및 200-202 변경은 없다. |
| 직접 실행한 Git 검사 | 시작 시 clean detached HEAD 및 지정 commit/tree를 확인했다. `git diff --check ec0067d3be0ca9114c277cb977674329d6779435 HEAD`는 진단 없이 exit 0. local origin/dev는 지정 base와 같다. 원격 fetch나 push는 하지 않았다. |

전체 raw log의 `invalid_decision` 출력은 `gate-final-full-suite.log:1240-1261`의 오류 후 재시도 시험 안에 있으며 해당 시험이 통과했다. 이를 suite 실패로 세지 않았다.

실행 monitor의 exit 0은 사용자 입력과 verification ledger에 기록돼 있다. 이 검토는 monitor 세션을 다시 조회하지 않았고 raw log의 명령·실제 pass/fail 요약으로 교차 확인했다. raw log 자체에 tested tree 해시가 찍혀 있지는 않다. 지정된 tested tree와 후보의 객체 차이는 직접 Git으로 확인했다.

## 실제 화면 증거의 제한된 재사용

`manual-qa.md`의 원래 19행, `manual-qa-results.json`의 관련 상태/요청 기록, `gate-correction-qa.md` 및 JSON의 8행 보정을 읽고 이전 두 gate의 검사 범위를 대조했다. 이번에는 해당 전체 기능 QA를 재수행하지 않았다.

raw `web-unconfirmed-final.png`만 추가로 직접 열었다. 미확인 문구, 자동 재전송하지 않는다는 안내, 비활성처럼 표시되는 두 선택과 별도 상태 확인 버튼, 성공 표시가 없는 화면을 확인했다. 실제 disabled 속성과 요청 동작은 원래 QA 기록의 증거이며 PNG만으로 새로 측정하지 않았다. 이 화면은 HTTP abort 시나리오이므로 이번 exhausted admission의 실화면 실행이라고 바꾸어 부르지 않는다. 동일한 기존 unconfirmed UI 계약과 새 실제 Hub/Store 경로의 상태 수렴 증거를 연결해 사용한다.

receipt-write rollback, 독립값 재사용, 정상 승인 양성 대조의 다섯 PNG는 이전 gate가 직접 읽은 증거를 재사용했다. 이번 한 줄로 클라이언트 렌더링·응답 형태나 그 경로를 바꾸지 않았으므로 전부 다시 열거나 emulator를 다시 돌릴 이유는 없다. 기존 Android 빌드·mutation과 web mutation을 이번 검토의 새 실행으로 주장하지 않는다.

## remove-ai-slops / programming 직접 점검

다음 skill과 TypeScript reference를 읽고 이번 diff, 시험 전체, 인접 production 경로에 직접 적용했다.

- `~/.zigmini/omo/5.1.35-zgw.8/node_modules/omo-ai/plugin/skills/remove-ai-slops/SKILL.md`
- `~/.zigmini/omo/5.1.35-zgw.8/node_modules/omo-ai/plugin/skills/programming/SKILL.md`
- 같은 programming 디렉터리의 `references/typescript/README.md`

| 점검 항목 | 결과 |
| --- | --- |
| 과다·무용 시험 | 하나의 신규 lifecycle 회귀다. 기존 green suite가 놓친 구체적 red를 검출하며 unrelated assertion을 늘리지 않는다. |
| deletion-only·요청된 제거만 검사 | 삭제된 호출이나 소스 문자열 부재를 검사하지 않는다. 실제 admission 이후 결과를 검사한다. |
| tautology·implementation mirroring | 기대 상태·pending·prompt 수는 사용자 계약에서 정해진 값이다. production 분기식을 다시 계산하거나 같은 helper의 출력을 기대값으로 삼지 않는다. |
| mock 정직성 | Store/Guard/Hub는 실제 객체다. Native fake가 transport ACK를 제공하지만 접수·receipt 연결·복구·상태 분류를 우회하지 않는다. live provider 또는 완전한 E2E라고 부르지 않는다. |
| 불필요 extraction·parsing·normalization | production 추가 helper, parsing, normalization, fallback, 새 의존성은 없다. 기존 rig 재사용을 위한 선택적 guard factory는 실제 테스트 연결점이다. |
| 비결정성·오류 억제·prose pinning | 동작 전 listener와 bounded timeout, 수동 recovery tick을 사용한다. 새 sleep/poll, skip/only, 타입 오류 억제, 자연어 문구 assertion은 없다. |
| 기존 패턴·유지보수 | typed SecurityRuntimeError를 기존 오류 처리 seam에서 사용한다. 기존 큰 Hub를 이 수정과 무관하게 분리하지 않는다. 기존 시험을 약화하거나 삭제하지 않았다. |

NOTE: 새 시험의 `guard.list()[0]!.id`(`test/unit/rotation-recovery.test.ts:24`)는 programming skill의 non-null assertion 금지와 어긋난다. hold가 없으면 시험이 실패하므로 거짓 성공이나 R2/R4 위반 증거는 아니다. 사용자 지정에 따라 스타일 NOTE로만 남긴다.

이전 `gate-review-ec0067d3.md`는 두 skill과 과다/무용, deletion-only, tautology/implementation mirroring, mock, 불필요 추출/정규화, 비결정성, 타입 관점을 명시적으로 다룬다. `gate-review-b045bae1.md:114-135`도 같은 관점을 명시한다. 초기 `integration-check.md`에는 해당 분류를 명시한 점검이 없다는 기존 coverage gap이 남아 있다. 이 보고서가 과거 보고서를 소급 보완했다고 주장하지 않으며, 이번 직접 점검을 그 보고서 대신 생략하지 않았다. 단일 reviewer 지시를 지켰다.

## checkedArtifactPaths와 정확한 한계

직접 확인한 artifact는 위 표와 본문의 모든 경로 및 다음 범위다.

- reviewRoot: `src/hub.ts` admission/recover/close-recovery/prompt, `src/store.ts` acceptance/pending/dispatch reservation/receipt/ACK, `src/security-check.ts` constructor/dispatch/reconcile/changed.
- reviewRoot: `test/unit/rotation-recovery.test.ts`, `test/unit/rotation-recovery.guards.ts`, 실제 전체 delta와 `CHANGELOG.md`, `docs/patch-notes-next.md`의 diff.
- evidenceRoot: `plan.md`, `contract.md`, `verification.md`, `gate-review-ec0067d3.md`, `gate-review-b045bae1.md`의 관련 검토 절, `integration-check.md`의 입력·초기 findings 및 skill coverage 검색, `manual-qa.md`, `manual-qa-results.json`의 관련 구간, `gate-correction-qa.md/.json`, 새 rotation mutation JSON.
- rawEvidenceRoot: `gate-exhaustion-red.log`, `gate-exhaustion-green.log`, `gate-final-full-suite.log`의 명령·관련 사례·보안 검사·결과 구간, `gate-final-security-before-commit.log`, `gate-final-security-commit.log`, `web-unconfirmed-final.png`.

증거 공백/범위 제한:

1. 새 테스트·빌드·mutation·브라우저·서버·emulator·provider를 실행하지 않았다. 승인 근거는 고정 source 검토와 보존된 실제 실행 artifact이며 금지된 무거운 재검사를 하지 않았다.
2. LSP definition 조회는 유효한 TypeScript installation을 찾지 못해 실패했다. 설치하거나 설정을 바꾸지 않았고 해당 Store ACK 구현은 source 검색과 read로 확인했다. 새 LSP/typecheck 성공을 주장하지 않는다.
3. notepad 경로는 제공되지 않았고 reviewRoot의 `.omo`에서 해당 이름의 파일도 찾지 못했다. plan/contract/verification을 사용했다. 명시된 결과 기준에 필요한 artifact가 빠진 것으로 확인되지는 않았다.
4. JS eval 도구가 없어 reviewRoot에서 `bun -e`로 SDK `agentToolkit.status()`를 읽었다. `ULW_LOOP_PLAN_MISSING`이 반환되어 fallback `.omo/evidence/security-inbox-9cecda8d-gate-review.md`에만 보고서를 썼다. 새 plan을 만들지 않았다.
5. raw log의 monitor 종료 코드 및 실행 당시 tree binding은 위에 명시한 한계가 있다. 기존 Android/web mutation, 전체 화면 및 cleanup의 모든 원시 transcript를 이번 작은 delta에서 다시 감사하지 않았다.
6. 최종 문서 상태 갱신, 이 보고서까지 포함한 최종 metadata 보안 검사, 필요한 최종 commit, 단일 dev 통합·normal push·원격 SHA 확인은 부모의 남은 전달 단계다. 이번 구현의 추가 blocker도, 이미 완료한 작업도 아니다.

검토자의 유일한 파일 변경은 이 보고서다. 구현 수정, worktree 잠금 해제·제거, 커밋·통합·push 또는 원래 gateway checkout 변경은 하지 않았다. 지정 후보의 최종 delta를 승인한다.
