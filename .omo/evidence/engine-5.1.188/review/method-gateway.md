# 게이트웨이의 엔진 설치·업데이트 코드 조사 (npm 설치 뒤 패치 → 소스 빌드)

- 기준: GW 작업 폴더(origin/dev 925037c84). 경로는 GW 기준 상대 경로입니다. 이 조사에서는 코드를 고치거나 빌드하거나 시험을 돌리지 않았습니다.
- `WIN:`은 윈도우 작업 폴더(브랜치 `feat/windows-700`, 16c560f3b)입니다. dev에 아직 없는 코드입니다.
- `확인됨`은 이번에 파일을 열었거나 읽기 전용 명령으로 확인한 것입니다. `추정`은 실행해 보지 않은 것입니다.

## 요약

1. 엔진 내려받기는 `installStock` 한 곳에서 합니다. 주소는 npm 레지스트리 하나이고, 대체 주소는 없습니다(확인됨, `src/engine/install.ts:153-174`).
2. 순정 폴더 `omo/5.1.79`가 있으면 다시 받지 않습니다(확인됨, `src/engine/install.ts:158`). 폴더가 없으면 npm이 필요합니다.
3. 2026-12-23에 조회했을 때 npm은 omo-ai 5.1.79의 정보와 tgz에 모두 200으로 답했습니다(확인됨). 지금 끊긴 상태는 아닙니다.
4. 소스 빌드로 바꾸면 패치 단계만 없어지는 것이 아닙니다. 경로 규칙, 스키마 읽기, 데몬 찾기, 업데이트 판정, 시험 61개 파일이 함께 바뀝니다.
5. 권장안은 (가)입니다. 릴리스마다 한 번 빌드하고, 설치기는 산출물을 받아 sha256을 확인합니다. 같은 바이트를 우리 범위의 npm 패키지와 GitHub 릴리스 두 곳에 둡니다.

## 1. 지금의 흐름

### 1.1 새 설치 (`zigmini setup`)

1. 플랫폼과 Bun 버전을 봅니다. Apple Silicon 맥이 아니면 멈춥니다(확인됨, `src/cli/setup.ts:127-133`).
2. 권한 동의 뒤 `engineStep`이 `installEngine`을 부릅니다(확인됨, `src/cli/setup.ts:276-289`, `src/cli/setup.ts:211`). 브라우저 설치 화면도 같은 함수를 부릅니다(확인됨, `src/cli/setup.ts:344`).
3. 버전은 패키지 안의 `src/engine/compat.json`에서 읽습니다. 지금 값은 omo 5.1.79, 스키마 14입니다(확인됨, `src/engine/install.ts:430-431`, `src/engine/compat.json:2-4`).
4. 내려받기 전에 공유 저장소의 스키마가 고정 엔진보다 새것인지 봅니다(확인됨, `src/engine/install.ts:434-437`).
5. `installStock`이 순정 엔진을 받습니다(확인됨, `src/engine/install.ts:153-174`).
   - 명령: `bun add --cwd <임시 폴더> --exact --ignore-scripts --registry <주소> omo-ai@<버전>`(`:162`).
   - 주소: `options.registry`, `ZIGMINI_REGISTRY_URL`, `https://registry.npmjs.org` 순서입니다(`:153`).
   - 제한 시간: 120초입니다(`:144`).
   - 위치: `omo/.<버전>-install-*`에 받은 뒤 `omo/<버전>`으로 이름을 바꿉니다(`:159`, `:165`).
6. 순정 엔진으로 `--version`을 실행합니다. 출력의 omo 버전이 고정값과 같아야 합니다(확인됨, `src/engine/install.ts:170-172`). senpi 버전은 읽지만 `compat.json`과 비교하지 않습니다(확인됨, `src/engine/install.ts:441`은 반환값을 버림).
7. `buildPatched`가 `omo/<버전>-zgw.<리비전>`을 만듭니다(확인됨, `src/engine/install.ts:101-135`).
   - 매니페스트의 190개 파일이 `originalSha256`과 같은지 봅니다(`:114`).
   - 순정 폴더를 복사하고 심볼릭 링크를 새 폴더 기준으로 고칩니다(`:117-118`).
   - 패치 49개를 순서대로 적용합니다. 문맥이 한 줄이라도 다르면 실패합니다(`:119-126`, `src/engine/apply-patch.ts:69`).
   - 결과가 `patchedSha256`과 같은지 봅니다. 수정본 안내 파일을 쓰고 이름을 바꿉니다(`:127-130`).
