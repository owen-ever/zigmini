# T4 native extension 독립 최종 판정

검토자: `st_01a1bb15`, 재개 epoch 2.
판정: **APPROVE / CONFIRMED**.
지정된 T4 native extension 증분을 승인한다. 기존 mutable core 부재와
production writer/snapshot 미설치 차단은 해소됐다.
전체 협업이나 T5/T6/T8 통합 완료 판정은 아니다.

E: `~/Developer/zigmini-gateway-wt/collaboration292-extension-5b22e7fc`.
R: E의 `.omo/evidence/agent-collaboration-292/task-4/extension`.

## 고정 입력과 실제 제공자

- 기준 commit `ed56c7e86f5fd23caf3a66d9e2d7b9821052652a`,
  tree `9e706638342e63aa0c5bf970277cf463651b3fa2`.
- source-final-r2.json:
  `4a745ad7317a4963cfb0ef832393025a7251cb6b602b496e55ee3a726b2de677`.
- DoneClaim:
  `87b25e6e7755d740cfc175e5bbefc6f27ed37ca3e89db63422b15c5d1523e178`.
- manifest의 소스·시험 19개가 모두 실제 SHA-256과 일치한다.
- mutable core는
  `080c706386bf13e6ad375bb4c0e8416082a4270300dcecd253512227a789c8ad`다.
  mutable-provider-ready와 committed mutable/reviews를 읽었다.
- 공통 managed-call 두 파일은 기존 수락 해시 그대로다.
- 검토자는 실제 bash 환경에서 chatgpt-subscription/gpt-6-astra를
  확인했다. eval 관찰이라고 주장하지 않았다.
  유료 API·계정 변경·fallback·재위임은 없었다.

## 수락 기준별 직접 근거

| 기준 | 판정과 근거 |
| --- | --- |
| C-2 등록·신원 | agent-collaboration.ts:102-119는 interactive main/agent만 공유 등록한다. strict payload와 native manager/session/transcript 귀속을 확인했다. 모델 sender/parent/activation 위조를 거절한다. read-only는 저장된 exact read만 허용한다. native-final과 native-final-r2를 실제 SDK 호출과 대조했다. |
| C-6 owner 전환·폐기 | agent-collaboration.ts:174-198의 input/revoke/capture/retiredPeer/freeze를 확인했다. 이전 callback은 새 owner 권한을 받지 않는다. readonly work/history는 실제 native 거절과 HTTP 0 증거가 있다. |
| C-7 production 연결 | agent-control.ts:292-300, task-control.ts:148-152가 session 시작에서 실제 file definitions와 snapshot을 설치한다. fixture의 대리 설치/core.publish 출력 생산 방식은 제거됐다. |
| C-7 SDK 의미·파일 범위 | agent-collaboration-files.ts:98-155가 공개 factory의 schema/prepare/render를 보존하며 execute를 감싼다. 동일 SDK queue를 쓰고 중첩 queue가 없다. request-private outputs와 다른 요청/source 쓰기 거절, identity 전체와 mutation 직전 fence를 확인했다. |
| C-6/C-7 freeze·drain·봉인 | agent-collaboration-files.ts:169-230은 실제 promise를 queue 밖에서 drain한다. queue 안에서는 read만 하고 해제 뒤 봉인한다. immutable claim/complete, payload 충돌, incomplete claim unknown을 확인했다. requestRevision 91과 ownerInputRevision 7을 분리한 실제 증거가 있다. |
| 취소·read 정산·lock | native queued-cancel/frozen writer admission 0, foreign lock 보존, abort/revoke 동안 helper count 유지와 종료 뒤 0을 확인했다. callback/파일 상태 증거이며 OS syscall tracer 결과는 아니다. |
| 사용자 기존 동작 | 실제 native user round에서 MEMORY/notes 쓰기와 source read-only가 유지된다. 사용자 read는 공개 createReadOnlyTools를 사용해 selected-folder 기본 경로를 유지한다. 별도 selected-folder 재현을 수행했다고 주장하지 않는다. |
| fingerprint/C-10 | 실제 적용 definition SHA와 memory/rules snapshot, runtime model/thinking 반환을 확인했다. fields.ts:25-26, definition.ts:87-97, files.ts:123-127,170-172,200-205는 기본 빈 targets, stable ID, self/unknown 거절, 방향별 저장을 구현한다. |

위 bridge 파일은 E의 host/omo-bridge, agent 설정 파일은 src/agent 기준이다.
실제 registered write와 multi/legacy edit가 만든 BOM/CRLF 결과는 16 bytes,
SHA-256 `a9a36d067534e87d38f6c7c003c5d0d3e43a2a11a352e2a7e20752d8867ee295`다.
해당 bytes와 봉인 영수증이 연결된다.

## 검증·실패 보존·정리

검토자는 operations-final.log 전체와 관련 영수증을 읽었다.
생산자 증거는 unit 70 pass, type exit 0, 실제 native 2 sessions /
8 rounds / 28 tool results / network 0, fresh mutation seed 2909305558 /
15 assertion kills / survivors 0이다. 실제 변이 before/after와 runner를
검토했다. watcher 15/38은 20%를 넘는다.

90초 native 종료, rejects matcher 수정, readonly work_http_404:null,
history 도구 미노출, 이전 seed2250542320 survivor를 보존했다.
실패를 성공으로 재분류하지 않았다. 생산자 로그에는 각 실행의
PRE/POST 자원, 종료 코드, Trash 정리가 있다.

**독립 추가 재현 bash_4의 완료 출력은 회수하지 못했다.**
검토자에게 기존 terminal handle을 읽는 bash_output 도구와 완료 알림이
제공되지 않았다. `/tmp/zgw-t4-gate.iJTbWU` 부재는 확인했지만 test exit 0
또는 Trash exit 0으로 해석하지 않는다. 같은 시험을 재실행하지 않았고,
이 추가 재현을 PASS 근거에 넣지 않았다. 승인은 직접 읽은 최종 코드·diff,
생산자 native 프레임과 검증 영수증에 근거한다.

부모도 기존 bash_4 조회에서 no terminal session을 받았다.
이 결과와 빈 artifact 디렉터리는 추가 재현의 성공/실패를 증명하지 않는다.

## 코드 품질·과적합

검토 환경에 remove-ai-slops/programming skill이 없어 요청된 기준을 직접 적용했다.
신규 범용 권한 계층, 중복 signer/FFI, 불필요한 production 추출,
prose-pinning 시험은 발견하지 못했다.
unit fake operations를 native 증거로 쓰지 않았으며 실제 SDK fixture가 별도다.

비차단 NOTE: drain guard의 Promise.then 구독 관찰은 구현 방식에 결합돼 있다.
실제 native 경합 증거와 함께 판단했고 이 guard만으로 drain을 승인하지 않았다.
별도 최종 코드리뷰 보고서 경로는 제공되지 않았다.
DoneClaim 자체 검토가 모든 항목을 열거한다고 주장하지 않는다.

## 승인 밖

T5/T6 live Hub provisioning·nonce custody·최종 HTTP/domain authorization,
필요한 294 adapter, T5 stable list IDs/path-stage transport,
T8 durable result intent/terminal settlement는 후속 범위다.
공통 proof는 인증이지 권한이 아니며 fixture transport는 domain commit이 아니다.
이를 T4의 새 선행조건으로 추가하거나 완료로 간주하지 않았다.

현재 고정 T4 증분에서 승인 기준을 위반하는 구체적 제품 결함은 발견하지 못했다.
검토자는 소스·시험·보고서 파일을 작성하거나 변경하지 않았다.
