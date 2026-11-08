# T4 extension - COMMAND21 최종 구현·수락 인계

**현재 판정: 지정한 T4 native extension 구현·자체 실제 수락 완료.
부모의 기존 독립 검토자에게 검토를 요청한다.**
2026-11-08. 아래 부분 인계와 NOT_READY 기록은 역사로 보존한다.
현재 구현에 mutable provider나 production writer/snapshot 미연결 차단은 없다.

## 고정 입력

- 작업트리 `~/Developer/zigmini-gateway-wt/collaboration292-extension-5b22e7fc`,
  브랜치 `feat/collaboration292-extension-5b22e7fc`.
- 기준 commit `ed56c7e86f5fd23caf3a66d9e2d7b9821052652a`,
  tree `9e706638342e63aa0c5bf970277cf463651b3fa2`.
- **최종 소스·시험 19개 해시: `source-final-r2.json`.**
  이전 `frozen-source.json`과 `source-final.json`은 그 시점의 고정본이다.
- 실제 eval receipt: `PI_PROVIDER=chatgpt-subscription`,
  `PI_MODEL=gpt-6-astra`, 계정 라벨 unknown.
- 제공 코어 SHA `080c706386bf13e6ad375bb4c0e8416082a4270300dcecd253512227a789c8ad`.
  `mutable-provider-ready.json`, committed `task-3/mutable/accepted.md`와
  `reviews.md`의 독립 승인/B1 fd cleanup 수리를 소비했다. 코어는 수정하지 않았다.
- 공통 managed-call 두 파일도 원 영수증 해시와 동일하다. S8.3 identity, nonce,
  logical call, signer/verifier 의미를 바꾸지 않았다.

## 이전 독립 거절의 두 차단을 닫은 근거

| 거절된 영역 | 현재 실제 구현 | 실제 관찰 |
| --- | --- | --- |
| mutable core 없음 | 승인된 readWithIdentity/write 소비. `agent-collaboration-files.ts:131-143`은 ancestry를 포함한 identity 전체와 beforeMutation을 전달 | 실제 registered write, multi-edit, legacy prepareArguments가 BOM/CRLF16 bytes를 생성. ancestry 교체 guard가 stale edit를 거절 |
| production writer/snapshot 미설치 | `agent-control.ts:292-300`, `task-control.ts:151-152`의 session_start가 동일 SDK의 실제 file definitions와 snapshot을 설치 | fixture는 snapshot을 설치하거나 core.publish로 결과 파일을 만들지 않음. 실제 registered result가 production handler로 봉인 |

`agent-collaboration-files.ts:98-155`는 native definition의 schema, prepareArguments,
renderer와 반환 객체를 유지한다. wrapper는 serverPinned로 실제 호스트 경계를
유지하며 동일 SDK factory/공개 queue만 쓴다. 사용자 branch는 기본 native operations,
read는 공개 createReadOnlyTools의 selectedReadFolder 기본값도 보존한다.
edit 알고리즘이나 private queue를 복제하지 않았고 write/edit 바깥에 동일 queue를
중첩하지 않았다.

협업 출력은 처음부터 `.collaboration/work/<agent>/<epoch>/<request>/outputs`에 쓴다.
모델에는 논리 outputs 경로만 반환한다. 다른 요청/private sibling/source 쓰기를 거절하고
private 파일 부재를 public outputs로 fallback하지 않는다. 파일 목록도 현재 요청 출력만
선택한다. 실제 사용자 턴의 MEMORY/notes 쓰기와 source read-only는 유지됐다.

## 실행 귀속·폐기·정산

- 매 actual execute에서 원 native manager와 capture를 대조한다. 큐 뒤 callback과
  코어의 동기 beforeMutation에서 동일 capture/signal/knowledge lock을 다시 확인한다.
  owner 전환 뒤 옛 callback이 새 user 권한을 물려받지 않는다.
