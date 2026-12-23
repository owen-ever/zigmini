# 격리 패치 이식 지도 A (작업 2beb4aee, 노드 pm-iso-a)

- 배정 패치: agent-isolation-t02, t03, t05, t07, t08, t10(senpi 부분), t16(senpi 부분). 7건입니다.
- 쓴 자료: GW/host/omo-check/patches/omo-5.1.79-<이름>.patch, GW/host/omo-check/patches/README.md(441-470행 리비전 15 절), 선행 패치 omo-5.1.79-agent-tool-authority.patch(패치 9), SCRATCH/maps/per-patch.json, SCRATCH/maps/filemap.json, senpi-old(v2026.11.18-3), senpi-188(v2026.12.23-4), SCRATCH/dl/senpi-CHANGELOG-2026.12.23-4.md.
- 방법: hunk 문맥 줄을 토큰으로 맞춰 senpi-old와 senpi-188의 같은 자리를 찾고, 들어 있는 함수를 줄 들여쓰기로 찾았습니다. 함수 범위의 줄 차이를 셌습니다. 모든 대상 줄은 이 세션에서 열어 함수 안인지 확인했습니다(확인됨).
- 표 읽는 법: 설치 파일 열은 `@code-yeongyu/senpi/dist/` 아래 줄인 이름입니다. permission-system, mcp, webfetch, websearch, terminal, relocate-session은 `core/extensions/builtin/` 아래입니다. senpi-codemode 파일은 이미 TS 원본입니다.
- 패치 9 안의 코드: 여러 hunk가 upstream에 없는 우리 코드(패치 9가 넣은 함수)를 고칩니다. 이런 행의 옛·대상 줄은 패치 9가 그 코드를 넣는 자리입니다. 판정은 그 자리와 우리 코드가 쓰는 upstream API의 변화로 정했습니다.
- 패치 판정 규칙: 행 판정 중 가장 무거운 것(새로 써야 함 > 충돌 예상 > 그대로 옮김)입니다. 흡수 후보 행은 따로 셉니다. 어려움 차이는 요약 표의 난이도로 나타냅니다.
- 타입 선언(.d.ts): 배정 패치 7건에는 .d.ts 파일이 없습니다(확인됨).

## agent-isolation-t02

- 목적: 관리 에이전트 세션을 만들 때부터 도구 시작을 모두 막고(pending-deny), 세션 바인딩이 맞는 정책을 설치한 뒤 호스트가 활성화해야 열리게 합니다. 능력 `agent_tool_authority_binding`을 알립니다(README 451행, 패치 주석 "todo 2").
- 패치 판정: 충돌 예상. 세 블록이 upstream 변화와 겹칩니다. 핵심은 세션 항목 읽기 비동기화와 createRuntime 변경입니다.
- 행 수: 그대로 옮김 7, 충돌 예상 3, 흡수 후보 0, 새로 써야 함 0.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| core/agent-session.js | import 묶음(패치 9가 넣은 dispatch.js import 줄에 이름 추가) | senpi-old:packages/coding-agent/src/core/agent-session.ts:16 | senpi-188:packages/coding-agent/src/core/agent-session.ts:16 | import 묶음 위치 같음 | 그대로 옮김 |
| core/agent-session.js | applyAgentToolPolicy 교체, activateAgentToolPolicy 추가(패치 9 블록, _emitAfterToolCallHooks 앞) | senpi-old:packages/coding-agent/src/core/agent-session.ts:2588 | senpi-188:packages/coding-agent/src/core/agent-session.ts:2960 | 삽입 지점 함수는 비밀 가림 4줄만 바뀜. 단 패치 9의 _findAgentToolEntry가 쓰는 getEntries()가 Promise로 바뀜 | 충돌 예상 |
| core/agent-session.js | _checkAgentToolStart 보류 기록 data에 identity 추가(패치 9 블록) | senpi-old:packages/coding-agent/src/core/agent-session.ts:2588 | senpi-188:packages/coding-agent/src/core/agent-session.ts:2960 | 우리 코드 안의 한 줄. appendCustomEntry는 동기 그대로 | 그대로 옮김 |
| permission-system/dispatch.js | 관리 세션 함수 묶음(managedAgentAuthority 등 12개, 패치 9 블록 앞) | senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:42 | senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45 | authorizers 선언과 주변 같음(파일 +28/-2) | 그대로 옮김 |
| permission-system/dispatch.js | createPolicyPermissionAuthority revision 하한 0(패치 9 코드) | senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:42 | senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45 | 우리 코드, upstream 무관 | 그대로 옮김 |
| modes/rpc/connection-handler.js | handleCommand > get_protocol_info 능력 목록 | senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:1395 | senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:1509 | 목록에 능력 6개 이상 추가, retryFallback 줄 모양 바뀜 | 충돌 예상 |
| modes/rpc/connection-handler.js | handleCommand > case zgw.agent_tool_policy(패치 9 case 묶음, set_label 앞) | senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:1978 | senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:2138 | set_label 사례 같음 | 그대로 옮김 |
| modes/rpc/host-capabilities.js | multiSessionHostCapabilities 능력 목록 | senpi-old:packages/coding-agent/src/modes/rpc/host-capabilities.ts:206 | senpi-188:packages/coding-agent/src/modes/rpc/host-capabilities.ts:281 | 앞에 persona 능력들이 늘었으나 넣을 자리 앞뒤 줄 같음 | 그대로 옮김 |
| main.js | import 묶음 | senpi-old:packages/coding-agent/src/main.ts:108 | senpi-188:packages/coding-agent/src/main.ts:114 | 같은 import 줄 있음 | 그대로 옮김 |
| main.js | createCliRuntimeFactory > createRuntime 시작부 | senpi-old:packages/coding-agent/src/main.ts:1108 | senpi-188:packages/coding-agent/src/main.ts:1117 | durable persona 해석이 앞에 생기고 launchProfile 이름이 requestedProfile로 바뀜. getEntries()가 Promise | 충돌 예상 |

