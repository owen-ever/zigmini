# 보안 픽스처 수정 검토

상태: READY_FOR_INDEPENDENT_REVIEW. 요청한 픽스처 수정과 검증 및 소유 자원 정리를 마쳤습니다. 독립 검토 승인이나 root의 최종 커밋 승인을 대신하지 않습니다.

## 범위와 동등성

- CONFIRMED: 수정은 `test/unit/managed-call.guards.ts:138`의 합성 헤더 값 표현식 하나입니다. 두 단어를 한 공백으로 결합하므로 이전 16자 값과 같습니다. 조합한 값은 출력하지 않았습니다.
- CONFIRMED: `test/fixtures/engine-compaction-intent.ts:94`의 문자열 배열 결합 관례를 사용했습니다. 객체 키, 다른 8개 malformed 입력, `invalid_proof` 단정은 유지했습니다.
- CONFIRMED: `test/unit/managed-call.test.ts:6`이 같은 GUARDS를 실행하고, `src/agent/managed-call.ts:130`의 proof 구조 검사에서 같은 bearer-only 객체를 거절합니다. 스캐너 정책, 규칙, 허용 목록, 제품 모듈을 바꾸지 않았습니다.
- CONFIRMED: 기존 실패는 `../finalization/security-scan.log:24-26`의 revision 4, verified, authorization 1건, exit 1입니다. 재실행하지 않았고 기존 manifest와 실패 로그를 보존했습니다.

## 검증과 입력 매핑

- CONFIRMED: `unit.log`에서 변경 입력으로 1회 실행, 32 pass / 0 fail / exit 0입니다.
- CONFIRMED: `typecheck.log`에서 `bun run typecheck` 1회, `tsc --noEmit` exit 0입니다.
- CONFIRMED: 새 `input-mapping.json`에 변경 전후 SHA-256, 기존 46개 스테이징 경로 기준 해시, unchanged 소스와 재사용 근거를 구분했습니다.
- CONFIRMED: native는 `../B1/execution-command18.json`의 B1 최종 입력 1 pass를 재사용합니다. mutation은 `../mutation.json`의 seed 3118504138, 10 killed / 0 survivors를 재사용합니다. mutation이 쓰는 guard의 바이트는 달라졌지만 실행 입력과 단정은 같습니다. 새 시험이나 변이를 만들지 않았습니다.
- CONFIRMED: 자동 LSP는 TypeScript 7.0.2에 `tsserver.js`가 없어 초기화하지 못했습니다. 의존성을 바꾸지 않았고 명시적 타입 검사는 통과했습니다.
- CONFIRMED: `input-mapping.json`은 JSON 파싱에 성공했습니다. JSON LSP용 Biome은 미설치 상태이며 설치하거나 설정을 바꾸지 않았습니다.

## 원래 보안검사와 고정 후보

- CONFIRMED: 원래 구독 `mon_2ZRA5C5GX0GWH53W` / `bash_6`의 검사만 사용했습니다. `security-scan.log`의 실행은 2026-11-06T04:49:05Z부터 04:50:47Z까지이며 `./bin/zigmini scan . --json` exit 0, total 0, source baseline, revision 4, freshness verified, allowedRepo 0입니다.
- CONFIRMED: 검사 후보 tree는 `69e0dbc64dad3069b274aafbba73332efc54b11a`이고 staged path는 50개입니다. 기존 46개 경로에 증거 4개가 추가됐습니다. 수정 대상 guard 외 기존 45개 인덱스의 SHA-256은 수정 전후 `ea631f45edf5cf63534f0b305b116b3dff16024c737d2ddb0f6d49053463fa4f`로 같습니다.
- CONFIRMED: `cleanup.log`에서 같은 tree와 staged count를 다시 확인했습니다. 최종 인덱스 manifest SHA-256은 `835aa9c359909b4887b3cb0888d0c9398ebca3a59707ebfb5bcfc5f2610b9047`입니다. 제품 모듈과 다른 직접 시험의 해시는 `input-mapping.json`의 unchanged 목록과 같습니다.
- CONFIRMED: 이 최종 DoneClaim, `security-scan.log`, `cleanup.log`, 마지막 `verification-ready.json`은 검사 뒤 영수증이며 추가 스테이징하지 않습니다. 인덱스에 있는 DoneClaim은 검사 전 초안이고, 독립 검토 대상은 이 작업 파일 최종본입니다. 이 사후 문서 자체가 앞선 검사에 포함됐다고 주장하지 않습니다.
- CONFIRMED: root가 남긴 `review-pending.md`는 읽거나 수정하거나 스테이징하지 않았습니다. 후속 지시에 따라 보안검사를 추가 실행하지 않았고, 통과한 unit/type도 재실행하지 않았습니다.

## 소유 자원 정리

- CONFIRMED: `cleanup.log`에 소유 루트 `/tmp/zgw-security-fixture-BmHkh5`, inode 334380215, 열린 PID 목록 없음, 이전 검사 프로세스 없음, 2026-11-06T04:52:50Z의 `/usr/bin/trash` exit 0을 기록했습니다. 폴더 전체를 휴지통으로 옮겼으며 영구 삭제는 하지 않았습니다.
- CONFIRMED: 최초 lsof의 exit 1만으로 열린 파일이 없다고 판단한 설명을 정정했습니다. 그때의 슬롯 관리 프로세스가 캐시를 열고 있었고, 종료 뒤 캐시를 비활성화한 정리 명령에서 PID 목록이 빈 값을 확인했습니다. 이전 불완전한 확인은 `cleanup.log`에 남겼습니다.
- CONFIRMED: 소유한 `bash_1`부터 `bash_8`까지 모두 완료 후 닫았으며, 대기 중인 소유 명령과 핸들은 0개입니다. 다른 작업의 폴더, 프로세스, 구독은 건드리지 않았습니다.

## 실행과 경계

실제 실행 환경은 Bun 1.4.2, Darwin arm64입니다. 모델, 계정, 인증, pin, default, reset을 조회하거나 변경하지 않았습니다. 모든 검사 명령은 clean environment, 소유 임시 홈과 캐시, 공용 test slot, 부모 `resource-observed.sh`, bounded alarm과 완료 구독을 사용했습니다. 실제 PRE/POST disk, fseventsd, 개별 Node/Bun, memory, swap은 각 검사 로그에 있습니다. 보안검사 종료 때 memory pressure level 2를 숨기지 않았습니다. 정리는 level 1에서 실행했습니다.

보안검사는 실제 기본 기준과 revision 조회를 사용하므로 실제 HOME을 유지하고 `ZIGMINI_HOME`, `ZGW_HOME`, 기준 override를 지정하지 않습니다. 테스트의 HOME과 runtime homes는 격리합니다. 운영 DB나 모델 호출은 사용하지 않습니다.

소스 검토: 파일 책임은 인증 guard 집합이며 167 pure LOC입니다. 입력 경계, variant 분기, 타입 escape hatch, 방어 계층, helper, 함수 매개변수, 삭제 후 재조회, 이름, 로그는 추가하거나 바꾸지 않았습니다. 기존 거절 시험의 동작과 단정을 유지한 표현식 수정입니다.

이번 주장은 보안 픽스처 결함 한 건에만 한정합니다. 공통 모듈의 운영 연결, full T4, 통합 완료, 커밋, merge, 배포는 주장하지 않습니다. 독립 검토와 최종 커밋 배정은 root 담당입니다.
