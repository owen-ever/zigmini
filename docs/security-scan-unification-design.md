# 보안 기준 통합 설계 (개선 232)

- 상태: 설계 중. 이 문서는 설계만 담습니다. 제품 코드는 바꾸지 않았습니다.
- 작업: dea9a3ff. 브랜치 `docs/security-scan-unification`. 기준 커밋: dev `e6261c74`.
- 요청(2026-10-30 사용자): "같은 비밀값·개인정보 기준을 두 곳에서 따로 관리하는 것은 잘못된 구조다. 다른 맥북에 지그를 설치해도 같은 검사를 쓰고 싶다." 제안 방향 5개를 사용자가 허가했습니다.
- 이 문서에는 개인 문자열의 실제 값을 쓰지 않습니다. 홈 폴더는 `~`로 씁니다.
- 실행 계획: [`.omo/plans/security-scan-unification.md`](../.omo/plans/security-scan-unification.md). 게이트웨이 부분(1~3단계와 문서)은 작업 1cedcbe3이 구현했습니다. 블로그·지그미니·레이더 전환은 별도 작업입니다. 이 설계와 계획서가 다른 부분은 계획서의 "설계 문서와 달라지는 점 (D)" 절을 따릅니다.

## 1. 두 기능의 이름

| 이름 | 무엇 | 지금 위치 |
| --- | --- | --- |
| 보안 확인함 | 게이트웨이 런타임 기능. 사용자가 보낸 메시지와 확인함 답에서 비밀값을 찾아 보류하고, 값을 보여 준 뒤 보낼지 묻습니다. | `src/security-check.ts`, `src/security-allow.ts`, 운영 DB, 웹 설정창 |
| 저장소 보안검사 | 개발 검사. dev 머지 전에 저장소 파일과 Git 객체에서 비밀값을 찾습니다. | `scripts/private-strings.ts`, `scripts/secret-scan.ts`, `test/unit/private-strings.test.ts` |

## 2. 지금의 구조 (조사 결과)

### 2.1 탐지 기준은 이미 한 곳입니다

두 기능은 같은 규칙 파일 세 개를 함께 씁니다.

- `scripts/secret-rules.ts`: 순수 일치 엔진입니다. `compileRules`(34), `validateAllow`(45), `isAllowed`(74), `scanLine`(89), `entropy`(23).
- `scripts/secret-scan.rules.json`: 규칙 24개(private-key, github-token, email, ipv4, user-home-path 등)와 severity(`secret`·`personal`).
- `scripts/secret-scan.allow.json`: 사유를 적은 허용 항목(문서 대역, 시험 고정값 등).

보안 확인함이 이 세 파일을 직접 가져옵니다: `src/security-check.ts:1-3`. 규칙 id를 사용자용 종류로 묶는 표는 `src/security-check.ts:60-82`(`KIND_OF_RULE`, `KIND_LABELS`)입니다. 컴파일은 한 번만 합니다(`SecurityChecker`, 92-147).

따라서 "탐지 규칙"은 이미 공유 상태입니다. 갈라진 것은 **기준 데이터**와 **실행 경로**입니다.

### 2.2 갈라진 기준 데이터

| 기준 데이터 | 저장소 보안검사 | 보안 확인함 |
| --- | --- | --- |
| 등록 해시(이름·계정·도메인·기기 식별자) | `scripts/private-strings.hashes.json`(salt `zigmini-private-strings-v1:`, `private-strings.ts:26-27`) | 쓰지 않습니다 |
| 평문 개인 문자열 목록 | 릴리스 맥의 파일. `ZIGMINI_PRIVATE_STRINGS` 또는 `~/.zigmini-release/private-strings`(`private-strings.ts:243-252`) | 쓰지 않습니다 |
| 실행 맥의 계정 이름 | `withUser()`가 실행 시 더합니다(`private-strings.ts:181-184`) | 쓰지 않습니다 |
| 홈 폴더 경로 | 규칙 `user-home-path`와 `HOME_PATH`(`private-strings.ts:49`), 비개인 홈 이름 제외 목록(54) | 규칙 `user-home-path`만 |
| 설치별 정확값 허용 목록 | 읽지 않습니다 | 운영 DB `security_allowed_values`(`src/store.ts:645-651`, 읽기 `662-668`). 설정창에서 관리 |

