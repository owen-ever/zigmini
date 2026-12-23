# OMO v5.1.188 엔진을 업스트림 소스에서 묶는 방법
읽기만 했습니다. 빌드, 설치, 시험은 하지 않았습니다. `확인됨`은 이 세션에서 파일과 줄을 열었거나 읽기 전용 명령을 실행했다는 뜻입니다. "이 순서로 하면 된다"는 결론은 실제로 묶어 보기 전까지 `추정`입니다.

## 핵심 결론
- 가장 가까운 업스트림 선례는 `omob`입니다. senpi를 소스에서 묶고 OMO에 바꿔 끼운 뒤 단일 실행 파일을 만듭니다. (확인됨, `omo-188:script/build-omob.ts:448-476`, `omo-188:script/build-omob.ts:595-596`)
- 게이트웨이에는 단일 실행 파일이 아니라 npm과 같은 모양의 꾸러미(tgz)가 맞습니다. senpi 꾸러미와 `omo-ai` 꾸러미를 따로 묶고 설치 때 연결하는 방법을 권합니다. (추정, 근거는 3절과 4절)
- 네이티브 파일은 다시 컴파일하지 않아도 됩니다. npm의 같은 버전 senpi 꾸러미에 들어 있는 파일을 재사용할 수 있습니다. (추정, 1.3절)
- 라이선스에서 가장 큰 걸림돌은 `omo-ai` 안의 독점 파일 `runtime/bunshin-ts/sdk.js`입니다. 수정한 OMO 꾸러미를 배포하기 전에 처리 방법을 정해야 합니다. (6절)

## 1. senpi 꾸러미
### 1.1 명령 순서
업스트림 발행 작업의 순서입니다. (확인됨)
1. 태그 `v2026.12.23-4`를 받습니다. 작업은 태그 커밋이 아니면 발행을 거부합니다. `senpi-188:.github/workflows/publish-npm.yml:143`
2. `npm install --ignore-scripts --no-audit --no-fund` `senpi-188:.github/workflows/publish-npm.yml:179`
3. 네이티브 파일을 제자리에 복사합니다. `senpi-188:.github/workflows/publish-npm.yml:202-251`
4. `npm run build` `senpi-188:.github/workflows/publish-npm.yml:264-265`
5. `node scripts/publish.mjs --pack-dir=<폴더> --require-native-prebuilds=... --require-socket-secret-bridge=...` `senpi-188:.github/workflows/publish-npm.yml:292-294`

`--pack-dir`은 발행하지 않습니다. 꾸러미마다 tgz를 만들고 sha256을 `manifest.json`에 적습니다. (확인됨, `senpi-188:scripts/publish.mjs:212-227`) 다만 npm 레지스트리에 이름과 버전을 묻습니다. 그래서 네트워크가 필요합니다. (확인됨, `senpi-188:scripts/publish.mjs:181`, `senpi-188:scripts/publish.mjs:196`)

`npm run build`만 하고 바로 `npm pack`을 하면 npm 판과 다릅니다. 발행 준비가 다음을 더 합니다. (확인됨)
- `pi-client`, `pi-protocol`, `senpi-machine-ops`를 `vendor/`에 넣고 import를 상대 경로로 바꿉니다. `senpi-188:scripts/prepare-senpi-bundled-workspaces.mjs:9-12`
- 의존성을 `npm:@code-yeongyu/senpi-ai@<버전>` 같은 별칭으로 바꿉니다. `senpi-188:scripts/prepare-senpi-publish-manifest.mjs:23-42`
- 이 준비는 체크아웃의 `package.json`과 `dist`를 고칩니다. 버려도 되는 체크아웃에서만 해야 합니다. `senpi-188:scripts/prepare-senpi-bundled-workspaces.mjs:156-158`
### 1.2 먼저 묶을 작업 공간과 도구
- 순서: chord, (tui, pty, telemetry, protocol, realm-registry), (ai, client, machine-ops), agent, sqlite-node, coding-agent, server. 괄호 안은 동시에 돕니다. (확인됨, `senpi-188:scripts/build-all.mjs:29-37`, `senpi-188:scripts/build-all.mjs:76`)
- coding-agent는 `tsgo`로 JS와 `.d.ts`를 만들고, 자산을 복사하고, esbuild로 `dist/bundle`을 만듭니다. (확인됨, `senpi-188:packages/coding-agent/package.json:192-193`)
- `codemode`는 JS 빌드가 없는 소스 꾸러미입니다. 묶을 때만 별도 준비를 거칩니다. (확인됨, `senpi-188:scripts/publish.mjs:31`, `senpi-188:scripts/publish.mjs:118-121`)

