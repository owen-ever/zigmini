# 저장소 스키마 14 → 22와 세션 파일 형식의 위험 (OMO 5.1.79 → 5.1.188)

코드만 읽었습니다. 엔진을 띄우지 않았고, `~/.omo`와 `~/.zigmini` 아래의 파일은 열지 않았습니다. `확인됨`은 이번에 해당 코드를 열어 본 것입니다. 실제로 돌려 본 결과라는 뜻은 아닙니다. 그 밖은 `추정`입니다.

경로 줄임말:
- `N/` = `omo-188:packages/omo-senpi/src/components/thread/gateway/`, `O/` = `omo-old:`의 같은 폴더
- `SN/` = `senpi-188:packages/coding-agent/src/`, `SO/` = `senpi-old:packages/coding-agent/src/`
- 라벨이 없는 `src/`, `host/`, `test/`, `docs/`, `.omo/`는 게이트웨이 저장소(GW)입니다.

## 결론

- **확인됨:** 새 엔진은 옛 저장소와 옛 세션 파일을 엽니다. 저장소는 14에서 22로 올리고, 버전 3 세션 파일은 형식을 바꾸지 않습니다.
- **확인됨:** 5.1.79는 22 저장소를 거부합니다. 5.1.79에는 하한(reader floor)을 읽는 코드가 없어서, 하한이 14여도 결과가 같습니다.
- **확인됨:** 승격 전의 새 세대 확인이 진짜 에이전트 폴더로 세션을 엽니다. 그 확인이 실패해 "바뀐 것 없음"으로 되돌려도 저장소는 이미 22일 수 있습니다.
- **확인됨:** 게이트웨이의 스키마 검사는 새 엔진에서 조용히 꺼집니다. 정규식이 새 묶음의 코드 모양을 찾지 못하고, 그때는 검사 없이 시작합니다. 5.1.164 묶음으로 재현했습니다.
- **확인됨:** 새 엔진은 SIGUSR1만으로는 배수하지 않습니다. 지금 브리지는 SIGUSR1만 보냅니다. 새 엔진이 옛 세대가 되는 두 번째 업데이트부터 문제가 됩니다.
- **확인됨:** 업데이트는 게이트웨이 DB만 백업합니다. 엔진 저장소를 백업하거나 복원하는 코드는 없습니다.
- **확인됨:** 직접 만든 엔진에 `omoBuild` 표식이 들어가면, 새 엔진은 공유 저장소를 올리지 않고 `gateway_migration_failed`를 냅니다.
- **추정(권장):** 이식판을 내기 전에 옛 엔진 개정판에 하한 읽기와 새 영수증 키를 넣는 것이 안전합니다. 하한 읽기만 넣으면 부족합니다(1절 v19).

## 1. 15~22단계가 바꾸는 것

단계 수는 확인됨입니다. 두 소스의 `GATEWAY_MIGRATIONS` 최상위 항목을 세었습니다. omo-188은 22개, omo-old는 14개입니다. 게이트웨이의 `supportedSchema`도 5.1.79 묶음에서 14를 돌려줍니다. omo-old의 마지막 단계는 v14입니다(`O/schema.ts:327-361`).

| 단계 | 바뀌는 것 | 성격 | 근거 |
|---|---|---|---|
| v15 | `mode_effective`에 `start` 허용. `deliveries` 표를 새로 만들고 모든 행을 복사한 뒤 옛 표를 지웁니다 | **표 재작성**. 값과 rowid는 그대로 | `N/schema.ts:391-438` |
| v16 | `collapse_key` 열과 부분 색인 | 추가만 | `N/schema.ts:440-444` |
| v17 | `thread_creations`에 열 3개, `thread_metadata` 표, 색인 | 추가만 | `N/schema.ts:446-459`, `:55` |
| v18 | `subsession_notices` 표 | 추가만 | `N/schema.ts:461-470` |
| v19 | `receipts`에 `receipt_key_format` 트리거 | **옛 쓰기를 막음** | `N/receipt-schema.ts:21-31` |
| v20 | 차례 예약 열 2개 | 추가만 | `N/schema.ts:473-475`, `:58-61` |
| v21 | 부분 색인 4개 | 추가만 | `N/schema.ts:477-484` |
| v22 | 보존 정리용 색인 4개 | 추가만 | `N/schema.ts:486-493` |