문서에 이 구분을 이미 적어 두었습니다: `docs/security-check.md`의 "런타임 전송 허용 목록과의 구분"(81-87행).

### 2.3 갈라진 실행 경로

- 저장소 보안검사: `bun run test:all` 안의 `test/unit/private-strings.test.ts`가 추적 파일(32-35행)과 Git 객체(38-42행)를 검사합니다. 범위는 `SCOPE_REF`(`private-strings.ts:194`) = HEAD, 로컬 `dev`, `origin/dev`, 모든 태그입니다(2026-10-30 dev `e6261c74`).
- 릴리스 검사: `scripts/release-pack.ts:177`과 `scripts/release-publish.ts:152`가 평문 목록이 없으면 발행을 막습니다.
- 보안 확인함: `MessageGuard`(`src/security-check.ts:177-224`)가 메시지마다 검사합니다. 켜기·끄기 설정 파일은 `~/.zigmini/data/security-check`(`src/runtime/paths.ts:112`), API는 `/api/settings/security-check`(`security-check.ts:55`, `src/main.ts:673-675`), 허용 목록 API는 `/api/settings/security-check/allowed-values`(`security-check.ts:541-542`)입니다.
- 설정창: `web/index.html:180-199`의 "보안검사" 절. 켜기·끄기 버튼과 "기억한 정확한 값" 목록이 있습니다. 로직은 `web/security-inbox.js`(`ALLOWED_PATH`:3, `createAllowedValues`:172), 앱은 `android/app/src/main/kotlin/dev/zigmini/app/ui/SecurityHolds.kt`입니다.

### 2.4 패키지 경계 문제 (중요)

npm 패키지가 담는 파일 목록은 `package.json:8-33`입니다. 규칙 파일 세 개는 담지만(24-26행), **`scripts/private-strings.ts`와 `scripts/dex-strings.ts`는 담지 않습니다**. 그래서 설치된 게이트웨이에는 지금 저장소 검사 엔진이 없습니다. 게이트웨이가 저장소 검사 명령을 제공하려면 엔진을 패키지에 포함되는 위치로 옮겨야 합니다.

### 2.5 프로젝트별 검사 세 개 (각각 독립 구현)

| 프로젝트 | 파일 | 실행 | 기준 입력 |
| --- | --- | --- | --- |
| 지그미니 | `scripts/private-scan.ts`(TypeScript, 253행), `scripts/mutation-private-scan.ts`, `tests/private-scan*.ts` | `bun run privacy:scan`(`package.json:29`) | `userInfo().username`(241행), 홈 경로 정규식(37), 토큰 규칙(51), 과거 객체 예외 `scripts/private-scan.baseline.json`(29) |
| 레이더 | `scripts/verify_private.py`(Python, 194행), `scripts/test_verify_private.py`, `scripts/mutate_verify_private.py` | `python scripts/verify_private.py` | `getpass.getuser()`(81-82행), `PRIVATE_SCAN_USER_NAMES`(180), 홈 경로 정규식(29), 일반 계정 제외 목록(40) |
| 블로그 | `scripts/content-checks.ts`(TypeScript) | `bun run check:content`, `bun test scripts` | `localAccountNames()`(60-62행: 계정 이름과 홈 폴더 이름), `PRIVACY_RULES`(8), 이력서 금지어(30) |

세 구현은 규칙을 각자 적었습니다. 등록 해시와 릴리스 평문 목록은 쓰지 않습니다. 범위만 같은 결정("작업 브랜치 + dev")을 따릅니다.

세 파일은 각 프로젝트의 `origin/dev`에 이밌 있습니다(2026-10-30 확인). 그래서 전환은 각 프로젝트의 dev에서 만든 단위 브랜치에서 합니다.

## 3. 사용자 결정 (2026-10-30, 확인함 질문)