| 도구 | 버전 | 근거 (확인됨) |
|---|---|---|
| Node.js | 24 이상, CI는 24 | `senpi-188:package.json:93`, `senpi-188:.github/workflows/publish-npm.yml:166` |
| Bun | CI는 1.5.0 | `senpi-188:.github/workflows/publish-npm.yml:173` |
| tsgo | `7.0.0-dev.20260707.2`, npm으로 받음 | `senpi-188:package.json:76` |
| TypeScript, esbuild | 7.1.2, 0.28.2 | `senpi-188:package.json:87`, `senpi-188:package.json:79` |
| Rust | 네이티브 파일을 직접 만들 때만, `stable` | `senpi-188:rust-toolchain.toml:2` |

이 맥에는 Bun 1.4.2, Node 25.5.0, npm 11.11.1이 있습니다. (확인됨, 버전 명령) CI와 맞추려면 Bun 1.5.0이 따로 필요합니다. 1.4.2로도 되는지는 모릅니다.

모델 목록은 태그 안에 46개 파일로 들어 있습니다. (확인됨, `git ls-files packages/ai/src/providers/data`) 일반 빌드는 이 파일을 복사만 합니다. 모델 목록을 새로 받지 않습니다. (확인됨, `senpi-188:packages/ai/package.json:93`)
### 1.3 네이티브 파일
- 태그에는 `senpi_pty`의 darwin-arm64 판만 들어 있습니다. 다른 플랫폼의 pty, 모든 `senpi_grep`, Windows `socket-secret`은 없습니다. tui용 파일은 여섯 플랫폼 모두 있습니다. (확인됨, `git ls-files`)
- grep 파일이 없으면 `rg`로 대신합니다. (확인됨, `senpi-188:.github/workflows/publish-npm.yml:235-236`)
- Windows `socket-secret`은 대신할 방법이 없습니다. 없으면 발행을 막습니다. (확인됨, `senpi-188:.github/workflows/publish-npm.yml:221-222`)
- 설치된 p164에는 여섯 플랫폼의 grep과 pty, 두 Windows 판 `socket-secret`이 모두 있습니다. (확인됨, 폴더 목록) 같은 버전 `2026.12.23-4`도 npm에 있습니다. (확인됨, 레지스트리 GET)
- 그래서 우리 수정이 Rust 코드를 건드리지 않으면, npm의 같은 버전에서 네이티브 파일만 꺼내 쓰는 편이 쉽습니다. (추정)
### 1.4 꾸러미에 들어가는 것
`files`는 `dist/bundle`, `.d.ts`, 테마, 이미지, HTML 내보내기 자산, 이미지 생성 스킬, 문서, 예제, 네이티브 파일, `CHANGELOG.md`입니다. (확인됨, `senpi-188:packages/coding-agent/package.json:168-188`) 발행 때 `vendor`가 더해집니다. (확인됨, `senpi-188:scripts/prepare-senpi-publish-manifest.mjs:55`)
`.map`과 `dist/experimental`은 빠집니다. 번들 밖의 `.js`도 목록에 없습니다. 예외는 `template.js`와 `export-html/vendor`입니다.
npm의 `2026.12.23-4`는 3,698개 파일, 81,171,240바이트입니다. (확인됨, 레지스트리 GET)
### 1.5 절대 경로, 시각, 재현성
- p164의 `dist/bundle`에서 빌드 기계의 홈 폴더나 임시 폴더 절대 경로는 나오지 않았습니다. (확인됨, grep)
- 번들러는 기준 폴더를 저장소 뿌리로 두고 소스 맵을 끕니다. (확인됨, `senpi-188:scripts/build-coding-agent-bundle.mjs:98`, `senpi-188:scripts/build-coding-agent-bundle.mjs:123`)
- 반대로 darwin용 `.node` 파일에는 빌드한 기계의 홈 폴더 절대 경로가 남아 있습니다. (확인됨, grep) 우리가 직접 컴파일해 배포하면 우리 홈 경로가 남을 수 있습니다. (추정)
- 번들 안의 시각 `2026-12-19T02:24:44.784Z`는 빌드 시각이 아닙니다. 모델 목록 파일의 `generatedAt` 값입니다. (확인됨, `senpi-164:packages/ai/src/providers/data/.manifest.json:1`)
- `runtime-manifest.json`의 `buildId`는 번들 파일 내용의 sha256 앞 16자입니다. (확인됨, `senpi-188:scripts/build-coding-agent-bundle.mjs:181-194`)
- 엔진은 실행용 사본의 이름을 `buildId`와 설치 위치로 정합니다. (확인됨, `senpi-188:packages/coding-agent/src/runtime-snapshot/enter.ts:62-72`) 번들 파일만 고치고 `buildId`를 그대로 두면 옛 사본이 돌 수 있습니다. 소스 빌드는 값을 새로 계산하므로 이 위험이 없습니다. (추정)
- 다시 묶어 npm 판과 바이트를 비교하는 senpi 검사는 `scripts`, `.github`, `docs` 검색에서 찾지 못했습니다. 있는 것은 tgz의 sha256과 npm 출처 증명입니다. 고치지 않은 태그를 먼저 묶어 npm 판과 비교하는 시험을 권합니다.

