# 보안 확인함 독립 최종 게이트 검토

<verdict>REJECT</verdict>

- recommendation: REJECT
- confidence: 높음. 아래 두 결함은 고정된 검토 커밋의 실제 함수를 호출해 재현했고 관련 저장/복구 경로도 대조했다. 전체 앱을 다시 실행한 검증으로 표현하지 않는다.
- reviewCommit: `b045bae17237be27ff30575b4eda796dca9a4834`
- baseCommit: `55fd077a29e5084f84123f5c6cd498918d93a984`
- reviewRoot: `~/Developer/zigmini-security-review-9cecda8d`
- localEvidenceRoot: `~/Developer/zigmini-security-9cecda8d/.omo/evidence/security-inbox-9cecda8d`
- originalIntent: 사용자는 기존 웹/Android 확인함에서 게이트웨이가 보류한 전송을 한 번 결정하고, 새 승인에서는 원본 전송과 전체 정확값 기억에 함께 동의하며, 기억한 값을 설치별로 관리하기를 원했다. 취소는 원래 질문이나 실행 중 작업을 취소하지 않아야 하고, 전송/기억/미확인 결과를 사실대로 받아야 한다.
- desiredOutcome: 두 표면의 같은 보류 ID와 즉시 잠금, 명시적 remember 동의, 정확값 재사용/제거, 재시작 및 다른 클라이언트와의 일관된 결과, 보호된 원문, 기존 보안검사의 독립성까지 검증된 dev 반영 후보.
- userOutcomeReview: 일반 승인/취소와 실제 설정 화면은 구현되어 있고 기록된 QA도 실재한다. 그러나 저장 실패로 실패 표시된 메시지가 일반 복구 큐에서 나중에 전송될 수 있으며, 서로 독립된 값이 하나의 canonical 값으로 합쳐진다. 따라서 현재 후보는 사용자가 기대한 결과를 모두 충족하지 못한다.

## blockers

### B1. 실패로 종료한 전송이 일반 복구 큐에서 다시 전송된다

- severity: HIGH
- violatedCriterion: R2(정확한 HTTP/event/reconnect 결과), R4(저장과 dispatch의 부분 실패 구분). R2/R4는 `plan.md` Requirement ledger 2/4를 가리킨다. 현재 `contract.md`의 Delivery and partial failure도 결과 저장 실패를 미확인 또는 안전한 오류로 다루도록 한다.
- evidencePointer: `src/hub.ts:849-854`, `src/store.ts:1175-1181`, `src/store.ts:1205-1220`, `src/security-check.ts:414-420,438-447`, `src/hub.ts:791-798`; 재현 P2(아래).
- observation: 승인 callback은 `acceptMainUser`를 먼저 커밋해 `message.user`와 `main.user.pending`을 만든 다음 보류 receipt 연결을 저장한다. receipt 저장이 실패하면 guard는 `failed/state_persist_failed`로 끝낸다. 하지만 이미 커밋한 일반 pending 메시지는 남는다. `Hub.recover()`는 이 메시지를 다시 `prompt`로 보내며, 해당 hold는 receipt가 없어 여전히 failed이다. 웹은 failed를 미전송으로 해석하여 원래 글을 빈 composer에 복구할 수도 있다(`web/security-inbox.js:12-14`, `web/app.js:2675-2680`). 사용자는 실패 안내를 받았는데 나중에 원본이 전송되고, 재입력하면 별도 전송도 가능해진다.
- reproduction: 실제 `Hub.prototype.sendText`, `Hub.prototype.recover`, `MessageGuard`를 사용하고 큐/transport만 메모리 double로 제공했다. receipt update에만 예외를 주입했다. 결과는 `heldStatus=failed`, `errorCode=state_persist_failed`, `pendingAfterFailure=1`, `recoveryDispatches=1`, `heldStatusAfterRecovery=failed`였다. 실제 Store의 pending 생성/조회 구현을 별도로 읽어 double의 큐 의미와 일치함을 확인했다. 디스크 DB나 provider는 사용하지 않았다.
- exactFix: 일반 메시지 접수와 hold receipt 연결을 하나의 원자적 경계로 묶어 receipt 연결 실패 시 복구 가능한 pending 메시지가 남지 않도록 한다. 이미 durable 접수된 메시지를 남기는 설계라면 failed/확정 미전송으로 종료하거나 초안을 복구하지 말고, durable 연결을 통한 unconfirmed→sent 판정이 가능해야 한다. 실제 Hub+Store 경계에 receipt 저장 실패를 주입하고 복구/재시작까지 확인하는 회귀 사례가 필요하다.
- testGap: `test/unit/security-check.backend.guards.ts:313-324`는 receipt 함수만 호출하는 callback을 사용하고 앞선 `acceptMainUser`를 수행하지 않는다. 따라서 실제 복구 큐가 남는 경로 없이 failed만 기대하며, 이 결함을 검출하지 못한다. 기존 계약 테스트는 정상 승인/취소/재시작을 검증하지만 이 실패 경계를 실행하지 않는다.

