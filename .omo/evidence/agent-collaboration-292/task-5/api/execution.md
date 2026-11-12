# T5 실제 실행 원장

모든 값은 이번 세션의 실제 tool 결과다. 전체 타입 검사는 부모 결합 단계에 남긴다.
소스·시험 변경 이후 통과하지 않은 입력을 이전 PASS로 표시하지 않는다.

## 공통 명령

작업 디렉터리:
`~/Developer/zigmini-gateway-wt/collaboration292-api-5b22e7fc`.

각 명령은 새 R `/tmp/zgw-t5-api-<name>.XXXXXX`를 만들고 다음 순서로 실행했다.

```text
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME"
SHELL="$SHELL" TMPDIR="$R" LANG=en_US.UTF-8
NODE_COMPILE_CACHE="$R/node" BUN_RUNTIME_TRANSPILER_CACHE_PATH="$R/bun"
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --
bash <부모 작업트리>/.omo/ulw-execute/resource-observed.sh
perl -e 'alarm shift; exec @ARGV' <상한초>
env HOME="$R" ZIGMINI_HOME="$R/runtime" ZGW_HOME="$R/runtime"
ZGW_OMO_BIN="$HOME/.zigmini/omo/5.1.51-zgw.4/node_modules/.bin/omo"
<시험 명령>
```

native 하네스는 별도 소유 runtime/home/agent/cache와 localhost ephemeral 포트를 사용했다.
실제 모델은 기존 harness의 localhost scripted fake provider뿐이다.
계정/기본 pin/production 설치를 바꾸지 않았다.
끝나면 정확한 R을 출력하고 `/usr/bin/trash "$R"`로 옮겼다.

## 실행별 결과

| 실행/monitor | 실제 입력 | 결과 및 정리 |
| --- | --- | --- |
| red / mon_8H0D476ZGPB780V4 | contract 단독, 상한180초; native 기존 T4, T5 연결 전 | 0 pass/1 fail, exit1, Trash0 |
| ingress / mon_D50617PHWB1WA3NK | contract 단독, 상한210초; 첫 T5 소스 | parse 함수 닫는 괄호 누락, `Unexpected export` at collaboration.ts:86, exit1, Trash0. 괄호 수정 |
| focused / mon_J7JP0ECPJ4ZN167R | `bun test test/unit/agent-collaboration-api.test.ts test/contract/agent-collaboration-api.contract.test.ts`, 상한210초 | wire unit12 pass, actual native1 fail, exit1, Trash0 |
| identity / mon_01KG72CMMHSYWMBE | 진단 메타데이터를 추가한 contract 단독 | PRE pressure2로 시험 시작 전 exit90, POST 기록, Trash0. 시험 결과 아님 |

### 실제 RED

2026-11-08T14:57:44Z PRE, 14:57:50Z POST.
원시 native 결과:

```json
{"results":["binding_missing"],"http":[{"method":"GET","route":"/api/profile","status":404}]}
```

`requests.length` 기대1, 실제0. 실제 등록 도구를 호출했으며 import-only 실패가 아니다.
`API_NATIVE_ROOT_TO_TRASH`:
`/private/tmp/zgw-t5-api-red.R6OBwQ/zgw-contract-8IoP3k`.
하네스 종료 뒤 outer root `/tmp/zgw-t5-api-red.R6OBwQ`도 Trash0.
PRE/POST pressure1, free memory49%→45%, swap used2366.88MiB,
available disk62787692→62650912KiB.

### 첫 연결 입력의 구문 실패

2026-11-08T15:01:05Z PRE/POST.
실행 root `/tmp/zgw-t5-api-ingress.Lki6Ia`, test exit1/Trash0.
pressure1, memory49%, swap used2098.56MiB,
available disk62327024→62324400KiB.
파일 파싱 실패를 행동 검증이나 mutation kill로 세지 않는다.

### wire unit과 실제 native의 차이

2026-11-08T15:02:30Z PRE, 15:02:36Z POST.
실행 root `/tmp/zgw-t5-api-focused.OiXvbT`.
wire unit12는 실제 verifier, 등록 control, HTTP Request/Response, Store에 대해 통과했다.
이 fixture가 제공한 native wire identity는 SDK 실행 수락의 대체가 아니다.
actual native는 같은 `binding_missing`/request0으로 실패했다.
PRE pressure1→POST2, memory41%, swap used2098.56MiB,
available disk61813572→61674604KiB.
native root `/private/tmp/zgw-t5-api-focused.OiXvbT/zgw-contract-XL038K`,
outer root 모두 Trash0.

### 자원 차단

2026-11-08T15:03:20Z, root `/tmp/zgw-t5-api-identity.BWJoGj`.
PRE/POST pressure2, memory40%, swap used2098.56MiB,
available disk61571520KiB. `RESOURCE_BLOCK pressure=2`, test 미시작,
exit90/Trash0.
정상복귀 구독은 mon_K7P8SCB23A6G890J 한 개만 등록했다.
같은 조건을 polling 도구 호출이나 중복 heavy 실행으로 재시도하지 않았다.

각 PRE/POST 원본에는 disk/memory/swap/fseventsd 및 100MiB 이상 개별 Bun 프로세스가
포함되어 있다. 해당 monitor 원문과 이 세션 transcript를 보존한다.
타 lane의 프로세스·모니터·의존성 링크는 건드리지 않았다.