옮길 때 주의

- 먼저 패치 9(agent-tool-authority)를 대상 소스에 옮겨야 합니다. 이 패치의 agent-session·dispatch·connection-handler 블록은 모두 패치 9가 넣은 코드를 고칩니다(확인됨: 문맥 줄이 패치 9의 + 줄과 같음).
- 대상에서 `SessionManager.getEntries()`와 `getEntry()`가 Promise를 돌려줍니다(senpi-188:packages/coding-agent/src/core/session-manager.ts:3321, 3589, CHANGELOG 2498행, 2026.11.29-2). `_findAgentToolEntry`와 main.js의 `managedAgentAuthority(..., sessionManager.getEntries())`는 await로 바꿔야 합니다. 동기 fence(`checkExternalToolStart`)에서는 항목을 읽지 말아야 합니다.
- upstream `open_session.persona`가 세션 파일에 기록되고 모든 재열기에 유지됩니다(senpi-188:packages/coding-agent/src/main.ts:1112 `durableSessionPersona`, CHANGELOG 2189행). "재열기에도 관리 세션 유지" 부분은 겹칩니다. 그러나 설치 후 활성화 울타리와 호출별 보류는 upstream에 없습니다(확인됨: `applyAgentToolPolicy`, `requestExternalToolStart`는 senpi-188 소스에 0건). 흡수로 보지 않습니다.
- createRuntime의 `launchProfile`이 대상에서 `requestedProfile`을 해석한 값입니다. 관리 표시는 해석 뒤의 `launchProfile.sessionContext`를 읽어야 합니다.
- 증명할 시험: 기존 `test/unit/agent-isolation-t02.guards.ts`와 설치 프로그램의 바인딩 능력 탐침(README 459-463행)이 새 엔진에서 통과해야 합니다.

## agent-isolation-t03

- 목적: 보류된 도구 호출을 같은 호출 id로 다른 입력이나 다른 메시지에서 재사용하지 못하게 하고, 실행·재개 때 호스트가 승인한 바인딩과 비교합니다. `zgw.agent_tool_inspect`를 더합니다(README 445행 묶음, 패치 주석 "todo 3").
- 패치 판정: 충돌 예상. agent-session 블록 넷이 모두 패치 9 코드 안에 있고, 그 코드가 쓰는 항목 읽기와 실행 경로가 대상에서 바뀝니다.
- 행 수: 그대로 옮김 2, 충돌 예상 4, 흡수 후보 0, 새로 써야 함 0.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| core/agent-session.js | _checkAgentToolStart 재사용 호출 거부(패치 9 블록) | senpi-old:packages/coding-agent/src/core/agent-session.ts:2588 | senpi-188:packages/coding-agent/src/core/agent-session.ts:2960 | 우리 코드. 새 _agentToolOrigin이 getEntry()를 쓰는데 대상에서 Promise | 충돌 예상 |
| core/agent-session.js | _agentToolOrigin, _agentToolBinding, _agentToolBindingMismatch, inspectAgentToolOperation 추가(_findAgentToolEntry 뒤) | senpi-old:packages/coding-agent/src/core/agent-session.ts:2588 | senpi-188:packages/coding-agent/src/core/agent-session.ts:2960 | 항목 읽기(getEntries, getEntry)가 모두 비동기로 바뀜 | 충돌 예상 |
| core/agent-session.js | executeAgentToolOperation 바인딩 검사(패치 9 블록) | senpi-old:packages/coding-agent/src/core/agent-session.ts:2588 | senpi-188:packages/coding-agent/src/core/agent-session.ts:2960 | 패치 9의 실행 경로 executeTool이 대상에서 _runSessionTool로 나뉨 | 충돌 예상 |
| core/agent-session.js | acceptAgentToolContinuation 의도 기록 방식 변경(패치 9 블록) | senpi-old:packages/coding-agent/src/core/agent-session.ts:2588 | senpi-188:packages/coding-agent/src/core/agent-session.ts:2960 | _findAgentToolEntry 비동기화 영향 | 충돌 예상 |
| modes/rpc/connection-handler.js | handleCommand > case zgw.agent_tool_inspect 추가, agent_tool_execute에 expect 전달 | senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:1978 | senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:2138 | 패치 9 case 삽입 지점 같음 | 그대로 옮김 |
| modes/rpc/connection-handler.js | handleCommand > case zgw.agent_tool_resume 접수 기록 | senpi-old:packages/coding-agent/src/modes/rpc/connection-handler.ts:1978 | senpi-188:packages/coding-agent/src/modes/rpc/connection-handler.ts:2138 | ClientAdmissions.record와 handleClientInput 시그니처 그대로 | 그대로 옮김 |

