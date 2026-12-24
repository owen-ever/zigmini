# 엔진 최신 버전 검토: OMO 5.1.79 → 5.1.188 (변경 기록 분류)

작업: 「엔진 최신 버전 재검토」(2beb4aee), 2026-12-23(KST). 문서만 만들었습니다. 엔진 패치 이식, 게이트웨이 코드 수정, 운영 엔진 교체는 하지 않았습니다.
기준: origin/dev `925037c84`(패치 매니페스트 revision 23, 패치 49개, 설치 파일 190개). 작업 704112bc가 준비 중인 revision 24(패치 3개, 커밋 전)도 대조에 넣었습니다.
이어받은 것: 12-06 검토(OMO 5.1.100까지)와 12-19 검토(OMO 5.1.152까지, `.omo/evidence/engine-5.1.152/`). 이번에는 그 뒤 구간만 새로 읽었습니다.
함께 볼 문서: [`port-plan.md`](port-plan.md)(패치 대조 표, 묶는 방법, 운영자가 정할 것, 옮기는 계획).

표기:

- **확인됨**: 이 작업이 원문이나 코드 줄을 직접 열었거나 직접 쟀습니다.
- **하위 작업 확인**: 읽기 전용 하위 작업이 확인했습니다. 이 작업은 인용한 파일과 줄이 있는지만 기계로 검사했습니다.
- **추정**: 그 밖의 판단입니다.
- 소스 위치는 `senpi-188:경로:줄`(senpi 태그 v2026.12.23-4), `omo-188:경로:줄`(OMO 태그 v5.1.188)처럼 씁니다. 게이트웨이 파일은 저장소 기준 경로입니다.

## 0. 결론

- **대상은 OMO 5.1.188(senpi 2026.12.23-4)입니다(main 결정, 명령 2).** 이 버전은 GitHub 릴리스에만 있습니다. npm의 `omo-ai`는 5.1.164에서 멈췄습니다(1절, 확인됨).
- **12-19 문서의 결론은 그대로입니다(확인됨, 2절).** 지금 방식(설치된 파일에 패치)으로는 올릴 수 없습니다. 순정 5.1.164에 패치 49개를 실제 적용기로 넣으면 0/49입니다. 5.1.188은 npm 꾸러미가 없어서 설치본 자체를 받을 수 없습니다.
- **소스에는 옮길 자리가 모두 있습니다(확인됨).** 패치 52개가 고치는 senpi 소스 파일 178개가 옛 태그, 5.1.164, 5.1.188에 모두 있습니다. 163개가 옛 태그와 5.1.188 사이에서 바뀌었습니다(+15,039/-5,595줄).
- **저장 형식은 14에서 22로 바뀝니다(확인됨).** 12-19의 5.1.152는 20이었습니다. 되돌림과 겹침 구간의 위험은 `port-plan.md` 5절에 있습니다.
- **게이트웨이의 저장 형식 보호 장치가 새 엔진에서 조용히 꺼집니다(확인됨).** 게이트웨이의 읽기 함수는 순정 5.1.79에서 14를 돌려주고, 순정 5.1.164에서 `schema_check_not_found`로 실패합니다. 실패하면 검사를 건너뜁니다(4절).
- **변경 기록 387항목을 분류했습니다(3절).** A 겹침 102, B 흡수 4, C 계약 8, D 기본값 67, E 무관 206입니다.
- **새로 찾은 계약 변화(4절):** 같은 세션 ID의 다른 파일 열기 거절(`session_id_in_use`), 하위 작업 종류 4개 삭제, librarian 삭제, 질문이 열린 동안의 RPC 입력이 답이 되는 동작, 멈춘 입력 처리기 건너뛰기, 자식 프로세스 파일 이름.
- **운영 동작 변화(5절):** Anthropic 기본 모델이 Opus 5.6이 됩니다. 같은 모델을 기다리는 시간이 5분으로 제한됩니다. 요약이 실패하면 대체 모델로 요약합니다. 12-19에 알린 항목(증거 폴더 자동 삭제, GPT 한도 때 Claude로 넘어감, 질문 중 입력, 프로젝트 신뢰)은 5.1.188에도 그대로 있습니다.
- **흡수 후보(6절):** Opus 5.6 패치, 하위 작업 답 보존 패치, 없는 모델 넘기기 패치 등 6개가 통째로 빠질 수 있습니다. 모두 시험으로 입증하기 전까지는 후보입니다.

## 1. 대상 버전, npm 상태, 저장 형식