## 정적 확인

- `git diff --check` exit0 (최종 source freeze 전 관측).
- LSP 초기화 실패: 설치 TypeScript 7.0.2에 tsserver.js가 없다. 설치하지 않았다.
- 새/수정 API·control·fixture·guard·mutation9개 파일은 Bun.Transpiler 구문 검사 통과.
  이는 타입 검사나 실제 실행 PASS가 아니다.
- 목록 lane 변경은 동시 작업으로 확인했으며 읽기/수정/되돌리기 대상에서 제외했다.
- 현재 native 상관 포트 원인과 부모의 확장 승인 후 조사 결과는 `provider-required.md`.

## raw read 재시도 결함

2026-11-08T16:04:05Z, monitor mon_AKN0B8N4YBJ5PW7R.
명령은 같은 격리 wrapper의
`bun test test/unit/agent-collaboration-api.test.ts -t 'raw retry keeps'`.
실제 T3 봉인 bytes와 T2의 begin/claim/seal/admit로 발급한 recipient read grant를
사용했다. 가짜 VerifiedManagedCall이나 직접 grant row 삽입은 없다.
같은 registered toolCallId/logicalCallId, fresh nonce의 두 번째 raw GET은
기대409 대신200이었다. 0 pass/1 fail, WORK_EXIT=1, Trash0.
실행 root `/tmp/zgw-t5-api-read-retry-red.SHErQx`.

원인: HTTP read마다 randomUUID를 배정해 Store의 이미 시작된 readOperation
거절을 우회했다. 원 요청의 native submission key는 그대로 두고, 기존
agent.collaboration.call 매핑에 operationId를 한 번 저장하도록 고친다.
후속 같은 logical call은 그 ID를 사용하며, 매핑 ID가 없으면 unknown으로
실패한다. 기존 Store/파일/nonce/HMAC를 수정하지 않는다.
이 실제 결함 때문에 해당 한 회귀와 소스 변이 한 경계를 추가한다.
기존64개 control 회귀의 실행 입력은 바뀌지 않으므로 그 증거를 재사용한다.

## 최종 성공과 추가 실패 보존

- mon_93AJ8E2BRQH4B0MN: unit18 pass/1 fail. multipart Request의 body를 먼저
  소비하면 Content-Type 조회가 null인 실제 runtime 순서 문제였다. 같은 런타임에서
  `HEADERS_AFTER_ONLY null`을 재현하고 header를 먼저 고정했다.
  수정 후 mon_4J89PC4M5Z51BE35는19 pass/0 fail, Trash0.
- mon_EG2X6XDD0CS1PJ9M,15:37:38Z~15:37:41Z: B2 원래 policy 연결을 정확히
  복원한 소스에서 `agent_path_outside_knowledge`,0 pass/1 fail, Trash0.
  logical-policy/private-physical fence를 다시 적용한 집중 실행은29 pass/0 fail.
- mon_WDVVKAQ070A7M8Y9,15:39:10Z~15:39:18Z: canonical client entry의 실제
  main 접수와 recipient raw download가 GREEN. 이후 원 입력 교차/abort 검증을 추가했다.
- mon_E5AT6HRP3HGJG9TN,15:46:16Z~15:46:25Z:30 pass/0 fail.
- mon_Y9TPKD3XDHR6WNSD,15:49:09Z: 관련 기존 control64 pass/0 fail.
- 첫 mutation mon_73Z0FEFB28TDXX0E: seed368415701, control import에서
  `scripts/secret-rules.ts` 의존성 누락. mutant assertion kill로 세지 않았다.
  읽기 전용 scripts 의존성을 clone에 포함한 뒤 seed1649909871은8/8,
  후속 wire/logical key 사례의 seed1032812768은9/9를 탐지했다.
- mon_W7AF19TVARBZR0WA: 실제 agent question 접수·task 거절까지31 pass/0 fail.
  raw retry 결함을 발견하여 이 과거 성공을 최종 검증으로 재사용하지 않았다.
- **최종 mon_Y66T1YQWXC4ED709,16:06:36Z~16:06:45Z:32 pass/0 fail.**
  실제 main/agent 접수·upload/download·owner interleave·abort/late bind,
  실제 foreign participant/grant와 stable read release를 포함한다.
- **최종 mon_Q9GB0VAXQQ9P6029,16:06:45Z~16:06:47Z: seed111960831,
  created10/killed10/survivors0/equivalent0.** 모든 control exit0,
  모든 kill은 assertion expected/received 차이였다.10/44=22.7%로 계산했다.
- 모든 위 완료 실행의 WORK_EXIT와 root Trash를 보존했다. 최종 세 실행의
  clean-env/실제 PRE/POST/정리는 resources-final.log, 원시 native HTTP는
  native-final.json, source before/after와 seed는 mutation-final.json에 있다.

pressure2로 시험 전에 막힌 mon_01KG72CMMHSYWMBE,
mon_TTZMBRN22XFF37BW, mon_JGFWMMC42VBJD0EH는 실행 통과가 아니다.
각 root는 Trash0이다. mon_K7P8SCB23A6G890J의 감시 deadline은 product cancel이나
시험 timeout으로 해석하지 않았다. 후속 pressure 구독들은 READY 후 종료됐다.
최종 인계 시 소유 실행·구독이 남아 있지 않는다.
