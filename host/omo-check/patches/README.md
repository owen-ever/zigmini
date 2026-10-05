# Gateway OMO patches

## 임시 OMO 검증 전용 절차

2026-10-06 사용자 결정(work `02e31b40`). work `ee398023`의 방식을
앞으로 새벽 04:00 버전 검증이 필요할 때도 사용합니다. 목표는 최신 OMO의
**교체 가능 여부와 필요한 패치 검증**입니다. 검증 완료는 운영 교체 완료가
아닙니다. 실제 교체는 아래의 별도 승인 절차로 분리합니다.

### 예약 상태와 기존 자동 교체의 차이

- 2026-10-06 work `788baa8c`에서 `com.zigmini.omo-check`를
  `disable` + `bootout`했습니다. 현재 04:00 예약은 꺼져 있습니다.
  사용자의 별도 예약 재개 지시 전에는 켜지 않습니다. 이 문서화는 재개 허가가 아닙니다.
- 기존 [check.ts](../check.ts)의 `--nightly`는 검증 전용이 아닙니다.
  테스트를 통과하면 `applyVersion`이 유지보수 잠금을 얻고 `pin`으로
  `omo/current`와 `test/contract/compat.json`을 바꿉니다. 이어서
  `restartAndVerify`가 운영 native OMO를 재시작하고 확인합니다.
  실패 시 이전 버전 복구를 시도하며, 확인되지 않은 상태는 보류로 남깁니다.
- `--accept`도 같은 유지보수 경로에서 `current`와 `compat.json`을
  바꿉니다. 다만 native 재시작은 하지 않습니다. 옵션 없는 일반 실행만
  설치·후보 빌드·검증·결과 기록에서 끝납니다.
- 기존 `--install-nightly`는 `latest --nightly`를 04:00에 실행하는
  launchd 작업을 등록합니다. 임시 절차와 충돌하므로 기존 예약을 그대로
  재활성화하면 안 됩니다. 검증 전용 자동화가 필요하면 변경 원인·영향·범위를
  보고하고 별도 사용자 컨펌을 받습니다. 이번 문서 작업에서는 구현하지 않습니다.

### 검증 순서와 변경 경계

1. 시작 시 `npm view omo-ai@latest version`으로 최신 버전을 확인하고
   해당 검증의 대상으로 고정합니다. 조회 시각, 정확한 OMO/senpi 버전,
   운영 `omo/current` 대상과 실행 파일 경로, 기준 소스의 브랜치·커밋 SHA를
   기록합니다. 도중에 `latest`가 바뀌어도 대상을 바꾸지 않습니다.
2. 기존 `~/.zigmini-gateway/omo/checks/*.json`,
   `~/.zigmini-gateway/logs/omo-check.log`, `omo/blocked`의 실패를 읽습니다.
   게이트웨이 전용 패치별로 상류 반영 여부, 유지·수정·제거 필요성과 근거를
   기록합니다. 패치가 적용된다는 사실만으로 상류 미반영을 판단하지 않습니다.
3. 필요한 OMO 패치를 운영과 분리된 후보에 포팅합니다. 순정 설치와 운영
   디렉터리는 수정하지 않습니다. 버전별 패치와 매니페스트의 원본·결과 SHA-256을
   확인하고 기존 `buildPatched`로 `~/.zigmini-gateway/omo/<버전>-zgw`를
   만듭니다. `omo/current`는 바꾸지 않습니다.
4. 게이트웨이 제품 코드 또는 게이트웨이 테스트 수정이 필요하면 **적용 전에**
   원인·영향·변경 파일과 범위를 보고하고 사용자 컨펌을 받습니다.
   후보용 OMO 패치·매니페스트 포팅과 게이트웨이 코드·테스트 수정은 별개입니다.
   `check.ts` 등 자동화 수정도 컨펌 대상입니다. `ee398023`에서 승인한
   `src/work.ts`와 session-reload 테스트 두 건은 미래 작업의 포괄 허가가 아닙니다.
5. 고정한 버전으로 `./check-omo.sh <버전>`을 실행합니다.
   `--accept`, `--nightly`, `--install-nightly`는 붙이지 않습니다.
   현재 `check.ts`는 `senpi-rpc`, `omo-plugin`, `provider-accounts`
   계약 테스트와 단위 테스트를 실행합니다. 타입 검사와 전체 계약 테스트는
   이 검사에 포함되지 않으므로 다음 비교 결과와 구분합니다.
