# 엔진 최신 버전 검토: OMO 5.1.79 → 5.1.152

작업: 「엔진 최신 버전 올리기 검토」(c1c1b1b8), 2026-12-19(KST). main 결정(명령 2, 가안 3): 검토만 하고 문서만 dev에 머지합니다. 엔진 패치 이식, 게이트웨이 코드 수정, 엔진 설치, 운영 엔진 교체는 하지 않았습니다.
기준: origin/dev `0bb7c674`(패치 매니페스트 revision 19, 패치 40개, 파일 173개). 12-06 검토(작업 17c0c021, OMO 5.1.100까지)를 이어받고, 그 뒤 구간만 새로 읽었습니다.
표기: **확인됨** = 순정 설치본, 코드, 변경 기록 원문, 측정으로 입증. **추정** = 그 밖의 판단.

## 0. 결론

- **지금 방식으로는 올릴 수 없습니다(확인됨).** 게이트웨이의 실제 적용기(`src/engine/apply-patch.ts`)로 패치 40개를 순정 5.1.152에 적용하면 40개 모두 실패합니다. 매니페스트 파일 173개 중 133개가 설치본에 없습니다. senpi가 2026.11.29(OMO 5.1.88)부터 파일별 JS를 빼고 압축 묶음(`dist/bundle`)만 배포하기 때문입니다. 같은 측정이 순정 5.1.79에서는 40개 모두 붙습니다.
- **올리는 길은 두 가지입니다.**
  - 가안 1: senpi 소스(공개, MIT)에 우리 패치를 TypeScript로 다시 써서 직접 빌드합니다. 패치 대상 senpi 파일 133개가 두 태그(`v2026.11.18-3`, `v2026.12.18-4`) 모두에 소스 파일로 1:1로 있습니다(확인됨). 예상 작업량 약 15~24 작업일(추정, 7절).
  - 가안 2: OMO 5.1.86(senpi 2026.11.23, 파일별 구조의 마지막 버전)까지만 올립니다. 173개 중 133개는 그대로이고, 3-way 병합에서 자동 24개, 충돌 14개 파일(16블록), 압축 파일 다시 맞춤 2개입니다(확인됨). 예상 3~5 작업일(추정). 12월 수정은 받지 못하고, 묶음 전환 문제는 다음 업그레이드로 미뤄집니다.