8. 후보의 스키마를 다시 보고 라이선스 동의를 확인합니다(확인됨, `src/engine/install.ts:445-447`).
9. `smokeEngine`이 후보를 격리 폴더에서 실제로 켭니다(확인됨, `src/engine/install.ts:287-390`).
   - 실행 파일은 `node_modules/omo-ai/bin/omo.js`입니다(`:297`).
   - 엔진의 인증 모듈로 소켓에 붙고, 세션을 열고, 시험 확장의 도구를 찾습니다(`:328`, `:374-376`).
   - `compat.json`의 기능 3개를 하나씩 실제 명령으로 확인합니다(`:223-262`, `:378`).
10. 임시 링크를 만들고 이름을 바꿔 `omo/current`를 옮깁니다(확인됨, `src/engine/install.ts:453-459`).

### 1.2 업데이트 (`zigmini update`, 웹 "업데이트")

1. 대상 zigmini의 tgz를 레지스트리에서 받고 sha512를 확인합니다(확인됨, `src/update/target.ts:118-131`).
2. tgz 안의 `compat.json`과 그 버전의 패치 매니페스트에서 엔진 버전과 리비전을 읽습니다(확인됨, `src/update/target.ts:97-102`).
3. `<버전>-zgw.<리비전>` 이름이 지금과 다르면 `engineChanged`입니다(확인됨, `src/update/request.ts:121-122`, 지금 값은 `src/main.ts:226`).
4. 도우미가 지금 패키지와 엔진 링크를 저장하고 새 zigmini를 설치합니다(확인됨, `src/update/helper.ts:193-202`, `:227-230`).
5. `engineChanged`일 때만 새 패키지로 `setup --non-interactive --engine-only`를 실행합니다. 그 뒤는 1.1의 3번부터와 같습니다(확인됨, `src/update/helper.ts:235-238`).
6. 여기까지 실패하면 실행 중인 서비스는 그대로 둡니다. 패키지, 엔진 링크, 동의만 되돌립니다(확인됨, `src/update/helper.ts:239-244`, `:296-303`).

### 1.3 다음 실행까지 남는 것

- 순정 폴더와 패치한 폴더가 남습니다. 패치한 폴더가 있으면 해시만 다시 보고 씁니다(확인됨, `src/engine/install.ts:107-113`).
- 라이선스 동의 기록 `omo/LICENSE-ACCEPTED.json`이 남습니다(확인됨, `src/engine/install.ts:180`, `:198`).
- Bun의 전역 꾸러미 캐시가 남을 수 있습니다. 설치 코드는 이 캐시를 확인하거나 의지하지 않습니다(캐시 존재는 추정, 코드에 처리 없음은 확인됨).
- 운영자가 쓰는 `check.ts`도 같은 `installStock`과 `buildPatched`를 부릅니다(확인됨, `host/omo-check/check.ts:197-199`, `:216-219`). 다만 먼저 `npm view`로 버전을 찾습니다(확인됨, `:209-214`, `:325`).

## 2. npm이 omo-ai@5.1.79에 404로 답하면

| 상황 | 결과 | 근거 |
| --- | --- | --- |
| (a) 새 설치 | 5단계의 `bun add`가 실패합니다. 오류는 `engine_command_failed:<종료 코드>`입니다. setup은 "엔진 설치 실패"를 내고 끝납니다. 설정과 서비스 시작 단계로 가지 않습니다. | 확인됨(코드): `src/engine/install.ts:148`, `:162`, `src/cli/setup.ts:215-219`, `:288-289`, `src/cli/messages.ts:30` |
| (b) 업데이트, 순정 폴더 있음 | 엔진 때문에 막히지 않습니다. 내려받기를 건너뛰고, 로컬에서 새 리비전을 만듭니다. | 확인됨(코드): `src/engine/install.ts:158`, `:114-130` |
| (c) 업데이트, 순정 폴더 없음 | (a)와 같은 오류가 납니다. 도우미가 "새 엔진 설치 실패"로 기록하고 이전 버전으로 되돌립니다. 실행 중인 서비스는 끊기지 않습니다. | 확인됨(코드): `src/update/helper.ts:157-161`, `:237-243`, `:296-308` |

