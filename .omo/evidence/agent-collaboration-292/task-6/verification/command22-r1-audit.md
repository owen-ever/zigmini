# Command22 R1 독립 검증

CONFIRMED: R1 local component는 PASS다. 현재 필수 resource/result 증거는
완전하다. 전체 공동 수락과 과거 V1 불완전 기록은 별개다.

## 고정 입력과 새 실행

`../producer/r1/final-manifest.json`의 SHA-256은
`6e0f7238f61642e07f68990800c7e402c0b4f9e78e3c57920da79061ce7bdc93`다.
22개 파일을 실행 전후 대조했고 차이는 없었다. 원 c739 manifest와
부모 node_modules symlink를 보존했다. production delta는
`src/agent/collaboration-session.ts`와
`host/omo-bridge/agent-collaboration.ts`뿐이다.

새 실행은 `bun test test/contract/work-routing.contract.test.ts` 한 번이다.
원 terminal은 이번 등록에서 얻은 bash_1, monitor는 mon_M8NEE90QTQ1HC1RW다.
13 pass / 0 fail / 194 assertions / exit0, 실제 표시 시간37.27초다.
PRE는2026-11-08T19:56:30Z, POST는19:57:07Z다.
두 패킷 모두 memory/swap/pressure/filesystem/fseventsd/큰 Bun 행이 있다.
소유 root `/tmp/t6verify-r1-routing.bskZFT`의 Trash는exit0이다.

원 PRE/POST를 결과와 함께 구독하고 도착 즉시 보존했다. 첫 log cursor
요청에는 대화 trace를 제외하는 filter를 넣었지만 반환 delta가 없었다.
그 빈 응답을 증거로 쓰지 않았다. 원 monitor 패킷 전체와 같은 terminal의
보존 화면으로 원 자원값,13/0, exit0, cleanup0을 확보했다.
`command22-r1-work-routing.raw.log`는 두 원 패킷 및 화면과 일치한다.
전체 verbose conversation trace를 보존했다는 주장은 하지 않는다.

## 재사용 입력 행렬

| 대상 | 새 실행/재사용 | 고정 입력과 독립 확인 | 결과·원 증거 |
| --- | --- | --- | --- |
| work-routing | 신규1회 | 시험/harness/fake-model hash는 이전과 같지만 R1 native/controller가 바뀌어 새 실행 | 13/0 exit0, command22-r1-work-routing.raw.log |
| pending-main-users | 이전 통과 재사용 | 시험471c19c1…, guard31a84225…, Store04a636fd…, Hub74135f56… 불변. Store 기반 시험이며 두 R1 native/binding module을 실행하지 않음 | 8/0 exit0, pending-main-users.raw.log |
| admission U/C | R1 생산자 통과 재사용 | 제품/native/unit은 GREEN 이후 불변. 후속 변경은 mutation 출력 및 별도 API peer fixture뿐 | 32/0 exit0, ../producer/r1/green.raw.log |
| API 나머지31개 | R1 첫 실행의 개별 통과 재사용 | API test/native fixture와 공유 source는 동일 R1. 바뀐 peerPathStage는 실패한1개만 사용. FILE_GUARDS 전체와 policy/foreign-lock assertion 구간은 보정 전 원본과 byte-identical | 31개 통과, ../producer/r1/api-initial.raw.log. 전체 명령 exit1은 숨기지 않음 |
| API 실패한1개 | 보정 후 통과 재사용 | 실제 reservation과 arm만 transport fixture에 추가. bytes/proof/policy/uploads/foreign lock assertion 보존 | 1/0 exit0, ../producer/r1/api-target-type.raw.log |
| typecheck | R1 최종 통과 재사용 | API fixture 보정까지 포함한 최종 입력의 실제 tsc | exit0, ../producer/r1/api-target-type.raw.log |
| mutation | R1 최종 통과 재사용 | 최종 source와 mutation 출력 보정 입력. source15개 변이와 각 실제 assertion 감사 | seed1502641645, control15 모두0, kill15, survivor0, ../producer/r1/mutation-frozen.raw.log |

API 보정 전 독립 원본은 부모 read-only tree의 같은 파일이다.
그 hash는2b0adc0ee6fbcea25ce1c177f773282758609f7e49c6b03668a691c4a0f3ed38로
생산자의 before hash와 일치한다. 기존 guard와 assertion을 줄이지 않았다.
SDK package2개·agent-session.js 및 부모 resource wrapper hash도 원 증거와 같다.

## 실제 RED와 GREEN

RED의 원 로그는2026-11-08T19:38:35Z~19:38:42Z, exit1이다.
예약 activation3d178d38-d30a-4e0a-9585-a4ced46cedb9와
input07e8f89f-dfff-45d3-b208-eec131ff4f59는 실제 owner 경쟁 뒤 queued,
peer prompt0이었다. owner settle 뒤에도 exact input이 prompt 배열에 없어서
실제 assertion이 실패했다. 리뷰 가설을 runtime 실패로 대신하지 않았다.