## 2. omo-ai 꾸러미
### 2.1 만드는 순서
1. `bun install --frozen-lockfile --ignore-scripts` (확인됨, `omo-188:.github/workflows/publish.yml:2228`)
2. `bun run build:omo-native` (확인됨, `omo-188:.github/workflows/publish.yml:2328`)
3. 서명한 `omo-keychain`을 `bin/darwin/`에 넣습니다. (확인됨, `omo-188:.github/workflows/publish.yml:2340-2346`)
4. `node script/verify-omo-ai-payload.mjs --release`로 검사합니다. (확인됨, `omo-188:.github/workflows/publish.yml:2367`)
5. `packages/omo-native`에서 꾸러미를 만듭니다. 업스트림은 여기서 바로 발행합니다. 우리는 `npm pack --ignore-scripts`로 바꾸면 됩니다. (추정)

CI 도구는 Bun 1.5.0, Node 24, npm 11.18.0입니다. (확인됨, `omo-188:.github/workflows/publish.yml:2217-2225`) `build:omo-native` 사슬에서는 Rust 명령을 보지 못했습니다. Rust 1.99.0은 데스크톱 엔진용입니다. (추정, `omo-188:rust-toolchain.toml:2`, `omo-188:script/omob-desktop-engine.ts:157`)
### 2.2 `build:omo-native`가 하는 일 (확인됨)
- `lsp-daemon/dist`, `ast-grep-mcp/dist/cli.js`, 브라우저 스킬의 `omowright`가 없으면 먼저 만듭니다. `omo-188:script/build-omo-native.ts:103-115`
- 임시 폴더에서 `build:senpi-plugin:native`를 돌립니다. 이 사슬은 LSP와 ast-grep 준비, x-search 스킬, 확장 번들, 실행 명세, 스킬 동기화, 지시문 검사, 설치기 순서입니다. `omo-188:package.json:139`
- `runtime/dag`를 복사하고 `category-coverage`와 `task-config`를 `bun build`로 묶습니다. `omo-188:script/build-omo-native.ts:167-174`
- `extensions`, `skills`, `skills-conditional`, `runtime`, 정해진 뿌리 파일 8개, `scripts/install.mjs`만 옮깁니다. `omo-188:script/build-omo-native.ts:31-44`
- 확장 번들은 `packages/omo-senpi`와 그 작업 공간 의존성을 합친 결과입니다. 입력 파일 목록은 `packages/omo-senpi/bundle-inputs.json`에 있습니다. `omo-188:packages/omo-senpi/plugin/scripts/build-stamp.mjs:21`

받는 것: npm 의존성, `lsp-daemon`의 `npm ci`(`omo-188:package.json:147`), git 하위 모듈 3개(`omo-188:.gitmodules:1-12`)입니다. 하위 모듈은 필수 모드에서 3번 실패하면 빌드가 멈춥니다. (확인됨, `omo-188:packages/omo-codex/plugin/scripts/materialize-shared-upstreams.mjs:42-62`) GitHub의 자동 소스 zip에는 git 정보가 없으므로 `git clone`이 필요합니다. (추정)
### 2.3 비밀 값과 서명
- `omo-ai` 내용 자체를 묶는 단계에는 비밀 값이 없습니다. (확인됨, `omo-188:.github/workflows/publish.yml:2326-2328`)
- 예외는 macOS `omo-keychain`입니다. 업스트림은 Developer ID 인증서와 Apple 공증 키로 서명합니다. (확인됨, `omo-188:.github/workflows/publish-platform.yml:432-441`)
- 이 파일은 `--release` 검사에서만 필수입니다. (확인됨, `omo-188:script/verify-omo-ai-payload.mjs:51-55`)
- 서명된 파일이 릴리스에 `omo-keychain-darwin-universal`(193,376바이트)로 있습니다. (확인됨, `gh release view`) 업스트림도 sha256을 확인하고 이 파일을 다시 쓰는 경로가 있습니다. (확인됨, `omo-188:.github/workflows/publish.yml:2350-2363`)
### 2.4 `senpi-patch.mjs`가 바꾸는 것 전부
| 순서 | 바꾸는 것 | 실제 효과 | 근거 (확인됨) |
|---|---|---|---|
| 1 | `omo-ai/bin/omo.js`의 첫 줄을 `#!/bin/sh`로 바꿈. macOS, Linux만 | Node 없이 Bun으로 시작 | `omo-188:packages/omo-native/bin/lib/bun-bin-shim.js:36-60`, `omo-188:packages/omo-native/bin/lib/bun-bin-shim.js:124` |
| 2 | Bun 전역 설치의 옛 실행 껍데기를 링크로 되돌림 | 게이트웨이 설치는 해당 없음(추정) | `omo-188:packages/omo-native/bin/lib/bun-bin-shim.js:62-84` |
| 3 | `plugin/daemon-launch-spec.json`에서 남의 쓰기 권한을 뺌 | 권한만 바뀜 | `omo-188:packages/omo-native/bin/lib/launch-spec-mode.js:26-43` |
| 4 | senpi 아래 `css-tree`의 데이터를 파일 안에 넣음 | `css-tree`가 없으면 아무 일도 안 함 | `omo-188:packages/omo-native/bin/lib/compile-safe-engine.js:24-30` |
| 5 | senpi 폴더에 `.omo-engine-prepared`를 씀 | 표시 파일 | `omo-188:packages/omo-native/bin/lib/engine-prepare.js:13-15` |