- 8단계 가운데 기존 행을 옮겨 쓰는 것은 v15 하나입니다. 값의 뜻은 바꾸지 않습니다(확인됨).
- v19는 "추가만"으로 보기 어렵습니다. 새 키는 32바이트 BLOB이어야 합니다. 게이트웨이 저장소가 스스로 만든 `auto:<배달 ID>` 키만 예외입니다. 다른 글자 키는 `explicit receipt keys require an upgraded writer`로 중단됩니다(`N/receipt-schema.ts:25-30`).
- 5.1.79의 스레드 도구는 키를 주지 않으면 `call:<호출 ID>`라는 글자 키를 씁니다(`omo-old:packages/omo-senpi/src/components/thread/tools.ts:176`). 그래서 22 저장소에 쓰면 트리거에 걸립니다(코드는 확인됨, 실제 오류 모양은 추정).
- 하한이 14로 남은 이유는 주석에 있습니다. 같은 주석이 하한 이전 바이너리는 스키마 14를 포함해 모두 거부한다고 적습니다(`N/schema.ts:505-515`).

## 2. 새 엔진이 옛 데이터를 여는가

### 2a. 저장소

- **시점:** 엔진 시작이 아니라 저장소를 처음 쓰는 때입니다. 저장소 객체를 만드는 것만으로는 파일을 열지 않습니다(`N/registration.ts:255`). 첫 작업이 워커를 띄우고(`N/store.ts:167`, `:225`), 워커가 여는 중에 `migrate`를 부릅니다(`N/store-worker.ts:1115`).
- 보통은 첫 세션 열기입니다. 세션 등록이 `registerIncarnation`을 부릅니다(`N/registration.ts:322`). 세션 시작 때의 옛 우편함 가져오기도 저장소를 엽니다(`N/../component.ts:507`, `:544-547`).
- **방식:** 단계마다 따로 트랜잭션을 겁니다. 버전 번호와 하한은 같은 트랜잭션에 기록합니다(`N/store-ops.ts:577-594`). 두 프로세스가 동시에 열어도 각 단계는 한 번만 적용됩니다(`N/store-ops.ts:541-545`).
- **실패:** 실패한 단계만 되돌립니다. 앞서 끝난 단계는 남습니다. 예를 들어 17에서 멈출 수 있고, 이 경우에도 5.1.79는 거부합니다. 워커는 연결을 닫고 오류를 올립니다(`N/store-worker.ts:1122-1140`). 실패는 기억하지 않으므로 다음 호출이 다시 시도합니다(`N/store.ts:248-256`).
- 등록이 실패하면 로그를 남기고 `failed`를 돌려줍니다(`N/registration.ts:327-341`). 대화는 계속되지만 스레드 배달이 안 됩니다(추정).
- **우리 빌드의 함정(확인됨):** `OMO_PACKAGE_DIR`의 `package.json`에 `omoBuild.command`가 있으면 개발 빌드로 봅니다(omo-188의 `dev-build-runtime.ts` 16-28행, `packages/omo-senpi/src/components/` 아래의 에이전트 폴더 구성요소). 개발 빌드는 공유 저장소의 이전을 거부합니다(`N/store-ops.ts:526-539`). 표식은 빌드 스크립트가 빌드 정보를 받을 때만 넣습니다(`omo-188:script/build-omo-binary.ts:220-227`).

### 2b. 세션 파일(JSONL)

- 형식 버전은 양쪽 모두 3입니다(`SO/core/session-manager.ts:220`, `SN/core/session-manager.ts:246`). 이전 함수는 v1→v2, v2→v3뿐입니다(`SN/core/session-manager.ts:696-706`).
- 버전 3 파일을 열어도 전체를 다시 쓰지 않습니다. 다시 쓰는 것은 버전 3 미만일 때입니다(`SN/core/session-manager.ts:1649-1651`). 옛 엔진도 같습니다(`SO/core/session-manager.ts:1497-1498`).
- 끝줄이 깨졌으면 그 부분만 정리합니다. 양쪽 모두 여는 때에 합니다(`SN/core/session-manager.ts:1590-1592`, `SO/core/session-manager.ts:1443`).
- 새로 생긴 것은 머리글의 `engineVersion`입니다. 새로 만드는 파일에만 쓰고, 옛 파일에는 채우지 않습니다(`SN/core/session-manager.ts:1725-1728`, `senpi-188:packages/coding-agent/docs/session-format.md`의 머리글 설명).
- 압축 기록에 `firstUserMessage`, `userLanguage` 같은 선택 항목이 늘었습니다(`SN/core/session-manager.ts:383`, `:3016`). 기록 종류 14가지(머리글 포함)는 양쪽이 같습니다.
- 쓰는 동안 `<세션 파일>.lock` 파일을 만들고, 끝나면 지웁니다. 안에 pid와 시작 시각이 있습니다(`SN/core/session-file-lock.ts:39-44`, `SN/core/lock-owner.ts:4-9`). 옛 엔진의 추가 쓰기는 이 잠금을 쓰지 않습니다(`SO/core/session-manager.ts:2047-2049`).

