# omo-ai CHANGELOG 검토: Unreleased ~ 5.1.130

- 범위: ~/Documents/zigmini-output/tmp/engine-c1c1b1b8/p152/node_modules/omo-ai/plugin/CHANGELOG.md 8~292행 (Unreleased, 5.1.152, 5.1.149, 5.1.148, 5.1.145, 5.1.144, 5.1.142, 5.1.140, 5.1.139, 5.1.135, 5.1.132, 5.1.131, 5.1.130).
- Unreleased는 비어 있습니다.
- 비교 대상: 순정 5.1.79(p79)와 5.1.152(p152)의 omo-task.js, omo-thread-client.js, omo.js 문자열 수.
- 읽기만 했습니다. 엔진·모델은 띄우지 않았습니다.

## 요약

- 항목 131개. 첫 분류 기준 수: A 17, B 0, C 13, D 25, E 76. (A·D처럼 둘을 적은 행은 앞 글자로 셌습니다.)
- 큰 위험 1: 5.1.135 #16510. thread 도구 오류 이름이 host_unavailable에서 device_unavailable로 바뀌고 별칭이 없습니다. 계약 시험 test/contract/agent-thread-ownership.contract.test.ts:276 이 host_unavailable을 기대합니다(확인됨). t16 패치가 고친 omo-thread-client.js 도 크게 바뀌었습니다(host_unavailable 57개 → 4개, 확인됨). t16 재이식이 필요합니다.
- 큰 위험 2: thread 도구가 많이 바뀜(thread_restart 추가, thread_rename move_alias, thread_read 연결 교체, 목록의 주차 구분, idempotency_key 영수증). t16 격리 패치의 AGENT_THREAD_TARGETS 목록에 thread_restart가 없습니다(확인됨). 등록 에이전트가 새 도구를 쓸 수 있는지는 추정이라 재이식 때 확인해야 합니다.
- 큰 위험 3: 위임 작업 fallback·모델 기본값 변화(#11356 지정 사슬만 따라감, #16829 visual-engineering 사슬 변경, #12182 reasoning 유지, #16905, #16734)와 메모리 실행 방식 변화(#16910 fork 폐지, #17074). omo-task.js 패치(review-policy, t14/t15/t18/t19, git-master-original)와 memory-receipts(omo.js) 재이식 범위가 넓습니다.
- senpi 묶음 갱신 행(#17109, #17067, #17031, #17022, #17014, #16995, #16958, #16933, #16871)은 C로 두고 세부는 senpi 구간 검토에 맡깁니다.

## 627/629/633/E1~E10 관련

| 항목 | 이 구간 변경 | 판정 | 근거 |
|---|---|---|---|
| 627 기록 끝 거꾸로 읽기 | 이 구간 CHANGELOG에는 관련 항목 없음 | 5.1.152에 건너뛸 종류 목록이 있음 | 확인됨: p152 omo-task.js에 "session-lifecycle","work-custody","child-lifecycle" 목록(p79에는 0개). 들어온 버전(5.1.91)은 이 구간 밖 |
| 629 세션 닫을 때 rpc_detached 넘김 | 직접 항목 없음. senpi #16995(부모가 하위 세션 신원 확인 뒤 연결, 끝난 이전 세션 경로 잊음)가 같은 영역 | 확인 필요 | 추정: senpi 구간과 탐침으로 재확인. rpc_detached 문자열 37개 → 38개(확인됨) |
| 633 settleLaunchesForShutdown | 직접 항목 없음 | 그대로 | 확인됨: p79·p152 모두 `manager.settleLaunchesForShutdown?.(5e3)` 호출 |
| E1 task_send all_scope | 이 구간 CHANGELOG에는 없음 | 거절 모양이 바뀜 | 확인됨: p79의 "pass all_scope to send across sessions"(scope_denied 거절) 문구가 p152에 없음. 도구 설명이 "refused unless" → "not found unless you pass all_scope"로 바뀜. scope_denied 문자열 15개 → 5개. 게이트웨이는 늘 all_scope: true를 보냄(host/omo-bridge/continuity-control.ts:352)이라 동작 영향은 작음(추정). engine-behavior.md E1 표의 거절 기대값은 낡음 |
| E2 rpc_detached 재연결 | 직접 항목 없음 | 탐침 재확인 | 확인됨: reconcile_reattached 문자열 p79·p152 모두 2개 |
| E3 in-process 하위 작업 | 직접 항목 없음 | 변화 없음(추정) | - |
| E4 not_continuable | 직접 항목 없음 | 문자열 46개 → 48개 | 확인됨: 개수만. 문구 변화는 탐침 필요 |
| E5 wake_source_state | #16852 재개 채널 발행 합치기 | C, 확인 필요 | 추정: 합쳐 보내도 항목 모양은 같을 것. 문자열 2개 → 3개(확인됨) |
| E6 task_output 스냅샷 | #16850 정확한 id 바로 찾기, last_seen_at 추가 | C, 영향 작음 | 확인됨: continuity-control.ts:264가 snapshot.execution_mode를 읽음. 남의 id는 이전 동작 유지(문구) |
| E7 터미널 깨우기 항목 | 이 구간에 없음 | senpi 구간 | - |
| E8 pi.executeTool | 이 구간에 없음 | senpi 구간 | - |
| E9 close_session 정리 | 이 구간에 없음 | senpi 구간 | - |
| E10 eval 셀 300초 | 이 구간에 없음 | senpi-codemode 구간 | - |
| thread·gateway 저장 형식 | #17041(원시 기록 읽기, 닫지 않고 내림), #16770, #16547, #15825 | A(t16의 gateway-store-worker.mjs, omo-thread-client.js) | 추정: 저장 형식 번호 변화는 senpi 구간 |
| category 기본값·fallback | #16829, #11356, #12182, #16905, #16734, #16938, #16715 | D | 추정. 버그 325와 같은 영역 |
| 모델 기본값 | #14702, #17067·#16995 모델 목록 갱신 | D | 추정 |
| 원격 측정 | #15990, #17046, #16379 | D | 확인됨: 게이트웨이 OMO_TELEMETRY 사용 없음 |
| 메모리 | #17074, #16988, #16595, #16438, #16853, #16910 | A·D(memory-receipts, omo.js) | 추정 |
| git 훅 | 이 구간에 없음 | - | git-guard-env는 senpi 파일 |
| ulw | #17127, #16972, #14747, #14691 | D | 확인됨: 문구·판정 변화 |

## 전체 표

| version | PR/issue # | 요약 | 분류 | 겹치는 패치·게이트웨이 파일 | 근거(확인됨/추정) |
|---|---|---|---|---|---|
| 5.1.152 | #17117 | 로컬 세션 ID로 저장된 thread 기록을 장치 서비스 연결 중에도 읽음 | A | t16(omo-thread-client.js) | 추정: thread 읽기 코드가 t16 패치 파일에 있음 |
| 5.1.152 | #17074 | 배경 메모리 사실 추출이 기록 없는 세션·고정 작업 폴더로 돎 | A·D | memory-receipts(omo.js) | 추정: 메모리 실행 코드 위치 미확인 |
| 5.1.152 | #17130 | 저장소 자체 검사 수리 | E | - | 확인됨: 저장소 CI 전용 |
| 5.1.152 | #17129 | frontend 스킬 Dribbble 안내 추가 | E | - | 확인됨: 스킬 문서 |
| 5.1.152 | #17129 | hover-layout-shift 검사 규칙 이식 | E | - | 확인됨: 스킬 스크립트 |
| 5.1.152 | #17127 | ultimate-browsing 신뢰불가 내용 봉투·URL 비밀 가림 | E | - | 확인됨: 스킬 내용 |
| 5.1.152 | #17127 | ulw-research 검증·주입 방어 강화, 동시 작업 폭 8~12 | D | - | 추정: ulw 연구 프롬프트·동시 하위 작업 수가 바뀜 |
| 5.1.152 | #17129 | open-design·taste-skill·designpowers 갱신 | E | - | 확인됨: 스킬 자료 |
| 5.1.152 | #17129 | clone-from-url 안내 갱신 | E | - | 확인됨: 스킬 자료 |
| 5.1.152 | #17126 | programming 스킬 Hono 참고 갱신 | E | - | 확인됨: 스킬 문서 |
| 5.1.152 | #17126 | programming 스킬 PydanticAI 참고 갱신 | E | - | 확인됨: 스킬 문서 |
| 5.1.152 | #17124 | coding-agent-sessions surface 동기화 | E | - | 확인됨: 스킬 자료 |
| 5.1.152 | #17124 | github 스킬 setup-node 고정 갱신 | E | - | 확인됨: 스킬 문서 |
| 5.1.152 | #17124 | browser 스킬 참고(omowright 0.5.1) 갱신 | E | - | 확인됨: 스킬 문서 |
| 5.1.152 | #17109 | senpi 2026.12.18-4: 같은 세션 writer가 잠금 중일 때 동기 기록 추가를 뒤에 씀, 세션 경로 가드 수정 | C | append_session_entry 계약, 세션 파일 잠금(senpi 쪽 검토와 대조) | 추정: 게이트웨이 append_session_entry 경로에 영향, 세부는 senpi 구간 |
| 5.1.152 | #17058 | computer-use 클릭 전 커서 도착 대기 | E | - | 확인됨: computer-use 전용 |
| 5.1.152 | #15990 | 원격 측정 schema 5(공급자·계정 수, UTC 오프셋) | D | - | 확인됨: 게이트웨이에 OMO_TELEMETRY 사용 없음(grep 0) |
| 5.1.152 | #17129 | ui-ux-pro-max 제거 | E | - | 확인됨: 스킬 자료 |
| 5.1.149 | #17105 | github 스킬 pr.attach | E | - | 확인됨: 스킬 |
| 5.1.148 | #17097 | senpi 2026.12.18: 비저장 세션 기록 없음, 'unknown provider for model' 같은 모델 1회 재시도, Claude 계정 전환 로그, 자동 깨우기 fallback 복귀 | D·A | provider-failover, account-hold-recheck(senpi 파일) | 추정: 재시도·fallback 동작이 두 패치 영역과 겹침, senpi 구간에서 확인 필요 |
| 5.1.148 | #17096 | bunshin 오프라인 장치 device_offline | E | - | 추정: 게이트웨이는 fleet SDK를 안 씀 |
| 5.1.148 | #17093 | 비정상 종료 뒤 시작 대화상자 대신 알림 | E | - | 확인됨: TUI 전용 |
| 5.1.148 | #17088 | omo account sign-in --stdin deviceCode | E | - | 추정: 게이트웨이 로그인은 rpc-login 경로 |
| 5.1.148 | #17084 | OpenCode 판 GPT 토스트 문구 | E | - | 확인됨: OpenCode 판 |
| 5.1.148 | #17062 | account store enable 폴더 생성 | E | - | 추정: 게이트웨이가 쓰지 않는 명령 |
| 5.1.148 | #17076 | thread_rename move_alias 추가 | A·C | t16(AGENT_THREAD_TARGETS에 thread_rename), src/agent/tool-catalog.ts:40 | 확인됨: t16 패치 16행과 tool-catalog.ts:40에 thread_rename. 새 인자는 추가형이라 영향 작음(추정) |
| 5.1.145 | #17034 | 원격 thread 목록 원래 파일 시각 조회 | A | t16(omo-thread-client.js) | 추정 |
| 5.1.144 | #17073 | omo update GitHub 헤더 모듈 분리 | E | - | 추정: 게이트웨이 업데이트는 npm 경로 |
| 5.1.144 | #14260 | LazyCodex comment-checker 안내 | E | - | 확인됨: Codex 판 |
| 5.1.144 | #10128 | omo update GH_TOKEN 인증 | E | - | 추정: 게이트웨이는 omo update 안 씀 |
| 5.1.144 | #10025 | OpenCode reasoning variant | E | - | 확인됨: OpenCode 판 |
| 5.1.144 | #17067 | senpi 2026.12.17-7: Astra 추론 유지, RPC 오디오·영상, <ENV_PREFIX>_HOME 엔진 홈 이동, 죽은 잠금 소유자 정리, 모델 목록 갱신 | C·D | 공유 인증 ~/.omo/agent, 모델 목록 | 추정: 새 _HOME 환경 변수가 게이트웨이 환경에 있으면 홈이 바뀜. 변수 이름은 senpi 구간에서 확인 필요 |
| 5.1.144 | #17046 | 대기 중 원격 측정 동의 판정 통일 | D | - | 추정: 원격 측정만 |
| 5.1.144 | #16576 | github run.logs empty_log | E | - | 확인됨: 스킬 |
| 5.1.144 | #14162 | 재개한 배경 작업 출력이 앞선 취소에 가려지지 않음 | E | - | 추정: OpenCode 판 background task(ses_ id). senpi omo-task.js 해당 여부 미확인 |
| 5.1.144 | #14161 | OpenCode README 중복 제거 | E | - | 확인됨: OpenCode 판 |
| 5.1.144 | #14158 | task_id로 재개한 작업 상태 오판 수정 | E | - | 추정: OpenCode 판 상태 폴링. 627과 비슷한 증상이라 senpi 쪽 확인 권장 |
| 5.1.144 | #13313 | 규칙 주입이 apply_patch에도 적용 | E | - | 추정: 문구상 opencode 판 |
| 5.1.144 | #12669 | test-junk 검출기 sleep 지연 보고 | E | - | 확인됨: 스킬 스크립트 |
| 5.1.144 | #12033 | 스킬 MCP abort 리스너 정리 | E | - | 추정: OpenCode 판 |
| 5.1.144 | #10127 | ses_ 아닌 task_id 무시 | E | - | 확인됨: OpenCode 세션 ID 형식 |
| 5.1.144 | #9404 | OpenCode 보조 꼬리 복구 턴 | E | - | 확인됨: OpenCode 판 |
| 5.1.144 | #8547 | Kimi k3-256k 인식 | E | - | 추정: 게이트웨이가 쓰지 않는 모델 |
| 5.1.144 | #8541 | DAG 작업 모델 허용과 자식 확장 목록 통일 | A·D | agent-tool-authority, agent-isolation t14~t19(omo-task.js) | 추정: 확장 목록·모델 허용이 격리 패치 영역 |
| 5.1.144 | #8133 | OpenCode 내장 에이전트 fallback 공급자 | E | - | 확인됨: OpenCode 판 |
| 5.1.144 | #7880 | 에이전트 사용 안내: 쓰기 작업은 직렬 권장 | D | - | 추정: 프롬프트 문구 |
| 5.1.144 | #7723 | 배경 작업 완료 알림이 경쟁 루프를 안 만듦 | E | - | 추정: OpenCode 판 알림 경로. senpi 쪽이면 627·E2와 관련 |
| 5.1.142 | #17044 | Codex 플러그인 MCP 설정 | E | - | 확인됨: Codex 판 |
| 5.1.142 | #17040 | Claude 구독 로그인 때 Claude Code 실행 파일 내려받기 | D | rpc-login(senpi 인증) | 추정: 로그인 경로 동작이 바뀜 |
| 5.1.142 | #17028 | dev beta 정기 발행 | E | - | 확인됨: 저장소 CI |
| 5.1.142 | #17041 | 스크립트로 원시 기록·상태 읽기, 로컬 세션을 닫지 않고 내림, thread 조회 취소 존중 | A·C | t16(omo-thread-client.js, gateway-store-worker.mjs) | 추정: 새 API는 추가형 |
| 5.1.140 | #17031 | senpi 2026.12.17-3: Astra 오디오·영상, 대기 입력 순서 보존, 가림 표시 중복 수정 | C | rpc-port(clientInputId·대기 입력) | 추정: 대기 입력 순서는 게이트웨이 입력 계약과 맞닿음. senpi 구간에서 확인 |
| 5.1.139 | #16972 | 압축 뒤 ultrawork 메모장 경로를 숨은 알림으로 알려 줌 | D | compaction-port·compaction-original(압축 뒤 문맥) | 추정: 압축 뒤 숨은 메시지가 하나 더 붙음 |
| 5.1.139 | #14702 | Geeky·Normal에 GPT-6.1 Sol 추가 | D | - | 추정: 프리셋 모델 목록 |
| 5.1.139 | #14690 | 자격 저장 실패 때 장치 연결 해제 | E | - | 추정: omo login 전용 |
| 5.1.139 | #17022 | senpi 2026.12.16-10: 죽은 프로세스의 기록 잠금 회수, 공급자 요청 거절 복귀 | A·C | provider-failover, compaction-recovery; 세션 다시 열기(session-held-reopen) | 추정: 잠금 회수는 재시작 뒤 세션 열기에 영향 |
| 5.1.139 | #17019 | senpi 2026.12.16-8: Claude 한도 창을 unifiedWindows에서 읽음 | D | - | 확인됨: 게이트웨이에 unifiedWindows 사용 없음(grep 0) |
| 5.1.139 | #17014 | senpi 2026.12.16-7: 특수 파일 거부, --session 없는 경로는 새 세션 대신 오류, Google 재생 추론 제거, Windows RPC, 도구 카드 스트리밍 | C | 세션 열기 계약 | 추정: 없는 경로로 세션을 열면 이제 오류. 게이트웨이 open_session 경로 확인 필요 |
| 5.1.139 | #17009 | CI macOS 러너 대체 | E | - | 확인됨: 저장소 CI |
| 5.1.139 | #12458 | omo --hand/--headless 시작 정리 | E | - | 추정: 게이트웨이는 RPC 모드로 엔진을 띄움 |
| 5.1.139 | #17012 | 보관 기록 잠금 대기 | E | - | 추정: 계정 명령 전용 |
| 5.1.139 | #16998 | 약관 미동의 새로고침 처리 | E | - | 추정: OmO 계정 서비스 |
| 5.1.139 | #16994 | Linux 바이너리 크기 한도 | E | - | 확인됨: 빌드 |
| 5.1.139 | #16991 | account forget 키체인 거부 종료 코드 | E | - | 추정: 게이트웨이 미사용 |
| 5.1.139 | #16988 | 확장 다시 불러오기 뒤 메모리 반성 재실행 | A·D | memory-receipts(omo.js) | 추정 |
| 5.1.139 | #16979 | 세션 새로고침 응답 분실 복구 | E | - | 추정: OmO 계정 서비스 |
| 5.1.139 | #16773 | thread 탐색이 끝난 터미널을 건너뜀 | A | t16(omo-thread-client.js) | 추정 |
| 5.1.139 | #16770 | thread_read 오래된 연결 교체 | A·C | t16(AGENT_THREAD_TARGETS에 thread_read) | 확인됨: t16 패치 16행에 thread_read |
| 5.1.139 | #16770 | thread 목록이 주차 세션과 살아 있는 세션을 나눔 | A·C | t16; test/contract/agent-thread-ownership.contract.test.ts(thread_list) | 추정: 목록 항목 모양이 바뀔 수 있음 |
| 5.1.139 | #16609 | github 스킬 안내 조건 | E | - | 확인됨: 스킬 안내 |
| 5.1.139 | #16595 | 메모리 사실 추출 취소가 다음 묶음도 멈춤 | D | memory-receipts 인접 | 추정 |
| 5.1.139 | #16542 | thread 재개 실패를 host_unavailable/overloaded로 답함 | C | test/contract/agent-thread-ownership.contract.test.ts:276 | 확인됨: 같은 오류는 5.1.135에서 device_unavailable로 이름이 바뀜(아래 행) |
| 5.1.139 | #16541 | Windows 메모리 동기화 | E | - | 확인됨: Windows |
| 5.1.139 | #14747 | ultrawork RUN_TMP는 버리는 폴더라고 명시 | D | - | 확인됨: ulw 지시문 문구 |
| 5.1.139 | #14694 | 옆 패널 goal tokens 표시 | E | - | 확인됨: TUI |
| 5.1.139 | #14688 | 스킬 포인터·init-deep advisor가 설치 경로 대신 스킬 이름을 씀 | A·B | init-deep-advisor(omo.js), git-master-original(omo.js) | 추정: 같은 문구 영역. 절대 경로 노출 제거는 게이트웨이 개인정보 규칙과 방향이 같음 |
| 5.1.139 | #14473 | omo login 장치 서비스 원인 안내 | E | - | 추정: omo login 전용 |
| 5.1.139 | #13162 | 릴리스 노트 비공개 저장소 가림 | E | - | 확인됨: 저장소 릴리스 |
| 5.1.139 | #11356 | 위임 작업 모델이 없으면 그 작업 자신의 다음 지정 모델로 넘어감, 끝나면 model_chain_exhausted | D·A | omo-task.js(review-policy, t14/t15/t18/t19, git-master-original); 버그 325(visual-engineering 유료 모델 전환) | 확인됨: model_chain_exhausted 문자열은 5.1.79에도 4개, 5.1.152에도 4개. 부모·기본 모델로 안 바뀐다는 점은 버그 325와 같은 방향(추정) |
| 5.1.139 | #17010 | 시험 실행이 실제 ~/.omo/agent를 쓰면 RealAgentDirInTestError | D | - | 추정: 게이트웨이 시험은 격리 홈을 써서 영향 작음. grep 0 |
| 5.1.139 | #16547 | thread_restart 추가(같은 id로 설치된 새 엔진에 다시 띄움) | A·C | t16 AGENT_THREAD_TARGETS(목록에 없음) | 확인됨: 게이트웨이 grep 0. 추정: 격리 패치가 새 도구를 막지 못하면 등록 에이전트가 thread_restart를 쓸 수 있음 |
| 5.1.135 | #16510 | thread 도구 오류 host_unavailable → device_unavailable(별칭 없음) | C·A | test/contract/agent-thread-ownership.contract.test.ts:276; t16(omo-thread-client.js) | 확인됨: thread-client의 host_unavailable 57개 → 4개, device_unavailable 0개 → 109개. 계약 시험 276행이 깨짐 |
| 5.1.135 | #16995 | senpi 2026.12.16-5: 마감 중단 정리·압축 재실행, RPC 기록 비용 감소, 부모가 하위 세션 신원 확인 뒤 연결, 끝난 이전 세션 경로 잊음 | C | 629·633 관련(하위 작업 연결), compaction-recovery | 추정: 강제 교체 뒤 하위 작업 연결 경로와 맞닿음. senpi 구간에서 확인 |
| 5.1.135 | #16971 | computer-use 셀 첫 실패에서 멈춤 | E | - | 확인됨: computer-use |
| 5.1.135 | #16958 | senpi 2026.12.16-3: 공유 세션 비밀 가림, 설정 파일 읽기 실패 때 기본값 대신 시작 거부, 보호 항목 파일 도구 거부 | D·C | 공유 설정 ~/.omo/agent/settings.json | 추정: 설정 파일이 깨지면 엔진이 아예 안 뜸 |
| 5.1.135 | #16994 | Linux 바이너리 크기 한도(중복 항목) | E | - | 확인됨 |
| 5.1.135 | #16740 | npm 발행 재시도 | E | - | 확인됨: 저장소 릴리스 |
| 5.1.135 | #16715 | task.allowedProviders로 위임 작업 공급자 제한 | D | - | 확인됨: 게이트웨이 grep 0 |
| 5.1.135 | #16705 | 장치 서비스 local-api 요청 정리 | E | - | 추정 |
| 5.1.135 | #13719 | omo sync 터미널 raw 모드 복구 | E | - | 확인됨: TUI |
| 5.1.135 | #16970 | computer-use 창 목록 | E | - | 확인됨 |
| 5.1.135 | #16968 | computer-use 커서 목표 보고 | E | - | 확인됨 |
| 5.1.132 | #16438 | 메모리 비밀 가림이 따옴표 값을 통째로 가림 | D | memory-receipts 인접 | 추정: 개인정보 보호에 유리 |
| 5.1.131 | #16863 | Windows 잠금 프로세스 이름 | E | - | 확인됨: Windows |
| 5.1.130 | #16908 | computer 엔진 자기 대상 가드 | E | - | 확인됨 |
| 5.1.130 | #16258 | 비정상 종료 뒤 문제 보고 제안(TUI만) | E | - | 확인됨: TUI 전용, 데스크톱 앱 제외 |
| 5.1.130 | #16947 | 릴리스 검사 도구 | E | - | 확인됨 |
| 5.1.130 | #16946 | Windows 경로 | E | - | 확인됨 |
| 5.1.130 | #16944 | SDK 묶음 재생성 | E | - | 확인됨 |
| 5.1.130 | #16938 | SDK 기본 fallback 사슬에 GPT Astra 복귀 | D | - | 추정: SDK 쪽 사슬. 엔진 사슬은 senpi 구간 |
| 5.1.130 | #16930 | EQ 검사 bun 버전 가림 | E | - | 확인됨 |
| 5.1.130 | #16928 | Linux 시험 | E | - | 확인됨 |
| 5.1.130 | #16926 | dev CI 수리 | E | - | 확인됨 |
| 5.1.130 | #16924 | Windows git 시험 | E | - | 확인됨 |
| 5.1.130 | #16919 | 두 번째 장치 서비스 유닛 이름 | E | - | 추정 |
| 5.1.130 | #16916 | senpi 2026.12.15-3 Windows 파이프 | E | - | 확인됨 |
| 5.1.130 | #16912 | 모델에 보낼 이력에서 미완성 보조 문장·null 항목 제외 | D | compaction-original·rpc-port 인접 | 추정: 저장 기록은 그대로 |
| 5.1.130 | #16909 | devices.revoke 보관 기록 | E | - | 추정 |
| 5.1.130 | #16905 | 사용 한도 때 이전 모델 세션 닫기가 늦어도 다음 fallback으로 넘어감 | D·A | omo-task.js; provider-failover, account-hold-recheck | 추정 |
| 5.1.130 | #16858 | Windows에서 주차하는 RPC 하위 작업이 마지막 기록을 끝낸 뒤 종료 | E | - | 확인됨: Windows만. 627/629와 같은 영역이라 참고 |
| 5.1.130 | #16855 | 바쁜 thread가 다음 깨우기 때 대기 메시지를 받음 | C | wake 경로; t16 | 추정 |
| 5.1.130 | #16853 | 만료된 반성 예약 해제 | D | memory | 추정 |
| 5.1.130 | #16783 | OpenCode·MCP 의존성 갱신 | E | - | 확인됨 |
| 5.1.130 | #16781 | omo.dev 웹 | E | - | 확인됨 |
| 5.1.130 | #16765 | omo remote sessions 응답 보존 | E | - | 추정 |
| 5.1.130 | #16734 | 네이티브 작업·메모리 작업자가 목록 새로고침 뒤 모델 재확인 | D·A | omo-task.js(t14~t19) | 추정 |
| 5.1.130 | #16095 | 릴레이 준비 전 thread 도구가 로컬 장치 서비스를 가리킴 | A | t16 | 추정 |
| 5.1.130 | #15825 | 같은 idempotency_key 반복 전송이 같은 영수증을 공유, 다른 메시지는 idempotency_conflict | C·A | test/contract/agent-thread-ownership.contract.test.ts:259-261; t16 | 확인됨: 계약 시험이 같은 키로 두 번 보냄. 기대값 변화 여부는 추정 |
| 5.1.130 | #14791 | omo -p 종료 핸들 경고 | E | - | 확인됨 |
| 5.1.130 | #14691 | ulw를 부정하는 문장은 ulw를 켜지 않음 | D | - | 확인됨: ulw 켜짐 판정 변화 |
| 5.1.130 | #12182 | fallback 단계의 reasoning 수준 유지 | D·A | thinking-scope, provider-failover | 추정 |
| 5.1.130 | #16933 | senpi 2026.12.15-5 | C | senpi 구간 | 추정: 내용은 senpi 검토 |
| 5.1.130 | #16871 | senpi 2026.12.15-2: 다시 연결 뒤 세션 전용 모델 전환 추적, 모델 전환이 목록 로딩을 안 기다림, 텍스트 없는 블록 충돌 수정 | C | set_model 계약, thinking-scope | 추정: 게이트웨이 set_model·재연결 흐름과 맞닿음 |
| 5.1.130 | #16829 | visual-engineering 기본 사슬에서 공급자 하나 제거 | D | 버그 325(visual-engineering 유료 모델 전환) | 추정: 어떤 공급자인지 문구에 없음 |
| 5.1.130 | #16379 | 일일 원격 측정 장치 id를 OS 머신 id 해시로 | D | - | 확인됨: 게이트웨이 OMO_TELEMETRY_DEVICE_ID 사용 없음(grep 0) |
| 5.1.130 | #16910 | 보안: 메모리 반성·dream 하위 작업은 메모리 도구만, 셸·저장소 자격 없음, fork 경로 폐지 | A·D | memory-receipts(omo.js) | 추정: 메모리 실행 방식이 바뀜 |
| 5.1.130 | #16852 | 재개 채널 발행이 여러 변경을 한 스냅샷으로 합침 | C | E5 wake_source_state, continuity-control.ts | 추정: 항목 모양은 그대로일 것 |
| 5.1.130 | #16851 | 작업 구독 동기화가 배경 표시를 재사용 | A | omo-task.js(t14~t19, review-policy) | 추정 |
| 5.1.130 | #16850 | 정확한 id의 task_output을 바로 찾음, get()도 last_seen_at 포함 | C·A | E6; host/omo-bridge/continuity-control.ts:264(snapshot.execution_mode); omo-task.js 패치들 | 확인됨: 문구상 남의 id는 이전 동작 유지. last_seen_at 문자열 4개 → 5개 |
| 5.1.130 | #16849 | 작업 상태 위젯 갱신 합치기 | E | - | 확인됨: TUI |
| 5.1.130 | #16758 | LSP bun 확인 캐시 수정 | A | t10(lsp-daemon/dist/cli.js) | 확인됨: t10이 이 파일을 고침. 겹치는 줄은 추정 |