- result freeze가 새 파일 작업과 child 요청을 막고, 이미 시작한 실제 operation
  promise를 queue 밖에서 drain한다. core read가 끝나면 queue를 풀고 봉인한다.
- native read에는 조기 reject 신호를 전달하지 않는다. 실제 reader/helper promise가
  끝날 때까지 count하고, 원 signal이나 binding이 무효면 본문을 내보내지 않는다.
- capability revoke 뒤 identity가 null이어도 runtime RPC의 ownedInFlight가 남은
  helper를 보고한다. 이는 진단 카운터이며 새 epoch/권한 원장이 아니다.
- main/agent read-only continuation은 exact managed read 외의 파일·peer·기존
  work/history 도구로 확대되지 않는다. native hook과 기존 도구 execute 양쪽의
  assertGeneralTool 검사로 막는다. retired peer도 owner 입력 전 일반 도구를 못 쓴다.
- 모델 sentinel text/위조 sender·parent·activation은 권한이 아니다. 기존
  owner-question replacement 거절을 유지했고, peer input 처리에서 질문 답이나
  permission outcome을 합성하지 않는다. 실제 Hub/Decision 연결은 T6/T7 소유다.

## 최종 검증

| 대상 | 결과 | 영수증 |
| --- | --- | --- |
| extension primary + 기존 agent-control/main list | **70 pass / 0 fail** (extension25 + 기존45) | operations-final.log 13:46:49Z~13:46:53Z |
| 타입 | **exit0** | 같은 로그 13:47:44Z~13:47:47Z |
| 실제 SDK/scripted-provider contract | **1 pass / 0 fail**, 실제 sessions2, rounds8, toolResult28, scripted phases36, model network0 | native-final-r2.json |
| fresh 실제 소스 변이 | **seed2909305558, 생성15/탐지15/생존0**, watcher15/newCases38 | mutation-final-r2.json |
| 공통 auth·설정·코어 | 변경 없는 기존 입력과 제공자 검증 재사용 | mutable-provider-ready.json, 이전 고정 영수증 |
| 공백·소스 범위 | git diff --check exit0, 승인 core/auth 불변 | source-final-r2.json, operations-final.log |

Native 수락에는 실제 사용자 기본 write 결과의 add/update patch, native edit의 diff/patch,
legacy oldText/newText 변환, private bytes readback, live foreign lock 보존,
queued cancel, result-frozen writer, signal abort 및 activation revoke 동안 read drain,
readonly main/agent, 기존 work/history 진입 차단, immutable snapshot retry,
누락 파일의 전체 snapshot 실패가 들어 있다. `requestRevision=91`과
`ownerInputRevision=7`은 서로 다른 값으로 성공했다.

정확한 byte 기준은 UTF-8 `\ufeffAlpha\r\nBETA\r\n`, 16 bytes,
SHA256 `a9a36d067534e87d38f6c7c003c5d0d3e43a2a11a352e2a7e20752d8867ee295`다.
실제 write/edit가 이 bytes를 만들었으며 fixture core.publish 입력이 아니다.
취소/freeze/readonly의 mutation admission은0이다. 승인된 코어는 해당 callback 전에
첫 mkdir/create/truncate/write를 하지 않으므로 이0과 실제 파일 불변/부재를 함께 확인했다.
일반 OS tracer를 실행했다고 주장하지 않는다.

## 실패·검증 입력 변경의 보존

- provider 대기와 moving-tree/부분 인계 거절은 삭제하지 않았다.
- 최초 production 정의 미등록 red, fixture 타입 오류3개, native90초 종료를 보존했다.
  named signal로 위치를 좁힌 뒤 Bun의 동기 rejects matcher가 abort/release를 막는
  fixture 문제를 비차단 node assert Promise로 고쳤다. 시간 한도를 늘리거나 시험을
  무력화하지 않았다. 임시 trace는 제거하고 bounded signal은 남겼다.