### 2c. 첫 시작 때 에이전트 폴더에서 바뀌는 것

- 시작 이전을 모은 `migrations.ts`는 두 태그에서 내용이 같습니다(`diff` 결과 없음). `extension-system-migration.ts`와 `legacy-dir-copy.ts`도 같습니다. 5.1.79가 이미 끝낸 일이므로 새로 옮길 것은 거의 없습니다(추정).
- 그 목록은 다음과 같습니다(`SN/migrations.ts:230-255`): `auth.json`이 없을 때만 `oauth.json`과 설정의 키 옮기기(`:33`), 최상위 `*.jsonl` 옮기기, `tools/`의 fd와 rg 옮기기, `keybindings.json` 고치기, `commands/`를 `prompts/`로 바꾸기.
- `brand-dir-migration.ts`와 `legacy-senpi-dir-migration.ts`의 차이는 옮긴 브랜드 홈(`OMO_HOME`)을 건너뛰는 조건입니다(`SN/brand-dir-migration.ts:86-87`).
- **새로운 쓰기 1:** Claude CLI 계정 폴더마다 `.senpi-account.json`을 만듭니다(`SN/core/extensions/builtin/anthropic-subscription/claude-cli-account-link.ts:13`, `:71-92`). 토큰은 없습니다.
- **새로운 쓰기 2:** 끊긴 계정 연결을 찾으면 `auth.json`을 고칩니다. 먼저 `auth.json.backup-<시각>`을 남깁니다(`SN/core/auth-storage.ts:816-835`, `:847-856`, `:1211-1223`).
- **새로운 쓰기 3:** 은퇴한 세션 표시를 `retired-sessions/<세션 ID>.json`에 둡니다(`SN/core/session-retirement.ts:46`, `:67-72`).
- **에이전트 폴더 밖:** OMO 설정 `~/.omo/omo.jsonc`의 하위 작업 분류 이름을 바꿉니다. 새 엔진은 `deep-low`와 `deep-high`를 `deep` 하나로 합칩니다. `ultrabrain`, `artistry`, `git`, `writing`도 다른 이름에 합칩니다(`omo-188:packages/omo-config-core/src/schema/legacy-category-names.ts:4-15`). 이름이 겹치면 뒤의 항목은 버립니다. 이전 때 백업 사본을 만듭니다(`omo-188:packages/omo-config-core/src/migration/batch.ts:57-58`).

## 3. 새 엔진을 한 번 쓴 뒤 옛 엔진으로 되돌리기

### 3a. 저장소

- 5.1.79는 저장소 버전이 자기 단계 수보다 크면 바로 `GatewaySchemaVersionError`를 던집니다(`O/store-ops.ts:352-358`). 오류 코드는 `gateway_schema_too_new`입니다(`O/schema.ts:3-4`).
- 이 검사는 하한을 보지 않습니다. 따라서 22 저장소는 하한과 상관없이 거부됩니다(확인됨). 게이트웨이 브리지도 시작 전에 막습니다(`host/omo-bridge/bridge.ts:47-51`). 이때 상태는 `schema_too_new`이고, 대화 자체를 할 수 없습니다.

### 3b. 세션 파일