옮길 때 주의

- 순서: 패치 9 → t02 → t03. t03 문맥에 t02가 넣은 `identity` 줄이 있습니다(확인됨: t03 첫 hunk 문맥).
- `_agentToolOrigin`은 부모 항목을 따라 걷습니다. 대상의 `getEntry()`가 Promise이므로 async 걷기로 다시 써야 합니다. 대상의 새 `entries()` 스트림도 후보입니다(CHANGELOG 2498행).
- 패치 9가 고친 `executeTool`이 대상에서 `_runSessionTool`로 옮겨졌습니다(senpi-188:packages/coding-agent/src/core/agent-session.ts:6607). `executeAgentToolOperation`의 실행 경로는 이 함수 기준으로 맞춰야 합니다.
- `ClientAdmissions.record`(senpi-188:packages/coding-agent/src/modes/rpc/client-admissions.ts:181)와 `handleClientInput` 시그니처(senpi-188:packages/coding-agent/src/modes/rpc/client-input-handler.ts:43)는 같습니다. 다만 client-admissions.ts는 110줄이 바뀌었으니 중복 접수 응답 모양을 시험으로 확인해야 합니다.
- 증명할 시험: `test/unit/agent-isolation-t03.*`와 계약 `agent-tool-resume`.

## agent-isolation-t05

- 목적: 관리 에이전트 세션은 게이트웨이가 적용한 스킬 목록(이름·경로·digest)만 쓰고, 묶인 바이트가 바뀌면 스킬 확장과 스킬 MCP 발견을 거부합니다(README 445행 묶음, 패치 주석 "todo 5").
- 패치 판정: 충돌 예상. 열 묶음 중 아홉은 그대로이고 onBeforeAgentStart 하나만 주변이 바뀌었습니다.
- 행 수: 그대로 옮김 9, 충돌 예상 1, 흡수 후보 0, 새로 써야 함 0.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| core/skill-access.js | 파일 끝: SKILL_BINDING_EVENT, skillBindingOf, boundSkill, skillTextDigest, SkillBindingError 추가 | senpi-old:packages/coding-agent/src/core/skill-access.ts:221 | senpi-188:packages/coding-agent/src/core/skill-access.ts:253 | 파일 끝 함수 뒤. 같은 이름 없음(파일 +47/-15는 다른 곳) | 그대로 옮김 |
| mcp/skills.js | parseSkillMcpDeclarations에 binding 인자, import | senpi-old:packages/coding-agent/src/core/extensions/builtin/mcp/skills.ts:61 | senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/skills.ts:61 | 파일 변화 없음 | 그대로 옮김 |
| mcp/skills.js | readBoundSkillServers 추가(unwrapServerMap 앞) | senpi-old:packages/coding-agent/src/core/extensions/builtin/mcp/skills.ts:169 | senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/skills.ts:169 | 파일 변화 없음 | 그대로 옮김 |
| mcp/index.js | import 묶음 | senpi-old:packages/coding-agent/src/core/extensions/builtin/mcp/index.ts:21 | senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/index.ts:23 | import 몇 줄 추가, wrap import 같음 | 그대로 옮김 |
| mcp/index.js | createMcpExtension > 스킬 바인딩 구독, disposeControlInventory 이름 교체 | senpi-old:packages/coding-agent/src/core/extensions/builtin/mcp/index.ts:36 | senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/index.ts:38 | 같은 줄, 해제 호출 3곳 그대로 | 그대로 옮김 |
| mcp/index.js | createMcpExtension > onBeforeAgentStart 스킬 목록 거르기 | senpi-old:packages/coding-agent/src/core/extensions/builtin/mcp/index.ts:147 | senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/index.ts:153 | 바로 앞에 noteMcpTurnStart, 뒤 경고 처리에 미신뢰 스킬 안내 추가 | 충돌 예상 |
| mcp/skill-reveal.js | createMcpSkillReveal > startTurn에 binding 전달(타입 18행 포함) | senpi-old:packages/coding-agent/src/core/extensions/builtin/mcp/skill-reveal.ts:47 | senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/skill-reveal.ts:47 | 파일 변화 없음 | 그대로 옮김 |
| core/agent-session.js | import 묶음(skill-access) | senpi-old:packages/coding-agent/src/core/agent-session.ts:460 | senpi-188:packages/coding-agent/src/core/agent-session.ts:533 | 같은 import 줄 | 그대로 옮김 |
| core/agent-session.js | _expandSkillTokens 바인딩 검사 4곳 | senpi-old:packages/coding-agent/src/core/agent-session.ts:7025 | senpi-188:packages/coding-agent/src/core/agent-session.ts:8127 | 오류 필드 한 줄만 바뀜 | 그대로 옮김 |
| core/agent-session.js | _buildRuntime 이벤트 버스 구독 | senpi-old:packages/coding-agent/src/core/agent-session.ts:12932 | senpi-188:packages/coding-agent/src/core/agent-session.ts:15219 | 넣을 자리 앞뒤 줄 같음 | 그대로 옮김 |

