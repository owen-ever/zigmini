# 엔진 5.1.44 준비 재개 — 명령 9

## 범위와 고정 입력

- 작업: `c2834b3c`, 명령 9. 로컬 준비만 재개합니다.
- 작업 경로: `~/Developer/zigmini-engine-5144-readiness`.
- 브랜치: `fix/engine-5144-readiness`.
- 이전 HEAD: `55fd077a29e5084f84123f5c6cd498918d93a984`.
- 재개 직전 staged tree: `e83d227e1034d4030b46a6d43cee04cfdf8f8f9a`.
- 실제 fetch로 확인한 origin/dev: `d2342c19053e191ff817da22e30bb4e34bbe28c7`.
- 이전 HEAD는 이 dev의 조상입니다. 두 기준 사이에는 변경 경로 438개가 있습니다.
- 기존 staged 변경 79개와 겹치는 경로는 CHANGELOG, operator 양언어,
  patch-notes-next, security-check의 문서 다섯 개입니다.
- 기존 staged 전체 보존본:
  `~/Developer/zigmini-engine-5144-lab/evidence/command9-original-staged.tar`.
  SHA-256: `80d0044b312afe6d9c6ef607482179389e72922d05ef901d0b66afc000f031dc`.
- 읽기 전용 비교 worktree:
  `~/Developer/zigmini-engine-5144-lab/latest-dev-command9`.
- 후보 manifest SHA-256:
  `e2c1480f3e8a004b9005721f8edfd1f267301bb786b9cf280c689631f4be89c8`.
  후보는 계속 `5.1.44-zgw`입니다. 11개 동작, 패치 3개, 파일 바인딩 62개를 보존합니다.

원래 preflight, 기존 후보, 기존 증거와 두 역사 조사 mirror는 수정하지 않습니다.
이전 전체 이력 검사의 14,922 규칙 탐지 합계는 실패 기록으로 남깁니다.
새 검사는 최신 dev의 버그 205 정책을 사용하며 이전 결과를 통과로 바꾸지 않습니다.

## 단계와 역할

준비 비교 단계는 mass-ulw 그래프로 실행합니다.

1. `engine-port`는 계약·fixture·버전 변경의 필요성과 최신 dev와의 연결을 조사합니다.
   `unspecified-low`를 사용합니다. 여러 테스트와 fixture 사이의 계약 판단이 필요하기 때문입니다.
   산출물은 `engine-port-audit.md`입니다.
2. `candidate-inputs`는 manifest와 패치 식별값, 기존 설치·패키지 검사 입력을 확인합니다.
   기계적인 비교이므로 `quick`을 사용합니다. 산출물은 `candidate-input-audit.md`입니다.
3. `security-scope`는 승인된 검사 시작점과 실제 비공개 입력·증거 명령을 확인합니다.
   `unspecified-low`를 사용합니다. 정책과 구현·기존 검사의 연결을 판단해야 하기 때문입니다.
   산출물은 `security-scope-audit.md`입니다.
4. 앞의 세 결과를 받는 `join`은 출처·누락·입력 충돌을 확인하고 `comparison-join.md`를 씁니다.
   `quick`을 사용합니다. 이 노드는 제품의 최종 독립 검토자가 아닙니다.

첫 세 노드는 병렬이며 자기 보고서만 씁니다. 제품 파일과 Git 상태는 변경하지 않습니다.
join은 실제 세 보고서를 읽고 참조한 기준 SHA를 확인합니다.
리드는 이 시간에 보존·결합 방식과 검사 입력을 준비합니다.
그래프가 끝나면 리드가 결과를 읽고 필요한 변경만 이식합니다.
최종 독립 검토는 실제 런타임 검사와 증거 고정 후 한 명에게 맡깁니다.

## 소스 결합

기존 staged tree, 이전 기준, 최신 dev의 삼방향 결합을 사용합니다.
`git read-tree --dry-run -m -u`는 통과했습니다.
실제 결합은 현재 index와 working tree가 보존 기준과 일치할 때만 수행합니다.
겹친 문서는 양쪽 의도를 보존해 apply_patch로 해결합니다.
준비 브랜치의 기준만 최신 dev로 빨리 감기합니다. 커밋을 생성하거나 dev를 변경하지 않습니다.
통합된 diagram, UI185/199, notification196/197 코드는 최신 dev 바이트를 보존합니다.
버그 80은 문서만 유지하고 스와이프 기능을 구현하지 않습니다.

## 사전에 정한 검사 범주

