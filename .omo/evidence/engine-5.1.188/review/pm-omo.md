# omo-ai 패치 블록과 OMO 5.1.188 소스 대응

- 옛 소스는 `omo-old`(v5.1.79), 대상은 `omo-188`(v5.1.188)입니다. 표의 줄은 이번 세션에서 직접 열어 확인했습니다(확인됨).
- 패치 17개, 블록 120개입니다. 같은 소스에서 나온 번들 여러 개의 블록은 한 행에 모으고 블록 수를 적었습니다. 소스를 못 찾은 블록은 없습니다.
- 판정은 블록이 붙는 문장이나 바로 둘러싼 부분을 기준으로 했습니다. 빌드와 시험은 하지 않았습니다. 흡수 후보는 우리 시험이 패치 없이 통과해야 확정됩니다.

## 설치 파일과 소스

| 설치 파일 | 만드는 스크립트 | 주 소스 폴더(omo-188) | 고치는 패치 |
|---|---|---|---|
| `plugin/extensions/omo.js` | `packages/omo-senpi/plugin/scripts/build-extension.mjs` | 진입 파일 `src/extension/bundled-index.ts`. 주 소스 `packages/omo-senpi/src`, `packages/memory-core/src` | memory-receipts, init-deep-advisor, git-master-original, agent-isolation-t10, agent-isolation-t11, agent-isolation-t16, category-models |
| `plugin/extensions/omo-task.js` | `packages/omo-senpi/plugin/scripts/build-extension.mjs` | 진입 파일 `src/extension/omo-task.ts`. 주 소스 `packages/senpi-task/src`, `packages/omo-senpi/src/components/task` | review-policy, git-master-original, agent-isolation-t14, agent-isolation-t15, agent-isolation-t18, agent-isolation-t19, detached-child-answer, category-models, table-model-missing, run-resume-repeat |
| `plugin/extensions/omo-thread-client.js` | `packages/omo-senpi/plugin/scripts/build-extension.mjs` | 진입 파일 `src/components/thread/client-runtime.ts`. 주 소스 `packages/omo-senpi/src/components/thread` | agent-isolation-t16 |
| `plugin/extensions/gateway-store-worker.mjs` | `packages/omo-senpi/plugin/scripts/build-extension.mjs` | 진입 파일 `src/components/thread/gateway/store-worker.ts`. 주 소스는 같은 폴더 | agent-isolation-t16 |
| `plugin/extensions/omo-memory-palace.js` | `packages/omo-senpi/plugin/scripts/build-extension.mjs` | 진입 파일 `src/components/memory/palace/runtime.ts`. 모델 표는 `packages/senpi-task/src/category` | category-models |
| `plugin/runtime/lsp-daemon/dist/cli.js` | `packages/lsp-daemon/scripts/build.mjs`, 이어서 `packages/omo-senpi/plugin/scripts/stage-lsp-daemon-runtime.mjs` | `packages/lsp-daemon/src`, `packages/lsp-core/src` | agent-isolation-t10 |
| `plugin/runtime/ast-grep-mcp/cli.js` | `packages/ast-grep-mcp/package.json`의 build, 이어서 `packages/omo-senpi/plugin/scripts/stage-ast-grep-mcp-runtime.mjs` | `packages/ast-grep-mcp/src` | agent-isolation-t10 |
| `plugin/runtime/category-coverage/index.js` | `script/build-omo-native.ts` | 진입 파일 `packages/omo-native/category-coverage-entry.ts`. 모델 표는 `packages/senpi-task/src` | category-models |
| `bin/lib/package-paths.js` | 없음(소스 파일을 그대로 실음) | `packages/omo-native/bin/lib` | provider-port |
| `bin/lib/engine-environment.js` | 없음(소스 파일을 그대로 실음) | `packages/omo-native/bin/lib` | child-engine |

- 확장 파일의 진입 경로는 `omo-188:packages/omo-senpi/plugin/scripts/build-extension-locations.mjs:8`부터 적혀 있습니다. 실제 묶기는 `build-extension-core.mjs`가 합니다.
- 전체 빌드는 `bun run build:omo-native`입니다(`omo-188:package.json:152`). 이 명령이 `build:senpi-plugin:native`를 부릅니다(`omo-188:script/build-omo-native.ts:148`).
- `lsp-daemon`과 `ast-grep-mcp`는 미리 만든 파일이 있으면 다시 만들지 않습니다(`omo-188:script/build-omo-native.ts:131`). 소스를 고친 뒤에는 두 build 명령을 먼저 돌려야 합니다.

## provider-port (omo-ai 부분)

- 목적: 게이트웨이 패치가 든 풀린 엔진(`dist/cli.js`)으로 실행 파일을 띄웁니다.
- 패치 판정: 새로 써야 함
- 5.1.164 번들 대조: 옛 글자가 맞는 블록 0개, 전체 1개.

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `bin/lib/package-paths.js` | `resolveSenpi`: `bundle/cli.js`가 있으면 그것을 고르는 줄 | `omo-old:packages/omo-native/bin/lib/package-paths.js:119` | `omo-188:packages/omo-native/bin/lib/package-paths.js:127` | `dist/cli.js` 선택지가 없어졌습니다. 묶음 안내 파일 옆의 `cli.js`만 씁니다. | 새로 써야 함 |

옮길 때 주의:

- 소스를 고쳐 직접 묶으면 묶음 `cli.js`에 패치가 들어갑니다. 그러면 이 블록은 옮길 필요가 없습니다.
- 패키지는 `dist/bundle`만 싣습니다(`senpi-188:packages/coding-agent/package.json:14`의 `bin`도 묶음을 가리킵니다).
- senpi 쪽 블록은 이 보고서 범위가 아닙니다.

## memory-receipts (omo-ai 부분)

- 목적: 기억 크기를 어림할 때 약속 파일의 영수증 줄을 뺍니다.
- 패치 판정: 그대로 옮김
- 5.1.164 번들 대조: 옛 글자가 맞는 블록 0개, 전체 1개.

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `omo.js` | `estimateSystemTokens`: system 문서 바이트를 더하는 부분 | `omo-old:packages/omo-senpi/src/components/memory/status.ts:236` | `omo-188:packages/omo-senpi/src/components/memory/status.ts:268` | 함수는 같습니다. 대상도 영수증 줄을 빼지 않습니다. | 그대로 옮김 |

옮길 때 주의:

- 영수증 판별 함수는 `parseAgreementEventLine`입니다(`omo-188:packages/memory-core/src/agreements/events.ts:8`). 이 함수를 가져와 씁니다.
- 대상에서는 `systemPressureReached`가 이 어림값으로 정리 작업을 요청합니다(`omo-188:packages/omo-senpi/src/components/memory/status.ts:251`). 패치의 영향 범위가 넓어집니다.
- `omo-188:packages/omo-senpi/src/components/memory/memory-rpc-snapshot-state.ts:144`는 바이트를 따로 셉니다. 지금 패치도 이 값은 고치지 않습니다.

## init-deep-advisor (omo-ai 부분)

