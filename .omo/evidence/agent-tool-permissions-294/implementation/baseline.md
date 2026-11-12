# 294 구현 1번: 기준 계약 고정

작성: 2026-11-11, 실행 공급자 `anthropic-subscription`, 모델 `claude-opus-5-5` (eval의 PI_PROVIDER·PI_MODEL 출력).
작업 트리: `~/Developer/zigmini-gateway-wt/exec-agent-tools-83f99d33` (아래 "작업 트리").
계획: `~/Developer/zigmini-gateway-wt/plan-agent-tools-22ac5b0f/.omo/plans/agent-tool-permissions-294.md` (아래 "계획").
협업 트리: `~/Developer/zigmini-gateway-wt/exec-agent-collaboration-5b22e7fc` (아래 "292 트리", 읽기 전용).
설치 엔진: `~/.zigmini/omo/current` → `~/.zigmini/omo/5.1.51-zgw.4` (`readlink` 출력). E = 그 안의 `node_modules/@code-yeongyu/senpi/dist`, C = `node_modules/@code-yeongyu/senpi-codemode/src`.

표기: CONFIRMED는 이 세션의 명령 출력이나 파일 행으로 직접 확인한 사실입니다. GUESS는 추론이며 후속 항목에서 다시 확인해야 합니다.
이 문서는 기존 작업을 수정하지 않았습니다. 다른 트리와 설치 엔진은 읽기만 했습니다.

## 1. 기준 SHA

| 대상 | 값 | 근거 | 판정 |
| --- | --- | --- | --- |
| origin/dev = 작업 트리 HEAD | `653df59fe10d41c1071c5abb52723ef8eb0ff96c` | 작업 트리 `git rev-parse HEAD origin/dev` 두 줄 같음 | CONFIRMED |
| 293 머지 | `653df59f` "Merge feat/attachments293-wave1-441e6fd3: attach Mac files to conversations (293)", 부모 `d80f8429`, `5c872d53` | `git log -1 653df59f`, `git show --format=%P` | CONFIRMED |
| 계획 기준 B | dev `15cabaaa…` | 계획:60 | CONFIRMED (B 이후 UX·293이 dev에 들어감. 행 번호는 일부 이동, 아래 참고) |
| 292 협업 브랜치 head | `feat/agent-collaboration-292-5b22e7fc` = `fc0445f1177bc1bc9e31b41ccacf8396a26cd244` | `git -C <292 트리> rev-parse --abbrev-ref HEAD; rev-parse HEAD` | CONFIRMED |
| 292와 293의 관계 | 292 head는 653df59f를 포함하고 그 뒤 13개 커밋이 있음 | `merge-base --is-ancestor 653df59f HEAD` 성공, `log 653df59f..HEAD \| wc -l` = 13 | CONFIRMED |
| 292 managed-call 커밋 | `bc45299dddf0831916e558162f8c17d19d9d03f3` "feat(agent): add shared managed-call authentication primitives" | `git -C <292 트리> log -1 bc45299d`; 292 head의 조상 | CONFIRMED |
| bc45299d와 작업 트리 | bc45299d는 작업 트리 HEAD의 조상이 아님. 그러나 두 파일 내용은 bc45299d와 같음 | `merge-base --is-ancestor bc45299d HEAD` 실패, `git diff --stat bc45299d HEAD -- <두 파일>` 출력 없음. 작업 트리에서 두 파일의 마지막 커밋은 `c5008291 feat(attachments): connect host files…` | CONFIRMED |
| 공급 기록 | command18 기록의 `commit`=bc45299d, `exports`=[buildManagedCallProof, verifyManagedCall, VerifiedManagedCall], 남은 일: 운영 bind/handshake, resolver·nonce 보관, 최종 commit/release 인가, 소비 adapter 통합 | `292 트리/.omo/evidence/agent-collaboration-292/interfaces/shared-managed-call-available-command18.json` | CONFIRMED |
| UX 통합 | `1bffaf35` "Merge feat/agent-ux-ae654616 into dev" (2026-11-05), U-int `d2c14363`은 HEAD의 조상 | `git log origin/dev \| grep ae654616`, `merge-base --is-ancestor d2c14363 HEAD` 성공 | CONFIRMED |