- 404일 때 `bun add`의 종료 코드가 0이 아니라는 점은 추정입니다. 실행하지 않았습니다.
- 대체 주소, 묶음 사본, 자동 재시도는 없습니다(확인됨, `src/engine/install.ts:153-169`).
- 수동 우회는 `ZIGMINI_REGISTRY_URL`뿐입니다. 이 값은 엔진과 zigmini가 함께 씁니다(확인됨, `src/engine/install.ts:153`, `src/update/check.ts:28`, `src/update/cli.ts:214`). 그래서 대체 레지스트리는 zigmini와 모든 의존 꾸러미도 줘야 합니다(추정).
- (b)의 재사용 조건은 `omo/<버전>/node_modules/omo-ai/bin/omo.js`가 있는지뿐입니다(확인됨, `src/engine/install.ts:157-158`).
- **패치한 폴더만 있고 순정 폴더가 없으면 실패합니다.** `installEngine`은 패치한 폴더를 보기 전에 항상 `installStock`을 부릅니다(확인됨, `src/engine/install.ts:441-443`).
- **정리 기능이 순정 폴더를 정리 후보로 올립니다.** 규칙은 현재 엔진, 직전 엔진, 실행 중인 엔진만 남깁니다. 순정 폴더를 위한 예외는 없습니다(확인됨, `src/housekeeping/collectors/omo-version.ts:14-28`).
  - 이 정리는 운영자 확인이 필요하고 휴지통으로 옮깁니다(확인됨, `src/housekeeping/collectors/shared.ts:126-127`). 예약 자동 정리는 이 종류를 건드리지 않습니다(확인됨, `src/housekeeping/auto-clean.ts:22`, `src/main.ts:171`).
  - 따라서 운영자가 정리하면 (b)가 (c)로 바뀝니다.
- 엔진 이름이 같은 업데이트는 엔진 설치를 부르지 않으므로 404와 무관합니다(확인됨, `src/update/helper.ts:235`). 고정 엔진이 이미 준비됐고 동의도 있으면 대화형 setup도 설치 화면을 건너뜁니다(확인됨, `src/cli/setup.ts:332`, `:487-494`).
- 배포와 시험도 막힙니다.
  - 발행 전 새 설치 검사는 빈 홈에서 `zigmini setup`을 실행합니다(확인됨, `scripts/fresh-install-check.ts:990-992`).
  - 계약 시험의 엔진 캐시가 없으면 `installStock`을 부릅니다(확인됨, `test/fixtures/contract-engine.ts:357`). CI는 `npm install`로 받습니다(확인됨, `.github/workflows/ci.yml:53`).
  - `check-omo.sh 5.1.79`는 순정 폴더가 있어도 `npm view`에서 먼저 멈춥니다(확인됨, `host/omo-check/check.ts:210-212`, `:325`).
- 최신 버전 표시는 오류 문구로만 바뀌고 동작은 막지 않습니다(확인됨, `src/version.ts:98-110`의 조회 처리, 주소는 `src/engine/omo-ai.ts:12`).

## 3. 소스 빌드 엔진에서 깨지는 가정

### 3.1 코드

아래의 "번들"은 `dist/bundle`만 든 배포 형태입니다. 비교 대상은 순정 5.1.164(`SCRATCH/p164`)입니다.

