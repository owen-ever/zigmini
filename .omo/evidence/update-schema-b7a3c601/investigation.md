# 0.9.0-beta.1 업데이트 실패 조사

명령 1의 읽기 전용 조사입니다. 기준일은 2026-10-28 KST입니다.
제품 수정, 운영 복구와 배포 결과를 보고하는 문서가 아닙니다.

## 범위와 근거 수준

- 기준 소스: `~/Developer/zigmini-release-090-build-17e40717`.
- 기준 커밋: `0109d29906dd908fce5cd3ba0c02eecbe33283b1`.
- 실패 후보: `~/.zigmini/generations/0.9.0-beta.1-f0531726a106`.
- 실패 후보의 `assets/build.json`은 기준 커밋과 같습니다.
- 후보의 `src/update/{request,handoff,helper}.ts`, `src/engine/{schema-guard.ts,compat.json}`, `host/omo-bridge/bridge.ts`, `src/cli/setup.ts`를 읽어 기준 소스와 일치를 확인했습니다.
- 엔진 manifest SHA-256: `e2c1480f3e8a004b9005721f8edfd1f267301bb786b9cf280c689631f4be89c8`.
- 발행 인계: `~/Developer/zigmini-release-results-17e40717/final-handoff.md`.
- 운영 DB와 thread DB는 직접 열거나 복사하지 않았습니다. 실패 로그, 가드 JSON, 공식 health, 프로세스와 launchd, 심볼릭 링크, 설치 코드만 확인했습니다.
- 지원 스키마는 기존 `src/engine/thread-schema.ts`의 파서로 설치된 worker 소스를 읽어 계산했습니다. 설치된 엔진을 실행하지 않았습니다.
- 소스상 예상과 실제 관찰을 구분합니다. 운영 재시작이나 전체 인계를 재현하지 않았습니다.

## 사건 순서

출처: `~/.zigmini/update/update-umvs6mpsp.log:1-13`.

| 시각(KST) | 관찰 |
| --- | --- |
| 23:00:53.336 | 웹 업데이트 0.8.0-beta.7 → 0.9.0-beta.1 시작 |
| 23:00:54.753 | 새 npm 패키지 설치 종료 코드 0 |
| 23:01:10.191 | 새 패키지의 setup --non-interactive --engine-only 종료 코드 0 |
| 23:01:10.378 | schema-guard.json: store 10, supported 7, enforce, globalVersion 5.1.48 |
| 23:01:10.379 | bridge-b.log:331에 스키마 시작 거부 |
| 23:02:40.535 | handoff 실패: untouched=true, 90초 안에 엔진이 뜨지 않음 |
| 23:02:40.716 | 이전 0.8.0-beta.7 tarball 설치 종료 코드 0 |
| 23:02:40.758 | rolledBack=true, omo=ready. 기존 게이트웨이와 브리지 재시작 없음 |

가드의 지원 7은 manifest 선언값만으로 추측한 값이 아닙니다.
브리지의 `supportedThreadSchema`가 후보 worker의 마이그레이션 배열 길이를 읽습니다.
가드의 저장소 10은 당시 가드가 기록한 관찰값입니다.
가드는 thread DB와 WAL의 임시 사본을 읽는 구현입니다.
이번 조사에서는 그 가드 함수나 DB 읽기를 실행하지 않았습니다.

## 설치와 현재 실행의 구분

| 대상 | 설치 또는 실행 상태 | 지원 스키마 |
| --- | --- | --- |
| 게이트웨이 0.8.0-beta.7 | 롤백 후 설치, 슬롯 a 활성 | 엔진 5.1.35-zgw.8 사용 |
| OMO 5.1.35-zgw.8 | current 링크, 기존 브리지와 RPC 부모가 사용 | 7 |
| OMO 5.1.44-zgw | 설치 폴더와 후보 스냅샷 보존, 후보 실행 프로세스는 관찰되지 않음 | 7 |
| 전역 OMO 5.1.48 | 전역 package.json, omo 실행 파일 링크로 확인 | 10 |

