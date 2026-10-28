# 비교 결합 인계 — engine 5.1.44 준비 재개

## 범위와 기준

- 이 문서는 세 감사 보고서와 인용한 소스를 교차 확인한 읽기 전용 비교 결합입니다. 제품 검토나 실행 승인으로 보지 않습니다.
- 소유 저장소: `~/Developer/zigmini-engine-5144-readiness`; 이전 HEAD `55fd077a29e5084f84123f5c6cd498918d93a984`; 보존 staged tree `e83d227e1034d4030b46a6d43cee04cfdf8f8f9a` (plan.md:5-10).
- 확인 명령 `git -C ~/Developer/zigmini-engine-5144-readiness rev-parse origin/dev` 결과는 `d2342c19053e191ff817da22e30bb4e34bbe28c7`입니다. 비교 worktree HEAD와 계획의 SHA에도 일치합니다 (plan.md:10; engine-port-audit.md:5-8; candidate-input-audit.md:5-8).
- 확인 명령 `sha256sum host/omo-check/patches/omo-5.1.44-gateway-port.manifest.json`에 해당하는 파일 바이트 SHA-256은 `e2c1480f3e8a004b9005721f8edfd1f267301bb786b9cf280c689631f4be89c8`입니다. 계획과 후보 감사의 값이 일치합니다 (plan.md:19-21; candidate-input-audit.md:19-32).
- 지원 문의는 계속 보류입니다. 이 비교는 제품 파일, Git 상태, 네트워크 쓰기, 테스트, 실제 제공자, 운영 동작을 수행하지 않았습니다.

## 교차 확인 결과

### 엔진 계약과 포트

- 감사 보고서는 대상 코드·테스트 9개가 이전 HEAD와 최신 dev 사이에서 바뀌지 않았다고 기록합니다. 이는 코드 경로에 결합 충돌이 없다는 근거입니다. 겹치는 문서 5개는 별도 문서 결합 대상입니다 (engine-port-audit.md:14-26, 106-110; plan.md:11-13).
- 필요한 변경 목록은 엔진 알림 계약, `idleMs` 허용, 후보 모드 evaluator 인자, 알림 가드·변이 테스트, 5.1.44 핀 기대값, 보안 보고 형식입니다. 보고서는 해당 코드가 최신 dev에 없음을 경로별로 적었습니다 (engine-port-audit.md:28-40).
- 이미 있는 기능은 후보 compaction source root 입력과 OMO 이벤트 구독 앵커입니다. 추가 구현이 아니라 기존 동작 위에 후보 모듈 해석을 얹는다는 구분은 보고서와 최신 dev 근거가 맞습니다 (engine-port-audit.md:42-48; `test/fixtures/engine-compaction-preservation.ts:148-151`; `src/omo/client.ts:244`).
- 구현 전에 닫히지 않은 판단은 둘입니다. 후보 evaluator를 두 번째 호출에도 넘겨야 하는지, `omo-status-notify` mutation 이름이 실행기에서 어떻게 발견되는지입니다. 첫 건은 후보 실행 전 정적 증거만으로 결론 내지 말고 사용 경로를 확인해야 합니다. 둘째 건은 `scripts/mutation-run.ts` 및 package 등록에서 직접 확인되지 않았습니다 (engine-port-audit.md:50-59).
- 하네스 심볼은 최신 dev에 있다는 보고와 인용 행이 일치합니다. 단 mutation fixture `test/fixtures/mutation.ts`가 이전 보고 단계에서 diff되지 않았으므로 최신성은 아직 입증되지 않았습니다 (engine-port-audit.md:83-95). 결합 전 이 파일을 최신 dev와 대조할 필요가 있습니다.
- 영향받는 기존 검사 후보는 계약, 엔진 어댑터·버전, compaction fixture 소비자, private-string 테스트입니다. 핀 단언 전수 목록은 미조사이므로 보고서가 이를 완료 사실로 주장하지 않습니다 (engine-port-audit.md:97-104).

### 후보와 설치·패키지 입력

