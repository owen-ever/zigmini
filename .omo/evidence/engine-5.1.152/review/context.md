# 엔진 변경 기록 검토 공통 맥락 (작업 c1c1b1b8)

- 지금 고정 엔진: omo-ai 5.1.79, senpi 2026.11.18-3, 저장 형식(thread schema) 14. 대상: omo-ai 5.1.152, senpi 2026.12.18-4, 저장 형식 20.
- 12-06에 5.1.100(senpi 2026.12.5)까지 이미 검토함: ~/Developer/zigmini-gateway-wt/engine-5.1.100-review-17c0c021/.omo/evidence/engine-5.1.100/changelog-review.md (3절 패치 표, 5절 C 계약, 6절 D 기본값). 이번 검토는 그 뒤 구간만 봅니다. 형식은 그 폴더의 review/senpi-c.md, review/omo-releases.md 를 따릅니다.
- 순정 대상 설치본: ~/Documents/zigmini-output/tmp/engine-c1c1b1b8/p152/node_modules (senpi CHANGELOG: @code-yeongyu/senpi/CHANGELOG.md, omo-ai CHANGELOG: omo-ai/plugin/CHANGELOG.md). 순정 5.1.79: ~/Documents/zigmini-output/tmp/engine-c1c1b1b8/p79/node_modules.
- 게이트웨이 저장소(읽기만): ~/Developer/zigmini-gateway-wt/engine-5.1.152-c1c1b1b8 . 엔진 패치 40개 목록과 설명: host/omo-check/patches/README.md, 매니페스트 host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json.
- 패치 40개(이름: 하는 일): rpc-port(RPC 연동, clientInputId/originalInput, 질문·권한 카드), compaction-port(압축 연동), provider-port(공급자 연동), runtime-compat, compaction-recovery(압축 실패 복구), provider-failover(크레딧·요약 한도 분리), compaction-long-context(200k 넘는 요약 모델), memory-receipts(동의 영수증 없는 메모리), agent-tool-authority(등록 에이전트 도구 권한), thinking-scope(세션별 thinking level), compaction-original(+payload, 원래 입력 보호), settle-order(agent_settled 순서), restart-contract(재시작 뒤 자동 재개·주차 막기), init-deep-advisor, compile-cache-env, resume-release-barrier, account-hold-recheck, review-policy(omo-task.js), git-guard-env(git 훅 경로 환경 가드), required-question-safe-point, session-held-reopen, git-master-original, agent-isolation-t02~t19(등록 에이전트 격리: 도구·스킬·MCP·이미지·terminal·goal/loop/schedule·session_stop·eval 제한), rpc-login(RPC 로그인).
- 특히 볼 것:
  - 버그 627(부모 세션이 닫힌 동안 끝난 category 하위 작업의 답이 사라짐): 원인은 omo-task.js 의 기록 끝 거꾸로 읽기가 custom session-lifecycle 줄에서 멈추는 것. 5.1.91부터 건너뛸 종류에 session-lifecycle·work-custody·child-lifecycle 이 들어감(문자열만 확인).
  - 버그 629(강제 교체로 다시 연결한 하위 작업이 다음 교체에서 빠짐): 세션을 닫을 때 parent_session_id 가 그 세션인 하위 작업만 넘김(rpc_detached). all_scope task_send 로 되살린 하위 작업은 다음 세션 닫기 때 넘겨지지 않아 not_continuable.
  - 버그 633(강제 교체가 시작 중인 하위 작업을 다시 연결 못 함): 부모 세션 닫을 때 settleLaunchesForShutdown(5초)만 기다림.
  - 강제 교체가 기대는 엔진 동작 E1~E10: 저장소 .omo/evidence/force-rotate-6f7ef2d9/engine-behavior.md.
  - C 계약 목록: RPC 명령·이벤트(open_session, get_state, list_sessions, set_model, set_thinking_level, compact, append_session_entry, session_status, compaction_end 등), retain_on_disconnect, promptSurface "app", clientInputId/originalInput, 세션 파일 형식(thread schema), 질문·권한 카드, 공유 인증 ~/.omo/agent(auth, settings, state.json), 모델 목록, 확장 로딩(--extension, model-control.ts), git 훅 경로, task_send/all_scope/task_output, wake_source_state.

## 분류
| 분류 | 뜻 |
|---|---|
| A 겹침 | zgw 패치가 바꾼 파일·기능을 upstream도 바꿈 (어느 패치와 겹치는지 적기) |
| B 흡수 | upstream이 zgw 패치와 같은 문제를 고침 (흡수 후보, 근거) |
| C 계약 | 게이트웨이가 쓰는 엔진 계약이 바뀜 (게이트웨이 파일:줄 영향) |
| D 기본값 | 기본 모델, 프롬프트, fallback, 재시도, 압축 정책 등 운영 동작 변화 |
| E 무관 | 터미널 UI, Windows 등 (근거 한 줄) |
