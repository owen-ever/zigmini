# T4 extension 진행 기록

## 현재 최종 인계 (2026-11-08 mutable 제공 후)

지정된 T4 확장 구현과 자체 실제 수락을 완료했다. 독립 검토는 부모에게 넘긴다.
기준 ed56c7e86f5fd23caf3a66d9e2d7b9821052652a, 최종 해시 source-final-r2.json.
실제 PI_PROVIDER=chatgpt-subscription / PI_MODEL=gpt-6-astra, account unknown.

- 실제 production agent/main 파일 정의와 snapshot을 같은 공개 SDK 인스턴스로 설치했다.
- mutable core의 ancestry 포함 identity와 beforeMutation fence를 그대로 사용한다.
- private outputs, native read drain, 취소/새 owner/readonly/freeze 경계, immutable snapshot을 확인했다.
- 최종 검토에서 readonly 기존 work/history 도구 우회를 실제 red로 확인하고
  native hook과 실제 execute의 동일 lifetime 검사로 닫았다. domain HTTP0을 확인했다.
- 관련 회귀70/70 (extension25 + 기존45), 최종 type0, native8 rounds/28 toolResults/1 pass.
- fresh seed2909305558: actual source15/killed15/survivor0, watcher15/newCases38.
- 초기 native fixture 타입 오류,90초 종료, bounded signal 진단, matcher 동기 대기,
  readonly work_http_404 red, history 도구 미노출 fixture 실패를 operations-final.log에 보존했다.
- 기존2250542320 실패와후속4289951382,2433605088 성공도 삭제하지 않았다.
- 모든 소유 native session/helper/server/gate/command 종료 및 정확한 root Trash exit0.
- 공유 core/auth/Store/Hub/API/sibling 소스, production, auth/default/pin, Git commit/merge/push는 변경하지 않았다.
- 현재 DoneClaim은 아래 역사적 부분 인계를 대체한다. 완료 뒤 추가 수정·시험을 멈춘다.

2026-11-06. 완료 주장이 아니다.

- 최초 HEAD: `bc45299dddf0831916e558162f8c17d19d9d03f3`.
- 부모가 알려 준 T3 commit: `93b4b3caf2e4b3e266547b1818bf6b54be2fa363`,
  tree `c14049566b632b3461ca6551843feff24b3a0a6d`.
  부모 결합 기준/영수증은 아직 받지 않았다. sibling source는 읽거나 복사하지 않았다.
- 05:27:51Z `bash_2`: 새 extension 시험 0 pass/1 fail.
  원인: `host/omo-bridge/agent-collaboration.ts` 미구현. PRE/POST pressure1.
  소유 `/tmp/zgw-extension.pquTzH`는 검사 종료 뒤 Trash로 이동했다.
- `bash_3`: PRE pressure2에서 wrapper exit90. 시험/타입 검사는 실행되지 않았다.
  소유 `/tmp/zgw-extension.1J3FSa`는 Trash로 이동했다.
- `bash_4`: 정상 pressure 신호 뒤 집중 시험 97 pass/1 fail.
  실패: registry-complete-metadata의 기존 field count 19, 실제 21.
  신규 collaboration 두 row를 반영한 기대값과 keys merge 목록을 수정했다.
  typecheck exit127: 작업트리 node_modules가 없어 `tsc: command not found`.
  native 검사는 앞선 gate 실패로 실행되지 않았다.
  소유 `/tmp/zgw-extension.oak6Mi`는 Trash로 이동했다.
- LSP 초기화: 유효한 TypeScript 설치를 찾지 못했다. 타입 통과로 기록하지 않는다.
- 제공 registry는 raw YAML 설정과 저장 경계에 연결한다.
  collaboration row는 hidden이며 T11 UI를 대신 구현하지 않는다.
  기존 skills picker를 target agent picker로 오표시하지 않는다.
- 현재 shared bind/control은 gateway-only extension RPC 소비 seam이다.
  운영 Hub bind/provision·domain authorization은 T5/T6 미연결이다.
  native fixture의 transport receipt는 domain grant가 아니며 그렇게 표시했다.

부모 결합 때 필요한 작업:

1. disjoint dirty edits를 보존한 결합 기준 fast-forward와 provider-ready 영수증.
2. 기존 저장소 node_modules의 작업트리 link. 설치나 새 dependency는 필요하지 않다.
3. 실제 core에서 mutable write/edit identity와 snapshot receipt 메서드를 확인한다.
   없는 최소 signature는 부모에게 넘기고 가짜 backend를 만들지 않는다.

현재 파일 경계는 미제공 상태에서 실패하며 성공 stub은 없다.
이 상태는 native file gate 또는 fullT4 완료가 아니다.