1. **허용 목록**: 값마다 저장소 허용을 따로 고릅니다. 기본은 전송만 허용입니다.
2. **공개 대비**: 저장소의 해시 목록 파일을 유지합니다. 평문 값은 커밋하지 않습니다.
3. **게이트웨이 꺼짐**: 게이트웨이가 내보낸 기준 파일로 검사합니다. 파일이 없으면 검사를 실패로 처리합니다.
4. **전환 순서**: 새 명령과 기존 검사를 한동안 병행하고, 결과가 같은 것을 확인한 다음 기존 검사를 지웁니다.

## 4. 목표 구조

```
게이트웨이(설치된 맥 1대)
├─ 보안 기준 하나 (단일 출처)
│   ├─ 평문 개인 문자열        ← 릴리스 목록에서 이전 + 설정창 입력
│   ├─ 자동 항목               ← 이 맥의 홈 경로, 계정 이름 (실행 시 계산)
│   └─ 허용 목록(값마다 범위)  ← 전송 허용 / 저장소 허용
├─ 운영 DB(SQLite)             ← 기준의 원본. 게이트웨이만 엽니다
├─ 내보낸 기준 파일            ← ~/.zigmini/secrets/security-baseline.json (권한 600)
├─ 설정창 (웹·앱)              ← 켜기·끄기, 목록 보기·추가·삭제, 범위 전환
├─ 보안 확인함                 ← 같은 기준 + 전송 허용
└─ zigmini scan <저장소>       ← 같은 기준 + 저장소 허용 (모든 프로젝트가 호출)

저장소(공개 가능)
├─ 규칙 JSON 2개 + 엔진        ← 개인 값 없음
└─ salted 해시 목록            ← 게이트웨이가 만든 파생물. 평문 없음
```

### 4.1 기준 데이터 모델

게이트웨이가 "보안 기준"(security baseline) 하나를 소유합니다.

- `terms`: 평문 개인 문자열 배열. 소문자, 부분 일치. 루프백 주소는 저장할 때 거부합니다(`private-strings.ts:51`의 기존 판정 재사용).
- `auto`: 실행 시 계산합니다. 저장하지 않습니다. 이 맥의 홈 폴더 경로와 계정 이름입니다(`homedir()`, `userInfo().username`). 길이 3글자 미만 계정 이름은 기존 계약대로 넣지 않습니다(`withUser()`).
- `allow`: 설치별 정확값 허용. 항목마다 `scopes`를 둡니다: `["transport"]`(기본) 또는 `["transport","repo"]` 또는 `["repo"]`.
- `revision`: 정수. 기준이 바뀔 때마다 1 증가합니다. 기존 `security_allow_revision`(`src/store.ts:648-651`) 방식을 그대로 씁니다.

저장 위치:

- 원본: 운영 DB. 새 테이블 `security_baseline_terms(id TEXT PRIMARY KEY, value TEXT UNIQUE, data TEXT)`. 기존 `security_allowed_values`에는 `scopes`를 `data` JSON 안에 더합니다(스키마 변경 없음, 없으면 `["transport"]`로 읽습니다).
- 내보낸 파일: `~/.zigmini/secrets/security-baseline.json`. 권한 600, 폴더 700. 경로는 `src/runtime/paths.ts`의 기존 `secrets` 폴더를 씁니다. 시험용 덮어쓰기 환경 변수는 `ZGW_SECURITY_BASELINE_FILE`입니다.
- 쓰기 방법: 임시 파일에 쓰고 이름을 바꿉니다(원자적 교체). 기준이 바뀔 때마다 다시 씁니다.
- 파일 내용: `{ "revision": n, "terms": [...], "home": "...", "user": "...", "allow": [...], "writtenAt": "..." }`. 이 파일은 개인 값을 담습니다. 저장소에 올리지 않습니다. 백업과 로그에도 넣지 않습니다. 작업 세션(에이전트)은 이 파일을 열지 않습니다.

운영 DB는 게이트웨이만 엽니다. `zigmini scan`은 DB를 열지 않고 내보낸 파일만 읽습니다. 이 분리가 기존 DB 접근 금지 규칙을 지키는 방법입니다.

### 4.2 탐지 코드 재사용