- senpi-old는 더 높은 세션 버전을 거부하지 않습니다. 버전이 3 이상이면 이전 없이 읽습니다(`SO/core/session-manager.ts:618-622`). 지금은 새 파일도 버전 3입니다.
- 줄은 형식 검사 없이 JSON으로 읽습니다(`SO/core/session-entry-file.ts:26-34`). 모르는 기록 종류는 모델 문맥에서 빈 결과가 됩니다(`SO/core/session-manager.ts:790-833`). 버리거나 멈추지 않습니다.
- **잃는 것:** 옛 엔진은 압축 기록의 `firstUserMessage`를 읽지 않습니다. 새 엔진에서 압축한 대화는, 되돌린 뒤 첫 요청 원문이 모델 문맥에서 빠질 수 있습니다. 파일에는 남아 있습니다(확인됨: `SO/core/session-manager.ts:825-831`, `SN/core/session-manager.ts:905`).
- 옛 엔진은 `retired-sessions/`를 모릅니다. 은퇴한 세션이 다시 열릴 수 있습니다(추정).
- 하위 작업 기록에는 `host_claim`이 추가됩니다. 옛 파서는 아는 항목만 골라 읽습니다(`omo-old:packages/senpi-task/src/store/record-parse.ts:44-119`). 새 거절 사유도 그 항목만 버립니다(`omo-old:packages/senpi-task/src/store/model-refusals-parse.ts:4-7`).

### 3c. 되돌림 전에 백업할 것

새 엔진을 처음 시작하기 전에 받습니다. 첫 줄은 되돌리기에 꼭 필요합니다. 나머지는 설정이나 기록을 지키는 용도입니다.

| 경로 | 까닭 | 근거 |
|---|---|---|
| `~/.omo/agent/gateway/gateway.sqlite`, `-wal`, `-shm` | **필수.** 첫 세션에서 22로 올라가고, 5.1.79가 거부합니다. 파일들을 한 묶음으로 받아야 합니다 | `N/store-ops.ts:577-594`, `O/store-ops.ts:356` |
| `~/.omo/agent/gateway/inbox/` | 저장소의 배달 행과 짝인 표시 파일입니다. 같은 시각의 사본이 맞습니다 | `O/store-ops.ts:242-252` |
| `~/.omo/agent/auth.json` | 계정 연결을 고칠 때 다시 씁니다. **자동 복원은 금지합니다.** 그사이 바뀐 갱신 토큰을 옛 값으로 덮을 수 있습니다(추정) | `SN/core/auth-storage.ts:1211-1223` |
| `~/.omo/omo.jsonc`(또는 `omo.json`) | 에이전트 폴더 밖입니다. 분류 이름을 합치면 항목이 빠질 수 있고, 옛 엔진은 `deep`을 `deep-low`로만 바꿉니다 | `omo-188:.../legacy-category-names.ts:8-15`, `omo-old:.../legacy-category-names.ts:8` |
| `~/.omo/agent/settings.json`, `keybindings.json` | 조건이 맞을 때만 고칩니다. 옛 엔진도 같은 일을 하므로 위험은 낮습니다 | `SN/migrations.ts:53-66`, `:138-150` |
| `~/.zigmini/sessions/` | 선택. 에이전트 폴더 밖이고 옛 엔진이 읽을 수 있습니다. **복원하면 새 대화가 사라지므로 되돌릴 때 쓰지 않습니다** | `src/runtime/paths.ts:136`, `SO/core/session-manager.ts:622` |

백업과 복원의 조건:
- 5.1.79가 도는 동안 짧은 SQLite 프로그램으로 저장소를 열면 안 됩니다. 닫을 때 살아 있는 엔진의 `-wal`과 `-shm`을 지울 수 있습니다. 이 결함은 5.1.84에서 고쳤습니다(`omo-188:CHANGELOG.md:1796`).
- 확실한 방법은 이 폴더를 쓰는 OMO를 모두 멈추고 파일을 복사하는 것입니다. 실행 중 복사는 본 파일과 WAL의 시점이 어긋날 수 있습니다(추정).
- 복원도 OMO가 하나도 없을 때 해야 합니다. 복원하면 백업 뒤의 스레드 배달과 영수증은 사라집니다.

## 4. 게이트웨이 업데이트 중의 겹침

**겹칩니다(확인됨).** 새 세대를 띄우고 확인한 뒤 게이트웨이를 바꾸고, 그다음 옛 세대를 배수합니다(`src/update/handoff.ts:137-198`). 두 세대는 같은 에이전트 폴더 규칙을 씁니다(`src/update/handoff-system.ts:157-172`). 계획 문서도 같은 위험을 적었습니다(`.omo/plans/gateway-zero-downtime-upgrade.md:284`). 겹침은 최대 1시간 또는 6시간입니다(`src/runtime/overlap-policy.ts:9-10`, `:46`).

