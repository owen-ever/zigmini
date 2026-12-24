# 엔진 5.1.188 전환: 핀에 묶인 시험 분류

작업: 0d5f1d7d의 시험 전환 부분, 2026-12-24(KST). 코드를 읽어서만 나눴습니다. **시험, 타입 검사, 뮤테이션, 엔진 실행은 하지 않았습니다.**

## 분류별 파일 수

| 분류 | 파일 수 | 뜻 |
|---|---|---|
| 1 | 111 | 저장해 둔 옛 파일이나 고정된 옛 버전을 시험함. 핀과 관계없어 그대로 둠 |
| 2 | 191 | 실제 엔진 위에서 게이트웨이 동작을 시험함. 새 엔진으로 돌게 함 |
| 3 | 68 | 5.1.79 트리 안의 옛 패치를 시험함. 대체 가드가 있으면 뺌(이 작업은 지우지 않음) |
| 합 | 370 | 실행 단위 파일(`*.test.ts`, `*.inproc.ts`, `*.live.ts`) |

- 찾은 방법: `test/`의 실행 단위 파일마다 import를 따라가 `test/fixtures/contract-engine.ts`에 닿는 파일, 그리고 옛 패치·매니페스트·pristine 파일을 읽는 파일을 모았습니다. 가드 파일(`*.guards.ts`)은 그것을 실행하는 시험과 함께 움직이므로 따로 세지 않았습니다.
- 한 파일에 게이트웨이 가드와 엔진 가드가 함께 있으면(agent-isolation-t02, t05, t07, t08, t11, t16, t18) 분류 2입니다. 엔진 가드는 산출물 핀에서 패치를 붙이지 않고 묶인 엔진의 파일을 그대로 불러옵니다.
- 대체 가드는 작업 폴더 `engine-port-0d5f1d7d`의 `test/unit/engine-source-*.guards.ts`입니다. 2026-12-24에 있던 파일만 "있음"으로 썼습니다. 이식이 진행 중이라 목록은 늘어납니다.

## 열린 점

2026-12-24 02:35의 상태: O1, O2, O3, O8은 채웠습니다(`test/engine-source/`에 새 가드가 있음). O5의 계약 시험은 정해진 동작에 맞게 고쳤고 아직 돌리지 않았습니다. O6, O7, O9, O10은 채우지 않습니다. 엔진이 스스로 하는 일이거나 새 엔진에 그 표시가 없어서, 우리 수정이 지키는 동작이 아니기 때문입니다. O11은 운영자 결정(명령 23)입니다. O4는 필요 없다고 정했습니다. 모델 목록을 새 엔진 그대로 쓰기 때문입니다. O12는 저장소 계약 시험 `engine-store-rollback`과 `engine-handoff-chain`이 5.1.79에서 만든 세션을 새 엔진으로 엽니다. O13은 계약 시험 전체를 돌릴 때 봅니다. 분류 3의 시험 68개는 이 표대로 저장소에서 뺐습니다.

| 번호 | 내용 | 필요한 일 |
|---|---|---|
| O1 | **compaction-original 계열(15개 파일)의 대체 가드가 없고, `series.json`에도 compaction-original과 compaction-original-payload가 없습니다.** 빠지는 동작: 검증된 원문 영수증의 저장, 요약 안 원문 구역 한 번만 넣기, 보내기 직전 원문 손실 검사, 보호 요약의 대체 요약, 손상된 기록의 비활성화, `originalInputProtectionVersion` 보고 | 이 기능을 옮길지 정해야 함. `original-input` 가드는 입력 형식 검사만, `compaction-port` 가드는 `task-intent` 출처만 봄 |
| O2 | `engine-5179-failover`: `provider-failover`와 `compaction-recovery`는 `series.json`에 있지만 패치와 가드가 아직 없습니다. compaction-long-context(기본 창을 넘는 요약을 100만 토큰 모델로 보내기, 최신 Sonnet 먼저, 막힌 후보 건너뛰기)는 `series.json`에 이름이 없습니다 | 두 가드가 생긴 뒤 동작마다 다시 대조. long-context가 어느 패치에 들어가는지 확인 |
| O3 | agent-isolation t07, t08, t09, t10, t12~t18의 새 가드가 아직 없습니다(모두 `series.json`에 있음). 분류 2의 엔진 가드와 계약 시험은 그 패치가 옮겨질 때까지 새 엔진에서 실패합니다. t16의 omo.js 연결 가드 여섯 개는 옛 패치의 글자를 읽어 실행하므로, 핀을 바꾼 뒤에도 통과하지만 새 엔진을 증명하지 않습니다 | 패치가 옮겨진 뒤 실행. t15와 t16의 omo.js 부분은 omo 쪽 새 가드가 있어야 뺄 수 있음 |
| O4 | `engine-5179-terra`: ChatGPT 구독 경로에 Terra, GPT-6.2 Sol, Astra가 있는지 보는 새 가드가 없습니다 | upstream 가드 하나를 더하거나, 필요 없다고 정함 |
| O5 | `category-models`: Sonnet 5.6 단계는 운영자 결정으로 빠졌습니다(새 가드의 머리말). 새 메인 세션의 첫 모델도 upstream을 따릅니다. 묶음 네 개의 표가 같은지 보는 가드는 소스에서 묶으면 필요 없습니다. 계약 시험은 없어진 하위 작업 종류 이름과 Sonnet 기대값이 맞지 않을 수 있습니다 | 계약 시험을 새 엔진에서 돌려 확인 |
| O6 | `child-engine`: "우리가 등록한 모델이 하위 작업 시작의 모델 목록에 있다"를 보는 새 가드가 없습니다 | 모델이 upstream에 있어 위험은 작음. 확인 필요 |
| O7 | `fallback-restore`: "로그인해도 거절 때문에 고정된 모델은 그대로 둔다"가 새 가드에 없습니다 | 새 가드에 한 사례 추가 |
| O8 | `init-deep-advisor`: "옛 HEAD의 명시 실행은 새 HEAD의 권유 실행을 막지 않는다"가 이름으로 확인되지 않습니다. 새 가드의 "a read at another HEAD ... runs"가 가장 가깝습니다 | 옮긴 작업이 확인 |
| O9 | `rpc-login`: "AuthStorage.login이 옵션을 넘기고 자격 증명을 저장한다" 가운데 저장 부분이 이름으로 확인되지 않습니다 | 옮긴 작업이 확인 |
| O10 | `table-model-missing`: 표시를 붙이는 방식이 upstream의 `modelConfigFallback`으로 바뀌었습니다. "작업 기록을 다시 열어도 표시가 남는다"에 해당하는 새 가드가 없습니다 | 다시 연 자식 세션의 사례 추가 |
| O11 | `sonnet-5-6`: 지시문 기대가 "5.5 지시문"에서 "공통 지시문"으로 바뀌었습니다 | 의도한 변화인지 확인 |
| O12 | `agent-process-children`의 "변경 전에 만든 자식" 시험은 산출물 핀에서 변경 전 엔진을 만들 수 없습니다. 같은 엔진을 다시 띄워 자식을 되살리는 부분만 남습니다 | 5.1.79에서 만든 세션을 새 엔진으로 여는 시험은 저장 형식 작업의 몫 |
| O13 | 엔진 안의 파일 경로, 함수 모양, 문구를 직접 읽는 시험입니다. 파일은 5.1.188 소스에 있지만 내용이 같은지는 돌려야 압니다 | 첫 산출물로 이 파일들을 먼저 실행 |

세션 기록 읽기(`getEntries`, `getBranch`, `buildSessionContext`)는 5.1.188에서 Promise입니다. 분류 2의 공통 도구와 inproc 계약 시험은 기다리도록 고쳤고, 옛 엔진에서도 같습니다. 유료 실행용 `test/fixtures/compaction-live-native.ts`는 고치지 않았습니다. 이 도구는 compaction-original 패치가 든 매니페스트만 받으므로 O1과 함께 정합니다.

## 분류 3의 동작 대조

왼쪽 동작은 옛 가드 이름의 요지입니다. "있음"은 같은 동작의 가드 이름을 새 파일에서 찾았다는 뜻이고, 실행해 본 것은 아닙니다. 매니페스트에 묶는 가드(`patch binds ...`)와 묶음 파일 비교는 소스에서 묶으면 필요 없습니다.