senpi의 동작 코드를 고치는 항목은 이제 없습니다. p164와 p79의 최상위에는 `css-tree`가 없습니다. (확인됨, 폴더 목록) 따라서 4번은 지금 효과가 없습니다. 게이트웨이는 이미 `--ignore-scripts`로 설치하므로 설치 직후에는 이 스크립트가 돌지 않습니다. (확인됨, `src/engine/install.ts:162`) 실행기가 첫 실행 때 senpi를 준비합니다. (확인됨, `omo-188:packages/omo-native/bin/lib/engine-prepare.js:22-28`) 소스 빌드가 따로 재현할 것은 없습니다. (추정)
### 2.5 p164와 소스 비교
5.1.164 소스와 p164를 비교했습니다. (확인됨, `diff`, `cmp`)
- git이 추적하는 `plugin/extensions`, `plugin/runtime` 파일은 모두 npm 판과 바이트가 같습니다. `omo.js`와 `omo-task.js`도 같습니다.
- git에 없고 빌드가 만드는 것은 `runtime/ast-grep-mcp`, `runtime/category-coverage`, `runtime/lsp-daemon`, `runtime/task-config`, 모든 `skills`, `skills-conditional/x-search`, `CHANGELOG.md` 사본입니다.
- `bin/`에서 npm에만 있는 파일은 `darwin/omo-keychain` 하나입니다.
- 업스트림에는 새로 묶은 결과를 바이트로 비교하는 검사가 있습니다. `omo-188:packages/omo-senpi/plugin/scripts/check-extension-current.mjs:9-19`
- 규칙도 "같은 소스는 모든 기계에서 같은 바이트"입니다. `omo-188:packages/omo-senpi/plugin/scripts/AGENTS.md:56`

따라서 `build-extension.mjs --check`가 수정 전 도구 검증에 알맞습니다. (추정)

## 3. senpi와 omo-ai를 잇는 방법
`omo-ai`는 senpi를 정확한 버전 하나로 고정합니다. (확인됨, `omo-188:packages/omo-native/package.json:39`)

| 방법 | 업스트림 선례 | 판단 |
|---|---|---|
| tgz와 `overrides` | `local-release.mjs`가 npm과 Bun에서 씁니다. `senpi-188:scripts/local-release.mjs:235-238`, `senpi-188:scripts/local-release.mjs:258-268` | 권장 후보(추정) |
| `node_modules`에서 직접 바꿔 끼우기 | `omob`이 씁니다. `omo-188:script/omob-senpi-swap.ts:63-94` | 빌드 때 유용 |
| 개인 레지스트리 | 업스트림 선례는 찾지 못했습니다. 게이트웨이 설치기는 `ZIGMINI_REGISTRY_URL`을 받습니다. `src/engine/install.ts:153` | 서버를 운영해야 함 |

지킬 점입니다.
- senpi 하나만 바꾸면 안 됩니다. 형제 꾸러미가 같은 버전 이름으로 npm에서 내려와 새 엔진과 옛 형제가 섞입니다. (확인됨, `omo-188:script/omob-senpi-install.ts:66-71`)
- 바꿀 이름은 `@earendil-works/pi-ai`, `pi-agent-core`, `pi-tui`, `pi-pty`, `pi-telemetry`, `pi-realm-registry`와 `@code-yeongyu/senpi-codemode`입니다. (확인됨, `senpi-188:scripts/registry-packages.mjs:5-14`)
- chord는 업스트림 pi의 npm 판을 그대로 씁니다. (확인됨, `senpi-188:scripts/registry-packages.mjs:1-3`)
- Bun은 뿌리 의존성인 `file:` tgz를 `overrides`에도 적으면 끝나지 않은 적이 있습니다. 뿌리는 `dependencies`에, 나머지는 `overrides`에만 적습니다. (확인됨, `senpi-188:scripts/local-release.mjs:249-252`)
- 우리 경우 뿌리는 `omo-ai`이고 senpi와 형제는 `overrides`에 갑니다. 이 모양 그대로의 선례는 없으므로 시험이 필요합니다. (추정)
- 수정한 꾸러미는 다른 버전 이름을 쓰는 편이 안전합니다. 같은 이름이면 npm 판과 구별할 수 없습니다. (추정)