### 1.1 managed-call 공개 함수와 서명 (작업 트리 = bc45299d)

`src/agent/managed-call.ts`:

| 행 | 공개 이름 | 실제 서명 | 판정 |
| --- | --- | --- | --- |
| 4 | `interface ManagedCallIdentity` | `{role:"main"\|"agent", agentId:string\|null, convId, convEpoch:number, lifecycleEpoch:number, sessionPath, durableSessionId, sessionIncarnation, gatewayGeneration, inputId, toolCallId, logicalCallId, activationId:string\|null}` (모두 readonly) | CONFIRMED |
| 20 | `interface ManagedCallRequest` | `{method, route, operation, body:Uint8Array}` | CONFIRMED |
| 29 | `interface ManagedCallProof` | `{version:1, identity, nonce, bodySha256, mac}` | CONFIRMED |
| 37 | `interface ManagedCallBinding` | `{identity, secret:KeyObject, claimNonce(nonce:string):boolean}` | CONFIRMED |
| 51 | `type ManagedCallBindingResolver` | `(identity: ManagedCallIdentity) => ManagedCallBinding \| null` | CONFIRMED |
| 54 | `interface VerifiedManagedCall` | `extends ManagedCallIdentity, ManagedCallRequest` + `[verified]:true, nonce, bodySha256` | CONFIRMED |
| 60 | `class ManagedCallError extends Error` | 코드 예: `invalid_proof`, `binding_mismatch`, `invalid_mac`, `native_context_mismatch` | CONFIRMED |
| 78 | `parseManagedCallIdentity` | `(value: unknown): ManagedCallIdentity` | CONFIRMED |
| 97 | `sameManagedCallIdentity` | `(left, right: ManagedCallIdentity): boolean` | CONFIRMED |
| 101 | `managedCallBodyDigest` | `(body: Uint8Array): string` (sha256 hex) | CONFIRMED |
| 106 | `managedCallSignature` | `(binding: Pick<ManagedCallBinding,"identity"\|"secret">, request: ManagedCallRequest, content: Pick<ManagedCallProof,"nonce"\|"bodySha256">): string` | CONFIRMED |
| 124 | `verifyManagedCall` | `(request: ManagedCallRequest & {proof: unknown}, bindingResolver: ManagedCallBindingResolver): VerifiedManagedCall`. 주석: 결과는 신원 snapshot이며 소비자가 최종 commit에서 다시 검사 | CONFIRMED |

`host/omo-bridge/managed-call.ts`:

| 행 | 공개 이름 | 실제 서명 | 판정 |
| --- | --- | --- | --- |
| 8 | `interface ManagedNativeContext` | `{sessionManager:{getSessionId():string; getSessionFile():string\|undefined}; signal?:AbortSignal}` | CONFIRMED |
| 22 | `interface ManagedCallContext` | `{native, nativeInstance, identity:ManagedCallIdentity, secret:KeyObject, currentIdentity(): ManagedCallIdentity\|null}` | CONFIRMED |
| 31 | `buildManagedCallProof` | `(context: ManagedCallContext, request: ManagedCallRequest & {nonce:string}): ManagedCallProof` | CONFIRMED |

292 트리의 두 파일도 같은 행에 같은 export가 있습니다 (`grep -n '^export'` 결과 동일). CONFIRMED.

## 2. 실제 도구 목록과 계획 카탈로그 대조

방법: 계획 근거 `catalog.md`의 표에서 83개 이름을 뽑았습니다 (파싱 결과 83개, CONFIRMED). 설치 엔진(`@code-yeongyu/*`, `omo-ai`)의 `name: "<도구>"` 선언과 따옴표 문자열을 `rg`로 찾았습니다.
한계: 이것은 **설치물 안의 선언 존재**입니다. 특정 세션에 실제로 활성화된 목록이 아닙니다. 런타임 `getAllTools()` 결과는 2번 항목에서 실제 dispatch로 다시 확인해야 합니다. GUESS: 정적 검색이 bundle 축약 이름을 놓쳤을 수 있습니다.