## 05:54:37Z까지의 추가 검증

- `bash_8`: 실제 native main/agent common 등록과 input/execute/settle 통과.
- `bash_9`: 100 pass/1 fail. 새 YAML fixture의 숫자형 ID 표기를 수정했다.
  관계없는 통과 시험은 재실행하지 않았다.
- `bash_10`: 수정한 agent-files 시험 19 pass/0 fail.
- `bash_11`: fresh seed3576516693, 실제 source mutation5개 모두 killed, survivor0.
- `bash_12`: actual task-control/agent-control을 SDK에 로드한 새 통합 입력 통과.
  실제 applied SHA/model/thinking/fingerprint, native schema의 forged sender/activation 거절,
  native manager와 맞지 않는 bind 및 stale SHA 거절, 실제 input/execute/settle을 기록했다.
  기존 공통 인증 검증을 다시 돌린 것이 아니다.
- 새 증거: `native-integrated.json`, `mutation.json`, 상위 `extension-frames.json`,
  상위 `operations.log`. operations.log는 저장소의 기존 로그 ignore 대상이므로
  부모가 증거를 버전 관리할 때 명시적으로 포함해야 한다.
- 모든 소유 native session/helper/server와 검사 프로세스가 종료됐다.
  새 검사 root의 Trash 종료 코드도0이다.
- 현재 실행 중 검사는 없다. 결합 기준 `provider-ready.json` 생성 감시만 남아 있다.
- 타입 검사와 실제 file-core 소비/snapshot gate는 아직 NOT_READY다.

## COMMAND21 복구 최종 체크포인트 (2026-11-08)

- 실제 eval receipt: `PI_PROVIDER=chatgpt-subscription`, `PI_MODEL=gpt-6-astra`;
  account label unknown. 자식, API fallback, auth/default 변경은 없다.
- 실제 HEAD/tree는 provider-ready.json의 `06a07dfd` / `e8b2859f`와 일치한다.
  이전 tracked dirty diff와 untracked 구현을 유지했다.
- 기존 저장소 node_modules 링크만 연결했다. 설치/manifest 변경은 없다.
  이 링크는 local-only이며 stage/commit 대상이 아니다.
- 실제 T3 read/publish로 private outputs snapshot, immutable claim/complete,
  payload 충돌과 restart unknown, SDK queue 밖 drain/봉인 경계를 구현했다.
- revoke 후 isPeer가 false가 되어 user policy로 돌아가는 결함을 red로 재현하고,
  다음 owner input 또는 새 trusted bind 전까지 retired peer를 보존하도록 수정했다.
- 12:03:34Z 관련 회귀60/60, 12:08:38Z 최종 extension16/16 및 typecheck exit0.
- 12:06:55Z actual main/agent SDK sessions2, registered result -> real T3 bytes,
  같은 SDK queue의 선행 holder barrier 통과. model network/inference0.
  output은 fixture core.publish가 생산했다. registered write/edit 수락은 아니다.
- mutation seed3033379623은8/8. seed2250542320의 drain 변이1개 생존을 보존했다.
  실제 pending Promise 구독과 queue 진입 신호로 시험을 고친 뒤
  seed4289951382는9/9 killed, survivor0, watcher9/newCases21이다.
- T3 core에 mutable overwrite/edit identity 포트가 없다. 정확한 signature/불변식은
  core-required.md, 접점과 소유자는 interfaces.md에 있다.
  successful stub, sibling source import/copy 또는 자체 FFI를 만들지 않았다.
- 최종 native 프레임은 recovery-native.json, 변이는 recovery-mutation.json,
  실제 PRE/POST와 실패/정리는 recovery-operations.log, 고정 해시는 frozen-source.json이다.
- 모든 소유 native session/tool child/server/queue holder와 검사 command는 종료됐다.
  모든 소유 임시 root는 출력 후 Trash exit0이다. 현재 실행 중 검사나 watch는 없다.
- 오래된 provider watcher는 이 새 host에서 노출되지 않았다. 다른 세션 watch를
  찾거나 종료하지 않았다. 부모 task_send/main과 thread_list는 유효 주소를 반환하지 않았다.
- production 파일 adapter 설치, actual SDK writer/snapshot 경쟁 및 postcancel syscall0은
  mutable core 제공 후에만 연결할 수 있다. fullT4는 NOT_READY로 유지한다.
- 최종 부분 인계 뒤 소스 수정/추가 실행을 멈춘다. 독립 검토 입력은 DoneClaim.md와
  frozen-source.json이며 이전 moving-tree 검토를 재사용하지 않는다.