옮길 때 주의

- 이 패치는 패치 9에 기대지 않습니다. skills.ts와 skill-reveal.ts는 old와 대상 사이 변화가 없습니다(maps/filemap.json `old188` [0,0], 확인됨).
- upstream persona의 `skills` grant는 grant가 없으면 스킬 전체를 숨깁니다(CHANGELOG 2199행). 스킬별 digest 묶기는 없습니다. 흡수가 아닙니다.
- onBeforeAgentStart의 경고 처리에 미신뢰 프로젝트 스킬 안내가 붙었습니다(UNTRUSTED_SKILL_SERVER_REFUSAL_PREFIX). 바인딩으로 거른 스킬 목록이 이 경로를 그대로 지나가는지 확인해야 합니다.
- 증명할 시험: `test/unit/agent-isolation-t05.guards.ts`와 QA-T05-A(MCP 발견) 사례.

## agent-isolation-t07

- 목적: 관리 에이전트의 shell, monitor, RPC bash를 게이트웨이가 등록한 제한 실행기(격리 루트, 고정 환경)에서만 돌리고, eval은 QuickJS isolate와 기본 한도 안에서만 돌립니다(README 445행 묶음, 패치 주석 "todo 7").
- 패치 판정: 충돌 예상. 터미널 spawn 경로와 eval 요청 파싱이 대상에서 바뀌어 여섯 묶음을 의미로 맞춰야 합니다.
- 행 수: 그대로 옮김 10, 충돌 예상 6, 흡수 후보 0, 새로 써야 함 0.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| permission-system/dispatch.js | 제한 실행 레지스트리 restrictedExecutor, prepareRestrictedLaunch(패치 9 블록) | senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:42 | senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45 | 우리 코드 | 그대로 옮김 |
| core/tools/bash.js | import 묶음 | senpi-old:packages/coding-agent/src/core/tools/bash.ts:15 | senpi-188:packages/coding-agent/src/core/tools/bash.ts:15 | 같은 줄 | 그대로 옮김 |
| core/tools/bash.js | restrictedShellOperations 추가(createLocalBashOperations 뒤) | senpi-old:packages/coding-agent/src/core/tools/bash.ts:79 | senpi-188:packages/coding-agent/src/core/tools/bash.ts:80 | createLocalBashOperations가 기계별 Windows 경로 변환을 붙이도록 커짐 | 충돌 예상 |
| core/tools/bash.js | createShellToolDefinition coreOptions 분리 | senpi-old:packages/coding-agent/src/core/tools/bash.ts:156 | senpi-188:packages/coding-agent/src/core/tools/bash.ts:169 | 함수 변화 없음 | 그대로 옮김 |
| core/agent-session.js | import 묶음(bash-executor 뒤) | senpi-old:packages/coding-agent/src/core/agent-session.ts:117 | senpi-188:packages/coding-agent/src/core/agent-session.ts:125 | 같은 줄 | 그대로 옮김 |
| core/agent-session.js | executeBash 제한 실행 연산 선택 | senpi-old:packages/coding-agent/src/core/agent-session.ts:14055 | senpi-188:packages/coding-agent/src/core/agent-session.ts:16442 | 같은 executeBashWithOperations 호출에 sessionId 인자가 붙음 | 충돌 예상 |
| terminal/tools/spawn.js | import 묶음 | senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/tools/spawn.ts:2 | senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/tools/spawn.ts:6 | import 4줄 추가 | 그대로 옮김 |
| terminal/tools/spawn.js | spawnCommandSession 첫머리 제한 실행 분기 | senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/tools/spawn.ts:25 | senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/tools/spawn.ts:41 | commandForShell, launchBarrier go-line, 기록 대기 방식으로 본문이 바뀜 | 충돌 예상 |
| terminal/tools/spawn.js | spawnRestrictedSession 추가(describeExit 앞) | senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/tools/spawn.ts:72 | senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/tools/spawn.ts:103 | manager.create 호출 방식이 위 함수에서 바뀜. 제한 경로가 같은 옵션을 맞춰야 함 | 충돌 예상 |
| terminal/tools/bash.js | runForeground spawn 인자(kind, signal)와 release 대기 | senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/tools/bash.ts:311 | senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/tools/bash.ts:318 | 같은 함수의 중단 처리가 killTree로 바뀜 | 충돌 예상 |
| terminal/tools/bash.js | runBackground spawn 인자 kind | senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/tools/bash.ts:464 | senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/tools/bash.ts:469 | 함수 변화 없음 | 그대로 옮김 |
| terminal/tools/monitor.js | createMonitor spawn 인자 kind | senpi-old:packages/coding-agent/src/core/extensions/builtin/terminal/tools/monitor.ts:85 | senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/tools/monitor.ts:75 | 함수 변화 없음 | 그대로 옮김 |
| senpi-codemode/src/tool/eval-tool.ts | enforceAgentIsolation isolate:false 거부, agentSandboxLimits 추가(패치 9 블록, RunArgs 뒤) | senpi-old:packages/senpi-codemode/src/tool/eval-tool.ts:42 | senpi-188:packages/senpi-codemode/src/tool/eval-tool.ts:43 | RunArgs 줄 같음 | 그대로 옮김 |
| senpi-codemode/src/tool/eval-tool.ts | createEvalTool > execute에서 params 전달 | senpi-old:packages/senpi-codemode/src/tool/eval-tool.ts:89 | senpi-188:packages/senpi-codemode/src/tool/eval-tool.ts:93 | 같은 줄 parseEvalRequest에 startedLanguages가 붙음 | 충돌 예상 |
| senpi-codemode/src/tool/run-eval-cell.ts | import 묶음 | senpi-old:packages/senpi-codemode/src/tool/run-eval-cell.ts:15 | senpi-188:packages/senpi-codemode/src/tool/run-eval-cell.ts:15 | 같은 줄 | 그대로 옮김 |
| senpi-codemode/src/tool/run-eval-cell.ts | executeCell > isolated 실행기 sandbox 한도 | senpi-old:packages/senpi-codemode/src/tool/run-eval-cell.ts:289 | senpi-188:packages/senpi-codemode/src/tool/run-eval-cell.ts:318 | 함수는 커졌으나 isolated 블록 줄 같음 | 그대로 옮김 |