| 구분 | 이름 | 근거 | 판정 |
| --- | --- | --- | --- |
| 일치 (`name: "…"` 선언) | 66개: read, grep, find, glob, ls, edit, write, apply_patch, bash, powershell, eval, web_search, $web_search, webfetch, show_html_page, lsp 6종, computer, omo_browser_bridge, omo_desktop_toolkit, task·team·workflow·workpool 12종, thread 17종, todo, create_goal, update_goal, get_goal, onboarding 3종, memory, list_relocation_targets, relocate_session, request_user_input, ask_user_question, tool_search | 일괄 `rg -o 'name:\s*"…"'` 집합과 카탈로그의 교집합 66개 | CONFIRMED |
| 일치 (다른 선언 형태) | bash_input, bash_resize, kill_bash (E `bundle/chunks/chunk-KTDIIF2F.js:36`, `chunk-NTK2MHJ5.js:2`), bash_output (`omo-ai/plugin/extensions/omo.js:11`), monitor (`omo-ai/plugin/extensions/omo-task.js:2`), generate_image (E `core/extensions/builtin/imagegen/tool.js:71`), look_at (E `core/extensions/builtin/look-at/index.js:8`), read_video (E `core/extensions/builtin/video-in/index.js:4`), schedule_wakeup (E `core/extensions/builtin/loop/index.js:294`), schedule_prompt (E `cli/schedule-command.js:4`) | 따옴표 문자열 검색 첫 일치 | CONFIRMED (문자열 존재). 도구 등록 경로인지는 GUESS |
| 설치 패키지에 없음: MCP 서버 제공 | mcp_context7_query-docs, mcp_context7_resolve-library-id, mcp_grep_app_searchGitHub, mcp__ast_grep_rewrite, mcp__ast_grep_scan, mcp__ast_grep_search | 패키지 검색 0건. catalog.md는 이 여섯을 세션의 MCP 제공 도구로 기록 | CONFIRMED (패키지 안 0건). MCP 설정에 따라 동적 생성된다고 봄: GUESS |
| 설치 패키지에 없음: 게이트웨이 제공 | zgw_work_report | 엔진 패키지 0건. 작업 트리 `host/omo-bridge/task-control.ts:163`의 work 프롬프트가 이 도구를 지칭 | CONFIRMED (지칭). 등록 행은 이번에 찾지 못함, 상수 이름으로 등록한다고 봄: GUESS |
| agent history | zgw_agent_history_search | 작업 트리 `host/omo-bridge/agent-control.ts:44` `BASE_TOOLS = ["read","write","edit","ask_user_question","zgw_agent_history_search"]`, 같은 파일:163 등록 | CONFIRMED. 계획 R2의 `:43`은 293 머지 뒤 `:44`로 1행 이동 |
| 추가 (카탈로그에 없음, 엔진 선언) | mcp_list_resources (E `core/extensions/builtin/mcp/resources.js:82`), mcp_read_resource (같은 파일 선언 집합에 포함), web_search_exa (E `core/extensions/builtin/websearch/websearch/providers/exa-mcp.js:59`) | 선언 집합에서 카탈로그 밖 이름 | CONFIRMED (선언 존재). mcp_*resource는 MCP 서버가 있을 때만 등록, web_search_exa는 web_search 내부 provider라고 봄: GUESS |
| 추가 (게이트웨이, 293 이후) | zgw_attachment_read | 작업 트리 `host/omo-bridge/attachment-read.ts:8` | CONFIRMED. 계획 C10이 이미 다룸 (계획:582-584) |
| 기타 선언 문자열 | computer_actions, web_fetch, find_references, add-goal 등 | 선언 집합에 있으나 도구 이름 형태가 아니거나 내부 식별자로 보임 | GUESS: 도구 아님. 2번 항목의 런타임 목록으로 확정 |