| omo-ai | 발행(KST) | 받을 곳 | senpi | 저장 형식 | 비고 |
|---|---|---|---|---|---|
| 5.1.79 | 11-19 | npm | 2026.11.18-3 | 14 | 지금 고정(`src/engine/compat.json:2-4`) |
| 5.1.152 | 12-18 20:40 | npm | 2026.12.18-4 | 20 | 12-19 검토 대상 |
| 5.1.164 | 12-20 06:21 | npm(마지막) | 2026.12.19-12 | 22 | 대안. 7절 |
| 5.1.188 | 12-23 18:43 | GitHub 릴리스만 | 2026.12.23-4 | 22 | 대상 |

- 근거(확인됨): `npm view omo-ai dist-tags`(latest와 beta 모두 5.1.164), `npm view omo-ai@5.1.164 dependencies`, `gh release list -R code-yeongyu/oh-my-openagent`, `omo-188:packages/omo-senpi/package.json:103`(senpi 2026.12.23-4 고정).
- 저장 형식(확인됨): `omo-188:packages/omo-senpi/src/components/thread/gateway/schema.ts:516-518`의 `GATEWAY_READER_FLOORS`가 22칸입니다. 5.1.164 소스도 같습니다. 순정 5.1.164 설치본의 `gateway-store-worker.mjs`에도 22칸 배열이 있습니다. 15~22번째 칸의 값은 모두 14입니다.

### npm이 omo-ai를 멈춘 일 (upstream 이슈 #17310, #17766 원문, 확인됨)

1. 12-20 07:39 KST에 upstream이 `omo-ai@5.1.165`를 발행했습니다. npm은 발행을 받았지만 꾸러미를 내려 주지 않았습니다(404).
2. 다음 발행부터 npm이 `omo-ai`의 발행 인증만 403으로 거절했습니다. 같은 작업에서 `oh-my-opencode`와 `oh-my-openagent`는 통과했습니다.
3. upstream은 이 상태를 "omo-ai suspension"이라고 부릅니다. **npm이 멈춘 까닭은 이슈에 없습니다(모름).** upstream도 "npm 내부 결정의 진단이 아니다"라고 적었습니다.
4. upstream의 계획: 소유자가 npm에 복구를 요청했습니다. 그동안 `skip_omo_ai`로 `omo-ai`만 빼고 발행합니다. 복구되면 이 임시 처리를 없앱니다. 목표일은 2026-12-27이고, 그때도 안 되면 다시 판단합니다. "omo-ai 사용자는 복구 때까지 5.1.164에 머문다"고 적었습니다.
5. 이미 발행된 `omo-ai` 버전(5.1.79, 5.1.164)은 지금도 받을 수 있습니다(확인됨: 오늘 두 버전을 npm에서 설치함).
6. npm의 `oh-my-openagent@5.1.188`은 OpenCode용 플러그인 꾸러미입니다. `omo-ai`의 내용물(`bin/`, `plugin/`)이 아닙니다(확인됨: 꾸러미 정보, 이슈 본문).
7. `@code-yeongyu/senpi`는 npm에 계속 올라옵니다(확인됨: 2026.12.23-4를 npm에서 받음).

## 2. 12-19 결론 재확인 (측정)

방법은 12-19와 같습니다. 게이트웨이의 실제 적용기(`src/engine/apply-patch.ts`)로 매니페스트 순서대로 적용합니다. 스크립트는 `.omo/evidence/engine-5.1.152/scripts/dryrun.ts`를 그대로 썼습니다. 결과는 `dryrun/`에 있습니다.

| 대상 | 파일 190개 상태 | 그대로 붙는 패치 |
|---|---|---|
| 순정 5.1.79(대조) | 같음 190 | 49/49 |
| 순정 5.1.164 | 같음 12, 바뀜 33, 없음 145 | 0/49 |
| 5.1.188 | 설치본을 받을 수 없음(npm에 없음) | 해당 없음 |

소스 쪽 측정(확인됨, `maps/filemap.json`, `maps/per-patch.json`):