- Manifest revision 1은 `5.1.44-zgw`, pristine `5.1.44`, 세 패치 파일을 지정합니다. 후보 감사는 manifest와 세 패치 SHA를 고정값으로 기록했고, 보고서의 manifest 값은 이 조인에서 독립 재계산한 값과 일치합니다 (candidate-input-audit.md:19-32; `host/omo-check/patches/README.md:3-20`).
- Manifest 파일 내 바인딩은 62개입니다. 11개 동작, 62개 바인딩 주장은 patch README:9-11 및 plan.md:21과 일치합니다. manifest 자체의 `files` 배열은 출력 확인 기준 62개입니다.
- 후보 감사가 비교한 제품 입력은 `src/engine/compat.json`, `host/omo-check/patches/README.md`, `README.md`입니다. 이는 보안 정책의 PR 1~19 범위와 무관합니다. 각각 엔진/Senpi 핀, 후보 설명 추가, 설치 안내의 pinned stock 버전 변경을 포함합니다 (candidate-input-audit.md:34-49).
- 네 후보 해시 파일(Manifest와 세 패치)은 지정 바이트를 보존해야 합니다. 후보 README는 동일 버전 라벨에 다른 바이트를 재할당하지 말라고 명시합니다 (candidate-input-audit.md:44-49; 후보 `host/omo-check/patches/README.md:13-20`).
- 감사가 재사용 가능하다고 열거한 `installStock`, `buildPatched`, `verifyHashes`, `candidateExecutable`, `smokeEngine`, `packDryRun`, `findPackViolations`는 API/기존 기록이지 이번 비교에서 실행한 명령이 아닙니다 (candidate-input-audit.md:51-72).
- 기존 증거는 계약 132개 통과, 후보 compaction 87개 통과, 설치 해시 62+62 일치 및 RPC smoke 통과, 패키지 dry-run 213개/종료 0입니다. 반면 `bun run test:all`은 원격 이력 보안 검사에서 종료 1이었던 기존 실패입니다. 성공한 개별 검사는 이 전체 실패를 대체하지 않습니다 (candidate-input-audit.md:65-85). 해당 실행 기록은 resume9 디렉터리 밖의 과거 증거를 가리키며 새 실행 증거가 아닙니다 (candidate-input-audit.md:87-92).

### 보안 검사 범위와 입력

- 최신 dev의 보안 범위는 실제 구현과 일치합니다. 제외 ref는 정확히 `refs/pull/1..19/{head,merge}`이며, 그 외 ref 및 HEAD를 양수 시작점으로 삼습니다. 제외 ref와 객체를 공유해도 포함 ref/HEAD에서 도달하면 검사됩니다 (`scripts/private-strings.ts:193-206,209-220`; security-scope-audit.md:19-31).
- `test/unit/private-strings.test.ts`는 tracked 파일, Git 객체, package/APK 제출 파일 검사를 정의하며 `package.json:61`의 `test:all`에 포함됩니다. 목록 경로가 없어지면 개인 목록 검사가 빠지므로 실제 `USER`, `LOGNAME`, 실제 목록 파일이 필수 입력입니다. 목록 값은 출력하지 않습니다 (security-scope-audit.md:35-58; 최신 dev `test/unit/private-strings.test.ts:19-45`; `scripts/private-strings.ts:181,223-240`).
- 기존 `gitObjectScope` 증거 명령은 보고서에 인용되어 있으며 새 스크립트 없이 사용할 수 있습니다. 새 mirror의 정확한 경로와 refspec은 계획·감사에서 정해지지 않았습니다. mirror에는 제출 준비 브랜치와 검사 대상 HEAD가 포함되어야 합니다 (security-scope-audit.md:60-72, 92-95; plan.md:77-80).
- 과거 14,922건은 실패 기록으로 유지합니다. 새 범위의 결과와 합치거나 성공으로 재표기하지 않습니다 (plan.md:23-25; security-scope-audit.md:30-33).

## 불일치·누락 및 처리 필요