| 가정 | 근거 | 소스 빌드에서 바꿀 것 |
| --- | --- | --- |
| 파일마다 원본·패치 해시가 있고, 둘 다 1개 이상이어야 함 | 확인됨 `src/engine/install.ts:56-61`, `:74-80`, `:92-98` | 산출물 해시 하나와 설치된 우리 파일 전체의 목록 해시로 바꿉니다. `originalSha256`은 없앱니다. |
| 순정 폴더를 먼저 두고 복사본에 패치함 | 확인됨 `src/engine/install.ts:101-135`, `:441-443` | 순정 단계와 `applyPatch` 호출을 없앱니다. 완성된 폴더가 있으면 받기 전에 재사용합니다. |
| 엔진 진입점은 `dist/cli.js` | 확인됨 매니페스트 키 `entrypoint`(`host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json`). 설치기는 이 키를 읽지 않습니다(`src/engine/install.ts:56-61`). `scripts/check-attachments.ts:42`는 이 경로를 봅니다. | 순정 5.1.164에는 이 파일이 없습니다(확인됨). 새 실행기는 `dist/bundle/runtime-manifest.json` 옆의 `cli.js`를 찾습니다(확인됨 `omo-188:packages/omo-native/bin/lib/package-paths.js:113-132`). |
| 실행기는 `node_modules/omo-ai/bin/omo.js`, `.bin/omo` | 확인됨 `src/engine/install.ts:51`, `:157`, `:297`, `src/engine/omo-ai.ts:50`, `:61`, `:83` | 폴더 모양을 유지하면 그대로 둘 수 있습니다. |
| 인증 모듈은 `dist/modes/rpc/rpc-auth-client.js` | 확인됨 `src/engine/rpc-socket.ts:15` | 번들에는 없습니다. **파일이 없으면 인증 없는 연결로 넘어갑니다**(`:16`, `:27-35`). 공개 내보내기 `@code-yeongyu/senpi/rpc-protocol`이 같은 함수를 줍니다(확인됨 `senpi-188:packages/coding-agent/src/contracts/rpc-protocol.ts:14`). |
| 데몬 명령줄에 `omo/<버전>/node_modules/@code-yeongyu/senpi/dist/...`가 있음 | 확인됨 `src/engine/omo-ai.ts:38-41` | 앞부분은 폴더 모양을 유지하면 맞습니다. |
| 데몬 자식 파일 이름은 정확히 `cli-main.js` | 확인됨 `host/omo-bridge/rpc-host-gc.ts:32`, `:51-52` | 번들의 파일은 `bundle/chunks/cli-main-<해시>.js`입니다(확인됨). 자식을 못 찾을 수 있습니다(추정, 실제 명령줄은 보지 않음). |
| 스키마 지원 값을 압축된 코드에서 정규식으로 셈 | 확인됨 `src/engine/thread-schema.ts:37-47` | 순정 5.1.164에서 `schema_check_not_found`가 났습니다(확인됨, 함수를 직접 실행. 5.1.79는 14). 빌드 때 값을 매니페스트에 적습니다. |
| 스키마를 읽지 못하면 검사를 건너뜀 | 확인됨 `src/engine/install.ts:396-405`, `src/engine/schema-guard.ts:149-150`, `:187-190` | 위 항목과 겹치면 **보호 장치가 조용히 꺼집니다.** 고정 엔진에서는 실패로 바꿔야 합니다. |
| 라이선스 원문의 sha256이 고정됨 | 확인됨 `src/engine/install.ts:15`, `:18-22` | OMO 5.1.188 원문의 해시가 지금 값과 같습니다(확인됨, `shasum`). 바꿀 것이 없습니다. |
| `omo-ai/plugin/LICENSE`를 읽고 수정한 파일 목록을 씀 | 확인됨 `src/engine/install.ts:137-141` | 산출물에 두 라이선스와 소스 태그, 우리 변경 커밋을 넣습니다. |
| 후보 이름은 `<버전>-zgw.<리비전>` | 확인됨 `src/engine/build-id.ts:7-10`, `src/cli/setup.ts:487-494`, `src/cli/migrate.ts:250` | 이름은 유지합니다. 리비전을 읽는 위치만 새 매니페스트로 바꿉니다. |
| 업데이트 판정이 패치 매니페스트 경로를 직접 읽음 | 확인됨 `src/update/target.ts:100` | **옛 게이트웨이가 새 tgz를 읽습니다.** 이 파일이 없으면 리비전이 비어 1로 계산됩니다(`:73-80`, `src/engine/build-id.ts:2`). 옛 경로에 `revision`이 든 작은 매니페스트를 계속 넣어야 합니다. |
| 번들된 플러그인 경로로 버전을 읽음 | 확인됨 `src/engine/omo-ai.ts:11`, `src/version.ts:42-57` | 폴더 모양을 유지하면 그대로입니다. |
| 샌드박스와 SDK를 설치 폴더에서 직접 부름 | 확인됨 `src/engine/sandbox-cell.ts:2`, `host/omo-bridge/agent-execution.ts:201-203`, `src/engine/sdk.ts:7` | 샌드박스 파일은 5.1.164에도 있습니다(확인됨). SDK는 공개 이름으로 부르므로 내보내기만 유지하면 됩니다. |
| `check.ts`가 npm 버전을 찾고 순정 설치 뒤 패치함 | 확인됨 `host/omo-check/check.ts:209-219`, `:337-343` | 입력을 npm 버전에서 산출물 또는 로컬 빌드 폴더로 바꿉니다. |
| 새 버전 알림이 npm `latest`를 봄 | 확인됨 `src/engine/omo-ai.ts:12`, `host/omo-check/scheduler.ts:75` | npm은 5.1.164에서 멈췄습니다(확인됨, 오늘 조회). GitHub 릴리스를 봐야 합니다. |
| 패키지 검사가 매니페스트와 패치를 요구함 | 확인됨 `scripts/package-shape.ts:86-100` | 새 엔진 매니페스트를 요구하도록 바꿉니다. |