### 저장소가 22로 오르는 순간

- 새 세대 확인은 임시 세션을 실제로 엽니다(`src/update/handoff-system.ts:91-101`, `:193`). 이 시점은 승격 전입니다(`src/update/handoff.ts:156`).
- 확인이 실패하면 새 세대를 끄고 "실행 중인 것은 그대로"로 보고합니다(`src/update/handoff.ts:157-160`). 옛 엔진은 살아 있지만 저장소는 이미 22일 수 있습니다. 이때 브리지가 다시 시작하면 검사에 걸려 뜨지 않습니다.
- 설치 때의 시험 실행은 임시 홈과 임시 에이전트 폴더를 씁니다(`src/engine/install.ts:290-295`). 이 단계는 진짜 저장소를 올리지 않습니다.

### 그때 5.1.79에서 생기는 일

- 5.1.79는 **여는 때만** 버전을 봅니다. 쓰기 트랜잭션을 시작할 때는 보지 않습니다(`O/store-ops.ts:191-201`, 검사 호출은 `:377`, `:379`, `:392`뿐). 새 엔진은 읽기와 쓰기마다 다시 봅니다(`N/store-ops.ts:286-314`).
- 이미 연 워커는 한동안 계속 읽고 씁니다. 글자 키 영수증은 v19 트리거에 걸립니다.
- 워커는 60초 쉬면 닫힙니다(`O/constants.ts:24`). 다음 호출은 다시 열다가 `gateway_schema_too_new`로 실패합니다. 도구 답은 "새 OMO가 이미 올렸다"는 내용입니다(`omo-old:packages/omo-senpi/src/components/thread/errors.ts:90-109`).
- 도는 모델 턴 자체는 저장소와 별개라 이어집니다(추정). 스레드 도구, 받은 배달, 새 세션 등록이 멈춥니다(`O/registration.ts:290-311`).
- 7 → 10으로 올릴 때도 같은 겹침을 시험했습니다. 통과 조건에 "올린 뒤에도 옛 엔진이 살아 있음"이 있습니다(`test/fixtures/schema-update-handoff.ts:277-279`). 스레드 도구가 동작한다는 뜻은 아닙니다.

### 엔진 쪽의 다운그레이드 거부(#8571)

- 새 호스트는 옛 엔진으로 넘기는 요청을 스스로 거부합니다. 허용하려면 일회용 동의 기록이 필요합니다(`SN/modes/rpc/host-handoff-admission.ts:9-18`, `SN/modes/rpc/host-downgrade-consent.ts:2-10`).
- 게이트웨이의 전체 되돌리기는 넘기기가 아닙니다. 둘 다 멈추고 옛 것을 다시 시작합니다(`src/update/helper.ts:311-331`). 그래서 #8571이 직접 막지는 않습니다. 막는 것은 저장소 스키마입니다.
- 되돌리기는 `schema_too_new`도 끝난 상태로 받아들입니다(`src/update/helper.ts:332`). 대화를 못 하는데도 `rolledBack: true`가 될 수 있습니다(`:340`).
- **SIGUSR1:** 새 호스트는 배수 요청 기록이 없는 SIGUSR1을 무시하고 계속 일합니다(`SN/modes/rpc/host-drain-channels.ts:75-84`). 브리지는 SIGUSR1만 보냅니다(`host/omo-bridge/bridge.ts:486`).
- 5.1.79에서 나가는 첫 업데이트는 괜찮습니다. 옛 엔진은 SIGUSR1로 배수합니다(`SO/modes/rpc/multi-session-host.ts:655`). 그다음부터는 마감까지 기다렸다가 SIGTERM으로 끝납니다(`src/update/handoff.ts:182-195`).
- 새 승인 절차로 바꾸는 것만으로는 안 맞을 수 있습니다. 새 엔진은 공개 소켓에서 후속 엔진이 답하는지 봅니다. 후속이 없으면 세션이 없는 호스트만 배수합니다(`SN/modes/rpc/host-handoff-admission.ts:15-20`). 우리 슬롯은 소켓이 서로 다릅니다. 따라서 우리 배수 명령을 이식해야 합니다(추정).
- 개정 24도 나머지 세션에는 SIGUSR1 배수를 씁니다(`W704:host/omo-check/patches/README.md:38-39`). 이식할 때 함께 고쳐야 합니다.

### 게이트웨이 스키마 검사의 현재와 고칠 점

