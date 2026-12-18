# omo-ai 변경 기록 검토 B: 5.1.129 ~ 5.1.101

- 범위: ~/Documents/zigmini-output/tmp/engine-c1c1b1b8/p152/node_modules/omo-ai/plugin/CHANGELOG.md 293~648줄 (5.1.129부터 5.1.101까지). 5.1.100 이하는 이미 검토함.
- 검토 기준: review/context.md 분류 A~E. 게이트웨이 근거는 ~/Developer/zigmini-gateway-wt/engine-5.1.152-c1c1b1b8 에서 rg로 찾음(node_modules, .omo 제외).
- 5.1.108 절은 5.1.109 절을 거의 그대로 반복합니다. 한 행으로 묶고 개수에서 뺐습니다.
- 버전 표시가 없는 번호(5.1.128, 5.1.126 등)는 이 파일에 절이 없습니다.

## 요약

- 항목 168개(5.1.108 중복 제외): A 20, B 2, C 19, D 47, E 80.
- 큰 위험 1: 5.1.112(#10799)부터 세션 시작 때 프로젝트 .omo/evidence 안의 30일 넘은 폴더를 지웁니다. 5.1.152 omo.js에서 session_start 훅 "evidence-retention", 기본값 `evidence.retention_days ?? 30`을 확인했습니다(확인됨). 게이트웨이 저장소는 .omo/evidence를 커밋합니다(.gitignore:43, 추적 파일 16792개, 확인됨). 작업 세션이 저장소나 worktree에서 열리면 옛 증거가 작업 트리에서 지워집니다. 교체 전에 `evidence.retention_days: 0`을 넣을 위치(운영자 ~/.omo/omo.jsonc 또는 저장소 .omo/omo.jsonc)를 정해야 합니다(추정: 어느 쪽을 먼저 읽는지 미확인).
- 큰 위험 2: omo-task.js 하위 작업 동작이 여러 번 바뀝니다(#12178 하위 자리 반환, #12173 상한 결과, #16588 중단 하위 작업, #14741 재시작 뒤 대기 입장 정리, #16682 task host 확장 없음, #16792 교체된 세션과 옛 폴링). omo-task.js 패치 6개(t14·t15·t18·t19·review-policy·git-master-original)와 겹치고, 버그 629와 E1·E2 재탐침이 필요합니다(추정).
- 큰 위험 3: 카테고리·모델 기본값 변화. deep-low/deep-high가 deep 하나로 합쳐지고 시작 이전이 저장된 설정을 다시 씁니다(#16627). 공유 ~/.omo 설정을 엔진이 고칠 수 있습니다(추정). 6.3 Astra 기본, gpt-6-luna 폴백, unknown provider 때 다음 모델(#10832)도 함께 바뀝니다.
- 그 밖: thread 도구 답 모양 변화(#16515 전달 이름, #16514 already_closed, #14997 model_switch, #15808 영수증 기한)는 t16 패치와 게이트웨이 계약 시험(test/contract/agent-thread-ownership.contract.test.ts)에 닿습니다. 새 thread 도구 devices·harnesses와 thread_create 기본 권한 확대(#15931)는 에이전트 격리 카탈로그(src/agent/tool-catalog.ts)에서 다시 봐야 합니다.

## 627/629/633/E1~E10 관련

| 대상 | 이 구간의 관련 항목 | 판단 | 근거 |
|---|---|---|---|
| 버그 627 (기록 끝 거꾸로 읽기가 session-lifecycle 줄에서 멈춤) | 이 구간에는 기록 꼬리 읽기·건너뛸 종류를 바꾸는 항목이 없음 | 변화 없음 | 확인됨: 293~648줄에 transcript tail·skip 관련 문장 없음. 건너뛸 종류 추가는 5.1.91(앞 검토 구간) |
| 버그 629 (all_scope로 되살린 하위 작업이 다음 닫기 때 안 넘어감) | #16792 교체된 세션을 옛 하위 작업 폴링이 갱신하지 않음, 닫힌 RPC 핸들 해제. #16588 외부에서 끝난 중단 하위 작업 재시도 해제 | 영향 가능, 재탐침 필요 | 추정: 넘김(rpc_detached) 대상 계산을 직접 고쳤다는 문장은 없음. host/omo-bridge/continuity-control.ts:352 (task_send all_scope), src/hub.ts:3342 |
| 버그 633 (시작 중 하위 작업, settleLaunchesForShutdown 5초) | 이 구간에 관련 문장 없음 | 변화 없음(문서상) | 확인됨: 5.1.152 omo-task.js 정의는 `async settleLaunchesForShutdown(e)`. 호출 값 5초 유지 여부는 미확인(추정). continuity-control.ts:252 |
| E1 task_send all_scope / E6 task_output | 직접 항목 없음. #12173·#12178은 동기 task 결과·자리 | 간접 | 추정 |
| E2 rpc_detached 하위 작업 되살림, 완료 알림 방향 | #16792 | 영향 가능 | 추정: 완료 알림이 새 세션으로 가는지 다시 확인 |
| E3 in-process 하위 작업 대기열 | #14741 재시작 뒤 잃은 대기 입장 정리 | 영향 가능 | 추정 |
| E5 wake_source_state | 항목 없음 | 변화 없음 | 확인됨(문서상) |
| E7 터미널 깨움 항목 | #16799 교체 프로세스와 터미널 대기 메시지 | 간접 | 추정 |
| E8 pi.executeTool | 항목 없음 | 변화 없음 | 확인됨(문서상) |
| E9 close_session | #16832 닫기 때 다른 기록자 메시지 보존 | 영향 가능 | 추정: 닫기 결과가 바뀜 |
| E10 eval 실행 예산 | 항목 없음(senpi-codemode 쪽) | 해당 없음 | 확인됨 |
| task 하위 세션·확장 | #16682 task host 확장 탐색 끔(core.no_extensions) | 영향 가능 | 추정: 하위 작업에 게이트웨이 확장이 필요한지 확인 |
| 세션 닫기·넘기기 | #16832, #16799, #16792 | 영향 가능 | 추정 |
| thread·gateway store 저장 형식 | 저장 형식 번호를 바꾼다는 문장 없음. #16618은 소켓 모듈 분리 | A(t16 위치 이동) | 추정: 형식 14→20은 senpi 쪽 |
| 카테고리 기본값 | #16627 deep 통합, 설정 다시 씀 | D 큼 | 추정 |
| 폴백 사다리 | #10832, #16625, #16537, #13289 | D | 추정 |
| 모델 기본값 | #16625 6.3 Astra, #14704 -fast | D | 추정 |
| 원격 측정 | #11658, #16625(6.3 id), #15994 | D 작음 | 추정 |
| 메모리 | #12358, #15930, #15926, #14787, #11925, #16516, #14779, #15927 등 | A(memory-receipts) 또는 D | 추정 |
| git 훅 | #15926(git config 대신 runtime 파일), #16516(pre-commit과 같은 비밀 판정), #14699(git_master 옛 키 이전) | D | 추정: git-guard-env·git-master-original 재확인 |
| ulw | #10799 evidence 정리, #14750 evidence 무시 규칙, #16262, #11366, #10065, #4744 | D | 확인됨(#10799 코드), 나머지 추정 |

## 항목 표

| version | PR/issue # | 요약 | 분류 | 겹치는 패치·게이트웨이 파일 | 근거(확인됨/추정) |
|---|---|---|---|---|---|
| 5.1.129 | #16855 | 바쁜 스레드가 제출 끝난 뒤 다음 깨움에서 대기 메시지를 받음 | D | thread 대기열(t16 omo-thread-client.js와 같은 영역) | 추정: 스레드 전달 시점 변화 |
| 5.1.127 | #16749/#16751 | 저장소 도구·스키마 생성 검사 | E | - | 확인됨: 사용자 동작 변화 없음이라고 적힘 |
| 5.1.127 | #13285 | OpenCode 설정 스키마 주석 위치 | E | - | 확인됨: 주석만 바뀜 |
| 5.1.127 | #12178 | 막는(blocking) task가 끝나면 하위 자리(maxLiveDescendantsPerRoot=24)를 돌려줌 | A | omo-task.js 패치(t14·t15·t18·t19·review-policy·git-master-original) | 추정: omo-task.js 하위 작업 수 계산 변경. 게이트웨이 grep에 maxLiveDescendants 없음(확인됨) |
| 5.1.127 | #12173 | 턴 상한에 걸린 동기 task가 마지막 답 글을 같이 돌려줌 | A | omo-task.js 패치(t14·t15·t18·t19·review-policy·git-master-original) | 추정: task 결과 본문 형식 변화 |
| 5.1.124 | #13344 | computer-use 적합성 보고서 | E | - | 확인됨: QA 도구만 |
| 5.1.124 | #12807 | 데스크톱 시험 환경 변수 | E | - | 확인됨: 데스크톱 시험만 |
| 5.1.124 | #11366 | boulder.json 임시 파일+이름 바꾸기 저장, 오류 전달 | D | ulw-execute 훅 | 추정: ulw 상태 파일 저장 방식 |
| 5.1.124 | #10065 | Atlas 계획 완료 알림을 계획당 한 번만 보냄 | D | omo.js 훅(어느 패치와 직접 겹치는지 미확인) | 추정: 이어가기 프롬프트 변화 |
| 5.1.124 | #16880 | computer-use v3 SDK 가짜 엔진 | E | - | 확인됨: 데스크톱 통합 변화 없음 |
| 5.1.124 | #16876 | Windows UIA 읽기 | E | - | 확인됨: Windows 전용 |
| 5.1.124 | #16879 | omowright 0.5.1 | E | - | 추정: 게이트웨이 QA는 Aside 사용 |
| 5.1.124 | #16878 | computer-use 커서 경로 | E | - | 확인됨: 화면 조작 전용 |
| 5.1.124 | #16873 | 컴파일 플래그 파일 이동 | E | - | 확인됨: 플래그 같음 |
| 5.1.124 | #15808 | idempotency_key 영수증 보관 기한, receipt_expires_at | C | t16(omo-thread-client.js, gateway-store-worker.mjs); test/contract/agent-thread-ownership.contract.test.ts:259-261 | 확인됨: 게이트웨이 계약 시험이 같은 키 재전송을 씀. 결과 모양 재확인 필요(추정) |
| 5.1.124 | #16877 | computer-use 내부 분리 | E | - | 확인됨: 동작 같음 |
| 5.1.124 | #16753 | doctor --verbose 카테고리 모델 표시 | E | - | 추정: 게이트웨이는 omo doctor 출력을 쓰지 않음 |
| 5.1.124 | #15818 | 스레드 호출 예외는 internal_error 고정 문구, 내용은 로그로 | A | t16 스레드 도구 패치 | 추정: 오류 문구 변화. 게이트웨이 grep에 internal_error 없음(확인됨) |
| 5.1.121 | #16869 | github 스킬 CI 대기 예시 | E | - | 확인됨: 스킬 문서 |
| 5.1.120 | #16832 | 세션을 닫을 때 다른 기록자가 쓴 메시지를 보존, 설정 변경 중 턴 완료 방해 없음 | C | 강제 교체의 세션 닫기(E9), append_session_entry | 추정: 닫기 직전 게이트웨이가 쓴 기록이 남는 쪽으로 바뀜 |
| 5.1.119 | #16799 | 교체 프로세스가 세션을 이미 가진 터미널을 찾으면 대기 메시지 전달 재개 | D | 세션 넘기기 경로 | 추정: 넘기기 때 1분 지연 제거 |
| 5.1.116 | #16792 | 닫힌 RPC 핸들 해제, 교체된 세션을 옛 하위 작업 폴링이 갱신하지 않음 | C | host/omo-bridge/continuity-control.ts:252, src/hub.ts:3342 (E2) | 추정: 버그 629와 강제 교체 다시 연결 경로에 직접 영향. 재탐침 필요 |
| 5.1.116 | #16792 | 같은 폴더 task 작업자가 stdio MCP 서버 공유 | A | omo-task.js 패치(t14·t15·t18·t19·review-policy·git-master-original), agent-isolation t05·t08(MCP 제한) | 추정: 하위 작업 MCP 제한과 공유 서버가 충돌할 수 있음 |
| 5.1.116 | #16771 | omo daemon status에 service.db 크기 | E | - | 확인됨: 상태 표시만 |
| 5.1.116 | #16779 | 배포 빌드 InstaBox | E | - | 확인됨: upstream CI |
| 5.1.116 | #16777 | 이용약관 링크 | E | - | 확인됨: 문서 |
| 5.1.112 | #12358/#12357 | 메모리 반영 복구를 턴 옆에서 세션당 한 번 실행 | A | memory-receipts(omo.js), settle-order | 추정: 턴 끝 2초 대기 사라짐. agent_settled 순서 재확인 필요 |
| 5.1.112 | #10799 | 세션 시작 때 .omo/evidence 안 30일 넘은 폴더 자동 삭제 | D | .gitignore:43 (!.omo/evidence/), 추적 파일 16792개 | 확인됨: 5.1.152 omo.js에 session_start "evidence-retention", 기본 evidence.retention_days??30. 게이트웨이 저장소·worktree의 옛 증거가 지워짐. retention_days 0 설정 필요 |
| 5.1.112 | #16778 | CI 러너 InstaBox | E | - | 확인됨: upstream CI |
| 5.1.112 | #16737 | PR CI OS 다리 선택 | E | - | 확인됨: upstream CI |
| 5.1.112 | #16679 | Senpi 2026.12.13, macOS ps 없이 데몬 소유 확인 | C | 엔진 묶음 변경(senpi 검토 쪽) | 추정: senpi 쪽 계약은 senpi 검토 파일에서 봄 |
| 5.1.112 | #16671 | admit_external_message 패리티 시험 | E | - | 확인됨: 시험만 |
| 5.1.112 | #16733 | Dream 자동 선택 수정 | D | 메모리 | 추정: 메모리 반영 대상 변화 |
| 5.1.112 | #16682 | task host가 확장 탐색 없이 시작(core.no_extensions), 옛 host 재사용 거부 | C | 확장 로딩(--extension, model-control.ts), omo-task.js 패치(t14·t15·t18·t19·review-policy·git-master-original) | 추정: 하위 작업에 settings/agent-dir 확장이 더 이상 안 실림. 게이트웨이 확장이 하위에 필요한지 확인 필요 |
| 5.1.112 | #16660 | omob Windows 정리 | E | - | 확인됨: Windows |
| 5.1.112 | #16635 | macOS Computer Use Space 탐침 | E | - | 확인됨: 화면 조작 |
| 5.1.112 | #16588 | DAG 목록 만료 실행 보존·정리 | D | - | 추정: DAG 상태 보관 방식 |
| 5.1.112 | #16588 | senpi-task가 외부에서 끝난 중단 하위 작업 재시도, TTL 삭제 이름, 데몬 메타데이터 해제 | A | omo-task.js 패치(t14·t15·t18·t19·review-policy·git-master-original) | 추정: 중단(suspended) 하위 작업 처리 변화. 버그 629 관련 |
| 5.1.112 | #16433 | push 전용 LSP의 오래된 진단 경고 | A | agent-isolation t10(lsp-daemon/dist/cli.js) | 추정: 같은 cli 파일 변경 가능 |
| 5.1.112 | #12089/#16267 | 반영 슬롯 Windows EPERM | E | - | 확인됨: Windows |
| 5.1.112 | #15930/#15917 | 죽은 보유자 뒤 대기 메모리 실행을 옆으로 옮김 | D | 메모리 | 추정: 오래된 대기 실행이 더 이상 늦게 돌지 않음 |
| 5.1.112 | #15926/#15914 | 메모리 유지보수 시각을 git config 대신 runtime/maintenance.json에 | D | git 훅·git 설정(git-guard-env와 같은 주제) | 추정: 메모리 저장소 git 설정을 덜 건드림 |
| 5.1.112 | #14787 | 모든 항목이 거부된 반영을 실패로 알림, 3번 연속 경고 | D | memory-receipts | 추정: 사용자에게 새 알림이 보일 수 있음 |
| 5.1.112 | #14704 | -fast 모델 별칭과 기본 모델 짝, 종료 실패 종류 | D | 모델 기본값 | 추정 |
| 5.1.112 | #14697 | 컴파일 omo가 keychain 도우미를 옆에서 찾음 | E | - | 추정: 게이트웨이는 npm 설치본 사용 |
| 5.1.112 | #13526 | Windows LazyCodex 경로 문자 | E | - | 확인됨: Windows |
| 5.1.112 | #13526 | Windows PowerShell 절대 경로 | E | - | 확인됨: Windows |
| 5.1.112 | #12806 | 샌드박스 저하 로그를 이유마다 | E | - | 확인됨: 로그만 |
| 5.1.112 | #11925 | 메모리 경로 포함 검사를 한 단계씩(symlink, ..) | A | memory-receipts(omo.js 메모리 도구) | 추정: 메모리 쓰기 거부 조건 강화 |
| 5.1.112 | #10832 | 400 unknown provider면 카테고리 체인 다음 모델로, 도구 실행 뒤는 retry.modelConfigFallback | A | omo-task.js 패치(t14·t15·t18·t19·review-policy·git-master-original), provider-failover | 추정: 폴백 사다리 변화. 게이트웨이 grep에 unknown provider는 고정본만 걸림 |
| 5.1.112 | #16535 | github 스킬 협업자 관리 | E | - | 확인됨: 스킬 |
| 5.1.112 | #16403 | task.allowedProviders 설정 | D | - | 추정: 하위 작업 공급자 제한에 쓸 수 있는 새 설정. 게이트웨이 grep 없음(확인됨) |
| 5.1.110 | #16645 | task-e2e QA 드라이버 | E | - | 확인됨: QA |
| 5.1.110 | #16618 | 스레드 클라이언트 소켓 모듈 분리 | A | t16(omo-thread-client.js) | 추정: 동작 같음, 패치 위치가 바뀜 |
| 5.1.110 | #16653 | 커넥터 유닛 제거 | E | - | 확인됨: omo에서 안 씀 |
| 5.1.110 | #16641 | MCP 권한 저장소 주석 | E | - | 확인됨: 주석 |
| 5.1.110 | #16615 | facts 묶음 주석 | E | - | 확인됨: 주석 |
| 5.1.110 | #16257 | 설정 스키마 공개 시점 | E | - | 확인됨: 문서 |
| 5.1.110 | #16640 | 릴리스 CI 고정 | E | - | 확인됨: upstream 릴리스 |
| 5.1.110 | #16628 | 릴리스 CI 대기 시간 | E | - | 확인됨: upstream 릴리스 |
| 5.1.110 | #16432 | Codex 설치기 multi_agent | E | - | 확인됨: Codex판 |
| 5.1.110 | #16264 | macOS remote bootstrap | E | - | 추정: 게이트웨이는 remote 미사용 |
| 5.1.110 | #14782 | 턴 끝 반영 복구 대기 제거(5.1.112와 같음) | A | memory-receipts, settle-order | 추정 |
| 5.1.110 | #9560 | senpi에서 agents.<name>.prompt_append 적용 | D | - | 추정: 운영자 omo.jsonc에 값이 있으면 프롬프트가 바뀜. 게이트웨이 grep 없음(확인됨) |
| 5.1.110 | #16266 | 체크아웃 설치 빌드 경고 | E | - | 확인됨: 소스 설치만 |
| 5.1.109 | #11658 | 버그 보고 전송 때 원격 측정 설정 재확인 | D | 원격 측정 | 추정: 게이트웨이는 /bug 미사용 |
| 5.1.109 | #16641 | MCP 주석(중복) | E | - | 확인됨: 주석 |
| 5.1.109 | #16627 | deep-low·deep-high를 deep 하나로, 시작 이전이 저장된 설정을 고쳐 씀, ESCALATE 없앰 | D | ~/.omo 공유 설정(C 계약), 카테고리 기본값 | 추정: 엔진이 운영자 설정 파일을 다시 씀. 게이트웨이 src에 deep-low 없음(확인됨) |
| 5.1.109 | #16625 | Senpi 2026.12.12, GPT-6.3 Astra 목록 | D | 모델 목록 | 추정 |
| 5.1.109 | #16625 | 6.3이 없으면 ultrabrain·deep이 6.2 Astra 유지 | D | 폴백 사다리 | 추정 |
| 5.1.109 | #16625 | 6.3 Astra가 최신 기본, 원격 측정 id 추가 | D | 모델 기본값, 원격 측정 | 추정 |
| 5.1.109 | #16608 | senpi 2026.12.11-2 abort 리스너 누수 정리 | C | 엔진 묶음 | 추정: senpi 검토 쪽 |
| 5.1.109 | #16636 | EQ 골든 경로 | E | - | 확인됨: 시험 |
| 5.1.109 | #16631 | 바쁜 터미널 heartbeat 동안 live, host_busy/host_not_answering 구분 | A | t16 스레드 도구; src/agent/tool-catalog.ts:44 | 추정: thread_read 결과 모양 변화 |
| 5.1.109 | #16630 | thread_read 쪽 나눠 읽기, 은퇴 세션은 live 아님 | A | t16; src/agent/tool-catalog.ts:44 | 추정 |
| 5.1.109 | #16624 | coding-agent-sessions 스킬 경로 | E | - | 확인됨: 스킬 |
| 5.1.109 | #16616 | MCP 권한 잠금(OpenCode판) | E | - | 확인됨: OpenCode판 |
| 5.1.109 | #16565 | dev push CI | E | - | 확인됨: upstream CI |
| 5.1.109 | #14818/#16474 | 릴리스 고정 커밋 | E | - | 확인됨: upstream 릴리스 |
| 5.1.109 | #14740 | Windows 설치기 | E | - | 확인됨: Windows |
| 5.1.109 | #12362 | 제자리 업데이트 뒤 #memory-external-projection 오류 | D | 메모리 | 추정: 게이트웨이는 세대 폴더로 교체해 영향 작음 |
| 5.1.109 | #16562 | 녹색 dev 커밋마다 npm beta 자동 발행 | D | host/omo-check 최신 고정 절차 | 추정: beta 태그 버전이 많아짐. latest만 고정해야 함 |
| 5.1.108 | (17항목) | 5.1.109 본문을 거의 그대로 반복(원격 측정, EQ, 스레드, CI, deep, 6.3 Astra, beta 발행 등) | - | 5.1.109 행과 같음 | 확인됨: 같은 PR 번호·문장 |
| 5.1.107 | #16587 | 긴 host의 정규화 캐시 누수 | E | - | 추정: 내부 누수 수정, 계약 변화 없음 |
| 5.1.107 | #16585 | 호출마다 리스너 누적 제거 | E | - | 추정: 내부 누수 수정 |
| 5.1.107 | #16583 | DAG 스케줄러 메모리 | E | - | 추정: DAG 내부 |
| 5.1.107 | #15896/#15887 | 다른 기기 thread_send가 prompt_not_started | E | - | 추정: 다른 기기만 |
| 5.1.107 | #14788 | 재개 때 복원 못 한 작업·노드를 한 번 경고 | D | restart-contract | 추정: 재시작 뒤 경고 문구 추가 |
| 5.1.107 | #16578 | senpi 2026.12.11 | C | 엔진 묶음 | 추정: senpi 검토 쪽 |
| 5.1.106 | #16515 | thread 전달 이름 new_turn/steer/follow_up로 바뀜 | C | t16; test/contract/agent-thread-ownership.contract.test.ts:259 | 추정: 게이트웨이 src에 delivery.kind 사용 없음(확인됨). continuity-control.ts:355는 task_send의 details.kind라 별개 |
| 5.1.106 | #16325 | 확장 빌드 신선도 검사 | E | - | 확인됨: 빌드 |
| 5.1.106 | #15994 | PostHog 키 CI 검사 | E | - | 확인됨: CI |
| 5.1.106 | #16539 | 기기 서비스 갱신 중 overloaded | E | - | 추정: 다른 기기·서비스 갱신 때만 |
| 5.1.106 | #16537 | gpt-5-nano/mini 폴백을 gpt-6-luna로 | D | 폴백 사다리 | 추정 |
| 5.1.106 | #16532 | PostHog 검사 gitleaks | E | - | 확인됨: CI |
| 5.1.106 | #16527 | 릴리스 bundle-inputs | E | - | 확인됨: 릴리스 |
| 5.1.106 | #14750 | ulw-loop이 추적 안 된 .omo/evidence 무시를 시도 | D | .gitignore:43 (!.omo/evidence/) | 추정: 게이트웨이는 증거를 커밋함. 무시 규칙이 새로 생기면 증거 누락 위험 |
| 5.1.106 | #14745 | 설정 변경 적용 방법을 표면별로 시스템 프롬프트에 씀(앱은 새 작업 시작 안내) | C | promptSurface "app": src/hub.ts:4980, src/work.ts:960 | 추정: 앱 표면 프롬프트 문구가 바뀜 |
| 5.1.106 | #14699 | config migrate가 옛 키(git_master 등)를 가져옴, 자동 이전 경로 전부 | D | git-master-original, git-guard-env | 추정: 옛 oh-my-opencode.json의 git_master가 살아날 수 있음 |
| 5.1.106 | #13270 | Codex 설치 원격 측정 | E | - | 확인됨: Codex판 |
| 5.1.106 | #12856 | remote attach 프레임 보관 | E | - | 추정: remote 미사용 |
| 5.1.106 | #16514 | thread_close가 already_closed(전에는 not_live) | C | src/agent/tool-catalog.ts:44,141 | 확인됨: 게이트웨이 src에 not_live 해석 없음. 영향 작음 |
| 5.1.106 | #15901 | thread_list·thread_send에 engine_outdated | C | t16; tool-catalog | 추정: 필드 추가만, 게이트웨이 grep 없음(확인됨) |
| 5.1.104 | #16516 | 메모리 도구가 따옴표 비밀 값을 미리 거부 | A | memory-receipts(omo.js) | 추정 |
| 5.1.104 | #16505 | Google 할당 경로 식별 | E | - | 확인됨: 공급자 꺼져 있음 |
| 5.1.104 | #16502 | LSP workspace/configuration null 응답 | A | agent-isolation t10(lsp-daemon/dist/cli.js) | 추정 |
| 5.1.104 | #14764 | 공급자 없는 에이전트 모델 경고 | D | 모델 설정 | 추정 |
| 5.1.104 | #13193/#13188 | RPC 동사 omo.project.model_profile.get/set | C | RPC 계약, agent-isolation t02(RPC 제한) | 추정: 새 RPC가 .omo/omo.jsonc를 씀. 게이트웨이 grep 없음(확인됨). 격리 패치가 막는지 확인 필요 |
| 5.1.104 | #11077 | 카탈로그 캐시 손상 경고 | D | 모델 목록 | 추정 |
| 5.1.104 | #9354 | omo update npm 11 | E | - | 추정: 게이트웨이는 자체 업데이트 |
| 5.1.104 | #16525 | Codex 잠금 파일 | E | - | 확인됨: Codex판 |
| 5.1.104 | #16523 | 릴리스 병합 | E | - | 확인됨: 릴리스 |
| 5.1.104 | #16484 | Windows QA | E | - | 확인됨: Windows |
| 5.1.104 | #16472 | 로컬 설치기 HOME 거부 | E | - | 확인됨: 설치기 |
| 5.1.104 | #16268 | 사용 한도 탐침의 일시 오류로 공급자 30분 소진 표시 안 함 | B | account-hold-recheck, provider-failover | 추정: 같은 문제 영역의 일부 흡수 후보 |
| 5.1.104 | #16262 | ulw-research 팀 도구 안내 | D | ulw 프롬프트 | 추정 |
| 5.1.104 | #14779 | 반영 마감 때 프로세스 그룹 전체 종료 | D | 메모리 | 추정 |
| 5.1.104 | #14779 | bootstrap 비정상 종료 때 그룹 정리 | D | 메모리 | 추정 |
| 5.1.104 | #14779 | guard 준비 안 되면 모델 시작 안 함 | D | 메모리 | 추정 |
| 5.1.104 | #14779 | 파이프 끊김 때 슬롯 회수 조건 | D | 메모리 | 추정 |
| 5.1.104 | #14751 | 스피너 주기 | E | - | 확인됨: 화면 |
| 5.1.104 | #14741 | 재시작 뒤 잃어버린 task 대기 입장을 정리 | A | omo-task.js 패치(t14·t15·t18·t19·review-policy·git-master-original), restart-contract | 추정: 재시작 뒤 하위 작업 복구 변화 |
| 5.1.104 | #14738 | Windows ! 경로 | E | - | 확인됨: Windows |
| 5.1.104 | #14727 | Windows taskkill | E | - | 확인됨: Windows |
| 5.1.104 | #14709 | facts 전 기록의 비밀 구간 가림 | D | 메모리 | 추정 |
| 5.1.104 | #14689 | 컴파일 omo cold-wake | E | - | 추정: 게이트웨이는 cold-wake 미사용 |
| 5.1.104 | #14681 | CI·task 하위는 기기 서비스 사이드카 안 읽음, 맨 RPC 엔진은 계속 등록 | C | RPC 엔진 시작 | 추정: 게이트웨이 RPC 엔진은 계속 등록됨 |
| 5.1.104 | #14664 | LSP 진단 대기 초과는 메모 | A | agent-isolation t10(lsp cli) | 추정 |
| 5.1.104 | #12670 | Windows toolkit ulw-loop | E | - | 확인됨: Windows |
| 5.1.104 | #12165 | macOS OpenSSL 기본 파일 가져오기 | D | - | 추정: macOS 시작마다 인증서 읽기 변화 |
| 5.1.104 | #16488 | senpi 2026.12.9 | C | 엔진 묶음 | 추정: senpi 검토 쪽 |
| 5.1.104 | #16488 | 5.1.102 미발행, 5.1.103 중단 | E | - | 확인됨: 릴리스 기록 |
| 5.1.102 | #15936 | 새 thread 도구 devices | C | src/agent/tool-catalog.ts(도구 분류), t16 | 추정: 새 도구를 격리 카탈로그가 분류해야 함 |
| 5.1.102 | #15886 | 새 thread 도구 harnesses | C | src/agent/tool-catalog.ts, t16 | 추정: 같음 |
| 5.1.102 | #16450 | senpi 2026.12.8: 60초 무응답 재시도, 권한 프롬프트 구조 필드, 프로젝트 preset 축소 | C | rpc-port(질문·권한 카드) | 추정: 권한 카드 데이터 모양 변화 |
| 5.1.102 | #16368 | 빌드 최소화 | E | - | 확인됨: 빌드 |
| 5.1.102 | #16365 | task·memory 도구 안내 짧게 | D | 프롬프트 | 확인됨: 506→242, 589→361자 |
| 5.1.102 | #16343 | typecheck 스크립트 | E | - | 확인됨: 빌드 |
| 5.1.102 | #15931 | preset 없는 thread_create가 full-access 등 넓은 모드로 엶 | A | t16, agent-isolation(도구 권한) | 추정: 에이전트가 만든 스레드 권한이 넓어질 수 있음 |
| 5.1.102 | #15882 | omo-sdk 런타임 분할 | E | - | 확인됨: 패키징 |
| 5.1.102 | #16441 | 반영 잠금에 기계 id 해시 | D | 메모리 | 추정 |
| 5.1.102 | #16424 | 소스 빌드 ENOENT | E | - | 확인됨: 소스 빌드 |
| 5.1.102 | #16400 | 옛 omo가 기기 서비스 다운그레이드 안 함, 옛 LaunchAgent 정리 | D | - | 추정: macOS launchd 항목 정리 |
| 5.1.102 | #16397 | init-deep advisor가 첫 실제 프롬프트까지 기다림, 백그라운드 RPC 세션에서 안 돔 | B | init-deep-advisor(omo.js) | 확인됨: 5.1.152에 omo-init-deep-advisor.js 별도 파일 있음. 흡수 후보(동작 같은지 추정) |
| 5.1.102 | #16396 | code-reviewer·gate-reviewer·QA-executor가 eval 사용 | A | agent-isolation t07·t19(eval 제한), agent-tool-authority | 추정 |
| 5.1.102 | #16394 | bootstrap 작업자 SIGKILL | E | - | 추정: 기기 서비스 내부 |
| 5.1.102 | #16387 | agent-dir 등록 재연결 반복 막음 | D | - | 추정 |
| 5.1.102 | #16363 | TUI 하위 카드 모델 표시 | E | - | 확인됨: TUI |
| 5.1.102 | #14997/#16359 | thread_set_model 답에 model_switch·in_effect·not_applied | C | t16 AGENT_THREAD_TARGETS; test/contract/agent-thread-ownership.contract.test.ts:159,179 | 확인됨: 게이트웨이 계약 시험이 thread_set_model을 씀. 답 모양 재확인 필요 |
| 5.1.102 | #16342 | pycache 정리 | E | - | 확인됨: 캐시 |
| 5.1.102 | #16338 | thread_archive가 not_resumable | C | src/agent/tool-catalog.ts:44 | 추정: 영향 작음 |
| 5.1.102 | #16098 | 기기 서비스 재설치 조건 | D | - | 추정 |
| 5.1.102 | #15927/#15915 | 압박 dream 요청을 반영 결과와 상관없이 | D | 메모리 | 추정 |
| 5.1.102 | #14770 | omo -p 종료 반영 stale ctx | D | 메모리 | 추정 |
| 5.1.102 | #14706/#11731 | 모르는 interventionWatch를 unknown으로 | E | - | 추정: SDK 호스트 쪽, 게이트웨이 사용 미확인 |
| 5.1.102 | #13372 | 시험 시간 초과 | E | - | 확인됨: 시험 |
| 5.1.102 | #13289 | 반영 하위가 --no-model-fallback, senpi 12.8부터 --model만으론 폴백 가능 | D | 폴백 사다리, provider-failover | 추정: 엔진 시작 인자에 --model만 주면 폴백될 수 있음 |
| 5.1.102 | #12808 | Windows 경로 비교 | E | - | 확인됨: Windows |
| 5.1.102 | #11274 | Windows task spawn 재시도 | E | - | 확인됨: Windows |
| 5.1.102 | #10817 | facts 추출 취소 때 대기 권리 해제 | D | 메모리 | 추정 |
| 5.1.102 | #6074 | Sisyphus가 Plan을 덜 부름 | D | 프롬프트 | 추정 |
| 5.1.102 | #4744 | Atlas가 완료 표시된 boulder 반복 안 함 | D | ulw | 추정 |
| 5.1.102 | #16418 | account-core LockClock | E | - | 확인됨: 시험용 시계 |
| 5.1.102 | #16417 | custodyLog 시계 | E | - | 확인됨: 시험용 시계 |
| 5.1.102 | #16401 | omo daemon run이 다른 빌드 host를 유휴 때 넘김 | D | - | 추정: 게이트웨이는 데몬 host 미사용으로 보임 |
| 5.1.102 | #16398 | claim-receipt bun check | D | - | 추정: 완료 영수증 판정 |
| 5.1.102 | #16374 | withCustodyLock 시계 | E | - | 확인됨: 시험용 시계 |
| 5.1.101 | #16329 | senpi 2026.12.6: Claude 로그인 URL 읽기, claude CLI 갱신 | A | rpc-login | 추정: 로그인 흐름 같은 영역 |
| 5.1.101 | #16326 | custody 잠금 대기 진행 판정 | D | account-hold-recheck와 같은 영역 | 추정 |