1. `scripts/private-strings.ts`의 엔진을 `src/security/repo-scan.ts`로 옮깁니다. `scripts/dex-strings.ts`는 `src/security/dex-strings.ts`로 옮깁니다. `src/`는 패키지에 들어갑니다(`package.json:10`).
2. `scripts/private-strings.ts`는 새 모듈을 다시 내보내는 얇은 파일로 남깁니다. 기존 import 경로(`scripts/secret-scan.ts:9`, `release-pack.ts:15`, `release-publish.ts:13`, `fresh-install-check.ts:18`, 테스트 3개)는 바꾸지 않습니다.
3. 보안 확인함은 지금처럼 `secret-rules.ts`를 씁니다. 같은 규칙을 두 번 적지 않습니다.
4. `PrivateSet`을 `terms` + `hashes` 그대로 유지하고, 게이트웨이 기준을 `PrivateSet`으로 바꾸는 함수 하나(`baselineToSet`)를 더합니다. 기존 `findPrivate`·`scanBytes`·`scanTracked`·`scanGitObjects`는 바꾸지 않습니다.

### 4.3 기준 읽기 순서

`zigmini scan`과 저장소 테스트가 같은 순서로 기준을 찾습니다.

1. `--baseline <파일>`(시험·CI 전용).
2. `ZGW_SECURITY_BASELINE_FILE`.
3. `~/.zigmini/secrets/security-baseline.json`(게이트웨이가 내보낸 파일).
4. `ZIGMINI_PRIVATE_STRINGS` 또는 `~/.zigmini-release/private-strings`(이전 호환. 경고를 한 줄 출력합니다).
5. 없음 → 종료 코드 3. "기준이 없어 검사하지 않았습니다"를 출력합니다. 통과로 처리하지 않습니다.

게이트웨이가 켜져 있으면 `zigmini scan`이 `GET /api/settings/security-check/baseline/revision`을 1초 안에 확인합니다(버그 381 뒤로는 연결 1초, 연결 뒤 응답 30초. `docs/security-check.md`의 "개정 확인"). 파일의 `revision`이 더 낮으면 종료 코드 3으로 "기준이 낡았습니다"를 알립니다. 게이트웨이에 닿지 못하면 파일 그대로 검사합니다(결정 3).

해시 목록(`scripts/private-strings.hashes.json`)은 검사하는 저장소 안에서 읽습니다. 없으면 해시 검사만 건너뛰고 나머지를 검사합니다.

### 4.4 명령 인터페이스

```
zigmini scan [<저장소 경로>] [--scope all|tracked|git] [--dev-ref <ref>]
             [--git-dir <경로>] [--baseline <파일>] [--json] [--out <파일>]
             [--sync-hashes] [--quiet]
```

- 저장소 경로를 적지 않으면 현재 폴더입니다. Git 저장소가 아니면 종료 코드 2입니다.
- `--scope all`(기본): 추적 파일 + Git 객체. `tracked`: 추적 파일만. `git`: Git 객체만.
- 범위 정책은 기존 `SCOPE_REF`와 같습니다: HEAD, 로컬 `dev`, `origin/dev`, 모든 태그. 다른 브랜치와 PR ref는 읽지 않습니다.
- 종료 코드: `0` 발견 없음. `1` 발견 있음. `2` 사용법·입력 오류(저장소 없음, 손상 DEX 등 기존 입력 오류 포함). `3` 기준 없음 또는 낡음(검사하지 못함).
- 출력은 규칙과 위치만 씁니다. 실제 값은 절대 쓰지 않습니다. 기존 형식을 유지합니다: `SECURITY_FINDING_COUNTS {"total":n,"byRule":{...}}` 한 줄과 위치 최대 50줄, 그리고 `... n findings`. 홈 경로는 `~`로 바꿔 출력합니다(`tildeHome`).
- `--json`은 같은 내용을 JSON으로 씁니다. `--out`은 파일로 씁니다.
- `--sync-hashes`는 검사하지 않습니다. 게이트웨이 평문 기준에서 salted 해시만 만들어 그 저장소의 `scripts/private-strings.hashes.json`(또는 프로젝트가 정한 해시 파일)을 갱신합니다. 평문은 쓰지 않습니다. 변경 건수만 출력합니다.
- 언어와 무관합니다. Git과 파일 바이트만 읽습니다. 그래서 Python 프로젝트(레이더)도 같은 명령을 씁니다.
- 기준 가져오기는 별도 명령입니다: `zigmini security import-baseline [--from <파일>] [--dry-run]`.