- **빌드 형태 선택이 변경량을 크게 바꿉니다.** senpi 5.1.188용 소스에는 `build:unbundled`가 있습니다(확인됨, `senpi-188:packages/coding-agent/package.json:194`). 기본 `build`도 먼저 파일별 `dist`를 만들고 번들을 추가합니다(확인됨, `:192`). npm에 올리는 목록에서만 파일별 JS가 빠집니다.
- 우리 산출물에 파일별 `dist`를 함께 넣으면 `dist/cli.js`와 인증 모듈 경로를 유지할 수 있습니다(추정). 다만 상위 실행기는 번들을 실행합니다. 실행 파일과 자식 프로세스가 같은 형태를 쓰도록 하나로 정해야 합니다.
- 권장은 번들 실행과 공개 내보내기 사용입니다. 상위가 파일별 트리를 더 이상 배포하지 않기 때문입니다.

### 3.2 시험과 고정 자료

- `gateway-port.manifest` 또는 `omo-5.1.79-`가 들어 있는 파일은 **61개**입니다(확인됨, `grep -rlE`). unit 30, mutation 18, fixtures 12, contract 1입니다. 일부는 옛 버전이나 가짜 매니페스트를 씁니다.
- 별도로 `senpi/dist`, `dist/cli.js`, 인증 모듈 경로 중 하나를 적은 시험 `.ts` 파일은 79개입니다(확인됨, 위 61개와 겹칠 수 있음).

중요한 15개는 아래와 같습니다.