- 목적: 자식 세션에는 init-deep 권유를 띄우지 않고, 저장소마다 실행을 하나로 제한합니다.
- 패치 판정: 충돌 예상
- 5.1.164 번들 대조: 옛 글자가 맞는 블록 0개, 전체 1개.

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `omo.js` | `createInitDeepAdvisorComponent`의 `register`: `session_start` 처리 시작부와 실행 잠금 추가 | `omo-old:packages/omo-senpi/src/components/init-deep-advisor/component.ts:35` | `omo-188:packages/omo-senpi/src/components/init-deep-advisor/component.ts:37` | 권유 시점이 첫 실제 입력으로 바뀌었습니다. 대화형 세션만 받습니다. | 충돌 예상 |

옮길 때 주의:

- 목적 가운데 '배경 세션에서 권유하지 않기'는 일부 흡수됐습니다(`omo-188:packages/omo-senpi/src/components/init-deep-advisor/component.ts:104`). `spawnedBy`는 보지 않으므로, 대화형으로 열린 자식 세션은 따로 시험해야 합니다.
- 저장소별 실행 잠금은 대상에 없습니다. 이 폴더에서 lock과 claim을 검색해 확인했습니다. 이 부분은 계속 옮겨야 합니다.
- 우리 잠금은 안내 문장의 앞뒤 글자로 권유 실행을 알아봅니다. 대상의 문장은 `omo-188:packages/omo-senpi/src/components/init-deep-advisor/runtime.ts:60`에서 바뀌었으므로 판별 방법을 다시 맞춰야 합니다.

## review-policy (omo-ai 부분)

- 목적: 검토용 자식에게 권한 확장을 반드시 싣고, 없으면 시작을 막습니다.
- 패치 판정: 절반은 그대로 옮김, 절반은 충돌 예상
- 5.1.164 번들 대조: 옛 글자가 맞는 블록 3개, 전체 4개.

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `omo-task.js` | `buildChildSessionOptions`: 자식 로더에 `reviewPolicy` 전달 | `omo-old:packages/senpi-task/src/runners/in-process/child-options.ts:143` | `omo-188:packages/senpi-task/src/runners/in-process/child-options.ts:163` | 같은 인자 객체에 제공자 제한 항목 네 가지가 더해졌습니다. | 충돌 예상 |
| `omo-task.js` | `createChildResourceLoader`: `additionalExtensionPaths` 추가 | `omo-old:packages/senpi-task/src/runners/in-process/child-loader.ts:24` | `omo-188:packages/senpi-task/src/runners/in-process/child-loader.ts:37` | 같은 옵션 객체에 `extensionFactories`가 생겼습니다. | 충돌 예상 |
| `omo-task.js` | `extensionsOverride` 시작: 권한 확장이 없으면 오류 | `omo-old:packages/senpi-task/src/runners/in-process/child-loader.ts:33` | `omo-188:packages/senpi-task/src/runners/in-process/child-loader.ts:74` | 콜백은 같습니다. | 그대로 옮김 |
| `omo-task.js` | `extensionsOverride` 끝: 괄호 맞춤 | `omo-old:packages/senpi-task/src/runners/in-process/child-loader.ts:35` | `omo-188:packages/senpi-task/src/runners/in-process/child-loader.ts:76` | 콜백은 같습니다. 소스에서는 따로 고칠 내용이 없습니다. | 그대로 옮김 |

옮길 때 주의:

- `ChildResourceLoaderOptions`에 `reviewPolicy` 필드를 더합니다.
- 대상의 `extensionFactories`가 만드는 확장이 목록 검사에 섞이지 않는지 시험합니다.
- 검토 에이전트 이름 목록은 `omo-188:packages/senpi-task/src/agents/builtin/index.ts:36`에 있습니다.

## git-master-original (omo-ai 부분)

- 목적: 깃 기술 문서를 원문 그대로 주고, 서명과 명령 접두어를 붙이지 않습니다.
- 패치 판정: 그대로 옮김
- 5.1.164 번들 대조: 옛 글자가 맞는 블록 0개, 전체 2개.

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `omo.js` | `defaultLoadSettings`: 깃 설정 세 항목을 끔 | `omo-old:packages/omo-senpi/src/components/git-master/index.ts:39` | `omo-188:packages/omo-senpi/src/components/git-master/index.ts:68` | 함수는 같습니다. 줄만 옮겨졌습니다. | 그대로 옮김 |
| `omo-task.js` | 자식용 `defaultLoadSettings`: 같은 세 항목을 끔 | `omo-old:packages/omo-senpi/src/components/task/task-skill-loader.ts:50` | `omo-188:packages/omo-senpi/src/components/task/task-skill-loader.ts:53` | 함수는 같습니다. 줄만 옮겨졌습니다. | 그대로 옮김 |

옮길 때 주의:

- 흡수되지 않았습니다. 기본값은 아직 공동 작성자 켬(`omo-188:packages/omo-config-core/src/schema/git-master.ts:25`)과 `GIT_MASTER=1`(같은 파일 26행)입니다.
- 두 곳을 따로 고치지 말고 `resolveOmoGitMasterSettings` 한 곳(같은 파일 46행)을 고치는 방법도 있습니다.
- 대상은 옛 기술 이름의 읽기를 새 이름으로 돌립니다(`omo-188:packages/omo-senpi/src/components/git-master/index.ts:44`). 원문 비교 시험은 새 이름으로 해야 합니다.

## agent-isolation-t10 (omo-ai 부분)

- 목적: 등록 에이전트의 코드 도구를 제한된 실행 경로로 돌립니다.
- 패치 판정: 섞임(그대로 옮김 3, 충돌 예상 1, 새로 써야 함 1)
- 5.1.164 번들 대조: 옛 글자가 맞는 블록 3개, 전체 5개.

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `omo.js` | `withPackagedDaemonRuntime`의 `execute`: 권한 확인과 제한 실행 | `omo-old:packages/omo-senpi/src/components/lsp/index.ts:199` | `omo-188:packages/omo-senpi/src/components/lsp/index.ts:202` | 고치는 함수는 같습니다. 패치가 불러오는 senpi의 `dispatch.js` 낱개 파일이 설치본에 없습니다. | 새로 써야 함 |
| `lsp-daemon/dist/cli.js` | `findServerForExtension` 시작: 정해 둔 언어 서버만 사용 | `omo-old:packages/lsp-core/src/lsp/server-resolution.ts:25` | `omo-188:packages/lsp-core/src/lsp/server-resolution.ts:31` | `targetPath` 인자와 TypeScript 7 검색이 함수 앞쪽에 생겼습니다. | 충돌 예상 |
| `lsp-daemon/dist/cli.js` | `findWorkspaceRoot` 시작: 프로젝트 폴더로 고정 | `omo-old:packages/lsp-core/src/lsp/client-wrapper.ts:43` | `omo-188:packages/lsp-core/src/lsp/client-wrapper.ts:43` | 함수는 같습니다. | 그대로 옮김 |
| `lsp-daemon/dist/cli.js` | `main`: `agent-call` 명령 추가 | `omo-old:packages/lsp-daemon/src/cli.ts:9` | `omo-188:packages/lsp-daemon/src/cli.ts:9` | 파일이 같습니다. | 그대로 옮김 |
| `ast-grep-mcp/cli.js` | `main`: `agent-call` 명령 추가 | `omo-old:packages/ast-grep-mcp/src/cli.ts:6` | `omo-188:packages/ast-grep-mcp/src/cli.ts:6` | 파일이 같습니다. | 그대로 옮김 |