업스트림의 개발 방식입니다.
- senpi: `pi-test.sh`가 `tsx`로 `src/cli.ts`를 바로 실행합니다. (확인됨, `senpi-188:pi-test.sh:59`)
- `from-source-config-guard`는 소스 연결 설정이 아닙니다. 소스에서 실행한 엔진이 실제 사용자 설정 폴더를 쓰면 경고를 돌려주는 안전장치입니다. (확인됨, `senpi-188:packages/coding-agent/src/from-source-config-guard.ts:19-23`)
- OMO: `bun run omob --senpi-ref <ref> --omo-ref <ref>`가 두 저장소를 함께 묶습니다. (확인됨, `omo-188:docs/reference/omob-dev-binary.md:8-13`)
- `omob`은 `--senpi-url`로 다른 senpi 저장소를 받습니다. OMO 주소는 고정입니다. 수정은 커밋이어야 합니다. (확인됨, `omo-188:script/build-omob.ts:552`, `omo-188:script/build-omob.ts:315-324`)

## 4. GitHub 릴리스 실행 파일
### 4.1 만드는 방법 (확인됨)
- `script/build-binaries.ts`는 이 파일을 만들지 않습니다. `oh-my-opencode` 플랫폼 꾸러미용 작은 JS 실행기를 씁니다. `omo-188:script/build-binaries.ts:251-260`
- 실제 도구는 `script/build-omo-binary.ts`입니다. `omo-188:.github/workflows/publish-platform.yml:1216-1219`
- 플러그인, 자산, 네이티브 파일을 모아 `bun build --compile`로 하나로 묶습니다. `omo-188:script/build-omo-binary.ts:711-727`
- 압축과 이름 줄이기, `--bytecode`를 켭니다. `omo-188:script/senpi-worker-compile.ts:7-16`
- `omo-runtime-capabilities.json`은 같은 스크립트가 씁니다. `omo-188:script/build-omo-binary.ts:691`
- `SHA256SUMS`는 빌드 때 줄을 더하고, 발행 때 `omo-*` 전체로 다시 만듭니다. `omo-188:script/build-omo-binary.ts:740`, `omo-188:.github/workflows/publish.yml:3152`
### 4.2 게이트웨이 요구와 비교
| 요구 | 실행 파일 | 근거 |
|---|---|---|
| `--mode rpc`, `--listen unix://`, `--session-dir`, `-e` | 같은 senpi 명령 해석기를 씁니다. 받아들일 것으로 봅니다(추정) | `senpi-188:packages/coding-agent/src/cli/args.ts:168`, `senpi-188:packages/coding-agent/src/cli/args.ts:239`, `senpi-188:packages/coding-agent/src/cli/args.ts:276`, `senpi-188:packages/coding-agent/src/cli/args.ts:364`, `omo-188:packages/omo-native/compile-entry.ts:520-524` |
| 기본 플러그인 | 실행기가 `--extension <플러그인>`을 앞에 붙입니다(확인됨) | `omo-188:packages/omo-native/compile-args.ts:79-87` |
| 바깥 TS 확장 파일 | Bun 실행 파일도 읽는 경로가 있습니다. 실제 확장은 시험해야 합니다(추정) | `senpi-188:packages/coding-agent/src/core/extensions/loader.ts:197-200` |
| `bun omo.js ...`로 실행 | 맞지 않습니다. 설치판에서 게이트웨이는 JS 파일 경로를 Bun에 넘깁니다(확인됨) | `src/engine/omo-ai.ts:60-62` |
| 버전 줄 검사 | 맞지 않습니다. 실행 파일은 괄호 안에 `; scheme ...`을 더 씁니다(확인됨) | `omo-188:packages/omo-native/compile-entry.ts:99-102`, `src/engine/install.ts:171` |
| 데몬 찾기 | 맞지 않습니다. `node_modules/@code-yeongyu/senpi/dist/` 경로를 찾습니다(확인됨) | `src/engine/omo-ai.ts:38-41` |
| 설치 파일 패치 | 맞지 않습니다. JS가 파일로 나뉘어 있지 않습니다(추정) | `src/engine/install.ts:119-127` |

