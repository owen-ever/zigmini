# 후보 5.1.44-zgw 구성·설치 출처 정합성 조사

조사 범위: 읽기 전용 조사입니다. 제품 파일, 후보 바이트, 운영 홈, DB를 바꾸지 않았습니다.
작업 트리: `~/Developer/zigmini-engine-5144-readiness` (브랜치 `fix/engine-5144-readiness`, HEAD `55fd077a29e5084f84123f5c6cd498918d93a984`).
후보 출처(읽기 전용): `~/Developer/zigmini-omo-check-5377caaa`(preflight), `~/Developer/zigmini-omo-check-5377caaa-lab`(lab).

## 1. 확인된 사실 (도구 결과로 확인)

### 1.1 고정 후보 입력

| 항목 | 값 | 근거 |
|---|---|---|
| 매니페스트 SHA-256 | `e2c1480f3e8a004b9005721f8edfd1f267301bb786b9cf280c689631f4be89c8` | preflight `host/omo-check/patches/omo-5.1.44-gateway-port.manifest.json`을 `shasum -a 256`으로 계산. 고정값과 일치 |
| 패치 `omo-5.1.44-rpc-port.patch` | `88f6c92ab1120d5aef3e4bf5b873faa05f6249f1f7ef446f2f3d2f8e315d200b` | 같은 계산. preflight `.omo/evidence/omo-5144-5377caaa/candidate.json`과 일치 |
| 패치 `omo-5.1.44-compaction-port.patch` | `60e70101b7b7688ed53aa39c4269ae4efa5e00cc89d942a951452dc2018669c2` | 같음 |
| 패치 `omo-5.1.44-provider-port.patch` | `9fea7e07cfacfba84353d09627f25258b5d040123d473d90a9f7bc64ec1aaf6d` | 같음 |
| 매니페스트 업스트림 | omo `5.1.44`, senpi `2026.10.21-3`, `revision: 1`, `patchRoot: node_modules`, 항목 `entrypoint: node_modules/@code-yeongyu/senpi/dist/cli.js` | 매니페스트 앞부분 |
| 파일 수·동작 수 | 62개 파일, 동작 11개, 패치 3개 | `candidate.json`(`files: 62`, `behaviorSources: 11`, `packagedPatches: 3`) |
| lab 후보 설치 | `omo-ai` 5.1.44, `@code-yeongyu/senpi` 2026.10.21-3 | lab `engine/omo/5.1.44-zgw/node_modules/omo-ai/package.json`, `@code-yeongyu/senpi/package.json` |
| lab 후보 진입점 | `node_modules/.bin/omo` -> `../omo-ai/bin/omo.js`, `ZIGMINI-MODIFIED.md` 있음 | `ls -la` |

주의: 매니페스트에 `revision`이 1이므로 `engineBuildId`는 `5.1.44-zgw`(접미사 `.N` 없음)를 만듭니다 (`src/engine/build-id.ts` 8-9행: 1이면 `${version}-zgw`, 아니면 `${version}-zgw.${value}`).

### 1.2 라벨 할당 현황 (새 라벨 제안 전 확인)

- 운영 홈 `~/.zigmini/omo/`: `5.1.35`, `5.1.35-zgw.3`, `5.1.35-zgw.4`, `5.1.35-zgw.8`, `current`, `LICENSE-ACCEPTED.json`. `5.1.44*` 항목은 없습니다.
- lab `engine/omo/`: `5.1.35`, `5.1.44`, `5.1.44-zgw`, `checks`.
- 결론: `5.1.44-zgw`는 아직 어떤 운영 설치나 발행물에도 배정되지 않았습니다. 다른 라벨을 제안할 근거가 없습니다. 매니페스트 바이트를 바꾸지 않는 한 `5.1.44-zgw`를 그대로 씁니다.
- 매니페스트 revision을 올리면 라벨이 바뀝니다(`5.1.44-zgw.2`). 그러면 매니페스트 해시도 바뀌어 고정 해시와 어긋납니다. 이 작업에서는 올리지 않습니다.

### 1.3 현재 작업 트리의 구성 (소스 해시 포함)