6. **같은 소스 트리**에서 운영 버전과 후보를 각각
   `ZGW_OMO_BIN=<각 버전의 절대 실행 파일 경로> bun run test:all`로 비교합니다.
   소스 SHA, 실행 명령, 런타임, 패치·매니페스트 해시, 환경과 로그 경로를
   결과에 묶습니다. 컨펌한 코드 수정으로 입력이 바뀌면 영향을 받는 비교를
   새 소스 기준으로 수행합니다. 같은 입력으로 이미 얻은 증거는 재사용합니다.
7. 기존 [계약 테스트 harness](../../../test/contract/harness.ts)와
   [fake-model](../../../test/fixtures/fake-model.ts)을 사용합니다.
   테스트의 HOME·agent·session·DB·포트는 운영과 분리합니다.
   운영 계정·인증 설정 변경과 유료 모델 호출은 제외합니다.
   운영 배포, 브리지/OMO 재시작, launchd 활성화도 사전 검증에 포함하지 않습니다.
8. 테스트 소유 프로세스와 임시 환경만 정리합니다. 후보 설치, 원본 설치,
   로그, 체크 결과 JSON과 검증 산출물은 보존합니다.
   운영 프로세스나 다른 작업의 자원을 정리하지 않습니다.

### 판정과 최종 보고

실패를 예상했다는 이유로 통과로 바꾸거나 테스트를 약화하지 않습니다.
`compat.json`이 운영 버전을 가리켜 후보의 `versions` 테스트만 실패한 경우도
그 실행은 실패입니다. 사전 검증을 통과시키려고 `compat.json`을 바꾸지 않습니다.
후보 버전 반영은 별도 컨펌한 릴리스 변경으로 처리합니다.

| 판정 | 근거 |
| --- | --- |
| 교체 가능 | 정한 검증과 후보 버전 기준 CI를 모두 통과했고 미검증 조건이 없음. 실제 교체는 별도 사용자 승인 필요 |
| 조건부 교체 가능 | 남은 조건과 실패 원인을 특정했으나 후보 CI 또는 일부 검증이 남음. 조건을 통과하기 전 교체하지 않음 |
| 교체 불가 | 미해결 기능 회귀, 필요한 패치 누락 또는 원인이 확인되지 않은 실패로 호환성을 입증하지 못함 |

최종 보고에는 다음을 모두 적습니다.

- 판정, 운영 기준 버전과 후보 버전, 기준 소스 SHA와 후보 절대 경로.
- 패치별 상류 반영 여부, 유지·포팅·제거 상태와 코드·해시·시험 근거.
- `check.ts`와 두 버전의 `test:all` 결과(통과/실패 수·종료 코드),
  재사용한 증거, 남은 조건과 미검증 항목.
- 릴리스 PR에서 `compat.json`을 후보 버전으로 반영하고 **후보 기준 CI**를
  통과시켜야 하는지 여부. 운영 버전을 설치한 dev CI는 후보 CI의 증거가 아닙니다.
- 별도 승인 후 교체·복구 절차, 예약 상태, 운영 미변경 여부와 정리한 테스트 자원.

### ee398023 기준 사례

2026-10-05의 후보는 `5.1.19-zgw`(senpi `2026.10.10`),
운영 기준은 `5.1.10-zgw`(senpi `2026.10.1-3`)입니다.
후보 경로는 `/Users/janos/.zigmini-gateway/omo/5.1.19-zgw`입니다.
기능 커밋 `ccdd08d`, 비교 검사 커밋 `efef70a`, dev 머지
`763fcd5229e3097796f9d1c3b768640bd632b74b`를 구분합니다.
`efef70a`와 dev 머지는 같은 Git 트리
`d0e536c24907e9237f885eda3a5472f69d08b49b`입니다.

| 검사 | 단위 통과/실패 | 계약 통과/실패 | 실행 결과 |
| --- | --- | --- | --- |
| 후보 `check.ts 5.1.19` (앞선 검사) | 588/0 | 선택 계약 29/0 | 통과 |
| `efef70a` 운영 기준 `test:all` | 594/0 | 전체 계약 68/0 | 종료 코드 0 |
| 같은 트리 후보 `test:all` | 594/0 | 전체 계약 67/1 | 종료 코드 1 |