### B2. 앞선 경로가 뒤의 독립된 인용 값을 잘못 소유한다

- severity: MEDIUM
- violatedCriterion: R4(완전한 정확 탐지값 저장, 관계없는 본문을 허용값으로 만들지 않음), R3(실제로 기억할 값의 정확한 사전 설명).
- evidencePointer: `src/security-allow.ts:107-110`, `src/store.ts:735-742`; 재현 P1(아래). `contract.md` Canonical values and persistence.
- observation: path 검색은 전체 입력을 순회하면서 현재 탐지값의 `enclosing.end`를 모든 앞선 path 후보의 끝으로 사용한다. 그 quote가 해당 path를 감싸는지 검사하지 않는다. 따라서 앞줄의 경로 다음에 독립된 인용 주소가 있거나, 같은 줄에 별개로 인용된 경로와 주소가 있으면, 주소의 canonical 값에 앞선 경로와 중간 설명까지 포함된다. 이 잘못된 문자열이 UI와 허용값 테이블로 그대로 전달된다. 같은 주소를 다른 문맥에 보내면 동일 정확값으로 재사용되지 않는다.
- reproduction: 기존 `SAMPLES.home`과 `SAMPLES.ip`로 두 입력을 조립했다. 하나는 `path + newline + second + quoted address`, 다른 하나는 `quoted path + then + quoted address`이다. 두 경우 모두 실제 detector는 ipv4와 user-home-path를 검출했고 raw 결과는 변하지 않았지만 `addressExact=false`, `addressContainsOtherText=true`였다. 원문 값은 출력하지 않았다.
- exactFix: quote 확장은 현재 path 시작점도 그 동일 quoted unit 안에 있을 때만 적용한다. 먼저 path 자체 또는 그 path를 실제로 감싸는 quote의 범위로 소유 구간을 계산하고 hit가 그 안에 있는지 검사해야 한다. 같은 줄/다른 줄의 독립된 quoted 값 조합을 추가하여 각각의 canonical bytes가 분리되고, 승인 후 그 값만 다시 등장해도 정확 일치하는지 검증한다. detector나 repository allowlist 변경은 필요하지 않다.
- testGap: `test/unit/security-check.backend.guards.ts:75-130`의 바깥 값/경로 사례는 인용되지 않은 값 조합과 하나의 quoted path 내부 nested hit를 다룬다. 독립된 quoted 값과 앞선 path의 조합은 없다. 다양한 변이를 죽인 수치만으로 이 누락을 메우지 못한다.

## 요구사항 및 경계별 판정

R1-R7은 `~/Developer/zigmini-security-review-9cecda8d/.omo/evidence/security-inbox-9cecda8d/plan.md`의 Requirement ledger 번호다.