- `5.1.44-zgw`의 senpi는 `2026.10.21-3`입니다.
- 전역 `5.1.48`의 package.json은 senpi `2026.10.25-2`를 의존합니다.
- 기존 브리지와 RPC 부모는 2026-10-23 16:58:42 KST부터 실행 중입니다.
- launchd의 기존 브리지는 running, runs=1, never exited였습니다.
- 기존 브리지는 `ZGW_RUNTIME_ENGINE=5.1.35-zgw.8`, 슬롯 a를 고정합니다.
- `ZGW_OMO_AGENT_DIR`가 없는 실제 plist는 기본 `~/.omo/agent`를 사용합니다.
- 실제 세션 폴더는 별도 설정 `~/.zigmini-gateway/omo-agent/sessions`입니다.
- 살아 있는 두 RPC shard의 메타데이터는 기존 RPC 부모가 소유자로 기록되어 있습니다. 주 세션과 이번 작업 세션을 가리킵니다. 세션 파일 본문이나 인증 값은 읽지 않았습니다.
- 공식 health는 `ok=true`, `omo=ready`, 활성 a만 ready, 세션 38개를 반환했습니다. 이는 조회 시점 값입니다.

전역 5.1.48 설치 사실은 스키마 변경 수행 증거가 아닙니다.
`tooNewMessage`는 현재 전역 버전을 읽어 변경 주체처럼 표현합니다.
실제 변경 주체와 시각은 확인하지 못했습니다.

## 기존 5.1.35-zgw.8이 응답하는 이유와 현재 영향

`host/omo-bridge/bridge.ts:39-44`는 시작할 때 한 번만 가드를 검사합니다.
기존 브리지가 살아 있는 동안 가드가 주기적으로 다시 실행되는 구조는 아닙니다.
연결과 대화 응답이 살아 있어도 thread 저장소를 쓰는 기능은 실패할 수 있습니다.

운영 `~/.zigmini/logs/bridge.log:4537-4553`에서 다음 실제 오류를 확인했습니다.

- `pending completion arms were not read`.
- `the session is not registered`.
- `control drain failed`.
- 세 종류 모두 `Gateway schema 10 is newer than this binary's supported version 7.`을 포함합니다.

이 오류 줄에는 시각이 없습니다.
오류가 롤백 전후 중 언제 발생했는지는 확정하지 못했습니다.
롤백 뒤 health가 ready인 사실과 기존 엔진의 저장소 오류 기록을 구분합니다.

따라서 현재 5.1.35-zgw.8이 전체 정상이라고 판단할 수 없습니다.
완료 전달, 등록과 제어 동작에 실제 실패가 있습니다.
대화 이력 전부 유실이나 모든 기능 정지는 관찰하지 않았습니다.
`healthOmo`는 ready 연결을 저장된 거부보다 우선합니다.
후보 슬롯의 공용 거부 기록만으로 활성 슬롯의 모든 기능 장애를 단정할 수도 없습니다.
현재 스키마와 설정으로 브리지 자체를 재시작하면 같은 가드가 거부할 것으로 코드상 예상합니다.
살아 있는 브리지가 RPC 자식만 재생성하는 경로는 시작 가드를 다시 호출하지 않습니다.
어느 재시작도 실행하지 않았습니다.

## 실패 경로

1. `src/engine/schema-guard.ts:198-199`: next가 store 이하이면 스키마 상승 확인을 생략합니다.
2. `src/update/request.ts:73-95`: 더 새 저장소를 읽지 못하는 별도 거부가 없습니다.
3. `src/cli/setup.ts:216-233,327-331`: engine-only는 엔진 설치 성공을 종료 코드 0으로 반환합니다.
4. `src/engine/install.ts:197-205,283-300`: RPC smoke는 임시 HOME, 새 agent-dir와 memory를 사용합니다. 실제 공유 저장소 호환 검사가 아닙니다.
5. `host/omo-bridge/bridge.ts:39-44`: 실제 agent-dir에서 스키마 10/지원 7을 보고 프로세스 시작을 거부합니다.
6. `src/update/handoff.ts:53-62,114-118`: running 응답만 기다리므로 원인을 NOT_UP으로 바꿉니다.
7. `src/update/helper.ts:149-152,172-200`: untouched 실패는 패키지, 엔진 링크와 동의를 되돌리고 기존 프로세스를 재시작하지 않습니다.