옮길 때 주의:

- senpi의 `exports`에는 권한 dispatch 경로가 없습니다(`senpi-188:packages/coding-agent/package.json`의 exports 목록). 전역 심볼로 넘기거나 내보내기를 새로 만들어야 합니다.
- `agentCodeServer` 변수는 `lsp-core`에 두고 `lsp-daemon`에서 값을 넣어야 합니다. 번들에서는 한 파일이지만 소스에서는 두 패키지입니다.
- 정해 둔 서버 확인은 TypeScript 7 검색보다 먼저 해야 합니다.

## agent-isolation-t11 (omo-ai 부분)

- 목적: 등록 에이전트가 자기 기억 저장소만 쓰고, 운영자의 지난 세션을 읽지 못하게 합니다.
- 패치 판정: 대부분 그대로 옮김
- 5.1.164 번들 대조: 옛 글자가 맞는 블록 2개, 전체 12개.

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `omo.js` | 기억 경로 상수 옆: 에이전트 기억 판별 함수 추가 | `omo-old:packages/memory-core/src/identity/layout.ts:8` | `omo-188:packages/memory-core/src/identity/layout.ts:8` | 고치는 상수 부분은 같습니다. | 그대로 옮김 |
| `omo.js` | 기억 구성요소 `register`: 환경 값 교체와 거부 | `omo-old:packages/omo-senpi/src/components/memory/index.ts:68` | `omo-188:packages/omo-senpi/src/components/memory/index.ts:71` | 시작부는 같습니다. | 그대로 옮김 |
| `omo.js` | 세션 묶기: 신원 결정 | `omo-old:packages/omo-senpi/src/components/memory/session-binding.ts:104` | `omo-188:packages/omo-senpi/src/components/memory/session-binding.ts:104` | 결정식은 같습니다. | 그대로 옮김 |
| `omo.js` | 세션 묶기: 기록된 신원 거르기 | `omo-old:packages/omo-senpi/src/components/memory/session-binding.ts:109` | `omo-188:packages/omo-senpi/src/components/memory/session-binding.ts:109` | 기록 읽기가 비동기 `readLatestBinding`으로 바뀌었습니다. | 충돌 예상 |
| `omo.js` | 온보딩 `register` 시작: 에이전트 여부 계산 | `omo-old:packages/omo-senpi/src/components/onboarding/component.ts:118` | `omo-188:packages/omo-senpi/src/components/onboarding/component.ts:124` | 바로 앞에 `agentDirOnly`이면 끝내는 검사가 생겼습니다. | 충돌 예상 |
| `omo.js` | 온보딩 `eligible`: 에이전트 제외 | `omo-old:packages/omo-senpi/src/components/onboarding/component.ts:192` | `omo-188:packages/omo-senpi/src/components/onboarding/component.ts:198` | 함수는 같습니다. | 그대로 옮김 |
| `omo.js` | 지난 세션 도구: 검색 폴더 비우기 | `omo-old:packages/omo-senpi/src/components/onboarding/component.ts:227` | `omo-188:packages/omo-senpi/src/components/onboarding/component.ts:233` | 호출은 같습니다. | 그대로 옮김 |
| `omo.js` | 기억 도구: 빈 검색 결과 사용 | `omo-old:packages/omo-senpi/src/components/onboarding/component.ts:229` | `omo-188:packages/omo-senpi/src/components/onboarding/component.ts:235` | 호출은 같습니다. | 그대로 옮김 |
| `omo.js` | `factsEnabled`: 에이전트면 끔 | `omo-old:packages/omo-senpi/src/components/memory/wiring-runtime.ts:182` | `omo-188:packages/omo-senpi/src/components/memory/wiring-runtime.ts:170` | 함수는 같습니다. | 그대로 옮김 |
| `omo.js` | `createMemoryRuntimeWiring` 시작: 에이전트 여부 계산 | `omo-old:packages/omo-senpi/src/components/memory/wiring-runtime.ts:52` | `omo-188:packages/omo-senpi/src/components/memory/wiring-runtime.ts:52` | 시작부는 같습니다. | 그대로 옮김 |
| `omo.js` | `runtimeFor`: 빈 실행기 사용 | `omo-old:packages/omo-senpi/src/components/memory/wiring-runtime.ts:199` | `omo-188:packages/omo-senpi/src/components/memory/wiring-runtime.ts:187` | 선택하는 줄은 같습니다. 뒤의 인자 세 개가 빠졌습니다. | 그대로 옮김 |
| `omo.js` | `dreamSessionById`: 에이전트면 건너뜀 | `omo-old:packages/omo-senpi/src/components/memory/wiring-runtime.ts:264` | `omo-188:packages/omo-senpi/src/components/memory/wiring-runtime.ts:249` | 함수는 같습니다. | 그대로 옮김 |

옮길 때 주의:

- `agentDirOnly`는 온보딩 전체를 끄는 설정입니다. 등록 에이전트에 쓰면 온보딩 블록 네 개를 줄일 수 있는지 먼저 확인합니다.
- 기억 판별 함수는 `memory-core`보다 `omo-senpi`에 두는 편이 맞습니다. 확장 API의 세션 문맥을 읽기 때문입니다.
- 빈 실행기의 모양이 대상의 `MemoryIdentityRuntime`과 맞는지 타입 검사로 확인합니다.

## agent-isolation-t14 (omo-ai 부분)

- 목적: 통제받는 부모의 권한을 자식에게 넘기고, 확인되지 않으면 시작을 막습니다.
- 패치 판정: 대부분 충돌 예상
- 5.1.164 번들 대조: 옛 글자가 맞는 블록 0개, 전체 8개.

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `omo-task.js` | 작업 묶음 `resolve`: 별도 프로세스 자식 거부 | `omo-old:packages/senpi-task/src/manager/workpool-admission.ts:76` | `omo-188:packages/senpi-task/src/manager/workpool-admission.ts:76` | 함수는 같습니다. t15가 이 검사를 다시 뺍니다. | 그대로 옮김 |
| `omo-task.js` | `buildStartSpec`: 기술 읽은 뒤 권한 확인 | `omo-old:packages/senpi-task/src/tools/task/execute-spec.ts:28` | `omo-188:packages/senpi-task/src/tools/task/execute-spec.ts:28` | 파일이 같습니다. | 그대로 옮김 |
| `omo-task.js` | `openTaskHostSession` 열기: 권한 넘기기와 문맥 추가 | `omo-old:packages/senpi-task/src/runners/rpc-host/open-session.ts:35` | `omo-188:packages/senpi-task/src/runners/rpc-host/open-session.ts:43` | 열기 요청에 부모 기록 필수 표시와 자식 지시문이 더해졌습니다. | 충돌 예상 |
| `omo-task.js` | `openTaskHostSession` 오류 처리 시작: 넘긴 권한 닫기 | `omo-old:packages/senpi-task/src/runners/rpc-host/open-session.ts:46` | `omo-188:packages/senpi-task/src/runners/rpc-host/open-session.ts:56` | 모델 거부를 따로 처리하는 분기가 생겼습니다. | 충돌 예상 |
| `omo-task.js` | `openTaskHostSession` 열기 뒤: 권한 확인 | `omo-old:packages/senpi-task/src/runners/rpc-host/open-session.ts:63` | `omo-188:packages/senpi-task/src/runners/rpc-host/open-session.ts:93` | 바로 앞에 모델 범위를 고정하는 호출(85행)이 생겼습니다. | 충돌 예상 |
| `omo-task.js` | 자식 프로세스 실행기: 통제받는 부모 거부 | `omo-old:packages/senpi-task/src/runners/rpc-process.ts:72` | `omo-188:packages/senpi-task/src/runners/rpc-process.ts:93` | 경고 전달 인자가 더해졌습니다. `buildRpcSpawn`에는 부모 기록을 못 하면 거부하는 검사가 생겼습니다. | 충돌 예상 |
| `omo-task.js` | `describeStartFailure` 시작: 거부 이유 문구 | `omo-old:packages/senpi-task/src/manager/start-failure.ts:47` | `omo-188:packages/senpi-task/src/manager/start-failure.ts:59` | 바로 앞에 끝난 부모 세션을 처리하는 분기가 생겼습니다. | 충돌 예상 |
| `omo-task.js` | 거부 이유 표 추가 | `omo-old:packages/senpi-task/src/manager/start-failure.ts:37` | `omo-188:packages/senpi-task/src/manager/start-failure.ts:41` | 상수 부분은 같습니다. | 그대로 옮김 |