### 4.5 게이트웨이가 꺼져 있을 때

- 내보낸 기준 파일이 있으면 그 파일로 검사합니다. 게이트웨이 프로세스가 필요 없습니다.
- 파일이 없으면 종료 코드 3입니다. dev 머지를 막습니다.
- 명령이 게이트웨이를 켜지 않습니다. 운영 프로세스를 건드리지 않습니다.

### 4.6 설정창

기존 "보안검사" 절(`web/index.html:180-199`)에 "보안 기준" 블록을 더합니다.

- 개인 문자열 목록: 보기, 추가, 삭제. 값은 이 화면에서만 보입니다.
- 자동 항목: 홈 폴더 경로와 계정 이름을 읽기 전용으로 보여 줍니다.
- "기억한 정확한 값" 각 행에 "저장소 검사에도 허용" 전환을 더합니다. 기본은 꺼짐입니다(결정 1).
- 내보낸 기준 파일의 `revision`과 마지막 기록 시각을 보여 줍니다.
- API: `GET/POST/DELETE /api/settings/security-check/baseline`, `GET /api/settings/security-check/baseline/revision`. 기존 `allowed-values`의 `PATCH`로 `scopes`를 바꿉니다. 개정 불일치는 기존처럼 409로 답합니다.
- Android 설정 화면(`SecurityHolds.kt`)은 2단계에서 목록 보기와 삭제만 더합니다. 추가는 웹에서 합니다.

## 5. 기존 릴리스 목록 이전

1. `zigmini security import-baseline --dry-run`으로 몇 줄을 가져올지 확인합니다. 값은 출력하지 않습니다.
2. `zigmini security import-baseline`을 실행합니다. 읽는 파일은 `ZIGMINI_PRIVATE_STRINGS` 또는 `~/.zigmini-release/private-strings`입니다. 형식은 기존 `parseList`와 같습니다(한 줄 한 값, 빈 줄과 `#` 주석 제외, 소문자).
3. 중복은 무시합니다. 루프백 값은 거부합니다. 가져온 건수만 보고합니다.
4. 원본 파일은 지우지 않습니다. 가져온 사실을 기록한 표시 파일을 둡니다. 사용자가 원본을 지우는 시점은 사용자가 정합니다.
5. 릴리스 스크립트의 `private_list_missing` 조건(`release-pack.ts:177`, `release-publish.ts:152`)을 새 읽기 순서(4.3)로 바꿉니다. 메시지에 게이트웨이 기준 경로를 더합니다.

## 6. 공개 저장소 대비

- 커밋되는 것은 규칙 JSON 2개, 엔진 코드, salted 해시 목록뿐입니다. 평문 개인 값은 커밋하지 않습니다.
- salt는 기존 상수를 유지합니다(`HASH_SALT`). 기존 해시를 다시 만들지 않습니다.
- 공개 저장소에서는 해시도 사전 공격을 받을 수 있습니다. 그래서 `--sync-hashes`는 짧은 값(2글자 미만)과 사전 단어처럼 추측하기 쉬운 값을 해시 목록에 넣지 않고 게이트웨이 전용으로 남깁니다. 어떤 값이 빠졌는지는 건수만 보고합니다.
- `~/.zigmini/secrets/security-baseline.json`은 저장소 밖입니다. `scripts/package-shape.ts:17`의 금지 파일 이름 목록에 `security-baseline.json`을 더해 패키지에도 들어가지 않게 막습니다.
- 공개 전 추가 점검은 기존 문서를 따릅니다(`docs/security-check.md`의 Git 객체 범위와 원격 입력 절).

## 7. 다른 맥북 설치 흐름