시간 상한 연장은 스키마 호환성을 바꾸지 않습니다.
공용 guard JSON을 읽는 단순 수정도 충분하지 않습니다.
거부가 이번 시도, 슬롯, 엔진에서 나온 것인지 구분해야 합니다.

## 최소 재현: 운영 접근 없는 합성 입력

기존 순수 함수만 메모리에서 호출했습니다.
운영 DB, thread DB, 설치 CLI, 제공자는 호출하지 않았습니다.
별도 스크립트나 임시 저장소를 만들지 않았습니다.

| 입력 또는 함수 | 실제 출력 |
| --- | --- |
| store={state:ok, version:10}, next=7, global=5.1.48 | 합성 입력 |
| updateSchemaNotice | confirm=false, lines=[] |
| 0.9.0-beta.1의 precheck, 엔진 5.1.35 revision 8 → 5.1.44 revision 1 | ok=true, noticeChanged=false, engineChanged=true |
| 기존 0.8.0-beta.7 스냅샷의 같은 precheck | ok=true, noticeChanged=false, engineChanged=true |
| checkSchema(store, 7, 5.1.48) | state=too_new, store=10, supported=7 |

이 재현은 판정 불일치의 증거입니다.
새 엔진의 운영 인계 성공이나 수정 후 성공의 증거가 아닙니다.

## 사전 검수와 릴리스가 놓친 범위

- 이전 검수 입력: `~/Developer/zigmini-omo-check-5377caaa/.omo/evidence/omo-5144-5377caaa/execution-inputs.md`.
- 이전 checker 결과: `~/Developer/zigmini-omo-check-5377caaa-lab/engine/omo/checks/2026-10-23T10-11-16-688Z-5.1.44-zgw.json`.
- 이 checker 결과는 `store.state=missing`, `candidate.supported=7`, `production=null`입니다. 이 실행 자체의 `passed=false`도 보존되어 있습니다.
- 실행 입력 문서는 HOME을 격리했고 provider 키와 운영 RPC 환경을 전달하지 않았다고 명시합니다. JSON의 `~`는 정규화된 검사 HOME이므로 실제 운영 HOME으로 해석하면 안 됩니다.
- 후속 재사용 증거는 `engine-5144-resume9`의 설치 재현, 후보 dist, 전체 검사입니다. 실제 공유 스키마 10의 시작·인계 성공 증거는 확인되지 않았습니다.
- `host/omo-check/check.ts:348-364`는 스키마 경고를 보고서에 넣지만 `passed`에는 테스트 결과만 넣습니다.
- `test/unit/schema-guard.guards.ts:258-272`는 상승과 동일 스키마를 다룹니다. 업데이트의 `store > target` 거부 검사가 없습니다.
- 배포 인계는 실제 운영 설치와 제공자 호출을 하지 않았다고 명시합니다. 최종 tarball의 출처와 패치 해시 일치는 운영 저장소 호환성 검사가 아닙니다.
- 검수 시점에 실제 운영 저장소가 이미 10이었는지는 미확인입니다. 검수가 당시의 10을 보고 무시했다고 주장하지 않습니다.

## 최소 수정과 검증 계획

제품 구현은 별도 작업입니다. 이번 조사에서는 적용하지 않았습니다.