옮길 때 주의

- 순서: 패치 9 다음입니다. eval-tool.ts의 `enforceAgentIsolation`과 dispatch.js 블록은 패치 9가 넣은 코드입니다.
- `spawnCommandSession`이 대상에서 `commandForShell`, `launchBarrier` go-line, 세션 spawn 기록 대기를 씁니다(senpi-188:packages/coding-agent/src/core/extensions/builtin/terminal/tools/spawn.ts:46-60). 제한 경로가 이 기록과 장벽을 건너뛰어도 되는지 정해야 합니다.
- core/tools/bash.ts의 `createLocalBashOperations`가 기계별 경로 변환을 붙입니다(senpi-188:packages/coding-agent/src/core/tools/bash.ts:80-94). 제한 연산도 같은 모양을 돌려줘야 합니다.
- eval `execute`의 `parseEvalRequest`가 `startedLanguages`를 받습니다(senpi-188:packages/senpi-codemode/src/tool/eval-tool.ts:95). `enforceAgentIsolation(..., params)` 호출을 새 줄에 맞춰야 합니다.
- 증명할 시험: `test/unit/agent-isolation-t07.*`, 계약 `agent-isolation-chain`.

## agent-isolation-t08

- 목적: 관리 에이전트의 webfetch, web_search, MCP 자원 도구가 grant가 허락한 대상에만 닿게 합니다. 홉마다 주소를 확인하는 네트워크 울타리를 둡니다(README 437·445행, 패치 주석 "todo 8").
- 패치 판정: 충돌 예상. MCP 자원 도구가 함수로 나뉘고 새 템플릿 도구가 생겼으며, webfetch·websearch execute 본문이 바뀌었습니다.
- 행 수: 그대로 옮김 11, 충돌 예상 5, 흡수 후보 0, 새로 써야 함 0.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| permission-system/dispatch.js | checkExternalToolResource, agentToolGuard, agentResourceAllowed, resourceDecision 등 추가(패치 9 블록) | senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:42 | senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45 | 우리 코드 | 그대로 옮김 |
| permission-system/dispatch.js | createPolicyPermissionAuthority grants.resources 검사와 checkResource(패치 9 코드) | senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:42 | senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45 | 우리 코드 | 그대로 옮김 |
| webfetch/webfetch/fetcher.js | import 묶음(node:dns, http, https, net) | senpi-old:packages/coding-agent/src/core/extensions/builtin/webfetch/webfetch/fetcher.ts:2 | senpi-188:packages/coding-agent/src/core/extensions/builtin/webfetch/webfetch/fetcher.ts:3 | undici 정적 import가 loadUndici 지연 적재로 바뀜 | 충돌 예상 |
| webfetch/webfetch/fetcher.js | fetchUrl 전송 함수 선택(agent) | senpi-old:packages/coding-agent/src/core/extensions/builtin/webfetch/webfetch/fetcher.ts:63 | senpi-188:packages/coding-agent/src/core/extensions/builtin/webfetch/webfetch/fetcher.ts:63 | 함수 변화 없음 | 그대로 옮김 |
| webfetch/webfetch/fetcher.js | 네트워크 울타리 함수 묶음 추가(parseContentLength 뒤) | senpi-old:packages/coding-agent/src/core/extensions/builtin/webfetch/webfetch/fetcher.ts:252 | senpi-188:packages/coding-agent/src/core/extensions/builtin/webfetch/webfetch/fetcher.ts:253 | 넣을 자리 같음. requestUrl에만 loadUndici 한 줄 | 그대로 옮김 |
| webfetch/webfetch/tool.js | import와 상수(SIGNED_IN_BUDGET_SHARE 뒤) | senpi-old:packages/coding-agent/src/core/extensions/builtin/webfetch/webfetch/tool.ts:25 | senpi-188:packages/coding-agent/src/core/extensions/builtin/webfetch/webfetch/tool.ts:26 | 같은 줄 | 그대로 옮김 |
| webfetch/webfetch/tool.js | createWebfetchTool > execute 브라우저 경로 끄기와 agent 전달 | senpi-old:packages/coding-agent/src/core/extensions/builtin/webfetch/webfetch/tool.ts:155 | senpi-188:packages/coding-agent/src/core/extensions/builtin/webfetch/webfetch/tool.ts:156 | 정적 변환 convertHtml, 거부 응답은 브라우저를 열지 않음 등 +16/-2 | 충돌 예상 |
| websearch/websearch/search.js | import AsyncLocalStorage | senpi-old:packages/coding-agent/src/core/extensions/builtin/websearch/websearch/search.ts:1 | senpi-188:packages/coding-agent/src/core/extensions/builtin/websearch/websearch/search.ts:1 | 같은 줄 | 그대로 옮김 |
| websearch/websearch/search.js | searchSend 추가, performProviderSearch fetch를 send로 | senpi-old:packages/coding-agent/src/core/extensions/builtin/websearch/websearch/search.ts:247 | senpi-188:packages/coding-agent/src/core/extensions/builtin/websearch/websearch/search.ts:246 | 함수 변화 없음 | 그대로 옮김 |
| websearch/websearch/tool.js | import 묶음 | senpi-old:packages/coding-agent/src/core/extensions/builtin/websearch/websearch/tool.ts:12 | senpi-188:packages/coding-agent/src/core/extensions/builtin/websearch/websearch/tool.ts:16 | import 줄 추가, search import 같음 | 그대로 옮김 |
| websearch/websearch/tool.js | createWebSearchTool > execute 권한 재확인과 searchSend.run | senpi-old:packages/coding-agent/src/core/extensions/builtin/websearch/websearch/tool.ts:179 | senpi-188:packages/coding-agent/src/core/extensions/builtin/websearch/websearch/tool.ts:197 | getConfig(ctx), keyless admission, 결과 문구 안내 추가 | 충돌 예상 |
| mcp/resources.js | import 묶음 | senpi-old:packages/coding-agent/src/core/extensions/builtin/mcp/resources.ts:28 | senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/resources.ts:32 | 같은 줄 | 그대로 옮김 |
| mcp/resources.js | mcp_list_resources execute 서버 거르기 | senpi-old:packages/coding-agent/src/core/extensions/builtin/mcp/resources.ts:124 | senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/resources.ts:222 | createMcpResourceTools에서 listResourcesTool로 분리, noteMcpListAccess 추가 | 충돌 예상 |
| mcp/resources.js | mcp_read_resource execute 서버 거부 | senpi-old:packages/coding-agent/src/core/extensions/builtin/mcp/resources.ts:152 | senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/resources.ts:256 | readResourceTool로 분리. 새 템플릿 도구가 생김 | 충돌 예상 |
| mcp/resources.js | expandMcpResourceMentions ctx 인자와 readable 거르기 | senpi-old:packages/coding-agent/src/core/extensions/builtin/mcp/resources.ts:189 | senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/resources.ts:293 | replace 호출 모양만 바뀜 | 그대로 옮김 |
| mcp/index.js | createMcpExtension > 입력 변환에서 ctx 전달 | senpi-old:packages/coding-agent/src/core/extensions/builtin/mcp/index.ts:69 | senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/index.ts:70 | 같은 줄 | 그대로 옮김 |

