# senpi 2026.12.10 - 2026.12.15-7 변경 기록 검토 (작업 c1c1b1b8, 구간 E)

- 범위: ~/Documents/zigmini-output/tmp/engine-c1c1b1b8/p152/node_modules/@code-yeongyu/senpi/CHANGELOG.md 388-785줄.
- 판: 2026.12.15-7, 12.15-6(빈 절), 12.15-5, 12.15-4, 12.15-2, 12.15, 12.14-5, 12.14-4, 12.14-3, 12.14-2, 12.14, 12.13-7, 12.13-6, 12.13-5, 12.13-4(빈 절), 12.13-3, 12.13-2, 12.13, 12.11-2, 12.11, 12.10.
- 항목 수: 119개(한 줄에 PR 이 같아도 내용이 다르면 따로 셈). 분류: A 38, B 0, C 25, D 24, E 32. 표의 첫 글자를 주 분류로 셈.
- 확인됨 = 변경 기록 문구, 패치 대상 파일 목록(host/omo-check/patches/*.patch 의 대상 파일) 또는 게이트웨이 grep 으로 확인. 추정 = 그 밖의 판단. 엔진을 띄우거나 순정 코드를 대조하지는 않았습니다.
- B(흡수)로 확정한 항목은 없습니다. 흡수 후보는 #8542(압축 요약 잘림), #8251(MCP 안내 세션별), #7106(Stop 뒤 재개 막기)이고 모두 추정입니다.

## 요약: 큰 위험

1. 업데이트 handoff 계약이 크게 바뀜(#8552, #8501, #8536, #8514, #8571, #8663, #8511, #8637). restart-contract·session-held-reopen 패치와 같은 영역입니다. 특히 #8501(끊긴 실행을 후속 호스트에서 자동으로 이어감)은 restart-contract 가 막는 자동 재개와 방향이 반대입니다(추정). #8571 은 옛 엔진으로의 되돌리기 handoff 를 거절합니다(추정: 게이트웨이 되돌리기 경로 영향).
2. 사용 한도 fallback(#8758): GPT-6.3/6.2 Astra 한도 때 Claude Opus 5.5 로 넘어갑니다. 다른 계정·유료 경로를 쓸 수 있어 운영 정책 확인이 필요합니다(확인됨: 문구).
3. 압축·요청 구성(#8629, #8587, #8542, #8686, 모델 변경 뒤 재개): provider-port, compaction-original(+payload), compaction-long-context 와 같은 파일을 고칩니다. 패치 재적용 충돌 가능성이 큽니다(#8629·#8542 는 같은 파일 확인됨).
4. 새 거절 코드 host_busy(#8553), handoff_preflight_expired(#8514) 를 게이트웨이가 모릅니다(확인됨: grep 0건).
5. settle 순서(#6425, #8712)가 settle-order 패치와 겹칩니다(추정).

## 627/629/633/E1~E10 관련

- 627(닫힌 동안 끝난 하위 작업 답이 사라짐): #8656(닫기가 남의 기록을 버리지 않음), #8708(종료 예산 초과 때 끝난 메시지를 먼저 씀), #8514(버린 입력은 session-lifecycle 항목을 남기지 않음), #8743·12.10 leafId(기록 읽기 경로)가 기록 끝의 줄 종류와 읽기 방식에 영향을 줍니다. 이 구간에 omo-task.js 의 거꾸로 읽기 수정은 없습니다(senpi 변경 기록이라 omo-ai 쪽은 다른 구간에서 확인해야 함).
- 629(다시 연결한 하위 작업이 다음 교체에서 빠짐)·633(시작 중 하위 작업): 이 구간에 rpc_detached, all_scope, task_send, task_output, settleLaunches 를 직접 바꾼 항목은 없습니다(확인됨: 문구). 가까운 것은 #8649(세션 교체 때 하위 작업 폴링이 새 세션을 바꾸지 않음), #8696(paused 세션 교체), #8658(task worker MCP 공유)입니다.
- E2·E3(닫힌 부모의 하위 작업): #8649 가 교체 뒤 하위 작업 폴링 대상을 바꿉니다(추정). 강제 교체 시험(continuity-control)을 새 엔진에서 다시 돌려야 합니다.
- E5·E7(wake_source_state, 터미널 항목): #8646, #8531 이 터미널 복원 기록과 sidecar 상태 정리를 바꿉니다(추정). 항목 모양 변화는 문구에 없습니다.
- E9(close_session 정리): #8646, #8531, #8598, #8656 이 닫기 경로를 바꿉니다(추정).
- E10(eval 실행 예산), E1·E6·E8: 이 구간에 관련 항목이 없습니다(확인됨: 문구).
- 인증: #8763(로그아웃이 턴 중단), #6511(새 로그인 집어 씀), #8204(중복 계정 폴더 자동 삭제), #8559(잠금 해제 규칙). rpc-login, provider-port, account-hold-recheck 와 겹칩니다.
- 확장 로딩: #8586(core.no_extensions, 게이트웨이 미사용), #8711(import 힙 해제), #8202(내부 키 FD, 데몬 환경 허용 목록 패치와 겹칠 수 있음).
- 모델 기본값·fallback·압축 정책: #8758, #8557(기본 꺼짐), #8564, #8563, GPT-6 Astra 프롬프트, #7324, #8587.

| version | PR/issue # | 요약 | 분류 | 겹치는 패치·게이트웨이 파일 | 근거(확인됨/추정) |
|---|---|---|---|---|---|
| 12.15-7 | #8784 | 다시 연 세션의 내용 없는 구조를 경계 이어가기 검사에서 모델 메시지 변환기에 넣지 않음 | A | restart-contract, session-held-reopen(다시 열기 경로), compaction-original(resume-slice) 근처 | 추정: 다시 열기·이어가기 경로라 겹칠 수 있음. 변경 기록 문구만 확인 |
| 12.15-5 | #8771 | `host session steer`가 턴이 없는 세션(백그라운드 대기 포함)에서 바로 턴을 시작 | D | 게이트웨이는 RPC prompt + streamingBehavior "steer" 사용(src/work.ts:875, src/hub.ts:3501) | 추정: CLI 명령 변경. RPC prompt 경로도 같은 전달 코드를 쓰면 대기 중 세션의 steer 동작이 바뀜. 시험 필요 |
| 12.15-4 | #8712 | 스트리밍 델타당 CPU 감소, 확장 핸들러 예산 타이머를 비동기로 남은 핸들러에만 시작 | A | settle-order, compaction-recovery·t09·t17(core/extensions/runner.js 패치) | 추정: runner.js 를 같이 고침. 핸들러 순서가 바뀌면 settle-order 영향 |
| 12.15-4 | #8637 | 세대 교체 중 은퇴하는 호스트에 붙은 클라이언트가 연결 종료 전 항상 `session_closed { reason: "handoff_parked" }`를 받음 | C | src/work.ts:1350, src/omo/generations.ts:343(합성 handoff_parked), src/work-watch.ts:631, src/housekeeping/reconcile/work.ts:54 | 확인됨(코드): 게이트웨이는 이미 handoff_parked 를 '닫힘 아님'으로 다룸. 진짜 이벤트와 합성 이벤트가 둘 다 오는 순서는 시험 필요(추정) |
| 12.15-4 | #8708 | 확장이 턴을 잡은 채 종료 예산을 넘기면 끝난 메시지를 세션 파일에 먼저 씀 | A | settle-order, restart-contract(session-router-close.js) | 추정: 닫기 경로. 627(기록 끝 읽기)에서 마지막 줄 종류가 바뀔 수 있음 |
| 12.15-4 | #8758 | GPT-6.3/6.2 Astra 사용 한도 때 Claude Opus 5.5 로 fallback, fallback 없으면 `retry_fallback_unavailable` 경고 | D | provider-failover, account-hold-recheck. 게이트웨이에 retry_fallback_unavailable 처리 없음(grep 0건) | 확인됨(문구+grep): GPT 구독 한도 때 Claude 로 넘어가 다른 계정·비용을 쓸 수 있음. 위험 큼 |
| 12.15-4 | #8763 | 계정 로그아웃이 그 계정으로 도는 턴을 먼저 중단 | C | rpc-login(auth-storage.js, credential-accounts.js), src/accounts/service.ts:337(account_remove) | 추정: 게이트웨이 계정 제거가 진행 중 작업 턴을 끊게 됨. 계정 화면 안내 필요 |
| 12.15-2 | - | 모델 변경 뒤 자동 프롬프트 재개가 컨텍스트 여유를 되찾고, 예산이 같으면 압축 블록을 버리지 않음 | A | compaction-long-context, compaction-original, resume-release-barrier | 추정: 모델 바꾼 뒤 재개·압축 경로. 같은 agent-session.js 영역 |
| 12.15-2 | #8721 | RPC 상태 구독자가 마지막 연결이 떠날 때 non-retained 세션 닫힘을 봄 | C | src/hub.ts:4172, src/update/handoff-system.ts:99(retain_on_disconnect:false 로 열기) | 추정: 게이트웨이가 retain false 로 연 세션에서 새 session_closed 를 받을 수 있음. 작업 세션은 retain true(src/work.ts:960) |
| 12.15-2 | #8732 | 마지막 연결이 닫혀도 관계없는 RPC 클라이언트에 close 이벤트를 보내지 않음 | C | host/omo-bridge/bridge.ts:368, :410(session_closed 로 대기 카드 정리) | 확인됨(코드): 브리지는 session_closed 로 카드 기록을 지움. 남의 close 가 안 오면 좋은 쪽. 다만 그 신호에 기대던 정리가 있으면 사라짐(추정) |
| 12.15-2 | #8730 | parked 세션이 많을 때 list_sessions 폴링 CPU 감소 | C | src/accounts/service.ts:470, :627, src/agent/collaboration-session.ts:67, :140 | 추정: 응답 모양 변화 없음(문구). 성능만 |
| 12.15-2 | #8731 | 큰 세션의 get_entries 폴링 CPU 감소 | C | src/hub.ts:4793, :4810, src/omo/session-entries.ts | 추정: 모양 변화 없음(문구) |
| 12.15-2 | #8743 | 최근 항목 읽기와 전체 기록 읽기가 한 스트림 경로를 씀, 꼬리 읽기 상한 유지 | C | src/omo/session-entries.ts:14-32(nextSince·next_before 페이지), src/agent/collaboration-session.ts:142 | 추정: 페이지 커서 동작이 바뀌면 게이트웨이 기록 읽기 영향. 627 의 기록 끝 읽기와도 같은 주제 |
| 12.15 | #8714 | 세션 전용 모델 변경을 추적하고, 다시 연결 뒤 parked 세션을 열지 않고 결과를 읽음 | C | thinking-scope, 게이트웨이 set_model 사용(context.md C 목록) | 추정: 추가 기능. 게이트웨이 모델 변경 결과 확인에 쓸 수 있음 |
| 12.14-4 | #8659 | 소유자가 떠나면 관찰 클라이언트가 남아도 RPC shard 종료 가능 | A | restart-contract(host-gc.js) | 추정: 브리지가 관찰만 하는 연결이면 호스트가 먼저 끝날 수 있음 |
| 12.14-4 | #8662 | 세션 목록 요청당 공유 힙을 한 번만 읽음 | C | list_sessions 사용처(위 #8730 과 같음) | 추정: 성능만 |
| 12.14-4 | #8686 | 재개·압축된 세션이 옛 텍스트 도구 호출을 반복할 행동으로 보이지 않게 함 | A | compaction-original(resume-slice.js), compaction-port | 추정: 압축 뒤 요청 구성 변경. 원래 입력 보호와 겹침 |
| 12.14-4 | #8696 | 확장 명령에서 paused 세션 교체 시 옛 세션 hold 복원·낡은 확장 컨텍스트 보고 제거 | A | resume-release-barrier(engine-turn-hold.js), agent-isolation-t18 | 추정: 강제 교체(세션 바꾸기)와 같은 영역 |
| 12.14-3 | #8656 | 세션 닫기가 다른 기록자가 저장한 메시지를 버리지 않음, 없는 파일을 헤더 없이 다시 만들지 않음, 옛 파일은 이전 준비 못 하면 그대로 둠 | C | restart-contract·required-question-safe-point(session-router-close.js), 세션 파일 형식(thread schema), append_session_entry 사용 | 추정: 게이트웨이·확장이 쓰는 기록과 닫기 순서가 바뀜. 627(닫힌 뒤 끝난 답 기록)에 직접 관련 |
| 12.14-2 | #8658 | 같은 폴더의 task worker 들이 한 RPC 호스트에서 stdio MCP 서버를 같이 씀 | A | agent-isolation-t05·t08·t10(mcp/index.js), 하위 작업(task worker) | 추정: worker 끼리 MCP 공유. 격리 패치의 MCP 제한과 충돌 가능 |
| 12.14 | #8646 | 세션이 끝나면 터미널 복원 기록을 해제, 옛 세션 닫기가 새 복원 대기를 끝내지 않음 | A | agent-isolation-t13(terminal/restore-handlers.js, restore-session.js) | 추정: E7·E9(터미널 항목, close_session 정리)와 같은 영역 |
| 12.14 | #8649 | 세션 교체가 대기 중 하위 작업 폴링에서 StaleExtensionContextError 를 내거나 새 세션을 바꾸지 않음 | C | test/fixtures/managed-call-native.ts:163(StaleExtensionContextError 기대), host/omo-bridge/continuity-control.ts(교체 이어가기) | 추정: 강제 교체 뒤 하위 작업 폴링 동작이 바뀜. 629·633 과 직접 관련 |
| 12.14 | #8652 | 최종 닫기 때 세션별 상태 기록 해제, 마지막 상태는 유지 | C | host/omo-bridge/bridge.ts:217(session_status) | 추정: 마지막 상태가 남는다고 적힘(문구) |
| 12.14 | #8663 | handoff 반복 스캔 감소, host status 에 restoring 표시, dormant 행이 기록 시각 유지 | A | restart-contract(dormant 행·host-handover-reopen.js), session-held-reopen | 추정: 5.1.100 검토의 #7976 dormant 행과 같은 영역 |
| 12.13-3 | #8405 | 답 없는 질문만 기다리는 goal 은 자동 알림 두 번 뒤 멈춤 | A | agent-isolation-t17(goal), required-question-safe-point, src/engine/provider-retry.ts:31(goal_blocked) | 추정: goal 대기 종류가 바뀌면 게이트웨이 대기 판정 영향 |
| 12.13-2 | #6511 | 실행 중 Claude 구독 세션이 같은 계정 폴더의 새 로그인을 집어 씀, 보내기 전 만료 확인 | A | provider-port, account-hold-recheck, rpc-login(auth-storage.js) | 추정: 공유 인증(~/.omo/agent) 읽기 시점 변화 |
| 12.13-2 | #8202 | RPC 호스트 자식이 내부 키를 전용 FD(`SENPI_RPC_INTERNAL_KEY_FD`)로 읽음 | C | compile-cache-env·git-guard-env(host-daemon-env.js 환경 허용 목록) | 추정: 패치가 데몬 환경을 고르는 곳에 이 변수가 빠지면 호스트 시작 실패 가능. 위험 중간 |
| 12.13-2 | #8204 | re-link 뒤 남은 중복 Claude 계정 폴더를 Claude CLI 로 로그아웃하고 지움 | D | provider-port(credential-accounts.js), rpc-login, src/accounts/service.ts | 추정: 엔진이 계정 폴더를 스스로 지움. 게이트웨이 계정 목록과 어긋날 수 있음 |
| 12.13-2 | #8536 | draining 호스트에 마지막 턴 뒤 들어온 입력을 후속 호스트에서 확장 시작 뒤 한 번 실행, 못 넘기면 거절 | C | restart-contract, session-held-reopen, src/update/handoff-system.ts(업데이트 handoff) | 추정: 업데이트 중 보낸 입력 처리 방식이 바뀜. 거절 응답을 게이트웨이가 다루는지 확인 필요 |
| 12.13-2 | #8598 | 작업 폴더가 지워진 세션도 닫기·unload 가능 | C | restart-contract·required-question-safe-point(session-router-close.js), worktree 정리 | 추정: 좋은 쪽. 휴지통으로 옮긴 worktree 세션 닫기 실패가 줄어듦 |
| 12.13-2 | #8609 | list_sessions 가 세션 파일을 다시 읽지 않고 답함 | C | restart-contract(dormant 행), list_sessions 사용처 | 추정: 행 값의 신선도가 바뀔 수 있음 |
| 12.13 | #8586 | `host ensure\|handoff --launch-spec` 의 core.no_extensions, 맞지 않으면 profile_isolation_unmet | C | 확장 로딩(--extension), 게이트웨이는 launch-spec 미사용(grep 0건) | 확인됨(grep): 지금은 영향 없음. 확장 로딩 계약의 새 선택지 |
| 12.13 | #8520 | 쓰기 펜스로 취소한 holder 기록을 holder 복구가 되살리지 않음 | A | session-held-reopen, restart-contract | 추정: 같은 holder 기록 영역. 강제 교체 뒤 명령 거절이 줄어듦 |
| 12.13 | #8552 | 세대 handoff 가 idle 보존 세션을 후속 호스트에서 모두 열지 않음, 부를 때 엶 | A | restart-contract(host-handover-reopen.js), session-held-reopen, 게이트웨이 업데이트 handoff | 추정: 업데이트 뒤 세션이 바로 안 열림. 위험 큼 |
| 12.13 | #8553 | pre-auth 2초를 넘긴 호스트가 늦은 연결을 처리, 조용한 상대는 host_busy(retry_after_ms)로 거절 | C | test/contract/agent-thread-ownership.contract.test.ts:276(host_unavailable 기대), 게이트웨이에 host_busy 처리 없음(grep 0건) | 확인됨(grep): 새 거절 코드를 게이트웨이가 모름 |
| 12.13 | #6425 | 턴 끝 settle 중 보낸 메시지를 대기(Follow-up)로 보이고 settle 뒤 순서대로 시작 | A | settle-order(agent_settled 순서), 게이트웨이 agent_settled 처리(src/work.ts:1309) | 추정: 같은 순서 계약. 위험 큼 |
| 12.13 | #8571 | 실행 중 호스트가 옛 엔진으로의 handoff 를 거절, 단일 사용 grant 필요, allow_downgrade 는 운영자 동의 기록 때만 | C | 게이트웨이 업데이트·되돌리기(zigmini update 의 이전 빌드 복구), allow_downgrade grep 0건 | 추정: 되돌리기로 옛 엔진을 띄우는 경로가 거절될 수 있음. 위험 큼 |
| 12.13 | #8587 | 압축 요약 요청에 도구를 넣지 않고 thinking 을 제한 | A | compaction-port, compaction-long-context, compaction-original-payload | 추정: 요약 요청 구성 변경. 요약 품질·비용 영향(D 도 해당) |
| 12.11-2 | #8338 | 신뢰 안 한 프로젝트의 allow 규칙 무시, 이상한 action 값은 ask | D | rpc-port(permission-system), 작업 permissionPreset(src/work.ts:960) | 추정: worktree 를 신뢰하지 않으면 프로젝트 allow 가 빠져 권한 카드가 늘 수 있음 |
| 12.11-2 | #8514 | grace 를 넘긴 draining 세대가 idle 세션의 새 prompt 를 handoff_preflight_expired 로 거절, 버린 입력은 session-lifecycle 항목을 남기지 않음 | C | src/engine/session-record.ts:5(LIFECYCLE_ENTRY), 게이트웨이에 handoff_preflight_expired 처리 없음(grep 0건) | 확인됨(grep): 새 거절 코드. session-lifecycle 기록 규칙도 바뀜(627 관련) |
| 12.11-2 | #8531 | 긴 호스트가 세션별 loop·터미널 sidecar 상태를 버리고, headless 엔진이 닫은 세션 추적을 멈춤 | A | agent-isolation-t13·t17(loop, terminal) | 추정: E9(닫기 때 정리)와 같은 영역 |
| 12.11 | #8501 | 계획된 handoff 로 끊긴 명령줄·외부 전달 실행이 후속 호스트에서 이어감 | A | restart-contract(재시작 뒤 자동 재개 막기), resume-release-barrier | 추정: 패치가 막는 자동 재개와 반대 방향. 위험 큼 |
| 12.11 | #8511 | `SENPI_RPC_HANDOFF_RETIRE_MS` 넘긴 draining 세대 은퇴, host stop --all | D | 게이트웨이 업데이트 handoff | 추정: 오래 걸린 작업이 있는 업데이트에서 옛 세대가 스스로 끝남 |
| 12.10 | #7106 | 끊긴 세션을 재개하는 상대가 사이의 Stop·부모 hold 를 넘어 턴을 시작하지 못함 | A | resume-release-barrier, agent-isolation-t18(Stop), restart-contract | 추정: 같은 재개·Stop 경로. 일부 B 후보 |
| 12.10 | - | get_entries 의 leafId 를 읽기 시작 시점 값으로 보고 | C | src/hub.ts:4799(appendLedger 에 result.leafId), src/agent/collaboration-session.ts:150-153, src/omo/session-entries.ts | 추정: 페이지 읽기 중 붙은 항목이 leafId 에 안 잡힘. 게이트웨이 원장 갱신 시험 필요 |

## 전체 표

| version | PR/issue # | 요약 | 분류 | 겹치는 패치·게이트웨이 파일 | 근거(확인됨/추정) |
|---|---|---|---|---|---|
| 12.15-7 | #8784 | 다시 연 세션의 내용 없는 구조를 경계 이어가기 검사에서 모델 메시지 변환기에 넣지 않음 | A | restart-contract, session-held-reopen(다시 열기 경로), compaction-original(resume-slice) 근처 | 추정: 다시 열기·이어가기 경로라 겹칠 수 있음. 변경 기록 문구만 확인 |
| 12.15-7 | #8785 | 긴 도구 호출(큰 apply_patch) 스트리밍 때 인자 전체 재직렬화를 멈춤 | E | 없음 | 확인됨(문구): TUI CPU·메모리 개선 |
| 12.15-5 | #8771 | `host session steer`가 턴이 없는 세션(백그라운드 대기 포함)에서 바로 턴을 시작 | D | 게이트웨이는 RPC prompt + streamingBehavior "steer" 사용(src/work.ts:875, src/hub.ts:3501) | 추정: CLI 명령 변경. RPC prompt 경로도 같은 전달 코드를 쓰면 대기 중 세션의 steer 동작이 바뀜. 시험 필요 |
| 12.15-4 | #8710 | 파일 경로 권한 판정의 반복 작업 감소(경로 탐색·automount 재사용) | A | rpc-port, review-policy(permission-system/parsers.js), agent-isolation-t02~t19(dispatch.js) | 추정: 같은 permission-system 폴더. 판정 결과는 같다고 적힘(확인됨: 문구) |
| 12.15-4 | #8711 | 새 빌드 첫 실행 때 짧은 자식 프로세스에서 런타임을 미리 준비 | D | compile-cache-env(host-daemon-env.js), 브리지 엔진 시작 시간 | 추정: 첫 시작 시간과 프로세스 수가 바뀜 |
| 12.15-4 | #8711 | 확장 import 뒤 es-module-lexer 힙 해제 | C | 확장 로딩(--extension: host/omo-bridge/*.ts 확장들) | 확인됨(문구): 메모리만 바뀜. 동작 계약 변화는 없을 것(추정) |
| 12.15-4 | #8711 | Bun에서 undici를 webfetch 첫 사용 때 로드 | E | 없음 | 확인됨(문구): 지연 로드만 |
| 12.15-4 | #8712 | 스트리밍 델타당 CPU 감소, 확장 핸들러 예산 타이머를 비동기로 남은 핸들러에만 시작 | A | settle-order, compaction-recovery·t09·t17(core/extensions/runner.js 패치) | 추정: runner.js 를 같이 고침. 핸들러 순서가 바뀌면 settle-order 영향 |
| 12.15-4 | #8713 | TUI 프레임 CPU 감소 | E | 없음 | 확인됨(문구): TUI |
| 12.15-4 | #8770 | TUI 기록 화면이 매 프레임 전체를 다시 걷지 않음 | E | 없음 | 확인됨(문구): TUI |
| 12.15-4 | #6552 | 항상 생각하는 모델이 thinking-off를 거절하면 제목 요청을 reasoning 켜고 재시도 | D | 작업 세션은 auto_title:false(src/work.ts:960) | 확인됨(코드): 작업 세션은 해당 없음. 메인 세션 제목 비용은 약간 늘 수 있음(추정) |
| 12.15-4 | #8637 | 세대 교체 중 은퇴하는 호스트에 붙은 클라이언트가 연결 종료 전 항상 `session_closed { reason: "handoff_parked" }`를 받음 | C | src/work.ts:1350, src/omo/generations.ts:343(합성 handoff_parked), src/work-watch.ts:631, src/housekeeping/reconcile/work.ts:54 | 확인됨(코드): 게이트웨이는 이미 handoff_parked 를 '닫힘 아님'으로 다룸. 진짜 이벤트와 합성 이벤트가 둘 다 오는 순서는 시험 필요(추정) |
| 12.15-4 | #8639 | 전체 허용·external_directory=allow 가 경로처럼 보이지만 풀 수 없는 bash 인자를 판정 | A | review-policy(permission-system/parsers.js), rpc-port(permission-system) | 추정: parsers.js 를 review-policy 가 고침. 패치 재적용 충돌 가능 |
| 12.15-4 | #8708 | 확장이 턴을 잡은 채 종료 예산을 넘기면 끝난 메시지를 세션 파일에 먼저 씀 | A | settle-order, restart-contract(session-router-close.js) | 추정: 닫기 경로. 627(기록 끝 읽기)에서 마지막 줄 종류가 바뀔 수 있음 |
| 12.15-4 | #8713 | 턴 끝 알림이 Working dock 을 한 프레임에 바꿈 | E | 없음 | 확인됨(문구): TUI |
| 12.15-4 | #8758 | GPT-6.3/6.2 Astra 사용 한도 때 Claude Opus 5.5 로 fallback, fallback 없으면 `retry_fallback_unavailable` 경고 | D | provider-failover, account-hold-recheck. 게이트웨이에 retry_fallback_unavailable 처리 없음(grep 0건) | 확인됨(문구+grep): GPT 구독 한도 때 Claude 로 넘어가 다른 계정·비용을 쓸 수 있음. 위험 큼 |
| 12.15-4 | #8763 | 계정 로그아웃이 그 계정으로 도는 턴을 먼저 중단 | C | rpc-login(auth-storage.js, credential-accounts.js), src/accounts/service.ts:337(account_remove) | 추정: 게이트웨이 계정 제거가 진행 중 작업 턴을 끊게 됨. 계정 화면 안내 필요 |
| 12.15-4 | #8765 | Windows named pipe 호스트 신원 증명 | E | 없음 | 확인됨(문구): Windows 전용 |
| 12.15-4 | #8768 | OS가 답하지 않는 경로(macOS 보호 폴더, 멈춘 마운트)의 read/ls/write/edit 가 몇 초 안에 실패 | D | agent-isolation 도구 권한과 무관. 버그 396(TCC) 계열과 관련 | 추정: 맥 보호 폴더 접근이 30분 멈춤 대신 오류가 됨. 좋은 쪽 변화 |
| 12.15-4 | omo#14017 | 첫 턴 todo 안내 문구를 모든 공급자에 보냄 | D | 프롬프트(시스템 지시문) | 확인됨(문구): 모든 모델 프롬프트가 조금 바뀜 |
| 12.15-2 | #8633 | 긴 세션 메모리 절약(기록 조각 해제, idle settle 때 메시지 문자열을 디스크로) | A | settle-order(agent-session.js idle settle), compaction-original(원래 입력 보호) | 추정: 런타임 메시지를 디스크에서 다시 읽음. 보호한 원래 입력이 같은지 시험 필요 |
| 12.15-2 | #8633 | 메모리 보고서 항목 추가, heap snapshot 분석 스크립트 | E | 없음 | 확인됨(문구): 진단 도구 |
| 12.15-2 | - | GPT-6 Astra 가 GPT-6.2 와 같은 compact read-first 핵심 프롬프트 사용 | D | 프롬프트 | 확인됨(문구): 이름·라우팅은 그대로, 프롬프트만 바뀜 |
| 12.15-2 | - | 모델 변경 뒤 자동 프롬프트 재개가 컨텍스트 여유를 되찾고, 예산이 같으면 압축 블록을 버리지 않음 | A | compaction-long-context, compaction-original, resume-release-barrier | 추정: 모델 바꾼 뒤 재개·압축 경로. 같은 agent-session.js 영역 |
| 12.15-2 | #7324 | 네이티브 tool search 기본값: Claude Mythos 켬, anthropic id 게이트웨이 끔 | D | agent-isolation-t09(tool-search/native-search.js) | 확인됨(패치 목록): t09 가 native-search.js 를 고침. 기본값 변화로 도구 목록 달라짐 |
| 12.15-2 | #7551 | session.log 등 로그에 설정 참조로 풀린 값을 쓰지 않음 | A | compaction-original(compaction/log.js) | 추정: compaction.log 를 패치가 고침. 비밀 노출 줄어듦(좋음) |
| 12.15-2 | #8498 | SSE 발견을 거부하는 옛 MCP 서버 연결 | E | 없음 | 확인됨(문구): MCP 연결 호환 |
| 12.15-2 | #8638 | 빠른 훅 상태 줄 깜빡임 제거 | E | 없음 | 확인됨(문구): TUI |
| 12.15-2 | #8723 | todo 갱신 때 모델에는 진행 요약만 보내고 전체 목록은 세션 기록에 유지 | D | src/housekeeping/reconcile/stall.ts:111(todo 열린 항목 판단) | 추정: 세션 기록에 전체 목록이 남으므로 게이트웨이 판단은 유지. 모델이 보는 내용은 바뀜 |
| 12.15-2 | #8721 | RPC 상태 구독자가 마지막 연결이 떠날 때 non-retained 세션 닫힘을 봄 | C | src/hub.ts:4172, src/update/handoff-system.ts:99(retain_on_disconnect:false 로 열기) | 추정: 게이트웨이가 retain false 로 연 세션에서 새 session_closed 를 받을 수 있음. 작업 세션은 retain true(src/work.ts:960) |
| 12.15-2 | #8726 | handoff 중 idle 확인·턴 대기 CPU 감소 | D | restart-contract, session-held-reopen(handoff 경로) | 추정: 성능만 |
| 12.15-2 | omo#14017 | Anthropic 첫 턴 todo 계획 문구 명확화, 텍스트 응답의 도구 수 기록 | D | 프롬프트 | 확인됨(문구) |
| 12.15-2 | #8732 | 마지막 연결이 닫혀도 관계없는 RPC 클라이언트에 close 이벤트를 보내지 않음 | C | host/omo-bridge/bridge.ts:368, :410(session_closed 로 대기 카드 정리) | 확인됨(코드): 브리지는 session_closed 로 카드 기록을 지움. 남의 close 가 안 오면 좋은 쪽. 다만 그 신호에 기대던 정리가 있으면 사라짐(추정) |
| 12.15-2 | #8739 | 더 넓은 모델로 바꾼 뒤 막힌 프롬프트 재개 때 기록을 두 번 재지 않음 | A | compaction-long-context | 추정: 같은 크기 판정 경로 |
| 12.15-2 | #8730 | parked 세션이 많을 때 list_sessions 폴링 CPU 감소 | C | src/accounts/service.ts:470, :627, src/agent/collaboration-session.ts:67, :140 | 추정: 응답 모양 변화 없음(문구). 성능만 |
| 12.15-2 | #8731 | 큰 세션의 get_entries 폴링 CPU 감소 | C | src/hub.ts:4793, :4810, src/omo/session-entries.ts | 추정: 모양 변화 없음(문구) |
| 12.15-2 | #8743 | 최근 항목 읽기와 전체 기록 읽기가 한 스트림 경로를 씀, 꼬리 읽기 상한 유지 | C | src/omo/session-entries.ts:14-32(nextSince·next_before 페이지), src/agent/collaboration-session.ts:142 | 추정: 페이지 커서 동작이 바뀌면 게이트웨이 기록 읽기 영향. 627 의 기록 끝 읽기와도 같은 주제 |
| 12.15-2 | #8747 | 깊게 중첩된 도구 결과가 idle·복원 때 스택 넘침을 내지 않음 | D | settle-order(idle settle) | 추정: 안정성 개선 |
| 12.15 | #8714 | 세션 전용 모델 변경을 추적하고, 다시 연결 뒤 parked 세션을 열지 않고 결과를 읽음 | C | thinking-scope, 게이트웨이 set_model 사용(context.md C 목록) | 추정: 추가 기능. 게이트웨이 모델 변경 결과 확인에 쓸 수 있음 |
| 12.15 | #7163 | Bun 1.4.5 로 빌드·시험, 네이티브 모듈 Rust 의존성 갱신 | D | compile-cache-env, 런타임 | 추정: 런타임 버전 차이. 게이트웨이 Bun 과 맞는지 확인 필요 |
| 12.15 | #8718 | 추적 모델 변경이 차가운 카탈로그를 비동기로 기다림 | C | thinking-scope, set_model 경로 | 추정 |
| 12.14-5 | #8704 | `SENPI_DELIVERY_TIMING=1` 진단(stderr) | E | 없음 | 확인됨(문구): 켤 때만 동작 |
| 12.14-4 | #8659 | 소유자가 떠나면 관찰 클라이언트가 남아도 RPC shard 종료 가능 | A | restart-contract(host-gc.js) | 추정: 브리지가 관찰만 하는 연결이면 호스트가 먼저 끝날 수 있음 |
| 12.14-4 | #8660 | 네이티브 tool search 설정이 닫힌 worker 콜백을 붙잡지 않음 | A | agent-isolation-t09(native-search.js) | 추정: 같은 파일 |
| 12.14-4 | #8662 | 세션 목록 요청당 공유 힙을 한 번만 읽음 | C | list_sessions 사용처(위 #8730 과 같음) | 추정: 성능만 |
| 12.14-4 | #8686 | 재개·압축된 세션이 옛 텍스트 도구 호출을 반복할 행동으로 보이지 않게 함 | A | compaction-original(resume-slice.js), compaction-port | 추정: 압축 뒤 요청 구성 변경. 원래 입력 보호와 겹침 |
| 12.14-4 | #8695 | 1초 미만 생각 표시 | E | 없음 | 확인됨(문구): TUI |
| 12.14-4 | #8696 | 확장 명령에서 paused 세션 교체 시 옛 세션 hold 복원·낡은 확장 컨텍스트 보고 제거 | A | resume-release-barrier(engine-turn-hold.js), agent-isolation-t18 | 추정: 강제 교체(세션 바꾸기)와 같은 영역 |
| 12.14-4 | #8698 | 질문 시간초과에 한국어 문구를 붙이지 않음 | A | rpc-port(ask-user pending.js·resume.js), required-question-safe-point | 추정: ask-user 를 rpc-port 가 고침. 문구 충돌 가능 |
| 12.14-4 | #8703 | 실행 중 `/model --custom provider/id`, 추정 컨텍스트 창 표시 | E | 없음 | 확인됨(문구): TUI 명령 |
| 12.14-3 | #8656 | 세션 닫기가 다른 기록자가 저장한 메시지를 버리지 않음, 없는 파일을 헤더 없이 다시 만들지 않음, 옛 파일은 이전 준비 못 하면 그대로 둠 | C | restart-contract·required-question-safe-point(session-router-close.js), 세션 파일 형식(thread schema), append_session_entry 사용 | 추정: 게이트웨이·확장이 쓰는 기록과 닫기 순서가 바뀜. 627(닫힌 뒤 끝난 답 기록)에 직접 관련 |
| 12.14-3 | #8683 | 핫 리로드 중 대기 설정 변경이 턴 완료 핸들러를 무효화하지 않음 | D | settle-order | 추정 |
| 12.14-2 | #8658 | 같은 폴더의 task worker 들이 한 RPC 호스트에서 stdio MCP 서버를 같이 씀 | A | agent-isolation-t05·t08·t10(mcp/index.js), 하위 작업(task worker) | 추정: worker 끼리 MCP 공유. 격리 패치의 MCP 제한과 충돌 가능 |
| 12.14-2 | #8661 | 큰 MCP 카탈로그로 worker 열 때 도구 등록부 재구성 감소 | A | agent-isolation-t05·t08(mcp/index.js) | 추정: 같은 파일 |
| 12.14 | #8646 | 세션이 끝나면 터미널 복원 기록을 해제, 옛 세션 닫기가 새 복원 대기를 끝내지 않음 | A | agent-isolation-t13(terminal/restore-handlers.js, restore-session.js) | 추정: E7·E9(터미널 항목, close_session 정리)와 같은 영역 |
| 12.14 | #8649 | 세션 교체가 대기 중 하위 작업 폴링에서 StaleExtensionContextError 를 내거나 새 세션을 바꾸지 않음 | C | test/fixtures/managed-call-native.ts:163(StaleExtensionContextError 기대), host/omo-bridge/continuity-control.ts(교체 이어가기) | 추정: 강제 교체 뒤 하위 작업 폴링 동작이 바뀜. 629·633 과 직접 관련 |
| 12.14 | #8652 | 최종 닫기 때 세션별 상태 기록 해제, 마지막 상태는 유지 | C | host/omo-bridge/bridge.ts:217(session_status) | 추정: 마지막 상태가 남는다고 적힘(문구) |
| 12.14 | #8663 | handoff 반복 스캔 감소, host status 에 restoring 표시, dormant 행이 기록 시각 유지 | A | restart-contract(dormant 행·host-handover-reopen.js), session-held-reopen | 추정: 5.1.100 검토의 #7976 dormant 행과 같은 영역 |
| 12.13-7 | #8629 | Claude 구독 턴이 cache_control 블록 5개 400 오류로 실패하지 않음, 해당 세션은 한 번 다시 seed | A | provider-port, compaction-original-payload(anthropic-subscription stream.js·session-stream.js) | 확인됨(패치 목록): 두 패치가 같은 파일을 고침. 충돌 위험 큼 |
| 12.13-6 | #8625 | hand 의 eval cell 에서 completion() smol/slow 단계가 다시 동작 | E | 없음 | 추정: hand(기기) 모드. 게이트웨이 미사용 |
| 12.13-5 | #8417 | 에이전트 셸이 세션 환경만 정확히 받음(지운 변수가 OS 환경으로 새지 않음) | A | git-guard-env, compile-cache-env(환경 전달), agent-isolation-t07(bash.js, terminal spawn.js) | 추정: 패치가 일부러 넘기는 변수가 세션 환경에 있어야 함. 없으면 빠질 수 있음 |
| 12.13-3 | #8405 | 답 없는 질문만 기다리는 goal 은 자동 알림 두 번 뒤 멈춤 | A | agent-isolation-t17(goal), required-question-safe-point, src/engine/provider-retry.ts:31(goal_blocked) | 추정: goal 대기 종류가 바뀌면 게이트웨이 대기 판정 영향 |
| 12.13-3 | #8612 | ttlMs:0 MCP 서버가 매초 목록 갱신하지 않음 | A | agent-isolation-t05·t08(mcp/index.js) | 추정: 같은 파일, 성능만 |
| 12.13-2 | #6511 | 실행 중 Claude 구독 세션이 같은 계정 폴더의 새 로그인을 집어 씀, 보내기 전 만료 확인 | A | provider-port, account-hold-recheck, rpc-login(auth-storage.js) | 추정: 공유 인증(~/.omo/agent) 읽기 시점 변화 |
| 12.13-2 | #8136 | 비동기 질문 답에 `details: { origin: "ask-user-answer", requestId }` 저장 | C | rpc-port(ask-user 패치), 게이트웨이 grep 0건 | 확인됨(grep): 게이트웨이는 아직 이 값을 쓰지 않음. 추가 필드 |
| 12.13-2 | #8202 | RPC 호스트 자식이 내부 키를 전용 FD(`SENPI_RPC_INTERNAL_KEY_FD`)로 읽음 | C | compile-cache-env·git-guard-env(host-daemon-env.js 환경 허용 목록) | 추정: 패치가 데몬 환경을 고르는 곳에 이 변수가 빠지면 호스트 시작 실패 가능. 위험 중간 |
| 12.13-2 | #8204 | re-link 뒤 남은 중복 Claude 계정 폴더를 Claude CLI 로 로그아웃하고 지움 | D | provider-port(credential-accounts.js), rpc-login, src/accounts/service.ts | 추정: 엔진이 계정 폴더를 스스로 지움. 게이트웨이 계정 목록과 어긋날 수 있음 |
| 12.13-2 | #8251 | 세션 시스템 프롬프트에 그 세션이 선언한 MCP 서버 안내만 넣음 | A | agent-isolation-t08·t10(MCP 제한) | 추정: 격리 패치가 하던 일의 일부를 덮음. B 후보는 증명 필요 |
| 12.13-2 | #8325 | `set_project_setting` 허용 목록과 형 검사, 그 외 키는 권한 판정 | E | 게이트웨이 미사용(grep: 순정 fixture 에만 있음) | 확인됨(grep) |
| 12.13-2 | #8404 | 대기 중 web_search 가 rate-limit 된 무료 엔진을 건너뜀 | A | agent-isolation-t08(websearch/search.js) | 확인됨(패치 목록): 같은 파일 |
| 12.13-2 | #8536 | draining 호스트에 마지막 턴 뒤 들어온 입력을 후속 호스트에서 확장 시작 뒤 한 번 실행, 못 넘기면 거절 | C | restart-contract, session-held-reopen, src/update/handoff-system.ts(업데이트 handoff) | 추정: 업데이트 중 보낸 입력 처리 방식이 바뀜. 거절 응답을 게이트웨이가 다루는지 확인 필요 |
| 12.13-2 | #8598 | 작업 폴더가 지워진 세션도 닫기·unload 가능 | C | restart-contract·required-question-safe-point(session-router-close.js), worktree 정리 | 추정: 좋은 쪽. 휴지통으로 옮긴 worktree 세션 닫기 실패가 줄어듦 |
| 12.13-2 | #8609 | list_sessions 가 세션 파일을 다시 읽지 않고 답함 | C | restart-contract(dormant 행), list_sessions 사용처 | 추정: 행 값의 신선도가 바뀔 수 있음 |
| 12.13-2 | #8610 | 프로젝트 설정 쓰기·Claude 계정 정리의 동기 읽기 감소 | D | rpc-login, provider-port | 추정: 성능만 |
| 12.13 | #8557 | `retry.modelConfigFallback`(기본 꺼짐) 설정 오류 때 다음 fallback 단계로 | D | provider-failover | 확인됨(문구): 기본 꺼짐이라 지금 동작 변화 없음 |
| 12.13 | #8564 | GPT-6.3 Astra medium 을 추천 모델 GPT 행 맨 위에 | D | 모델 목록(게이트웨이 모델 선택 화면) | 확인됨(문구) |
| 12.13 | #8563 | GPT-6.3 전용 프롬프트 preset, renderedRuleIds 보고 | D | 프롬프트 | 확인됨(문구), 게이트웨이 grep 0건 |
| 12.13 | #8586 | `host ensure\|handoff --launch-spec` 의 core.no_extensions, 맞지 않으면 profile_isolation_unmet | C | 확장 로딩(--extension), 게이트웨이는 launch-spec 미사용(grep 0건) | 확인됨(grep): 지금은 영향 없음. 확장 로딩 계약의 새 선택지 |
| 12.13 | #8596 | Linux 릴리스 준비 러너 | E | 없음 | 확인됨(문구): upstream CI |
| 12.13 | #8499 | 공유 RPC 호스트가 단독 TUI 세션을 park 하지 않음 | D | restart-contract | 추정: 이 맥에서 TUI 세션과 게이트웨이 호스트가 같은 경우만 |
| 12.13 | #8520 | 쓰기 펜스로 취소한 holder 기록을 holder 복구가 되살리지 않음 | A | session-held-reopen, restart-contract | 추정: 같은 holder 기록 영역. 강제 교체 뒤 명령 거절이 줄어듦 |
| 12.13 | #8527 | senpi 시험 실행에서 HOME 을 바꾼 Bun 프로세스도 실제 설정 폴더 사용 거부 | E | 없음 | 추정: senpi 자체 시험용 가드 |
| 12.13 | #8533 | clientMessageId 가 `host:` 로 시작하면 prompt/steer/follow_up 거절 | C | rpc-port(client-message-identity.js), src/work.ts:875(clientInputId: command.id) | 추정: 게이트웨이 id 가 host: 로 시작하지 않으면 무관 |
| 12.13 | #8515 | 호스트 stderr.log 줄마다 시각·세대 id·pid | E | 게이트웨이 grep 0건 | 확인됨(grep) |
| 12.13 | #8542 | 압축 갱신 프롬프트가 `$'` 등 특수 문자열을 그대로 둠 | A | compaction-original(prompts.js, task-intent.js) | 확인됨(패치 목록): 같은 파일. 일부 B 후보(요약 잘림 문제) |
| 12.13 | #8542 | HTML 내보내기의 highlight.js 원문 유지 | E | 없음 | 확인됨(문구) |
| 12.13 | #8542 | @mcp 본문·경로 등 `$` 문자열 원문 유지 | E | 없음 | 확인됨(문구) |
| 12.13 | #8546 | MCP 등록이 다른 확장의 mcp_ 접두 도구를 끄지 않음 | A | agent-isolation-t08·t10(mcp/index.js) | 추정 |
| 12.13 | #8552 | 세대 handoff 가 idle 보존 세션을 후속 호스트에서 모두 열지 않음, 부를 때 엶 | A | restart-contract(host-handover-reopen.js), session-held-reopen, 게이트웨이 업데이트 handoff | 추정: 업데이트 뒤 세션이 바로 안 열림. 위험 큼 |
| 12.13 | #8553 | pre-auth 2초를 넘긴 호스트가 늦은 연결을 처리, 조용한 상대는 host_busy(retry_after_ms)로 거절 | C | test/contract/agent-thread-ownership.contract.test.ts:276(host_unavailable 기대), 게이트웨이에 host_busy 처리 없음(grep 0건) | 확인됨(grep): 새 거절 코드를 게이트웨이가 모름 |
| 12.13 | #4230 | Windows 백그라운드 데몬 | E | 없음 | 확인됨(문구): Windows |
| 12.13 | #6425 | 턴 끝 settle 중 보낸 메시지를 대기(Follow-up)로 보이고 settle 뒤 순서대로 시작 | A | settle-order(agent_settled 순서), 게이트웨이 agent_settled 처리(src/work.ts:1309) | 추정: 같은 순서 계약. 위험 큼 |
| 12.13 | #8558 | hand 전송 닫기 | E | 없음 | 추정: hand 모드 |
| 12.13 | #8559 | 자격·설정·신뢰 저장소 잠금을 자기 토큰일 때만 해제 | D | 공유 인증 ~/.omo/agent | 확인됨(문구): 맥 잠자기 뒤 잠금 꼬임 감소 |
| 12.13 | #8567 | MCP 환경 허가 저장소 잠금 유지 | E | 없음 | 추정 |
| 12.13 | #8571 | 실행 중 호스트가 옛 엔진으로의 handoff 를 거절, 단일 사용 grant 필요, allow_downgrade 는 운영자 동의 기록 때만 | C | 게이트웨이 업데이트·되돌리기(zigmini update 의 이전 빌드 복구), allow_downgrade grep 0건 | 추정: 되돌리기로 옛 엔진을 띄우는 경로가 거절될 수 있음. 위험 큼 |
| 12.13 | #8574 | import graph 시험 예산 | E | 없음 | 확인됨(문구): upstream 시험 |
| 12.13 | #8577 | 핫픽스 CHANGELOG 절 복구 | E | 없음 | 확인됨(문구): 릴리스 도구 |
| 12.13 | #8581 | gitleaks 검사 범위 | E | 없음 | 확인됨(문구): 릴리스 도구 |
| 12.13 | #8587 | 압축 요약 요청에 도구를 넣지 않고 thinking 을 제한 | A | compaction-port, compaction-long-context, compaction-original-payload | 추정: 요약 요청 구성 변경. 요약 품질·비용 영향(D 도 해당) |
| 12.13 | #8591 | RPC 세션 명령이 잠금 토큰 없이 바로 해제, holder 기록에 경로 재사용 | A | session-held-reopen, restart-contract | 추정 |
| 12.13 | #8593 | macOS Bun RPC 데몬이 setuid ps 없이 프로세스 소유 확인 | D | 없음 | 확인됨(문구): Seatbelt 환경 개선 |
| 12.11-2 | #8338 | 신뢰 안 한 프로젝트의 allow 규칙 무시, 이상한 action 값은 ask | D | rpc-port(permission-system), 작업 permissionPreset(src/work.ts:960) | 추정: worktree 를 신뢰하지 않으면 프로젝트 allow 가 빠져 권한 카드가 늘 수 있음 |
| 12.11-2 | #8514 | grace 를 넘긴 draining 세대가 idle 세션의 새 prompt 를 handoff_preflight_expired 로 거절, 버린 입력은 session-lifecycle 항목을 남기지 않음 | C | src/engine/session-record.ts:5(LIFECYCLE_ENTRY), 게이트웨이에 handoff_preflight_expired 처리 없음(grep 0건) | 확인됨(grep): 새 거절 코드. session-lifecycle 기록 규칙도 바뀜(627 관련) |
| 12.11-2 | #8528 | prompt cache keep-alive 가 문맥 사본을 붙잡지 않음 | E | 없음 | 추정: 메모리만 |
| 12.11-2 | #8529 | 긴 요약 스트림 등이 리스너를 붙잡지 않음 | A | compaction-recovery·provider-failover(speculative-summary.js) | 추정: 같은 파일 |
| 12.11-2 | #8531 | 긴 호스트가 세션별 loop·터미널 sidecar 상태를 버리고, headless 엔진이 닫은 세션 추적을 멈춤 | A | agent-isolation-t13·t17(loop, terminal) | 추정: E9(닫기 때 정리)와 같은 영역 |
| 12.11-2 | #8526 | 시험 가드가 대소문자 변형 설정 폴더도 거부 | E | 없음 | 추정: senpi 자체 시험 |
| 12.11 | #8482 | 두 줄 footer 확장 예시 | E | 없음 | 확인됨(문구): 예시 |
| 12.11 | #8488 | Google 사용자별 quota 공급자(기본 꺼짐) | E | 없음 | 확인됨(문구): 앱이 켤 때만 |
| 12.11 | - | MCP 리소스 목록 호출 반복 중단 | A | agent-isolation-t08(mcp/resources.js) | 추정: 같은 파일 |
| 12.11 | #8361 | `senpi --hand` 장치 전송 8개 상한 | E | 없음 | 추정: hand 모드 |
| 12.11 | #8492 | protobufjs 7.6.6(보안 권고) | E | 없음 | 확인됨(문구) |
| 12.11 | #8501 | 계획된 handoff 로 끊긴 명령줄·외부 전달 실행이 후속 호스트에서 이어감 | A | restart-contract(재시작 뒤 자동 재개 막기), resume-release-barrier | 추정: 패치가 막는 자동 재개와 반대 방향. 위험 큼 |
| 12.11 | #8510 | holder 기록이 지워지면 다시 게시 | A | session-held-reopen | 추정 |
| 12.11 | #8511 | `SENPI_RPC_HANDOFF_RETIRE_MS` 넘긴 draining 세대 은퇴, host stop --all | D | 게이트웨이 업데이트 handoff | 추정: 오래 걸린 작업이 있는 업데이트에서 옛 세대가 스스로 끝남 |
| 12.10 | - | 터미널 제어 소켓 대체 폴더를 symlink 따라가지 않고 검사 | E | 없음 | 확인됨(문구): 보안 강화 |
| 12.10 | #7106 | 끊긴 세션을 재개하는 상대가 사이의 Stop·부모 hold 를 넘어 턴을 시작하지 못함 | A | resume-release-barrier, agent-isolation-t18(Stop), restart-contract | 추정: 같은 재개·Stop 경로. 일부 B 후보 |
| 12.10 | - | get_entries 의 leafId 를 읽기 시작 시점 값으로 보고 | C | src/hub.ts:4799(appendLedger 에 result.leafId), src/agent/collaboration-session.ts:150-153, src/omo/session-entries.ts | 추정: 페이지 읽기 중 붙은 항목이 leafId 에 안 잡힘. 게이트웨이 원장 갱신 시험 필요 |