| 기준 | 판정 | 직접 확인한 근거 |
| --- | --- | --- |
| R1 기존 확인함, 공유 ID, 엔진에 질문 생성 요청 금지 | 충족 확인 | Store의 hold/decision 동시 생성, opaque `{kind,heldId}`, 두 클라이언트의 dedicated 보안 rendering. 실제 QA에 3→4 badge와 하나의 보안 행이 있다. |
| R2 동기 잠금, 중복/경합, 정확한 HTTP/event/reconnect 상태 | 부분 충족, B1로 실패 | claim은 await 전이며 두 표면이 controller/model을 공유한다. 낮은 revision/이전 연결 응답은 무시하고 정상 receipt는 일치시킨다. durable 메시지 접수 이후 receipt 쓰기 실패는 잘못된 terminal 결과를 만든다. |
| R3 전송+기억 사전 설명, 취소 범위, 초안 보호 | 일반 경로 충족, B1/B2 영향 | 실제 화면에 결합 동의와 취소 정책이 보인다. answer 취소는 originalDecisionId를 변경하지 않는다. 웹의 빈 composer/첨부/참조 검사, Android 비복구 정책을 확인했다. 잘못된 canonical 값과 거짓 failed 결과는 설명의 정확성을 깨뜨린다. |
| R4 private exact-value 저장, dedupe, 비소급 적용, 부분 실패 | 부분 충족, B1/B2로 실패 | BINARY UNIQUE/Set exact match, 첫 metadata 유지, cancel/legacy 무기록, 기존 hold 자동 전송 없음. canonical 경계와 접수 후 실패 경계가 불완전하다. |
| R5 재시작 지속, 값/종류/승인 metadata, 개별/전체 삭제, Android Manual 위치 | 충족 확인 | gateway 소유 Store, mode 0700/0600, restart contract, 실제 두 settings 화면 및 삭제/empty 캡처. Android entry는 연결 관리의 Manual 옆이며 work status가 아니다. |
| R6 detector/auth/raw 보호, repository/release 검사 독립성 | 검토 범위에서 충족 확인 | detector 표현식/entropy/allow 파일은 diff에 없다. runtime extraction만 추가된다. appPortGate 뒤 route, authenticated approvedBy, no-store, held event notification/history 우회, generic payload opaque. raw privacy/security 검사 통과 로그를 확인했다. |
| R7 독립 업데이트, legacy send-only, explicit remember, 하나의 결합 동의 | 충족 확인 | legacy body의 remember 없음은 false로 처리되고 write 분기를 타지 않는다. 신 UI만 true를 전송한다. 실제 transport/backend/contract 테스트가 구분한다. |
| 테스트/문서/실제 격리 QA | 기록된 실행 확인, 미검출 경계 존재 | gateway raw 결과, Android XML/APK, 세 mutation 결과, 19행 QA의 지정 artifact를 직접 확인했다. 아래 증거 한계를 별도로 기록한다. |
| bug 203 / improvement 204, 200-202 미변경 | 충족 확인 | CHANGELOG와 patch notes diff는 203/204를 추가한다. 다른 번호 수정은 없다. |
| 운영/main/release/real-phone/provider 금지 | 검토자 준수, 제출 증거와 모순 없음 | 이 검토는 서버/브라우저/emulator/provider를 시작하지 않았고 DB를 열지 않았다. dependency/version 파일 변경도 없다. |
| 독립 승인 후 단일 dev 통합/normal push | 보류 | 이번 gate가 REJECT이므로 통합 준비 완료로 볼 수 없다. 아직 수행되지 않은 통합/원격 SHA를 이 검토의 결함으로 중복 계상하지 않는다. |

## 대표 및 경계 시나리오 추적

1. 신규 메시지 → hold → 웹/Android 결합 승인: `Hub.sendText`에서 검사 후 메모리 closure 보관, Store에서 한 UUID의 opaque inbox 생성, 동기 claim, remember/reservation, receipt ACK로 sent를 추적했다. contract 및 QA 1-3/11-12가 정상 흐름을 뒷받침한다.
2. 메시지 보류 → 새 composer 작성 → 다른 client 취소: cancel claim만 하고 callback을 실행하지 않는다. 웹은 새 글/첨부/참조가 있으면 복구하지 않으며 Android는 composer를 수정하지 않는다. QA 9-10과 web/Android 회귀 사례를 대조했다.
3. allowed list 조회 → 개별 제거/clear → 같은 값 재전송: metadata, revision CAS, 실제 삭제 시만 revision 증가, 다음 check 재보류를 추적했다. QA 4-9/13/16 및 real contract가 근거다.
4. legacy `{send:true}`: remember는 false, callback은 한 번, 허용값/approval metadata write 없음. 반복/나중에 동의 변경은 Store claim으로 분리된다.
5. 중복/concurrent approve/cancel: claim 전 await 없음, 동일 intent replay와 다른 UUID/intent의 409를 확인했다. 실제 gateway contract는 app/web 경쟁 후 provider 요청 한 번을 확인한다.
6. 저장 대 dispatch 실패: claim/reserve 실패는 callback 전 차단한다. 저장 성공 후 dispatch 불명은 remembered를 유지한다. 단, 접수 후 receipt 연결 실패는 B1이다.
7. held answer 취소/다른 답 먼저 제출: cancel은 원래 질문에 대한 answer/dismiss를 호출하지 않는다. receipt에는 original submissionId가 포함되어 다른 답의 delivered를 성공으로 사용하지 않는다. 이전 integration report F08은 현재 코드에서 수정됐다.
8. malformed/stale HTTP: send/remember/revision/UUID body 검증, 두 client의 불완전 상태 응답 차단, 404/transport failure의 미확인 처리, 낮은 revision 무시를 확인했다.
9. restart: pending/unreserved 원문은 복구하지 않고 payload_lost, reserved는 unconfirmed, exact receipt가 있으면 sent로 reconcile한다. 별도의 일반 main pending 큐 경계는 B1과 같이 취약하다.
10. auth/raw 노출: 비인증/revoked app 및 browser-origin app 접근 거절, generic row 원문 부재, no-store, 검출 전 provider 수 불변을 real contract와 source에서 확인했다.
11. 독립된 복수 canonical 값: unquoted/nested 사례는 시험되어 있으나 앞선 path+별개 quoted 값은 P1에서 실패했다.