결론: 카탈로그 83개 중 77개는 설치 패키지에서 선언 문자열이 확인됩니다. 나머지 6개는 MCP 서버 도구입니다 (CONFIRMED: 패키지 0건). 2번 항목은 위 "추가" 행 4개 (mcp_list_resources, mcp_read_resource, web_search_exa, zgw_attachment_read)를 분류에 넣거나 내부 전용임을 증명해야 합니다.

## 3. 3번 항목의 패치 대상 (설치 5.1.51-zgw.4)

계획:804-807의 대상 파일과 R3-R7 근거를 설치본에서 확인했습니다. 행 수는 `wc` 결과입니다.

| 대상 | 존재 / 행 수 | 계획이 쓰는 근거 행 | 판정 |
| --- | --- | --- | --- |
| E `core/agent-session.js` | 있음 / 11849 | R3: 1245-1273, 1311-1349, 3637-3651 (getAllTools metadata), 3674-3718, 3829-3903 | 존재 CONFIRMED, 행 내용 재대조는 3번에서 (catalog.md가 3637-3651을 CONFIRMED로 기록) |
| E `core/extensions/types.d.ts` | 있음 / 2937 | 계획 행 지정 없음 | CONFIRMED |
| E `core/extensions/builtin/permission-system/index.js` | 있음 / 350 | 계획 행 지정 없음 | CONFIRMED |
| E `…/permission-system/dispatch.js` | 있음 / 106 | R4: 17-104 (파일 끝 범위 안) | CONFIRMED |
| E `…/permission-system/dispatch-metadata.js` | 있음 / 23 | R4: 1-27. 현재 파일은 23행 | CONFIRMED 차이: 계획 행 범위가 파일보다 4행 김. 3번 착수 때 재대조 필요 |
| E `modes/rpc/connection-handler.js` | 있음 / 1834 | 계획 행 지정 없음 | CONFIRMED |
| E `core/cursor-exec-bridge.js` | 있음 / 244 | 계획 행 지정 없음 | CONFIRMED |
| E `core/extensions/builtin/mcp/expose/{naming,proxy}.js` | catalog.md 기록: naming 1-52, proxy 17-44, 56-89 | R5 | 이번 세션은 존재만 확인하지 않음: GUESS (catalog.md 근거에 의존) |
| C `tool/eval-tool.ts` | 있음 / 136 | 계획 행 지정 없음 | CONFIRMED |
| C `extension/runtime-factory.ts` | 있음 / 190 | 계획 행 지정 없음 | CONFIRMED |
| C `kernels/sandbox/sandbox-cell.ts` | 있음 / 141 | R6: 59-143. 현재 파일은 141행 | CONFIRMED 차이: 범위 끝이 2행 넘음 |
| C `kernels/js/worker-runtime.js` | 있음 / 525 | R6: 163-203, 300-327 | CONFIRMED |
| C `config/feature-settings.ts` | 있음 / 110 | R7: 30-40, 84-93 | CONFIRMED |

엔진 버전: 계획 E/C는 `5.1.51-zgw.4` 경로를 씁니다 (계획:66-67). 현재 `current`도 `5.1.51-zgw.4`입니다. CONFIRMED. 같은 폴더에 `5.1.51-zgw.3`도 있지만 사용하지 않습니다.

## 4. 미완료 의존성과 막히는 294 항목

계획 규칙: UX 최종 게이트 때문에 2·3·6·7 전체를 보류하지 않습니다 (계획:786). 실제 소비 코드만 선행 조건입니다 (계획:648).