| 파일 | SHA-256 | 내용 |
|---|---|---|
| `src/engine/compat.json` | `2719ecfc0bb78c1fa8d46256efd9ad4befe3dc697bd0f1aeaa5b0f4dc7da749f` | `omo 5.1.35`, `senpi 2026.10.16`, `threadSchema 7`, `verifiedAt 2026-10-19` |
| `src/engine/install.ts` | `63e3c3c4c88536e6725d7fd8914400af7f77879428772073d1c13ad3d49ff61d` | `manifestOf`(65행), `buildPatched`(99행~), 설치 진입(284행 `compat.json`의 `omo`를 읽음) |
| `src/engine/build-id.ts` | `5acb1b7a23c36b82f4e2687acdd4edc1471ecbf0e447f328431b03941f041310` | 라벨 규칙 |
| `src/version.ts` | `3d2edb2cfba10ddc04f2897c028f538e1c9cdd1d721e3efa5e748b94fe7dafed` | 150행 `compat.json` 읽기 |
| `host/omo-check/check.ts` | `87ee4018b0f119039b2ac090e4be2458d677e85204ac9e81bfd0976e9c2dec41` | `buildPatched`(194행), `pinnedVersion`(198행), 후보 환경 `suiteEnv`(286행) |
| `.github/workflows/ci.yml` | `46b74a3a0db02233d9f16eebb1ead67265bf3a3d4d5015517368431f6850626d` | contract job이 `compat.json`의 `omo`를 읽고 `host/omo-check/patches/omo-$version-gateway-port.manifest.json`이 있으면 `buildPatched`로 `<버전>-zgw` 생성 |
| `package.json` | `97da9af4c8d7bf3ab50679391f200e8ace935bf84a1e26e36a9a1007463f68e2` | `files`에 `host/`, `src/` 포함. `!host/omo-check/*.ts`, `!host/omo-check/patches/README.md` 제외. 버전 `0.8.0-beta.7` |
| `Dockerfile` | `4f5788f7f2be92ebd90e8dbb627cf17530262fd33306e6015609a9f0b3d4dba7` | `src/engine/compat.json`을 복사만 함. 버전 문자열 하드코딩 없음 |
| `host/omo-check/patches/README.md` | `dda563e401f3af060118b780977e19e28e7503535c0848e834623daea0c309f3` | 5.1.35 기준 설명. 156행 근처에 "pins OMO 5.1.35 / senpi 2026.10.16" |

### 1.4 후보 파일 대 작업 트리 차이 (preflight `git diff 55fd077a..` 및 `git status`)

preflight가 기준 대비 바꾸거나 추가한 것은 아래뿐입니다.

- 추가(미추적): `host/omo-check/patches/omo-5.1.44-{gateway-port.manifest.json,rpc-port.patch,compaction-port.patch,provider-port.patch}`, `.omo/evidence/omo-5144-5377caaa/`.
- 수정: `docs/patch-notes-next.md`(+19), `test/contract/session-reload.contract.test.ts`(+11 -2: `list_sessions` 비교에서 `idleMs`를 제외하고 숫자·유한·0 이상만 확인).
- `src/engine/compat.json`은 preflight에서도 바뀌지 않았습니다. 즉 후보는 compat가 5.1.35인 상태로 검사했습니다.

### 1.5 소스 경로 정책 확인 (compat / 검사기 / 설치기 / CI)

- 설치기: `src/engine/install.ts`는 `compat.json`의 `omo`로 순정을 설치하고 `omo-<버전>-gateway-port.manifest.json`을 찾아 원본 해시 → 패치 → 결과 해시를 검증합니다. 매니페스트 파일은 패키지 `host/` 아래에 실립니다(`package.json` `files`).
- 업데이트 대상 판독: `src/update/target.ts` 81-84행이 tarball의 `package/src/engine/compat.json`에서 핀을 읽고 `package/host/omo-check/patches/omo-${pin.omo}-gateway-port.manifest.json`에서 revision을 읽습니다. 따라서 compat를 5.1.44로 바꾸면 이 경로가 5.1.44 매니페스트(revision 1)를 자동으로 찾습니다.
- 기동: `src/main.ts` 135행이 `manifestOf(engine.pinnedVersion())?.revision ?? 1`로 엔진 revision을 보고합니다.
- 이동 규칙: `src/cli/setup.ts` 156-157행과 `src/cli/migrate.ts` 250행이 `-zgw(.N)` 접미사를 제거하고 핀과 비교합니다. `5.1.44-zgw`는 이 정규식과 맞습니다.
- CI: 위 1.3 표 참조. CI에는 버전 하드코딩이 없고 `compat.json`을 단일 원천으로 씁니다(`test/unit/ci-workflow.test.ts`가 `require('./src/engine/compat.json').omo`를 확인).
- 하네스 오버라이드: `test/contract/harness.ts` 300행 `ZGW_OMO_BIN: options.omoBin ?? omoUnderTest()`, 420행 `ZGW_OMO_BIN`이 있으면 그 경로를 씁니다. 후보 dist 시험은 이 변수로 합니다. 운영 plist에는 넣지 않습니다(AGENTS.md).

## 2. 필요한 변경 파일 (정확한 목록)

### 2.1 반드시 바꾸는 파일 (후보 반영)