## 자동 검증 증거 감사

대형 suite, dependency 설치, browser/emulator를 다시 실행하지 않았다. 아래는 기록된 실행 산출물을 직접 읽어 확인한 결과이며, 새 전체 실행 성공 주장이 아니다.

- `full-suite.log:1-4`: isolated HOME, 보존한 USER/LOGNAME, 실제 private-list 경로를 전달하는 wrapper와 `PRIVATE_LIST_PRESENT`, `tsc --noEmit && bun test test/unit && bun test test/contract`를 확인했다.
- `full-suite.log:3017-3020,3316-3319`: unit 2543 pass/0 fail/156 files, contract 133 pass/0 fail/47 files. `:2131-2134`에는 tracked 파일, reachable Git metadata/objects, npm inputs/APK source 검사의 통과가 있다. monitor exit 0 자체는 `verification.md`의 기록이며 이 검토자가 해당 monitor를 다시 실행/조회한 것은 아니다.
- tested tree `3d6207265db66f8d8e6a2c4ba07161e50ea82523`와 review HEAD를 git diff로 비교했다. 차이는 `verification.md` 하나뿐이다. 코드가 다른 테스트 결과를 가져온 흔적은 없다.
- `android-final-response.log:328-345`: core/app test와 debug assembly, `BUILD SUCCESSFUL in 2m 44s`. 두 `build/test-results` 디렉터리의 실제 XML header 81개를 확인했다. app 433 + core 134 = 567, failures/errors 0, 기존 GatewayLiveTest만 skipped 1이다.
- 실제 `android/app/build/outputs/apk/debug/app-debug.apk` SHA-256을 읽기 전용으로 재계산했다. `697805303693e496764987e2b7c90711a7b73cddce2afcd4d857aa889ceced49`로 제출값과 일치한다. emulator 설치 여부는 QA 기록과 실제 native 캡처가 근거이며 검토자가 재설치하지 않았다.
- backend fresh mutation `366987820`: 16 결과, survivors 0. 정확히는 14 assertion/error kills와 2 bounded timeout이다. 6개 exact equivalent 사유를 source와 대조했다.
- web fresh mutation `555454198`: 24 결과, survivors 0. 20 kills와 4 bounded timeout이다. 제외 없음.
- Android fresh mutation `2455189061069648`: chosen 20 전부 killed. 제외 13개는 compiler inline markers/nonzero boolean 또는 문서화한 Collection shortcut이다. runner와 `android-mutation-equivalence.md`도 읽었다.
- guard 비율은 현재 선언/등록과 맞는다: backend 31/61, web 39/51, Android 9/45. 이것은 범위 비율이지 행동의 충분성 증명이 아니다.
- `security-before-commit.log`: tracked/pack/APK source delta 검사 2 pass/0 fail. commit 후 metadata 검사와 remote integration 결과는 parent 소유의 별도 미완료 증거다.
- `git diff --check 55fd077a..HEAD`는 이 검토에서 exit 0. commit author/committer는 지정 public noreply identity와 일치했다.
- LSP reference 조회는 TypeScript installation을 찾지 못해 initialize에 실패했다. 설치나 suppression으로 우회하지 않았고 source/검색으로 추적했다. recorded tsc 성공과 LSP 미실행을 혼동하지 않는다.

