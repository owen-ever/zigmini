# TPS 인증 경계 진단

작성일: 2026-10-22

## 결론

probe가 주입한 인증 저장소와 SDK budget 경계는 최종 builtin provider가 사용하는 모듈 인스턴스의 경계가 아닐 수 있습니다. 실제 후보의 최종 확장 로더는 파일 확장을 먼저 실행하고 builtin factory를 나중에 실행합니다. 따라서 기본 활성 builtin `claude-sdk-oauth`가 같은 provider ID `anthropic-subscription`의 `streamSimple`을 뒤에서 덮어씁니다. 파일 확장은 `senpi-extension:<generation>/...` 그래프에서 실행되지만 builtin factory는 호스트 모듈에서 실행됩니다. 같은 디스크 파일이라도 `activeBoundary`와 `activeSdkBoundary`는 별개입니다.

이 등록 덮어쓰기와 모듈 분리는 실제 후보 코드로 오프라인 재현했습니다. builtin을 제외하면 최종 등록이 probe stream으로 바뀌었습니다. 다른 모듈 인스턴스에 같은 메모리 저장소를 주입하면 빈 managed pool 오류가 사라졌습니다. 토큰이나 로그인 실패로 설명할 근거는 없습니다.

다만 attempt 2 영수증에는 최종 등록 소유자와 저장소 read counter가 없습니다. 따라서 **위 메커니즘의 존재와 기본 로더 경로는 관측·소스로 확정했지만, attempt 2가 실제로 선택한 함수의 정체는 직접 관측하지 않았습니다.** 당시 격리 설정에서 builtin을 제외했는지도 허용된 영수증만으로는 확정하지 못했습니다.

또한 `AuthStorage.listSlots() === 1`은 subscription의 `listAccounts() === 1`을 보장하지 않습니다. flat OAuth 자료는 일반 슬롯 1개로 보이지만 managed account 0개입니다. 이 두 번째 경로도 결정적으로 재현했습니다. 실제 인증 자료 형태는 읽지 않았으므로 당시 자료가 flat이었다고 단정하지 않습니다.

## 기준과 범위

- 작업 트리: `~/Developer/zigmini-tps-4e82ccb4`
- 후보: `/tmp/zgw-tps-4e82ccb4/omo/5.1.35-zgw.8`
- 기존 attempt 2 영수증의 manifest SHA256: `10e0ba1b5358611c5224ed95827820f370b183febd97a05a43be2dfa5888ee4e`
- 아래 `S/`는 후보의 `node_modules/@code-yeongyu/senpi/dist/`입니다.
- 아래 `A/`는 후보의 `node_modules/@earendil-works/pi-ai/dist/`입니다.
- 실제 인증 파일, 토큰 값, 계정 상태를 읽지 않았습니다. 실제 probe, SDK query, refresh, CLI 시작, 네트워크 요청을 실행하지 않았습니다.
- 후보와 제품 소스는 변경하지 않았습니다. 이 문서만 작성했습니다. 부모의 `test:all`을 중복 실행하지 않았습니다.

## 소스 경로와 원인

### 1. 파일 확장과 builtin의 모듈 소유자가 다릅니다

`test/fixtures/turn-stats-live-provider.ts:35-43,46-62`는 `loadLiveCredentials()`로 저장소를 만들고 후보의 auth lane, stream, SDK 모듈을 동적으로 import합니다. 이어서 그 모듈에 인증·SDK 경계를 주입합니다.

그러나 파일 확장은 호스트의 보통 import로 로드되지 않습니다.

1. `S/core/extensions/loader.js:669-675,688-700`은 Bun에서 `createBunExtensionImporter()`를 사용합니다.
2. `S/core/extensions/bun-extension-importer.js:139-155`는 JavaScript 파일을 세대별 `senpi-extension:` ID로 바꿉니다. `file:` URL도 이 규칙을 통과합니다.
3. 같은 파일 `:202-211`은 동적 import의 키워드를 그래프 metadata의 import 함수로 바꿉니다.
4. `S/core/extensions/bun-extension-registry.js:61-85`는 동적 import도 해당 그래프에서 resolve합니다.
5. 반면 `S/core/extensions/builtin/index.js:3,117`은 호스트에서 import한 subscription factory를 builtin ID `claude-sdk-oauth`로 등록합니다.

따라서 fixture의 `native()`라는 함수 이름이나 절대 file URL은 호스트 모듈 인스턴스를 보장하지 않습니다. 그래프의 auth lane과 stream은 서로 같은 그래프를 사용합니다. 문제는 **그 stream이 최종 등록으로 남지 않는 경로**입니다.