후보 실패는 `versions.contract.test.ts` 한 건입니다. `compat.json`은
OMO `5.1.10` / senpi `2026.10.1-3`인데 후보는 `5.1.19` /
`2026.10.10`이므로 불일치했습니다. 판정은 **조건부 교체 가능**입니다.
[dev CI 37324089788](https://github.com/owen-ever/zigmini-gateway/actions/runs/37324089788)는
성공했으나 `compat.json`의 `5.1.10-zgw` 기준입니다.
릴리스 PR에서 후보 버전 기준 CI를 통과시켜야 합니다.

근거 파일(호스트 로컬, 재실행하지 않고 보존):

- `~/.zigmini-gateway/omo/checks/2026-10-05T14-06-25-055Z-5.1.19-zgw.json`.
- `/Users/janos/Developer/zigmini-gateway-wt/omo-5119-ee398023/.omo/evidence/omo-5119-ee398023/`의
  `run-final.sh`, `final-status.txt`, `final-test-all-default.log`,
  `final-test-all-5.1.19-zgw.log`.
- 패치별 근거는 아래 "OMO 5.1.19 gateway port" 절과
  [버전별 매니페스트](omo-5.1.19-gateway-port.manifest.json)에 있습니다.
  shared-auth와 question-permission은 유지했고 task7은 새 버전에 포팅했습니다.

### 별도 승인 후 교체와 복구

이 절은 사전 검증에서 실행하지 않습니다. 사용자 교체 승인과 남은 검증 조건의
충족을 먼저 확인합니다. 저장소의 [업데이트 절차](../../../README.md#업데이트-절차)와
버전·릴리스 규칙을 따릅니다.

1. 릴리스 변경에서 후보의 `compat.json`과 필요한 게이트웨이 변경을 반영합니다.
   후보 기준 릴리스 PR의 필수 CI를 통과시킨 뒤 승인된 PR을 GitHub에서
   merge commit으로 머지합니다. main 체크아웃은 `git pull --ff-only`로 갱신합니다.
2. 필요한 게이트웨이 변경은 main에서 `./deploy.sh`로 배포하고 헬스를 확인합니다.
   [미해결 과제](../../../docs/open-issues.md)의 Opus 재시작·압축 문제를 확인합니다.
3. main에서 `./check-omo.sh <고정 버전> --accept`로 후보를 다시 검사하고
   운영 링크를 바꿉니다. 이 명령은 `compat.json`도 다시 씁니다.
   결과 diff를 확인하고 해당 명령이 만든 차이만 처리합니다.
   다른 변경을 일괄 되돌리지 않습니다.
4. `host/omo-bridge/restart.sh`로 브리지와 OMO를 교체합니다.
   바쁘면 스크립트가 거부합니다. 진행 중 턴을 끊는 `--force`는 그 중단까지
   사용자가 허가했을 때만 사용합니다. 실행 버전과 `/api/health`의
   `"omo":"ready"`를 확인한 뒤 운영 교체 완료로 보고합니다.
5. 복구가 필요하면 보존한 이전 설치를 `current` 대상으로 되돌리고
   같은 브리지 재시작·버전·헬스 확인을 수행합니다. ee398023의 복구 대상은
   `5.1.10-zgw`이며, 링크 복구 명령은
   `ln -sfn 5.1.10-zgw ~/.zigmini-gateway/omo/current`입니다.
   해당 게이트웨이 변경은 이전 버전 비교 검사도 통과했습니다.
   후속 후보에서는 그 호환성과 `compat.json` 복구 필요성도 따로 보고합니다.

예약 재개는 운영 교체 승인과도 별개입니다. 교체 뒤에도 별도 지시 없이
`com.zigmini.omo-check`를 켜지 않습니다.

## Current production build

- The gateway runs `~/.zigmini-gateway/omo/current` -> `5.1.10-zgw`. Production
  startup does not set `ZGW_OMO_BIN`; the bridge resolves `omo/current`.
  `ZGW_OMO_BIN` is for tests only.
- `buildPatched` in `host/omo-check/check.ts` builds `5.1.10-zgw`:
  1. Copy the untouched stock install `~/.zigmini-gateway/omo/5.1.10` to
     `5.1.10-zgw.partial`.
  2. Check every original hash in `omo-5.1.10-gateway-port.manifest.json`.
  3. From `node_modules`, run `git apply --check`, then apply the patches
     listed in the manifest.
  4. Check every patched hash, then rename the copy to `5.1.10-zgw`.
  A failed build leaves no directory. The stock install is never modified.
- `check.ts` does this automatically for any version that has
  `omo-<version>-gateway-port.manifest.json`, then tests the `-zgw` build.
  A version without a manifest is tested as stock. Pinning requires
  `--accept` or `--nightly`; neither is part of the temporary check-only flow above.
- Build by hand from the repository root:
  `bun -e 'import { buildPatched } from "./host/omo-check/check.ts"; console.log(buildPatched("5.1.10"))'`
- The 2026-10-04 build is byte-identical to the earlier staged copy
  `zigmini-gateway-artifacts/omo-5.1.10-gateway-port` (`diff -r` is empty).

The sections below record why each patch exists.

## OMO 5.0.1 shared-auth correction (history; not in production)

`senpi-2026.9.27-shared-auth.patch` targets `@code-yeongyu/senpi`
2026.9.27 inside the gateway's OMO 5.0.1 **task7 staged runtime**. It is an
offline dependency patch, not a bridge extension, account alias, private auth
copy, or change to the user's credentials.

## Cause and correction

`AuthStorage.create()` reuses the process's shared file read state. On a matching
revision its constructor returns before populating its separate `data = {}`
snapshot. Native account commands use that empty synchronous snapshot, while
model authentication uses the populated asynchronous read state. Thus model
requests can work while `/gpt-account` reports no accounts.

The patch makes synchronous storage access use the same read state as async
credential resolution. Synchronous writes invalidate its file revision.
Account enumeration first refreshes metadata through `list()`, so external CLI
changes are visible without resolving API-key commands or exposing credentials.
The normal account implementation still validates IDs and atomically changes
only the requested pin.

## Exact tested artifact

The runtime used by the live native process was:

```text
~/Developer/zigmini-gateway-artifacts/confirmation-inbox-integration/
  .omo/runtime/omo-5.0.1-task7
```

Its `node_modules/omo-ai/bin/lib/package-paths.js` deliberately selects
`dist/cli.js`, **not** `dist/bundle/cli.js`. Relative RPC workers also load the
unbundled graph. The stock `~/.zigmini-gateway/omo/current` link pointed at
5.0.1 but was not the active executable override. Do not patch that unused copy
and claim activation.

SHA-256 under `node_modules/@code-yeongyu/senpi`:

| File | Original | Patched |
| --- | --- | --- |
| `dist/core/auth-storage.js` | `4c27638123474a1331e35ac8d1c2a068c11db20b6258f0898516c584bd8dfbb7` | `33fd2b866540625979033a685ff7512e21fb52aa940a5a1780d78ce40da94824` |
| `dist/core/credential-accounts.js` | `50b990a46fbc175efb6446034140f9590a028a3044f2547b9986604808340cf2` | `bc42d034cd9b8290cae07b331881e647257a893adfd4750bb3f833714c9bb468` |

The patch's forward check passes against the original; its reverse check
passes against the tested candidate. No live package was modified.

## Integration and later activation

1. Merge the verified feature commit into current `dev`, then run
   `ZGW_OMO_BIN=<candidate>/node_modules/.bin/omo bun run test:all` there.
   Promote verified `dev` to `main` under the repository's normal policy.
2. Stage a new package-only copy of the **active task7 runtime**, preserving its
   existing gateway patches. Never overwrite the loaded runtime directory.
   Check the original hashes above. From the staged
   `node_modules/@code-yeongyu/senpi` directory, check and apply this patch:

   ```sh
   git apply --check /absolute/main/host/omo-check/patches/senpi-2026.9.27-shared-auth.patch
   git apply /absolute/main/host/omo-check/patches/senpi-2026.9.27-shared-auth.patch
   ```

   Check the patched hashes. Keep the tested unbundled launcher selection.
   A stock bundled package requires the equivalent upstream TypeScript fix
   and a rebuilt bundle; this two-file patch alone does not fix that bundle.
3. Run the complete contract suite with `ZGW_OMO_BIN` pointing explicitly at
   the staged executable. The runtime acceptance gate now includes
   `provider-accounts.contract.test.ts`, so an uncorrected candidate cannot
   silently pass the old account-blind acceptance check.
4. Activation is a separate, currently unauthorized operation owned by main
   orchestration. Use its guarded native maintenance procedure only after
   real quiescence. Restore the same conversation/session paths, Goal/history,
   Astra/high selection and peer sessions. Do not use `stop.sh`, a blind kill,
   or restart voice services. Deploy gateway code only through `deploy.sh`
   from the main checkout if a gateway replacement is needed.
5. A session-only extension reload cannot replace a cached core AuthStorage
   module. A guarded native replacement is required. Afterwards verify
   `/gpt-account` metadata without pinning anything merely to test it.

No push, merge, release, deployment, pin change, or native activation was
performed for this fix.

## Selection scope

`/gpt-account pin <id>` changes the provider's pin in shared global
`~/.omo/agent/auth.json`. It is **not session-local**. Other gateway sessions
and CLI processes using that file see the preference on subsequent account
resolution. The existing pool prefers an available pinned account over
session affinity; a blocked pin can still fall back according to pool policy.
An in-flight request is not interrupted by this metadata change.

Before any real production switch, explain that global impact and confirm the
desired existing ID. The isolated tests use synthetic credentials only; they
do not switch the user's account, log in, log out, reorder credentials, or
create/delete real accounts.


## OMO 5.1.10 gateway port (in production since 2026-10-04)

The patches were first staged on a `cp -a` copy of the stock
`~/.zigmini-gateway/omo/5.1.10` install. This is OMO 5.1.10 / senpi
2026.10.1-3. Production now runs the `5.1.10-zgw` build described above.

- `omo-5.1.10-task7.patch` ports all 15 task7 senpi/dependency files
  plus launcher selection. RPC state projection moved into
  `rpc-session-state.js`; continuation fencing lives in the new
  `_continueAgentAfterCurrentRun` admission helper. pi dependencies are
  hoisted in this prefix, not nested below senpi.
- `omo-5.1.10-shared-auth.patch` uses a shared synchronous getter/setter,
  invalidates revisions on writes, refreshes account enumeration with
  `list()`, and preserves loaded/busy-read bookkeeping.
- `omo-5.1.10-question-permission.patch` restores task7's preset-based
  question-tool authorization. Stock 5.1.10 bypasses permission checks for
  `ask_user`, `request_user_input`, and `ask_user_question`. The existing
  read-only question contracts wait for that authorization before answering
  the question. The fix removes only those exemptions, leaving all other
  new internal-tool policy intact. It does not grant permissions or weaken tests.

All patches apply **from the new prefix's node_modules root**, with standard
context and no fuzzy or zero-context flags. Check all original hashes against
`omo-5.1.10-gateway-port.manifest.json` before applying, then all patched hashes.
Never apply these patches inside a reference or loaded runtime.

`buildPatched` performs exactly these checks; do not apply the patches by hand.

The launcher always selects `dist/cli.js`. Unbundled RPC worker URLs remain
relative to `session-worker-client.js` and resolve to `session-worker.js`,
which imports the same patched graph. Bundles and source maps are deliberately
unchanged; debugging maps therefore do not describe the port's added lines.
Generated task7 Python caches and its convenience worker shell wrapper are not
package changes and are not copied.

`test/contract/compat.json` on `main` records OMO 5.1.10 / senpi 2026.10.1-3.

Production switched to this build with an ordinary bridge restart after `dev`
passed `bun run test:all` with it. The separate account-cutover path was removed
on 2026-10-04.

SHA-256 for every changed file (paths below are relative to node_modules):

| File | Original | Patched |
| --- | --- | --- |
| `@code-yeongyu/senpi/dist/core/agent-session.d.ts` | `f65188fdc14c304ef0740e4432547b512949b631c8bb94941e87a3e31faaf575` | `a683e054b452eaa4ef846f60814d17132ba97150f3cb11f51e3961086e01787a` |
| `@code-yeongyu/senpi/dist/core/agent-session.js` | `f558b54146a98c63b831023abca0bfa0f29f85b2fa09641cd5b6871152aa1d1b` | `e7c1459867832ac199f93a7881c3ff7c0f51de9fc7eadec64dc6f94db0fc59db` |
| `@code-yeongyu/senpi/dist/core/auth-storage.js` | `fc7de500c5cc5a0e25811c599ae969e5984aacb51549082e9309b3c8cce562b3` | `7d62b779dc67a86e925317cd5ff2aec56a62d977559e652373b32cc49b282b71` |
| `@code-yeongyu/senpi/dist/core/credential-accounts.js` | `50b990a46fbc175efb6446034140f9590a028a3044f2547b9986604808340cf2` | `30e8dd21ed90902cf97f6d266ecca46834d36a28630f38b19fe3338268535f0d` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/events.d.ts` | `8fb12fba44abc0066360248855951833eca3684b0d340579db3409afe8a2c767` | `33b3c3f0257ffa9c1fb2158e533b59a3fab21e4dbfd10779e94f4f25d3589b10` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/events.js` | `0cb3728dc72f402fe22c3a5d6bfd2b0d04c6f19e5b34a4bbba5bfd30036df76d` | `481473e54efa40db7026b8f7e746da3bd83fd576c86567cab2c9c182c2f4c6d2` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/index.js` | `57ae490fddda45e2f7c08da571099833df098147908e7249f0a93469c6f4ee4d` | `130f2abaad5549c11d05759ee8e0c47d781736d89f4077bacc4f50ae9b2d153b` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/internal-tools.js` | `55e3bf1812cb479ea837fec6cf64b7c259c286ac33a3f9157b5f1c0720786728` | `e896a42e849d4ae162ee701e80defbf57dbd5ee0e55166589bd81a0c4fbe532b` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/prompt.js` | `11831dcdd2db49018d84796ae48d43e3d449aa975941778f44eded8ab54f824f` | `002810a6356d107fa8fec9ee8b3e593f312188ef5cc31fa95af7cf95d5693da9` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/service.js` | `15a0771182bd9fd80c3e20b00c8fd9795814d2556b5fbcf0a462823bfa4afd28` | `24571076a4a54266eb0a5905baf54f8f143b243ebfa75b7c1b1a2e854d905acf` |
| `@code-yeongyu/senpi/dist/core/extensions/builtin/permission-system/types.d.ts` | `24c8767ff56e8134c8578a78e5363b850c44a02e90ac36080787aa343f43d4b5` | `3f0c0876cf8a3fe64e92ddf30f9aabd761573ee8bfc16a25a17fed55ce10c3ba` |
| `@code-yeongyu/senpi/dist/core/extensions/types.d.ts` | `1d7142683ed9636c2add09e57d7511aa287d478331f5c4b65686186e09d444d7` | `de1e102a2c089de1301c7774d94745af09d0e706f0b1e3672317a5aec843a1ad` |
| `@code-yeongyu/senpi/dist/modes/rpc/connection-handler.js` | `39bc9c952b48ebe2903848acd62e117cde5da1d5ecb85f661211c31093c5ec2d` | `8baa2cf4139841e9dab09b2aa259c4c871d9da37df2ccbdd0cbe853efe8cc522` |
| `@code-yeongyu/senpi/dist/modes/rpc/rpc-input-validation.js` | `1f40000b46a453957d56e3143c0b0c7274084c726795f4abc980287c8007c20f` | `6f273100ff7088593fd247b2e392ced3ee5d8dc52915942128fe0861e7edf3ed` |
| `@code-yeongyu/senpi/dist/modes/rpc/rpc-session-state.js` | `270dfd11183a92adc6118c3cce1ccb0a774d37588d4b2b285b6003a9a4a2c360` | `93698fbc411792eee407bf3c4f071a9d850443afff311a74dd0f11c5a7932054` |
| `@code-yeongyu/senpi/dist/modes/rpc/rpc-types.d.ts` | `efbbf500e99762ec80f9997918b8503e8eab744b68c76a054e933e73ac74f450` | `1786bc153211ca5992e8112b6da530d340a227a8073e0ed57e5b65c8c5654958` |
| `@earendil-works/pi-agent-core/dist/agent.d.ts` | `af6ade5767e8e4ee03e02f61a411e49908116308e43c2f9c88dc6951d2e83dae` | `2455a29e9012a1dc2b4a961cd903c2e3926539fc8a3727a15e6ce9d88c27b080` |
| `@earendil-works/pi-agent-core/dist/agent.js` | `f121bd1f4ed2ceadffa4c3b6ff8a3dca91e38f8e9a671eb2eddc96f7fc2291cd` | `e95efadcc2a0db8fb84a80c6318423b81a7487138044f017958e6f0a889a5a79` |
| `@earendil-works/pi-ai/dist/types.d.ts` | `9aadf90d4d891205c300497683b2421dc5c49def76b462017ece06056e5ef0ef` | `601ad2f2fa99857198a4fb7f9eb88166c3e59cefef26dbebb1df962487ef0391` |
| `omo-ai/bin/lib/package-paths.js` | `da57bd6016ab85a0f65f53cde53ca3b2e8606e2efc515bcb592d637c24401e67` | `5b04c53e97e45832793963762f2af6dfedff00fe28e46a8a87061d64cfd3afb9` |

## OMO 5.1.19 gateway port (candidate for 0.7.0-beta.9)

Stock `~/.zigmini-gateway/omo/5.1.19` is OMO 5.1.19 / senpi 2026.10.10.
`buildPatched("5.1.19")` builds `5.1.19-zgw` from it with
`omo-5.1.19-gateway-port.manifest.json` (23 files, original and patched
SHA-256 for each). Production keeps `5.1.10-zgw` until the beta.9 switch.

Why the nightly check blocked 5.1.17: no 5.1.17 manifest existed, so the check
tested the stock install. Stock 5.1.17 and stock 5.1.19 both fail the same four
contract tests: the three `provider-accounts` shared-auth tests and the
`ask_user_question` replay to a new connection.

- `omo-5.1.19-shared-auth.patch`: same content as the 5.1.10 patch; it applies
  unchanged. Still required: stock 5.1.19 fails the three shared-auth tests.
- `omo-5.1.19-question-permission.patch`: same content as the 5.1.10 patch.
  Still required: stock `internal-tools.js` still exempts `ask_user`,
  `request_user_input` and `ask_user_question` from permission checks.
- `omo-5.1.19-task7.patch`: the 5.1.10 patch fails on nine files. The port
  starts from the 5.1.12 port (`feat/omo-5112-rollout-09740f57`, `912c484`),
  which also maps `clientInputId` into upstream `clientMessageIdentity`.
  On 5.1.19 that port fails six hunks; they were moved by hand:
  - `connection-handler.js`: `select` and `input` keep upstream
    `dialogCall(opts)` (`toolCallId`) and add `nativePermission` / `required`.
  - `permission-system/prompt.js`: the dialog options keep the upstream
    tool-call identity and add `nativePermission`; the feedback input is
    `required: false`; a feedback denial returns its `choice`.
  - `permission-system/service.js`: reply and cascade replies carry
    `correlationId` and `source`; `permission-system/index.js` imports
    `randomUUID`.
  - `rpc-session-state.js` / `rpc-types.d.ts`: `clientInputIdentity`,
    `atomicQueuedResume` and `queueEpoch` next to upstream
    `pendingModelSwitch`.
  Still required: senpi 2026.10.10 has no `resume_queued_input`, `queueEpoch`,
  `atomicQueuedResume`, `clientInputIdentity` or `nativePermission`
  correlation, and the gateway uses all of them (`src/hub.ts`, `src/work.ts`,
  `src/decisions.ts`, `host/omo-bridge/bridge.ts`). Upstream
  `clientMessageId` and permission `toolCallId` are different contracts.

The launcher still selects `dist/cli.js`, as for 5.1.10.

Two gateway changes ship with this port; both also pass with 5.1.10-zgw:

- `src/work.ts`: senpi 2026.10.6 (#2567) publishes `agent_settled` with
  `reason: "session_closed"` before it seals a session closed or parked
  mid-turn. The work router no longer reconciles on that event; it read the
  closing session and got `get_entries: unknown_session`.
- `test/contract/session-reload.contract.test.ts`: senpi 2026.10.5 (#1960)
  adds `memory` heap sizes to `list_sessions` rows. The test compares the rows
  without that field.

`test/contract/compat.json` stays at 5.1.10 until the beta.9 release commit:
local tests without `ZGW_OMO_BIN` use `omo/current` (5.1.10-zgw), and the
`versions` contract test compares it with `compat.json`.