옮길 때 주의

- 순서: 패치 9 다음, t02 다음입니다. dispatch.js 블록은 패치 9의 `createPolicyPermissionAuthority`와 그 주변을 고칩니다.
- 대상에 새 MCP 도구 `createMcpResourceTemplatesTool`이 있습니다(senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/resources.ts:210). 이 패치는 list와 read만 막으므로 템플릿 도구도 grant 검사에 넣어야 합니다. 빠지면 격리 구멍입니다(추정: 템플릿 도구 본문은 아직 읽지 않음).
- fetcher.ts가 undici를 `loadUndici()`로 늦게 읽습니다(senpi-188:packages/coding-agent/src/core/extensions/builtin/webfetch/webfetch/fetcher.ts:3, 130). 울타리 경로는 node:http를 쓰므로 영향이 작습니다.
- websearch execute가 `getConfig(ctx)`와 `sharedKeylessAdmission`을 씁니다. `searchSend.run`으로 감싸는 범위가 새 admission 대기까지 덮는지 확인해야 합니다.
- 파일 끝 `sourceMappingURL` 줄바꿈만 바꾸는 hunk 4개(dispatch, fetcher, resources, mcp/index)는 JS 전용이라 TS에 옮길 것이 없습니다(확인됨: 패치 151, 431, 649, 667행).