`S/core/extensions/builtin/anthropic-subscription/auth-lane.js:29-41`의 `activeBoundary`는 모듈 지역 변수입니다. `sdk-boundary.js:27-35`의 `activeSdkBoundary`도 모듈 지역 변수입니다. 한 인스턴스의 override는 다른 인스턴스에 전달되지 않습니다. worker나 별도 프로세스가 없어도 발생합니다.

### 2. builtin의 나중 등록이 probe stream을 교체합니다

- `S/core/resource-loader.js:754-765`: `loadFinalExtensionSet()`은 파일 확장 로드 뒤 `loadExtensionFactories()`를 실행합니다.
- 같은 파일 `:1167-1181`: 활성 builtin factory를 그때 실행합니다.
- 같은 파일 `:1035-1050`: enabled/disabled builtin 설정으로 활성 여부를 정합니다.
- `S/core/extensions/builtin/anthropic-subscription/index.js:55-66,115-119`: builtin은 같은 provider ID에 자체 `streamSimple`을 등록합니다. long-context 변경 때도 다시 등록합니다.
- `S/core/extensions/loader.js:231-237,273-283`: 등록은 호출 순서 번호로 큐에 들어갑니다.
- `S/core/extensions/runner.js:371-388`: bind 시 같은 순서로 재생합니다.
- `S/core/model-runtime.js:983-1008`: 뒤 config의 정의된 값이 앞 config를 덮어씁니다. 따라서 뒤 builtin `streamSimple`이 선택됩니다. 앞 sentinel `apiKey`가 남아 모델 선택은 가능할 수 있지만 stream은 이미 다른 함수입니다.

`loadFinalExtensionSet()`이 반환 확장 목록의 앞에 builtin을 `unshift()`하는 것은 등록 순서를 되돌리지 않습니다. 등록 부작용은 factory 실행 시 이미 발생했습니다. `omitReplacedExtensions()`도 tool/command/flag 이름만 검사하며 provider ID 충돌을 제거하지 않습니다(`S/core/resource-loader.js:81-119`).

최종 builtin stream은 호스트 auth lane을 호출합니다. 호스트 boundary를 따로 주입하지 않았다면 기본 `AuthStorage.create()`를 사용합니다(`auth-lane.js:29-31,46-62`). 이때 격리 agent 디렉터리의 저장소가 비어 있고 환경 OAuth slot도 없으면 정확히 관측된 오류가 납니다. 이 마지막 파일 내용은 읽지 않았습니다.

### 3. 오류는 SDK와 토큰 검사 이전에 납니다

`S/core/extensions/builtin/anthropic-subscription/auth-lane.js:46-64`는 저장소 read 후 `listAccounts()`를 계산합니다. managed lane에서 계정 수가 0이면 즉시 오류를 던집니다.

`queryWithAuthLane()`은 먼저 managed pool을 만들고(`:184-187`), 계정을 선택한 뒤에야 `buildOptions`, `prepareSlot`, `createAttemptMessages`로 갑니다(`:208-228`). SDK query 호출은 `auth-attempt.js:25-29`에 있습니다.

따라서 이 오류는 만료 검사, refresh, 실제 SDK query보다 앞입니다. budget event가 없다는 사실도 이 경로와 맞습니다. 단, event 부재만으로 SDK 호출 0회를 독립적으로 증명하는 것은 아닙니다. 덮어쓰기 경로에서는 budget wrapper 자체도 우회할 수 있기 때문입니다.

### 4. 일반 OAuth 슬롯과 managed account는 다른 목록입니다

- `S/core/auth-storage.js:358-361`: `inMemory()`는 주어진 자료를 메모리 backend에 넣습니다.
- 같은 파일 `:509-510`: `listSlots()`는 pi-ai의 일반 슬롯 함수에 위임합니다.
- `A/auth/pool/slots.js:140-147`: `accounts`가 없거나 비어 있으면 flat OAuth 자료를 슬롯 1개로 투영합니다.
- `S/core/extensions/builtin/anthropic-subscription/accounts.js:10-12,27-38`: managed `listAccounts()`는 `credential.accounts`와 환경 슬롯만 열거합니다. flat OAuth 필드에서 계정을 만들지 않습니다. sentinel slot도 제외합니다.

따라서 fixture의 `stored.type === "oauth"` 검사나 일반 슬롯 1개라는 진단만으로 managed pool이 채워졌다고 결론 내릴 수 없습니다. `test/fixtures/compaction-live-native.ts:27-42`의 공용 loader도 자료를 그대로 `AuthStorage.inMemory()`에 전달합니다.

## 실제 오프라인 관측