| 대상 | 최소 변경 | 기존 검사와 통과 조건 |
| --- | --- | --- |
| 업데이트 사전검사 | store > target을 사용자 확인과 구분하여 설치 전에 거부 | schema-guard / update-helper: 10/7 거부, 10/10 허용, force와 confirmSchema도 우회 불가 |
| 전환 직전 검사 | 설치된 실제 후보 지원값과 같은 agent-dir의 호환 판정 | engine-install / update-handoff: 시작 불가이면 old runtime 무변경, 스키마를 내리지 않음 |
| 실패 전달 | 시도·슬롯·엔진이 맞는 시작 실패를 즉시 반환 | update-handoff: 오래된 타 슬롯 거부는 무시, 새 거부는 가짜 시계로 즉시 종료, 원인 코드 보존 |
| 롤백 | 실제 기존 프로세스에 손대지 않은 실패만 untouched로 처리 | update-helper: 기존 엔진 링크·패키지 복원, old runtime 재시작 호출 0 |
| 후보·릴리스 검사 | 기능 통과와 실제 환경 호환 결과를 별도 기록 | 후보 7/합성 저장소 10은 호환 실패 또는 미확인, 기능 테스트 수로 덮지 않음 |
| 진단 | RPC 연결과 활성 엔진의 thread 저장소 상태 구분 | schema-guard / 상태 계약: 실패 후보의 오래된 공용 파일을 활성 장애로 오인하지 않음 |

새 테스트는 기존 테스트 파일에 추가합니다. 새 테스트 작성 작업에서는 기존 로컬 변이 규칙도 따릅니다.
운영 DB 대신 합성 저장소와 가짜 제공자를 사용합니다.
무거운 검사에는 기존 공용 heavy 슬롯과 시간 상한을 적용합니다.
복구 엔진의 실제 공유 스키마 호환·세션 소유 인계는 별도의 필수 결과입니다.
일반 테스트 통과로 이를 대신하지 않습니다.

## 복구 선택지와 필요한 결정

### 권장: 스키마 10 지원 엔진을 게이트웨이 후보로 재검수

기존 공유 저장소, 세션 경로와 메모리 identity를 유지할 수 있는 방향입니다.
설치된 전역 OMO 5.1.48의 스키마 지원값 10은 확인했습니다.
그러나 전역 OMO 5.1.48을 게이트웨이에 바로 연결하는 것은 검증된 교체가 아닙니다.
전역 OMO 5.1.48/senpi 2026.10.25-2에는 POSIX RPC `socket_auth` 계약이 있습니다.
게이트웨이의 소켓 연결, 준비 판정과 기존 패치가 그 계약을 따르는지 별도 확인해야 합니다.
스키마 10을 지원한다는 사실만으로 RPC 인계·인증·완료 전달이 된다고 주장하지 않습니다.

최소 후속 실행 범위는 운영과 분리한 후보의 고정 입력·패치·RPC 검수입니다.
합성 스키마 10에서 등록·완료 전달·세션 제어와 구 엔진의 인계 경계를 확인해야 합니다.
새 후보가 스키마 10보다 더 높은 버전으로 올리는지도 먼저 확인해야 합니다.
그 결과를 보고한 뒤 새 릴리스와 운영 교체 허가를 별도로 받아야 합니다.
기존 스키마 10을 7 지원 엔진으로 되돌리는 지원 경로는 확인되지 않았습니다.
현재 폴더 그대로의 5.1.35-zgw.8 재시작을 안전한 롤백으로 약속할 수 없습니다.

### 대안: 5.1.44-zgw를 별도 agent-dir에서 사용

공식 `zigmini setup --agent-dir`는 전용 설정 폴더를 지정할 수 있습니다.
이 명령은 설정만 쓰는 명령이 아닙니다. 로그인 절차와 서비스 시작까지 실행합니다.
이번 조사에서는 실행하지 않았습니다.
빈 저장소는 스키마 7로 시작할 수 있으나, 스키마 10 DB를 복사하면 같은 거부가 납니다.

| 대상 | 같은 agent-dir에서 호환 엔진 교체 | 별도 agent-dir |
| --- | --- | --- |
| 세션 JSONL | 기존 경로 유지 가능. 실행 중 소유권 인계는 별도 확인 | 기존 세션 경로를 유지할 수 있지만 thread 등록·바인딩 자동 이전은 보장되지 않음 |
| 인증 | 기존 auth 경로 사용. 새 버전의 형식 이전과 갱신 소유권 확인 필요 | 새 폴더 인증 준비 필요. 단순 복사는 지원되는 로그인 이전으로 간주하지 않음 |
| 메모리 | 기존 루트와 identity 유지 조건 | 기본 메모리는 agent-dir과 별도인 `~/.omo/memory`. 자동 분리·자동 identity 이전이 아님 |
| RPC 소유 | 새 엔진 세대의 소유권 인계 계약 확인 필요 | endpoint 검색과 등록은 agent-dir 기준. 다른 폴더의 소유권이 자동 승계되지 않음 |
| 롤백 | 스키마 7 엔진으로 하향 복귀 불가 | 원본 스키마 10 폴더는 보존해야 함. 세션이 이미 이동했다면 양쪽을 동시에 쓰면 안 됨 |