- **방향:** 저장소가 엔진 지원보다 **높을 때만** 막습니다(`src/engine/schema-guard.ts:149-152`).
- **위치:** 업데이트 요청(`src/update/request.ts:101-106`), 설치 전과 선택 전(`src/engine/install.ts:434-437`, `:445`), 새 슬롯 시작 전(`src/update/handoff-system.ts:158-174`), 브리지 시작(`host/omo-bridge/bridge.ts:47-51`), doctor(`src/cli/doctor.ts:436-443`).
- **오류 이름:** 상수 `ENGINE_SCHEMA_INCOMPATIBLE`의 값은 `engine_schema_incompatible`입니다(`src/engine/install.ts:407`). 업데이트 거부 코드는 `schema_incompatible`, 상태 값은 `schema_too_new`입니다(`src/engine/schema-guard.ts:20`, `:143`).
- 스키마를 올리는 업데이트는 확인을 한 번 받습니다. "되돌리면 옛 엔진이 읽지 못할 수 있습니다"라고 알립니다(`src/update/request.ts:19`, `:90-95`, `:123-124`).

고칠 점:
1. **지원 수 읽기.** 정규식은 `if(a>b.length)throw new X(a,b.length)`를 찾습니다(`src/engine/thread-schema.ts:39`). 새 묶음은 그 사이에 하한 검사가 있습니다. 5.1.164 묶음에서 `schema_check_not_found`가 났습니다(이번에 읽기 전용으로 실행). 5.1.188도 소스가 같은 모양입니다(`N/store-ops.ts:491-495`).
2. **실패 시 통과.** 지원 수를 모르면 `unknown`이고 시작을 막지 않습니다(`src/engine/schema-guard.ts:157`, `:187-189`). 고정 엔진은 `compat.json` 값과 다르거나 읽지 못하면 설치를 거부해야 합니다.
3. **하한 반영.** 저장소의 `gateway_meta.reader_floor`를 함께 읽어야 합니다. 엔진이 하한을 읽을 줄 알고 하한이 지원 범위 안이면 허용합니다. 지금 비교는 새 엔진끼리도 불필요하게 막습니다.
4. **올리기 전 백업.** 새 세대를 시작하기 전에 저장소 사본이 있어야 합니다. 실패 처리에는 "저장소가 이미 올랐는가" 확인을 넣어야 합니다.
5. **고정 값.** `src/engine/compat.json`의 `threadSchema`를 22로 바꿉니다.

**대안 비교(추정):** 백업 복원은 OMO를 모두 멈춰야 하고 최근 배달을 잃습니다. 옛 엔진의 새 개정판이 하한을 읽고 BLOB 영수증 키를 쓰게 하면, 겹침과 되돌리기를 함께 풀 수 있습니다. 두 번째를 권합니다. 이 개정판을 이식판보다 먼저 배포해야 하고, 백업은 안전망으로 남깁니다.

## 5. 같은 맥의 다른 OMO

- 하한을 처음 읽는 배포판은 5.1.82입니다. 변경 기록은 5.1.81 이하가 새 저장소를 다시 열 때 거부한다고 적습니다(`omo-188:CHANGELOG.md:1869`).

| 다른 OMO | 22 저장소에서 |
|---|---|
| 5.1.81 이하(5.1.79 포함) | 다시 열 때 `gateway_schema_too_new`. 이미 연 것은 잠시 버팁니다 |
| 5.1.82 이상, v19 이전 스키마 | 하한 14를 읽고 엽니다. 다만 글자 키 영수증은 트리거에 막힙니다(추정) |
| v19~v21 스키마를 아는 판 | 열고 쓸 수 있습니다(추정) |
| 5.1.160 이상(v22) | 그대로 씁니다. v21과 v22는 5.1.160에 들어갔습니다(`omo-188:CHANGELOG.md:434`, `:463`) |

- 반대 방향도 있습니다. 전역 OMO가 먼저 22로 올리면 게이트웨이의 5.1.79가 멈춥니다. 스키마 검사는 원래 이 사고(버그 73, 공유 저장소가 고정 엔진보다 앞서는 문제)를 막으려고 만들었습니다(`src/engine/schema-guard.ts:7-15`).

## 6. 백업 크기

main이 돌릴 읽기 전용 명령입니다. 파일 내용은 열지 않습니다.