1. `host/omo-check/patches/omo-5.1.44-gateway-port.manifest.json` — preflight 바이트 그대로 복사(SHA-256 `e2c1480f...be89c8` 확인).
2. `host/omo-check/patches/omo-5.1.44-rpc-port.patch` — 같은 방식(`88f6c92a...`).
3. `host/omo-check/patches/omo-5.1.44-compaction-port.patch` — (`60e70101...`).
4. `host/omo-check/patches/omo-5.1.44-provider-port.patch` — (`9fea7e07...`).
5. `src/engine/compat.json` — `omo` `5.1.44`, `senpi` `2026.10.21-3`. `threadSchema` 7 유지(후보 지원 7 확인: lab 점검 JSON `threadGatewaySchema.candidate.supported: 7`). `verifiedAt`은 릴리스 날짜로 갱신(값은 소유자 결정).
6. `test/contract/session-reload.contract.test.ts` — preflight의 `idleMs` 허용 변경 반영(후보 sort 실행에서 통과 확인: `candidate-reload.log`의 1 pass/0 fail).

### 2.2 compat 변경에 따라 값이 따라가야 하는 고정 기대값 (이번 조사에서 확인한 것)

7. `test/unit/version.guards.ts` 21행: `"저장소 고정 엔진 5.1.35 / senpi 2026.10.16"` -> 5.1.44 / 2026.10.21-3.
8. `test/unit/engine-adapter.guards.ts` 89행: `strictEqual(m.engine.pinnedVersion(), "5.1.35")` -> `"5.1.44"`.

### 2.3 바꾸지 않는 것 (근거)

- `test/fixtures/engine-compaction-package-provenance.ts` 40행은 `manifestOf("5.1.35", ...)`으로 5.1.35 매니페스트를 직접 지정합니다. 5.1.35 매니페스트와 패치는 롤백용으로 남기므로 바꾸지 않습니다.
- `test/unit/setup-wizard.guards.ts`의 `stockOmoVersion("5.1.35-zgw.4")` 등은 순수 문자열 변환 시험이라 그대로 둡니다.
- `Dockerfile`, `.github/workflows/ci.yml`, `package.json` `files`: 버전 하드코딩이 없어 변경이 필요 없습니다.
- 게이트웨이 릴리스 버전(`0.8.0-beta.7`)과 Android `versionCode`: 변경하지 않습니다(요청 조건).

### 2.4 문서 (사실이 낡아지는 곳, 변경 여부는 소유자 결정)

- `docs/operator.md` 98행, 260행과 `docs/operator.ko.md` 대응 행, `README.md`/`README.ko.md`의 5.1.35 서술. 규칙상 영어와 한국어를 같은 커밋에서 함께 바꿉니다.
- `host/omo-check/patches/README.md`: 5.1.44 절 추가. 이 파일은 `package.json`에서 패키지 제외라 배포물에 영향이 없습니다.
- `CHANGELOG.md` `Unreleased`, `docs/patch-notes-next.md`.

## 3. 후보 dist / 런타임 검사 지도

모두 격리 실행입니다. 작업 소유 `HOME`, `ZGW_HOME`, `TMPDIR`을 쓰고, provider 키와 운영 RPC 환경은 전달하지 않습니다. 계약 하네스는 가짜 제공자와 loopback 서버를 씁니다(`test/contract/harness.ts`, preflight `execution-inputs.md`).

| 번호 | 대상 | 명령(기존 도구) | 선행 조건 | 통과 기준 | 증거 |
|---|---|---|---|---|---|
| A | 매니페스트·패치 바이트 | `shasum -a 256 host/omo-check/patches/omo-5.1.44-*` | 2.1의 파일 복사 완료 | 1.1 표의 4개 해시 일치 | 해시 출력 |
| B | 62개 파일 재현 | `bun -e "import { buildPatched } from './host/omo-check/check.ts'; console.log(buildPatched('5.1.44', '<작업 소유 omo 디렉터리>'))"` 앞서 `installStock('5.1.44', ...)`로 순정 5.1.44가 같은 디렉터리에 있어야 함 | 순정 설치는 네트워크 필요. 대안: lab의 `downloads/omo-ai-5.1.44.tgz`(SHA-256 `62ddab36...2be31a`)를 복사해 사용 | 출력이 `5.1.44-zgw`, 원본·결과 62/62 해시 일치 | 출력 문서 |
| C | 타입·단위 | `bun run typecheck` 이어서 `bun test test/unit` | 2.1, 2.2 변경 후 | 종료 코드 0. preflight 단위 2433 pass 0 fail이 기준 | 로그 |
| D | 패키지 형태 | `bun test test/unit/package-shape.test.ts` | 매니페스트·패치 추가 후 | 통과. 매니페스트·패치가 `host/`로 포함되는지 확인 | 로그 |
| E | 후보 dist 계약 시험 | `ZGW_OMO_BIN=<작업 소유 후보>/node_modules/.bin/omo bun run test:contract` | 후보가 `compat.json`(5.1.44)과 같은 버전이어야 `versions.contract.test.ts`가 통과함 | 아래 3.1의 기존 실패 1건 외에 실패 0 | 로그(132 tests 기준) |
| F | 버전 계약 | `bun test test/contract/versions.contract.test.ts` (E와 같은 `ZGW_OMO_BIN`) | `compat.json` 갱신 | `installed omo/senpi`가 `compat.json`과 일치 | 로그 |
| G | 재로드 계약 | `bun test test/contract/session-reload.contract.test.ts` (같은 `ZGW_OMO_BIN`) | 2.1 6번 반영 | 1 pass | 로그 |
| H | 보안검사 | 기존 `bun test test/unit` 안의 `private-strings`·`secret-scan` 시험, 새 파일 5개 추가 상태에서 실행 | 입력 축소 금지 | 패턴 0건. 값은 출력하지 않고 범주와 개수만 기록 | 로그 |
| I | 패키지 시연 | `bun scripts/package-shape.ts` / `scripts/fresh-install-check.ts` (기존 스크립트) | 선택 항목, 필요할 때만 | 실행 가능성은 미확인 | - |