- 최종 계약 대조에서 readonly main work 호출이 `work_http_404:null`로
  실제 HTTP까지 도달하는 red를 확인했다. exact-read lifetime 검사만 추가했다.
  다음 실패는 fixture의 history 도구 미노출이었다. 도구를 실제로 노출한 뒤
  `read_only_continuation`과 work/history HTTP0을 검증했다.
- 이전 mutation2250542320의 생존1개, 수정 후4289951382 및 이번2433605088
  성공은 모두 보존했다. 최신2909305558도 assertion kill만 있으며 동등 변이 면제0이다.
- LSP는 기존 TypeScript7.0.2의 tsserver.js 부재와 Biome 미설치 때문에 사용하지 못했다.
  설치/manifest/auth 변경 없이 tsc, 실제 runtime 및 JSON/해시 검증을 사용했다.

## 코드 검토와 남은 외부 범위

새 책임은 capability lifecycle(241 pure LOC)와 native file/snapshot 경계(217)다.
둘은 경고 구간이지만250 이하이다. 기존 agent-control/task-control의 공유 lifecycle
closure는 좁은 연결만 바꾸고 SIZE_OK 사유를 표시했다. 무관한 전체 분리는 하지 않았다.
외부 값은 SDK/control 경계에서 좁히며 새 any/assertion/non-null/suppression은 없다.
factory map이 파일 도구 종류를 고정하고, SDK의 execute 인수 개수·metadata는 그대로다.
모델/HTTP/owner 대기를 file queue 안에 넣지 않았다. runtime logger나 범용 권한 레이어,
one-off 파일 writer, 중복 서명/FFI를 추가하지 않았다. 기존 core readback은 채택된
봉인 digest 확인이며 단순 setter/getter 재검사가 아니다.

**이번 지정 확장 범위에 새 외부 계약 차단은 없다.** 후속 T5/T6의 실제 Hub
provisioning·nonce custody·최종 HTTP/domain authorization 및 path-stage multipart
transport, T8 durable result/settle은 별도다. path-stage transport는 현재 실패로
닫혀 있고 성공을 합성하지 않는다. stable id/convId list hunk도 T5 소유다.
이 완료 청구는 그 기능, 전체 협업 출하, dev merge 또는 독립 검토 승인이 아니다.

참조 상대 버전·해결한 충돌·남은 접점은 `interfaces.md`에 기록했다.
P/N/S 및 293/294 계획 해시는 기존 고정본을 유지한다.

## 정리와 인계

모든 소유 native session, tool child, HTTP server, filesystem gate, test command와
monitor가 종료됐다. 각 실제 PRE/POST disk/memory/swap/fseventsd/개별 Bun,
정확한 임시 root 출력과 Trash exit0은 `operations-final.log`에 있다.
다른 세션의 process/watch는 건드리지 않았다. 실패 증거와 작업트리는 보존한다.
기존 node_modules 링크는 local-only이며 stage/commit 대상이 아니다.
커밋·merge·push·버전·production DB/data/service·모델 네트워크·재위임은 하지 않았다.
공유 CHANGELOG/patch notes는 부모 소유라 수정하지 않았다.

**최종 검토 입력: 이 DoneClaim + source-final-r2.json + native-final-r2.json +
mutation-final-r2.json + operations-final.log.**
부모가 기존 독립 검토자를 이어서 사용하면 된다. 이 인계 뒤 추가 수정·시험을 멈춘다.

---

# 역사: COMMAND21 고정 부분 인계

**현재 판정: FROZEN_PARTIAL / fullT4 NOT_READY.**
2026-11-08. 기준 확인 시각 `2026-11-08T12:12:06Z`.
부모가 누락된 mutable core를 확인하고 별도 T3 제공자와 독립 검증자를 배정했다.
이 인계 뒤에는 **수정·시험을 시작하지 않는다**. 부모가 검증된 새 코어를 같은
작업트리에 제공하고 같은 생산자에게 재개를 지시한 뒤 남은 연결을 진행한다.