| 항목 | 값 |
|---|---|
| 패치 수 | 52개(revision 23의 49개 + revision 24의 3개) |
| 패치 크기 | 1,072블록, 더한 줄 7,449, 뺀 줄 1,720 |
| 패치가 고치는 설치 파일 | 205개(senpi 계열 195, omo-ai 10) |
| 대응하는 senpi 소스 파일 | 178개. 옛 태그, 5.1.164, 5.1.188에 모두 있음 |
| 옛 태그 → 5.1.188에서 바뀐 파일 | 163/178, +15,039/-5,595줄 |
| 옛 태그 → 5.1.164에서 바뀐 파일 | 162/178, +13,019/-4,992줄 |
| 5.1.164 → 5.1.188에서 바뀐 파일 | 52/178, +2,150/-733줄 |
| 가장 많이 바뀐 파일 | `core/agent-session.ts` +3,801/-1,291줄. 패치 24개가 이 파일을 고침 |
| 그다음 | `core/session-manager.ts` +1,308/-632, `core/extensions/runner.ts` +588/-165, `core/auth-storage.ts` +453/-154, `modes/rpc/connection-handler.ts` +440/-162 |
| 패치가 가장 많이 겹치는 파일 | `agent-session.ts` 24개, `permission-system/dispatch.ts` 12개, `connection-handler.ts` 6개 |

- 소스 대응 규칙(12-19 확인, 오늘 파일 존재로 다시 확인): 설치 파일 `@code-yeongyu/senpi/dist/<경로>.js`는 senpi 저장소의 `packages/coding-agent/src/<경로>.ts`입니다.
- omo-ai 파일 10개는 압축 묶음입니다. 만드는 소스와 스크립트는 `review/pm-omo.md`의 "설치 파일과 소스" 표에 있습니다(하위 작업 확인).

## 3. 변경 기록 분류 (12-19 이후 구간)

구간마다 하위 작업 하나가 전부 읽고 항목마다 분류했습니다. 표의 행 수가 원문의 항목 수와 같은지는 이 작업이 직접 셌습니다(확인됨). omo 쪽은 CHANGELOG에 없고 릴리스 글에만 있는 "Pin Senpi" 줄 10개를 더했습니다.

| 구간 | 원문 | 항목 | A 겹침 | B 흡수 | C 계약 | D 기본값 | E 무관 | 파일 |
|---|---|---|---|---|---|---|---|---|
| senpi 2026.12.18-5 ~ 2026.12.19-12 | senpi CHANGELOG 674-995행 | 62 | 25 | 1 | 4 | 19 | 13 | `review/cl-senpi-a.md` |
| senpi 2026.12.20 ~ 2026.12.21-13 | 243-673행 | 75 | 36 | 0 | 0 | 5 | 34 | `review/cl-senpi-b.md` |
| senpi 2026.12.22 ~ 2026.12.23-4 | 3-242행 | 40 | 15 | 1 | 1 | 4 | 19 | `review/cl-senpi-c.md` |
| omo 5.1.153 ~ 5.1.164 | OMO CHANGELOG 403-588행 | 83 | 8 | 0 | 2 | 12 | 61 | `review/cl-omo-a.md` |
| omo 5.1.165 ~ 5.1.172 | 240-402행 | 70 | 5 | 0 | 1 | 18 | 46 | `review/cl-omo-b.md` |
| omo 5.1.174 ~ 5.1.188 | 8-239행 | 57 | 13 | 2 | 0 | 9 | 33 | `review/cl-omo-c.md` |
| 합계 | | 387 | 102 | 4 | 8 | 67 | 206 | |

- 5.1.164까지(위 표의 1행과 4행)는 145항목입니다: A 33, B 1, C 6, D 31, E 74.
- 5.1.165부터 5.1.188까지(나머지 4행)는 242항목입니다: A 69, B 3, C 2, D 36, E 132.
- 분류는 항목마다 주 분류 하나로 셌습니다. 부 분류는 각 구간 파일의 표에 대괄호로 있습니다.
- 한계: 하위 작업은 PR의 파일 목록을 구간마다 40건까지만 조회했습니다. 조회하지 않은 항목은 변경 기록 본문과 대상 소스로 판단했습니다. 각 구간 파일의 "main이 다시 확인할 것"에 목록이 있습니다.
- 12-19 이전 구간(743항목)은 `.omo/evidence/engine-5.1.152/changelog-review.md` 5절을 그대로 씁니다.

## 4. C 계약: 새 엔진에서 깨지거나 확인이 필요한 게이트웨이 코드

### 4.1 12-19에 찾은 것(5.1.188에서도 같음)