`bun run test:all`(`tsc --noEmit && bun test test/unit && bun test test/contract`)은 위 C+E를 포함합니다. 같은 입력에서 이미 통과한 증거는 재사용합니다.

### 3.1 알려진 기존 실패 (후보 원인 아님으로 확인된 것)

- `test/contract/omo-plugin.contract.test.ts` 143행, "status notices arrive as extension_ui_request notify events with a message": 기준 5.1.35 검사(`baseline-suite.log`)와 후보 검사 양쪽 모두 같은 항목이 실패합니다. 그러므로 후보가 만든 회귀가 아닙니다.
  - 원인은 확인하지 못했습니다(추정: 이 환경에서 `notify` 이벤트에 `message`가 오지 않음). 후보 5.1.44에서도 같은 증상이어서 계획에 "기존 실패"로 분류해 보고해야 합니다. 이번 조사에서는 고치지 않았습니다.
- 후보 세 번째 실행(`candidate-suite.log`)의 나머지 2건은 설명되었습니다.
  - `versions.contract.test.ts`: `compat.json`이 5.1.35인 채 후보 5.1.44를 시험해 생김. 2.1 5번으로 해소됩니다.
  - `session-reload.contract.test.ts`: `idleMs` 때문에 생김. 2.1 6번으로 해소됩니다(`candidate-reload.log` 1 pass).

## 4. 알려진 공백과 가정

- 확인하지 않은 것: `compat.json`을 바꾼 뒤의 전체 `bun run test:all` 결과. 이 조사는 실행 금지(무거운 시험)라서 돌리지 않았습니다. 가정: 2.1·2.2 변경으로 위 두 계약 실패가 사라지고, 기존 `notify` 실패 1건만 남습니다.
- 확인하지 않은 것: `test/unit`에서 `5.1.35` 문자열을 더 읽는 시험이 위 2.2 외에도 있는지. `grep -l 5.1.35`로 찾은 파일 중 `version.guards.ts`, `engine-adapter.guards.ts`만 compat 핀 값과 직접 비교함을 확인했습니다. 나머지 `engine-*.guards.ts`와 fixtures는 5.1.35 매니페스트·패치를 직접 지정합니다(롤백 보존). 변경 후 `bun test test/unit`이 최종 확인입니다.
- 가정: 매니페스트 이름 규칙에 따라 `src/update/target.ts`가 `omo-5.1.44-gateway-port.manifest.json`을 찾는다는 점. 코드는 읽어 확인했지만 실행은 하지 않았습니다.
- 공급망: 공식 tarball SHA-256과 registry integrity 일치는 preflight 증거(`results.md`)의 주장입니다. 이번 조사에서 다시 계산하지 않았습니다.
- CI: 후보 기준 CI는 실행되지 않았습니다(`results.md` 기재). CI는 PR/수동 실행만 돕니다. CI contract job은 `npm install omo-ai@5.1.44`를 네트워크로 하므로 그 시점의 패키지 내용이 lab 후보와 같은지는 같은 tarball 해시로 대조해야 합니다.
- 전체 이력 보안검사: preflight `results.md`가 미해결로 남겼다고 적었습니다. 이번 조사 범위가 아닙니다.
- 운영 `current`/`compat` 교체, 업데이트, 배포는 별도 사용자 허가가 필요합니다. 이 보고서는 허가가 아닙니다.

## 5. 정리 항목

- 이 조사는 보고서 파일 1개만 만들었습니다. 임시 프로세스, 임시 디렉터리, 설치는 만들지 않았습니다.
- 이후 3번 표를 실행할 때는 작업 소유 임시 홈(`$TMPDIR/zgw-*`)과 후보 복사본을 실행 뒤 삭제합니다. preflight와 lab 디렉터리는 보존합니다.