리드가 정확한 결합 소스에서 다음 범주를 실행합니다.
기존 검사와 입력이 같을 때만 기존 통과 증거를 재사용합니다.
오래된 전체 실패, 새 실패, 수정 뒤 재실행은 별도 영수증으로 남깁니다.

| 범주 | 기존 명령 또는 진입점 | 입력과 통과 기준 |
| --- | --- | --- |
| 타입·일반·전체 계약 | `bun run test:all` | 실제 후보 `ZGW_OMO_BIN`, 격리 환경, 전체 종료 0 |
| 후보 계약 | `bun run test:contract` | 전체 실행이 도달하면 같은 증거를 사용, 도달하지 못하면 별도 실행 |
| 후보 실제 dist | `bun test test/unit/engine-compaction-preservation.test.ts` | 후보 `ZGW_COMPACTION_SOURCE_ROOT`, `ZGW_COMPACTION_IDLE_BASELINE=1`, 합성 경계, 종료 0과 모듈 출처 |
| 설치·구성 | 기존 engine-install, engine-adapter, version, package-shape, ci-workflow 검사 | 후보·compat·배포 입력의 일치 |
| 실제 설치 재현 | 기존 `installStock`, `buildPatched`, `verifyHashes`, `smokeEngine` | 별도 소유 후보 복제본, 원본 후보를 덮어쓰지 않음 |
| 패키지 | 기존 `packDryRun`, `findPackViolations` | manifest·패치·compat 포함, 위반 0, 발행하지 않음 |
| 변이 | `bun run test:mutation engine-adapter engine-install engine-revision omo-status-notify` | 새 시드, 정해진 상한, 생존 변이 0 |
| 제출 파일·이력 | 기존 `test/unit/private-strings.test.ts` 검사와 `gitObjectScope` | 실제 USER·LOGNAME·비공개 목록, 모든 제안 파일, 최신 원격 입력과 승인된 양수 시작점, 발견 0 |
| 독립 최종 검토 | 한 명의 읽기 전용 검토자 | 정확한 결합 입력, 실제 QA, 원래 실패와 남은 권한 구분 |
| 정리 | 기존 소유 프로세스 정리 도구와 정확한 임시 경로 | 작업이 띄운 자원만 종료·삭제, 산출물과 증거 보존 |

보안 검출기·허용 목록·비공개 등록값은 바꾸지 않습니다.
PR 1~19의 head/merge만 순회 시작점에서 보류하며 공유 객체를 빼지 않습니다.
새 원격 입력 mirror를 별도로 만들고 기존 149-ref mirror는 그대로 둡니다.
검사 직전 기존 `gitObjectScope`로 포함·제외 ref와 HEAD를 기록합니다.

무거운 명령은 `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <종류> -- ...`로
공유 슬롯을 잡고, 이 작업에서는 순서대로 실행합니다.
자식 환경은 실제 USER·LOGNAME·비공개 목록 경로를 유지하면서 HOME·런타임을 격리합니다.
전체 검사에는 `GIT_INDEX_FILE`을 넘기지 않습니다. 긴 실행은 monitor와 시간 상한을 씁니다.
실행 전후 fseventsd, 큰 Bun/Node 프로세스와 디스크를 확인합니다.
출력은 홈 경로를 `~`로 바꾸고 실제 비공개 값을 노출하지 않습니다.

## 완료와 권한

### 첫 결합 실행의 확인된 검사 입력 문제

`full-suite.log`는 타입 통과, 단위 2621/0, 계약 138/2와 종료 1을 기록합니다.
도식 fixture가 옛 `5.1.35-zgw.8` 경로와 버전을 직접 고정해 후보를 거부했습니다.
버그 213으로 기록하고 기존 pin·manifest revision을 사용하도록 시험 조건만 수정합니다.
명시적 불변 실행 파일·실제 버전 조건과 제품 단언을 유지합니다.
변경된 입력 때문에 기존 도식 계약과 전체 명령을 재실행합니다.
후보 바이트나 도식 제품 코드를 바꾸거나 실패한 실행을 통과로 바꾸지 않습니다.

이 단계의 완료는 최신 dev와 결합된 5.1.44 준비 소스, 필요한 로컬 검사,
한 번의 독립 최종 검토, 자원 정리와 구체적 후속 권한 인계입니다.
엔진 업데이트 전체 완료를 뜻하지 않습니다.
Support 문의는 계속 보류하며 같은 질문을 다시 열지 않습니다.
커밋, dev 통합·push, PR, CI, npm 발행, 설치 엔진 교체, 운영 재시작·업데이트,
폰 설치와 실제 제공자 호출은 별도 허가가 필요합니다.
