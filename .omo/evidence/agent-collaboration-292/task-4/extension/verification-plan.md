# T4 extension 검증 계획

## COMMAND21 mutable 제공 후 재개

기준 ed56c7e86f5fd23caf3a66d9e2d7b9821052652a, core
080c706386bf13e6ad375bb4c0e8416082a4270300dcecd253512227a789c8ad.
실제 제공자/모델은 chatgpt-subscription/gpt-6-astra, 계정 unknown이다.
제공자의 readWithIdentity/write와 ancestry 전체를 그대로 소비한다.

변경 입력 검증은 다음으로 고정한다. 모든 heavy 실행은 기존 clean environment,
부모 resource-observed.sh, 종류별 heavy slot, bounded perl alarm과 completion
subscription을 쓴다. native는 기존 지원 candidate와 scripted provider만 사용한다.

- RED와 primary: `bun test test/unit/agent-collaboration-extension.test.ts` (120초).
- 관련 기존 파일 정책/main: `bun test test/unit/agent-control.test.ts test/unit/agent-list-tool.test.ts`
  및 수정된 task-control 직접 guard만 (180초). 설정 및 공통 auth의 불변 증거는 재사용.
- 타입: `bun run typecheck` (120초).
- native: `bun test test/contract/agent-collaboration-extension.contract.test.ts` (300초).
  production 등록된 write/edit/read가 private outputs bytes를 생성하고 실제 production
  snapshot handler가 같은 SDK queue로 봉인해야 통과다. 직접 core.publish 입력은 제거한다.
  정확한 native argument/schema/result/edit bytes, user MEMORY/notes/source,
  readonly main/agent, postcancel/frozen syscall0, foreign lock, stale queued callback,
  실제 read promise drain 및 writer/snapshot barrier, immutable retry/partial 거절을 본다.
- mutation: `bun run test:mutation agent-collaboration-extension` (180초).
  새 시드와 실제 source before/after, assertion killed/survivor0, watcher>=20%.

소유 세션/helper/server/queue holder는 fixture finally에서 끝낸다. command handle 종료 후
정확한 임시 root를 출력하고 Trash로 이동한다. 이전 failed2250542320/후속 성공,
준비 전 거절 검토와 고정 부분 인계서는 보존한다. file-core/Store/Hub/API는 수정하지 않는다.

2026-11-06. 기준 HEAD `bc45299dddf0831916e558162f8c17d19d9d03f3`.
실제 환경: PI_PROVIDER=chatgpt-subscription, PI_MODEL=gpt-6-astra.
계정 label은 노출되지 않아 unknown이다. 모델 추론을 호출하지 않는다.

## 고정 범위

## COMMAND21 복구 입력 (2026-11-08)

현재 결합 기준은 `06a07dfdd83c15c9cac6e3d85d670daf3b4dcee7`,
tree `e8b2859fbdeeab0cd8f6e48d22e00e9ebbf04ca2`이다.
실제 eval 환경은 `chatgpt-subscription` / `gpt-6-astra`, 계정 라벨 unknown이다.
`provider-ready.json`의 코어를 직접 읽었다. 이전 provider 대기 기록은 역사적 기록이다.
기존 등록/native/mutation 성공 증거는 입력이 바뀐 경계에 한해서만 다시 검증한다.

복구 검증 순서:

1. 기존 저장소 node_modules 링크만 재사용하여 `bun run typecheck`를 위 격리 환경과
   heavy test/resource-observed/perl 120초 경계에서 실행한다.
2. 파일 코어의 실제 read/publish를 소비하는 snapshot claim/complete 경계는
   `bun test test/unit/agent-collaboration-extension.test.ts`로 검증한다.
   새 회귀는 수정 전 실패를 보존한다. 함수형 helper 검증을 native PASS로 표시하지 않는다.
3. 변경된 native 등록 경계만 기존 contract의 scripted provider로 실행한다.
   mutable 파일 코어 포트가 없으면 실제 writer/snapshot 수락은 NOT_READY로 남긴다.
4. 새 소스에 해당하는 mutation watcher를 추가하고 기존 명령으로 fresh seed를 실행한다.
   actual mutation/killed/survivor와 before/after를 기록한다.
5. 소유 검사 handle 종료 후 정확한 임시 root를 출력하고 Trash로 옮긴다.
   기존 증거와 다른 세션의 자원은 보존한다.

제공자 누락의 정확한 범위는 `core-required.md`에 기록한다.
T3 전체를 기다리지 않고 제공된 read/publish와 identity/config/type 작업을 계속한다.