1. `zigmini setup`으로 게이트웨이를 설치합니다.
2. 설정창에서 개인 문자열을 넣습니다. 또는 릴리스 목록 파일을 옮긴 뒤 `zigmini security import-baseline`을 씁니다.
3. 홈 폴더 경로와 계정 이름은 그 맥의 값으로 자동으로 들어갑니다. 사람이 입력하지 않습니다.
4. 저장소를 clone합니다. 해시 목록은 저장소와 함께 옵니다.
5. `zigmini scan`을 실행합니다. 같은 규칙, 같은 기준, 같은 범위로 검사합니다.
6. 두 맥의 기준을 같게 만들 필요는 없습니다. 각 맥의 홈·계정은 서로 다릅니다. 공통 값(이름·도메인·기기 식별자)은 해시 목록으로 두 맥에서 함께 걸립니다.

## 8. 프로젝트별 검사 전환

순서는 게이트웨이 → 블로그 → 지그미니 → 레이더입니다. 구현 난이도가 낮은 것부터 합니다.

각 프로젝트의 절차(결정 4, 병행 뒤 제거):

1. 그 프로젝트의 테스트에 `zigmini scan`을 더합니다. 기존 검사는 그대로 둡니다.
2. 같은 커밋에서 두 검사를 돌려 결과를 비교합니다. 발견 건수와 위치가 같아야 합니다. 서로 다르면 원인을 적고, 규칙 차이면 공통 규칙에 반영할지 사용자에게 묻습니다.
3. 두 번 연속 일치하면 기존 검사 파일을 지우는 커밋을 만듭니다. 그 프로젝트 고유 규칙은 남깁니다(예: 블로그의 이력서 금지어 `content-checks.ts:30`은 개인정보 검사가 아니므로 유지).
4. 각 프로젝트의 AGENTS.md와 릴리스 문서에서 명령 이름을 바꿉니다.

게이트웨이 저장소 자체도 같은 방식입니다. `test/unit/private-strings.test.ts`는 새 엔진을 쓰도록 import만 바꾸고, 검사 내용은 그대로 둡니다. GitHub CI에는 게이트웨이가 없으므로 CI는 해시 목록과 일반 규칙만으로 검사합니다(결정 2). 그래서 "기준 파일 없음" 환경에서도 테스트가 돌아야 합니다.

## 9. 테스트 범위

무거운 명령은 공용 슬롯으로 돌립니다: `bun run heavy test -- <명령>`(종류 `test`, 상한 2). 변이 시험은 종류 `mutation`(상한 1)입니다.

### 9.1 단위 시험

- 기준 읽기 순서 5단계(4.3) 각각. 없음은 종료 코드 3.
- 내보낸 파일의 권한 600과 원자적 교체(임시 파일 → 이름 바꾸기).
- `revision` 비교: 파일이 낡으면 3, 같으면 검사 진행.
- 허용 범위 분리: 전송만 허용한 값이 저장소 검사에서 걸립니다. 저장소 허용한 값은 통과합니다.
- 가져오기: 중복, 주석, 빈 줄, 루프백, 대소문자.
- `--sync-hashes`가 평문을 쓰지 않습니다. 짧은 값과 제외한 값은 건수만 보고합니다.
- 출력에 실제 값이 없습니다(`JSON.stringify(report)`에 기준 값이 없음을 단언합니다. 기존 `private-strings.test.ts:75` 방식).
- 종료 코드 4가지와 인자 오류.
- 이동한 엔진의 기존 시험은 그대로 통과해야 합니다(import 경로만 변경).

### 9.2 계약 시험

- 게이트웨이 API: baseline `GET`·`POST`·`DELETE`, `revision`, `allowed-values` `PATCH`의 개정 충돌 409.
- 격리 홈에서 끝에서 끝: 기준을 넣고 내보낸 파일을 만든 뒤, 합성 저장소를 만들어 `zigmini scan`이 1을 반환하는지 확인합니다. 합성 값은 실행 시 조립합니다.
- 게이트웨이를 끈 상태에서 같은 검사가 파일만으로 도는지 확인합니다.

### 9.3 변이 감시 시험 (새 시험의 20% 이상)