| 의존성 | 현재 상태 | 막히는 294 항목 | 막지 않는 항목 | 판정 |
| --- | --- | --- | --- | --- |
| UX 27항목 통합 | dev에 머지됨 (`1bffaf35`). `capabilities(merged)`는 작업 트리 `web/agents.js:654` | 없음. 9·11은 이 함수를 권한 projection으로 교체 (계획:650-651) | 2,3,6,7 | CONFIRMED (머지). 상수 내용 재대조는 9번에서: GUESS |
| 293 첨부 | dev에 머지됨 (653df59f) | 없음. 8·9가 `zgw_attachment_read`/selected_attachment 연결 | 2,3,6,7 | CONFIRMED |
| 292 공통 managed-call 운영 결합 | 기본 함수만 있음. 운영 bind/handshake·resolver·nonce 보관 미완 (command18 `remaining`) | 4의 사용자 답 경로 서명 검증, 5의 재개 helper 인증, 8의 helper adapter | 2,3,6,7 | CONFIRMED (remaining 목록) |
| 292 협업 본체 (dev 미머지) | 292 브랜치 `fc0445f1`, dev에 없음 | 5의 협업 재개 단일 소유 (계획:627-628), 8의 협업 도구 5종 adapter, 11의 292 출처 연결 | 2,3,4,6,7 | CONFIRMED (브랜치가 dev 조상 아님은 미검사, `origin/dev`=653df59f이고 292 head가 그 뒤 13커밋이므로 dev 밖) |
| 292 협업 도구 등록 | 292 트리 `host`, `src`에서 `zgw_agent_(request\|result\|requests\|cancel\|files)` 검색 0건 | 8 (C10 협업 identity, 계획:595) | 2는 이름을 미지 도구 거부로 처리 가능 | CONFIRMED (0건) |
| 292 stage `{agentId,attachmentId}` 분기와 293 `exportSelectedAttachment` | 292 interfaces `permissions294.md:56` R16 = missing-contract | 8, 11 | 2,3,6,7 | CONFIRMED |
| 292 artifact PDF 재열람 `readAuthorizedDocument` | 같은 문서:57 R17 = missing-contract | 8 | 2,3,6,7 | CONFIRMED |

## 5. 292 접점 소비 위치 (292 트리, head fc0445f1)