## 실제 QA 19행 감사

아래 파일명은 모두 localEvidenceRoot 아래다. PNG는 read image로 직접 열었고 XML/JSON은 본문을 읽었다. 화면 artifact가 관찰을 지지하는 범위와 수치가 기록에만 남은 범위를 구분했다.

| 행 | 확인 artifact | 감사 결과 |
| --- | --- | --- |
| 1 | `android-security-pending.xml`, `manual-qa-results.json` | 실제 native 보류값/선택과 badge 4 확인. provider 0은 JSON 관측치이며 raw provider capture는 별도 제공되지 않았다. |
| 2 | `android-inbox-pending.png` | 확인함 하나의 보안 행, 전체 값, 결합 동의, 취소/비복구 설명 확인. |
| 3 | `android-inbox-sent.xml`, JSON androidApproval | 같은 ID의 전송 확인/기억 결과, 선택 버튼 제거 확인. 1회 provider 증가와 저장 수는 JSON/계약시험 근거. |
| 4 | `android-manual-settings-bottom.xml` | Manual과 보안 허용 값이 같은 연결 관리 scroll 화면에 있다. |
| 5 | `android-allowed-values.png` | 전체 값, 종류, 시각, Android client, 제거/전체 삭제 확인. |
| 6 | `web-desktop-settings.png` | 같은 값/metadata 확인. 이 이미지의 확인 박스는 수정 전 자료임을 구분했다. |
| 7 | JSON settingsConfirmation | hidden/display 변경 및 keep 결과가 기록돼 있다. 최종 source의 scoped hidden CSS와 행 16 캡처로 수정 결과를 교차 확인했다. |
| 8 | `android-allowed-empty.xml`, JSON listOperations | 실제 Android empty 표면 확인. cross-client 즉시 반영 시점은 JSON 기록이다. |
| 9 | `web-desktop-pending.png` | 제거 이후 다시 보류한 실제 웹 card와 사전 설명 확인. |
| 10 | JSON crossClientCancel/provider observations | pending→cancelled 및 newer draft 보존 관측이 있다. 별도 화면 연속 캡처는 없으며 web/Android 행동 시험으로 보완된다. |
| 11 | `web-mobile-inbox.png` | 하나의 행에서 두 전체 값을 표시한다. 이 캡처의 작은 버튼은 수정 전 자료다. |
| 12 | JSON webApproval | 네 버튼의 동기 disabled 배열, processing→sent, 기억 수 2가 기록돼 있다. 별도 raw DOM probe 파일은 없다. source와 controller 시험을 대조했다. |
| 13 | `android-clear-empty.xml`, JSON listOperations | 실제 empty 표면과 clear 결과 기록 확인. |
| 14 | `web-unconfirmed-final.png`, JSON requestFailure | 성공 styling 없이 미확인/상태 확인을 보여 준다. abort 1회는 JSON 관측치다. |
| 15 | JSON requestFailure/provider observations | pending 확인 후 retry→sent, provider 3 관측 확인. 자동 replay가 없다는 source/test와 일치한다. |
| 16 | `web-mobile-settings-final.png`, JSON listOperations | 삭제 후 empty 및 숨겨진 확인 UI 확인. 새 모바일 버튼의 44px 수치는 JSON DOM measurement이며 이미지에서도 늘어난 높이가 보인다. |
| 17 | `android-answer-pending-final.png`, JSON answerCancel | answer용 별도 취소 설명 확인. 답은 실제 HTTP로 seed했으며 앱에서 타이핑했다고 인정하지 않는다. |
| 18 | JSON answerCancel/provider observations | original revision/answer 불변 기록. 실제 contract의 원래 decision 비교 및 core/model 시험과 대조했다. |
| 19 | `android-reconnect-failed-final.png`, `web-reconnect-failed-visible-final.png`, JSON restart | 두 실제 표면의 failed/payload_lost, 승인 버튼 제거, 웹 빈 composer 복구 확인. pending 메시지에 대한 결과이며 B1의 reserved+receipt failure를 다룬 QA가 아니다. |