GREEN의 같은 실행 내 activation은
765c8ee7-6d51-4a80-ad41-7d6cbf39b7c4, input은
d62dc137-ea10-4e72-a520-3e9ce9cda582다.
owner barrier에서 queued·peer prompt0을 확인하고 현재 owner identity와
Store binding이 바뀌지 않는 assertion을 통과했다. 원 native frame 순서는
release(index107) → arm(index114) → exact clientInputId message_end(index119)다.
그 input의 prompt는1개다. journal95 → consumed event100,
native entry118fe3a0, durable session01a1bcb0-81f0-73ee-96ca-0d9aa404a9c8,
source agent_collaboration, quiesced=true가 연결된다.
분리 results.json의 reserved/reclaim/settled는 원 GREEN 로그와 일치한다.

근거는 `../producer/r1/green.raw.log`, `results.json`, `frames.jsonl` 및
`test/fixtures/agent-collaboration-admission-native.ts:175-226`다.
fixture는 실제 등록 SDK/HTTP/Hub/Store를 사용하며 inference만 localhost
scripted provider다. 원 이벤트를 기다리며 consumed 상태를 주입하지 않는다.
기존 owner/FIFO/ACK/prior-settle/generation 사례도 같은32개 명령에서 통과했다.

## 예약 경계 감사

gateway는 native bind 뒤 Store claim을 수행하고 arm 뒤에만 prompt한다
(`src/agent/collaboration-session.ts:76-106`). 예외가 나면 callback 완료 여부가
아니라 Store의 queued/null binding/exact input 또는 read의 미dispatch 상태를
조회한다. 그 근거가 있을 때만 정확한 reservation release를 요청한다.

native는 exact identity/session/reserved 상태와 실제 entry 부재를 검사한다
(`host/omo-bridge/agent-collaboration.ts:165-236`). 현재 owner가 다른 bound
객체이면 해제하지 않는다. armed/unconsumed/unknown은 재분류하지 않으며
released tombstone과 새 ticket을 요구한다. capture/general tool은 arm 전 거절한다.

추가8개 guard는 owner 보존, armed/unknown, persisted entry, foreign identity,
owner 재분류, arm 전 capability, Store commit 전후 callback 실패를 구분한다
(`test/fixtures/agent-collaboration-admission-reservations.ts:35-150`).
단위 경계 fixture와 실제 native owner 경쟁 증거를 혼동하지 않았다.

## mutation과 실패 기록

최종 mutation의15개 원 CASE를 파싱했다. 각 control은0이고 각 mutant는
실제 `error: expect(`로 죽었다. compiler/import/timeout kill은0이다.
Store8개, native5개, gateway2개 source 변이다.
watcher15 / 보수적 신규 사례39 =38.46%, 동등 변이 제외는 없다.
최종 원 PRE/POST와 mutation/supervisor/command root Trash를 감사했다.

다음 원 기록은 그대로 남긴다.

- R1 RED: exit1, 실제 queued input의 재승인 실패. 최종 GREEN으로 해결.
- R1 API 첫 실행:31 pass / 1 fail, reservation_required. transport fixture만
  보정한1/0과 나머지31개 통과를 구분한다.
- R1 첫 mutation: runner exit0이나 terminal 절단으로 PRE 누락.
  전체 자원 증거로 재사용하지 않는다. 출력 보정 뒤 최종 fresh seed의
  완전한 원 자원 증거만 채택한다.
- 과거 V1:26행 절단 및 PRE 복구 실패. 원 verification/recovery 파일은
  수정하지 않으며 이번 실행을 과거 증거로 소급하지 않는다.

생산자 최종 직접/API/type/mutation 및 RED/API 실패 로그에는 원 PRE/POST,
pressure1, disk/process 행, work exit, cleanup0이 있다.
생산자 resources-cleanup.json의 실제 native remaining=[]와 Trash를 대조했다.
이번 verifier의 harness는 원 session close/process exit/descendant cleanup을
기다리며 teardown 오류를 suite 실패로 전파한다. 새 명령 exit0과 outer
Trash0이 정리 증거다. 별도 process probe나 다른 시험을 추가하지 않았다.

## 남은 별도 의무

실제293 metadata/export/동일 Store eligibility/representation/release와 reader
lease, 실제294 authority/outcome, B3 owner release, T7 owner purpose ingress,
T8 explicit result/terminal/outbox 및 J03~J07 공동 수락은 OPEN이다.
접점은 `../producer/interfaces.md` 및 `../producer/r1/analysis.md`와 같다.
기존 source hypothesis R1은 실제 RED/GREEN으로 해소됐지만 전체 T3/T5 완료나
독립 reviewer 승인, 최종 Git/security gate, dev 통합·배포를 주장하지 않는다.