| 계약 | 5.1.188 | 게이트웨이 위치 | 상태 |
|---|---|---|---|
| 세션 읽기 비동기화 | `getEntry`, `getEntries`가 Promise를 돌려줌(`senpi-188:packages/coding-agent/src/core/session-manager.ts:3321`, `:3589`, 확인됨) | 기다리지 않고 읽는 곳 15곳(오늘 다시 셈, 확인됨): `host/omo-bridge/agent-collaboration.ts:227,253,264,320,356`, `continuity-control.ts:128,181,312`, `git-guard.ts:73,78`, `provider-retry.ts:48`, `task-control.ts:371,372,381,385` | 깨짐 |
| RPC 인증 모듈 경로 | 순정 5.1.164에 `dist/modes/rpc/rpc-auth-client.js`가 없음(확인됨). 같은 함수가 공개 경로 `@code-yeongyu/senpi/rpc-protocol`에 있음(`senpi-188:packages/coding-agent/src/contracts/rpc-protocol.ts:14`, 확인됨) | `src/engine/rpc-socket.ts:15-16`. 파일이 없으면 27행부터 인증 없는 연결로 넘어감(확인됨) | 깨짐. 이유 없이 다른 오류로 보일 수 있음(추정) |
| 엔진 진입점 | `dist/cli.js` 없음. `bin`은 `dist/bundle/cli.js`(확인됨) | 매니페스트 `entrypoint`, `scripts/check-attachments.ts:42`(하위 작업 확인) | 전제 깨짐 |
| thread 오류 이름 | `device_unavailable`(`omo-188:packages/omo-senpi/src/components/thread/tools/parentage.ts:52`, 확인됨) | `test/contract/agent-thread-ownership.contract.test.ts:276`이 `host_unavailable`을 기대(확인됨) | 깨짐 |

12-19 문서 4절의 나머지 항목(`thread_restart` 도구, `agent_end`의 `deadlineUnsettled`, `before_provider_request` 범위)과 12-06 문서 5절의 항목도 그대로 유효합니다. 이번에는 다시 열어 보지 않았습니다.

### 4.2 이번 구간에서 새로 찾은 것