추가로 `web-desktop-light-final.png`, `web-desktop-dark-final.png`, `web-mobile-light-final.png`, `web-mobile-dark-final.png`를 모두 열었다. 1360x900 / 390x844에서 값 줄바꿈과 controls 배치를 확인했고 겹침/잘린 전체 값은 발견하지 못했다. 고정 dark palette가 두 media preference에서 같다는 설명과 일치한다. media query 설정값 자체는 JSON 기록을 따른다. 부모의 owned browser/emulator 정리 결과는 `manual-qa.md`와 JSON cleanup에 기록되어 있다. 검토자는 새 프로세스를 시작하지 않았다.

## remove-ai-slops / programming 직접 점검

사용 가능한 다음 skill을 직접 읽고 diff, production, 테스트에 적용했다.

- `~/.zigmini/omo/5.1.35-zgw.8/node_modules/omo-ai/plugin/skills/remove-ai-slops/SKILL.md`
- `~/.zigmini/omo/5.1.35-zgw.8/node_modules/omo-ai/plugin/skills/programming/SKILL.md`
- 같은 programming 디렉터리의 `references/typescript/README.md`

사용자가 금지한 구현 수정, 추가 reviewer, 대규모 리팩터링은 하지 않았다. skill의 일반적인 프레임워크/파일 크기 선호를 별도의 목표 기준으로 만들어 차단하지 않았다.

| 관점 | 직접 점검 결과 |
| --- | --- |
| 불필요한 테스트/과다 사례 | backend canonical mega-guard는 많은 별도 경계를 한 함수에 넣어 첫 실패 이후 사례를 가린다. web 순서 제어 시험은 실제 HTTP/state race를 다루므로 단순 개수 팽창으로 보지 않았다. |
| deletion-only / 요청 제거만 확인 | 새 production 제거를 문자열 부재만으로 인증하는 새 테스트는 발견하지 못했다. Android work-status 부재 검사는 명시된 배치 요구의 반대쪽 경계이며 긍정 entry click 시험과 짝이다. |
| tautology / implementation mirroring | Android `SecurityHoldGuardTest.kt:35-58`은 helper의 boolean 식을 기대값으로 다시 계산한다. `securityAcceptRevision`, `securityCanHide` 같은 한 줄 production extraction과 결합해 mutation 수치가 model 통합 보장을 과장할 수 있다. 실제 AppModel/Compose/transport 시험이 별도로 있으므로 이 점만으로 차단하지 않는다. |
| mock 경계의 정직성 | 메모리 wire와 Deferred는 순서 제어에 적합하다. 다만 B1 guard는 실제 durable 접수를 생략하므로 중요한 integration 실패를 검출하지 못한다. 이는 단순 취향이 아니라 B1의 구체적 증거다. |
| 불필요한 parsing/normalization | exact value 조립 자체는 요청된 기능이다. decoding/대소문자 정규화로 허용 범위를 늘리지는 않는다. 하지만 quote/path 확장의 소유 경계가 틀린 것은 B2다. |
| 기존 패턴과 타입/오류 | Store-owned SQLite, 기존 DecisionService, web controller, Android reducer/Compose 패턴과 일치한다. safe typed `SecurityRuntimeError`, no-store, explicit intent를 사용한다. 큰 기존 파일, source-extracted web test, 기존 source-regex 검사 구조는 maintenance note이지 새 차단 기준이 아니다. |
| 비결정성/오류 억제 | 새 비동기 사례는 Promise/Deferred를 사용한다. timeout 자체를 검사하는 0ms timer와 timer 취소 검사만 별도 구분했다. 검사한 새 테스트에서 skip/only/ts-ignore/ts-expect-error 또는 고정 sleep으로 성공을 기다리는 코드는 발견하지 못했다. |
| prose pinning | 새 consent 문구를 그대로 pin하는 시험은 발견하지 못했다. UI tag/상태/요청 필드/합성 입력값 검사는 machine/behavior 값이다. |