세 검사는 resident Bun eval에서 후보의 실제 export를 사용했습니다. 파일, 서버, worker 또는 CLI를 만들지 않았습니다. 공개 문자열 `public-fixture-access`, `public-fixture-refresh`만 사용했습니다. `buildOptions()`가 `OFFLINE_POOL_ACCEPTED`를 던지도록 구성하여 SDK와 refresh 이전에 항상 중단했습니다. query와 refresher에도 실행 시 실패하는 함수를 넣었습니다.

### 검사 A: 같은 저장소 인스턴스에서 자료 형태만 변경

| 입력 | 일반 슬롯 | managed account | store 생성 횟수 | 결과 |
| --- | ---: | ---: | ---: | --- |
| flat OAuth, accounts 없음 | 1 | 0 | 1 | 정확히 `No Anthropic Subscription accounts configured for the managed lane` |
| sentinel 상위 필드 + 공개 login account 1개 | 1 | 1 | 1 | `OFFLINE_POOL_ACCEPTED` |

관측된 query 호출 수는 0입니다. 자료 형태만 바꾸면 같은 lane의 결과가 달라집니다. generic slot count만으로는 원인을 구분할 수 없음을 증명합니다.

### 검사 B: 모듈 소유자만 변경

실제 `createBunExtensionImporter({})`로 subscription index를 로드했습니다. 새 그래프의 auth-lane export와 호스트 auth-lane export를 비교했습니다. 두 factory의 provider config도 안전한 등록 recorder로 받았습니다. factory만 실행했으며 저장소 확인용 OAuth callback이나 provider stream은 실행하지 않았습니다.

```text
differentAuthFunctions = true
differentStreamWrappers = true
graphResult = OFFLINE_POOL_ACCEPTED
nativeResult = authentication_failed: No Anthropic Subscription accounts configured for the managed lane; ...
graphReads = 1
nativeReads = 1
nativeAfterSameOwnerInjection = OFFLINE_POOL_ACCEPTED
```

그래프 lane에는 공개 account가 있는 메모리 저장소를, 호스트 lane에는 빈 메모리 저장소를 넣었습니다. 호스트 lane의 저장소만 같은 공개 account 저장소로 바꾸자 오류가 없어졌습니다. 이 검사는 실제 기본 auth 파일을 열지 않았습니다.

검사 뒤 두 lane을 reset하고 importer를 dispose했습니다. factory가 등록한 shutdown callback도 실행하여 long-context 구독을 해제했습니다.

### 검사 C: 실제 최종 로더의 등록 순서

`DefaultResourceLoader.prototype.loadFinalExtensionSet()`과 실제 `loadExtensionFactories()`, `createExtensionRuntime()`, `loadExtensionFromFactory()`, `drainPendingProviderRegistrations()`를 사용했습니다. 전체 CLI나 loader 생성자는 실행하지 않았습니다. 파일 확장 부분만 공개 sentinel과 식별 가능한 probe stream을 등록하는 factory로 대체했습니다. builtin 부분은 실제 subscription factory를 사용했습니다. settings와 후처리는 메모리 객체로 한정했습니다.

```text
disabled=false:
  order 0 owner=<public-probe>               hasProbeStream=true
  order 1 owner=<builtin:claude-sdk-oauth>    hasProbeStream=false
  chosenProbeStream=false

disabled=true:
  order 0 owner=<public-probe>               hasProbeStream=true
  chosenProbeStream=true
```

두 실행은 builtin 활성 여부만 달랐습니다. 반환 확장 목록 순서가 아니라 실제 큐 순서를 검사했습니다. 종료 callback을 실행하여 구독을 정리했습니다.

## 관측과 추론의 구분

| 주장 | 구분 | 근거 또는 한계 |
| --- | --- | --- |
| attempt 2가 native empty-managed-pool 오류로 끝났습니다. | 기존 관측 | `live-provider/attempt-2.json`: noManagedAccounts=true, http401=false, expired=false, outputTokens=0, cleaned=true |
| SDK budget event가 기록되지 않았습니다. | 기존 관측 | 영수증 boundary 없음, `attempt-2-analysis.md`의 명시적 기록 |
| 기본 최종 로더에서 builtin이 probe 등록 뒤에 옵니다. | 이번 실행 관측 + 소스 | 검사 C |
| 같은 파일의 그래프 lane과 호스트 lane은 인증 override를 공유하지 않습니다. | 이번 실행 관측 | 검사 B |
| generic slot 1개와 managed account 0개가 공존할 수 있습니다. | 이번 실행 관측 | 검사 A |
| attempt 2의 최종 stream은 호스트 builtin이었을 가능성이 높습니다. | 소스 기반 추론 | 기본 활성 조건이면 등록 경로가 이를 선택합니다. 영수증에는 최종 함수·설정 식별자가 없습니다. |
| attempt 2에서 lane이 실제로 빈 파일 저장소를 열었습니다. | 미관측 추론 | 기본 호스트 boundary의 동작입니다. 실제 파일을 열거나 계측하지 않았습니다. |
| 당시 실자료가 flat OAuth였습니다. | 미확인 | 실제 자료를 읽지 않았습니다. 일반 슬롯 1개라는 메타데이터는 두 형태를 구분하지 못합니다. |
| 토큰 만료, HTTP 401 또는 로그인 거절이 원인입니다. | 근거 없음 | 해당 오류는 그 검사 전이며 영수증도 이를 관측하지 않았습니다. |
| USER 누락이 인증 원인입니다. | 근거 없음 | 관련 관측은 privacy 진단뿐입니다. |