옮길 때 주의:

- t14와 t15를 합친 최종 모습만 옮깁니다. t15가 t14의 블록 네 개를 고쳐 씁니다.
- 권한 확인은 모델 범위 고정(`omo-188:packages/senpi-task/src/runners/rpc-host/open-session.ts:85`)보다 먼저 할지 정해야 합니다. 권한이 없는 세션에 명령을 먼저 보내지 않는 순서를 권장합니다.
- 모델 거부 분기에서도 넘긴 권한을 닫아야 합니다.
- upstream의 부모 기록 필수 검사(`omo-188:packages/senpi-task/src/runners/rpc/spawn.ts:243`)는 권한 넘기기가 아니므로 흡수로 보지 않습니다.

## agent-isolation-t15 (omo-ai 부분)

- 목적: 팀과 작업 묶음, DAG 자식에게도 부모 권한을 적용합니다.
- 패치 판정: 대부분 그대로 옮김
- 5.1.164 번들 대조: 옛 글자가 맞는 블록 1개, 전체 7개.

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `omo-task.js` | 작업 묶음 `resolve`: t14의 거부를 뺌 | `omo-old:packages/senpi-task/src/manager/workpool-admission.ts:76` | `omo-188:packages/senpi-task/src/manager/workpool-admission.ts:76` | 함수는 같습니다. 합치면 upstream 원문과 같아집니다. | 그대로 옮김 |
| `omo-task.js` | `openTaskHostSession`: 팀원 거부를 뺀 권한 넘기기 | `omo-old:packages/senpi-task/src/runners/rpc-host/open-session.ts:35` | `omo-188:packages/senpi-task/src/runners/rpc-host/open-session.ts:43` | t14와 같은 함수가 바뀌었습니다. | 충돌 예상 |
| `omo-task.js` | 거부 이유 표와 기술 확인 함수 | `omo-old:packages/senpi-task/src/manager/start-failure.ts:37` | `omo-188:packages/senpi-task/src/manager/start-failure.ts:41` | 상수 부분은 같습니다. | 그대로 옮김 |
| `omo-task.js` | `buildStartSpec`: 공용 기술 확인 함수 사용 | `omo-old:packages/senpi-task/src/tools/task/execute-spec.ts:28` | `omo-188:packages/senpi-task/src/tools/task/execute-spec.ts:28` | 파일이 같습니다. | 그대로 옮김 |
| `omo-task.js` | `materializeNode`와 `createDagSkillMaterializer`: 노드 기술 확인 | `omo-old:packages/senpi-task/src/dag/skills.ts:106` | `omo-188:packages/senpi-task/src/dag/skills.ts:106` | 파일이 같습니다. | 그대로 옮김 |
| `omo-task.js` | DAG 실행기: 세션 ID 전달과 시작 때 확인 | `omo-old:packages/omo-senpi/src/components/task/dag-runtime.ts:149` | `omo-188:packages/omo-senpi/src/components/task/dag-runtime.ts:138` | 호출은 같습니다. | 그대로 옮김 |
| `omo-task.js` | `admissionTaskManager`: 시작 직전 확인 | `omo-old:packages/omo-senpi/src/components/task/dag-runtime.ts:738` | `omo-188:packages/omo-senpi/src/components/task/dag-admission-task-manager.ts:14` | 내용은 같고 새 파일로 옮겨졌습니다. | 그대로 옮김 |

옮길 때 주의:

- 확인 함수가 다른 파일로 갔습니다. `admissionTaskManager`에 확인 함수를 인자로 넘겨야 합니다.
- 기술 확인 함수는 `senpi-task` 안에 한 번만 두고 세 곳에서 씁니다.

## agent-isolation-t16 (omo-ai 부분)