기존 code review에 해당하는 `integration-check.md`는 실제 route/storage/client 문제를 분석하지만 이 두 skill 이름 또는 위 slop 분류를 명시적으로 점검했다는 절은 없다. 세 구현 보고서도 완전한 slop 분류를 제공하지 않는다. 이것은 report coverage gap으로 기록한다. 이번 직접 점검을 그 보고서에 소급하지 않는다. 사용자 지시가 reviewer 한 명이므로 추가 reviewer를 만들거나 별도 보고서 부재만으로 REJECT하지 않았다.

## 재현 기록

두 재현은 검토 worktree에서 `bun -e`로 직접 수행했으며 정상 종료했다. 파일 생성, 의존성 설치, 서버/브라우저/emulator 실행, provider 호출, production DB 접근이 없다. synthetic 원문은 출력하지 않고 boolean/상태만 출력했다.

### P1: 독립된 quoted 값의 canonical 경계

```typescript
import { defaultChecker } from "./src/security-check.ts";
import { SAMPLES } from "./test/unit/security-check.guards.ts";
const c = defaultChecker();
for (const text of [
  `${SAMPLES.home}\nsecond "${SAMPLES.ip}"`,
  `"${SAMPLES.home}" then "${SAMPLES.ip}"`,
]) {
  const hits = c.runtimeOccurrences([text]);
  console.log(JSON.stringify({
    rules: hits.map(h => h.ruleId),
    addressExact: hits.find(h => h.ruleId === "ipv4")?.canonicalValue === SAMPLES.ip,
    addressContainsOtherText: hits.find(h => h.ruleId === "ipv4")?.canonicalValue
      ?.includes(text.includes("\n") ? "second" : "then"),
    rawPreserved: JSON.stringify(c.occurrences([text])) === JSON.stringify(
      hits.map(({canonicalValue, ruleId, start, end, ...raw}) => raw)),
  }));
}
```

실제 stdout 두 행 모두:

```json
{"rules":["ipv4","user-home-path"],"addressExact":false,"addressContainsOtherText":true,"rawPreserved":true}
```

### P2: receipt 실패 후 일반 큐 복구

다음은 실행한 JS의 읽기 쉬운 배치다. private 메서드 주입은 이 일회성 검토 probe에만 적용했으며 production 파일은 수정하지 않았다. 큐 double이 곧 실제 DB를 검증했다는 주장은 하지 않는다. Store의 실제 transaction/pending SQL을 source로 대조한 결과와 결합한 증거다.

```javascript
import { Hub } from "./src/hub.ts";
import { MessageGuard, defaultChecker } from "./src/security-check.ts";
const pending = [];
let dispatched = 0;
const guard = new MessageGuard(defaultChecker(), null);
const update = guard.update.bind(guard);
guard.update = (id, change, receipt, intent) => {
  if (receipt) throw new Error("synthetic_receipt_write_failure");
  return update(id, change, receipt, intent);
};
const hub = {
  options: { guard },
  store: {
    getConversation: () => ({ id: "fixture" }),
    acceptMainUser: (conv, data) => {
      const e = { seq: 1, conv, data };
      pending.push(e);
      return e;
    },
    listConversations: () => [{ id: "fixture" }],
    pendingMainUsers: () => pending,
    unreportedWorkUpdates: () => [],
  },
  attachments: () => ({ note: "", images: [] }),
  omoStatus: "ready", generation: 1, activityRecoveryGeneration: 1,
  closeUncertain: () => false,
  ensureSession: async () => {},
  prompt: async () => { dispatched++; },
  notifyWorkUpdates: async () => {},
  emit: () => {},
};
try {
  await Hub.prototype.sendText.call(hub, "fixture", [10, 39, 77, 42].join("."),
    { client: "web" }, "owner");
  const h = guard.list()[0];
  try {
    await guard.resolve(h.id, {
      send: true, remember: false, expectedRevision: 1,
      submissionId: crypto.randomUUID(),
    }, { client: "web", deviceId: null });
  } catch {}
  const before = guard.detail(h.id);
  await Hub.prototype.recover.call(hub);
  console.log(JSON.stringify({
    scenario: "receipt write fails after main acceptance",
    heldStatus: before.status, errorCode: before.errorCode,
    pendingAfterFailure: pending.length, recoveryDispatches: dispatched,
    heldStatusAfterRecovery: guard.detail(h.id).status,
  }));
} finally { guard.stop(); }
```

실제 stdout:

