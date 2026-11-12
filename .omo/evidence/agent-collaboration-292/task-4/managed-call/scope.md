# S8.3 공용 managed-call 검증 범위 (구현 전)

- 기준: e52ed56c4e35b0df9db20bc988f86622ea90bf18, tree 6a148f6ac476b62bbdc510dcd068e9a2cf052664.
- 원 승인 계획: d544fc8b5e975bb3413eccc6a7c7a53c7513e9acc949bb70b57f9a7cf1a837c8.
- 승인 S8.3: interfaces/proposal-command3.approved.md:496-508, SHA256 1cfefd5f40a93f8e2a234ba87f0a9cb60bb4ae49a7cd0b5996e399a8d1dcc0de. command10은 최초 생산자만 292 T4로 변경한다.
- command13 closure confirmed와 T2 finalization attempt6/verification confirmed를 읽었다. T2는 재실행하지 않는다.
- 실제 실행자: PI_PROVIDER=chatgpt-subscription, PI_MODEL=gpt-6-astra.

## 구현 범위

두 모듈은 신원 무결성만 제공한다. 인증 binding에는 role/agent/conv/convEpoch/lifecycleEpoch/sessionPath/durableSessionId/sessionIncarnation/gatewayGeneration/inputId/toolCallId/logicalCallId/activationId를 구분한다. HMAC에는 purpose(operation), HTTP method, query 포함 route, 실제 body bytes의 SHA256, nonce, 전체 identity를 넣는다. shared bearer 또는 body의 주장만으로 binding을 발급하지 않는다.

bridge는 실제 native context의 guarded sessionManager, bind 때 고정한 native manager 객체, 현재 trusted identity를 대조한다. gateway는 좁은 동기 resolver의 현재 binding 및 원자 one-use nonce claim만 소비한다. provisioning, Hub live-list/identity RPC 대조, logical operation 원장, 최종 domain commit/release 재검사와 293/294 adapter는 후속 연결 책임이다. 별도 counter/권한/세션 관리자를 만들지 않는다.

## 명령과 통과 기준

각 명령마다 새 RUN_TMP를 /tmp/zgw-managed-call.XXXXXX로 만든다. 아래 접두부에서 WRAPPER는 부모 ~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc/.omo/ulw-execute/resource-observed.sh 이다. SHA256=c322bcce69fae1b787aa15e579731dfe63eaa69bd7190613ba0c6649de144248. 명령별 실제 확장 명령과 live handle은 execution 기록에 남긴다.

	sch 환경: env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$RUN_TMP" LANG=en_US.UTF-8 NODE_COMPILE_CACHE="$RUN_TMP/node" BUN_RUNTIME_TRANSPILER_CACHE_PATH="$RUN_TMP/bun" XDG_CACHE_HOME="$RUN_TMP/cache"
	슬롯: env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- env ZIGMINI_HOME="$RUN_TMP/home" ZGW_HOME="$RUN_TMP/home" bash "$WRAPPER" perl -e 'alarm shift; exec @ARGV' 300 <명령>

| 구분 | 정확한 내부 명령 | 통과 기준 |
| --- | --- | --- |
| Unit | bun test test/unit/managed-call.test.ts | positive/main/agent, 모든 identity 변화, body/method/route/operation 변조, missing/invalid proof, secret mismatch, replay, nonce 소비 순서, retired/foreign native context, 동시 claim에서 한 번만 성공; fail 0 |
| Native | bun test test/contract/agent-collaboration-managed-call.test.ts | 설치된 SDK가 실제 생성한 context와 input/tool/session ID, scripted offline provider의 실제 registered execute, builder/verifier 통과 및 old/foreign 거절; 외부 inference 0 |
| Type | bun run typecheck | tsc 종료 0 |
| Mutation | bun run test:mutation managed-call | 기존 runner, 새 seed, bounded sample, 120초 내부 budget, 전체 300초, survivor/timeout 0, 실제 killedBy 감시 case >= 전체 신규 case 20% |

Native 선행: 고정 설치 ~/.zigmini/omo/5.1.51-zgw.4의 SDK 읽기 전용 사용. 실제 생성한 isolated runtime만 사용하고 credentials는 in-memory fake만 제공한다. runtime에는 유료 provider를 등록하지 않는다. native 기본 API가 실제 없으면 unavailable 증거로 남기고 가짜 red 또는 stub을 만들지 않는다.

## 증거 및 정리

각 실행의 실제 PRE/POST disk, memory pressure, swap, fseventsd, 개별 100MiB 이상 Node/Bun을 원문 로그에 보존한다. bounded completion monitor 한 번만 등록한다. 실패 증거를 보존하고 변경된 입력에 필요한 최소 검사만 재실행한다. 현재 baseline에는 두 모듈이 없으므로 import 부재를 행동 실패라고 주장하지 않는다. 변이의 실제 행동 실패가 회귀 검출 증거다.

실행 담당은 이 구현자이다. owned SDK session과 구독을 finally에서 dispose하고 완료 신호를 기다린다. 명령 완료 뒤 소유 PID/open handle을 검사하고 명시 RUN_TMP root만 macOS Trash로 옮긴다. 기존 mutation runner의 supervisor가 관리하는 내부 transient copies 정리는 그 기존 runner 계약을 재사용한다. 별도 브라우저/서버/production API/DB/소비부/commit은 없다.

DoneClaim은 위 검사와 정리의 실제 종료 뒤만 작성한다. 독립 코드 리뷰, 실제 production provisioning, 외부 293/294 및 전체 T4/협업 완료는 별도이며 이번 완료 주장에 포함하지 않는다.