실행 파일은 실행할 때 `<omo 홈>/binary-runtime/<버전>/`에 자신을 풀어 놓습니다. (확인됨, `omo-188:packages/omo-native/compile-entry.ts:531-549`) 게이트웨이의 엔진 폴더 하나로 정하는 규칙과 부딪힙니다. (추정)

결론: 릴리스 파일을 그대로 쓰는 것은 우리 수정이 빠지므로 대체할 수 없습니다. 고친 소스로 실행 파일을 직접 묶는 길은 있습니다. 그러면 게이트웨이의 실행, 버전 검사, 데몬 찾기를 함께 고쳐야 하고 약 230MB 파일이 됩니다. (추정)

## 5. Windows
### 5.1 묶을 때
- `bunfig.win2*.toml`은 빌드 설정이 아닙니다. Windows CI의 시험 묶음 설정입니다. (확인됨, `omo-188:bunfig.win2.toml:1-3`, `omo-188:.github/workflows/ci.yml:408`)
- senpi npm 꾸러미는 우분투 한 곳에서 묶고 모든 플랫폼에 씁니다. (확인됨, `senpi-188:.github/workflows/publish-npm.yml:116`) JS 부분은 Windows에서 다시 묶을 필요가 없습니다. (추정)
- `win32` 전용 빌드 명령은 tui 네이티브 파일을 만듭니다. 결과는 태그에 이미 있습니다. (확인됨, `senpi-188:package.json:24`)
- OMO 실행 파일은 Windows x64를 Windows 기계에서, arm64를 Linux에서 묶습니다. (확인됨, `omo-188:.github/workflows/publish-platform.yml:949-951`)
- 입력 추적 스크립트는 Windows에서 돌지 않습니다. 일반 빌드에는 필요 없습니다. (확인됨, `omo-188:packages/omo-senpi/plugin/scripts/AGENTS.md:40`)
### 5.2 돌릴 때
- Git Bash는 필수가 아닙니다. 없으면 함께 오는 셸을 씁니다. (확인됨, `senpi-188:packages/coding-agent/docs/windows.md:3`) 그 셸은 선택 의존성 `senpi-shell-win32-*`입니다. (확인됨, `senpi-188:packages/coding-agent/package.json:281-284`)
- 명령줄에는 계속 `unix://` 값을 줍니다. 엔진이 논리 경로와 `<socket>.secret`에서 named pipe 이름을 만듭니다. (확인됨, `senpi-188:packages/coding-agent/docs/rpc.md:1687-1688`, `senpi-188:packages/coding-agent/docs/rpc.md:638-639`)
- pipe는 언제나 인증 절차를 거칩니다. 이전 판 pipe 호스트에는 이 판 클라이언트가 붙지 못합니다. (확인됨, `senpi-188:packages/coding-agent/docs/rpc.md:1694-1700`)
- 돌고 있는 호스트를 새 호스트로 넘기는 기능은 Windows에서 거부됩니다. (확인됨, `senpi-188:packages/coding-agent/src/modes/rpc/host-handoff.ts:34`)
- 경로 길이: p164에서 `node_modules` 아래 가장 긴 상대 경로는 124자입니다. (확인됨, 측정) 260자 한도 안내나 `longpaths` 설정은 두 저장소 검색에서 찾지 못했습니다. 설치 앞부분을 짧게 두는 것이 안전합니다. (추정)
### 5.3 비교
| | 사용자 PC에서 묶기 | 미리 묶은 꾸러미 받기 |
|---|---|---|
| 도구 | Git, Node 24, npm, Bun 1.5.0 | Bun |
| 네트워크 | 두 저장소, npm 개발 의존성, 하위 모듈 3개 | 꾸러미와 npm 실행 의존성 |
| 실패 지점 | 도구 버전, 긴 경로, 백신, 하위 모듈 | 다운로드, sha256 |
| 라이선스 | 수정본을 직접 배포하지 않음 | 6절의 (b), (c) 의무가 생김 |

senpi는 미리 묶어 주는 쪽을 권합니다. OMO는 6절의 독점 파일 문제를 정한 뒤 고릅니다. (추정)