| 파일 | 하는 일 |
| --- | --- |
| `test/fixtures/contract-engine.ts:21-57`, `:357` | 계약 시험용 엔진을 받고 패치함. 거의 모든 엔진 시험의 바탕 |
| `test/fixtures/agent-tool-engine.ts:60-66`, `:93-110` | 등록 에이전트 시험용 엔진 복제와 해시 확인 |
| `test/fixtures/agent-isolation-baseline.manifest.json` | 격리 패치 전 해시 |
| `test/fixtures/agent-isolation-candidate.manifest.json` | 격리 패치 후 해시 |
| `test/unit/engine-compaction-original-package.guards.ts:33-84` | 패치 파일마다 sha256을 고정함 |
| `test/unit/engine-5179-patched.ts:33-69` | 순정 파일에 패치를 다시 적용하는 공용 도구 |
| `test/unit/contract-engine.guards.ts:139` | 배포 매니페스트와 시험 자료의 일치 |
| `test/unit/agent-tool-packaging.guards.ts:275-321` | 패키지에 패치가 모두 있는지 |
| `test/unit/omo-check-patched.test.ts:24` | `check.ts`의 패치 빌드 |
| `test/fixtures/engine-install.ts:9-31` | 설치기 시험의 가짜 순정과 매니페스트 |
| `test/fixtures/schema-update-handoff.ts:105`, `:139` | 업데이트 시험에서 매니페스트 읽기 |
| `test/unit/engine-revision.test.ts:37-42` | tgz 안 매니페스트의 리비전 읽기 |
| `test/contract/agent-tool-engine.contract.inproc.ts:551` | 빠진 패치의 거절 |
| `test/unit/engine-5179-failover.guards.ts:21` | 계정 전환 패치의 동작 |
| `test/mutation/engine-5179-required-question.test.ts:10` | 패치 파일의 `+` 줄을 변이시키는 방식 |

- 뮤테이션 시험은 패치의 `+` 줄을 바꿉니다(확인됨, `test/mutation/agent-isolation-t13.test.ts:9`). 소스 빌드에서는 변이 대상이 TypeScript 소스가 됩니다. 변이마다 다시 빌드할지, 소스를 직접 불러올지 먼저 정해야 합니다.

## 4. 소스 빌드 엔진을 전달하는 두 방법

### 4.1 비교

| 항목 | (가) 릴리스마다 한 번 빌드 | (나) 사용자 컴퓨터에서 빌드 |
| --- | --- | --- |
| 사용자에게 필요한 것 | Bun, 네트워크. 지금과 같습니다(확인됨 `docs/setup.md:34`). | Bun 외에 Node 24 이상이 필요합니다(확인됨, `senpi-188:package.json`의 `engines`와 `node scripts/build-all.mjs`). npm과 소스 두 벌도 필요합니다. 네이티브 부품을 새로 만들면 Rust도 필요합니다(추정). |
| `src/engine/install.ts` | `installStock`과 `buildPatched`를 `installArtifact` 하나로 바꿉니다. 받기, sha256, 임시 폴더에 풀기, 목록 확인, 이름 바꾸기 순서입니다. 라이선스, smoke, `current` 전환은 유지합니다. | 소스 받기, 의존 설치, 빌드 여러 단계, 도구 검사, 긴 제한 시간, 진행 표시가 추가됩니다. 지금의 명령 제한은 120초입니다(`:144`). |
| `host/omo-check/check.ts` | 빌드 결과 폴더나 산출물 주소를 받아 같은 시험을 합니다. | 같은 빌드를 직접 실행합니다. |
| 매니페스트 | `omo`, `senpi`, 소스 태그, 우리 커밋, 리비전, 스키마, 산출물별 주소·크기·sha256, 설치된 파일 목록 해시 | 소스 해시와 도구 버전. 결과 바이트가 컴퓨터마다 같다는 보장이 없어 결과 해시를 고정하기 어렵습니다(추정). |
| `package.json` | `files`에서 옛 패치를 빼고 새 매니페스트를 넣습니다. `scripts`에 `build:engine`을 추가합니다. | 패치나 소스를 계속 넣습니다. |
| 문서 | `NOTICE`, `THIRD_PARTY_NOTICES.md`, README, setup, operator의 "내려받아 패치" 설명과 한국어 판 | 왼쪽에 더해 도구 설치 안내 |
| 윈도우 | 됩니다(추정). 산출물에 win32 x64 부품을 넣어야 합니다. | 권하지 않습니다. 대상은 개발자가 아닌 사용자입니다(확인됨 `docs/patch-notes-next.md:4675`). |

**(가)를 권장합니다.** (나)는 "Bun만 있으면 된다"는 설치 약속을 깹니다. 실패할 수 있는 곳도 사용자 컴퓨터마다 늘어납니다.

### 4.2 산출물에 넣을 것과 넣지 않을 것