## agent-isolation-t10

- 목적: 관리 에이전트의 MCP 경유 코드 도구(_ast_grep)를 제한 실행으로 보내고, 경로 grant를 접두 일치로 보며, 활성 도구 집합을 게이트웨이가 정한 목록으로 고정합니다(README 445·458행, 패치 주석 "todo 10"). omo-ai 파일 3개(omo.js, lsp-daemon cli.js, ast-grep-mcp cli.js)는 이 보고서 범위가 아닙니다.
- 패치 판정: 충돌 예상. senpi 부분 여섯 묶음 중 하나는 대상이 이미 비슷한 상한을 두고, 하나는 호출 감싸기가 바뀌었습니다.
- 행 수: 그대로 옮김 4, 충돌 예상 1, 흡수 후보 1, 새로 써야 함 0.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| mcp/expose/call.js | import 묶음 | senpi-old:packages/coding-agent/src/core/extensions/builtin/mcp/expose/call.ts:11 | senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/expose/call.ts:17 | import 줄 추가, tool-client 줄 같음 | 그대로 옮김 |
| mcp/expose/call.js | withMcpSessionExpiryRetry _ast_grep 제한 실행 경로 | senpi-old:packages/coding-agent/src/core/extensions/builtin/mcp/expose/call.ts:53 | senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/expose/call.ts:63 | 바로 뒤 호출이 trackMcpRequest와 진행 시간 연장으로 감싸짐 | 충돌 예상 |
| permission-system/dispatch.js | import node:path | senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:1 | senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:1 | 같은 줄 | 그대로 옮김 |
| permission-system/dispatch.js | resourceDecision path: 접두 일치(t08 코드, 패치 9 블록) | senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:42 | senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:45 | 우리 코드 | 그대로 옮김 |
| core/agent-session.js | setActiveToolsByName 에이전트 활성 도구 고정 | senpi-old:packages/coding-agent/src/core/agent-session.ts:5698 | senpi-188:packages/coding-agent/src/core/agent-session.ts:6757 | 대상이 withinToolCeiling으로 모든 활성화를 세션 상한(persona tools)으로 거름 | 흡수 후보 |
| permission-system/dispatch-metadata.js | getDispatchIdentity 전역 조회 등록 | senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch-metadata.ts:14 | senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch-metadata.ts:14 | 함수 같음 | 그대로 옮김 |

옮길 때 주의

- 순서: t08 다음입니다. dispatch.js의 `resourceDecision`은 t08이 넣은 함수입니다(확인됨: t08 패치 124행 문맥).
- 흡수 후보 근거: 대상 `setActiveToolsByName`이 모든 활성화를 `withinToolCeiling(requested, _allowedToolNames, _excludedToolNames)`로 거릅니다(senpi-188:packages/coding-agent/src/core/agent-session.ts:6757, senpi-188:packages/coding-agent/src/core/runtime/active-tools.ts:161). 상한은 `--tools`와 persona `tools`에서 옵니다. 게이트웨이가 에이전트 세션을 `open_session.persona.tools`로 열면 같은 일을 합니다. 차이: 우리 hunk는 게이트웨이가 바꾸는 목록을 매번 읽고, upstream 상한은 열 때 정해집니다. 시험으로 증명할 때까지 후보입니다.
- call.ts의 바로 뒤 호출이 `trackMcpRequest`와 진행 시 시간 연장으로 감싸졌습니다(senpi-188:packages/coding-agent/src/core/extensions/builtin/mcp/expose/call.ts:63 이후). 제한 경로도 같은 추적을 쓸지 정해야 합니다.
- 증명할 시험: `test/unit/agent-isolation-t10.*`, omo-ai 쪽은 다른 보고서와 함께 봐야 합니다.

## agent-isolation-t16