| 접점 | 292가 기대하는 정확한 서명 | 호출·소비 위치 | 판정 |
| --- | --- | --- | --- |
| `AgentAccessView` | `interface AgentAccessView {agentId:string; lifecycleEpoch:number; accessState:"open"\|"blocked"; authorityEpoch:number; policyRevision:number}` | 정의 `src/agent/collaboration-types.ts:26-32` | CONFIRMED |
| `CollaborationGate` (294 provider가 채울 형태) | `{assertAccess(tx,source,target):undefined; assertSelectedExportEligible?(tx,receipt):undefined; assertTransferAuthority?(tx,stage):undefined} & ({mode:"standalone"} \| {mode:"authority"; access(tx:Database, agentId:string):AgentAccessView; permissionOutcome?(tx:Database, decisionId:string):CollaborationPermissionOutcome\|null})`. 주석: 동기, Store writer transaction 안에서만 | `collaboration-types.ts:33-42`. 주입: `collaboration-admission.ts:6-8` `CollaborationAuthority = {mode:"standalone"} \| {mode:"authority"; provider?: Extract<CollaborationGate,{mode:"authority"}>}`, 생성자 `:12-13`, `collaboration.ts:95` `new CollaborationAdmission(host.store, host.files, host.authority)`. authority 모드인데 provider 없으면 `authority_adapter_required` 503 (`collaboration-admission.ts:17`) | CONFIRMED |
| `access(tx, agentId)` / authorityEpoch | 위 서명. 반환 epoch를 요청·grant에 기록하고 release 때 비교 | `collaboration-admission.ts:30-32` (요청자 차단·epoch 비교), `src/store.ts:941-945` (blocked면 `agent_access_blocked` 403, 대상 epoch 반환), `:1090`, `:1124-1125` (`recipientAuthorityEpoch`, `requesterAuthorityEpoch` 기록), `:1138`, `:1181`, `:1209` (stage source epoch 비교, `authority_epoch_mismatch`), `:1253` (`sourceAuthorityEpoch`), `:1355`, `:1484`, `:1640-1642` (artifact 읽기 직전 blocked·epoch·lifecycle 재검사), DB 열 `:822` `recipient_authority_epoch` | CONFIRMED |
| `permissionOutcome(tx, decisionId)` | `(tx:Database, decisionId:string) => CollaborationPermissionOutcome \| null`. 반환값은 292가 받은 outcome과 `isDeepStrictEqual`로 완전히 같아야 함. 타입 `collaboration-types.ts:203-216` `{decisionId, decisionRevision, outcome:"allowed"\|"denied"\|"cancelled", logicalOperationId, continuationId, collaborationRequestId, blockedActivationId, originInputSeq, lifecycleEpoch, authorityEpoch, policyRevision}` | `src/store.ts:2027-2045` `assertCollaborationPermission`: 없거나 다르면 `permission_outcome_conflict`, 이어서 decision revision·submissionId·status(delivered/closed)·`agent_question_links`·activation consumed·epoch·policyRevision 비교, 마지막 `accessState` 검사. 진입 `collaboration-admission.ts:39` `permission(outcome)`, `collaboration.ts:98`. MainInputSource 쪽 `collaboration-types.ts` `CollaborationIntent` 중 `{origin:"agent_tool_permission"; outcome}` | CONFIRMED |
| 전송 권한 `tool_policy` | `TransferAuthority` 중 `{kind:"tool_policy"; authorityId; revision; policyRevision; authorityEpoch; scopeDigest; actionTicketId?}` | 타입 `collaboration-types.ts:128`, 분기 `src/store.ts:1223` | CONFIRMED. 294가 이 영수증을 만드는 쪽: GUESS (계획 C10의 files.stage 검사, 계획:600) |
| caller helper `POST /api/agent-tool-client` | 294 계획:254 "사용자 화면은 같은 origin의 `POST /api/agent-tool-client`로 client nonce를 받는다" | 292 트리 `src`, `host`, `test`, 292 계약 문서에서 `agent-tool-client` 검색 0건 | CONFIRMED: 292는 이 경로를 호출하지 않음. 294 단독 경로로 봄: GUESS |
| recipient tool authorizer | 292 계약상 수신자의 파일 쓰기·웹·Aside는 수신자 자신의 grant로 검사 (계획:602). 292 코드는 별도 authorizer 함수를 부르지 않고 위 `gate.access`와 `assertAccess`·`assertTransferAuthority` 훅만 씀 | 292 트리 `src`, `host`에서 `authorizer`, `toolAuthoriz`, `recipientTool` 검색 0건. 관련 기대: interfaces `permissions294.md:53` R14 "294 receiver authority" (conflict), `:57` R17 "294 exact-reader authorizer" (missing-contract) | CONFIRMED (0건과 문서 상태). 294가 엔진 permission-system authorizer로 수신 세션 도구를 검사한다는 계획:340이 연결점: GUESS |
| 시험의 가짜 provider | `access: (_tx, agentId) => ({agentId, lifecycleEpoch:1, accessState:"open", authorityEpoch:epoch, policyRevision:1})` | 292 트리 `test/unit/agent-collaboration-artifacts-boundaries.guards.ts:71` | CONFIRMED. 294 구현은 이 형태와 같은 필드를 반환해야 함 |
| Hub 오류 전달 | `agent_access_blocked`, `authority_epoch_mismatch`를 모델 결과로 돌려줌 | 292 트리 `src/hub.ts:2358-2359` | CONFIRMED |
| 293 쪽 같은 접점 | `recipient_authority_epoch` 열, `authority.accessState==="blocked"`면 `agent_access_blocked` | 작업 트리 아님, 292 트리의 `src/attachments/store.ts:48,88,151-153,339,548`, `types.ts:120` (293 머지본) | CONFIRMED. 294 provider는 293 reader에도 같은 view를 줘야 함 (계획:579) |

## 남은 확인과 위험

- 2번 항목: 런타임 `getAllTools()`로 위 2절의 GUESS 행 (bundle 문자열, MCP 동적 도구, 추가 4종)을 확정해야 합니다.
- 3번 항목: `dispatch-metadata.js`(23행)와 `sandbox-cell.ts`(141행)는 계획 행 범위보다 짧습니다. 내용 재대조가 필요합니다.
- 292가 dev에 들어오기 전에는 4·5·8·11의 협업 부분을 292 브랜치 계약에만 맞춰야 합니다. 292 head가 바뀌면 5절을 다시 대조합니다.
- 이번 세션은 엔진을 실행하지 않았습니다. 모든 엔진 항목은 정적 확인입니다.