- 우리가 고치는 다섯 꾸러미는 `omo-ai`, `senpi`, `senpi-codemode`, `pi-agent-core`, `pi-ai`입니다(확인됨, 매니페스트의 파일 190개: 10, 167, 8, 2, 3).
- 외부 의존은 산출물에 넣지 않는 편이 맞습니다. `@anthropic-ai/claude-agent-sdk`의 라이선스 파일에는 "All rights reserved"가 있습니다(확인됨, `SCRATCH/p79`). 이 꾸러미의 맥용 실행 파일만 5.1.164에서 394MB입니다(확인됨, `du`).
- 권장 순서는 다음과 같습니다(추정, 시험 필요).
  1. 산출물에 우리 꾸러미와 외부 의존의 `package.json`, `bun.lock`을 넣습니다.
  2. `bun install --frozen-lockfile --ignore-scripts`로 외부 의존만 받습니다.
  3. 우리 꾸러미를 `node_modules`에 풀고 `.bin/omo`를 만듭니다.
- 이 방식에서도 외부 의존은 npm에서 받습니다. 없어지는 것은 `omo-ai`와 senpi 꾸러미가 npm에 있어야 한다는 조건입니다.
- 네이티브 부품에 주의해야 합니다. senpi-188 소스의 `packages`에는 `senpi_pty`가 darwin-arm64용만 있고 `senpi_grep`, `senpi_socket_secret`은 없습니다. npm 5.1.164에는 win32-x64용까지 있습니다(둘 다 확인됨, `find *.node`). 윈도우용은 교차 빌드하거나, 같은 버전의 npm senpi 꾸러미에서 가져와 해시로 고정해야 합니다.

### 4.3 둘 곳

| 장소 | `install.ts`의 변경 | 장점 | 문제 |
| --- | --- | --- | --- |
| zigmini 패키지 안 | 내려받기가 없어지고 `assets/`의 파일을 풉니다. | 엔진 산출물의 주소가 필요 없습니다. | 3.0.1-beta 패키지는 18.0MB입니다(확인됨, `.omo/evidence/release/3.0.1-beta/pack.json`). 5.1.164의 관련 꾸러미 전체를 압축하면 38.9MB입니다(확인됨, 모든 플랫폼 포함). 합은 약 56.9MB로 한도 62.9MB(`scripts/package-shape.ts:9`의 60MiB)에 가깝습니다. 엔진이 그대로인 업데이트도 매번 다 받습니다. Apache-2.0 패키지에 다른 라이선스의 엔진이 들어갑니다. |
| 우리 범위의 둘째 npm 패키지 | tgz 주소와 sha256으로 받습니다. | 사용자에게 필요한 주소가 늘지 않습니다. 엔진이 바뀔 때만 받습니다. | npm이 이 패키지도 중단할 수 있습니다(추정). 발행 순서는 엔진이 먼저이고 zigmini가 나중입니다. |
| GitHub 릴리스 파일 | `fetch`로 받고 sha256을 확인합니다. | npm의 중단과 무관합니다. 저장소가 공개라 로그인 없이 받을 수 있습니다(공개 상태는 확인됨, `gh repo view`). | 새 주소가 필요합니다. 태그나 파일을 지우면 옛 버전 설치가 깨집니다. |

**권장:** 둘째 npm 패키지를 첫 주소로, GitHub 릴리스를 둘째 주소로 씁니다. 두 곳에 같은 바이트를 두고, zigmini 안의 매니페스트가 sha256을 정합니다. 해시가 다르면 다음 주소를 시도하고, 모두 실패하면 주소와 HTTP 상태를 오류에 적습니다.

- 라이선스: 원문은 비상업 목적의 무료 배포만 허용하고 고지 유지를 요구합니다(확인됨, `src/engine/omo-ai-LICENSE.md:26-29`). 지금 NOTICE는 엔진을 묶지 않는다고 씁니다(확인됨, `NOTICE:11-12`). (가)의 세 장소 모두 수정본을 우리가 직접 배포하게 됩니다. 발행 전에 운영자가 이 조건을 판단해야 합니다.

### 4.4 윈도우 작업과의 접점