## 6. 라이선스
아래 해석은 모두 `추정`이며 법률 자문이 아닙니다. 인용문은 `확인됨`입니다.
### 6.1 근거 문장
- senpi: "The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software." `senpi-188:LICENSE:13-14`
- senpi 안의 LinkeDOM: "provided that the above copyright notice and this permission notice appear in all copies." `senpi-188:NOTICE.md:13-14`
- OMO 허락: "to use, copy, distribute, make available, and prepare derivative works of the software" `omo-188:LICENSE.md:21`
- OMO Limitations: "You may use or modify the software only for your own internal business purposes or for non-commercial or personal use. You may distribute the software or provide it to others only if you do so free of charge for non-commercial purposes. You may not alter, remove, or obscure any licensing, copyright, or other notices of the licensor in the software. Any use of the licensor's trademarks is subject to applicable law." `omo-188:LICENSE.md:26-29`
- OMO Notices: "You must ensure that anyone who gets a copy of any part of the software from you also gets a copy of these terms. If you modify the software, you must include in any modified copies of the software a prominent notice stating that you have modified the software." `omo-188:LICENSE.md:43-45`
- 독점 파일 예외: "may be distributed with this agreement attached, as built or bundled into the build output of the omo-ai and omo-senpi packages, inside those packages and their source repositories; this permission covers only those copies and grants no other right." `omo-188:packages/omo-senpi/vendor/bunshin-ts/LICENSE:18-20`
- 독점 파일 금지: "modify, merge, adapt, translate, or create derivative works of the software" `omo-188:packages/omo-senpi/vendor/bunshin-ts/LICENSE:35`
### 6.2 경우별 판단
| 경우 | 허용 여부 | 해야 할 일 | 기대는 문장 |
|---|---|---|---|
| (a) npm 순정판을 받아 사용자 컴퓨터에서 고침 | 비상업, 개인 용도면 허용 | 고지를 지우지 않음. 수정 표시를 남김 | `omo-188:LICENSE.md:26-27`, `omo-188:LICENSE.md:44-45` |
| (b) 고친 senpi 배포 | 허용. 유료도 막지 않음 | MIT 전문과 저작권 줄, `NOTICE.md`, 합쳐진 다른 라이브러리의 고지를 넣음 | `senpi-188:LICENSE:6-11`, `senpi-188:LICENSE:13-14` |
| (c) 고친 OMO 배포 | SUL 부분은 무료이고 비상업이면 허용. 독점 부분은 불확실 | 라이선스 전문, 눈에 띄는 수정 표시, 기존 고지 유지 | `omo-188:LICENSE.md:27-29`, `omo-188:LICENSE.md:43-45` |

지금 게이트웨이는 `ZIGMINI-MODIFIED.md`에 고친 파일 목록과 라이선스를 씁니다. (확인됨, `src/engine/install.ts:137-141`) (a)의 수정 표시로 알맞습니다. (추정) 지금 패치 대상 `omo-ai` 파일 10개에 `bunshin-ts`는 없습니다. (확인됨, `SCRATCH/maps/filemap.json`)
### 6.3 놓치기 쉬운 점
- senpi 번들러는 `legalComments: "none"`으로 고지 주석을 지웁니다. (확인됨, `senpi-188:scripts/build-coding-agent-bundle.mjs:116`) npm의 p164 senpi 폴더에는 `LICENSE`도 `NOTICE`도 없습니다. (확인됨, 폴더 목록) 우리가 배포하면 직접 넣어야 합니다. (추정)
- p164 `omo-ai`에는 SUL 전문 파일이 없습니다. `plugin/LICENSE`는 LSP 연결 부분만 다루는 MIT입니다. (확인됨, `p164:omo-ai/plugin/LICENSE:5-8`) 저장소의 `LICENSE.md`를 넣어야 합니다. (추정)
- 독점 코드는 p164와 v5.1.188의 `runtime/bunshin-ts/sdk.js`에 있습니다. 라이선스 표시는 `plugin/extensions`와 `plugin/runtime`에서 이 파일에만 나왔습니다. (확인됨, grep) NOTICE도 독점이라고 적습니다. (확인됨, `omo-188:packages/omo-senpi/plugin/NOTICE:7`)
- 이 파일을 고치지 않고 고친 `omo-ai` 안에 둘 때도 예외가 적용되는지는 문장만으로 정하기 어렵습니다. 이름이 다른 꾸러미로 옮기면 더 불확실합니다. (추정)
- 선택지는 세 가지입니다. 저작권자에게 허락을 받거나, 이 파일을 뺀 꾸러미를 만들거나, OMO는 사용자 컴퓨터에서 묶습니다. 빼면 업스트림 필수 파일 검사가 실패합니다. (확인됨, `omo-188:script/verify-omo-ai-payload.mjs:34-35`)
- `THIRD-PARTY-NOTICES.md`는 `oh-my-opencode` 뿌리 꾸러미의 목록입니다. (확인됨, `omo-188:THIRD-PARTY-NOTICES.md:3`) `omo-ai` 배포에 충분하다고 볼 수 없습니다. (추정)
- `CLA.md`는 업스트림에 기여할 때만 해당합니다. (추정, `omo-188:CLA.md:10`)
- 상표는 SUL이 따로 허락하지 않습니다. 배포 이름에 공식판으로 보이는 이름을 쓰지 않는 편이 안전합니다. (추정, `omo-188:LICENSE.md:29`)