| 계약 | 변화 | 게이트웨이 위치 | 상태 |
|---|---|---|---|
| 저장 형식 값 읽기 | 저장 형식 21, 22 추가(omo #17194, #17228). 묶음 파일에서는 게이트웨이의 정규식이 검사 코드를 못 찾음 | `src/engine/thread-schema.ts:37-47`. 직접 실행: 순정 5.1.79는 14, 순정 5.1.164는 `schema_check_not_found`(확인됨). 실패하면 `src/engine/install.ts:396-405`가 검사를 건너뜀(확인됨) | 깨짐. 보호 장치가 조용히 꺼짐 |
| 저장 형식 고정값 | 22 | `src/engine/compat.json:4`(14) | 값 갱신 필요 |
| 세션 열기 거절 코드 | 이미 열린 세션과 ID가 같은 다른 파일을 열면 `session_id_in_use`(senpi #8975, `senpi-188:packages/coding-agent/src/modes/rpc/session-registry-types.ts:113`, 확인됨) | `src/omo/generations.ts:94-95`는 `session_held`와 `session_path_in_use`만 기다림(확인됨). 여는 곳 `src/work.ts:1078` | 새 거절을 기다리지 않고 실패(코드 확인됨, 운영에서 생기는지는 추정) |
| 질문 중 입력 | 막는 질문이 열려 있으면 `/`나 `!`로 시작하지 않는 입력이 그 질문의 답이 됨. 확장이 보낸 입력만 예외(`senpi-188:packages/coding-agent/src/core/extensions/builtin/ask-user/extension.ts:77-84`, 확인됨). RPC 입력도 해당(입력 출처 종류 `senpi-188:packages/coding-agent/src/core/extensions/types.ts:2408`) | 게이트웨이가 보내는 입력: `src/work.ts:990`, `src/hub.ts:3578`(확인됨) | main 지시나 운영자 채팅이 열린 질문의 답으로 들어갈 수 있음(추정). 계약 시험 필요 |
| 입력 접수 응답 | 깨우기 턴 중 일반 입력을 바로 `queued`로 접수(senpi #9274). 턴이 끝나는 순간의 입력이 새 턴을 시작(#9467) | `src/work.ts:1006`, `:1009`, `src/hub.ts:3578`이 `disposition`을 읽음(확인됨) | 대기 처리로 더 자주 들어갈 수 있음(추정) |
| 멈춘 입력 처리기 | 확장의 `input`, `before_agent_start` 처리기가 60초 넘게 멈추면 다음 입력 때 건너뜀(senpi #9477, 하위 작업 확인) | `host/omo-bridge/agent-control.ts:1332`, `:1363`, `host/omo-bridge/task-control.ts:262`(확인됨) | 건너뛴 턴에 등록 에이전트의 지시문과 도구 제한이 빠질 수 있음(추정). 시험 필요 |
| 하위 작업 종류 삭제 | `artistry`, `git`, `writing`, `ultrabrain` 삭제. `deep-low`, `deep-high`는 `deep`으로 합침(`omo-188:packages/omo-config-core/src/schema/legacy-category-names.ts:8-15`, 확인됨, omo #17343, #17350, #16627) | 엔진이 주는 하위 작업 종류 목록, 게이트웨이의 작업 지시문 안내, `test/contract/category-models.contract.test.ts:20` | 옛 이름은 새 이름으로 읽음. 안내 문구와 시험을 맞춰야 함 |
| librarian 삭제 | explore로 합침(omo #17345, 하위 작업 확인) | `src/agent/skill-requirements.ts:45`, `test/contract/agent-skill-registry.contract.test.ts:155`(확인됨) | 계약 시험이 실패할 것으로 봄(추정) |
| 자식 프로세스 파일 이름 | 묶음에서는 `bundle/chunks/cli-main-<해시>.js`(순정 5.1.164에서 확인됨). 호스트가 자식을 직접 띄움(senpi #9472) | `host/omo-bridge/rpc-host-gc.ts:52`는 정확히 `cli-main.js`만 자식으로 봄(확인됨) | 자식을 못 찾을 수 있음(추정, 실제 명령줄은 보지 않음) |
| 호스트 종료 표시 | `session_abort`에 `system`, `host_shutdown`이 붙고 goal을 유지(senpi #8978, 하위 작업 확인) | `host/omo-bridge/agent-control.ts:1484`(확인됨) | 영향 확인 필요(추정) |
| 실행 상태 | 재시도 취소 뒤 실행 중으로 남지 않음(senpi #8984) | `src/work-watch.ts:175-181`(확인됨) | 게이트웨이에 유리(추정) |
| 압축 실패 순서 | 실패 `compaction_end`보다 먼저 `isCompacting`을 끔(senpi #9316) | `src/hub.ts:4105`, `src/work-watch.ts:991`(확인됨) | 게이트웨이에 유리(추정) |
| settle 순서 | 재시도가 시작되지 않으면 턴을 settle(omo #17210), 재시도 취소 때 원래 요청을 다시 보내지 않음(senpi #8994) | `src/work.ts:1593`, `src/hub.ts:4138`(확인됨) | settle-order 패치와 함께 계약 시험 필요 |
| 계정 목록 | `auth.json`에 `$file` 키가 있어도 `get_auth_providers`가 실패하지 않음(senpi #9484) | `src/accounts/service.ts:700`, `src/engine/install.ts:257`(확인됨) | 게이트웨이에 유리 |
| 상태·목록 필드 추가 | `get_state`에 `quiescence`(senpi #8930), 세션 목록에 Git 폴더와 브랜치(#8936) | `src/work.ts:1383`, `src/hub.ts:1169-1170`(하위 작업 확인) | 필드 추가라 영향 작음(추정) |
| `host ensure` 거절 코드 | `foreign_writer`, `host_stalled`(senpi #8905, #8906, #8911) | `test/contract/daemon-compile-cache.contract.test.ts:64`(확인됨) | 코드를 읽는 게이트웨이 코드는 없음 |
| reload | 실패해도 실행 중인 확장과 터미널을 유지(senpi #9487) | `test/contract/session-reload.contract.test.ts:100`(확인됨) | 시험 다시 확인 |
| thread 보내기 상한 | 32 KiB를 넘으면 `message_too_large`(omo #17156, #17244, `omo-188:packages/omo-senpi/src/components/thread/errors.ts:22`, 확인됨) | 등록 에이전트의 thread 도구 | 긴 글이 거절됨 |

## 5. D 운영 동작 변화 (운영자에게 알릴 항목)

### 5.1 12-19에 알린 항목의 5.1.188 상태

| 항목 | 지금(5.1.79) | 5.1.188 | 근거 |
|---|---|---|---|
| 증거 폴더 자동 삭제 | 없음 | 세션 시작 때 프로젝트 `.omo/evidence/`에서 가장 새 파일이 30일 넘은 폴더를 지움. `evidence.retention_days`로 바꾸고 0이면 끔. 설정을 읽지 못하면 지우지 않음 | 확인됨: `omo-188:packages/omo-config-core/src/schema/evidence.ts:5-39`, `omo-188:packages/omo-senpi/src/components/evidence-retention/index.ts:24-47` |
| GPT 한도 때 다른 모델로 | GPT용 대체 순서 없음. Claude용만 있음(`senpi-old:packages/coding-agent/src/core/retry-fallback/settings.ts:53-59`) | `gpt-6.3-astra` → `gpt-6.2-astra` → `claude-opus-5-6` → `claude-opus-5-5`. `gpt-6.2-astra` → `claude-opus-5-6` → `claude-opus-5-5` | 확인됨: `senpi-188:packages/coding-agent/src/core/retry-fallback/settings.ts:80-90` |
| 질문 중 입력 | 질문은 열린 채 남고 입력은 따로 처리 | 입력이 그 질문의 답이 됨(`resolvedBy: "typed_message"`). 4.2 참고 | 확인됨: `senpi-188:.../ask-user/extension.ts:77-84`, `.../ask-user/tool.ts:223-232` |
| 프로젝트 신뢰 | 새 엔진과 같음(2026-12-23 고침, 확인됨: 옛 엔진 `core/project-trust.ts`의 `presetTrustsProject`와 `main.ts`의 신뢰 판정). 처음에는 "신뢰 결정 개념 없음"이라고 잘못 적었음. 메인과 작업은 권한 `full-access`로 열리므로 저장한 답이 없어도 신뢰함 | 신뢰 결정이 없는 세션은 프로젝트를 신뢰하지 않음(권한 `full-access`인 세션은 신뢰함). 게이트웨이는 `set_project_trust`를 부르지 않음(grep 0건, 확인됨) | 12-19 문서 6절. 5.1.188의 `trust-manager.ts`에 같은 구조가 있음(확인됨: 파일 존재와 `no_inherit` 설명) |
| 하위 작업 종류 통합 | `deep-low`, `deep-high` 따로 | `deep` 하나. 이번 구간에서 4개가 더 삭제됨(4.2) | 확인됨: `legacy-category-names.ts:8-15` |

### 5.2 이번 구간에서 새로 생긴 변화

| 항목 | 이전 | 이후 | 근거 |
|---|---|---|---|
| Anthropic 기본 모델 | Opus 5.5 | Opus 5.6. 저장한 모델이 있으면 그 모델을 씀(추정) | 확인됨: `senpi-188:packages/coding-agent/src/core/model-resolver.ts:46-47`(senpi #9396) |
| Claude 대체 순서 | Fable 5.2 → Opus 5.5 → Opus 5 | Fable 5.2 → Opus 5.6 → Opus 5.5 → Opus 5. Opus 5.6 → Fable 5.2(medium) → Kimi K3.1 Pro | 확인됨: `settings.ts:82-86` |
| 응답 없는 모델 | 대체 모델까지 약 30분 걸릴 수 있음 | 같은 모델의 실패 시간이 합계 5분이 되면 대체 모델로(`retry.maxSameModelWaitMs`) | 하위 작업 확인: senpi #9420, `senpi-188:.../retry-fallback/settings.ts:31` |
| 원래 모델 복귀 | 다음 턴에 원래 모델을 여러 번 다시 시도 | 한 번만 시도하고 실패하면 바로 대체 모델 | 하위 작업 확인: senpi #9431 |
| 요약 실패 | 요약 공급자가 503을 내면 압축 실패 | 기본 요약 경로에서 대체 모델로 요약. 대체 목록에 다른 공급자가 있으면 대화가 그쪽으로 갈 수 있음(추정) | 하위 작업 확인: senpi #9320, `senpi-188:.../agent-session.ts:13007-13060` |
| 요약 모델 제한 | 목록 밖의 인증된 모델로도 요약 | 자기 대체 목록이 있는 세션은 목록 안에서만 요약. 없으면 실패 | 하위 작업 확인: senpi #6175, `senpi-188:.../agent-session.ts:2665` |
| 압축 방식 | 요약 전체를 다시 씀 | 덧붙이는 6칸 방식 추가. 기본값은 그대로 `rewrite` | 확인됨: `senpi-188:packages/coding-agent/src/core/compaction/compaction-settings.ts:37`(senpi #9268) |
| 압축 끄기 | 꺼도 넘칠 때 자동 요약 | 끄면 넘침 요약도 하지 않음 | 하위 작업 확인: omo #17145, oh-my-openagent#17047 |
| 그림이 많은 대화 | 요청이 커서 압축 실패 | 그림을 줄이고, 거절되면 그림 없이 다시 보냄 | 하위 작업 확인: senpi #9491 |
| 경로 검사 | 일부 검사 오류는 통과 | 2초 안에 모든 경로를 검사하지 못하면 도구 호출을 거절 | 하위 작업 확인: senpi #9428 |
| Claude 모델별 한도 | 한 모델의 주간 한도가 계정 전체를 막을 수 있음 | 그 모델만 막음 | 하위 작업 확인: senpi #9074, #9060 |
| ChatGPT 크레딧 | 요금제 한도가 차면 초기화까지 기다림 | 크레딧으로 보낼 수 있으면 바로 보냄(크레딧이 쓰임) | 하위 작업 확인: senpi #9180 |
| 재시작 뒤 이어하기 | 일을 못 한 시도도 3회 한도에 들어감 | 실제로 진행한 시도만 셈(자동 이어하기가 늘 수 있음) | 하위 작업 확인: senpi #8960 |
| 메모리 훅 | 검사할 수 없으면 통과 | 검사할 수 없으면 저장을 거부 | 하위 작업 확인: omo #17641 |
| reflection·dream 자식 | 부모의 메모리 저장소에 씀 | 자기 worktree에만 씀 | 하위 작업 확인: omo #17580 |
| `todo` 도구 | 설명과 응답이 김 | 짧아짐. 틀린 호출을 고쳐서 처리 | 하위 작업 확인: senpi #9367, #9361. 저장 모양 `v2`는 같음 |
| `~/.omo` 검색 | `ls`, `find`, `grep`이 거절될 수 있음 | 일반 폴더는 검색. 신원 파일은 계속 거절 | 하위 작업 확인: senpi #9376 |

- `.omo/evidence` 자동 삭제, `typed_message`, 신뢰 기본값, `settings.json` 해석 실패를 **다시 바꾸는** 항목은 이번 구간에 없습니다(하위 작업 확인: 여섯 구간 모두 본문 기준).

## 6. A 겹침의 중심과 B 흡수 후보

### 6.1 A 겹침의 중심 (하위 작업 확인, 충돌 정도는 추정)

| 묶음 | upstream 변화 | 겹치는 우리 패치 |
|---|---|---|
| 압축 | 요약 저장 시점(#8985, #8982, #8976), 대체 모델 요약(#9320), 실패 순서(#9316), 6칸 압축(#9268), 그림 제한(#9491), 요약 모델 제한(#6175) | compaction-port, compaction-recovery, compaction-original, compaction-original-payload, compaction-long-context, provider-failover |
| 세션 열기와 인계 | 열기 줄 세우기(#9005), 죽은 호스트 잠금 회수(#8971), ID 중복 거절(#8975), 호스트 종료 표시(#8978) | rpc-port, restart-contract, session-held-reopen, required-question-safe-point, update-background |
| 입력과 재시도 | 재시도 취소(#8994), 접수 `queued`(#9274), 턴 끝 입력(#9467), 메시지 순서(#9257) | settle-order, resume-release-barrier, account-hold-recheck, run-resume-repeat, compaction-original, agent-isolation-t17 |
| 계정 한도 | 모델별 한도(#9074, #9060), ChatGPT 크레딧(#9180), Claude CLI 사용량(#6361) | extra-usage-release(파일 5개가 모두 바뀜), account-hold-recheck |
| 대체 모델 | 대기 한도(#9420), 한 번만 복귀(#9431), 전환 이유 제한(#9073) | fallback-restore, table-model-missing, opus-5-6, thinking-scope |
| 하위 작업 호스트 | 취소와 복구 5건(omo #17477, #17617, #17639, #17643, #17699), 실행 모드(#17465) | detached-child-answer, run-resume-repeat, agent-isolation-t14, t15, t18 |
| 하위 작업 모델 표 | 종류 4개 삭제(#17343), Opus 5.6 우선(#17626) | category-models |
| 셸과 터미널 | 감시 유지(#9010), 셸 종료(#9322, #9307), reload(#9487) | command-keeper, agent-isolation-t13 |

### 6.2 B 흡수 후보

변경 기록에서 찾은 것(4항목):

| upstream | 우리 것 | 근거 | 상태 |
|---|---|---|---|
| senpi #9396(Opus 5.6 모델, 지시문, 대체 순서, 기본 모델) | opus-5-6 패치 | 대상 소스의 네 곳을 직접 열음(확인됨): 모델 목록 `anthropic.json`, `settings.ts:85`, `prompt-cache-ttl.ts:73`, `matchers.ts:291`. 차이: 우리는 5.5 지시문을 쓰고 upstream은 5.6 전용 지시문을 씀 | 후보 |
| omo #17626, #17646(하위 작업 표에 Opus 5.6 우선) | category-models의 Opus 부분 | `omo-188:packages/model-core/src/latest-models.ts:13-14`: Opus는 5.6, Sonnet은 5.5(확인됨). Sonnet 5.6 부분은 남음 | 일부 후보 |
| senpi #8982(쉬기 시작할 때 요약을 한 번만 저장) | 열린 버그 74(같은 압축 기록이 여러 번 저장됨) | 증상이 같음. 같은 원인인지는 추정 | 후보(패치 없음) |

패치 대조에서 찾은 통째 흡수 후보는 `port-plan.md` 1절에 있습니다: runtime-compat, cli-login-url, detached-child-answer, child-engine, table-model-missing, opus-5-6. 모두 시험으로 입증하기 전에는 빼지 않습니다.

## 7. 대안 5.1.164와 대상 5.1.188의 차이

| 항목 | 5.1.164 | 5.1.188 |
|---|---|---|
| omo-ai 받는 곳 | npm에 있음 | npm에 없음. omo-ai도 소스에서 직접 묶어야 함 |
| senpi | 2026.12.19-12(npm에 있음) | 2026.12.23-4(npm에 있음) |
| 저장 형식 | 22 | 22(같음) |
| 지금 방식(설치 파일 패치) | 안 됨(0/49) | 안 됨 |
| 패치가 고치는 senpi 소스의 upstream 변화 | 162/178 파일, +13,019/-4,992줄 | 163/178 파일, +15,039/-5,595줄. 5.1.164에서 52개 파일이 더 바뀜(+2,150/-733) |
| 더 읽은 변경 기록 | 145항목 | 387항목(242항목 더) |
| Opus 5.6 | 없음. opus-5-6 패치를 그대로 옮겨야 함 | 들어 있음(OMO 5.1.182, senpi 2026.12.22-5). 패치 흡수 후보 |
| 하위 작업 종류 | `deep` 통합까지 | 4개 더 삭제, librarian 삭제(5.1.168) |
| 5.1.164에 없는 운영 변화 | | Opus 5.6 기본 모델, 같은 모델 대기 5분, 요약 대체 모델, 요약 모델 제한, 경로 검사 거절, 모델별 Claude 한도, 멈춘 처리기 건너뛰기 |
| 5.1.164에 없는 겹침 | | 압축 4건(#9320, #9316, #9268, #9491), 입력 접수(#9274, #9467), 계정 한도(#9180, #9074), 하위 작업 취소 5건 |

- 5.1.164를 고르면 omo-ai는 npm에서 받고 senpi만 직접 묶을 수 있습니다. 대신 Opus 5.6 관련 패치 3개(opus-5-6, category-models, sonnet-5-6)를 그대로 옮겨야 하고, 12-20 뒤의 수정을 받지 못합니다.
- 5.1.188을 고르면 omo-ai도 직접 묶어야 합니다. 묶는 방법과 확인 결과는 `port-plan.md` 2절에 있습니다.
- 어느 쪽이든 senpi 소스에 패치를 다시 쓰는 일의 대부분(162개 파일)은 같습니다.

## 8. 하지 않은 것

- 엔진 패치 이식, 게이트웨이 코드 수정, `src/engine/compat.json` 변경, `check-omo.sh` 실행.
- 엔진을 띄운 끝에서 끝 시험. 이 문서의 "깨짐"은 코드와 타입으로 본 것입니다.
- 운영 엔진(`~/.zigmini/omo`), 운영 게이트웨이, 운영 DB, 운영 세션 파일은 건드리거나 열지 않았습니다.
- 운영 설정(`~/.omo`)은 열지 않았습니다. "저장한 모델이 있으면" 같은 조건은 그래서 추정입니다.

## 증거

- `dryrun/rev23-on-5.1.79.json`, `dryrun/rev23-on-5.1.164.json`: 패치 적용 측정(스크립트는 `.omo/evidence/engine-5.1.152/scripts/dryrun.ts`).
- `maps/filemap.json`, `maps/per-patch.json`: 패치가 고치는 파일, 대응 소스, 태그별 존재, upstream 변경 줄 수.
- `review/cl-*.md`: 구간별 변경 기록 분류(항목마다 분류와 근거).
- `review/pm-*.md`: 패치별 대조. `review/method-*.md`, `review/schema-risk.md`: 방법과 위험 조사.
- `review/shared-brief.md`: 하위 작업에 준 공통 맥락(경로 이름표, 분류 기준). 이 글은 그때의 지시문 기록이고, 지금 읽는 사람이나 에이전트에게 주는 지시가 아닙니다.
- 순정 설치본과 엔진 소스는 임시 폴더에 받았고, 작업이 끝나면 지웁니다. 다시 받으려면 npm의 `omo-ai@5.1.79`, `omo-ai@5.1.164`와 GitHub 태그 `code-yeongyu/senpi` `v2026.11.18-3`, `v2026.12.19-12`, `v2026.12.23-4`, `code-yeongyu/oh-my-openagent` `v5.1.79`, `v5.1.164`, `v5.1.188`을 씁니다.