- 실행: `bun run test:mutation`. 실행마다 새 무작위 시드로 변이를 만듭니다. 살아남은 변이는 실패입니다.
- 감시 대상 지역: 기준 로더의 우선순위 판단, `revision` 비교, 허용 범위 판정, 범위 필터(`--scope`), 종료 코드 결정.
- 동등 변이는 사유와 함께 제외 목록에 적습니다.
- 시드, 만든 변이, 살아남은 변이를 `.omo/evidence/`에 남깁니다. CI에는 넣지 않습니다.
- 기존 변이 파일(`test/mutation/private-strings.test.ts`, `private-dex`, `private-git-scope`, `secret-scan`)은 새 모듈 경로로 지역 이름만 바꿉니다.

### 9.4 돌리지 않는 것

- 운영 게이트웨이의 상태를 바꾸는 호출은 하지 않습니다. 운영 DB는 열지 않습니다.
- 실제 개인 값으로 시험하지 않습니다. 합성 값만 씁니다.

## 10. 단계별 구현 계획과 완료 기준

| 단계 | 내용 | 완료 기준 |
| --- | --- | --- |
| 1 | 엔진을 `src/security/`로 옮기고 `scripts/private-strings.ts`는 다시 내보내기로 남깁니다. 동작은 바꾸지 않습니다. | `bun run test:all` 통과. 패키지 파일 목록 시험 통과. 저장소 검사 결과가 이동 전과 같습니다. |
| 2 | 기준 저장(DB 테이블), 내보낸 파일, API, `import-baseline` 명령. | 계약 시험 통과. 권한 600과 원자적 교체 확인. 가져오기 건수가 릴리스 목록 줄 수와 맞습니다. |
| 3 | `zigmini scan` 명령. 읽기 순서, 범위, 종료 코드, 출력. | 종료 코드 4가지 확인. 게이트웨이를 끈 상태에서 동작. 게이트웨이 저장소에서 `zigmini scan` 결과가 기존 `test:all` 검사 결과와 같습니다. |
| 4 | 설정창(웹)에 보안 기준 블록과 허용 범위 전환. Android는 목록 보기·삭제. | 시각 확인(밝은·어두운 화면, 좁은·넓은 너비). 전송·저장소 허용 분리 시험 통과. |
| 5 | 프로젝트별 전환(8절). 블로그 → 지그미니 → 레이더. | 각 프로젝트에서 두 검사 결과가 두 번 연속 같습니다. 그다음 기존 검사 제거 커밋. 각 프로젝트 문서 갱신. |

각 단계는 자기 단위 브랜치에서 하고 dev에 따로 머지합니다. 한 단계가 끝날 때마다 `CHANGELOG.md`의 `## Unreleased`에 한 줄을 적습니다. 운영 배포는 사용자 허가를 따로 받습니다.

## 11. 바꾸지 않는 것

- 탐지 규칙 내용, severity, `HASH_SALT`, 기존 등록 해시, `scripts/secret-scan.allow.json`의 기존 허용 항목.
- Git 객체 검사 범위(`SCOPE_REF`: HEAD, `dev`, `origin/dev`, 태그). 과거 PR 전용 이력에 대한 보류 상태(`docs/patch-notes-next.md` 205번).
- 릴리스 검사(`secret-scan.ts --history`)의 기존 실패 정책.
- 보안 확인함의 보류·전송·기억 동작과 기존 API 경로.
- CI 과금 정책: dev push에서 CI를 돌리지 않습니다. 변이 시험은 CI 기본 실행에 넣지 않습니다.
- 운영 DB 접근 금지 규칙. 새 명령은 DB를 열지 않습니다.

## 12. 남은 위험

- 평문 기준이 한 파일에 모입니다. 권한 600과 폴더 700으로 막고, 로그·보고·백업에 값을 넣지 않습니다. 이 파일이 지워지면 검사가 종료 코드 3으로 멈춥니다(통과로 넘기지 않습니다).
- 내보낸 파일이 낡으면 검사가 약해집니다. 그래서 `revision` 비교를 넣습니다. 게이트웨이에 닿지 못하는 동안에는 낡음을 알 수 없습니다. 이 한계를 문서에 적습니다.
- 프로젝트별 규칙 차이 때문에 전환 중 발견 건수가 달라질 수 있습니다. 병행 기간(결정 4)에 비교로 찾습니다.