- 목적: 등록 에이전트가 자기 스레드만 보고, 만든 스레드에 권한을 넘깁니다.
- 패치 판정: 대부분 충돌 예상, 일부는 새로 써야 함
- 5.1.164 번들 대조: 옛 글자가 맞는 블록 1개, 전체 18개.

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `omo.js` | 공통 `execute`: 인자 확인 뒤 거부 검사 | `omo-old:packages/omo-senpi/src/components/thread/tools.ts:170` | `omo-188:packages/omo-senpi/src/components/thread/sdk-core/session/execution.ts:80` | 도구 본문이 SDK 핵심으로 옮겨졌습니다. 취소 처리와 영수증 읽기가 더해졌습니다. | 충돌 예상 |
| `omo.js` | `thread_list`: 자기 스레드만 남김 | `omo-old:packages/omo-senpi/src/components/thread/tools.ts:370` | `omo-188:packages/omo-senpi/src/components/thread/sdk-core/session/operations.ts:147` | 목록이 `listInView`로 옮겨졌고 부모 정보가 붙습니다. | 충돌 예상 |
| `omo.js` | `locateControl`: 찾은 스레드의 소유 확인 | `omo-old:packages/omo-senpi/src/components/thread/control/locate.ts:36` | `omo-188:packages/omo-senpi/src/components/thread/control/locate.ts:48` | 주소 찾기가 `resolve`로 바뀌고 읽기용 예외가 생겼습니다. | 충돌 예상 |
| `omo.js` | `thread_set_model`: 호출자 전달 | `omo-old:packages/omo-senpi/src/components/thread/tools.ts:443` | `omo-188:packages/omo-senpi/src/components/thread/sdk-core/session/controls.ts:152` | 호출이 옮겨졌고 생각 수준과 효과 ID 인자가 생겼습니다. | 충돌 예상 |
| `omo.js` | `setModelOn` 선언: 호출자 인자 | `omo-old:packages/omo-senpi/src/components/thread/control/operations.ts:65` | `omo-188:packages/omo-senpi/src/components/thread/control/set-model.ts:18` | 새 파일로 옮겨졌고 인자가 다섯 개입니다. | 충돌 예상 |
| `omo.js` | `setModelOn`: 첫 모델 확인 | `omo-old:packages/omo-senpi/src/components/thread/control/operations.ts:84` | `omo-188:packages/omo-senpi/src/components/thread/control/set-model.ts:42` | 변경 전 상태를 읽는 단계가 앞에 생겼습니다. | 충돌 예상 |
| `omo.js` | `setModelOn`: 다시 찾은 모델 확인 | `omo-old:packages/omo-senpi/src/components/thread/control/operations.ts:96` | `omo-188:packages/omo-senpi/src/components/thread/control/set-model.ts:63` | 다시 찾은 뒤 상태를 한 번 더 읽습니다. | 충돌 예상 |
| `omo.js` | `createThread` 시작: 실행 조건 제한 | `omo-old:packages/omo-senpi/src/components/thread/control/create.ts:79` | `omo-188:packages/omo-senpi/src/components/thread/control/create.ts:101` | 두 줄은 같습니다. | 그대로 옮김 |
| `omo.js` | `createThread` 열기: 장치 확인과 권한 넘기기 | `omo-old:packages/omo-senpi/src/components/thread/control/create.ts:159` | `omo-188:packages/omo-senpi/src/components/thread/control/create.ts:234` | 열기가 `openNew` 함수가 됐고, 다른 장치의 재시도 경로가 생겼습니다. | 충돌 예상 |
| `omo.js` | `createThread` 열기 뒤: 권한 확인 | `omo-old:packages/omo-senpi/src/components/thread/control/create.ts:172` | `omo-188:packages/omo-senpi/src/components/thread/control/create.ts:308` | 오류 답이 `keyedUncertain`을 거칩니다. | 충돌 예상 |
| `omo.js` | 중계 도구 공통 `run`: 거부 검사 | `omo-old:packages/omo-senpi/src/components/thread/tools/relay-tools.ts:59` | 없음(삭제됨) | 중계 도구 파일이 삭제됐습니다(#14312). | 새로 써야 함 |
| `omo.js` | `thread_report`: 묶음 소유 확인 | `omo-old:packages/omo-senpi/src/components/thread/tools/relay-tools.ts:102` | 없음(삭제됨) | 도구가 없어졌습니다. | 새로 써야 함 |
| `omo.js` | `thread_outbox`: 묶음 소유 확인 | `omo-old:packages/omo-senpi/src/components/thread/tools/relay-tools.ts:142` | 없음(삭제됨) | 도구가 없어졌습니다. | 새로 써야 함 |
| `omo.js` | `thread_outbox_ack`: 묶음 소유 확인 | `omo-old:packages/omo-senpi/src/components/thread/tools/relay-tools.ts:150` | 없음(삭제됨) | 도구가 없어졌습니다. | 새로 써야 함 |
| `omo.js` | 확인 함수 모음 `zgwT16` 추가(옛 위치는 `createRelayTools` 앞) | `omo-old:packages/omo-senpi/src/components/thread/tools/relay-tools.ts:44` | 없음(삭제됨) | 붙일 자리가 없어졌고 도구 목록과 결과 모양이 바뀌었습니다. | 새로 써야 함 |
| `omo.js` | 저장소 창구: `threadCreationsOf` 추가 | `omo-old:packages/omo-senpi/src/components/thread/gateway/store-extension-facade.ts:152` | `omo-188:packages/omo-senpi/src/components/thread/gateway/store-extension-facade.ts:186` | `threadChildren`이 만든 스레드를 돌려줍니다. | 흡수 후보 |
| `omo-thread-client.js` | `openSession`: 넘긴 문맥 유지 | `omo-old:packages/omo-senpi/src/components/thread/live-surface.ts:1004` | `omo-188:packages/omo-senpi/src/components/thread/live-surface.ts:193` | 문맥을 `openContext`가 만듭니다. 요청의 `context`는 여전히 덮어씁니다. | 충돌 예상 |
| `gateway-store-worker.mjs` | 저장소 작업: `thread_creations_of` 추가 | `omo-old:packages/omo-senpi/src/components/thread/gateway/store-worker.ts:959` | `omo-188:packages/omo-senpi/src/components/thread/gateway/store-worker.ts:975` | `thread_children`이 같은 표를 만든 쪽 ID로 읽습니다. | 흡수 후보 |

옮길 때 주의:

- 중계 도구 블록 네 개는 옮길 대상이 없습니다. 남은 도구 목록은 `omo-188:packages/omo-senpi/src/components/thread/tools.ts:70`부터 봅니다.
- `threadChildren`은 현재 주인 기준입니다(`omo-188:packages/omo-senpi/src/components/thread/gateway/store-ledger-ops.ts:134`). 넘겨준 스레드는 빠지고 장치 값도 함께 옵니다. 우리 규칙과 맞는지 시험해야 합니다.
- 대상에는 다시 시작, 다시 열기, 회수 도구가 있습니다. 거부 규칙에 새 도구 이름을 넣어야 합니다.
- 운영자용 호출도 같은 `execute`를 씁니다. 검사는 세션 호출에만 적용해야 합니다.

## agent-isolation-t18 (omo-ai 부분)

- 목적: 세션 전체를 멈추면 그 세션의 자식 작업도 멈춥니다.
- 패치 판정: 절반은 그대로 옮김, 절반은 충돌 예상
- 5.1.164 번들 대조: 옛 글자가 맞는 블록 0개, 전체 2개.

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `omo-task.js` | 작업 구성요소 상수 옆: `zgwStopOwnedTasks` 추가 | `omo-old:packages/omo-senpi/src/components/task/index.ts:57` | `omo-188:packages/omo-senpi/src/components/task/index.ts:59` | 상수 부분은 같습니다. 새 함수만 더하면 됩니다. | 그대로 옮김 |
| `omo-task.js` | `wireEventBridge` 종료 처리: 멈춤 등록과 해제 | `omo-old:packages/omo-senpi/src/components/task/event-bridge.ts:201` | `omo-188:packages/omo-senpi/src/components/task/event-bridge.ts:209` | 종료 처리에 복구를 멈추는 호출이 더해졌습니다. | 충돌 예상 |

옮길 때 주의:

- `cancelTask`가 병합 중인 작업을 끝날 때까지 기다릴 수 있습니다(`omo-188:packages/senpi-task/src/manager/manager.ts:859`). 멈춤이 늦어지는지 시험합니다.
- 취소 결과 종류를 대상의 `CancelOutcome` 타입으로 다시 확인합니다.

## agent-isolation-t19 (omo-ai 부분)

- 목적: 읽기 전용 조사 도구도 제한된 실행 경로로 명령을 돌립니다.
- 패치 판정: 그대로 옮김
- 5.1.164 번들 대조: 옛 글자가 맞는 블록 0개, 전체 1개.

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `omo-task.js` | `createCuratedReadonlyBashTool`의 `execute`: 제한 실행 추가 | `omo-old:packages/senpi-task/src/runners/in-process/curated-readonly-bash.ts:122` | `omo-188:packages/senpi-task/src/runners/in-process/curated-readonly-bash.ts:122` | 파일이 같습니다. | 그대로 옮김 |

옮길 때 주의:

- `execute`가 지금은 인자를 세 개만 받습니다. 세션 문맥을 받으려면 다섯 번째 인자까지 적어야 합니다.
- `senpi.agentLineage`의 `restrictedLaunch`는 senpi 쪽 패치가 먼저 있어야 합니다.

## detached-child-answer (omo-ai 부분)

- 목적: 부모가 없는 동안 끝난 자식의 답을 기록 꼬리에서 읽습니다(버그 627, 자식 답이 비는 문제).
- 패치 판정: 흡수 후보
- 5.1.164 번들 대조: 옛 글자가 맞는 블록 0개, 전체 1개.

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `omo-task.js` | `BOOKKEEPING_CUSTOM_TYPES`: 수명 기록 세 종류 추가 | `omo-old:packages/senpi-task/src/manager/interrupted-turn.ts:5` | `omo-188:packages/senpi-task/src/manager/interrupted-turn.ts:19` | 같은 세 종류가 19행부터 21행까지 들어 있습니다(#11856). | 흡수 후보 |

옮길 때 주의:

- 대상은 `session-lifecycle`을 건너뛰면서 남은 배경 작업도 읽습니다(`omo-188:packages/senpi-task/src/manager/interrupted-turn.ts:81`).
- 남은 작업이 있으면 마지막 글을 최종 답으로 보지 않습니다. 우리 계약 시험이 이 경우와 맞는지 확인합니다.
- 우리 버그 627 계약 시험이 패치 없이 통과하면 뺍니다.

## category-models (omo-ai 부분)

- 목적: 작업 분류와 검토 에이전트가 Opus 5.6과 Sonnet 5.6을 먼저 쓰게 합니다.
- 패치 판정: 흡수 후보(일부 충돌 예상)
- 5.1.164 번들 대조: 옛 글자가 맞는 블록 22개, 전체 32개.

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `omo-task.js, category-coverage/index.js` | `plan-consultant` 순서의 Opus (2블록) | `omo-old:packages/senpi-task/src/agents/builtin/fallback-chains.ts:54` | `omo-188:packages/senpi-task/src/agents/builtin/fallback-chains.ts:42` | 최신 Opus 상수가 5.6이고, 5.5가 다음 줄(47행)에 있습니다. | 흡수 후보 |
| `omo-task.js, category-coverage/index.js` | `plan-reviewer` 순서의 Opus (2블록) | `omo-old:packages/senpi-task/src/agents/builtin/fallback-chains.ts:77` | `omo-188:packages/senpi-task/src/agents/builtin/fallback-chains.ts:66` | 최신 Opus가 5.6이고, 5.5가 71행에 있습니다. | 흡수 후보 |
| `omo.js, omo-task.js, omo-memory-palace.js, category-coverage/index.js` | `visual-engineering` 순서의 Opus (4블록) | `omo-old:packages/senpi-task/src/category/fallback-chains.ts:46` | `omo-188:packages/senpi-task/src/category/fallback-chains.ts:47` | 최신 Opus가 5.6이고, 5.5가 52행에 있습니다. | 흡수 후보 |
| `omo.js, omo-task.js, omo-memory-palace.js, category-coverage/index.js` | `artistry` 순서의 Opus (4블록) | `omo-old:packages/senpi-task/src/category/fallback-chains.ts:123` | `omo-188:packages/omo-config-core/src/schema/legacy-category-names.ts:9` | 분류가 없어졌습니다. 옛 이름은 `visual-engineering`으로 바뀝니다. 옮길 것이 없습니다. | 새로 써야 함 |
| `omo.js, omo-task.js, omo-memory-palace.js, category-coverage/index.js` | `unspecified-low` 맨 앞의 Sonnet (4블록) | `omo-old:packages/senpi-task/src/category/fallback-chains.ts:155` | `omo-188:packages/senpi-task/src/category/fallback-chains.ts:108` | 상수는 5.5지만 제공자 목록에 5.6이 있으면 5.6을 고릅니다. 그때 5.5가 다음 후보로 남지 않습니다. | 충돌 예상 |
| `omo.js, omo-task.js, omo-memory-palace.js, category-coverage/index.js` | `unspecified-high` 맨 앞의 Opus (4블록) | `omo-old:packages/senpi-task/src/category/fallback-chains.ts:190` | `omo-188:packages/senpi-task/src/category/fallback-chains.ts:137` | 최신 Opus가 5.6이고, 5.5가 142행에 있습니다. | 흡수 후보 |
| `omo.js, omo-task.js, omo-memory-palace.js, category-coverage/index.js` | `writing` 순서의 Opus (4블록) | `omo-old:packages/senpi-task/src/category/fallback-chains.ts:208` | `omo-188:packages/omo-config-core/src/schema/legacy-category-names.ts:14` | 분류가 없어졌습니다. 옛 이름은 `unspecified-low`로 바뀝니다. 옮길 것이 없습니다. | 새로 써야 함 |
| `omo.js, omo-task.js, omo-memory-palace.js, category-coverage/index.js` | `unspecified-low` 기본 모델 (4블록) | `omo-old:packages/senpi-task/src/category/openai-categories.ts:241` | `omo-188:packages/delegate-core/src/model-selection.ts:189` | 기본 모델도 제공자가 가진 같은 계열의 최신 모델로 바꿉니다(#16240). | 흡수 후보 |
| `omo.js, omo-task.js, omo-memory-palace.js, category-coverage/index.js` | `unspecified-high` 기본 모델 (4블록) | `omo-old:packages/senpi-task/src/category/openai-categories.ts:248` | `omo-188:packages/senpi-task/src/category/openai-categories.ts:149` | 최신 Opus 상수가 5.6입니다. | 흡수 후보 |

옮길 때 주의:

- Opus 5.6의 근거는 `omo-188:packages/model-core/src/latest-models.ts:13`입니다. Sonnet 상수는 14행에서 아직 5.5입니다.
- Sonnet 5.6은 계열 규칙(`omo-188:packages/model-core/src/model-family-matchers.ts:14`)과 제공자 모델 목록으로 골라집니다. 구독 경로의 실제 목록에 5.6이 있는지는 확인하지 않았습니다.
- 남는 일은 `unspecified-low`에 Sonnet 5.5 고정 줄을 더할지 정하는 것입니다. 지금 다음 후보는 mimo입니다(`omo-188:packages/senpi-task/src/category/fallback-chains.ts:111`).
- `deep-low`, `deep-high`, `ultrabrain`도 `deep`으로 합쳐졌습니다. 운영자의 분류 설정에 영향이 있습니다.

## table-model-missing (omo-ai 부분)

- 목적: 엔진 표가 고른 모델이 제공자에 없으면 다음 모델로 넘어갑니다.
- 패치 판정: 흡수 후보
- 5.1.164 번들 대조: 옛 글자가 맞는 블록 6개, 전체 20개.

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `omo-task.js` | `toResolvedModelRecord`: 표 표시 | `omo-old:packages/senpi-task/src/model-chain.ts:137` | `omo-188:packages/senpi-task/src/runners/designated-fallback-profile.ts:33` | 표시 없이 정해진 후보 전체에 `modelConfigFallback`을 켭니다. | 흡수 후보 |
| `omo-task.js` | `resolveCategory`: 사용자가 적은 모델 모으기 | `omo-old:packages/senpi-task/src/category/resolver.ts:270` | `omo-188:packages/senpi-task/src/runners/designated-fallback-profile.ts:33` | 표시 없이 정해진 후보 전체에 `modelConfigFallback`을 켭니다. | 흡수 후보 |
| `omo-task.js` | `resolveCategory`: 표 후보에 표시 | `omo-old:packages/senpi-task/src/category/resolver.ts:273` | `omo-188:packages/senpi-task/src/runners/designated-fallback-profile.ts:33` | 표시 없이 정해진 후보 전체에 `modelConfigFallback`을 켭니다. | 흡수 후보 |
| `omo-task.js` | `resolveCategory` 결과: `table_model` | `omo-old:packages/senpi-task/src/category/resolver.ts:283` | `omo-188:packages/senpi-task/src/runners/designated-fallback-profile.ts:33` | 표시 없이 정해진 후보 전체에 `modelConfigFallback`을 켭니다. | 흡수 후보 |
| `omo-task.js` | 작업 계획: 분류 모델 기록에 표시 | `omo-old:packages/omo-senpi/src/components/task/planner.ts:251` | `omo-188:packages/senpi-task/src/runners/designated-fallback-profile.ts:33` | 표시 없이 정해진 후보 전체에 `modelConfigFallback`을 켭니다. | 흡수 후보 |
| `omo-task.js` | `selectedFirstRecords`: 에이전트 기록에 표시 | `omo-old:packages/senpi-task/src/agents/resolve-agent-categories.ts:143` | `omo-188:packages/senpi-task/src/runners/designated-fallback-profile.ts:33` | 표시 없이 정해진 후보 전체에 `modelConfigFallback`을 켭니다. | 흡수 후보 |
| `omo-task.js` | `resolvedAgent`: 에이전트 기록에 표시 | `omo-old:packages/senpi-task/src/agents/resolve-agent.ts:269` | `omo-188:packages/senpi-task/src/runners/designated-fallback-profile.ts:33` | 표시 없이 정해진 후보 전체에 `modelConfigFallback`을 켭니다. | 흡수 후보 |
| `omo-task.js` | 내장 에이전트 후보에 표시 | `omo-old:packages/senpi-task/src/agents/resolve-agent.ts:222` | `omo-188:packages/senpi-task/src/runners/designated-fallback-profile.ts:33` | 표시 없이 정해진 후보 전체에 `modelConfigFallback`을 켭니다. | 흡수 후보 |
| `omo-task.js` | 작업 묶음 기록 형식: `table` 허용 | `omo-old:packages/senpi-task/src/workpool/record-schema.ts:12` | `omo-188:packages/senpi-task/src/runners/designated-fallback-profile.ts:33` | 기록에 표시를 남기지 않으므로 형식을 바꿀 필요가 없습니다. | 흡수 후보 |
| `omo-task.js` | 작업 기록 읽기: `table` 읽기 | `omo-old:packages/senpi-task/src/store/record-blocks-parse.ts:327` | `omo-188:packages/senpi-task/src/runners/designated-fallback-profile.ts:33` | 기록에 표시를 남기지 않으므로 읽기를 바꿀 필요가 없습니다. | 흡수 후보 |
| `omo-task.js` | 다시 시작: 표 모델 목록 전달 | `omo-old:packages/senpi-task/src/manager/manager-respawn.ts:81` | `omo-188:packages/senpi-task/src/manager/respawn-rpc-spec.ts:26` | 두 경로가 한 함수로 합쳐졌습니다. 후보만 넘겨도 정책이 켜집니다. | 흡수 후보 |
| `omo-task.js` | 이어서 열기: 표 모델 목록 전달 | `omo-old:packages/senpi-task/src/manager/manager-respawn.ts:172` | `omo-188:packages/senpi-task/src/manager/respawn-rpc-spec.ts:26` | 위와 같은 함수입니다. | 흡수 후보 |
| `omo-task.js` | 실행기 시작 명세: 표 모델 목록 전달 | `omo-old:packages/senpi-task/src/manager/runner.ts:99` | `omo-188:packages/senpi-task/src/runners/retry-fallback-profile.ts:13` | 후보만으로 정책을 만듭니다. | 흡수 후보 |
| `omo-task.js` | `createRuntimeFallbackSettings` 선언: 인자 추가 | `omo-old:packages/senpi-task/src/runners/in-process/runtime-fallback-settings.ts:29` | `omo-188:packages/senpi-task/src/runners/in-process/runtime-fallback-settings.ts:56` | 프로세스 안 자식에도 정책 값을 넣습니다. | 흡수 후보 |
| `omo-task.js` | 같은 함수: 정책 만들기 | `omo-old:packages/senpi-task/src/runners/in-process/runtime-fallback-settings.ts:49` | `omo-188:packages/senpi-task/src/runners/in-process/runtime-fallback-settings.ts:49` | 정책 함수가 값을 직접 켭니다. | 흡수 후보 |
| `omo-task.js` | 같은 함수: 설정에 목록 넣기 | `omo-old:packages/senpi-task/src/runners/in-process/runtime-fallback-settings.ts:56` | `omo-188:packages/senpi-task/src/runners/in-process/runtime-fallback-settings.ts:56` | 목록 대신 켬 값 하나를 넣습니다. | 흡수 후보 |
| `omo-task.js` | 같은 함수 호출: 고른 모델 전달 | `omo-old:packages/senpi-task/src/runners/in-process/child-options.ts:139` | `omo-188:packages/senpi-task/src/runners/in-process/runtime-fallback-settings.ts:56` | 호출 인자를 늘리지 않고 같은 일을 합니다. | 흡수 후보 |
| `omo-task.js` | `designatedFallbackProfile` 선언 | `omo-old:packages/senpi-task/src/runners/designated-fallback-profile.ts:23` | `omo-188:packages/senpi-task/src/runners/designated-fallback-profile.ts:33` | 함수 안에서 값을 켭니다. | 흡수 후보 |
| `omo-task.js` | `designatedFallbackProfile` 결과 | `omo-old:packages/senpi-task/src/runners/designated-fallback-profile.ts:30` | `omo-188:packages/senpi-task/src/runners/designated-fallback-profile.ts:33` | 결과에 값이 더해졌습니다(#10832). | 흡수 후보 |
| `omo-task.js` | `childRetryFallbackProfile`: 목록 전달 | `omo-old:packages/senpi-task/src/runners/retry-fallback-profile.ts:13` | `omo-188:packages/senpi-task/src/runners/retry-fallback-profile.ts:13` | 인자를 늘리지 않아도 켜진 정책이 나옵니다. | 흡수 후보 |

옮길 때 주의:

- 엔진 쪽 판단은 `senpi-188:packages/coding-agent/src/core/agent-session.ts:15597`에 있습니다. 값이 켜졌을 때만 모델 없음 오류를 넘깁니다.
- 범위가 우리보다 넓습니다. 사용자가 후보 목록을 적은 모델도 다음 모델로 넘어갑니다. 우리는 표가 고른 모델만 넘깁니다.
- 작업 묶음도 같은 정책 함수를 거치는 것은 코드로 확인했습니다. 실제 묶음 동작은 우리 계약 시험으로 확인해야 합니다.
- 옛 기록의 `table` 값은 작업 묶음의 엄격한 형식에서 거부될 수 있습니다(추정). 전환 전에 시험합니다.

## child-engine (omo-ai 부분)

- 목적: 자식 프로세스도 실행 파일과 같은 엔진을 쓰게 합니다.
- 패치 판정: 흡수 후보
- 5.1.164 번들 대조: 옛 글자가 맞는 블록 1개, 전체 1개.

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `bin/lib/engine-environment.js` | `senpiEnvironment`: `SENPI_BIN`을 풀린 `dist/cli.js`로 지정 | `omo-old:packages/omo-native/bin/lib/engine-environment.js:111` | `omo-188:packages/omo-native/bin/lib/engine-environment.js:117` | 고치는 줄은 같습니다. 이제 실행 파일과 `senpi` 명령이 모두 묶음 `cli.js`를 씁니다. | 흡수 후보 |

옮길 때 주의:

- 실행 파일은 `omo-188:packages/omo-native/bin/lib/package-paths.js:127`에서, 명령은 `senpi-188:packages/coding-agent/package.json:15`에서 같은 묶음을 가리킵니다. 그래서 목적을 이미 이룹니다.
- 이 블록을 그대로 옮기면 안 됩니다. 패키지에 `dist/cli.js`가 없어 `SENPI_BIN`이 비게 됩니다.
- 직접 만든 senpi 패키지의 `bin`이 고친 묶음을 가리키는지 설치 시험으로 확인합니다.

## run-resume-repeat (omo-ai 부분)

- 목적: 같은 재개 요청을 다시 보내도 같은 답을 받게 합니다(버그 448, 멈춘 자식이 재개되지 않는 문제).
- 패치 판정: 대부분 그대로 옮김
- 5.1.164 번들 대조: 기록 없음(개정 24 패치라 대조 자료에 없습니다).

| 설치 파일 | 고치는 곳 | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화 | 판정 |
|---|---|---|---|---|---|
| `omo-task.js` | 별도 프로세스 `resumeForRun`: 턴 ID 없는 해제 처리 | `omo-old:packages/senpi-task/src/runners/rpc/native-run-pause.ts:38` | `omo-188:packages/senpi-task/src/runners/rpc/native-run-pause.ts:38` | 파일이 같습니다. | 그대로 옮김 |
| `omo-task.js` | 프로세스 안 `resumeForRun`: 같은 처리 | `omo-old:packages/senpi-task/src/runners/in-process/native-run-pause.ts:53` | `omo-188:packages/senpi-task/src/runners/in-process/native-run-pause.ts:53` | 파일이 같습니다. | 그대로 옮김 |
| `omo-task.js` | `nativeChildPausePort.resumeTurn`: 시작 신호 기다림 | `omo-old:packages/senpi-task/src/pause/native-child-pause.ts:59` | `omo-188:packages/senpi-task/src/pause/native-child-pause.ts:59` | 파일이 같습니다. | 그대로 옮김 |
| `omo-task.js` | 재개 실패 기록: 첫 실패 이유 유지 | `omo-old:packages/senpi-task/src/pause/run-controller.ts:269` | `omo-188:packages/senpi-task/src/pause/run-controller.ts:327` | 앞에 다른 호스트가 가진 자식을 처리하는 분기가 생겼고, 결과에 오류 코드가 붙습니다. | 충돌 예상 |

옮길 때 주의:

- 흡수되지 않았습니다. 해제한 뒤 다시 물으면 대상 엔진도 `not_held`로 답합니다(`senpi-188:packages/coding-agent/src/core/run-holds.ts:101`).
- `turnDeferred` 값은 senpi 쪽 패치와 짝입니다. 두 저장소를 같은 때에 고쳐야 합니다.
- `NativeResumeResult` 타입에 `turnDeferred`를 더해야 합니다(`omo-188:packages/senpi-task/src/pause/native-child-pause.ts:4`).

## 요약 표

| 패치 | 블록 수 | 그대로 옮김 | 충돌 예상 | 흡수 후보 | 새로 써야 함 | 난이도 | 한 줄 이유 |
|---|---|---|---|---|---|---|---|
| provider-port | 1 | 0 | 0 | 0 | 1 | 낮음 | 직접 묶은 엔진에는 필요 없는 블록입니다. |
| memory-receipts | 1 | 1 | 0 | 0 | 0 | 낮음 | 함수가 같습니다. 한 줄만 바꾸면 됩니다. |
| init-deep-advisor | 1 | 0 | 1 | 0 | 0 | 높음 | 권유 시점과 안내 문장이 바뀌었고 실행 잠금은 새 소스로 옮겨야 합니다. |
| review-policy | 4 | 2 | 2 | 0 | 0 | 낮음 | 필드 하나와 확인 하나를 더합니다. 주변 옵션만 늘었습니다. |
| git-master-original | 2 | 2 | 0 | 0 | 0 | 낮음 | 두 함수가 같습니다. |
| agent-isolation-t10 | 5 | 3 | 1 | 0 | 1 | 보통 | 명령 부분은 같지만 senpi 권한 함수를 부를 새 길이 필요합니다. |
| agent-isolation-t11 | 12 | 10 | 2 | 0 | 0 | 보통 | 블록이 많지만 대부분 같습니다. 두 곳만 다시 맞춥니다. |
| agent-isolation-t14 | 8 | 3 | 5 | 0 | 0 | 보통 | 자식 세션 열기 함수에 단계가 늘어 순서를 다시 정해야 합니다. |
| agent-isolation-t15 | 7 | 6 | 1 | 0 | 0 | 보통 | t14와 합쳐 옮깁니다. 확인 함수 전달 방법만 새로 정합니다. |
| agent-isolation-t16 | 18 | 1 | 10 | 2 | 5 | 높음 | 스레드 도구가 SDK 구조로 다시 쓰였고 중계 도구는 없어졌습니다. |
| agent-isolation-t18 | 2 | 1 | 1 | 0 | 0 | 보통 | 등록 위치는 있지만 취소와 종료 처리가 바뀌었습니다. |
| agent-isolation-t19 | 1 | 1 | 0 | 0 | 0 | 낮음 | 고치는 파일이 같습니다. |
| detached-child-answer | 1 | 0 | 0 | 1 | 0 | 낮음 | 대상 목록에 같은 세 종류가 있습니다. |
| category-models | 32 | 0 | 4 | 20 | 8 | 낮음 | Opus 5.6은 들어 있습니다. Sonnet 5.5를 다음 후보로 둘지만 정하면 됩니다. |
| table-model-missing | 20 | 0 | 0 | 20 | 0 | 낮음 | upstream이 `modelConfigFallback`으로 같은 문제를 풉니다. |
| child-engine | 1 | 0 | 0 | 1 | 0 | 낮음 | 실행 파일과 자식이 이미 같은 묶음을 씁니다. |
| run-resume-repeat | 4 | 3 | 1 | 0 | 0 | 보통 | omo 쪽은 거의 같습니다. senpi 쪽 패치와 함께 옮겨야 합니다. |
| 합계 | 120 | 33 | 28 | 44 | 15 | | |