```sh
ls -l ~/.omo/agent/gateway/
stat -f '%z %Sm %N' ~/.omo/agent/gateway/gateway.sqlite*
stat -f '%z %Sm %N' ~/.omo/agent/auth.json ~/.omo/agent/settings.json ~/.omo/agent/keybindings.json
find ~/.omo -maxdepth 1 -name 'omo.json*' -exec stat -f '%z %Sm %N' {} +
du -sk ~/.omo/agent/gateway/inbox ~/.zigmini/sessions
df -k ~
```

- 없는 파일은 오류가 나옵니다. 그대로 "없음"으로 읽으면 됩니다. v15가 `deliveries`를 통째로 복사하므로, 저장소 크기만큼의 여유 공간을 더 잡는 것이 안전합니다(추정).
- 업데이트는 게이트웨이 자신의 DB만 `preupdate-<시각>.sqlite`로 백업합니다(`src/update/request.ts:187-190`). 복원도 게이트웨이 데이터 폴더의 DB만 합니다(`src/update/helper.ts:126-130`). 위 3c 목록은 하나도 들어 있지 않습니다(확인됨).

## 7. 시험

지금 있는 것:

| 파일 | 확인하는 것 |
|---|---|
| `test/unit/schema-guard.guards.ts:66-309` | 사본으로만 읽기, 같은 버전 허용, 높은 저장소 거부, 경고 방식, 알림 한 번. `:201`은 읽지 못한 엔진을 **검사 없이 시작**하는 현재 동작을 고정합니다 |
| `test/unit/schema-guard.test.ts:38`, `:50` | 브리지가 pid, 소켓, 토큰을 만들기 전에 거부. 경고 방식은 통과 |
| `test/unit/thread-gateway-schema.guards.ts:95`, `:107`, `:117` | 단계 수 세기, 다른 묶음 모양이면 이름 있는 오류, WAL 포함 사본 읽기 |
| `test/unit/engine-install.guards.ts:40-59`, `:303-322` | 맞지 않는 고정 엔진은 내려받기 전에 거부하고 링크를 바꾸지 않음 |
| `test/unit/update-handoff.guards.ts:187-202` | 시작 전 거부와 브리지의 거부 이유 전달 |
| `test/unit/update-helper.guards.ts:267-279`, `:546` | 업데이트 거부, 확인 요구, 되돌린 뒤 `schema_too_new` |
| `test/contract/schema-update-handoff.contract.test.ts` | 실제 두 세대의 스키마 전환. 5.1.35의 7 → 10으로 고정됨(`test/fixtures/schema-update-handoff.ts:109-111`) |

이식에 필요한 새 시험(모두 격리 홈):
1. **지원 수:** 실제 새 묶음에서 22를 읽습니다. 고정 엔진을 읽지 못하면 설치를 거부합니다.
2. **하한:** 저장소 버전, 하한, 하한을 읽는 엔진인지에 따른 허용과 거부를 봅니다. 하한이 없거나 잘못된 값이면 거부합니다.
3. **옛 세션 이어받기:** 5.1.79로 만든 세션 사본을 새 엔진으로 엽니다. 연 직후 기존 바이트가 그대로인지, 이어 쓴 뒤 기록이 온전한지 봅니다. 압축한 대화도 넣습니다.
4. **저장소 이전:** 배달과 영수증이 든 14 저장소를 22로 올려 행을 대조합니다. 중간 단계에서 끊은 뒤 다시 여는 경우도 봅니다.
5. **우리 빌드:** 만든 엔진에 `omoBuild` 표식이 없고, 기본 위치 모양의 폴더에서 실제로 올리는지 봅니다. 격리 홈만으로는 계정 홈 판정을 다 덮지 못하므로 표식 검사를 따로 둡니다.
6. **백업으로 되돌리기:** 백업 → 새 엔진 한 번 → 전체 정지 → 복원 → 5.1.79에서 새 대화, 이어진 대화, 스레드 도구를 확인합니다. 복원이 없으면 거부되는 것도 봅니다.
7. **두 세대 겹침:** 옛 엔진 세션을 연 채 올립니다. 60초 휴지 전과 후의 스레드 도구, 도는 턴, 승격 전 확인 실패를 각각 봅니다.
8. **두 번째 업데이트:** 새 엔진이 옛 세대일 때 배수 명령으로 세션이 모두 넘어가고, 마감 전에 끝나는지 봅니다.