## 7. 드는 시간과 위험
시간은 2026-12-23 릴리스의 업스트림 CI 기록입니다. (확인됨, `gh run view`) 이 맥에서 걸리는 시간은 재지 않았습니다.

| 단계 | CI 실제 시간 | 제한 시간 | 결과 크기 | 위험 |
|---|---|---|---|---|
| senpi 설치, 빌드, 묶기 | 2분 9초 | 60분 `senpi-188:.github/workflows/publish-npm.yml:120` | 81.2MB, 3,698개 파일 | 낮음. 우리 수정의 충돌은 별개 |
| senpi 네이티브 직접 빌드 | 재사용해서 측정값 없음 | 75분 `senpi-188:.github/workflows/native-prebuilds.yml:276` | 플랫폼별 파일 | 높음. 피할 수 있음 |
| OMO `publish-main` 전체 | 4분 18초 | 30분 `omo-188:.github/workflows/publish.yml:2190` | p164 기준 30.7MB, 1,405개 파일 | 중간. 하위 모듈과 Bun 버전 |
| 실행 파일 darwin-arm64 | 1분 47초 | 90분 `omo-188:.github/workflows/publish-platform.yml:1464` | 229.8MB | 높음. 서명과 실행 방식 변경 |
| 실행 파일 windows-x64 | 3분 48초 | 90분 `omo-188:.github/workflows/publish-platform.yml:952` | 248.9MB | 높음 |

- v5.1.188의 `publish-main`은 `omo-ai` 발행을 건너뛰었습니다. 실행 이름은 `release 5.1.188 beta skip_omo_ai`입니다. (확인됨) 그 시간에는 `build:omo-native`가 들어 있지 않습니다. (확인됨, `omo-188:.github/workflows/publish.yml:2327`)
- senpi 빌드는 단계 안에서 최대 다섯 작업 공간을 동시에 묶습니다. (확인됨, `senpi-188:scripts/build-all.mjs:31`)
- `omo-ai` 꾸러미의 크기 상한은 30MiB입니다. (확인됨, `omo-188:script/verify-omo-ai-payload.mjs:78`) 수정으로 커지면 검사에 걸릴 수 있습니다. (추정)
- p164 설치 폴더 전체는 679MB입니다. (확인됨, `du`)

권하는 확인 순서입니다. (추정)
1. 고치지 않은 senpi 태그를 묶어 npm 판과 파일별로 비교합니다.
2. 고치지 않은 OMO에서 확장 번들 `--check`를 통과시킵니다.
3. 두 tgz를 `overrides`로 설치하고 형제 꾸러미가 하나씩인지 봅니다.
4. 그 뒤에 우리 수정을 소스에 옮깁니다.

## 한 장 요약
| 조각 | 소스에서 묶는 명령 | 필요한 도구 | 받는 것(네트워크) | 걸림돌 |
|---|---|---|---|---|
| senpi와 형제 꾸러미 | `npm install --ignore-scripts`, `npm run build`, `node scripts/publish.mjs --pack-dir=<폴더>` | Node 24, npm, CI 기준 Bun 1.5.0 | senpi 저장소, npm 개발 의존성, 레지스트리 조회 | 형제까지 함께 묶어야 함. LICENSE와 NOTICE를 직접 넣어야 함 |
| senpi 네이티브 파일 | 묶지 않음. npm 같은 버전에서 복사 | tar | `@code-yeongyu/senpi`, `senpi-pty` 2026.12.23-4 | Windows `socket-secret`은 필수. 직접 빌드하면 Rust와 플랫폼별 도구가 필요 |
| omo-ai 꾸러미 | `bun install --frozen-lockfile --ignore-scripts`, `bun run build:omo-native`, `npm pack --ignore-scripts` | Bun 1.5.0, Node 24, npm, git | OMO 저장소, npm 의존성, 하위 모듈 3개 | 독점 `bunshin-ts`. 수정 표시와 SUL 전문 |
| `omo-keychain` | 묶지 않음. 릴리스 파일 재사용 | sha256 도구 | GitHub 릴리스 193KB | 직접 만들면 Apple 서명이 없음 |
| 둘의 연결 | `omo-ai` tgz는 `dependencies`, senpi와 형제 tgz는 `overrides` | Bun | npm 실행 의존성 | 이 모양 그대로의 선례가 없어 시험 필요 |
| 단일 실행 파일 | `bun run omob --skip-install ...` | Bun 1.5.0, Node, Git, Rust, macOS는 clang | 두 저장소와 의존성 | 게이트웨이 실행, 버전 검사, 데몬 찾기와 맞지 않음 |