## 가장 작은 수정 제안

제품 코드나 후보를 바꿀 필요는 없습니다. **probe의 격리 설정에서 `disabledBuiltinExtensions: ["claude-sdk-oauth"]`를 지정하여 경쟁 builtin 등록을 제외하는 것**이 현재 구조에서 가장 작은 수정입니다. provider ID인 `anthropic-subscription`이 아니라 **builtin ID인 `claude-sdk-oauth`**를 사용해야 합니다. 키의 실제 getter는 `S/core/settings-manager.js:1616-1620`입니다.

이렇게 하면 probe가 등록한 실제 native stream wrapper, 메모리 auth lane, SDK budget wrapper가 같은 확장 그래프에 남습니다. 기존 sentinel과 모델 선택 구조를 유지할 수 있습니다. `noExtensions`만으로는 builtin factory를 제외하지 못합니다(`resource-loader.js:555-561,754-765`).

단, 이 변경만으로 flat OAuth 문제까지 고쳐지지는 않습니다. 실제 요청 전에 같은 그래프의 `accounts.listAccounts(await credentials.read(provider), () => undefined)`로 managed account 수를 확인해야 합니다. 0개라면 일반 슬롯 수를 성공 기준으로 쓰지 말아야 합니다. flat 입력을 지원해야 한다면 probe 전용 메모리 store에서 공개 검증을 거친 일반 슬롯을 managed `accounts` 형태로 정규화하는 별도 최소 수정이 필요합니다. 이 진단에서는 그런 입력이 실제로 있었다고 가정하거나 공유 인증 자료를 고치지 않았습니다.

앞선 compaction 구현은 `ModelRuntime.create({credentials})`와 호스트 auth-lane 주입 뒤 `createCliRuntimeFactory()`로 실제 builtin을 등록합니다(`test/fixtures/compaction-live-native.ts:79-91,123-132`). 따라서 현재 파일 확장 그래프와 호스트 builtin 사이의 소유자 분리를 피합니다. 그 성공 사례는 현재 probe에서 같은 인스턴스를 쓴다는 증거가 아닙니다.

## 남은 한 가지 판별 테스트

남은 실제 attempt를 사용하지 말고 기존 `turn-stats-live-boundary.contract.test.ts`에 대한 후속 작업에서 **최종 로더 등록을 포함하는 오프라인 회귀 검사 한 개**를 수행하는 것이 적절합니다.

1. 실제 auth 파일 없이 managed `accounts` 1개를 가진 공개 fixture store를 사용합니다.
2. 실제 확장 importer와 최종 등록 큐를 통해 probe를 로드합니다. 실 SDK load/query 경로는 인프로세스 대역으로 차단합니다.
3. 최종 `streamSimple` 소유자, 그래프·호스트 createStore 횟수, managed account 수, budget recorder 호출 수만 기록합니다. 값이나 경로는 기록하지 않습니다.
4. builtin 활성 상태와 `disabledBuiltinExtensions=["claude-sdk-oauth"]` 상태를 비교합니다.
5. 활성 상태에서 builtin stream 선택·probe store 미사용, 제외 상태에서 probe stream 선택·probe store 사용·budget recorder 1회를 요구합니다. 두 번째 호출은 예산 오류로 막혀야 합니다. flat fixture도 같은 검사 안에서 account 0개로 조기 실패시킵니다.

현재 contract는 `registerProvider`에서 ID만 저장하고 최종 stream을 실행하지 않습니다. 이어서 `sdk.getSdkBoundary().query()`를 직접 호출합니다(`test/contract/turn-stats-live-boundary.contract.test.ts:40-52`). 이 검사는 budget 함수 자체는 검증하지만 실제 로더의 뒤 등록이나 stream-to-auth 연결은 검증하지 않습니다.

등록 소유자와 managed account 수를 함께 계측하면 두 재현 경로를 구분할 수 있습니다. 추가 실제 인증 시도는 이 진단의 완료 조건이 아닙니다.