- **버그 627(부모가 닫힌 동안 끝난 하위 작업의 답 유실): 새 엔진의 기록 읽기 함수로는 풀립니다(확인됨, 함수 단위).** 5.1.152의 `omo-task.js` 읽기 함수를 그대로 떼어 버그 627 재현 기록 파일에 돌리면 실제 답 "CHILD_DONE:e86-x-first"를 찾습니다. 5.1.79의 같은 함수는 아무것도 찾지 못했습니다. 끝에서 끝 재현(엔진을 띄운 계약 시험)은 하지 않았습니다(가안 3 범위 밖). 5.1.86에는 이 수정이 없습니다(확인됨).
- **버그 629(다시 연결한 하위 작업이 다음 교체에서 빠짐): 새 엔진에서도 같습니다(코드 흐름 확인됨, 끝에서 끝 미확인).** 세션을 닫을 때 넘기는 하위 작업은 여전히 `parent_session_id` 또는 `root_session_id`가 그 세션인 작업뿐입니다. 되살리기(revive)가 부모 세션 id를 바꾸는 코드는 찾지 못했습니다(추정).
- **버그 633의 5초 대기(`settleLaunchesForShutdown(5e3)`)는 그대로입니다(확인됨).** 개선 628(강제 교체)과 버그 633 수정이 기대는 엔진 동작 E1~E10은 대부분 그대로입니다. 바뀐 것: E1의 거절 문구(3절).
- **새 엔진에서 깨지는 게이트웨이 코드(확인됨):** 확장 API 세션 읽기 비동기화 15곳(5개 파일), RPC 인증 소켓 경로(`src/engine/rpc-socket.ts:15`), 저장 형식 고정값 14(`src/engine/compat.json:4`), 엔진 진입점(`dist/cli.js` 없음). 4절.
- **저장 형식 14 → 20(확인됨).** 올린 뒤 되돌리려면 공유 저장소 백업이 필요합니다(1절).
- **올리기 전에 알아야 할 운영 동작 변화(6절):** 세션 시작 때 `.omo/evidence`의 30일 넘은 폴더 자동 삭제(omo-ai #10799), GPT 사용 한도 때 Claude Opus 5.5로 fallback(senpi #8758), 질문이 열린 동안 보낸 글이 그 질문의 답이 됨(senpi #8229), 신뢰 결정 없는 세션의 프로젝트 훅·MCP 끔(senpi #8334), `deep-low`·`deep-high` 통합과 설정 다시 쓰기(omo-ai #16627).
- **운영자가 정할 것:** 가안 1·2 중 무엇을 할지, 가안 1이면 배포 방법(미리 빌드한 결과물을 해시로 고정 vs 설치하는 맥에서 빌드). 권장(추정): 가안 1 + 미리 빌드한 결과물. 9절.

## 1. 대상 버전과 저장 형식

| omo-ai | npm 발행(KST) | senpi | 스레드 저장 형식 | 비고 |
|---|---|---|---|---|
| 5.1.79 | 11-19 | 2026.11.18-3 | 14 | 지금 고정(`src/engine/compat.json`) |
| 5.1.86 | 11-28 | 2026.11.23 | 16 | 파일별 구조 마지막(12-06 검토) |
| 5.1.100 | 12-06 | 2026.12.5 | 19 | 12-06 검토 대상 |
| 5.1.152 | 12-18 20:40 | 2026.12.18-4 | 20 | 이번 대상, npm latest(beta 태그는 5.1.154) |

- 근거: `npm view omo-ai dist-tags time --json`, `npm view omo-ai@<v> dependencies --json`(확인됨, 2026-12-19 01:04 KST).
- 저장 형식: 순정 5.1.152 `plugin/extensions/gateway-store-worker.mjs`의 reader floor 배열 길이가 20입니다(`j=[1..14,14,14,14,14,14,14]`). 15~20의 floor는 14입니다(확인됨). 5.1.79는 floor를 읽지 않고 자기 마이그레이션 수(14)보다 큰 저장소를 거부합니다(`if(t>D.length)throw`, 확인됨).
- 결과: 5.1.152를 한 번 띄우면 `~/.omo/agent/gateway/gateway.sqlite`가 20으로 올라갑니다. 그 뒤 5.1.79로 되돌리려면 이 파일의 백업을 되살려야 합니다. 같은 `~/.omo/agent`를 쓰는 이 맥의 다른 OMO(5.1.81 이하)도 함께 멈춥니다(12-06 검토와 같은 결론).
- 게이트웨이 쪽: 설치기는 `compat.json`의 `threadSchema`와 저장소 `user_version`을 비교합니다(`src/engine/install.ts:430-435`, `src/engine/schema-guard.ts:93`). 올릴 때 20으로 바꾸고, 되돌림 절차에 저장소 백업을 넣어야 합니다.

## 2. 패치 이식 크기 (측정)

방법: 12-06 검토의 스크립트(`scripts/dryrun.ts`, `scripts/merge3.ts`)를 그대로 썼습니다. dry-run은 게이트웨이의 실제 적용기로 매니페스트 순서대로 적용합니다. 3-way는 파일마다 `git merge-file`(base = 순정 5.1.79, ours = 패치한 5.1.79, theirs = 대상 순정)입니다. 결과: `dryrun/`.

| 대상 | 파일 173개 상태 | 그대로 붙는 패치 | 3-way |
|---|---|---|---|
| 5.1.79(대조) | 같음 173 | 40/40 | - |
| 5.1.86 | 같음 133, 바뀜 40 | 3/40(provider-failover, compaction-original-payload, agent-isolation-t08) | 상위 변경 없음 133, 자동 24, 충돌 14파일·16블록, 압축 파일 바뀜 2(`omo-task.js`, `gateway-store-worker.mjs`) |
| 5.1.152 | 같음 13, 바뀜 27, 없음 133 | 0/40 | 해당 없음(파일이 없음) |

- 5.1.86 충돌 파일(확인됨): `multi-session-host.js`, `session-command-router.js`, `session-router-close.js`, `session-router-open.js`, `session-router-occupancy.js`, `agent-session.js`(19개 패치가 겹침), `context-pipeline.js`(2블록), `omo.js`(2블록), `lsp-daemon/dist/cli.js`, `terminal/restore-session.js`, `html-render/tool.js`, `omo-thread-client.js`, `run-background-jobs.js`, `pause-command-validation.js`. 결과: `dryrun/merge3-5.1.86.json`.
- 5.1.152 파일 종류별(확인됨): senpi 파일별 JS 133개는 모두 없음. senpi 타입 선언(`.d.ts`) 22개, senpi-codemode TS 소스 8개, pi 3개, omo-ai 7개는 있음. omo-ai 압축 파일의 replace 블록은 `gateway-store-worker.mjs` 1곳만 맞고 나머지 16개 파일 구간은 안 맞습니다(`dryrun/dev-on-5.1.152.json`).
- 패치 전체 크기(확인됨): 40개, 917블록, 더한 줄 6,940, 뺀 줄 1,601.
- 소스 대응(확인됨): 패치 대상 senpi JS 133개가 `packages/coding-agent/src/<경로>.ts`로 두 태그 모두에 있습니다. 같은 133개 중 122개가 두 태그 사이에서 바뀌었습니다(상위 +10,550줄, -4,355줄). 가장 큰 변경: `core/agent-session.ts` +3,056/-986, `core/session-manager.ts` +1,189/-599, `main.ts` +356/-221, `core/auth-storage.ts` +419/-149, `modes/rpc/connection-handler.ts` +410/-154.
- 패치별 상위 변경량: `patch-size.md`.

## 3. 버그 627·629·633과 강제 교체 엔진 동작 E1~E10

모두 순정 5.1.152 설치본의 코드로 봤습니다. 위치는 `omo-ai/plugin/extensions/omo-task.js`(sha256 `77bfd26a…`, 한 줄 압축 파일)의 바이트 위치입니다. 끝에서 끝 재현은 하지 않았습니다.

| 항목 | 5.1.79 | 5.1.152 | 판정 |
|---|---|---|---|
| 버그 627 기록 끝 읽기 | 건너뛸 종류 5개. `session-lifecycle` 줄에서 멈춰 답을 못 찾음 | 건너뛸 종류에 `session-lifecycle`, `work-custody`, `child-lifecycle` 추가(617899 근처). 읽기 함수가 `session-lifecycle`을 "lifecycle" 종류로 보고 계속 읽음 | 함수 단위로 풀림(확인됨). 재현 기록 3개 모두 실제 답을 찾음: `bug627/reader-result-5.1.152.jsonl` |
| 버그 627 사용처 | 재연결 대조, 이어 가기 판단 | 같은 읽기 함수를 4곳에서 씀. 그중 한 곳은 끝난 답을 받아들이는 경로(`adoptFinishedTurn`) | 대조 경로가 이 함수를 씀(확인됨). 기록이 `completed`가 되는지는 끝에서 끝 시험이 필요(추정) |
| 버그 629 세션 닫기 때 넘김 | `parent_session_id`가 그 세션인 하위 작업만 | 닫는 세션 id 하나로 `scope:"parent-session"` 목록(`parent_session_id` 또는 `root_session_id`가 같음, 875294·`a1`)을 만들고 그 작업만 `suspendOnSessionShutdown` | 그대로(확인됨, 코드 흐름). 되살리기에서 부모 id를 다시 쓰는 코드는 없음(추정, 문자열 검색) |
| 버그 633 시작 대기 | `settleLaunchesForShutdown(5e3)` | `settleLaunchesForShutdown?.(5e3)`(1377657) | 그대로(확인됨). 게이트웨이의 `child_launch` 대기는 계속 필요 |
| E1 all_scope 없이 보내기 | `scope_denied`, 문구 "pass all_scope to send across sessions" | 그 문구 없음. omo-a 검토: all_scope 없이 보내면 not found로 거절(확인됨, 변경 기록). 게이트웨이는 늘 `all_scope: true`를 보내고 문구에 기대지 않음(grep 0건) | 영향 작음(추정) |
| E2 되살리기 `reconcile_reattached`, `rpc_detached`, `session_quit` | 있음 | 있음(2, 38, 5회) | 문자열 그대로(확인됨) |
| E3 in-process 대기 | 대기열 | 따로 안 봄 | 미확인 |
| E4 `not_continuable` "no resident session in this process" | 있음 | 있음 | 그대로(확인됨) |
| E5 `wake_source_state` senpi-task children | 있음 | 있음(`kind:"children"`, `activeCount`, `startedAtMs`) | 그대로(확인됨) |
| E6 `task_output` 스냅샷 `execution_mode` | 있음 | 있음 | 문자열 그대로(확인됨) |
| E7 terminal wake 항목 | `monitors` 목록 | `monitor-wake-state.d.ts`가 `monitors` 목록 유지, `restorableCount` 추가 | 그대로, 필드 추가(확인됨) |
| E8 `pi.executeTool(name, params, { activateInactiveTool })` | 있음 | `core/extensions/types.d.ts:821`, `:3134` | 그대로(확인됨). senpi #8878은 문서만 바꿈 |
| E9 `close_session` 정리 | `claimClose`, `finalizeClose` | 묶음 `multi-session-host-KQCYG3OV.js`에 같은 이름 | 이름 그대로(확인됨), 동작은 미확인 |
| E10 eval 실행 예산 | 300초 | `senpi-codemode/src/config/settings.ts` `DEFAULT_RUN_BUDGET_SECONDS = 300` | 그대로(확인됨) |

- 버그 627을 5.1.79에서 따로 고치는 길(추정): 건너뛸 종류 목록에 3개 이름을 넣는 replace 블록 하나입니다. 지금 패치 방식으로 넣을 수 있습니다. 가안 1·2 결정과 상관없이 먼저 할 수 있는 작은 수정입니다.

## 4. 새 엔진에서 깨지는 게이트웨이 코드

| 계약 | 5.1.152 | 게이트웨이 위치 | 상태 |
|---|---|---|---|
| 세션 읽기 비동기화(senpi #7445, #7942) | `getEntries`, `getEntry`, `buildSessionContext`가 Promise를 돌려줌(`core/session-manager.d.ts:758`, `:821`, `:838`). await하지 않으면 `SessionReadNotAwaitedError` | `host/omo-bridge/agent-collaboration.ts:227,253,264,320,356`, `continuity-control.ts:128,181,312`, `git-guard.ts:75,80`, `provider-retry.ts:48`, `task-control.ts:353,354,363,367` (15곳) | 깨짐(확인됨: 타입 선언) |
| RPC 인증 소켓 | `dist/modes/rpc/rpc-auth-client.js` 없음(타입 선언만). 같은 함수가 공개 경로 `@code-yeongyu/senpi/rpc-protocol`(`dist/bundle/rpc-protocol.js`)에 있음 | `src/engine/rpc-socket.ts:15-21`(파일이 없으면 인증 없는 소켓으로 붙음) | 깨짐(확인됨) |
| 엔진 진입점 | `dist/cli.js` 없음. `bin`은 `dist/bundle/cli.js` | 매니페스트 `entrypoint`(`node_modules/@code-yeongyu/senpi/dist/cli.js`). `src/engine/omo-ai.ts:31`의 데몬 판별 정규식은 `dist/` 아래 아무 경로나 받으므로 그대로 맞음 | 매니페스트·패치 README 전제 깨짐(확인됨) |
| 저장 형식 | 20 | `src/engine/compat.json:4` `threadSchema: 14`, `src/engine/install.ts:435` | 값 갱신 필요(확인됨) |
| thread 오류 이름 | `host_unavailable` → `device_unavailable`, 별칭 없음(omo #16510) | `test/contract/agent-thread-ownership.contract.test.ts:276`, agent-isolation-t16 패치 | 깨짐(확인됨, omo-a 검토) |
| 등록 에이전트 thread 도구 | 새 도구 `thread_restart` | agent-isolation-t16의 `AGENT_THREAD_TARGETS`에 없음 | 격리 구멍 가능(추정, omo-a 검토) |
| `agent_end` 필드 | `deadlineUnsettled` 추가, 기한 초과 턴 강제 정리(senpi #8808, #8811) | `src/work.ts:1306`, `host/omo-bridge/agent-control.ts:1473` | 영향 확인 필요(추정, senpi-d 검토) |
| 요청 훅 범위 | `before_provider_request`가 압축·look_at·/btw에서도 발생(senpi #8465) | `host/omo-bridge/agent-control.ts:1330`, `task-control.ts:231` | 요청 규칙이 압축 요청에도 붙음(추정, senpi-d 검토) |

12-06 검토 5절의 C 계약(세션 명령 attach 필수, 보류 종류·오류 코드 추가, 이전 엔진으로 인계 거부, thread binding 도구 삭제, 메모리 git 훅)은 그대로 유효합니다.

## 5. 변경 기록 분류 (12-06 이후 구간)

구간별 결과 파일(항목마다 분류·근거): `review/senpi-d.md`, `review/senpi-e.md`, `review/senpi-f.md`, `review/omo-a.md`, `review/omo-b.md`. 공통 맥락: `review/context.md`. 12-06 이전 구간은 12-06 검토의 `review/` 파일을 그대로 씁니다.

| 구간 | 줄 | 항목 | A 겹침 | B 흡수 | C 계약 | D 기본값 | E 무관 | 파일 |
|---|---|---|---|---|---|---|---|---|
| senpi 2026.12.16 ~ 2026.12.18-4 | CHANGELOG 3-387 | 54 | 20 | 0 | 8 | 5 | 21 | `review/senpi-d.md` |
| senpi 2026.12.10 ~ 2026.12.15-7 | 388-785 | 119 | 38 | 0 | 25 | 24 | 32 | `review/senpi-e.md` |
| senpi 2026.12.6 ~ 2026.12.9 | 786-1100 | 271 | 42 | 2 | 28 | 69 | 130 | `review/senpi-f.md` |
| omo-ai 5.1.130 ~ 5.1.152 | plugin/CHANGELOG 8-292 | 131 | 17 | 0 | 13 | 25 | 76 | `review/omo-a.md` |
| omo-ai 5.1.101 ~ 5.1.129 | 293-648 | 168 | 20 | 2 | 19 | 47 | 80 | `review/omo-b.md` |
| 합계 | | 743 | 137 | 4 | 93 | 170 | 339 | |

- 분류는 항목마다 주 분류 하나로 셌습니다. 변경 기록은 모두 읽었습니다(각 파일 머리말에 줄 범위).
- 구간 검토는 하위 작업 5개가 병렬로 했고, 큰 위험 항목은 이 작업이 원문을 다시 확인했습니다(#10799, #16627, #8758, #8229, #8334).
- A 겹침의 중심(추정): 업데이트 인계(handoff) 계약 변화(#8552, #8501, #8536, #8514, #8571)는 restart-contract·session-held-reopen과, 압축·요청 구성 변화(#8629, #8587, #8542, #8465)는 compaction 계열·provider-port와, omo-task.js 하위 작업 변화(#12178, #12173, #16588, #14741, #16682, #16792)는 omo-task.js 패치 6개와, thread 도구 변화(#16510, #16515, #16514, #15931)는 agent-isolation-t16과 겹칩니다.
- B 흡수 후보(모두 추정, 시험으로 입증 전에는 빼지 않음): #16397(init-deep-advisor), #16268(사용 한도 탐침, account-hold-recheck), #8250(이벤트 루프 멈춤, 게이트웨이 버그 445 계열), #6535·#8303(열린 대화상자 다시 보내기, 게이트웨이 버그 453), #3839(다시 열 때 thinking level 복원, 게이트웨이 버그 631·412), #8542(압축 요약 잘림), #8251(세션별 MCP 안내), #7106(Stop 뒤 재개 막기).
- 버그 627에 닿는 기록 변화: senpi #5470이 custody 기록과 done 기록의 순서를 바꿉니다. 3절의 함수 시험은 senpi 2026.11.18-3 형식의 기록 파일로 했습니다. 새 형식에서도 답을 찾는지는 끝에서 끝 시험이 필요합니다(추정).

## 6. D 운영 동작 변화 (12-06 이후 구간, 운영자에게 알릴 항목)

| 항목 | 변화 | 게이트웨이·운영 영향 | 근거 |
|---|---|---|---|
| 증거 폴더 자동 삭제 | 세션 시작 때 프로젝트 `.omo/evidence/` 안에서 가장 새 파일이 30일 넘은 폴더를 지움. `omo.jsonc`의 `evidence.retention_days`로 바꾸거나 0으로 끔 | 게이트웨이 저장소는 `.omo/evidence`를 커밋함. 커밋 안 한 이 맥 전용 증거(예: 버그 627 재현 기록)는 지워지면 되살릴 수 없음. 올리기 전에 0을 넣을 위치를 정해야 함 | omo-ai 5.1.112 #10799(원문 확인됨), 5.1.152 `omo.js`의 `retention_days ?? 30`(omo-b 검토, 확인됨) |
| GPT 사용 한도 fallback | GPT-6.3·6.2 Astra 계정이 사용 한도에 걸리면 Claude Opus 5.5로 넘어감. fallback이 없으면 `retry_fallback_unavailable` 경고 | 다른 공급자 계정으로 넘어감. 게이트웨이는 이 이벤트를 처리하지 않음 | senpi #8758(원문 확인됨), grep 0건 |
| 카테고리 통합 | `deep-low`·`deep-high`가 `deep`(최신 Astra, medium) 하나로 합쳐지고, 시작 마이그레이션이 저장된 설정을 다시 씀. `ESCALATE: deep-high`는 없어짐 | 공유 설정 `~/.omo`를 엔진이 고칠 수 있음(추정). 작업 지시문의 하위 작업 종류 안내(deep-low 등)도 바꿔야 함 | omo-ai #16627(원문 확인됨) |
| 기본 모델 | GPT-6.3 Astra가 "최신 Astra"가 되고, 공급자가 6.3을 주지 않으면 6.2로 내려감 | 카테고리·fallback 사다리가 바뀜 | omo-ai #16625(원문 확인됨) |
| 위임 작업 fallback | 지정한 사슬만 따름, visual-engineering 사슬 변경, 모르는 공급자면 다음 모델 | 하위 작업 모델이 바뀔 수 있음 | omo-ai #11356, #16829, #10832(omo-a·omo-b 검토) |
| 질문 중 입력 | 막는 질문이 열린 동안 사용이 입력하거나 메신저로 보낸 글이 그 질문의 답이 됨(`resolvedBy: "typed_message"`) | 게이트웨이가 보내는 steer·prompt(`src/work.ts:875`, `src/hub.ts:3501`)가 여기에 들면 main 지시가 작업 질문의 답이 될 수 있음(추정). 계약 시험 필요 | senpi #8229(원문 확인됨) |
| 프로젝트 신뢰 | 신뢰 결정이 없는 세션은 프로젝트를 신뢰하지 않음(프로젝트 훅·MCP·settings 꺼짐). 글만 있는 스킬은 다시 불러옴(#8433) | 게이트웨이는 `set_project_trust`를 부르지 않음. 다른 프로젝트에서 일하는 작업이 그 프로젝트의 훅·MCP를 잃을 수 있음(추정) | senpi #8334(원문 확인됨) |
| 기한 초과 턴 | 기한을 넘긴 턴을 강제로 끝내고 `agent_end`에 `deadlineUnsettled`를 붙임 | 작업 상태 판단(`src/work.ts:1306`)에 영향 가능(추정) | senpi #8808, #8811(senpi-d 검토) |
| 끊긴 실행 자동 재개 | 인계 뒤 후속 호스트가 끊긴 실행을 이어감. 옛 엔진으로 되돌리는 인계는 거절 | restart-contract 패치가 막는 방향과 반대(추정). 게이트웨이 되돌림 경로에 영향 | senpi #8501, #8571(senpi-e 검토) |
| settings 해석 실패 | `settings.json`을 해석하지 못하면 모든 도구 호출을 거부 | 공유 `~/.omo/agent/settings.json`이 깨지면 게이트웨이 작업이 모두 멈춤(추정) | senpi #6556(senpi-d 검토) |
| fallback 복귀 | 자동 깨우기 때 원래 모델을 먼저 되살림, fallback 사다리 변경 | account-hold-recheck, provider-failover와 동작이 겹침(추정) | senpi #3302, #8859, #8865(senpi-d 검토) |
| 메모리 실행 | 메모리 작업의 fork 방식 폐지 | memory-receipts 패치 다시 맞춤 범위 넓음(추정) | omo-ai #16910, #17074(omo-a 검토) |
| 배경 대기 목록 | `waitingOn.background`를 32개까지만 기록 | `src/work.ts:74` | senpi #8412(senpi-f 검토) |

12-06 검토 6절의 D 항목(fallback 턴 범위, 정책 거절, 401, 사용 한도 중 RPC 입력 실패, ulw 무장, 모델 자동 최신화 등)은 5.1.152에도 들어 있습니다.

## 7. 가안 1(소스 빌드) 작업 크기, 패치 40개 기준

12-06 추정(14~20 작업일, 패치 37개)을 그대로 쓰지 않고 지금 측정으로 다시 잡았습니다. 숫자는 2절의 측정이고, 일수는 추정입니다.

| 단계 | 일 | 측정 근거 | 추정 일수 |
|---|---|---|---|
| ① 빌드 기반 | senpi 태그 소스 받기, TS 패치 적용, 빌드(12-06 실측 약 20초), 결과물 해시 고정, `host/omo-check/check.ts`·`src/engine/install.ts`·매니페스트 형식 변경 | 진입점·인증 경로 변경(4절) | 2~3일 |
| ② 옛 태그에서 JS→TS 옮기기 | 패치를 `v2026.11.18-3` 소스에 TS로 다시 씀 | 917블록, +6,940/-1,601줄, senpi 파일 133개. 받아들임 기준: 패치한 소스를 파일별로 빌드한 JS가 지금 패치한 JS와 같아야 함(12-06에 순정끼리는 92/92 바이트 같음 확인) | 4~6일 |
| ③ 새 태그로 옮기기 | git으로 `v2026.12.18-4`에 다시 적용, 충돌을 뜻으로 풂 | 133개 중 122개가 상위에서 바뀜(+10,550/-4,355). `agent-session.ts` 하나에 19개 패치가 겹침 | 4~7일 |
| ④ omo-ai 압축 파일 | replace 블록 다시 맞춤 | 7개 파일, 5.1.152에서 1곳만 맞음 | 1~2일 |
| ⑤ 게이트웨이 코드 | 비동기 읽기 15곳, 인증 소켓, 저장 형식 20, thread 오류 이름, 진입점, 계약 시험 | 4절 | 2~3일 |
| ⑥ 검증 | 패치별 시험, 계약 시험, test:all, 뮤테이션, 세션 사본 이어받기, 되돌림(저장소 백업) | - | 2~3일 |
| 합계 | | | 약 15~24 작업일 |

- 흡수(B) 후보로 빠질 패치가 있으면 줄어듭니다. 12-06 검토와 이번 구간 검토에서 B 확정은 없습니다. 후보는 각 구간 파일에 있습니다.
- 하위 작업 병렬로 달력 시간은 줄일 수 있습니다. 다만 같은 파일(`agent-session.ts` 등)을 고치는 패치는 순서대로 해야 하고, 무거운 시험은 슬롯 상한(전체 2, mutation 단독)을 지킵니다.
- 가안 2(5.1.86) 크기: 충돌 14개 파일·16블록, 압축 파일 2개 다시 맞춤, 저장 형식 14→16, 버그 627 수정 별도 이식. 약 3~5 작업일(추정). 묶음 전환 문제는 그대로 남아서, 다음 업그레이드 때 가안 1의 ①~⑥을 거의 다 다시 해야 합니다(추정).

## 8. 배포 방법 두 가지 (가안 1)

| 항목 | (가) 미리 빌드한 결과물을 해시로 고정 | (나) 설치하는 맥에서 빌드 |
|---|---|---|
| 하는 일 | 릴리스 때 우리가 senpi(태그 + 우리 패치)를 빌드해 결과물을 배포. 설치기는 받은 결과물의 sha256을 매니페스트와 대조 | 설치·업데이트 때 맥에서 senpi 태그 소스를 받고 `npm ci`, 패치 적용, 빌드 |
| 설치 맥에 필요한 것 | 지금과 같음(npm 설치만) | git, Node/npm 빌드 도구, GitHub·npm 네트워크(12-06 실측: 패키지 461개 설치) |
| 검증 | 결과물 해시로 지금 매니페스트처럼 검증 가능 | 묶음에 빌드 폴더 경로가 들어가서(12-06 확인) 맥마다 결과 해시가 달라짐. 입력(소스·패치)만 검증 가능 |
| 업데이트 시간·실패 위험 | 짧음. 받기만 함 | 길고(설치+빌드), 맥 환경 차이로 빌드가 실패할 수 있음 |
| 개인정보 | 빌드 폴더 경로가 묶음에 들어감. 고정된 중립 경로에서 빌드하고 결과물을 보안검사에 넣어야 함 | 같은 문제가 각 맥에만 남음(배포물 아님) |
| 배포 부담 | 결과물 저장 위치 필요(예: 별도 npm 꾸러미, GitHub 릴리스 첨부). 묶음 크기 약 43 MiB(12-06 실측). MIT 고지 포함 | 저장 위치 없음 |
| 라이선스 | senpi MIT: 고친 결과물 재배포 가능(고지 필요). omo-ai(SUL 1.0)는 지금처럼 npm에서 받아 설치본에 패치 | 같음 |
| 되돌림 | 이전 결과물·매니페스트를 남기면 바로 되돌림 | 이전 빌드 폴더를 남겨야 함 |

- 권장(추정): (가). 이유: 설치 맥에 빌드 도구가 필요 없고, 지금 매니페스트처럼 해시로 검증하며, 업데이트가 짧습니다. 정할 것: 결과물 저장 위치, 빌드 경로 고정 방법.

## 9. 운영자가 정할 것

1. 엔진 업그레이드 방향(하나를 고름)
   - 가안 1: 소스 빌드로 5.1.152(또는 시작 시점 최신)까지. 약 15~24 작업일(추정). 12월 수정 전부 받음.
   - 가안 2: 5.1.86까지만. 약 3~5 작업일(추정). 12월 수정 없음, 묶음 전환은 다음으로 미룸.
   - 가안 0: 5.1.79 유지. 버그 627 수정만 작은 엔진 패치로 넣음(3절 끝, 추정 1일 안팎 + 시험).
2. 가안 1이면 배포 방법: (가) 미리 빌드 + 해시 고정 / (나) 설치 맥에서 빌드. 권장 (가).
3. 어느 가안이든 5.1.112 이상으로 올리기 전에: 증거 폴더 자동 삭제를 끌 위치(`evidence.retention_days: 0`, 운영자 `~/.omo` 설정 또는 저장소 `.omo` 설정). 어느 쪽을 먼저 읽는지는 확인하지 않았습니다.
- 버그 627 작은 패치는 1과 따로 정할 수 있습니다. 가안 1을 골라도 실제 적용까지 몇 주가 걸리므로, 그 사이 627을 막으려면 가안 0의 작은 패치가 필요합니다(추정).

## 10. 하지 않은 것

- 엔진 패치 이식, 후보 엔진 빌드, `check-omo.sh` 실행, 게이트웨이 코드 수정(가안 3 범위 밖).
- 버그 627·629의 끝에서 끝 재현(엔진을 띄운 계약 시험), 기존 세션 파일 사본 이어받기, 새 모델 실제 호출.
- 운영 엔진, 운영 게이트웨이, 운영 DB, `~/.zigmini`는 건드리지 않았습니다.

## 증거

- `dryrun/dev-on-5.1.79.json`, `dev-on-5.1.86.json`, `dev-on-5.1.152.json`, `merge3-5.1.86.json`(스크립트 `scripts/dryrun.ts`, `scripts/merge3.ts`, 12-06 검토에서 가져옴).
- `bug627/check-reader.ts`(엔진 함수를 임시 폴더에서만 떼어 씀, 엔진 코드는 커밋하지 않음), `bug627/reader-result-5.1.152.jsonl`. 재현 기록 파일은 이 맥에만 있는 `.omo/evidence/detached-child-answer-e86e82b7/`입니다.
- `patch-size.md`(패치별 크기와 상위 변경량).
- `review/*.md`(구간별 변경 기록 분류).
- 순정 설치본과 senpi 소스는 `~/Documents/zigmini-output/tmp/engine-c1c1b1b8/`에 받았고, 작업이 끝나면 지웁니다.