1. **리드 정정 — 기존 보고 변경은 실제로 있습니다:** `git show e83d227e1034d4030b46a6d43cee04cfdf8f8f9a:test/unit/private-strings.test.ts`에서 `SECURITY_FINDING_COUNTS`, 위치 마스킹과 `tildeHome`을 직접 확인했습니다. 최초 조인의 "보존 staged tree에는 없다"는 판단은 잘못됐습니다. 새 기능 제안이나 새 테스트가 아니라 보존할 기존 변경입니다.
2. **PR 범위 표기:** `candidate-input-audit.md:34-49`의 세 행은 최신 dev와 비교한 제품 입력 차이로 근거가 있습니다. 반면 계획의 다섯 문서 겹침은 후보 5.1.44의 통합 문서 처리 범위이며 PR 1–19 엔진 핀 변경 세 파일과 같은 목록이 아닙니다 (plan.md:11-13). 두 범위를 혼동하지 마십시오.
3. **리드 확인 — 변이 입력:** 이전 HEAD와 최신 dev 사이 `test/fixtures/mutation.ts` diff는 비어 있습니다. `scripts/mutation-run.ts`의 `main`은 `test/mutation/*.test.ts` 파일명을 인자 부분 문자열로 선택합니다. 따라서 `omo-status-notify`는 별도 등록 없이 기존 실행기로 선택됩니다.
4. **리드 확인 — 후보 context 경로:** 두 번째 evaluator는 `context()`의 기존 제공 모듈 map을 씁니다. 새 의존성 누락은 관찰되지 않았으며 임의로 코드를 바꾸지 않습니다. 계획된 실제 후보 dist 실행이 이 경로의 동작을 확인합니다.
5. **리드 확인 — 원격 입력:** `~/Developer/zigmini-engine-5144-resume9-history.git`를 새 unfiltered mirror로 취득했습니다. 전후 원격 목록이 같고 실제 ref 149개가 정확히 일치합니다. 기존 함수의 포함 130개·보류 19개와 HEAD는 `remote-scope.json`에 있습니다. 준비 브랜치의 새 기준 HEAD인 `d2342c19…`는 포함된 원격 dev에서 이미 도달합니다. 미커밋 제안 파일은 별도 canonical tracked-file 검사에 모두 넣으며, 이를 위해 허가 없는 커밋이나 mirror의 추가 ref를 만들지 않습니다.

## 다음 단계에 필요한 소스 변경과 기존 확인 명령

- **소스 변경:** 최신 dev에 없는 후보 입력 파일 세 개만 버전 핀·문서 목적에 맞게 갱신하고, 후보 Manifest와 세 patch 바이트는 보존합니다. 준비 브랜치에서 `test/contract/omo-plugin.contract.test.ts`, `test/contract/session-reload.contract.test.ts`, compaction fixture, 알림 가드·변이 테스트, 엔진 핀 가드/단언, 필요하다고 결정된 `private-strings.test.ts` 보고 로직을 통합합니다. 보안 구현·해시·allowlist·제외 규칙은 변경하지 않습니다 (plan.md:48-57, 77-80; engine-port-audit.md:28-40; candidate-input-audit.md:34-49; security-scope-audit.md:74-90).
- **영향받는 기존 확인 명령:** `bun run test:all`은 정확한 후보 `ZGW_OMO_BIN` 및 격리 입력으로 실행합니다. 실제 후보 compaction 검사에는 `ZGW_COMPACTION_SOURCE_ROOT`와 `ZGW_COMPACTION_IDLE_BASELINE=1`을 줍니다. 설치 재현은 복제 후보에 기존 `installStock`/`buildPatched`/`verifyHashes`/`smokeEngine` 경로를 사용하고, 패키지는 기존 dry-run 검사만 실행합니다 (plan.md:64-75; candidate-input-audit.md:51-72). 계약·compaction 개별 통과 증거는 입력과 소스가 같을 때만 재사용합니다.
- **보안 입력:** 실제 계정명과 목록 파일을 유지하고, 준비 브랜치를 포함한 지정 mirror에서 기존 `gitObjectScope`를 기록합니다. 그 뒤 `bun run test:all`의 보안 검사를 실행하며 제출 파일 전부와 보존 ref 범위에서 발견 0을 요구합니다. mirror 위치와 refspec은 리드가 확정해야 합니다 (security-scope-audit.md:35-72; plan.md:77-87).
- **금지·보류:** 테스트, 실제 제공자, 설치 교체, support 제출, 커밋, dev 통합/push, PR/CI, npm 발행, 운영 업데이트는 이번 비교의 범위가 아닙니다. Support 문의는 계속 HOLD입니다 (plan.md:89-96).

## 인용한 입력과 명령

- 세 보고서: `engine-port-audit.md`, `candidate-input-audit.md`, `security-scope-audit.md` (각 문서의 상단 입력·명령 절).
- 계획: `plan.md:5-25, 29-46, 48-87, 89-96`.
- 기준 확인: `git -C ~/Developer/zigmini-engine-5144-readiness rev-parse origin/dev`.
- 해시 확인: 후보 `host/omo-check/patches/omo-5.1.44-gateway-port.manifest.json` 바이트 SHA-256.
- 코드·정책 근거: 최신 dev `scripts/private-strings.ts:193-220`, `test/unit/private-strings.test.ts:13-45`, `package.json:61`; 후보 `host/omo-check/patches/README.md:3-27`, manifest의 revision/candidate/patch 목록 및 `files` 배열.

이 문서는 비교 인계입니다. 누락된 producer는 위의 원문 대비 공백으로 열거했고, 근거 없는 입력을 실행 사실로 승격하지 않았습니다.