| 옛 가드 | 동작 | 새 가드 | 결과 |
|---|---|---|---|
| account-hold-recheck | 위임 입력의 보류 재확인, 자동 입력은 유지, 사람 입력, 명시된 초기화 시각, 새 사용량, 주간 한도, 다른 모델의 한도, 계정 풀에 맡김 | engine-source-account-hold-recheck | 여덟 가지 모두 있음 |
| category-models | Opus 5.6 먼저와 5.5 다음, 구독과 API 키, 5.6이 없는 목록, 사용자가 쓴 모델 | engine-source-upstream-category-models | 있음. O5 |
| child-engine | SENPI_BIN이 같은 엔진을 가리킴 | engine-source-upstream-child-engine | 있음. O6 |
| cli-login-url | 주소 전달, 붙여 넣은 코드로 로그인 | engine-source-upstream-cli-login-url | 모두 있음 |
| compile-cache-env | 상속, 명시 값과 제거, 비슷한 이름 거절, win32 대소문자 | engine-source-compile-cache-env | 모두 있음 |
| detached-child-answer | 수명 기록 세 종류를 건너뜀, 다른 기록에서 멈춤 | engine-source-upstream-detached-child-answer | 모두 있음 |
| extra-usage-release | 사용량 값 보존, 시각, 캐시, 해제 조건, 저장소 병합, 사람 턴과 자동 턴 | engine-source-extra-usage-release | 모두 있음 |
| failover | 요약 모델 순서, 막힌 후보, 계정 이동, 거절 분류 | 아직 없음 | O2 |
| fallback-restore | 로그인 뒤 복귀, 기록 없는 경우, 세션 수준 유지와 맞춤, 터미널 | engine-source-fallback-restore | 있음. 거절 고정은 O7 |
| git-guard-env | 보호 값 유지, 다음 세대, 제거 거절, 불완전한 값, 없는 값 | engine-source-git-guard-env | 모두 있음 |
| git-master-original | 원문 그대로 읽기, 설정이 있어도 그대로, 자식의 load_skills, 대역 설정 | engine-source-git-master-original | 모두 있음 |
| init-deep-advisor | 자식에서 권유 안 함, HEAD 처리, 실행 잠금과 넘김, 시간 한도, 죽은 소유자, 파일 오류 | engine-source-init-deep-advisor | 있음. O8 |
| memory-receipts | 영수증 줄 제외, 실제 내용은 셈 | engine-source-memory-receipts | 모두 있음 |
| opus-5-6 | 목록, 5.5와의 관계, 지시문, 대체 순서, 도구 강제 안 함 | engine-source-upstream-opus-5-6 | 있음. 지시문은 5.6 전용으로 바뀜 |
| required-question | 필수 대기 중 시간 멈춤, 선택 질문, 최대 시간, 넘기기 | engine-source-required-question-safe-point | 네 가지 모두 있음 |
| restart-contract | park 기록, 정지와 넘김, 죽은 기록, 다음 세대, 정리 | engine-source-restart-contract | 다섯 가지 모두 있음 |
| resume-release-barrier | 진행 중 해제를 기다림, 새 보류, 기다리지 않는 두 경우, 신호 | engine-source-resume-release-barrier | 모두 있음 |
| rpc-login | 취소 문구, 오류 문구, CLI 계정 판정, 옮긴 계정, 옵션 전달 | engine-source-rpc-login | 있음. O9 |
| session-held-reopen | 거절 코드 유지, 8회를 넘겨 기다림, 실제 실패는 8회 | engine-source-session-held-reopen | 모두 있음 |
| settle-order | 처리기가 끝난 뒤 한 번, 사람 입력 | engine-source-settle-order | 모두 있음 |
| sonnet-5-6 | 목록과 값, 지시문, 도구 강제 안 함 | engine-source-upstream-sonnet-5-6 | 있음. O11 |
| table-model-missing | 표의 모델만 넘어감, 사용자 모델, 자식 프로세스, 잘못된 값 거절 | engine-source-upstream-table-model-missing | 방식이 다름. O10 |
| terra | 구독 경로의 세 모델 | 없음 | O4 |
| thinking-scope | 공유 기억 안 씀, 터미널은 그대로, 전환, 맞춤, 명시 수준 | engine-source-thinking-scope | 다섯 가지 모두 있음 |
| compaction-original 계열 | 원문 보호 전체 | 없음 | O1 |
| agent-isolation-t15 | 작업 풀의 확인, 호스트 세션 넘김, 거절 문구, 스킬 확인 | 아직 없음 | O3 |

## 파일별 표

"무엇을 시험하나"는 그 파일이나 가드의 첫 시험 이름입니다(영어 원문).

### 분류 3