- WIN도 지금은 같은 `bun add omo-ai@<버전>`과 같은 패치를 씁니다(확인됨, `WIN:src/engine/install.ts:188`, `:123-160`).
- WIN은 `.bin/senpi.cmd`가 `dist/cli.js`를 가리키게 합니다(확인됨, `WIN:src/engine/install.ts:118-121`). 번들만 넣으면 이 줄이 깨집니다.
- WIN은 폴더 이름 바꾸기 재시도와 정션을 이미 갖고 있습니다(확인됨, `WIN:src/runtime/move-folder.ts:10-20`, `WIN:src/runtime/engine-link.ts:45-60`). 새 설치 함수는 이 두 도구를 그대로 써야 합니다.
- 압축 풀기에 `/usr/bin/tar`를 쓰면 안 됩니다. 지금 업데이트 코드는 이 경로를 씁니다(확인됨, `src/update/target.ts:142`).
- WIN의 지원 범위는 x64입니다(확인됨, `WIN:src/runtime/platform.ts:10-13`). 순서는 WIN 머지 뒤에 설치기를 바꾸는 편이 충돌이 적습니다(추정).

## 5. 지금 고정 버전에 있는 위험 (업그레이드와 무관)

1. **실패 원인이 사라집니다.** `command`는 stderr를 읽고 버립니다. 404, 시간 초과, 디스크 부족이 모두 `engine_command_failed:<코드>`가 됩니다(확인됨, `src/engine/install.ts:143-149`).
2. **느린 회선에서 실패할 수 있습니다.** 전체 내려받기의 제한이 120초입니다(확인됨, `src/engine/install.ts:144`). 순정 설치 크기는 627MB입니다(확인됨, `SCRATCH/p79`). 실제 실패 사례는 확인하지 않았습니다(추정).
3. **의존 꾸러미가 고정되지 않습니다.** 설치기는 잠금 파일 없이 `omo-ai`의 버전만 고정합니다(확인됨, `src/engine/install.ts:160-162`). 간접 의존은 설치 날짜에 따라 달라질 수 있습니다(추정).
4. **우리 해시 확인은 190개 파일만 봅니다.** 재사용할 때도 같습니다(확인됨, `src/engine/install.ts:92-98`, `:107-113`). 설치 안내서의 "checks its hash"는 엔진 전체가 아닙니다(확인됨, `docs/setup.md:135`).
5. **`check-omo --accept`가 고정 정보를 지웁니다.** `pin()`은 `omo`, `senpi`, `verifiedAt`만 씁니다. `threadSchema`와 `capabilities`가 없어집니다(확인됨, `host/omo-check/check.ts:239`). 그 파일을 그대로 커밋하면 기능 확인 목록이 비고, 내려받기 전 스키마 검사도 꺼집니다(확인됨, `src/engine/install.ts:281`, `:433-435`).
6. **인증 모듈이 없을 때 이유를 말하지 않습니다.** 고정 엔진에서도 인증 없는 연결로 넘어갑니다(확인됨, `src/engine/rpc-socket.ts:16`, `:27`). 엔진이 연결을 거절하면 다른 오류로 보입니다(추정).
7. **빈 `ZIGMINI_REGISTRY_URL`의 처리가 다릅니다.** 엔진 설치는 `??`라서 빈 문자열을 주소로 씁니다. 업데이트 확인은 `||`라서 기본 주소를 씁니다(확인됨, `src/engine/install.ts:153`, `src/update/check.ts:28`).
8. **CI와 운영의 설치 방법이 다릅니다.** CI는 `npm install`을 쓰고 운영은 `bun add --ignore-scripts`를 씁니다(확인됨, `.github/workflows/ci.yml:53`, `src/engine/install.ts:162`).
9. **순정 폴더가 정리 후보가 됩니다.** npm이 5.1.79를 내리면 다음 리비전 업데이트를 막을 수 있습니다(2절).

지금 할 수 있는 작은 대비는 두 가지입니다. 현재 고정 버전의 순정 폴더를 정리 후보에서 빼는 것과, 엔진 설치 오류에 stderr 끝부분을 넣는 것입니다. 둘 다 이 조사에서는 하지 않았습니다.