설치된 OMO 5.1.48의 기본 폴더 통합은 설정·인증 등의 허용 목록만 옮깁니다.
세션·캐시·로그는 제외하며, 사용자 지정 agent-dir이면 이 통합 자체를 건너뜁니다.
Senpi 2026.10.21-3 문서에는 `release_session`과 `move_session`의 세션별 이동 절차가 있습니다.
수신 측이 accepted로 답하면 원본은 읽기 전용이 됩니다.
이 절차는 전체 인증·메모리·thread 저장소 이관 기능이 아닙니다.
기존 5.1.35 엔진 문서에는 같은 move 계약이 확인되지 않아 현재 상태에 그대로 적용한다고 약속할 수 없습니다.
별도 agent-dir 전환은 보존할 상태와 허용할 재로그인·중단 범위를 먼저 정해야 합니다.

공식 설치 자료와 코드 근거:

- `~/.bun/install/global/node_modules/@code-yeongyu/senpi/docs/rpc.md:528-553`: socket_auth와 별도 key root.
- 같은 패키지의 `dist/modes/rpc/host-handoff-agent-dir.js:25-40`: 서로 다른 agent-dir의 host 교체 거부.
- 같은 패키지의 `dist/config.js:573-575`: agent-dir 기준 auth.json.
- 같은 패키지의 `dist/core/auth-provider-key-migration.js:5-22`: provider 키 이동, 중복 OAuth 갱신 소유자 방지.
- `~/.bun/install/global/node_modules/omo-ai/bin/lib/agent-dir.js:20-25,85-99`: 기본 폴더 통합의 허용 목록과 사용자 지정 폴더 제외.
- `~/.bun/install/global/node_modules/omo-ai/plugin/extensions/omo.js:2`: OMO_MEMORY_HOME, 기본 메모리 루트. 실제 메모리 내용은 읽지 않았습니다.
- `~/.zigmini/omo/5.1.44-zgw/node_modules/@code-yeongyu/senpi/docs/rpc.md:2101-2118`: 세션별 이동.
- 같은 패키지의 `dist/modes/rpc/host-endpoints.js:24-38`: agent-dir 기준 endpoint 검색.
- 기준 소스 `src/cli/setup.ts:356-379`, `src/runtime/paths.ts:126`: 전용 폴더 설정과 별도 세션 경로.

main에 필요한 결정은 첫 번째 안의 격리 후보 검수를 시작할지 여부입니다.
이 결정은 운영 교체, 새 발행, 인증 변경이나 폴더 이관 허가를 포함하지 않습니다.
두 번째 안을 택하면 보존 대상과 세션별 이동 지원 여부를 먼저 확정해야 합니다.
운영 변경은 이번 조사에서 실행하지 않습니다.

## 조사 자원과 보존

독립 하위 작업 세 건은 읽기 조사만 수행하고 종료했습니다.
최종 독립 검토는 요청한 다섯 영역의 근거를 확인했고 사실 오류를 찾지 못했습니다.
검토자가 분리하지 못한 기존 문서 변경은 편집 전 메모리 사본과 줄 순서 대조로 보존을 확인했습니다.
검토자가 지적한 기존 엔진 오류의 시각 공백은 위에서 명시했습니다.
이번 조사에서 운영 프로세스나 시험 게이트웨이, 브리지, 엔진을 띄우지 않았습니다.
원본 실패 로그, 후보, 발행물과 이전 실패 증거를 보존합니다.
허용된 문서와 이 조사 기록만 편집합니다.
기존 발행 후 로컬 문서 변경을 되돌리거나 덮어쓰지 않습니다.