| 파일 | 분류 | 무엇을 시험하나 | 대체 | 열린 점 |
|---|---|---|---|---|
| `test/mutation/agent-isolation-t12.test.ts` | 3 | agent isolation todo 12 engine guards kill a seeded sample of code mutants of the media input, output and disp | engine-source-agent-isolation-t12(아직 없음, series.json에는 있음) | O3. 옛 패치의 줄만 변이시킴. 단위 가드는 분류 2로 남음 |
| `test/mutation/agent-isolation-t13.test.ts` | 3 | agent isolation todo 13 guards kill a seeded sample of code mutants of the handle ownership and restore decisi | engine-source-agent-isolation-t13(아직 없음, series.json에는 있음) | O3. 옛 패치의 줄만 변이시킴. 단위 가드는 분류 2로 남음 |
| `test/mutation/agent-isolation-t14.test.ts` | 3 | agent isolation todo 14 guards kill a seeded sample of code mutants of the inherited child authority, executor | engine-source-agent-isolation-t14(아직 없음, series.json에는 있음) | O3. 옛 패치의 줄만 변이시킴. 단위 가드는 분류 2로 남음 |
| `test/mutation/agent-isolation-t15.test.ts` | 3 | agent isolation todo 15 guards kill a seeded sample of code mutants of the workpool worker resolve, the transf | engine-source-agent-isolation-t15(아직 없음, series.json에는 있음) | O3. 압축된 omo-task.js의 글자를 잘라 실행하므로 새 엔진에서 못 돌림 |
| `test/mutation/agent-isolation-t17.test.ts` | 3 | agent isolation todo 17 guards kill a seeded sample of code mutants of wake admission, the user stop and relea | engine-source-agent-isolation-t17(아직 없음, series.json에는 있음) | O3. 옛 패치의 줄만 변이시킴. 단위 가드는 분류 2로 남음 |
| `test/mutation/engine-5151-thinking-scope.test.ts` | 3 | equality-flip | engine-source-thinking-scope | - |
| `test/mutation/engine-5179-account-hold-recheck.test.ts` | 3 | 5179 an automated input keeps a guessed account hold after the provider recovered (senpi#3131) | engine-source-account-hold-recheck | - |
| `test/mutation/engine-5179-category-models.test.ts` | 3 | 5179 category-models: the four bundles hold one table, so the task tool, the memory work and omo doctor --mode | engine-source-upstream-category-models | O5 |
| `test/mutation/engine-5179-child-engine.test.ts` | 3 | 5179 child-engine: SENPI_BIN names the engine CLI that carries the gateway's patches, not the npm bundle | engine-source-upstream-child-engine | O6 |
| `test/mutation/engine-5179-cli-login-url.test.ts` | 3 | 5179 cli-login-url: a copy-code login on 2.1.351 output takes the pasted code and ends signed in | engine-source-upstream-cli-login-url | - |
| `test/mutation/engine-5179-compile-cache-env.test.ts` | 3 | 5179 a daemon keeps the NODE_COMPILE_CACHE of the process that ensures it | engine-source-compile-cache-env | - |
| `test/mutation/engine-5179-detached-child-answer.test.ts` | 3 | 5179 detached-child-answer: any other custom line after the answer still stops the read before it | engine-source-upstream-detached-child-answer | - |
| `test/mutation/engine-5179-extra-usage-release.test.ts` | 3 | 5179 bug 678: a usage poll keeps extra_usage.is_enabled only when the body holds that boolean | engine-source-extra-usage-release | - |
| `test/mutation/engine-5179-failover.test.ts` | 3 | 5179 a summary over the standard window goes to the credit-free 1M main model | 없음 | O2 |
| `test/mutation/engine-5179-fallback-restore.test.ts` | 3 | 5179 bug 641: a sign-in during a transient fallback reverts to the original model at the next turn boundary | engine-source-fallback-restore | O7 |
| `test/mutation/engine-5179-git-guard-env.test.ts` | 3 | 5179 a daemon of a guarded engine keeps the guard entry, renumbered, and drops the parent's other git config | engine-source-git-guard-env | - |
| `test/mutation/engine-5179-git-master-original.test.ts` | 3 | 569 a read of the git-master skill with default omo.json gets the SKILL.md text unchanged | engine-source-git-master-original | - |
| `test/mutation/engine-5179-init-deep-advisor.test.ts` | 3 | 429 the advisor proposes in a top-level session and never in a task, DAG or member child session | engine-source-init-deep-advisor | O8 |
| `test/mutation/engine-5179-memory-receipts.test.ts` | 3 | equality-flip | engine-source-memory-receipts | - |
| `test/mutation/engine-5179-opus-5-6.test.ts` | 3 | 5179 opus-5-6: the Anthropic catalog lists Claude Opus 5.6 with the documented limits, prices and thinking lev | engine-source-upstream-opus-5-6 | - |
| `test/mutation/engine-5179-required-question.test.ts` | 3 | expire-through-question | engine-source-required-question-safe-point | - |
| `test/mutation/engine-5179-restart-contract.test.ts` | 3 | 5179 an open retained session writes no record entry and clears an earlier park of its path | engine-source-restart-contract | - |
| `test/mutation/engine-5179-resume-release-barrier.test.ts` | 3 | 5179 a Resume for a newer Stop waits for the release in flight, then releases the newer holds (aborted resume  | engine-source-resume-release-barrier | - |
| `test/mutation/engine-5179-rpc-login.test.ts` | 3 | 5179 rpc-login: a login its client cancelled ends 'Login cancelled' whatever its abort raised | engine-source-rpc-login | O9 |
| `test/mutation/engine-5179-session-held-reopen.test.ts` | 3 | 5179 a held refusal keeps its code and errorData, any other refusal is an open failure | engine-source-session-held-reopen | - |
| `test/mutation/engine-5179-settle-order.test.ts` | 3 | 5179 clients hear agent_settled once, only after every extension agent_settled handler finished | engine-source-settle-order | - |
| `test/mutation/engine-5179-sonnet-5-6.test.ts` | 3 | 5179 sonnet-5-6: the Anthropic catalog lists Claude Sonnet 5.6 with the documented limits, prices and thinking | engine-source-upstream-sonnet-5-6 | O11 |
| `test/mutation/engine-5179-table-model-missing.test.ts` | 3 | 5179 table-model-missing: the category table's own models are marked, the picked one and the ones after it | engine-source-upstream-table-model-missing | O10 |
| `test/mutation/engine-compaction-original-claude.test.ts` | 3 | 357 claude guards kill seeded mutants of the patch lines they own | 없음 | O1. 대체 가드가 생기기 전에는 빼지 않음 |
| `test/mutation/engine-compaction-original-fallback.test.ts` | 3 | 357 fallback guards kill seeded mutants of the patch lines they own | 없음 | O1. 대체 가드가 생기기 전에는 빼지 않음 |
| `test/mutation/engine-compaction-original-gaps.test.ts` | 3 | 357 gaps guards kill seeded mutants of the patch lines they own | 없음 | O1. 대체 가드가 생기기 전에는 빼지 않음 |
| `test/mutation/engine-compaction-original-lab.test.ts` | 3 | bug 418 lab engine roots guards kill seeded mutants | 없음 | O1. 대체 가드가 생기기 전에는 빼지 않음 |
| `test/mutation/engine-compaction-original-payload.test.ts` | 3 | 357 payload guards kill seeded mutants of the patch lines they own | 없음 | O1. 대체 가드가 생기기 전에는 빼지 않음 |
| `test/mutation/engine-compaction-original-summary.test.ts` | 3 | 357 summary guards kill seeded mutants of the patch lines they own | 없음 | O1. 대체 가드가 생기기 전에는 빼지 않음 |
| `test/mutation/engine-compaction-original.test.ts` | 3 | 357 original guards kill seeded mutants of the patch lines they own | 없음 | O1. 대체 가드가 생기기 전에는 빼지 않음 |
| `test/unit/agent-isolation-t15.test.ts` | 3 | T13 engine: an ordinary session has no owner; a managed one has none until the host activates a binding, and l | engine-source-agent-isolation-t15(아직 없음, series.json에는 있음) | O3. 압축된 omo-task.js의 글자를 잘라 실행하므로 새 엔진에서 못 돌림 |
| `test/unit/engine-5151-thinking-scope.test.ts` | 3 | a session-scoped engine neither reads nor writes the shared per-model memory but still reads the configured de | engine-source-thinking-scope | - |
| `test/unit/engine-5179-account-hold-recheck.test.ts` | 3 | 5179 an automated input keeps a guessed account hold after the provider recovered (senpi#3131) | engine-source-account-hold-recheck | - |
| `test/unit/engine-5179-category-models.test.ts` | 3 | 5179 category-models: the four bundles hold one table, so the task tool, the memory work and omo doctor --mode | engine-source-upstream-category-models | O5 |
| `test/unit/engine-5179-child-engine.test.ts` | 3 | 5179 child-engine: SENPI_BIN names the engine CLI that carries the gateway's patches, not the npm bundle | engine-source-upstream-child-engine | O6 |
| `test/unit/engine-5179-cli-login-url.test.ts` | 3 | 5179 cli-login-url: a copy-code login on 2.1.351 output takes the pasted code and ends signed in | engine-source-upstream-cli-login-url | - |
| `test/unit/engine-5179-compile-cache-env.test.ts` | 3 | 5179 a daemon keeps the NODE_COMPILE_CACHE of the process that ensures it | engine-source-compile-cache-env | - |
| `test/unit/engine-5179-detached-child-answer.test.ts` | 3 | 5179 detached-child-answer: any other custom line after the answer still stops the read before it | engine-source-upstream-detached-child-answer | - |
| `test/unit/engine-5179-extra-usage-release.test.ts` | 3 | 5179 bug 678: a usage poll keeps extra_usage.is_enabled only when the body holds that boolean | engine-source-extra-usage-release | - |
| `test/unit/engine-5179-failover.test.ts` | 3 | 5179 a summary over the standard window goes to the credit-free 1M main model | 없음 | O2 |
| `test/unit/engine-5179-fallback-restore.test.ts` | 3 | 5179 bug 641: a sign-in during a transient fallback reverts to the original model at the next turn boundary | engine-source-fallback-restore | O7 |
| `test/unit/engine-5179-git-guard-env.test.ts` | 3 | 5179 a daemon of a guarded engine keeps the guard entry, renumbered, and drops the parent's other git config | engine-source-git-guard-env | - |
| `test/unit/engine-5179-git-master-original.test.ts` | 3 | 569 a read of the git-master skill with default omo.json gets the SKILL.md text unchanged | engine-source-git-master-original | - |
| `test/unit/engine-5179-init-deep-advisor.test.ts` | 3 | 429 the advisor proposes in a top-level session and never in a task, DAG or member child session | engine-source-init-deep-advisor | O8 |
| `test/unit/engine-5179-memory-receipts.test.ts` | 3 | 5179 receipt lines in system/agreements.md do not count toward the memory estimate | engine-source-memory-receipts | - |
| `test/unit/engine-5179-opus-5-6.test.ts` | 3 | 5179 opus-5-6: the Anthropic catalog lists Claude Opus 5.6 with the documented limits, prices and thinking lev | engine-source-upstream-opus-5-6 | - |
| `test/unit/engine-5179-required-question.test.ts` | 3 | a required wait survives inactivity; the last settlement starts a fresh full lease | engine-source-required-question-safe-point | - |
| `test/unit/engine-5179-restart-contract.test.ts` | 3 | 5179 an open retained session writes no record entry and clears an earlier park of its path | engine-source-restart-contract | - |
| `test/unit/engine-5179-resume-release-barrier.test.ts` | 3 | 5179 a Resume for a newer Stop waits for the release in flight, then releases the newer holds (aborted resume  | engine-source-resume-release-barrier | - |
| `test/unit/engine-5179-rpc-login.test.ts` | 3 | 5179 rpc-login: a login its client cancelled ends 'Login cancelled' whatever its abort raised | engine-source-rpc-login | O9 |
| `test/unit/engine-5179-session-held-reopen.test.ts` | 3 | 5179 a held refusal keeps its code and errorData, any other refusal is an open failure | engine-source-session-held-reopen | - |
| `test/unit/engine-5179-settle-order.test.ts` | 3 | 5179 clients hear agent_settled once, only after every extension agent_settled handler finished | engine-source-settle-order | - |
| `test/unit/engine-5179-sonnet-5-6.test.ts` | 3 | 5179 sonnet-5-6: the Anthropic catalog lists Claude Sonnet 5.6 with the documented limits, prices and thinking | engine-source-upstream-sonnet-5-6 | O11 |
| `test/unit/engine-5179-table-model-missing.test.ts` | 3 | 5179 table-model-missing: the category table's own models are marked, the picked one and the ones after it | engine-source-upstream-table-model-missing | O10 |
| `test/unit/engine-5179-terra.test.ts` | 3 | 5179 both bundle catalogs mirror the provider JSON exactly | 없음 | O4 |
| `test/unit/engine-compaction-original-claude.test.ts` | 3 | new revision cold seeds originals and stable revision preserves continuity | 없음 | O1. 대체 가드가 생기기 전에는 빼지 않음 |
| `test/unit/engine-compaction-original-fallback.test.ts` | 3 | R-4' eligibility follows the failing site: summary failures qualify, refusals, account and auth failures, unde | 없음 | O1. 대체 가드가 생기기 전에는 빼지 않음 |
| `test/unit/engine-compaction-original-gaps.test.ts` | 3 | resume admission: an unprotected plan is planned again with the branch's region and record, a protected plan i | 없음 | O1. 대체 가드가 생기기 전에는 빼지 않음 |
| `test/unit/engine-compaction-original-lab.test.ts` | 3 | a check-omo layout gives its candidate and the stock beside it | 없음 | O1. 대체 가드가 생기기 전에는 빼지 않음 |
| `test/unit/engine-compaction-original-package.test.ts` | 3 | the original patch before the thinking scope patch | 없음 | O1. 대체 가드가 생기기 전에는 빼지 않음 |
| `test/unit/engine-compaction-original-payload.test.ts` | 3 | the structural locator counts only the code-owned prefix of a user message text, in every payload shape | 없음 | O1. 대체 가드가 생기기 전에는 빼지 않음 |
| `test/unit/engine-compaction-original-summary.test.ts` | 3 | bug 385: a normal summary whose model <task-intent> differs from the stored one is accepted and the region is  | 없음 | O1. 대체 가드가 생기기 전에는 빼지 않음 |
| `test/unit/engine-compaction-original.test.ts` | 3 | verified receipt preserves exact blocks: multi-block and 9900-byte Unicode originals render, strip and decode  | 없음 | O1. 대체 가드가 생기기 전에는 빼지 않음 |

### 분류 2

| 파일 | 분류 | 무엇을 시험하나 | 바꾼 것 | 열린 점 |
|---|---|---|---|---|
| `test/contract/account-hold-recovery.contract.test.ts` | 2 | after the provider recovers, the operator's continue to a held work reaches the provider; a status request kee | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/accounts-api.contract.test.ts` | 2 | status: everyone the host guard admits reads it without URLs, codes, e-mails or keys; the front host and a for | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/accounts-attention-gateway.contract.test.ts` | 2 | engine ready opens no accounts session; the first client status read puts the seeded Claude CLI slot on the no | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/accounts-attention.contract.test.ts` | 2 | a seeded Claude CLI slot that must sign in again is needs_attention at start and publishes one notice at engin | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/accounts-model-handoff.contract.test.ts` | 2 | the first account gives the open main and work sessions a model; their next turn answers without restart or op | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/accounts-partial-block.contract.test.ts` | 2 | one blocked Claude account beside a serving one keeps Claude ok and the gateway ready; the block shows on its  | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/accounts-relogin.contract.test.ts` | 2 | 617: re-login of a Claude CLI account asks its name, then its sign-in method, and a cancel keeps the account a | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/accounts-rpc.contract.test.ts` | 2 | fact 1: an accounts session opened without zgw_conv is not main, the hub drops its frames, native maintenance  | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/accounts-service.contract.test.ts` | 2 | a fake OAuth login reaches done through the service, the account is listed, and the closed session leaves main | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-authority-guard-bridge.contract.test.ts` | 2 | a managed agent session the Hub never governed cannot write, and the refusal is logged | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-authority-guard.contract.inproc.ts` | 2 | Local scripted HTTP fixture | 고침(파일 자체) | - |
| `test/contract/agent-code-tools.contract.test.ts` | 2 | T10_TYPESCRIPT_PACKAGE | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | O3 |
| `test/contract/agent-collaboration-admission.contract.test.ts` | 2 | registered native admission preserves owner barrier FIFO and consumed before ACK | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-collaboration-api.contract.test.ts` | 2 | registered main tool reaches authenticated HTTP and durable queued request | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | - |
| `test/contract/agent-collaboration-baseline.contract.test.ts` | 2 | F3-D2 a managed agent with no grant replies through zgw_agent_result without a card and the request completes  | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | - |
| `test/contract/agent-collaboration-chain.contract.test.ts` | 2 | Q-09 registered five-hop peer chain rejects ancestry but admits a same-kind separate question | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-collaboration-copy.contract.test.ts` | 2 | G19-H an agent that receives a result with an ordinary file gets exactly one Collaboration copy in its knowled | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-collaboration-f3.contract.test.ts` | 2 | F3 D1 the requester's socket gets the running and completed statuses and the reply with the result text as liv | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-collaboration-final-reply.contract.test.ts` | 2 | Q-19 a child that ends interrupted without a result wakes its idle waiting_peer parent once with that state | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-collaboration-flow.contract.test.ts` | 2 | Q-06 a peer's required owner question holds only its request; the owner's inbox answer resumes it once and the | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-collaboration-gaps-counterexample.contract.test.ts` | 2 | T12-QF early B result, unrelated A owner turn, gateway crash, result retry, A rotation and stale ACK give one  | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-collaboration-gaps-engine.contract.test.ts` | 2 | Q-01 main stages a brief to A, A seals outputs/answer.txt with result DONE, and main reads the sealed bytes | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-collaboration-gaps-race.contract.test.ts` | 2 | Q-08 real engine: B's reply before A settles and an independent B->A root each wake their own request without  | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-collaboration-gaps-restart.contract.test.ts` | 2 | Q-10 SIGKILL before the admission commit leaves no admitted request after a real gateway restart | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-collaboration-notice.contract.test.ts` | 2 | C-4 every collaboration message gets one fallback notice in its own conversation, live and stored, after the m | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-collaboration-read-engine.contract.test.ts` | 2 | F3 a peer's PDF text read is held, settles exactly, the owner allows it, and the resumed read is delivered onc | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | - |
| `test/contract/agent-collaboration-results.contract.test.ts` | 2 | Q-08 an explicit result seals the listed output, commits after settle and wakes the requester once | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-collaboration-stop.contract.test.ts` | 2 | F2-1 real engine: a failed get_state RPC in A's dispatch is logged and reported, A's input stays queued, and A | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-collaboration-tool-permission.contract.test.ts` | 2 | Q-07 a request held on a 294 tool permission card keeps its dependent child queued while an independent reques | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | - |
| `test/contract/agent-compaction.contract.test.ts` | 2 | agent (a): automatic compaction preserves the role and original MEMORY snapshot | 공통 고정 도구(compaction-policy.ts, contract-engine.ts)로 바뀜 | - |
| `test/contract/agent-goal-wake-hub.contract.test.ts` | 2 | T17-A owner stop through the Hub: a peer agent's request does not lift it; the owner's own message does | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | O3 |
| `test/contract/agent-goal-wake.contract.test.ts` | 2 | T17-H goal and todo, one scheduled wake delivered exactly once, then the work finishes | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | O3 |
| `test/contract/agent-isolation-chain.contract.test.ts` | 2 | zgw.agent_skills | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | O3 |
| `test/contract/agent-lock-wake.contract.test.ts` | 2 | a locked gateway stops an agent's own scheduled wake, later wakes stay refused, and the owner's message after  | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | O3 |
| `test/contract/agent-maintenance.contract.test.ts` | 2 | main and agent permit maintenance while mismatched agent ownership and unknown roles fail closed | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-media-tools.contract.test.ts` | 2 | T12 media input, outbound bytes, outputs and HTML display of a registered agent stay inside its grants on the  | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | O3 |
| `test/contract/agent-memory-background.contract.test.ts` | 2 | QA-BACKGROUND: registered agent sessions start no memory reflection or dream run; main and work sessions still | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | - |
| `test/contract/agent-memory-facts.contract.test.ts` | 2 | QA-FACTS: registered agent sessions (with and without a pushed policy) start no memory facts run; main and wor | 고침: 차례마다 뒤처리가 끝난 신호(agent_settled)를 기다림(senpi#4420) | - |
| `test/contract/agent-memory-identity.contract.test.ts` | 2 | QA-T11-H: two registered agents' memory, prompts, onboarding and restart stay in their own trusted roots | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | - |
| `test/contract/agent-native-children.contract.test.ts` | 2 | QA-T14-H spawn: the child's tool runs under the parent's ceiling and its result reaches the parent's task | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | O3 |
| `test/contract/agent-process-children.contract.test.ts` | 2 | T14P-H spawn: a process child reads under the parent's ceiling and its result reaches the parent's task | 고침: 산출물에는 변경 전 엔진이 없어 "다시 켠 뒤 되살린 하위 작업"만 봄 | - |
| `test/contract/agent-request-rules.contract.test.ts` | 2 | zgw.compaction.geometry | 공통 고정 도구(compaction-policy.ts, contract-engine.ts)로 바뀜 | - |
| `test/contract/agent-research.contract.test.ts` | 2 | web on: fake-model webfetch and native write create a sourced company note | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-rules.contract.test.ts` | 2 | a real bridge appends the package rules and the home rules.md to main and work instructions | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-session-resume.contract.test.ts` | 2 | stale QA 11/12/13: real engine restart retains file controls rather than new creation defaults | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/agent-skill-registry.contract.test.ts` | 2 | zgw.agent_skills | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | O13 |
| `test/contract/agent-skill-workspace.contract.test.ts` | 2 | zgw.agent_skills | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | O3 |
| `test/contract/agent-stop-evidence.contract.test.ts` | 2 | T18-F/A owner Stop before the Hub saw agent_start stops the agent's turn; another agent's turn runs on | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | O3 |
| `test/contract/agent-subtask-inheritance.contract.test.ts` | 2 | T15-H task: a second task consumes the first one's result and the first resumes, both under the parent's ceili | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | O3 |
| `test/contract/agent-terminal-handles.contract.test.ts` | 2 | QA-T13-H handles: the managed agent's own background shell takes its input, output, resize and kill | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | O3 |
| `test/contract/agent-thread-owner-grant.contract.test.ts` | 2 | T26 owner pre-grant: the owner's thread_close and thread_archive grants run only on a thread the agent created | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | O3 |
| `test/contract/agent-thread-ownership.contract.test.ts` | 2 | T16-H own thread: create, list, read, send, interrupt, rename, archive and close a thread the agent created, o | 고침: 없어진 스레드 도구(보고, 보낸 편지함, 답)를 빼고 새 도구 둘이 막히는 것을 봄. 새 엔진은 열려 있는 대화와 신원이 같은 파일을 열지 않아(senpi#8975), 열려 있을 때의 거절과 아닐 때의 게이트웨이 거절을 모두 봄. 스레드 호스트가 없으면 새 엔진이 스스로 띄우므로(omo#15650), 그 스레드의 권한 상한을 봄 | - |
| `test/contract/agent-tool-aside-hold.contract.test.ts` | 2 | zgw.agent_tool_bind | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | - |
| `test/contract/agent-tool-authority-boundary.contract.inproc.ts` | 2 | T02-A main/work: a session the host opens without the managed binding keeps its native permission (full-access | 고침(파일 자체) | - |
| `test/contract/agent-tool-engine.contract.inproc.ts` | 2 | T06 guards: the clone's pre-copy refusals, the capability check, the network guard, the failed-start teardown, | 고침(파일 자체) | - |
| `test/contract/agent-tool-isolation.contract.test.ts` | 2 | Q11 bash: a normal calculation and the approved file copy work inside the work root | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | - |
| `test/contract/agent-tool-migration.contract.inproc.ts` | 2 | Local scripted HTTP fixture | 고침(파일 자체) | - |
| `test/contract/agent-tool-network.contract.inproc.ts` | 2 | QA-T08-H registered webfetch: the model's call reads an allowed public page and an allowed redirect over the c | 고침(파일 자체) | O3 |
| `test/contract/agent-tool-origin.contract.inproc.ts` | 2 | QA-T03-H: U1 hold -> allow -> one effect -> stored result -> the continuation is admitted once, as U1's work | 고침(파일 자체) | - |
| `test/contract/agent-tool-policy-gate.contract.test.ts` | 2 | a registered agent's stored grants for js_kernel_guard and thread_bind run nothing on the real engine; thread_ | 고침(파일 자체) | - |
| `test/contract/agent-tool-provider-process.contract.test.ts` | 2 | Local SDK-shaped capture | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | O3 |
| `test/contract/agent-tool-provider.contract.inproc.ts` | 2 | QA-T09-H OpenAI Responses: granted web_search and generate_image reach the wire once each; a native image is p | 고침(파일 자체) | O3 |
| `test/contract/agent-tool-races.contract.inproc.ts` | 2 | Q01/Q03: an ungranted call does no I/O; deny, cancel and free-text answers grant nothing, run nothing and do n | 고침(파일 자체) | - |
| `test/contract/agent-tool-restricted-exec.contract.inproc.ts` | 2 | T07-H bash: a granted shell computes in its own scratch root (a copy of the readable knowledge, the only home  | 고침(파일 자체) | O3 |
| `test/contract/agent-tool-resume.contract.inproc.ts` | 2 | Local scripted HTTP fixture | 고침(파일 자체) | - |
| `test/contract/attachment-flow.contract.test.ts` | 2 | attachment-flow.contract.test.ts | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/blocked-main-question.contract.test.ts` | 2 | a required main question is released at once and stays open; chat lines leave it, its late answer goes to main | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/blocked-work-question.contract.test.ts` | 2 | main's instruction queued behind a required work question ends its native wait; the question stays open and it | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/category-models.contract.test.ts` | 2 | 687 API key install: unspecified-high runs on Claude Opus 5.6 and unspecified-low on Claude Sonnet 5.6 | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | O5 |
| `test/contract/cold-session-controls.contract.test.ts` | 2 | gateway cold recovery preserves persisted work and conversation controls, not creation defaults | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/compaction-deadlock.contract.test.ts` | 2 | bug 224: a required-compaction refusal closes only its input and manual rotation answers the next message | 공통 고정 도구(compaction-policy.ts, contract-engine.ts)로 바뀜 | - |
| `test/contract/compaction-original.contract.test.ts` | 2 | C1: a gateway-receipted input is stored, protected by compaction and sent once in the next provider request | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/compaction-policy.contract.test.ts` | 2 | zgw.compaction.geometry | 공통 고정 도구(compaction-policy.ts, contract-engine.ts)로 바뀜 | O13 |
| `test/contract/compaction-recovery.contract.test.ts` | 2 | blocked summarizer is not retried and explicit switch recovers through a durable resume slice | 공통 고정 도구(compaction-policy.ts, contract-engine.ts)로 바뀜 | - |
| `test/contract/continuity-ownership.contract.test.ts` | 2 | native goal todo and child remain owned by the same parent through automatic compaction | 공통 고정 도구(compaction-policy.ts, contract-engine.ts)로 바뀜 | - |
| `test/contract/daemon-compile-cache.contract.test.ts` | 2 | an engine daemon writes its compile cache into the folder the gateway gave the engine, never into $TMPDIR | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/decision-routing.contract.test.ts` | 2 | real gateway: authenticated races, legacy completeness, recheck, receipt bound, expiry/restart and revocation | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/detached-child-answer.contract.test.ts` | 2 | 627 reopen: the same parent session reopened gets the child's real answer, completed, in its notice and task_o | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | - |
| `test/contract/diagrams.contract.test.ts` | 2 | unregistered app cannot read status, history websocket or local mixed image | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/empty-session-model-restore.inproc.ts` | 2 | empty with a different engine default | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | - |
| `test/contract/engine-rpc-auth.contract.test.ts` | 2 | an enforcing engine authenticates the bridge and preserves first and next turns | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/forced-takeover-launch.contract.test.ts` | 2 | a forced new session waits for a child that is still starting, then reconnects it | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/forced-takeover.contract.test.ts` | 2 | a forced new session waits for the turn and open questions, reconnects children, stops background work after t | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/gateway-host.contract.test.ts` | 2 | <tailscale name> | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/generation-handoff.contract.test.ts` | 2 | a session parks on the draining generation and reopens on the promoted one with the same file; a running turn  | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/git-guard-recommit.contract.test.ts` | 2 | real gateway: a work's expired guard card closes when the work fixes the file and the commit passes, and the w | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/git-guard-subagent.contract.test.ts` | 2 | 499 a work's task-host child: its commit and push of a finding are refused by the session hook, a clean commit | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/git-guard-work.contract.test.ts` | 2 | real gateway: a work commit card is delivered after proceed, main gets no work denial, and the work completes | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/git-guard.contract.test.ts` | 2 | real gateway: a main commit with a baseline value is refused with an inbox card; proceed passes once; a clean  | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/git-master-attribution.contract.test.ts` | 2 | 569 default omo.json: a work's git-master read and its process child's load_skills get the original skill with | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/guard-dialog-reopen.contract.test.ts` | 2 | a guard card raised after the bridge failed the gateway link opens when the work session is reopened | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/harness-cleanup.contract.test.ts` | 2 | failed evidence archival preserves its source while stopping owned processes | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/harness-isolation.contract.test.ts` | 2 | scrubs inherited RPC host/socket/session controls without mutating or hiding unrelated values | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/housekeeping.contract.test.ts` | 2 | restart housekeeping of works: an undelivered command asks main once (A), a pending one is delivered (B), a st | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/init-deep-run-claim.contract.test.ts` | 2 | real gateway: an explicit init-deep run that starts while another explicit run holds the repository waits and  | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/init-deep-work.contract.test.ts` | 2 | real gateway: a work's Init-deep card is delivered, a child shows none, and Run now after the explicit run is  | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/main-question-nonblocking.contract.test.ts` | 2 | a required main question ends main's turn at once; the next chat runs a turn and the late answer reaches main | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/main-rotation.contract.test.ts` | 2 | an age rotation retires a main session that used write while a work is open; the next chat runs in the new ses | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/maintenance-native.contract.test.ts` | 2 | actual native idle parent survives cancelled maintenance and a fenced native restart without replay | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/mcp-isolation.contract.test.ts` | 2 | contract harness OMO loads no MCP server | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/message-references.contract.test.ts` | 2 | web and paired app references reach native input and survive history without accepting cross-conversation iden | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/model-thinking.contract.test.ts` | 2 | zgw.set_model | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/notification-activation-native.contract.test.ts` | 2 | approved app enables notifications without opening a completed large native history | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/omo-plugin.contract.test.ts` | 2 | ZGW_OMO_AGENT_DIR overrides the default agent config while sessions remain under ZGW_HOME | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/provider-accounts.contract.test.ts` | 2 | native RPC and slash listing see shared accounts on a cache hit | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/provider-retry-resume-native.test.ts` | 2 | bug 421: work retries once after the reset without replaying a user input | 고침(파일 자체) | - |
| `test/contract/question-reissue.contract.test.ts` | 2 | authenticated RPC reissue reconciles through HTTP without answers or native runtime access | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/reobserved-question-review.contract.test.ts` | 2 | a required main question re-observed after a real OMO reconnect and a chat message is answerable again | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/reopened-question.contract.test.ts` | 2 | a session the new engine host reopened without a connection asks one structured question, like a fresh session | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/reopened-rotation.contract.test.ts` | 2 | main rotates after a stale parked record let the next slot a host reopen it once slot b released it | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/required-question-handoff.contract.test.ts` | 2 | native handoff parks a required wait and restores that call exactly once | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/required-question-restart.contract.test.ts` | 2 | a required question is asked again after each of three OMO restarts as one live question; answered, cancelled  | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/required-question-resume-guards.contract.test.ts` | 2 | ask_user_question | 고침: 묶인 엔진의 복사본에서 이름으로 불러옴(`test/fixtures/engine-exports.ts`) | O13 |
| `test/contract/required-question.contract.test.ts` | 2 | a required question outlives the idle timeout and a late answer resumes the turn; an optional one still times  | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/resume-release-barrier.contract.test.ts` | 2 | omo.task.send | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | O13 |
| `test/contract/scheduled-runs.contract.test.ts` | 2 | (1) run now: script output becomes one scheduled work whose first model request carries the preface and the ou | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/security-baseline.contract.test.ts` | 2 | baseline API shares revisions, enforces both port boundaries and exposes only the specified fields | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/security-check.contract.test.ts` | 2 | real security inbox preserves consent, authenticates both clients, dispatches once and survives restart | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/security-import.contract.test.ts` | 2 | CLI imports into an isolated gateway, previews without writes and fails when the gateway stops | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/send-modes.contract.test.ts` | 2 | zgw_work_start | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/senpi-rpc.contract.test.ts` | 2 | get_protocol_info reports protocol v1 in multi-session mode with the capabilities the gateway uses | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/session-continuity.contract.test.ts` | 2 | automatic threshold compaction preserves native identity and user-entry ownership | 공통 고정 도구(compaction-policy.ts, contract-engine.ts)로 바뀜 | - |
| `test/contract/session-controls.contract.test.ts` | 2 | ordinary gateway restart preserves retained work and conversation controls while fresh and explicit choices us | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/session-reload.contract.test.ts` | 2 | supported session reload loads changed extensions and preserves main state while another worker runs | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/session-waiting-human-background.contract.test.ts` | 2 | an answered question then a background job: get_state names the job under waiting_human and the session waits | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/startup-generations.contract.test.ts` | 2 | bug 134: a gateway restarted with ZGW_OMO_URL during a handoff keeps every generation and never opens a held s | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/thinking-scope.contract.test.ts` | 2 | a new gateway session starts at the configured default, not the model default or the shared memory | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/turn-stats-live-boundary.contract.test.ts` | 3 | the TPS subscription probe caps the actual SDK boundary before any provider call | 지움. `scripts/check-turn-stats.ts`의 유료 확인 도구만 보던 시험이고, 그 도구는 엔진 5.1.35-zgw.8에서만 돌게 묶여 있어 이미 쓸 수 없음. 도구와 `test/fixtures/turn-stats-live-provider.ts`도 함께 지움. 통계 자체는 `turn-stats.contract.test.ts`가 봄 | - |
| `test/contract/turn-stats.contract.test.ts` | 2 | engine statistics cross real RPC and authenticated gateway transport, persist and replay on the exact answer | 고침(파일 자체) | - |
| `test/contract/update-restart-continuity.contract.test.ts` | 2 | bug 118: a restarted gateway waits out the previous OMO host's session claim instead of failing the turn | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/usage-leak-bounds.contract.test.ts` | 2 | main work tools answer a large history with bounded bodies over the real route | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/versions.contract.test.ts` | 2 | installed omo and senpi match the verified versions in compat.json | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/work-broken-card.contract.test.ts` | 2 | real gateway: a broken work keeps its card, the gateway asks the operator, and the answer reaches main as a de | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/work-card-models.contract.test.ts` | 2 | a work card keeps its assigned model, adds the running sub-task's model, drops it when the sub-task ends, and  | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/work-model.contract.test.ts` | 2 | a work records its applied start model, each engine change once, and keeps the record across a restart | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/work-notice.contract.test.ts` | 2 | real gateway: a work session's engine notice stays in the work's record, main's own notices still show | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/work-question-handoff.contract.test.ts` | 2 | optional work questions closed by an update handoff stay answerable; a JSON-string recheck report replaces its | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/work-question-release-native.contract.test.ts` | 2 | a steer queued behind a required question runs once the gateway releases the question's native wait | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/work-report-large-session.contract.test.ts` | 2 | a report is accepted on a history over 48 MiB when the work has no cursor yet (about 80 MiB, as work 8a5b5044) | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/work-retitle.contract.test.ts` | 2 | main retitles a running work: only the card title changes and the work goes on with its original command | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/work-routing.contract.test.ts` | 2 | reconnect readiness avoids fifty finished native sessions | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/contract/work-stop-evidence.contract.test.ts` | 2 | T18-H Stop of a running work: one cancelled transition, after every owned execution's receipt and a quiet stat | 공통 고정 도구(agent-tool-engine.ts)로 바뀜 | O3 |
| `test/e2e/work-inbox.test.ts` | 2 | Task10: ten exactly-once durable starts keep main responsive, preserve ordered worker ownership through manual | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/e2e/work-watch-retest-a.test.ts` | 2 | 668 STEP 1: the order of an optional work question's answer receipt and the work's next turn on the real engin | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/e2e/work-watch-retest-b.test.ts` | 2 | 669 A0 control: keep waiting, the work runs and stops, its status request goes unanswered: second alert and ca | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/e2e/work-watch.test.ts` | 2 | a real work that ends its turn without a report gets one status request on its own session and its report is r | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/fixtures/attachments/android/submission-echo-ws.test.ts` | 2 | the real WebSocket path echoes the submission and refuses a changed one | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/mutation/accounts-rpc.test.ts` | 2 | methods: Claude login methods and account name prompt equal the engine's | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/mutation/accounts-web.test.ts` | 2 | constants-the-engine-facts-and-paths-the-page-repeats-equal-the-gateways | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/mutation/agent-isolation-t02.test.ts` | 2 | agent isolation todo 2 guards kill a seeded sample of code mutants of the gateway policy boundary, the Hub gat | 고침: 엔진 묶음을 뺌. 같은 줄의 변이는 `engine-source-agent-isolation-t02.test.ts`가 봄 | - |
| `test/mutation/agent-isolation-t05.test.ts` | 2 | QA-T05-H a restarted session of the same extension injects only the newly applied definition's skills | 고침: 산출물 핀이면 옛 패치를 변이시키는 engine 묶음을 뺌 | - |
| `test/mutation/agent-isolation-t07.test.ts` | 2 | agent isolation todo 7 guards kill a seeded sample of code mutants of the restricted executor and the t07 engi | 고침: 산출물 핀이면 옛 패치를 변이시키는 engine 묶음을 뺌 | O3 |
| `test/mutation/agent-isolation-t08.test.ts` | 2 | QA-T08-A gateway targets: credential pages, also encoded, and the gateway's own origins are protected; other p | 고침: 산출물 핀이면 옛 패치를 변이시키는 engine 묶음을 뺌 | O3 |
| `test/mutation/agent-isolation-t09.test.ts` | 2 | agent isolation todo 9 engine guards kill a seeded sample of code mutants of the provider-native request fence | 고침: 산출물 핀이면 첫 시험(옛 패치 변이)을 등록하지 않음 | O3 |
| `test/mutation/agent-isolation-t10.test.ts` | 2 | T10 mutation sentinels kill fresh-seed code launch and granted-tool exposure mutants | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/mutation/agent-isolation-t11.test.ts` | 2 | t11 engine H: a registered agent's memory write lands in its trusted root under its own identity, never in the | 고침: 산출물 핀이면 옛 패치를 변이시키는 engine 묶음을 뺌 | - |
| `test/mutation/agent-isolation-t16.test.ts` | 2 | agent isolation todo 16 guards kill a seeded sample of code mutants of thread ownership, the thread model ceil | 고침: 산출물 핀이면 옛 패치를 변이시키는 engine 묶음을 뺌 | O3 |
| `test/mutation/agent-isolation-t18.test.ts` | 2 | agent isolation todo 18 guards kill a seeded sample of code mutants of the cancel evidence, the Stop receipt a | 고침: 산출물 핀이면 옛 패치를 변이시키는 engine 묶음을 뺌 | O3 |
| `test/mutation/harness-mcp-isolation.test.ts` | 2 | statement-deletion | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/mutation/required-question-resume.test.ts` | 3 | equality-flip | 지움. 옛 엔진의 `resume.js`와 `tool.js`를 바꿔 보던 시험이고 새 엔진에는 이 파일이 없음. 같은 줄의 변이는 `rpc-port` 패치의 원본 시험(`test/engine-source/rpc-port.guards.ts`, 버그 32와 69의 검사 11개)이 봄 | - |
| `test/runtime/bridge-continuity.test.ts` | 2 | real native pending permission retains its private requester ID across frontend replacement | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/runtime/compaction-gateway.test.ts` | 2 | zgw.compaction.geometry | 공통 고정 도구(compaction-policy.ts, contract-engine.ts)로 바뀜 | - |
| `test/runtime/session-continuity-gateway.test.ts` | 2 | gateway reconnect keeps a running native parent and does not repeat accepted input or tools | 공통 고정 도구(compaction-policy.ts, contract-engine.ts)로 바뀜 | - |
| `test/runtime/session-continuity-protection.test.ts` | 2 | gateway restart keeps the native parent and does not repeat accepted input or tool execution | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/runtime/task7-gateway.test.ts` | 2 | real gateway keeps native denial feedback optional while confirming the permission receipt | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/runtime/task7-permission.test.ts` | 2 | candidate native permission identity survives the real transport without changing choices or confusing identic | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/runtime/task7-runtime.test.ts` | 2 | candidate RPC preserves exact input identity through plain, duplicate, skill and template inputs and reopen | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/unit/agent-isolation-t05.inproc.ts` | 2 | the candidate manifest's t05 hashes match the patched engine the shared contract fixture builds | 고침: agent-isolation-t05.guards.ts의 엔진 불러오기 | - |
| `test/unit/agent-isolation-t08.test.ts` | 2 | the candidate manifest's t08 hashes match the patched engine the shared contract fixture builds | 고침: agent-isolation-t08.guards.ts의 엔진 불러오기 | O3 |
| `test/unit/agent-isolation-t09.inproc.ts` | 2 | the candidate manifest's t09 hashes match the patched engine the shared contract fixture builds | 고침: agent-isolation-t09.guards.ts의 엔진 불러오기 | O3 |
| `test/unit/agent-isolation-t10.test.ts` | 2 | T10 the guard module starts no process: every guard runs with each process API counting its calls | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/unit/agent-isolation-t11.test.ts` | 2 | the candidate manifest's t11 hashes match the patched engine the shared contract fixture builds | 고침: agent-isolation-t11.guards.ts의 엔진 불러오기 | - |
| `test/unit/agent-isolation-t12.test.ts` | 2 | the candidate manifest's t12 hashes match the patched engine the shared contract fixture builds | 고침: agent-isolation-t12.guards.ts의 엔진 불러오기 | O3 |
| `test/unit/agent-isolation-t13.test.ts` | 2 | the candidate manifest's t13 hashes match the patched engine the shared contract fixture builds | 고침: agent-isolation-t13.guards.ts의 엔진 불러오기 | O3 |
| `test/unit/agent-isolation-t14.test.ts` | 2 | T14 engine: a child asks the parent's current authority; a grant revoked after the spawn is revoked for it, an | 고침: agent-isolation-t13.guards.ts의 엔진 불러오기 | O3 |
| `test/unit/agent-isolation-t16.test.ts` | 2 | T16 ownership: a governed session owns itself and the threads the store records as created by it; its session  | 고침: agent-isolation-t13.guards.ts의 엔진 불러오기 | O3 |
| `test/unit/agent-isolation-t17.test.ts` | 2 | T17 engine: an ordinary session is not governed and its wakes are not judged | 고침: agent-isolation-t13.guards.ts의 엔진 불러오기 | O3 |
| `test/unit/agent-isolation-t18.test.ts` | 2 | T18 watch: an interrupt cancel closes only on its Stop receipt with no failure and a quiet lifecycle read afte | 고침: agent-isolation-t13.guards.ts의 엔진 불러오기 | O3 |
| `test/unit/agent-tool-execution.test.ts` | 2 | runRestricted spawns sandbox-exec through the given handle with only the constant environment | 고침: agent-isolation-t07.guards.ts의 엔진 불러오기 | O3 |
| `test/unit/agent-tool-request.test.ts` | 2 | zgw_tool_request: an operation the agent lacks becomes one card and one held status call; an allow runs that s | 고침: agent-isolation-t02.guards.ts의 엔진 불러오기 | - |
| `test/unit/attachment-api.test.ts` | 2 | attachment-api.test.ts | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/unit/bridge-omo-pin.test.ts` | 2 | bridge without a pinned omo stops with the cause and never runs the omo on PATH | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/unit/compile-cache.test.ts` | 2 | bug 451: a bun test process gives its children a cache of its own, removes it at exit, and a nested bun test k | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/unit/decisions.test.ts` | 2 | discriminants reject control modes carrying prior answers and mixed responses | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/unit/engine-auth-methods.test.ts` | 2 | methods: Claude login methods and account name prompt equal the engine's | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | O13 |
| `test/unit/native-lifecycle.test.ts` | 2 | native parking is recorded before dispatch without extra RPC or payload leakage | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/unit/recovery-receipt-log.test.ts` | 2 | missing, null, and hashed previous failure remain distinct identity evidence | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/unit/recovery-receipt-review.test.ts` | 2 | missing command | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/unit/recovery-receipt.test.ts` | 2 | identified handshake and open ACK emit content-safe receipts without changing wire values | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/unit/service-signals.test.ts` | 2 | setup-serves-the-web-app-and-no-other-path-does | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |
| `test/unit/setup-page-route.test.ts` | 2 | setup-serves-the-web-app-and-no-other-path-does | 공통 고정 도구(contract-engine.ts, harness.ts)로 바뀜 | - |

### 분류 1

| 파일 | 분류 | 무엇을 시험하나 | 바꾼 것 | 열린 점 |
|---|---|---|---|---|
| `test/contract/agent-collaboration-managed-call.test.ts` | 1 | actual installed native context signs only its trusted current instance | 없음 | - |
| `test/contract/attachment-engine.contract.inproc.ts` | 1 | document RPC rejects a PDF with forged MIME before native admission | 없음 | - |
| `test/contract/attachment-engine.contract.test.ts` | 1 | attachment-engine.contract.test.ts | 없음 | - |
| `test/contract/schema-update-handoff.contract.test.ts` | 1 | schema update environment excludes inherited production and native ownership controls | 없음 | - |
| `test/mutation/agent-isolation-t06.test.ts` | 1 | agent isolation todo 6 guards kill a seeded sample of code mutants of the registered-path failure fixture | 없음 | - |
| `test/mutation/agent-tool-packaging.test.ts` | 1 | agent tool packaging guards kill a fresh seeded sample of code mutants | 두 종류의 매니페스트를 모두 시험하게 됨 | - |
| `test/mutation/attachment-candidate.test.ts` | 1 | bug 304 candidate location: seeded actual-code mutants are killed | 없음 | - |
| `test/mutation/attachment-engine.test.ts` | 1 | seeded actual-code mutants are killed by document contract watchers | 없음 | - |
| `test/mutation/attachment-live-q03-auth.test.ts` | 1 | Q03 account isolation detects seeded source mutations | 없음 | - |
| `test/mutation/attachment-live-q03-bootstrap.test.ts` | 1 | custom-tools | 없음 | - |
| `test/mutation/attachment-live-q03-cli.test.ts` | 1 | Q03 configured CLI restriction detects seeded source mutations | 없음 | - |
| `test/mutation/attachment-live-q03-coverage.test.ts` | 1 | skip-forward | 없음 | - |
| `test/mutation/attachment-live-q03-env.test.ts` | 1 | Q03 environment detects seeded credential inheritance mutations | 없음 | - |
| `test/mutation/attachment-live-q03-evidence.test.ts` | 1 | skip-provider | 없음 | - |
| `test/mutation/attachment-live-q03-host-network.test.ts` | 1 | Q03 host network policy detects seeded source mutations | 없음 | - |
| `test/mutation/attachment-live-q03-relay.test.ts` | 1 | Q03 relay rejects seeded mutations to the request route | 없음 | - |
| `test/mutation/attachment-live-q03-runtime.test.ts` | 1 | Q03 native model guard detects seeded source mutations | 없음 | - |
| `test/mutation/attachment-live-q03-sdk.test.ts` | 1 | Q03 SDK origin boundary detects seeded source mutations | 없음 | - |
| `test/mutation/attachment-live-q03-secret.test.ts` | 1 | Q03 credential detection rejects seeded source mutations | 없음 | - |
| `test/mutation/attachment-live-q03-spawn.test.ts` | 1 | skip-binary-check | 없음 | - |
| `test/mutation/attachment-live-q03-tool-guard.test.ts` | 1 | Q03 host tool guard detects seeded source mutations | 없음 | - |
| `test/mutation/attachment-live-q03-transport.test.ts` | 1 | skip-model-check | 없음 | - |
| `test/mutation/attachment-live-q03.test.ts` | 1 | Q03 request boundary detects seeded source mutations | 없음 | - |
| `test/mutation/attachment-q03-offline-host.test.ts` | 1 | Q03 experimental host isolation rejects live-call source mutations | 없음 | - |
| `test/mutation/attachment-q03-ps-broker.test.ts` | 1 | Q03 ps broker detects seeded authorization mutations | 없음 | - |
| `test/mutation/attachment-q03-sdk-broker.test.ts` | 1 | Q03 SDK broker detects seeded launch and descriptor mutations | 없음 | - |
| `test/mutation/attachment-q03-sdk-proxy.test.ts` | 1 | Q03 SDK proxy detects directional descriptor mutations | 없음 | - |
| `test/mutation/compaction-live.test.ts` | 1 | live admission guards kill bounded fresh executable mutants | 없음 | - |
| `test/mutation/contract-engine.test.ts` | 1 | bug 310 contract engine guards kill bounded seeded code mutants | 두 종류의 매니페스트를 모두 시험하게 됨 | - |
| `test/mutation/engine-5148-compaction.test.ts` | 1 | 5148 preservation and idle guards kill real failure and blocking mutations | 없음 | - |
| `test/mutation/engine-5148-provenance.test.ts` | 1 | 5148 actual executable patch changes are killed by direct behavior sentinels | 없음 | - |
| `test/mutation/engine-5148-recovery.test.ts` | 1 | recovery watch guards kill actual availability admission and diagnostic mutations | 없음 | - |
| `test/mutation/engine-5151-failover.test.ts` | 1 | 5151 provider failover patch changes are killed by direct behavior sentinels | 없음 | - |
| `test/mutation/engine-5151-memory-receipts.test.ts` | 1 | equality-flip | 없음 | - |
| `test/mutation/engine-5151-terra.test.ts` | 1 | Terra catalog behavior kills seeded metadata mutations in every runtime copy | 없음 | - |
| `test/mutation/engine-artifact-install.test.ts` | 1 | engine artifact installer guards kill a fresh seeded sample of code mutants | 두 종류의 매니페스트를 모두 시험하게 됨 | - |
| `test/mutation/engine-compaction-intent.test.ts` | 1 | intent guards kill bounded fresh actual code mutants | 없음 | - |
| `test/mutation/engine-compaction-model.test.ts` | 1 | compaction model guards kill bounded fresh code mutants | 없음 | - |
| `test/mutation/engine-compaction-package.test.ts` | 1 | package guards kill bounded fresh installer code mutants | 없음 | - |
| `test/mutation/engine-compaction-preservation.test.ts` | 1 | preservation guards kill bounded fresh actual code mutants | 없음 | - |
| `test/mutation/engine-compaction-refusal.test.ts` | 1 | compaction refusal guards kill a fresh bounded sample of actual code mutants | 없음 | - |
| `test/mutation/engine-image-replay.test.ts` | 1 | engine image replay guards kill a fresh seeded sample of patch mutants | 없음 | - |
| `test/mutation/engine-install.test.ts` | 1 | engine installer guards kill a fresh seeded sample of code mutants | 두 종류의 매니페스트를 모두 시험하게 됨 | - |
| `test/mutation/engine-phantom-attach.test.ts` | 1 | engine phantom attach guards kill a fresh seeded sample of patch mutants | 없음 | - |
| `test/mutation/engine-question-capability.test.ts` | 1 | engine question capability guards kill a fresh seeded sample of patch mutants | 없음 | - |
| `test/mutation/engine-request-rules.test.ts` | 1 | request rules guards kill a fresh bounded sample of executable patch mutations | 없음 | - |
| `test/mutation/engine-revision.test.ts` | 1 | engine revision guards kill a fresh seeded sample of naming and comparison mutants | 없음 | - |
| `test/mutation/engine-turn-stats.test.ts` | 1 | turn stats guards kill a bounded fresh sample of real executable source mutations | 없음 | - |
| `test/mutation/omo-check-engine.test.ts` | 1 | bug 637 and 725 guard tests kill a seeded sample of code mutants of the check's engine build and pin | 두 종류의 매니페스트를 모두 시험하게 됨 | - |
| `test/mutation/omo-check-version.test.ts` | 1 | bug 565 guard tests kill a seeded sample of code mutants of the check version lookup | 없음 | - |
| `test/mutation/release-pack.test.ts` | 1 | release-pack guard tests kill a seeded sample of mutants of scripts/release-pack.ts | 없음 | - |
| `test/mutation/turn-stats-extension.test.ts` | 1 | gateway turn statistics guards kill a bounded fresh sample of extension source mutations | 없음 | - |
| `test/native/attachment-q03-bootstrap.test.ts` | 1 | Q03 binds the actual candidate engine to one in-memory account | 없음 | - |
| `test/native/attachment-q03-documents.test.ts` | 1 | Q03 isolated subscription gateway prepares all three synthetic PDFs without a model call | 없음 | - |
| `test/native/attachment-q03-gateway-offline.test.ts` | 1 | Q03 configured gateway reaches only a synthetic provider and reports its failure | 없음 | - |
| `test/native/attachment-q03-gateway-success-offline.test.ts` | 1 | Q03 configured gateway never labels synthetic provider answers as live proof | 없음 | - |
| `test/native/attachment-q03-host-network.test.ts` | 1 | Q03 host network sandbox permits only its owned endpoints | 없음 | - |
| `test/native/attachment-q03-host.test.ts` | 1 | Q03 starts an isolated gateway with the exact subscription model | 없음 | - |
| `test/native/attachment-q03-preload.test.ts` | 1 | Q03 preload binds the real candidate inside a sandboxed child | 없음 | - |
| `test/native/attachment-q03-real-sdk-offline.test.ts` | 1 | Q03 actual SDK starts its sandboxed child against a synthetic local provider | 없음 | - |
| `test/native/attachment-q03-sandbox.test.ts` | 1 | Q03 native sandbox allows loopback and denies external TCP | 없음 | - |
| `test/native/attachment-q03-sdk-boundary.test.ts` | 1 | Q03 candidate SDK boundary routes sandboxed child calls through a bounded local relay | 없음 | - |
| `test/native/attachment-q03-spawn.test.ts` | 1 | Q03 spawner permits only the selected relay port | 없음 | - |
| `test/native/attachment-q03-tool-guard.test.ts` | 1 | Q03 host guard permits the attachment read tool | 없음 | - |
| `test/runtime/compaction-provider.live.ts` | 1 | compaction-provider.live.ts | 없음 | - |
| `test/unit/agent-tool-packaging.test.ts` | 1 | npm pack --dry-run of this repository carries the pinned engine patch set and the agent tool runtime | 두 종류의 매니페스트를 모두 시험하게 됨 | - |
| `test/unit/attachment-candidate.test.ts` | 1 | bug 304: the attachment engine fixtures never read untracked evidence folders | 없음 | - |
| `test/unit/attachment-engine.test.ts` | 1 | grant_identity | 없음 | - |
| `test/unit/attachment-live-q03-auth.test.ts` | 1 | Q03 isolates one eligible subscription account in memory | 없음 | - |
| `test/unit/attachment-live-q03-bootstrap.test.ts` | 1 | Q03 bootstrap installs one in-memory credential and a restricted SDK query | 없음 | - |
| `test/unit/attachment-live-q03-cli.test.ts` | 1 | configured Q03 refuses to run when the candidate engine is missing | 없음 | - |
| `test/unit/attachment-live-q03-coverage.test.ts` | 1 | Q03 verifies every page and forwarded image for all three documents | 없음 | - |
| `test/unit/attachment-live-q03-env.test.ts` | 1 | Q03 host inherits only the required non-secret operating environment | 없음 | - |
| `test/unit/attachment-live-q03-evidence.test.ts` | 1 | Q03 accepts only matching real-model, document-read and answer evidence | 없음 | - |
| `test/unit/attachment-live-q03-relay.test.ts` | 1 | Q03 relay forwards at most three approved model messages | 없음 | - |
| `test/unit/attachment-live-q03-runtime.test.ts` | 1 | Q03 native model runtime rejects other providers and models before dispatch | 없음 | - |
| `test/unit/attachment-live-q03-sdk.test.ts` | 1 | Q03 SDK custom server exposes only the attachment read tool | 없음 | - |
| `test/unit/attachment-live-q03-secret.test.ts` | 1 | Q03 detects a credential written across scan chunks | 없음 | - |
| `test/unit/attachment-live-q03-spawn.test.ts` | 1 | Q03 starts the approved SDK process under the network sandbox | 없음 | - |
| `test/unit/attachment-live-q03-transport.test.ts` | 1 | Q03 transport forwards the stream unchanged and records its actual response model | 없음 | - |
| `test/unit/attachment-live-q03.test.ts` | 1 | Q03 admits only the approved subscription model and message route | 없음 | - |
| `test/unit/attachment-q03-configured-cli.test.ts` | 1 | configured Q03 reports an unverified host as blocked | 없음 | - |
| `test/unit/attachment-q03-live-mode.test.ts` | 1 | configured Q03 without a transport flag stays in the blocked mode | 없음 | - |
| `test/unit/attachment-q03-sdk-proxy.test.ts` | 1 | Q03 SDK proxy forwards input and output through directional descriptors | 없음 | - |
| `test/unit/compaction-live.test.ts` | 1 | explicit account label is optional and validated before credentials are loaded | 없음 | - |
| `test/unit/compaction-original-live.test.ts` | 1 | original357 runs the fixed sequence in exactly six admitted sends and proves both regions | 없음 | - |
| `test/unit/contract-engine.test.ts` | 1 | artifact: two runs install one cache once; it stays finished while its receipt names the pinned artifact | 두 종류의 매니페스트를 모두 시험하게 됨 | - |
| `test/unit/engine-5148-compaction.test.ts` | 1 | parked idle warm work admits fitting turn without another summary | 없음 | - |
| `test/unit/engine-5148-provenance.test.ts` | 1 | 5148 client identity retains input identity and canonical message identity | 없음 | - |
| `test/unit/engine-5148-recovery.test.ts` | 1 | automatic off common start allocates no speculative generation | 없음 | - |
| `test/unit/engine-5151-failover.test.ts` | 1 | 5151 a summary over the standard window goes to the credit-free 1M main model | 없음 | - |
| `test/unit/engine-5151-memory-receipts.test.ts` | 1 | receipt lines in system/agreements.md do not count toward the memory estimate | 없음 | - |
| `test/unit/engine-5151-terra.test.ts` | 1 | Terra revision binds all three pristine runtime catalog targets | 없음 | - |
| `test/unit/engine-artifact-install.test.ts` | 1 | the-artifact-becomes-one-finished-folder-with-a-receipt-and-relative-links | 두 종류의 매니페스트를 모두 시험하게 됨 | - |
| `test/unit/engine-compaction-intent.test.ts` | 1 | actual whole-turn geometry preserves original intent through convertToLlm | 없음 | - |
| `test/unit/engine-compaction-model.test.ts` | 1 | Public fixture model | 없음 | - |
| `test/unit/engine-compaction-package.test.ts` | 1 | ordered real patches publish revision seven without changing stock | 없음 | - |
| `test/unit/engine-compaction-preservation.test.ts` | 1 | non-assistant result | 없음 | - |
| `test/unit/engine-compaction-refusal.test.ts` | 1 | ordinary errors keep text classification without unsafe original traversal | 없음 | - |
| `test/unit/engine-image-replay.test.ts` | 1 | the 5.1.35 manifest lists the image replay patch under a new engine revision with matching hashes | 없음 | - |
| `test/unit/engine-install.test.ts` | 1 | cached stock reports the exact pinned version through Bun | 두 종류의 매니페스트를 모두 시험하게 됨 | - |
| `test/unit/engine-phantom-attach.test.ts` | 1 | the 5.1.35 manifest keeps the phantom attach patch after revision 3 and preserves its router hash | 없음 | - |
| `test/unit/engine-question-capability.test.ts` | 1 | the 5.1.35 manifest applies the question capability patch after the earlier ones, from revision 3, with matchi | 없음 | - |
| `test/unit/engine-request-rules.test.ts` | 1 | current revision preserves the request-rules prefix and its full-file hash provenance | 없음 | - |
| `test/unit/engine-revision.test.ts` | 1 | revision two builds beside revision one and verifies its own cached hashes | 없음 | - |
| `test/unit/engine-turn-stats.test.ts` | 1 | patch applies exactly to hashed installed TPS source and leaves TUI footer source unchanged | 없음 | - |
| `test/unit/omo-check-engine.test.ts` | 1 | bug 637: the isolation base is built next to the candidate before the suites start | 두 종류의 매니페스트를 모두 시험하게 됨 | - |
| `test/unit/omo-check-patched.test.ts` | 1 | builds <version>-zgw from the stock install and leaves the stock copy untouched | 없음 | - |
| `test/unit/omo-check-version.test.ts` | 1 | a-warning-on-stderr-is-not-read-as-the-version | 없음 | - |
| `test/unit/release-pack.test.ts` | 1 | the CLI takes no arguments and exits 2 with the usage on stderr | 없음 | - |
| `test/unit/turn-stats-extension.test.ts` | 1 | an assistant message still open at agent_end counts up to the end in the model time | 없음 | - |

## 704112bc의 최종본(`4b19b8301`)과 합친 뒤 바뀐 것 (2026-12-24 05:15)

아래는 위의 표보다 우선합니다. 시험은 06:15 뒤에 돌립니다.

| 시험 | 바뀐 것 | 까닭 |
|---|---|---|
| `engine-5179-command-keeper`, `-one-binding`, `-run-resume-repeat`, `-task-send-lane`, `-update-background`(단위와 뮤테이션) | 지움 | 5.1.79의 묶인 JS를 보는 시험. 같은 경우를 `test/engine-source/`의 같은 이름이 봄. 빠져 있던 한 경우("필수 질문만 기다리는 대화도 넘어감")는 옮김 |
| `engine-5179-patched.ts`, `engine-5179-table-model-missing.guards.ts`, `engine-compaction-original-package.guards.ts` | 지움 | 위와 같음. 우리 쪽에서 이미 지운 파일을 저쪽에서 고친 것 |
| `omo-check-engine`의 버그 637 시험 3개, `contract-engine`의 "todo 30" 시험 4개, `agent-isolation-t11`의 해시 시험 1개와 엔진 변이 묶음 | 지움 | 기반 엔진이 없어짐. 엔진 쪽 변이는 `engine-source-agent-isolation-t11`이 만듦 |
| `category-models`의 "5.6이 목록에 없는 회사" | 지움 | 새 목록에서는 이 종류의 회사 네 곳이 모두 5.6을 줌 |
| `category-models`의 "호출에 적은 모델은 오류로 끝남" | 지움 | 결정 14와 반대이고, 기본 조수에는 모델을 적을 수 없음(omo#14367) |
| `engine-handoff-chain` | 기대를 바꿈 | 도는 작업이 차례의 끝이 아니라 다음 단계에서 넘어감(버그 704) |
| `engine-rpc-auth` | 기대를 바꿈 | 우리가 묶은 엔진은 버전에 `.zgw.1`을 붙임 |
| `decision-routing`, `agent-maintenance` | 시험의 접속이 붙었다 떨어짐 | senpi#7598 |
| `compaction-policy`, `compaction-recovery`, `agent-tool-provider-process` | `engine-exports.ts`가 도는 사본의 모듈을 줌 | 새 엔진은 실행용 사본에서 돎 |
| `continuity-ownership` | 조수의 모델을 `omo.json`으로 줌 | omo#14367 |
| `test/unit/engine-artifact` | 늘 돌게 함 | 파일을 따로 주지 않으면 건너뛰어, 전수 시험이 금지 파일·표식·고지를 보지 않았음(05:28에 찾음). 이제 핀이 가리키는 설치본에서 묶은 파일을 되살려 해시와 규칙을 봄 |
| `test/unit/engine-source-settings-refusal`, `engine-artifact`의 저장 형식 대조 | `test/engine-source/upstream-settings-refusal`, `upstream-store-schema`로 옮김 | 엔진 소스가 없는 단위 시험에서는 실패하거나 건너뜀 |
| `test:mutation` | 엔진 소스를 스스로 마련함 | `engine-source-*` 뮤테이션 시험 61개가 기본 환경에서 "소스 없음"으로 실패함(코드로 확인) |