```json
{"scenario":"receipt write fails after main acceptance","heldStatus":"failed","errorCode":"state_persist_failed","pendingAfterFailure":1,"recoveryDispatches":1,"heldStatusAfterRecovery":"failed"}
```

## checkedArtifactPaths 및 정확한 증거 공백

직접 읽은 주요 코드/시험은 reviewRoot 기준이다.

- `src/security-allow.ts`, `src/security-check.ts`, `src/store.ts`의 diff와 해당 접수/복구/receipt 영역, `src/hub.ts`, `src/decisions.ts`, `src/main.ts`, `src/protocol.ts`, `src/message-references.ts`.
- `web/security-inbox.js`, `.d.ts`, `web/app.js` 변경 함수, `web/decisions.js`, `.d.ts`, `web/index.html`, `web/style.css`, `web/DESIGN.md`.
- Android core의 `SecurityHolds.kt`, `Gateway.kt`, `Decisions.kt`; app의 `AppModel.kt`, `MainActivity.kt`, `ui/SecurityHolds.kt`, `ui/Screens.kt` 변경 부분.
- backend cases/guards/registration/mutation wiring, real `security-check.contract.test.ts`, Hub 변경 시험, web tests/guards 및 decisions/statistics 변경 시험, Android SecurityHold core/transport/model/screen/guard/mutation 시험. 인접 NotificationSettingsGuardTest 패턴도 대조했다.
- `CHANGELOG.md`, 두 언어 manual/Android README 변경, `docs/security-check.md`, `docs/patch-notes-next.md`.
- evidence의 `plan.md`, `contract.md`, `verification.md`, `integration-check.md`, 세 implementation 보고서, `manual-qa.md`, `manual-qa-results.json`, 위 final mutation 세 파일 및 `android-mutation-equivalence.md`.
- local raw `full-suite.log`, `android-final-response.log`, `security-before-commit.log`, 81 JUnit header, APK hash와 QA 표의 모든 지정 PNG/XML.
- read-only git history `fc6bedf8`, `4949d764`, `1ec79a7a`의 설명/변경 목록과 인접 구현 패턴. 기존 실패/replay artifact는 diff 및 evidence inventory에서 보존을 확인했으며, 모든 과거 mutant 결과를 현재 통과 증거로 재해석하지 않았다.

증거 공백 및 비차단 notes:

1. 별도 notepad 경로는 입력에 없고 검토 worktree `.omo`에서도 notepad 이름의 파일을 찾지 못했다. plan/contract/verification을 상태 근거로 사용했다.
2. JS eval 도구가 제공되지 않아 읽은 Bun skill에 따라 SDK `agentToolkit.status()`를 `bun -e`로 조회했다. 결과는 `ULW_LOOP_PLAN_MISSING`이었다. 따라서 지정 fallback `.omo/evidence/security-inbox-9cecda8d-gate-review.md`를 사용했다. plan을 생성하지 않았다.
3. raw QA event frames/DOM observer transcript의 별도 artifact 경로는 제공되지 않았다. JSON 측정과 화면/시험을 구분했으며 이것만으로 추가 blocker를 만들지 않았다. 특히 QA 17은 Android 타이핑이 아니라 HTTP seed라는 한계를 그대로 유지했다.
4. post-commit metadata security scan 및 dev integration/remote SHA는 parent의 다음 단계다. 이 검토는 그 완료나 승인으로 간주할 수 없다.
5. Android는 pending 재조회 후 새 선택에서 새 UUID를 만든다(`AppModel.kt:1287`). 현재 계약의 같은 request identity 유지 설명과 다르다. 서버의 hold claim이 중복 dispatch를 막으므로 이 차이만으로 사용자 요구 실패를 단정하지 않았지만, 문서와 구현의 retry identity 설명을 맞출 필요가 있다.
6. 기존 integration report의 계약 초안 차이와 F08/F09는 현재 수정/계약 정합화를 확인했다. 과거 FAIL 문구를 이번 blocker로 재사용하지 않았다.

검토자의 유일한 파일 변경은 이 보고서다. 원본 launch checkout과 구현 checkout을 수정하지 않았으며 locked review worktree는 그대로 남긴다. B1/B2 수정 및 해당 회귀 증거가 확보되기 전에는 dev 통합을 승인하지 않는다.
