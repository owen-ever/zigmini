# senpi 2026.12.9 - 2026.12.6 변경기록 검토 (작업 c1c1b1b8)

- 범위: ~/Documents/zigmini-output/tmp/engine-c1c1b1b8/p152/node_modules/@code-yeongyu/senpi/CHANGELOG.md 786-1100행.
- 판: 2026.12.9(786-844행), 2026.12.8(845-1058행), 2026.12.6(1059-1100행). 이 파일에는 2026.12.7 절이 없습니다(확인됨).
- 항목 수: 271개. 모든 항목을 줄 번호로 표에 넣었습니다(빠진 줄 없음, 확인됨).
- 분류 뜻은 review/context.md를 따릅니다. 한 항목이 여러 분류면 모두 적었습니다.
- "확인됨" = 변경기록 문장이나 코드로 확인. "추정" = 판단.

## 요약

- 주 분류(첫 분류) 건수: A 42, B 2, C 28, D 69, E 130.
- 겹치는 분류까지 센 건수: A 51, B 4, C 40, D 80, E 130.
- 큰 위험 3가지:
  1. #8229: 막는 질문이 열린 동안 게이트웨이가 보낸 steer·prompt가 그 질문의 답이 됩니다. main 지시가 질문 답으로 처리될 수 있습니다(질문 카드, required-question-safe-point).
  2. 프로젝트 신뢰 묶음(#8334 등): RPC 세션은 `set_project_trust` 전까지 신뢰 안 됨입니다. 다른 프로젝트에서 일하는 작업은 그 프로젝트의 훅·MCP·settings를 잃습니다. 게이트웨이는 신뢰 RPC를 쓰지 않습니다.
  3. 기록·상태 형식 변화: #8412(waitingOn.background 32개 제한, src/work.ts:74), #5470(custody와 done lifecycle 순서, 버그 627 끝 읽기), #8416(model_switch custom_message), #3839(재개 때 thinking level 복원, 버그 631·412).
- 압축 패치(compaction-port, compaction-original, compaction-recovery, compaction-long-context)와 겹치는 항목이 많습니다: #5560, #4540, #3977, #5565, #6348, #7495, #8305, #8314, #8327, #8275, #3159.

## 627/629/633/E1~E10 관련

| 항목 | 내용 | 관련 | 근거 |
|---|---|---|---|
| #8229 (줄 971) | 막는(blocking) 질문이 열려 있을 때 들어온 `prompt`·`steer`가 그 질문의 답이 됩니다(`resolvedBy: typed_message`, outcome `comment-submitted`). steer로 쌓이지 않습니다. | 게이트웨이는 main 지시와 사용자 입력을 steer로 보냅니다(src/work.ts:875, src/hub.ts:3501). 질문 카드(rpc-port), required-question-safe-point와 겹칩니다. 질문이 열린 작업에 main이 보낸 지시가 질문의 답으로 처리될 수 있습니다. | 확인됨(docs/rpc.md 9502-9506, 코드 위치). 실제 영향은 추정 |
| #8412 (줄 1047) | `session-lifecycle` 기록의 `waitingOn.background`는 32개까지만 적고 나머지는 `backgroundOmitted`로 셉니다. | src/work.ts:74-77 `liveWaits`, src/engine/provider-retry.ts:30은 background 목록만 봅니다. 33번째 이후 소스가 활성이면 놓칠 수 있습니다. | 코드는 확인됨, 영향은 추정 |
| #5470 (줄 1009) | 확장이 쓰는 custody 기록이 실행의 끝 `done` lifecycle 기록보다 먼저 쓰입니다. | 버그 627(omo-task.js가 기록 끝을 거꾸로 읽다 session-lifecycle 줄에서 멈춤)과 같은 기록 순서 영역입니다. 5.1.91 이후 건너뛰기 목록(session-lifecycle·work-custody·child-lifecycle)과 함께 다시 시험해야 합니다. | 추정 |
| #8168 (줄 1040, 1043) | 하위 작업 기록을 task 폴더별 캐시 인덱스 하나로 공유합니다. 압축 전 항목은 메모리에서 빼고 필요할 때 세션 파일에서 읽습니다. | E6(task_output tail, host/omo-bridge/continuity-control.ts:260)과 get_entries(src/work.ts:1042, src/hub.ts:4793)에 영향이 있을 수 있습니다. | 추정 |
| #5690 (줄 905) | 끝난 task 하위 작업은 쉬는 Claude 프로세스를 놓되 resume 연결은 유지합니다. | E2·E4(닫힌 부모의 하위 작업 재연결)와 같은 영역입니다. 버그 629 not_continuable 판정은 이 구간에 변경이 없습니다. | 변경기록 확인됨, 영향 추정 |
| #8334 (줄 885) | 신뢰 결정이 없는 세션은 프로젝트를 신뢰하지 않습니다. omo가 task 하위 작업에 부모의 결정을 넘깁니다(omo PR 16415). | task 하위 작업의 프로젝트 훅·MCP 로드 여부가 부모를 따릅니다. 게이트웨이는 신뢰 RPC를 쓰지 않습니다(get/set_project_trust 검색 결과 없음). | 확인됨(변경기록·코드 검색) |
| 신뢰 묶음 (줄 801-804, 833-841, 886, 1016, 1053, 1055) | docs/rpc.md 7562: RPC 세션은 신뢰를 묻지 않습니다. 클라이언트가 `set_project_trust`를 보내기 전까지 신뢰 안 됨으로 남습니다. 프로젝트 훅·settings·MCP·websearch·코드 실행 스킬이 꺼집니다. | 게이트웨이 저장소에는 프로젝트 설정·훅·.mcp.json이 없습니다(ls로 확인). 다른 프로젝트에서 일하는 작업은 그 프로젝트 훅·MCP를 잃습니다. 게이트웨이 확장은 프로젝트가 아니라 전역 경로로 로드되므로 영향이 없다고 봅니다. | 확인됨(rpc.md, ls), 다른 프로젝트 영향은 추정 |
| #3491 (줄 984) | 열리는 중인 세션에 온 open_session은 재시도 가능한 `session_path_in_use { reason: "open_in_progress", retry_after_ms }`로 거부합니다. | src/omo/generations.ts:95가 같은 코드와 `retry_after_ms`로 다시 엽니다(버그 118). 버그 633 강제 교체의 재연결 경로와 같은 응답입니다. | 코드 확인됨, 호환은 추정 |
| #8100, #8102 (줄 1091-1092) | retire된 세션은 dormant 행으로 안 보이고, 읽지 못한 handover-parked 파일이 list_sessions를 깨뜨리지 않습니다. | restart-contract와 겹칩니다. list_sessions 사용처: src/work.ts:503, src/hub.ts:2661, src/omo/generations.ts:322. | 추정 |
| #8356, #4139 (줄 1026, 1013) | `host handoff --when idle`이 후계 host를 바로 띄우고, 실행 중 세션은 끝난 뒤 옮깁니다. 죽은 프로세스가 남긴 host 포인터를 복구합니다. | restart-contract, 게이트웨이 업데이트 넘김과 겹칩니다. | 추정 |
| #8303, #8239, #6535 (줄 863, 974, 994) | `ui_request_settled.answeredBy`, 대화상자 프레임 `raisedBy`, `get_state.pendingDialogs`에 이전 연결의 대화상자 포함. | 버그 453 대화상자 중계(host/omo-bridge/bridge.ts:286, 389, 404)를 일부 흡수할 수 있습니다(B 후보). | 코드 확인됨, 흡수 여부 추정 |
| #8149 (줄 854) | RPC 권한 질문에 `permissionRequest` 구조가 붙습니다. | rpc-port 권한 카드가 제목 문장을 해석하지 않아도 됩니다. | 추정 |
| #6765 (줄 859, 883) | 확장 `pi.placement`. `loadExtensions`의 `side`가 `placement`로 바뀌고 모르는 키를 거부합니다. | 게이트웨이 src에 loadExtensions 호출이 없습니다. 확장 로딩 계약 영향은 없다고 봅니다. | 확인됨(검색) |
| #8095 (줄 1088) | reload가 바꾸기 전에 실패해도 `session_start { reason: "reload" }`를 다시 보냅니다. | host/omo-bridge/task-control.ts:199의 session_start 처리기가 한 번 더 불릴 수 있습니다. | 코드 확인됨, 영향 추정 |
| #3839 (줄 1085) | 세션을 다시 열 때 선택 모델 자신의 thinking level을 복원합니다(명시 지정 제외). | thinking-scope 패치와 버그 631·412 복원(src/hub.ts:5086 set_thinking_level)과 겹칩니다. 복원 순서를 다시 시험해야 합니다. | 코드 위치 확인됨, 상호작용 추정 |
| #8305, #8314 (줄 1006, 1008) | 모든 압축 경로가 첫 사용자 메시지를 그대로 한 번 유지합니다. task 하위 작업이 지시를 잃지 않습니다. | compaction-original(원래 입력 보호)과 겹치거나 흡수 후보입니다. | 변경기록 확인됨, 흡수는 추정 |
| #8416, #8415, #8419 (줄 1047-1050) | fallback 전환 때 숨은 `model_switch` custom_message를 세션 파일에 남깁니다. 첫 메시지가 안 들어가는 작은 모델로는 전환을 거부합니다. | get_entries로 받는 custom_message 처리(src/hub.ts:5465, src/store.ts:3217)는 zgw.work_update만 고릅니다. 모델 지정(개선 349·348) 경로가 거부를 받을 수 있습니다. | 추정 |
| #4540, #8275 (줄 806, 992) | 압축 뒤에도 한국어로 답합니다. 압축 항목에 답 언어를 기록합니다. CJK 세션 요약 크기를 미리 계산합니다. | compaction-port, compaction-original(압축 항목 형식), compaction-long-context와 겹칩니다. 운영에는 좋은 변화입니다. | 변경기록 확인됨, 겹침 추정 |
| #7495 (줄 943) | 턴 뒤 자동 압축이 keepRecent 0으로 다시 시도하고, 실패를 `compaction_end` 오류로 보입니다. | compaction-recovery, compaction-idle 패치와 겹칩니다. compaction_end 처리: src/work-watch.ts:653, src/hub.ts:4097. | 코드 확인됨, 겹침 추정 |
| #8230 (줄 881) | #4080, #7245, #7264, #5521, #7294를 되돌렸습니다. #4080·#7245·#7264·#7294는 같은 구간에서 다시 넣었고(줄 978, 1036, 869, 1034), #5521(shell 환경 정확 전달)은 이 구간에서 다시 들어오지 않았습니다. | git-guard-env, settle-order. | 확인됨(변경기록) |

다른 점검 항목: all_scope·task_send·task_output·wake_source_state(E1·E5·E6), close_session(E9), eval run budget(E10)을 직접 바꾸는 항목은 이 구간에 없습니다(확인됨: 271개 항목 전체를 읽음). rpc_detached, settleLaunchesForShutdown(버그 633), 세션 닫을 때 넘기는 하위 작업 범위(버그 629)도 이 구간에 직접 항목이 없습니다. 이 동작은 omo-ai 쪽 변경기록에서 확인해야 합니다.

## 전체 표

| version | PR/issue # | 요약 | 분류 | 겹치는 패치·게이트웨이 파일 | 근거(확인됨/추정) |
|---|---|---|---|---|---|
| 12.9 (줄 792) | #5560 | 네이티브 압축이 할 게 없을 때 압축 담당 확장이 `session_compact_requested`로 처리 | A | compaction-port(압축 연동), omo-5.1.35-compaction-idle 패치 영역 | 추정: 같은 'Nothing to compact' 경로 |
| 12.9 (줄 793) | #6753 | hosted loop의 PreCompact/PostCompact 훅이 사용자 기기에서 실행 | E | - | 추정: 게이트웨이는 hosted loop·hand를 안 씀 |
| 12.9 (줄 794) | #7319 | get_protocol_info 미분류 명령 제외 목록 | E | - | 추정: 원격 중계 전용 |
| 12.9 (줄 795) | #8114 | assistant `message_end`에 `handoffs` 추가 | C(추가) | src/hub.ts:4009, src/work-watch.ts:640 | 확인됨(코드가 message_end 읽음). 본문 텍스트 변화 여부는 추정 |
| 12.9 (줄 801) | - | 프로젝트 신뢰가 엔진이 읽는 모든 설정 파일에 적용 | D | 신뢰 묶음(아래 '신뢰' 참고) | 확인됨(변경기록) |
| 12.9 (줄 802) | - | SDK: 신뢰 결정 없는 settings manager는 프로젝트를 신뢰 안 함 | D | 신뢰 묶음 | 확인됨(변경기록) |
| 12.9 (줄 803) | - | RPC: 나중에 저장한 '신뢰 안 함'이 빈 폴더 신뢰를 끝냄 | D | 신뢰 묶음 | 확인됨(변경기록) |
| 12.9 (줄 804) | - | RPC `get_state`에 `effectiveProjectTrust` | C(추가) | get_state 사용처 src/work.ts:95, src/maintenance.ts:182 | 확인됨(코드), 게이트웨이는 이 필드를 안 읽음 |
| 12.9 (줄 805) | #2049 | 네이티브 웹검색·이미지 생성이 세션 계정으로 인증 | D | provider-port 주변 | 추정 |
| 12.9 (줄 806) | #4540 | 압축 뒤에도 사용자 언어(한국어)로 답함. 압축 항목에 언어 기록 | A, D | compaction-port, compaction-original(압축 항목 형식) | 확인됨(변경기록), 겹침은 추정 |
| 12.9 (줄 807) | #3977 | 모델 전환 시 대상 모델 기준 압축 예비량 적용 | A, D | compaction-long-context | 추정 |
| 12.9 (줄 808) | #5516 | todo 라벨을 사용자 언어로 | D | host/omo-bridge/continuity-control.ts:135(todo 읽기) | 확인됨(코드), 영향 작음 |
| 12.9 (줄 809) | #6243 | monitor rpc 대상 경로 해석 | E | - | 추정: 게이트웨이 미사용 |
| 12.9 (줄 810) | #6753 | hosted loop 훅 예산 | E | - | 추정 |
| 12.9 (줄 811) | #7128 | bash 명령이 세션 spawn 기록 뒤에 시작 | A | agent-isolation(terminal 제한) | 추정 |
| 12.9 (줄 812) | - | 사용자 모델 context 크기 해석 뒤 128k 기본 | D | - | 확인됨(변경기록) |
| 12.9 (줄 813) | #7281 | 중첩 shell의 BASH_ENV 보존 | A | git-guard-env | 추정: 같은 환경 가드 영역 |
| 12.9 (줄 814) | #7285 | 숨은 스킬 경고 문구 | E | - | 추정 |
| 12.9 (줄 815) | #7298 | 네트워크 마운트 확장 소스 재읽기 | E | - | 추정 |
| 12.9 (줄 816) | #7310 | Windows | E | - | 확인됨(Windows) |
| 12.9 (줄 817) | #4053 | Windows taskkill | E | - | 확인됨(Windows) |
| 12.9 (줄 818) | #7329 | 계정 쿨다운 초기화 때 auth.json 먼저 기록 | A | account-hold-recheck, 공유 인증 ~/.omo/agent/auth.json | 추정 |
| 12.9 (줄 819) | #7370 | TUI 종료 때 thinking 변경 보존 | E | - | 확인됨(TUI) |
| 12.9 (줄 820) | #3758 | terminal control socket 경로 | E | - | 추정 |
| 12.9 (줄 821) | #6431 | MCP grant 잠금 | E | - | 추정 |
| 12.9 (줄 822) | #6431 | managed-install 정리 잠금 | E | - | 추정: 게이트웨이는 자기 설치 경로 사용 |
| 12.9 (줄 823) | #8120 | 세션 move import 동시 처리 | E | - | 확인됨(게이트웨이에 move_session 없음) |
| 12.9 (줄 824) | #8120 | 세션 move 심볼릭 링크 | E | - | 확인됨(위와 같음) |
| 12.9 (줄 825) | #5132 | CLAUDE_CODE_SIMPLE 환경에서도 구독 유지 | D | anthropic-subscription | 확인됨(변경기록) |
| 12.9 (줄 826) | #8156 | host session의 detach_connection, deferredReasons | E | - | 확인됨(게이트웨이 src에 detach_connection 없음, 시험 fixture만) |
| 12.9 (줄 827) | #8165 | headless hand 재연결 | E | - | 추정 |
| 12.9 (줄 828) | #8438 | 다른 handle이 쥔 파일로 switch_session 거부 | E | - | 확인됨(switch_session 미사용) |
| 12.9 (줄 829) | #8441 | settings 배열 키가 잘못돼도 시작 안 죽음 | E | - | 추정 |
| 12.9 (줄 830) | #6560 | umask 0002에서 agent dir 권한 | E | - | 추정 |
| 12.9 (줄 831) | #8467 | switch_session 동기 검사 제거 | E | - | 확인됨(미사용) |
| 12.9 (줄 832) | #8472 | 압축 때 언어 기록용 동기 재읽기 제거 | A | compaction-port | 추정 |
| 12.9 (줄 833) | - | hooks.json·settings.jsonc·websearch.json만 있어도 신뢰 질문 | D | 신뢰 묶음 | 확인됨(변경기록) |
| 12.9 (줄 834) | - | 루트 .mcp.json 신뢰 질문(Claude 설정 가져오기 켰을 때) | D | 신뢰 묶음 | 확인됨(변경기록) |
| 12.9 (줄 835) | - | 빈 폴더 신뢰 세션은 나중에 생긴 프로젝트 훅·설정·MCP를 안 씀 | D | 신뢰 묶음 | 확인됨(변경기록) |
| 12.9 (줄 836) | - | 턴 중 신뢰 철회 즉시 반영 | D | 신뢰 묶음 | 확인됨(변경기록) |
| 12.9 (줄 837) | - | 신뢰 저장소를 못 읽으면 신뢰 안 함 | D | 신뢰 묶음 | 확인됨(변경기록) |
| 12.9 (줄 838) | - | 신뢰 안 된 프로젝트 MCP에 요청 안 보냄 | D | 신뢰 묶음 | 확인됨(변경기록) |
| 12.9 (줄 839) | - | 신뢰 안 된 폴더 프로젝트 훅 실행 안 함 | D | 신뢰 묶음 | 확인됨(변경기록) |
| 12.9 (줄 840) | - | 프로젝트 websearch.json은 신뢰 뒤에만 | D | 신뢰 묶음 | 확인됨(변경기록) |
| 12.9 (줄 841) | - | 웹검색 전 신뢰 다시 읽기 | D | 신뢰 묶음 | 확인됨(변경기록) |
| 12.8 (줄 851) | - | `release_session { expectSessionId }`, `session_mismatch` | C(추가) | test/contract/housekeeping.contract.test.ts:464(시험만) | 확인됨(코드) |
| 12.8 (줄 852) | - | `move_session { op: "ownership" }` | E | - | 확인됨(미사용) |
| 12.8 (줄 853) | #7264 | 세션 헤더에 `engineVersion`(같은 판 881에서 되돌림, 869에서 다시 넣음) | C(추가) | 세션 파일 형식. src/version.ts:43은 protocol info의 engineVersion만 읽음 | 확인됨(코드·변경기록) |
| 12.8 (줄 854) | #8149 | RPC 권한 질문에 `permissionRequest` 구조 | A, C(추가) | rpc-port(권한 카드), host/omo-bridge/task-control.ts:234 | 추정: 카드가 제목 문장을 해석하지 않아도 됨 |
| 12.8 (줄 855) | #8222 | set_model/set_thinking_level 필드 규칙 `rule_data` | E | - | 추정 |
| 12.8 (줄 856) | #8232 | 공급자 무응답 60초면 재시도(`transportSilenceTimeoutMs`), RPC `provider_wait` | D, C(추가) | provider-failover | 확인됨(변경기록 기본 60000), 게이트웨이는 provider_wait 모름(확인됨) |
| 12.8 (줄 857) | #8243 | 계정 요약 `lastSuccessAt`, `soonestUnblockAt` | C(추가) | src/accounts/service.ts:704(get_provider_accounts) | 확인됨(코드) |
| 12.8 (줄 858) | #4990 | `UserFacingError`, RPC `extension_error.notice` | C(추가) | 게이트웨이 확장 host/omo-bridge/* | 추정 |
| 12.8 (줄 859) | #6765 | 확장이 `pi.placement` 읽음 | C(추가) | 확장 로딩 | 추정: fused 실행이라 영향 없음 |
| 12.8 (줄 860) | #8288 | move_session prepare | E | - | 확인됨(미사용) |
| 12.8 (줄 861) | #8286 | 모든 Anthropic/Cursor 계정 막힘 때 `lastProviderDiagnostic`에 계정별 이유 | A, D | account-hold-recheck, gateway-port 패치의 lastProviderDiagnostic 영역 | 추정 |
| 12.8 (줄 862) | #8297 | 실행 범위별 terminal 묶음, teardown이 시작 중 spawn을 기다림 | A | agent-isolation(terminal·monitor 소유) | 추정 |
| 12.8 (줄 863) | #8303 | `ui_request_settled.answeredBy` | C(추가) | host/omo-bridge/bridge.ts:389 | 확인됨(코드) |
| 12.8 (줄 864) | #8304 | hand 쪽 대화상자를 ui-dialog 평면으로 | E | - | 추정: hand 미사용 |
| 12.8 (줄 865) | #8306 | `set_client_info { client_id }`, `unload_session { dryRun }` | C(추가) | src/omo/client.ts:197 | 확인됨(코드) |
| 12.8 (줄 866) | #8310 | MCP 서버 상태 알림 | E | - | 추정 |
| 12.8 (줄 867) | #4286 | `session_lifecycle` 이벤트 타입, `observedAt` | C(추가) | src/hub.ts:3951 | 확인됨(코드) |
| 12.8 (줄 868) | #5638 | TUI 'Answered on <device>' | E | - | 확인됨(TUI) |
| 12.8 (줄 869) | #6626 | 세션 헤더 `engineVersion` 다시 넣음 | C(추가) | 세션 파일 형식(thread schema) | 확인됨(변경기록) |
| 12.8 (줄 873) | #5098 | Anthropic 구독 cold seed를 원래 턴 구조로 재생 | D | provider-port 주변 | 확인됨(변경기록, 끄기 설정 있음) |
| 12.8 (줄 874) | #5540 | spawn-env 가드 범위 확대 | A | git-guard-env | 추정 |
| 12.8 (줄 875) | #6197 | 같은 대상 AGENTS.md 심볼릭 링크는 한 번만 | D | - | 추정: 영향 작음 |
| 12.8 (줄 876) | - | index compaction 정렬 최적화 | E | - | 추정 |
| 12.8 (줄 877) | #4621 | TTSR 끄기 문서 | E | - | 확인됨(문서) |
| 12.8 (줄 878) | #8127 | move_session 내부 구조 | E | - | 확인됨(동작 같음) |
| 12.8 (줄 879) | #8164 | 계정 선택 순서 규칙 변경 | D, A | provider-failover, account-hold-recheck | 추정 |
| 12.8 (줄 880) | #8221 | `observe: true`가 모든 읽기에 적용 | C | host/omo-bridge/bridge.ts:211(dialog_observer) | 추정 |
| 12.8 (줄 881) | #8230 | #4080, #7245, #7264, #5521, #7294 되돌림(뒤에 일부 다시 넣음) | A | git-guard-env(#5521), settle-order(#4080) | 확인됨(변경기록). #5521은 이 구간에서 다시 안 들어옴 |
| 12.8 (줄 882) | #3159 | 작은 창에서 첫 프롬프트를 보내기 전 압축·거부 | D, A | compaction-recovery | 추정 |
| 12.8 (줄 883) | #6765 | `loadExtensions` 옵션 side→placement, 모르는 키 거부 | C | 확장 로딩 | 확인됨(게이트웨이 src에 loadExtensions 없음) |
| 12.8 (줄 884) | #8295 | GPT 프롬프트 프리셋 문구 | D | - | 확인됨(변경기록) |
| 12.8 (줄 885) | #8334 | 신뢰 결정 없으면 신뢰 안 함. omo가 task 하위 작업에 결정 전달 | D, C | 신뢰 묶음, task 하위 작업 | 확인됨(변경기록) |
| 12.8 (줄 886) | #8433 | 신뢰 안 된 프로젝트에서도 글만 있는 스킬은 로드 | D | agent-isolation-t05(스킬) | 추정 |
| 12.8 (줄 890) | #3522 | print 모드 프롬프트 없음 | E | - | 확인됨(print 모드) |
| 12.8 (줄 891) | #3798 | Anthropic 구독 응답 재시작 순서 오류 수정 | D | provider-port | 추정 |
| 12.8 (줄 892) | #4055 | goal monitor 대기 깨움 | E | - | 추정: 등록 에이전트는 goal 제한(agent-isolation) |
| 12.8 (줄 893) | #4045 | 대기 입력 저장 실패 복구 | A | rpc-port(입력 수신) | 추정 |
| 12.8 (줄 894) | #4394 | 중첩 tool-call id 고유 | E | - | 추정 |
| 12.8 (줄 895) | #4538 | repetitive-turns 규칙 완화 | D | - | 확인됨(변경기록) |
| 12.8 (줄 896) | #4943 | 스킬 파일 오류 구분 | E | - | 추정 |
| 12.8 (줄 897) | #5013 | Anthropic 구독 실패 시 다른 계정 하나까지만 | D, A | provider-failover | 확인됨(변경기록), 겹침 추정 |
| 12.8 (줄 898) | #5176 | goal 무진행 8회면 멈춤 | D | - | 확인됨(변경기록) |
| 12.8 (줄 899) | #5521 | shell에 세션 환경만 전달(881에서 되돌림) | A | git-guard-env | 확인됨(되돌림) |
| 12.8 (줄 900) | #3404 | moved-path 가드가 URL을 경로로 안 봄 | E | - | 추정 |
| 12.8 (줄 901) | - | 경로 정규화 비동기 fallback | E | - | 추정 |
| 12.8 (줄 902) | - | Windows 네트워크 경로 | E | - | 확인됨(Windows) |
| 12.8 (줄 903) | #5565 | compaction.enabled false여도 확장 압축이면 재개 | A | compaction-port | 추정 |
| 12.8 (줄 904) | #5575 | collapse-repetition 오탐 수정 | D | - | 확인됨(변경기록) |
| 12.8 (줄 905) | #5690 | 끝난 task 하위 작업이 Claude 프로세스를 놓되 resume 연결 유지 | D | task 하위 작업 | 확인됨(변경기록) |
| 12.8 (줄 906) | #6063 | stream-rule 기록 상세 | E | - | 추정 |
| 12.8 (줄 907) | #6217 | move copy id 검사 | E | - | 확인됨(미사용) |
| 12.8 (줄 908) | #6330 | Anthropic retry-after 준수 | D | provider-failover | 추정 |
| 12.8 (줄 909) | #6348 | 확장 압축 뒤 이어지는 실행을 running으로 보고 | A, C | compaction-port, src/work.ts:72(상태 판단) | 추정 |
| 12.8 (줄 910) | #6410 | client id 있는 대기 입력의 동기 dequeue/edit는 `conflict` | A, C | rpc-port(clientInputId), src/work.ts:1131, src/hub.ts:2487(resume_queued_input) | 확인됨(게이트웨이는 dequeue/edit 안 씀), 영향 작음 추정 |
| 12.8 (줄 911) | #6477 | auto-reap 알림 | E | - | 추정 |
| 12.8 (줄 912) | #6501 | 시험 코드 | E | - | 확인됨(시험) |
| 12.8 (줄 913) | - | release_session이 봉인한 새 세션 파일·`session_id` 응답 | C | test/contract/housekeeping.contract.test.ts:464 | 확인됨(시험만) |
| 12.8 (줄 914) | - | move finish `held_this_move` | E | - | 확인됨(미사용) |
| 12.8 (줄 915) | #7091 | models discover 안내 | E | - | 추정 |
| 12.8 (줄 916) | #7211 | 심볼릭 링크 폴더 열기 warm 대기 | E | - | 추정 |
| 12.8 (줄 917) | #7215 | models.json 사용자 모델 호환 플래그 | E | - | 추정 |
| 12.8 (줄 918) | #7217 | monitor 나이 표시 | E | - | 확인됨(TUI) |
| 12.8 (줄 919) | #7222 | 중단 실패한 백그라운드 작업 유지 | E | - | 추정 |
| 12.8 (줄 920) | #7223 | 턴 종료 liveness 보고가 Stop을 구분 | C | src/work.ts:72, src/housekeeping/reconcile/stall.ts(lifecycle 읽기) | 추정 |
| 12.8 (줄 921) | #7228 | presenter frame 표시 조건 | E | - | 추정 |
| 12.8 (줄 922) | #7240 | monitor 요약 길이 | E | - | 추정 |
| 12.8 (줄 923) | #7245 | 첫 메시지 저장(881에서 되돌림, 1036에서 다시) | E | - | 확인됨(변경기록) |
| 12.8 (줄 924) | #7261 | 확장 폴더의 .mjs/.mts 로드 | C(추가) | 확장 로딩 | 추정: 게이트웨이 확장은 .ts |
| 12.8 (줄 925) | #7265 | job widget | E | - | 확인됨(UI) |
| 12.8 (줄 926) | #7288 | bash_output 필터 문구 | E | - | 추정 |
| 12.8 (줄 927) | #7289 | goal fallback outage | D | - | 추정 |
| 12.8 (줄 928) | #7292 | 비용 표시 | E | - | 확인됨(UI) |
| 12.8 (줄 929) | #7294 | Bash 시간 한도 문구(881에서 되돌림, 1034에서 다시) | D | - | 확인됨(변경기록) |
| 12.8 (줄 930) | #7311 | eval 커널이 자기 세션의 kill-guard 사용 | A | agent-isolation(eval 제한) | 추정 |
| 12.8 (줄 931) | #7314 | 문서 | E | - | 확인됨(문서) |
| 12.8 (줄 932) | #7322 | UI 없을 때 권한 거부를 시스템 거부로 | D | agent-tool-authority | 추정 |
| 12.8 (줄 933) | #7326 | --print-prompt-sizes | E | - | 확인됨(CLI) |
| 12.8 (줄 934) | #7327 | moved 세션 확장 상태 | E | - | 확인됨(미사용) |
| 12.8 (줄 935) | #6132 | Windows | E | - | 확인됨(Windows) |
| 12.8 (줄 936) | #7336 | temp 파일 스킬 판정 | E | - | 추정 |
| 12.8 (줄 937) | #7337 | web_search 동시 제한 | D | - | 확인됨(변경기록) |
| 12.8 (줄 938) | #7345 | `show_html_page`는 `inline_html` 능력이 있을 때만 '화면에 보여줌'이라고 말함 | C, D | src/work.ts:960, src/hub.ts:4980(promptSurface app), src/omo/client.ts:197(capabilities에 inline_html 없음) | 확인됨(코드) |
| 12.8 (줄 939) | #7346 | TUI 확장 중단 | E | - | 확인됨(TUI) |
| 12.8 (줄 940) | #7349 | schedule 전달 | E | - | 추정: 게이트웨이는 자체 예약 사용 |
| 12.8 (줄 941) | #3765 | Windows | E | - | 확인됨(Windows) |
| 12.8 (줄 942) | #7360 | 복구 스트림 실패로 fallback 모델 전환 안 함 | D, A | provider-failover | 확인됨(변경기록) |
| 12.8 (줄 943) | #7495 | 턴 뒤 자동 압축 keepRecent 0 재시도, 실패를 `compaction_end`에 표시 | A, C | compaction-recovery, compaction-idle 패치, src/work-watch.ts:653, src/hub.ts:4097 | 확인됨(코드 사용처), 겹침 추정 |
| 12.8 (줄 944) | #8115 | 모든 계정이 1시간 넘게 막혔으면 바로 거부 | A, D | account-hold-recheck | 추정 |
| 12.8 (줄 945) | #8116 | persistent monitor만 있으면 unload 허용 | E | - | 확인됨(게이트웨이 src에 unload_session 없음) |
| 12.8 (줄 946) | #8117 | kill guard bash_input 로케일 | E | - | 추정 |
| 12.8 (줄 947) | #5096 | hooks-state.json 없을 때 잠금 폴더 반복 생성 제거 | D | - | 확인됨(변경기록). 파일 감시 이벤트 감소(fseventsd 부하에 좋음, 추정) |
| 12.8 (줄 948) | #8130 | 다중 세션 generate_image | E | - | 추정 |
| 12.8 (줄 949) | #8135 | Claude 구독에 ANTHROPIC_* 환경 안 넘김 | D | - | 확인됨(변경기록) |
| 12.8 (줄 950) | #8137 | control endpoint moved 세션 | E | - | 확인됨(미사용) |
| 12.8 (줄 951) | #8144 | probe lease 정리 | D | - | 추정 |
| 12.8 (줄 952) | #8147 | job widget | E | - | 확인됨(UI) |
| 12.8 (줄 953) | #8148 | /model 네트워크 목록 | E | - | 확인됨(TUI) |
| 12.8 (줄 954) | #6183 | --continue | E | - | 확인됨(CLI) |
| 12.8 (줄 955) | #8153 | 로컬 세션 파일 오류를 공급자 오류로 오인 안 함 | A, D | compaction-recovery, provider-failover | 추정 |
| 12.8 (줄 956) | #8155 | 중단된 세션 열 때 경고 정리, 조용히 보류 | A | restart-contract(재시작 뒤 주차 막기) | 추정 |
| 12.8 (줄 957) | #8157 | 겹친 reload, 다시 보낸 attach가 promptSurface 복구 | A, C | rpc-port, promptSurface app(src/work.ts:960) | 추정 |
| 12.8 (줄 958) | #8164 | 계정 목록 표시 | E | - | 추정 |
| 12.8 (줄 959) | #8166 | warm start 해시 생략 | E | - | 추정 |
| 12.8 (줄 960) | #8200 | Mistral | E | - | 확인됨(공급자) |
| 12.8 (줄 961) | #8201 | 중첩 RPC host가 부모 SENPI_RPC_HOST_WATCH_* 안 가져감 | E | - | 추정 |
| 12.8 (줄 962) | #8203 | drain 중 `host_superseded` | E | - | 확인됨(게이트웨이 src에 없음) |
| 12.8 (줄 963) | #8206 | resumeMode off면 Claude 프로세스 바로 닫음 | D | - | 추정 |
| 12.8 (줄 964) | #8210 | ws 8.23.1 보안 갱신 | E | - | 확인됨(의존성) |
| 12.8 (줄 965) | #6246 | 시험 설정 보호 | E | - | 확인됨(시험) |
| 12.8 (줄 966) | #8215 | presenter authority | E | - | 추정 |
| 12.8 (줄 967) | #8216 | sealed 세션 입력 거부 | E | - | 확인됨(move 미사용) |
| 12.8 (줄 968) | #8220 | response_unwritable 처리 | E | - | 추정 |
| 12.8 (줄 969) | #8224 | 시험 안정화 | E | - | 확인됨(시험) |
| 12.8 (줄 970) | #8225 | endpoint_occupied에 pid 표시 | E | - | 추정: 오류 문구만 |
| 12.8 (줄 971) | #8229 | 막는 질문이 열려 있을 때 prompt/steer가 그 질문의 답이 됨(`resolvedBy: typed_message`) | C, D, A | rpc-port(질문 카드), required-question-safe-point. 게이트웨이 steer: src/work.ts:875, src/hub.ts:3501 | 확인됨(docs/rpc.md 9502-9506, 코드) |
| 12.8 (줄 972) | #8236 | 스키마 거부 문구 64자, secret 응답 표시 | E | - | 추정 |
| 12.8 (줄 973) | #8238 | kill-guard shim 복구 | E | - | 추정 |
| 12.8 (줄 974) | #8239 | select/confirm/input/editor 프레임에 `raisedBy` | C(추가) | host/omo-bridge/bridge.ts:286(버그 453 대화상자 중계) | 확인됨(코드) |
| 12.8 (줄 975) | #8240 | 중단과 세션 move | E | - | 확인됨(미사용) |
| 12.8 (줄 976) | #8244 | 입력이 들어가는 중 온 follow-up을 held_draft 대신 queued | C | src/work.ts:875(steer) | 추정 |
| 12.8 (줄 977) | #619 | WSL 붙여넣기 | E | - | 확인됨(WSL) |
| 12.8 (줄 978) | #4054 | raw subscriber가 잡은 실행 정리 다시 넣음 | A | settle-order(agent_settled 순서), host/omo-bridge/turn-stats.ts:107 | 추정 |
| 12.8 (줄 979) | #1976 | Claude 구독 연속성 알림 원인 표시 | D | - | 확인됨(변경기록) |
| 12.8 (줄 980) | #8250 | 공유 host 이벤트 루프 5초 멈춤에도 worker 격리 안 함(120초 한도) | B | 게이트웨이 버그 445(이벤트 루프 멈춤) 계열 | 추정 |
| 12.8 (줄 981) | #3159 | 새 세션·압축 뒤 추정치에 시스템 프롬프트·도구 포함 | D | compaction-recovery | 확인됨(변경기록) |
| 12.8 (줄 982) | #8257 | TTSR 우선순위 | D | - | 추정 |
| 12.8 (줄 983) | - | MCP 문서 | E | - | 확인됨(문서) |
| 12.8 (줄 984) | #3491 | open_session이 id 미기록 세션이면 재시도 가능한 `session_path_in_use { reason: open_in_progress, retry_after_ms }` | C | src/omo/generations.ts:95, src/omo/client.ts:61 | 확인됨(코드가 같은 코드와 retry_after_ms 처리). 호환 추정 |
| 12.8 (줄 985) | #8267 | usage 폴링 FIFO, 공유 usage 캐시 pending 표시 | C | src/usage 계열(버그 433 usage) | 추정 |
| 12.8 (줄 986) | #8268 | interrupt background stop 중복 보고 수정 | A | agent-isolation-t13·t18 | 추정 |
| 12.8 (줄 987) | #8269 | delegated 연결 secret 답 | E | - | 추정 |
| 12.8 (줄 988) | #8270 | move import 잠금 | E | - | 확인됨(미사용) |
| 12.8 (줄 989) | #8271 | 프로젝트 스킬 파일 오류 문구 | E | - | 추정 |
| 12.8 (줄 990) | #3680 | 세션 move 검사 | E | - | 확인됨(미사용) |
| 12.8 (줄 991) | #8273 | 실험 서버 소켓 경로 | E | - | 추정 |
| 12.8 (줄 992) | #8275 | CJK(한국어) 압축 요약 크기를 미리 계산 | D, A | compaction-long-context | 확인됨(변경기록) |
| 12.8 (줄 993) | #8276 | ChatGPT 한도 조기 초기화 반영 | D | - | 추정: GPT 구독 경로는 해지 메모가 있음 |
| 12.8 (줄 994) | #6535 | `get_state.pendingDialogs`에 이전 연결의 열린 대화상자 포함 | B | 버그 453 처리 host/omo-bridge/bridge.ts:286, 404 | 추정: 일부 흡수 후보 |
| 12.8 (줄 995) | #8278 | 도구 autoApproveAsk가 사용자 ask 규칙을 못 덮음 | A, D | agent-tool-authority | 추정 |
| 12.8 (줄 996) | #4532 | host ensure presenterEnrollment | E | - | 추정 |
| 12.8 (줄 997) | #4990 | 확장 실패 시 짧은 알림, 스택은 debug log | D | 게이트웨이 확장 오류 로그 | 추정 |
| 12.8 (줄 998) | #8284 | move export 문구 | E | - | 확인됨(미사용) |
| 12.8 (줄 999) | #4324 | remoteOrigin 연결 거부 타입 | E | - | 확인됨(게이트웨이는 remoteOrigin 안 씀) |
| 12.8 (줄 1000) | #6425 | TUI 대기 입력 표시 | E | - | 확인됨(TUI) |
| 12.8 (줄 1001) | #8298 | device-proxy | E | - | 추정 |
| 12.8 (줄 1002) | #8299 | webfetch app shell 판정 | D | - | 추정 |
| 12.8 (줄 1003) | #4170 | RPC host FIFO 거부 이유 출력 | E | - | 추정 |
| 12.8 (줄 1004) | #8301 | move가 돌려준 대기 입력 | E | - | 확인됨(미사용) |
| 12.8 (줄 1005) | #3785 | 비동기 질문 답이 먼저 쌓인 메시지보다 앞섬 | D, A | rpc-port(질문 카드) | 추정 |
| 12.8 (줄 1006) | #8305 | 압축이 첫 사용자 메시지를 그대로 한 번 유지(task 하위 작업 지시 보존) | A, B | compaction-original(원래 입력 보호) | 확인됨(변경기록), 흡수 여부 추정 |
| 12.8 (줄 1007) | #8312 | --hand 장치 인증 | E | - | 추정 |
| 12.8 (줄 1008) | #8314 | OpenAI 원격 압축도 첫 메시지 유지 | A | compaction-port, compaction-original | 추정 |
| 12.8 (줄 1009) | #5470 | 확장의 custody 기록이 실행의 끝 `done` lifecycle 기록보다 먼저 쓰임 | A, C | review-policy(omo-task.js 끝 읽기, 버그 627) | 추정 |
| 12.8 (줄 1010) | #8319 | 사용자 ask 규칙은 항상 질문 | D, A | agent-tool-authority | 추정 |
| 12.8 (줄 1011) | #8327 | 명시적 context overflow 복구 | A, B | compaction-recovery | 추정 |
| 12.8 (줄 1012) | #8326 | MCP presenter 기록 거부 | E | - | 추정 |
| 12.8 (줄 1013) | #4139 | host daemon 포인터 복구 | A | restart-contract(host-gc 영역) | 추정 |
| 12.8 (줄 1014) | #4788 | 확장 owner gate 정리 | E | - | 추정 |
| 12.8 (줄 1015) | #4171 | 관찰 연결도 get_model_thinking_level 읽기 | E | - | 확인됨(게이트웨이는 set_thinking_level만, src/hub.ts:5086) |
| 12.8 (줄 1016) | #8334 | 신뢰 안 된 프로젝트의 permissionPreset 무시 | D | 신뢰 묶음. 게이트웨이는 open_session으로 preset 전달(src/work.ts:960) | 확인됨(코드), 게이트웨이 영향 없음 추정 |
| 12.8 (줄 1017) | #3580 | goal 무진행 판정 완화 | D | - | 추정 |
| 12.8 (줄 1018) | #8336 | 로그인 product 이름 유지, mini worker 장치 id | A | rpc-login | 추정 |
| 12.8 (줄 1019) | #4263 | 클립보드 | E | - | 확인됨(TUI) |
| 12.8 (줄 1020) | #8337 | MCP form 답 크기 | E | - | 추정 |
| 12.8 (줄 1021) | #8342 | handover 대기 중 `handover_pending` 거부 | E | - | 확인됨(게이트웨이 src에 없음) |
| 12.8 (줄 1022) | #3840 | Bedrock·Vertex 압축 인증 | E | - | 확인됨(미사용 공급자) |
| 12.8 (줄 1023) | #8346 | gpt-account try 시간 한도 | E | - | 추정 |
| 12.8 (줄 1024) | #3928 | 이미 연결된 Claude 계정 추가 거부 | E | - | 추정 |
| 12.8 (줄 1025) | #3499 | TUI 자격 알림 | E | - | 확인됨(TUI) |
| 12.8 (줄 1026) | #8356 | `host handoff --when idle`이 후계 host를 바로 띄움 | A | restart-contract, 게이트웨이 업데이트 넘김 | 추정 |
| 12.8 (줄 1027) | #8357 | TTSR 판정 | D | - | 추정 |
| 12.8 (줄 1028) | #8358 | TUI 압축 일시정지 표시 | E | - | 확인됨(TUI) |
| 12.8 (줄 1029) | #8359 | MCP tasks 폴링 | E | - | 추정 |
| 12.8 (줄 1030) | #3159 | 비활성 도구 스키마도 추정치에 포함 | D | compaction-recovery | 확인됨(변경기록) |
| 12.8 (줄 1031) | #8366 | webfetch 시간 한도 | E | - | 추정 |
| 12.8 (줄 1032) | #8371 | runtimeBuildId 캐시가 ctime도 봄 | A | compile-cache-env | 추정 |
| 12.8 (줄 1033) | #3680 | 세션 move | E | - | 확인됨(미사용) |
| 12.8 (줄 1034) | #5345 | Bash 1800초 기본 안내 다시 넣음 | D | - | 확인됨(변경기록) |
| 12.8 (줄 1035) | #4376 | MCP task 표시, rpc 문서 | E | - | 추정 |
| 12.8 (줄 1036) | #3904 | 첫 메시지 저장 다시 넣음(루프 안 막음) | E | - | 추정 |
| 12.8 (줄 1037) | #4577 | 게이트웨이형 공급자 한 경로의 billing 오류가 전체를 막지 않음 | A | provider-failover(크레딧 분리) | 추정 |
| 12.8 (줄 1038) | #8386 | ChatGPT 계정 처리 | D | - | 추정 |
| 12.8 (줄 1039) | #3499 | 자격 알림 기록 | E | - | 추정 |
| 12.8 (줄 1040) | #8168 | 하위 작업 기록을 task 폴더별 캐시 인덱스로 공유 | C | task_output·task_send 읽기 host/omo-bridge/continuity-control.ts:260(E6) | 추정 |
| 12.8 (줄 1041) | #8390 | ChatGPT 계정 로그아웃 | D | - | 추정 |
| 12.8 (줄 1042) | #8168 | 다중 세션 host 메모리 정리 조건 | D | - | 확인됨(변경기록) |
| 12.8 (줄 1043) | #8168 | 압축 전 항목을 메모리에서 빼고 필요할 때 파일에서 읽음 | C | get_entries: src/work.ts:1042, src/hub.ts:4793 | 추정 |
| 12.8 (줄 1044) | #8401 | 최상위 retry 설정 경고 | E | - | 추정 |
| 12.8 (줄 1045) | #8407 | TTSR box 문자 | D | - | 추정 |
| 12.8 (줄 1046) | #8410 | models.json 호환 플래그 상속 제한 | E | - | 추정 |
| 12.8 (줄 1047) | #8412 | `session-lifecycle` 기록의 `waitingOn.background`를 32개로 자르고 `backgroundOmitted`로 셈 | C | src/work.ts:74-77(liveWaits), src/engine/provider-retry.ts:30 | 확인됨(코드가 background 목록만 봄) |
| 12.8 (줄 1048) | #8415 | 첫 메시지가 안 들어가는 작은 모델로 전환은 바로 거부 | D, C | 모델 전환(set_model 경로) | 추정 |
| 12.8 (줄 1049) | #8416 | fallback 전환 때 숨은 `model_switch` custom_message를 세션 파일에 기록 | C, D | get_entries로 받는 custom_message: src/hub.ts:5465, src/store.ts:3217 | 추정: 게이트웨이는 zgw.work_update만 골라 읽음 |
| 12.8 (줄 1050) | #8419 | 같거나 큰 창으로의 fallback은 첫 메시지 때문에 거부 안 함 | D | - | 확인됨(변경기록) |
| 12.8 (줄 1051) | #8161 | terminal secret 질문 | E | - | 추정 |
| 12.8 (줄 1052) | #8433 | 신뢰된 프로젝트 훅이 hand에서 다시 실행 | E | - | 추정: hand 미사용 |
| 12.8 (줄 1053) | #8433 | 신뢰 안 돼 건너뛴 훅 경고 | D | 신뢰 묶음 | 확인됨(변경기록) |
| 12.8 (줄 1054) | #8433 | 신뢰 읽기 동기 파일 검사 제거 | E | - | 추정 |
| 12.8 (줄 1055) | #8433 | 신뢰 안 된 프로젝트 스킬이 MCP 서버를 못 띄움 | D | 신뢰 묶음 | 확인됨(변경기록) |
| 12.6 (줄 1065) | #8073 | 세션 기록에 느린 훅 5개 | E | - | 추정 |
| 12.6 (줄 1066) | #8084 | 도구 훅이 대상 이름을 선언 가능 | C(추가) | host/omo-bridge/agent-control.ts:1379, task-control.ts:215(tool_call 훅) | 확인됨(코드), 선택 기능 |
| 12.6 (줄 1070) | #8078 | `resolveToCwd` export | E | - | 추정 |
| 12.6 (줄 1071) | #8087 | 내장 훅 5개가 자기 도구에서만 실행 | A | agent-isolation(도구 제한 훅) | 추정 |
| 12.6 (줄 1072) | #8110 | 훅 설정·신뢰를 턴당 한 번 캐시 | E | - | 추정 |
| 12.6 (줄 1076) | #7072 | html-render 페이지 결과 | E | - | 추정 |
| 12.6 (줄 1077) | #7225 | 컴파일 바이너리 스킬 파일 | E | - | 확인됨(바이너리 배포) |
| 12.6 (줄 1078) | #6107 | 구독 스킬 카탈로그 위치 | A | agent-isolation-t05(스킬) | 추정 |
| 12.6 (줄 1079) | #7227 | 출력 없는 bash 결과 | E | - | 추정 |
| 12.6 (줄 1080) | #6644 | /logout 옛 공급자 id | E | - | 추정 |
| 12.6 (줄 1081) | #6860 | Windows | E | - | 확인됨(Windows) |
| 12.6 (줄 1082) | #7351 | TUI 질문 줄바꿈 | E | - | 확인됨(TUI) |
| 12.6 (줄 1083) | #7356 | GPT 전환 때 edit/write 유지·복원 | A | agent-tool-authority | 추정 |
| 12.6 (줄 1084) | #7359 | webfetch 실패를 실패로 보고 | D | - | 확인됨(변경기록) |
| 12.6 (줄 1085) | #3839 | 세션 재개 때 선택 모델의 thinking level 복원 | A, D | thinking-scope, src/hub.ts:5086(버그 631·412 복원) | 확인됨(코드 위치), 상호작용 추정 |
| 12.6 (줄 1086) | #8086 | eval이 부른 도구 단계 기록 | E | - | 추정 |
| 12.6 (줄 1087) | #8093 | claude.ai 커넥터 기본 끔, Prompt too long→context_limit, 고정 부담 초과면 재시도 0 | D, A | provider-failover, compaction-recovery | 확인됨(변경기록) |
| 12.6 (줄 1088) | #8095 | reload 실패 때도 `session_start { reason: reload }` | C | host/omo-bridge/task-control.ts:199(session_start) | 확인됨(코드), 영향 추정 |
| 12.6 (줄 1089) | #8097 | 세션·다중 세션 host가 모델 목록을 배경에서 갱신 | D | 모델 목록(src/accounts/service.ts:456) | 추정 |
| 12.6 (줄 1090) | #8098 | 캐시 원격 모델 유지 | D | 모델 목록 | 추정 |
| 12.6 (줄 1091) | #8100 | retire 세션을 dormant 행으로 안 보임, handover-parked 기록 삭제 | A, C | restart-contract, list_sessions: src/work.ts:503, src/hub.ts:2661 | 추정 |
| 12.6 (줄 1092) | #8102 | 읽지 못한 handover-parked 파일이 list_sessions를 안 깨뜨림 | A, C | restart-contract, src/omo/generations.ts:322 | 추정 |
| 12.6 (줄 1093) | #2955 | main 임베드 출력 복원 | E | - | 추정 |
| 12.6 (줄 1094) | #8141 | Claude 로그인 URL, Agent SDK 0.3.337 | A, D | rpc-login | 추정 |
| 12.6 (줄 1095) | #8185 | resident lane에서 도구 실행 중 메시지를 사용자 것으로 표시 | D | - | 확인됨(변경기록) |
| 12.6 (줄 1096) | #8194 | 연결된 Claude 계정의 만료 로그인 갱신(Keychain 45초) | D, C | 공유 인증 ~/.omo/agent | 추정 |
| 12.6 (줄 1097) | #8196 | 갱신 잠금 넘김 시 즉시 중단 | D | - | 추정 |