부모 C1-C10/T4, N1-N7, 승인 S 전체와
`interfaces/snapshot-boundary-accepted.md` 전체를 읽었다.
공통 managed-call 제공 커밋은 위 HEAD이며 수정하지 않는다.
등록·신뢰 bind/current identity·실제 native input/execute·철회·설정은 독립 구현한다.
운영 Hub provision, 최종 HTTP/domain authorization은 T5/T6 소유다.
bind 부재는 실패이며 공개 sessionContext는 등록 범위만 결정한다.

## 명령과 완료 기준

각 명령은 새 `/tmp/zgw-extension.XXXXXX` 아래 home/tmp/node/bun/cache를 사용한다.
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL"
LANG=en_US.UTF-8 TMPDIR="$RUN/tmp" NODE_COMPILE_CACHE="$RUN/node"
BUN_RUNTIME_TRANSPILER_CACHE_PATH="$RUN/bun" XDG_CACHE_HOME="$RUN/cache"`
환경에서 부모
`~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc/.omo/ulw-execute/resource-observed.sh`
를 `bun run heavy test -- bash`로 실행한다. mutation만 heavy mutation을 쓴다.
관찰 래퍼 안에서 `perl -e 'alarm shift; exec @ARGV'`로 명령을 제한한다.
PRE/POST disk, fseventsd, individual node/bun, memory/swap과 종료 코드를 보존한다.
각 실행은 background handle과 completion subscription으로 관리한다.

| 대상 | 정확한 내부 명령 | 상한 | 통과 기준 |
| --- | --- | --- | --- |
| 새 extension + 관련 설정 | `bun test test/unit/agent-collaboration-extension.test.ts` | 120초 | 독립 guard 통과, 이전 코드 실패 증거 |
| 기존 통합 | `bun test test/unit/agent-control.test.ts test/unit/agent-list-tool.test.ts test/unit/agent-definition.test.ts test/unit/agent-files.test.ts` | 180초 | 허용 도구 확장 외 기존 계약 보존 |
| 타입 | `bun run typecheck` | 120초 | 종료 코드 0 |
| native | `bun test test/contract/agent-collaboration-extension.contract.test.ts` | 300초 | 실제 registered execute/input/settle, scripted provider, inference/network0 |
| 변이 | `bun run test:mutation agent-collaboration-extension` | 180초 | fresh seed, 실제 source before/after, watcher>=새 사례20%, survivor0 |

native는 설치된 지원 SDK candidate를 부모 process에서 찾고 fixture child의
HOME/ZIGMINI_HOME/ZGW_HOME/cache를 격리한다. 원래 tool schema/prepareArguments/
content/details와 editor 알고리즘을 보존한다. 실제 SDK write/edit/snapshot 증거는
코어 제공 영수증을 받은 뒤에만 실행한다. helper-only 증거를 native로 세지 않는다.
공통 인증·T1/T2의 동일 입력 검증은 재실행하지 않는다.

## 필수 관찰

work/CLI/speech tools0, main/agent 단일 등록, missing/foreign/stale bind 거부,
실제 native input/tool/logical identity, sender/parent/activation 위조 거부,
sentinel text의 권한 승격0, owner steer/interrupt/settle 이후 old capability0,
read-only continuation의 peer/write0, required question/permission 답변0,
result freeze 이후 write0, 실제 applied SHA/fingerprint를 관찰한다.
파일 provider 연결 뒤 outputs-only/private scratch, user MEMORY/notes/source 유지,
live foreign lock, 실제 SDK queue와 snapshot barrier, immutable claim/complete,
requestRevision CAS ticket 분리를 관찰한다. barrier는 trigger 전에 구독한다.

## 제공자 경계와 정리

T3 `integration-boundary.md`와 `platform/inputs.json`에서 implementationCommit=null.
AgentContentFiles.read/publish/Dispose 제공 설명은 확인했으나 이 기준에는 없다.
mutable SDK edit의 read/write identity 연결, directory 생성, snapshot claim/complete
소비는 실제 제공 코어와 대조한 뒤 연결한다. 형식만 같은 성공 backend는 만들지 않는다.
provider-ready.json에서 이 연결의 NOT_READY와 확정 commit을 구분한다.
소유 native sessions/helpers/servers/gates를 finally에서 종료하고 handle 종료를 확인한다.
정확한 임시 root를 로그에 기록한 뒤 `/usr/bin/trash "$RUN"`만 실행한다.
실패 증거와 작업트리는 보존한다. 운영 data/DB/services는 접근하지 않는다.
