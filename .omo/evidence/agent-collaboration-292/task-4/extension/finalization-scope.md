# T4 extension 로컬 확정 범위

2026-11-08. CONFIRMED: 최종 작성자의 실제 eval 환경은
chatgpt-subscription / gpt-6.1-sol이다. 계정 라벨은 확인하지 않았다.
구독·계정·pin·기본 모델·인증 설정은 바꾸지 않았고 재위임하지 않았다.

CONFIRMED: 기준은 ed56c7e86f5fd23caf3a66d9e2d7b9821052652a,
tree 9e706638342e63aa0c5bf970277cf463651b3fa2이다.
`source-final-r2.json`의 19개 실제 소스/시험 해시 및 readOnlyProviders
세 해시가 일치한다. manifest SHA는
4a745ad7317a4963cfb0ef832393025a7251cb6b602b496e55ee3a726b2de677,
DoneClaim SHA는
87b25e6e7755d740cfc175e5bbefc6f27ed37ca3e89db63422b15c5d1523e178이다.
이 확정 작업은 제품/시험/config/버전을 수정하지 않는다.

## 승인 출처와 재사용

CONFIRMED: 부모의
`~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc/.omo/evidence/agent-collaboration-292/task-4/extension-review-command21-confirmed.md`
전체를 읽고 같은 폴더 `extension-review-command21-confirmed.md`에 원문을 보존했다.
기존 검토자 st_01a1bb15 epoch 2의 최신 APPROVE / CONFIRMED가 현재 판정이다.
이전 DAG cached NOT_READY와 rejected/partial snapshots는 삭제하지 않는다.
단위/타입/native/변이/전체 시험을 재실행하지 않는다.

CONFIRMED: 원본 `operations-final.log`의 다음 출력과 영수증을 재사용한다.
원본 로그는 요약된 생산자 실행 원장이며 전체 terminal transcript라고 주장하지 않는다.

```text
13:46:49Z bash_13
70pass/0fail; type0. Native failed because fixture did not expose zgw_agent_history_search.
Expected read_only_continuation, actual Tool zgw_agent_history_search not found.
WORK_EXIT=1 ROOT_TO_TRASH=/tmp/zgw-extension.bACWb3 TRASH_EXIT=0.

13:47:09Z bash_14
seed2909305558 created15/killed15/survivors0; watcher15/newCases38; control315ms.
All assertion-killed, no timeout/equivalent exemption. Final mutation source unchanged after this run.
WORK_EXIT=0 ROOT_TO_TRASH=/tmp/zgw-extension.LMD7qE TRASH_EXIT=0.

13:47:44Z bash_15
Type0; native1pass/0fail, sessions2, rounds8, actual toolResult28, scripted phases36, network0.
Both existing readonly work/history tools returned read_only_continuation; work/history HTTP requests0.
WORK_EXIT=0 ROOT_TO_TRASH=/tmp/zgw-extension.HbquNf TRASH_EXIT=0.
```

대응: unit/type는 `operations-final.log:132-143`,
실제 native는 `native-final-r2.json`과 `operations-final.log:157-173`,
실제 변이는 `mutation-final-r2.json`과 `operations-final.log:145-155`다.
등록 writer의 BOM/CRLF 16 bytes와 snapshot SHA
a9a36d067534e87d38f6c7c003c5d0d3e43a2a11a352e2a7e20752d8867ee295가 연결된다.
`native-final.json`의 추가 file frames와 `extension-frames.json`은 과거 실행의 증거다.
현재 소스 해시는 `source-final-r2.json`만을 사용한다.

CONFIRMED: 실패를 그대로 보존한다.

```text
operations-final.log 13:22:24Z bash_4
Type0. Native child hit existing90s bound, exit143; enclosing test failed. Not treated as product success.
operations-final.log 13:27:09Z bash_6
Root cause: deferred Bun expect(read).rejects blocked the abort/release action.
operations-final.log 13:44:34Z bash_12
RED: expected read_only_continuation, actual work_http_404:null; readonly request reached fixture /internal/work.
recovery-operations.log 2026-11-08T12:07:14Z bash_17
FAIL seed2250542320 created9 killed8 survivors1.
Not equivalent. Test released the owned promise too early; exact subscription signal added.
```

해당 matcher/fixture 실패와 readonly 우회는 이번 미출하 구현 안에서 해결됐다.
과거 `frozen-source.json`, `source-final.json`, `checkpoint.md`, `DoneClaim.md`의
NOT_READY와 이전 mutation/native/recovery 영수증은 원본 그대로 보존한다.
CONFIRMED: 검토자 추가 재현 bash_4(2026-11-08T14:05:46Z)는 완료 출력 미회수다.
`/tmp/zgw-t4-gate.iJTbWU` 부재는 PASS/test exit0/Trash exit0 증거가 아니다.
재실행하지 않으며 수락은 reviewer code/diff와 생산자의 실제 증거에 근거한다.

## 변경 범위와 남은 접점

CONFIRMED: 실제 신원, 기본 비활성 방향별 targets, private outputs, 동일 SDK
snapshot queue/freeze/drain/immutable receipts와 취소/readonly/foreign-lock 제한을 수락한다.
사용자 MEMORY/notes 쓰기와 source 읽기 전용은 유지한다.
코어080c706386bf13e6ad375bb4c0e8416082a4270300dcecd253512227a789c8ad와
공통 auth는 변경하지 않았다. 참조 계획 P/N/S·293/294, 제공자/소비자와 해결한
충돌은 기존 `interfaces.md`에 있다. Store/common-auth/mutable B1 기록도 보존한다.

CONFIRMED: T5/T6 live Hub provisioning·nonce custody·HTTP/domain authorization,
path-stage transport/stable list IDs, T8 durable result/settle 및 실제 293/294 provider는
여전히 후속 범위다. 전체 협업 출하, dev/main 통합, 배포, 버전/이전 변경은 아니다.

## 확정 검증 계획

19개 동결 경로와 두 문서 및 선언한 task-4 extension 증거만 exact paths로 stage한다.
`operations-final.log`와 `recovery-operations.log`는 정확한 경로에만 `git add -f`한다.
최종 후보의 write-tree와 path/blob 목록을 확보한 뒤 canonical
`./bin/zigmini scan . --json`을 한 번 실행한다.
실제 HOME/USER/LOGNAME과 기본 baseline lookup을 유지한 clean env, runtime vars 제거,
isolated tmp/cache, shared heavy test slot, 부모 resource-observed.sh 및 300초 bound와
completion subscription을 사용한다. PRE/POST disk/fseventsd/개별 node/bun/
memory/swap/pressure와 명령 결과를 post-commit 영수증에 기록한다.
pressure 차단이면 정상 신호를 구독하며 중복 실행하지 않는다. exit3/4는 우회하지 않는다.
스캔 종료0/발견0과 before/after/committed tree 동일성이 커밋 조건이다.
새 문서 공백만 검사하고 과거 raw whitespace는 바꾸지 않는다.
스캔의 raw 출력·실제 결과·정확한 SHA/tree/parent/paths/hashes는 커밋 뒤
`finalization.json`에 미스테이징 상태로 기록한다. 이를 커밋하기 위한 재스캔은 없다.
기존 dependency 링크는 이 작성자의 자원이 아니며 보존한다.
소유 임시 root만 open handle 확인 후 정확한 경로를 출력하고 Trash로 이동한다.