## 고정 입력과 실제 실행 영수증

- 작업트리 `~/Developer/zigmini-gateway-wt/collaboration292-extension-5b22e7fc`,
  브랜치 `feat/collaboration292-extension-5b22e7fc`.
- HEAD `06a07dfdd83c15c9cac6e3d85d670daf3b4dcee7`,
  tree `e8b2859fbdeeab0cd8f6e48d22e00e9ebbf04ca2`.
- 17개 구현/시험 파일의 최종 SHA-256은 `frozen-source.json`에 고정했다.
  현재 변경은 미커밋이다. 과거 moving-tree 검토를 최종 판정으로 사용하지 않는다.
- 실제 eval 값: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`.
  계정 라벨은 unknown이다. auth/pin/default/account 변경, 자식 생성, API fallback은 없다.
- 공통 managed-call 두 파일과 T3 `file-core.ts`는 제공 영수증의 해시와 동일하다.
  새 signer/verifier, authorityEpoch, Store/Hub provisioning은 만들지 않았다.

## 이번 복구에서 바뀐 것

1. `agent-collaboration.ts:126-188`: revoke 뒤 peer가 즉시 user 파일 정책을
   물려받는 결함을 수정했다. 다음 실제 owner input 또는 trusted bind 전까지
   retired peer 상태를 유지한다. 수정 전 `false !== true` 실패를 보존했다.
2. `agent-collaboration-files.ts:62-149`: 실제 T3 `AgentContentFiles.read/publish`로
   request-private outputs를 읽고 immutable artifact와 claim/complete 영수증을 만든다.
   동일 key의 payload/revision 변경은 충돌, incomplete claim의 새 프로세스 재개는
   snapshot_unknown이다. 완료 영수증은 원 bytes/digest를 검증하여 재사용한다.
3. `agent-collaboration-files.ts:69-94`: freeze가 새 작업 등록을 막고 실제 operation
   promise를 drain한 뒤 queue를 잡는다. core read 이후 queue를 풀고 봉인한다.
   requestRevision91과 ownerInputRevision7이 다를 때 정상 snapshot을 검증했다.
4. `agent-collaboration.ts:112,131-134`: trusted snapshot handler 설치와 RPC 등록을
   제공한다. 설치되지 않았으면 실패한다. 이 seam 자체가 production file adapter
   설치나 HTTP/domain 권한을 뜻하지 않는다.
5. native fixture는 실제 main/task-control, agent/agent-control 등록과 SDK
   input/transcript/execute/settle을 사용한다. 실제 result execute 안에서 T3 snapshot을
   소비하고 같은 SDK public queue의 선행 holder를 정확한 barrier로 기다린다.
   실제 입력 bytes와 frame digest는 `recovery-native.json`에 있다.
6. 기존 저장소 node_modules 링크만 재사용하여 타입 검사를 복구했다.
   설치/manifest 변경은 없다. 링크는 local-only이며 stage/commit하지 않는다.

## 검증 결과와 한계

| 실제 범위 | 결과 | 고정 근거 |
| --- | --- | --- |
| 최종 extension unit | 16 pass / 0 fail | recovery-operations.log, 12:08:37Z~12:08:38Z |
| 관련 agent-control/main list 회귀 | 45개 통과 (extension15 포함 실행 총60) | 같은 로그 12:03:33Z~12:03:34Z |
| 최종 타입 검사 | `bun run typecheck` exit0 | 같은 로그 12:08:38Z |
| 실제 native main/agent/result/core queue | 1 pass / 0 fail, sessions2, scripted phases7, model network0 | recovery-native.json, 12:06:53Z~12:06:55Z |
| fresh source mutation | seed4289951382, created9/killed9/survivors0, watcher9/newCases21 | recovery-mutation.json |
| 실패 보존 | 초기 retired-peer red, snapshot 미구현 red, TS2322, freeze admission red, mutation2250542320 survivor1 | recovery-operations.log, recovery-mutation.json |
| 기존 설정/공통 인증 | 변경 없는 성공 입력 재사용 | 아래 역사 원장, provider-ready.json, 기존 mutation/native 영수증 |
| 정적 증거 무결성 | 실제 result bodyUtf8Chunks의 SHA가 frame bodySha와 일치, 최종 주요 소스 해시 일치 | 2026-11-08 원문 read + SHA 검사 |
| LSP | 사용 불가: TypeScript7.0.2에 tsserver.js 없음; JSON Biome 미설치 | 설치 없이 tsc와 JSON 파싱 사용 |

변이2250542320은 동등 변이가 아니다. 시험이 operation을 너무 일찍 풀어
`allSettled([Promise.resolve()])`가 살아남았다. 실제 pending Promise 구독과
queue 진입 신호를 먼저 등록하도록 시험을 고쳤다. 새 시드4289951382에서 같은
extension-8-1 변이가 assertion으로 탐지됐다. 시간 대기나 timeout kill은 사용하지 않았다.

**이 native PASS가 증명하지 않는 것:** 출력 생산자는 실제 T3 core.publish
fixture이지 registered SDK writer가 아니다. production agent-control의
read/write/edit definitions 설치, mutable callback, writer/snapshot 경쟁,
postcancel/result write syscall0, 실제 foreign-lock 경쟁 수락은 아직 없다.
fixture transport receipt도 실제 domain backend/Store terminal commit이 아니다.

## 남은 최소 접점

- 부모/T3: `readWithIdentity`와 same-name `write`, expected edit identity,
  no-follow ancestor/leaf, nlink1, mutation-time capability callback, safe missing dirs.
  정확한 제안 signature와 불변식은 `core-required.md`에 있다.
- 이 작성자 재개: 위 검증된 코어를 받은 뒤 같은 SDK instance의 public
  read/write/edit factories에 연결하고 schema/arguments/results/editor 알고리즘을
  보존한다. production snapshot 설치와 실제 postcancel/result-write0 및
  live foreign knowledge lock 수락을 완료한다.
- T5/T6: live identity/provisioning, nonce custody와 최종 HTTP/domain authorization.
  T8: durable prepared result intent/resultId와 실제 settle 뒤 terminal commit.
  T9/293 전체를 기다리는 조건은 추가하지 않는다.
- `src/agent/list.ts`의 stable id/convId hunk는 여전히 이 작성자 범위 밖이다.
  기존 목록 동작을 바꾸거나 완료로 표시하지 않았다.

선택한 구현은 read/publish의 실제 제공 범위만 소비하는 것이다. exclusive publish의
번호 suffix를 overwrite로 흉내 내거나, path-based mutable callbacks와 복제 FFI로
코어 누락을 덮는 대안은 사용하지 않았다. 부모가 이 누락을 확인하고 분리 배정했다.

## 검토와 정리

- 책임은 native capability 제어(230 pure LOC)와 snapshot 영수증(142)으로 나눴다.
  guard233/native fixture229는 경고 구간이다. 추가 파일 glue 때 크기를 다시 판단한다.
- 외부 snapshot 입력/receipt는 경계에서 검사하고 기존 Binding/단일 SnapshotResult를
  사용한다. 새 public DTO나 권한 원장은 없다.
- 새 type assertion/any/non-null/suppression은 없다. 오류는 typed 경계에서 변환한다.
  기존 operation discriminator는 이 복구에서 넓히지 않았다.
- 새 runtime logger, 무관한 helper/framework, model/HTTP를 잡는 파일 lock은 없다.
  seal readback은 채택된 digest 검증이며 단순 setter/getter 확인이 아니다.
- 회귀 시험은 red→green이며 primitive 상태/bytes/identity/receipt를 검사한다.
  새 prose pinning이나 fixed sleep은 없다. 실제 writer 검증은 명시적으로 미완료다.
- 실제 SDK sessions/tool children/server/queue holder와 모든 검사 command가 종료됐다.
  매 명령의 PRE/POST memory/swap/disk/fseventsd/individual Bun과 Trash exit0을 기록했다.
  소유 root 이름은 recovery-operations.log에 있고 현재 남긴 실행/감시는 없다.
- source/실패 증거/작업트리와 기존 local dependency 링크는 보존한다.
  다른 세션의 watch/process는 종료하지 않았다. production DB/data/services,
  commit/merge/push/version/배포/브라우저 작업은 없다.
- 공유 CHANGELOG/패치 예정 노트는 부모 소유라 수정하지 않았다.
  제공자/소비자, 참조 계획·상대 버전, 해결한 경계 충돌과 남은 의존성은
  `interfaces.md`와 `frozen-source.json`에 있다.

**인계 상태: READY_FOR_PROVIDER_ADVANCE.**
이는 새 코어를 받기 위한 no-edit/no-test 인계이며 fullT4 완료나 독립 검토 승인이 아니다.

---

# 역사 원장: 2026-11-06 부분 검증 (아래는 현재 완료 주장이 아님)

**판정: IN_PROGRESS / fullT4 NOT_READY. 최종 완료 청구가 아니다.**
2026-11-06. 작업트리 `~/Developer/zigmini-gateway-wt/collaboration292-extension-5b22e7fc`,
브랜치 `feat/collaboration292-extension-5b22e7fc`.
기준 HEAD `bc45299dddf0831916e558162f8c17d19d9d03f3` 위 미커밋 변경이다.

## 현재 제공한 부분

- main/agent가 같은 `registerAgentCollaboration`을 사용한다. work/CLI/speech는 등록하지 않는다.
- gateway-controlled bind와 actual native manager/input/execute/transcript entry를 결합한다.
  public metadata와 모델 payload는 sender/parent/activation/secret을 만들지 못한다.
- 기존 `buildManagedCallProof`를 그대로 소비한다. 새 nonce와 기존 logical call 의미를 유지한다.
  별도 signer/verifier, authorityEpoch counter, 운영 Hub provisioning은 만들지 않았다.
- owner input 전환·abort·settle·shutdown이 옛 capability를 폐기한다.
  result 준비는 쓰기 capability를 freeze한다. 늦은 transport 결과는 폐기한다.
  read-only continuation은 trusted bind의 exact read만 허용한다.
- peer text를 owner 답으로 해석하지 않는다. main replacement-question 보고도 peer에서 거절한다.
  실제 pending required question/permission의 전체 Hub 동작은 T6/T7 결합 검증 범위이며 여기서 완료로 세지 않는다.
- `collaboration.targets`는 기본[], exact stable IDs다. 기존 create/save/defaults 경계에서
  자기 ID와 없는 ID를 거절한다. A의 설정은 B의 역방향 권한을 바꾸지 않는다.
  raw YAML 설정을 제공하며 T11 UI를 대신 만들지 않는다.
- 실제 적용 definition SHA, memory/rules를 포함한 적용 snapshot fingerprint,
  actual runtime model/thinking을 반환한다.

## 검증된 관찰

| 범위 | 결과 | 증거 |
| --- | --- | --- |
| 새 extension unit | 12개 통과 | `../operations.log`, bash_9 |
| 기존 agent-control/agent-list/definition | 해당 집중 실행에서 통과 | `../operations.log`, bash_9 |
| 설정 저장 | YAML fixture 수정 뒤 19/19 통과 | `../operations.log`, bash_10 |
| actual main/agent native | task-control/agent-control을 실제 SDK에 로드, 위조 schema·stale SHA·foreign bind 거절, actual input/execute/settle | `native-integrated.json`, bash_12 |
| 실제 source mutation | seed3576516693, 생성5/killed5/survivor0, watcher5/신규17 | `mutation.json`, bash_11 |
| Git diff whitespace | exit0 | `../operations.log`, bash_13 |
| 타입 검사 | **미실행**: tsc not found/127, 작업트리 node_modules 부재 | `checkpoint.md`, bash_4 |

최초 module 부재 red, registry 기대값 실패, 자원 pressure 차단, YAML 숫자형 fixture 실패는
`../operations.log`에 그대로 남겼다. 이미 통과한 동일 입력 증거는 반복하지 않았다.
native provider만 offline script다. 등록·context·tool schema·execute·settle은 실제 설치 SDK다.
native fixture의 transport receipt는 domain backend나 실제 파일 코어로 간주하지 않는다.

## 남은 작업과 정확한 제공자 경계

1. 부모의 결합 기준 `provider-ready.json`을 아직 받지 않았다.
   알려진 T3 제공 commit은 `93b4b3caf2e4b3e266547b1818bf6b54be2fa363`,
   tree `c14049566b632b3461ca6551843feff24b3a0a6d`다.
   이 커밋을 직접 merge/cherry-pick/copy하지 않았다.
   부모가 disjoint edits를 보존해 작업트리를 전환한 뒤 실제 core만 소비한다.
2. actual registered SDK read/write/edit, private per-request outputs, actual queue/snapshot
   serialize, freeze/drain, immutable claim/complete receipt는 **아직 연결하지 않았다**.
   현재 관련 호출은 명시 실패하며 성공 stub이나 public-output fallback이 없다.
   helper의 assertWritable 통과를 실제 post-cancel write0 증거로 세지 않는다.
3. 그 코어 입력에서 실제 bytes·write/edit 알고리즘·live foreign lock·postcancel/result
   write0·requestRevision CAS ticket·snapshot retry/unknown을 검증하고 필요한 mutation을 추가한다.
4. 기존 node_modules 연결을 제공받은 뒤 `bun run typecheck`를 실행한다.
   LSP도 유효한 TypeScript 설치를 찾지 못했다. 타입 통과를 추정하지 않는다.
5. `src/agent/list.ts`의 `AgentListEntry/agentList(...)`에 stable id/convId를 추가하는
   최소 hunk는 현재 허용 파일 밖이다. 정확한 signature와 소유 접점은 `interfaces.md`에 기록했다.
6. production bind/nonce custody/live Hub identity와 최종 HTTP/domain authorization은 T5/T6,
   durable prepared result/실제 settle 뒤 terminal commit은 T8 소유다.
   이 미제공 adapter를 fabricated runtime authority로 대체하지 않는다.

## 자원 정리와 소스 검토

시작한 native session4개(두 회차), tool children, local HTTP server, 검사 프로세스는 종료했다.
소유 임시 root는 기록한 정확한 경로로 Trash에 옮겼다. 최근 실행은 TRASH_EXIT=0도 기록했다.
운영 DB/data/services, 실제 모델 추론, 브라우저, commit/merge/push/version은 실행하지 않았다.
결합 영수증 생성 감시만 유지하며 새 검사는 실행 중이지 않다.

새 주요 모듈은 현재221 pure LOC로 경고 구간이다. 추가 파일 작업은 좁은 companion에 둔다.
기존 agent-control은354, task-control은249 pure LOC다.
기존 stateful agent lifecycle을 무관하게 분리하지 않았으며 실제 파일 경계 연결 시
크기 예외 또는 승인 범위 안의 공유 추출을 명시해야 한다. 이를 최종 검토 통과로 세지 않는다.
새 signer/권한 원장/범용 파일 프레임워크나 private SDK queue import는 없다.
최종 아키텍처 검토와 타입 판정은 파일 연결 뒤에 남아 있다.

참조한 계획 해시·상대 버전·제공자/소비자·남은 접점은 `interfaces.md`에 있다.
shared auth는 read-only로 보존했고 공유 CHANGELOG/패치 노트와 sibling 소스는 수정하지 않았다.