- 목적: 관리 에이전트의 스레드 도구는 자기 스레드만 다루고, 세션 이동은 grant가 이름 붙인 목적지로만 하게 합니다(README 445·458행, 패치 주석 "todo 16"). omo-ai 파일 3개(omo.js, omo-thread-client.js, gateway-store-worker.mjs)는 이 보고서 범위가 아닙니다.
- 패치 판정: 그대로 옮김. senpi 부분 네 묶음 모두 대상 함수가 같습니다.
- 행 수: 그대로 옮김 4, 충돌 예상 0, 흡수 후보 0, 새로 써야 함 0.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| permission-system/dispatch.js | 파일 끝: 스레드·이동 함수 묶음(agentThreadRefusal, agentRelocationAllowed 등) | senpi-old:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:173 | senpi-188:packages/coding-agent/src/core/extensions/builtin/permission-system/dispatch.ts:199 | 파일 끝 함수 같음 | 그대로 옮김 |
| relocate-session/index.js | import 묶음 | senpi-old:packages/coding-agent/src/core/extensions/builtin/relocate-session/index.ts:2 | senpi-188:packages/coding-agent/src/core/extensions/builtin/relocate-session/index.ts:2 | 같은 줄 | 그대로 옮김 |
| relocate-session/index.js | relocateSessionExtension > list_relocation_targets execute 대상 거르기 | senpi-old:packages/coding-agent/src/core/extensions/builtin/relocate-session/index.ts:81 | senpi-188:packages/coding-agent/src/core/extensions/builtin/relocate-session/index.ts:81 | 함수 변화 없음 | 그대로 옮김 |
| relocate-session/index.js | relocateSessionExtension > relocate_session execute 거부 | senpi-old:packages/coding-agent/src/core/extensions/builtin/relocate-session/index.ts:102 | senpi-188:packages/coding-agent/src/core/extensions/builtin/relocate-session/index.ts:102 | 함수 변화 없음 | 그대로 옮김 |

옮길 때 주의

- dispatch.js 블록은 파일 끝에 붙습니다. 설치 JS에서는 t08, t14, t17 등이 먼저 붙인 코드 뒤입니다(확인됨: 문맥 출처가 t08). TS에서도 앞 격리 패치를 먼저 옮긴 뒤 끝에 붙이면 됩니다.
- relocate-session/index.ts는 old와 대상의 두 execute가 같습니다(확인됨: 비교 결과 차이 0줄).
- 스레드 소유 판단에 쓰는 thread_creations 목록은 omo-ai 쪽이 넘깁니다. senpi 부분만 옮기면 동작을 증명할 수 없습니다.

## 요약 표

| 패치 | 설치 파일 수 | 블록 묶음 수 | 그대로 옮김 | 충돌 예상 | 흡수 후보 | 새로 써야 함 | 난이도(하/중/상) | 한 줄 이유 |
|---|---|---|---|---|---|---|---|---|
| agent-isolation-t02 | 5 | 10 | 7 | 3 | 0 | 0 | 중 | 패치 9 위에 얹고 항목 읽기 비동기화와 createRuntime 변경을 맞춰야 합니다. |
| agent-isolation-t03 | 2 | 6 | 2 | 4 | 0 | 0 | 상 | 모든 agent-session 변경이 비동기화된 항목 읽기와 나뉜 실행 경로 위에 있습니다. |
| agent-isolation-t05 | 5 | 10 | 9 | 1 | 0 | 0 | 하 | 거의 그대로이고 onBeforeAgentStart 한 곳만 맞춥니다. |
| agent-isolation-t07 | 8 | 16 | 10 | 6 | 0 | 0 | 상 | terminal spawn과 eval 요청 경로가 바뀌어 제한 실행 경로를 새 장벽과 맞춰야 합니다. |
| agent-isolation-t08 | 7 | 16 | 11 | 5 | 0 | 0 | 중 | MCP 자원 도구 분리와 새 템플릿 도구를 울타리에 넣어야 합니다. |
| agent-isolation-t10 | 4 | 6 | 4 | 1 | 1 | 0 | 하 | senpi 부분은 작고, 활성 도구 고정은 upstream 상한으로 바꿀 후보입니다. |
| agent-isolation-t16 | 2 | 4 | 4 | 0 | 0 | 0 | 하 | senpi 부분은 대상 함수가 같습니다. |
| 합계 | 33 | 68 | 47 | 20 | 1 | 0 | | t10·t16은 senpi 파일만 셌습니다. |

공통 발견

- 대상 senpi는 `SessionManager` 본문 읽기(getEntries, getEntry, getBranch 등)를 Promise로 바꿨습니다(CHANGELOG 2498행, senpi-188:packages/coding-agent/src/core/session-manager.ts:3321, 3589, 확인됨). 패치 9와 t02, t03의 동기 항목 읽기는 모두 다시 맞춰야 합니다. 이것이 이 묶음에서 가장 큰 이식 위험입니다.
- upstream `open_session.persona`(tools, excludeTools, grants, 재열기 유지)가 우리 격리와 일부 겹칩니다(CHANGELOG 2189, 2199, 2605행). 호출별 보류, 설치·활성화 울타리, 자원 grant, 제한 실행은 upstream에 없습니다(확인됨: 해당 이름 senpi-188 소스 0건). 흡수 후보는 t10의 활성 도구 상한 한 곳뿐입니다.
- 모든 배정 패치는 패치 9(agent-tool-authority)를 먼저 옮겨야 합니다. 권장 순서: 패치 9 → t02 → t03 → t05 → t07 → t08 → t10 → t16(README 445행 후보 순서와 같음).
