# 보안검사

## 기준과 실행 범위

보안검사는 공개했을 때 소유자의 Mac, 서버 또는 계정에 접근하거나 공격할 단서를 주는 값을 찾습니다. 공개 식별자 자체는 비밀로 취급하지 않습니다. 실제 개인 값, 토큰, 기기 식별자를 이 문서에 쓰지 않습니다. 홈 폴더는 항상 `~`로 씁니다.

- `bun run test:all`은 Git 추적 파일, 증거 파일, 검사 시작점에서 도달하는 파일 내용, 커밋·태그 메시지와 검사 대상 ref 이름을 검사합니다. 검사 시작점은 아래 "Git 객체 검사 범위"에 정합니다. 이 검사는 발견 건수가 0이어야 통과합니다. 새 보안검사 문서와 공통 검사 모듈도 검사합니다.
- 커밋의 author·committer 헤더와 태그의 tagger 헤더는 검사하지 않습니다. 메시지 안에 같은 단어로 시작하는 줄이 있어도 내용이므로 검사합니다.
- npm 배포 파일, Android 소스, ZIP/APK 항목도 검사합니다. 바이너리는 UTF-8과 UTF-16의 출력 가능한 문자열을 읽습니다. 바이너리의 기존 MAC·NAS·모델 패턴 제외는 유지합니다. 토큰, 홈 경로, 해시·목록과 공통 보안 규칙은 바이너리에도 적용합니다. 서로 다른 출력 문자열 사이를 하나의 값으로 연결하지 않습니다.
- DEX는 확장자가 아니라 magic으로 식별합니다. 표준 035·037·038·039·040 헤더, 테이블·영역 경계와 문자열 길이를 검사하고 `string_data_item`의 MUTF-8만 문자열로 해석합니다. 실행 명령·오프셋·길이 바이트에서 가짜 문자열을 만들지 않습니다. 손상·잘림·미지원 버전은 깨끗한 결과로 넘기지 않고 입력 오류로 실패합니다.
- 코드의 이름(버그 832): `internal-host` 규칙은 JavaScript·TypeScript·파이썬 파일에서 글이 있는 자리만 봅니다. 글이 있는 자리는 문자열, 주석, 정규식, JSX의 글입니다. 그 밖의 자리에 있는 "이름, 점, 이름"은 속성이나 모듈입니다. JavaScript와 TypeScript는 Bun의 해석기로 판정하고, 파이썬은 `src/security/code-pieces.ts`의 `cellPieces()`로 판정합니다.
  - 다른 언어, 문서, 설정, 셸 스크립트, 커밋 메시지, 채팅 메시지는 글 전체를 봅니다. 끝까지 읽지 못한 코드 파일과 해석할 글이 1GiB를 넘은 파일도 글 전체를 봅니다.
  - 다른 규칙은 모두 전처럼 파일 전체를 봅니다.
- Kotlin 접근자의 정확한 컴파일러 추적 형식은 DEX 클래스의 패키지, 소스 파일, JVM 접근자 메서드가 모두 일치할 때만 선언 메타데이터로 분류합니다. 이때 그 패키지 이름 발생만 `internal-host`로 보지 않습니다. 모양만 같은 일반 문자열, 같은 이름의 별도 호스트 문자열, 다른 위치의 호스트, 해시·비공개 목록, 이메일·경로·키·암호·토큰 검사는 그대로 적용합니다. 특정 패키지나 이메일 예외는 없습니다.
- 문자열 개수가 0이어도 헤더·map·데이터 경계를 확인합니다. 남은 문자열을 개수 변경으로 숨긴 DEX와 이를 포함한 ZIP은 CLI 종료 코드 2로 거부합니다. `method_ids`는 참조이므로 선언 증거가 아닙니다. 같은 클래스의 `class_data_item`에서 실제 `encoded_method`를 읽고 메서드 소유 타입, prototype 참조와 코드 오프셋 경계를 확인해야 메타데이터 예외를 적용합니다. 바이트코드 전체를 검증하는 기능은 아닙니다.
- `scripts/secret-scan.ts --history`는 소스 추가 줄과 커밋 메시지를 검사합니다. 이 CLI의 기존 정책은 이력의 secret 발견만 실패로 세고 personal 발견은 보고하는 것입니다. 별도 Git 객체 검사는 personal도 실패로 셉니다.
- 무작위 코드 변이 검사는 `bun run test:mutation private-strings private-dex secret-scan host-in-code security-baseline security-scan-cli security-web`으로 실행합니다. 새 테스트의 20% 이상은 이 실행기가 돌리는 guard에 둡니다. 시드·변이·살아남은 변이를 증거에 남깁니다. 기본 검사와 CI에는 변이 검사를 추가하지 않습니다.

## 보안 기준과 `zigmini scan`

설계와 계획: [설계 문서](security-scan-unification-design.md), [작업 계획](../.omo/plans/security-scan-unification.md). 개선 232입니다.

### 기준 원천

게이트웨이가 보안 기준 하나를 소유합니다. 기준 용어는 웹 설정의 "보안 기준"에서 넣고 지웁니다. Android 앱은 기준 용어를 보고 지울 수만 있습니다. 게이트웨이는 기준이 바뀔 때마다, 그리고 시작할 때 `~/.zigmini/secrets/security-baseline.json`(권한 600, 폴더 700)으로 내보냅니다. 파일에는 `baselineId`, `revision`, 용어, 이 맥의 홈 경로와 계정 이름(자동 항목), 허용 값과 그 범위가 들어 있습니다. 홈 경로와 계정 이름은 내보낼 때 계산합니다. 사람이 입력하지 않습니다.

저장소의 등록 해시 목록(`scripts/private-strings.hashes.json`)은 그대로 둡니다. 게이트웨이가 없는 GitHub CI는 `ZGW_SECURITY_BASELINE=hash-only`를 선언하고 해시 목록과 일반 규칙만으로 검사합니다. 이 선언이 없는데 기준 원천도 없으면 `test:all`의 보안검사는 실패합니다. 용어 0개로는 통과하지 않습니다.

### 읽기 순서

`zigmini scan`과 `test:all`은 아래 순서에서 처음 찾은 원천 하나만 읽습니다.

1. `--baseline <파일>`(`zigmini scan`만).
2. `ZGW_SECURITY_BASELINE_FILE`.
3. 내보낸 기준 파일 `~/.zigmini/secrets/security-baseline.json`(있을 때).
4. `ZIGMINI_PRIVATE_STRINGS`(옛 평문 목록).
5. `~/.zigmini-release/private-strings`(옛 평문 목록, 있을 때).

명시한 원천(1, 2, 4)이 없으면 아래로 내려가지 않고 실패합니다. 기준 파일은 심볼릭 링크, 다른 소유자, 600이 아닌 권한을 거부합니다. 옛 평문 목록을 읽으면 경고를 한 줄 출력합니다. 그 목록은 `zigmini security import-baseline`으로 기준에 가져옵니다. 어느 원천이든 읽은 뒤에 실행 맥의 홈 경로와 계정 이름을 용어에 더합니다.

### `zigmini scan`

```sh
zigmini scan [<저장소>] [--scope all|tracked|git] [--progress] [--dev-ref <ref>] [--git-dir <경로>] [--baseline <파일>] [--json] [--out <파일>] [--sync-hashes] [--prune] [--exceptions <파일>] [--quiet]
```

- `--scope all`(기본)은 추적 파일과 Git 객체를 모두 검사합니다. `tracked`는 추적 파일만, `git`은 Git 객체만 봅니다. bare 저장소는 `git`만 됩니다. Git 객체 범위는 아래 "Git 객체 검사 범위"와 같습니다(작업 브랜치 + dev).
- 같은 파일의 여러 판(버그 770): Git 객체 검사는 이름이 같은 판들을 이어서 읽습니다. 앞의 판에서 발견이 없던 줄이 다음 판에 글자 그대로 있으면 그 줄은 다시 검사하지 않습니다. 줄의 결과는 줄의 글, 파일 이름, 검사 기준에만 달려 있어서 발견은 달라지지 않습니다. 발견이 있던 줄은 판마다 다시 검사해 보고합니다. 바이너리, 압축 파일, 그림에는 쓰지 않습니다.
- 깨끗함 기록(개선 472): `zigmini scan`은 발견이 없던 Git 객체를 `<zigmini 홈>/cache/security-scan/clean-objects`(운영 설치는 `~/.zigmini/cache/security-scan/clean-objects`)에 기록하고, 다음 실행에서 같은 입력이면 다시 읽지 않습니다. 기록 키는 (객체 ID, 검사에 쓴 이름)의 해시입니다. 기록 전체의 지문에는 검사 코드(`repo-scan.ts`에서 import로 닿는 파일 전부와 Bun 판), 검사어·해시 목록, 기준 출처·개정·허용 목록이 들어갑니다. 지문이 다르거나 기록이 없거나 깨졌으면 모든 객체를 읽습니다. 발견이 있는 객체는 기록하지 않아 매번 다시 검사합니다. stderr의 `SCAN_CACHE {...}` 줄에 기록 상태(`loaded`, `missing`, `unreadable`, `invalid`, `stale`)와 건너뛴·읽은 객체 수를 씁니다. `test:all`의 개인정보 검사는 기록을 쓰지 않고 매번 모두 읽습니다. 기록을 지워도 다음 실행이 모두 읽을 뿐입니다.
- 큰 저장소(버그 455): 메모리는 저장소 크기가 아니라 가장 큰 파일에 따라 정해집니다. Git 객체는 32MiB 단위로 읽고, 그보다 큰 객체는 하나씩 읽습니다. 이진 파일은 1MiB씩 풀어 문자열을 모으고, 약 26만 자 단위로 검사합니다. zip 항목은 하나씩 풀어 검사합니다. `all` 범위는 작업 복사본 파일과 내용·이름이 같은 Git blob을 다시 읽지 않고 같은 실행의 결과를 씁니다. 발견 목록은 한 번에 검사할 때와 같습니다. `SCAN_CACHE`의 `reused`는 이렇게 다시 쓴 blob 수입니다.
- `--progress`는 stderr에 진행을 씁니다. `all`·`tracked`·`git` 범위는 단계마다 `SCAN_PHASE <tracked|git> <전체 수>`를 한 줄 쓰고, 파일·객체마다 `SCAN_PROGRESS <끝낸 수>/<전체 수>`를 씁니다. 큰 저장소에서 오래 걸리는 검사와 멈춘 검사를 구별할 때 씁니다.
- `--reveal`은 Git 보안검사 카드 전용입니다(버그 518). `--json`과 Git 보안검사 범위(`--scope staged`, `--scope range`)에서만 받습니다. 발견 줄마다 걸린 값(허용 목록이 기억하는 단위), 허용 목록으로 뺄 수 있는지(`allowable`), 앞뒤 줄과 걸린 위치(`excerpt`)를 더합니다. 이 출력에는 값이 들어가므로 로그나 파일에 남기지 않습니다. 가드는 이 출력을 확인함 카드에만 씁니다. 세션 훅의 거부 기록(`<홈>/git-guard/state/denials`, 0600)에도 값이 들어가고, 확장이 카드를 띄울 때 그 기록을 지웁니다.
- `--sync-hashes`는 검사하지 않고 기준 용어로 저장소의 해시 목록만 갱신합니다. `--prune`을 함께 주면 기준에 없는 해시를 뺍니다. 스테이징·커밋은 하지 않습니다.
- 보고에는 규칙, 파일, 줄만 씁니다. 값은 `<redacted>`로 가립니다. 마지막 줄은 `SECURITY_SCAN_SUMMARY`입니다. `--json`은 한 줄에 객체 하나씩 씁니다. `--out`은 새 파일만 만들고 기준 파일, 해시 목록, `.git` 안에는 쓰지 않습니다.
- 종료 코드:

| 코드 | 뜻 |
| --- | --- |
| 0 | 검사를 마쳤고 발견이 0건입니다. `--help`와 `--sync-hashes` 성공도 0입니다. |
| 1 | 검사를 마쳤고 발견이 1건 이상입니다. |
| 2 | 인자·입력 오류, 읽을 수 없거나 잘못된 기준 파일, 검사 실행 오류, 보고 출력 실패입니다. |
| 3 | 기준을 쓸 수 없습니다. 원천이 없거나(`baseline_missing`), 용어가 0개이거나(`baseline_empty`), 개정 확인이 낡음·불일치·확인 실패를 알렸습니다. |

### 허용 범위: 전송과 저장소

보안 확인함에서 기억한 정확한 값은 기본으로 전송에만 허용합니다(`transport`). 메시지·답 전송 검사만 그 값을 넘깁니다. 웹 설정에서 값마다 "저장소 검사에도 허용"을 켜면 범위에 `repo`가 더해집니다. 그때만 `zigmini scan`이 그 값의 발견을 뺍니다. 뺀 건수는 보고의 `allowedRepo`에 나옵니다. 자동 항목(홈 경로, 계정 이름)과 같은 값은 저장소 허용을 켤 수 없습니다. 내보낼 때도 `repo`를 지웁니다.

### 개정 확인

`zigmini scan`은 검사 전에 돌고 있는 게이트웨이에 `GET /api/settings/security-check/baseline/revision`을 한 번 보냅니다. 인증 없는 읽기 전용 요청이고, 응답은 `revision`과 `baselineId`뿐입니다. 연결 상한은 1초입니다. 연결된 뒤에는 응답을 30초까지 기다립니다(버그 381). 게이트웨이는 연결을 바로 받아도, 부하가 클 때 처리가 몇 초 멈춘 뒤에 바른 답을 줄 수 있기 때문입니다. 30초는 git 가드가 scan을 멈춘 것으로 보는 60초보다 짧습니다.

보고 요약(`--json` 행과 `SECURITY_SCAN_SUMMARY`)의 `probe`에는 확인이 끝난 이유(`reason`: `answered`, `timeout`, `http_status`, `content_type`, `body_too_large`, `body_invalid`, `connection_error`)와 상태 코드, 오류 코드, 시작 시각(`startMs`, scan 프로세스가 뜬 뒤 걸린 시간), 연결·응답·끝까지 걸린 시간(ms)이 남습니다. 응답 본문이나 경로는 남기지 않습니다. 확인을 하지 않은 실행이면 `null`입니다.

- 같으면 `verified`입니다. 검사합니다.
- 연결이 거부되면 `unchecked_offline`입니다. 파일로 검사합니다. 게이트웨이가 꺼져 있으면 파일이 낡았는지 알 수 없습니다. 이것이 오프라인의 한계입니다.
- 게이트웨이 개정이 더 크면 `stale`, ID가 다르거나 개정이 더 작으면 `mismatch`, 연결 뒤 응답이 잘못되거나 30초 안에 오지 않으면 `probe_failed`, 옛 평문 목록으로 읽었으면 `legacy_unverifiable`입니다. 이 넷은 종료 코드 3입니다.

작업 세션(에이전트)에도 이 개정 경로의 읽기 전용 GET을 허용합니다. 다른 운영 API 호출은 그대로 금지입니다.

### 업데이트 직후의 빈 기준

이 기능이 들어간 버전으로 운영 게이트웨이를 업데이트하면 기준 용어가 0개입니다. 게이트웨이가 내보낸 파일이 있으므로 옛 평문 목록보다 먼저 읽히고, `zigmini scan`은 종료 코드 3(`baseline_empty`)으로 끝납니다. `zigmini security import-baseline`으로 옛 목록을 가져오거나 웹 설정에서 용어를 넣을 때까지 이 상태가 이어집니다.

### `zigmini security import-baseline`

```sh
zigmini security import-baseline [--from <파일>] [--dry-run]
```

읽는 파일은 `--from`, `ZIGMINI_PRIVATE_STRINGS`, `~/.zigmini-release/private-strings` 순서입니다. 형식은 한 줄에 값 하나이고 빈 줄과 `#` 주석은 건너뜁니다. 게이트웨이가 켜져 있어야 합니다. 명령은 운영 DB를 열지 않고 게이트웨이 HTTP API로만 씁니다. 중복은 건너뛰고 짧은 값, 공개 값, 루프백은 거부합니다. 출력은 건수(`read`, `added`, `duplicates`, `rejected`)뿐입니다. `--dry-run`은 쓰지 않고 건수만 셉니다. 성공하면 `~/.zigmini/secrets/baseline-imported`에 시각과 건수를 남깁니다. 운영 게이트웨이에 실제로 가져오는 일은 운영자가 따로 허가합니다. 옛 목록 파일은 지우지 않습니다.

## Git 객체 검사 범위

`src/security/repo-scan.ts`의 `gitObjectScope`가 시작점을 정하고 `scanGitObjects`가 같은 결과를 씁니다.

- 범위(사용자 결정 "작업 브랜치 + dev", 작업 b49f3b6f): dev 머지 전 검사는 작업 브랜치와 dev만 봅니다. 다른 작업의 브랜치에 있는 발견은 이 머지를 막지 않습니다.
- 시작점: 현재 HEAD(작업 브랜치, detached 통합 commit 포함), 로컬 `refs/heads/dev`, `refs/remotes/origin/dev`(각각 있을 때)와 모든 tag(annotated tag 메시지 포함)입니다. 정규식은 `SCOPE_REF` = `^refs/(?:heads/dev|remotes/origin/dev|tags/.+)$`입니다.
- 제외: 다른 로컬 브랜치, 다른 원격 추적 브랜치(`origin/dev` 밖), `refs/pull/*`와 그 밖의 모든 ref입니다. `dev2`, `work/dev`, `upstream/dev`처럼 이름만 비슷한 ref도 제외합니다. 제외 ref는 ref 이름 검사와 순회 시작점에서 모두 빠집니다.
- 공유 객체: 검사 시작점을 양수 시작점으로만 `git rev-list --objects --stdin`에 넘깁니다. 제외 OID를 빼지 않습니다. 따라서 제외 ref와 공유하는 commit·blob도 검사 시작점에서 닿으면 검사합니다.
- 원격 전체(모든 브랜치) 검사용 별도 명령은 없습니다.
- 바꾸지 않은 것: 검출기, 등록 해시, 비공개 목록, `scripts/secret-scan.allow.json`의 허용 항목은 그대로입니다.
- 과거 실패 기록: PR 1~19 전용 객체에서 난 기존 실패 기록(historical 14922 건)은 증거로 보존합니다. 지금 범위에서는 PR ref를 읽지 않습니다. ref 삭제·이력 재작성·허용 완화는 하지 않습니다. GitHub에 PR ref 삭제를 요청하는 지원 요청은 보류(ON HOLD) 상태입니다.
- 증거: 검사 직전에 같은 함수로 포함·제외 ref 이름과 OID, 검사한 HEAD SHA를 기록합니다. 객체 내용과 비공개 값은 기록하지 않습니다.

### 최소 환경과 통합 전 검사

`env -i` 같은 최소 환경에서 검사를 돌려도 실제 `USER`·`LOGNAME`과 실제 비공개 목록 경로(`ZIGMINI_PRIVATE_STRINGS` 또는 `~/.zigmini-release/private-strings`)를 유지합니다. 목록 경로가 빠지면 설치별 검사 입력이 누락됩니다. 계정 환경이 빠지면 대체 이름을 검사어로 잘못 쓸 수 있습니다. 그런 실행은 증거로 쓰지 않습니다.

통합(dev 머지) 전에는 제안한 모든 파일을 검사합니다. 새 파일, 수정 파일과 `.omo/evidence` 증거를 포함합니다. 그다음 위 범위(HEAD, dev, origin/dev, 태그)에 Git 객체 검사를 돌립니다. 발견이 0건이어야 머지합니다.

## 검사 항목

| 항목 / 규칙 | 잡는 값 | 공개하면 위험한 이유 | 의도적으로 잡지 않는 값과 이유 |
| --- | --- | --- | --- |
| 홈 경로 / user-home-path | macOS·Linux 홈의 실제 계정 이름을 포함한 절대경로 | 로컬 계정 이름과 설치 위치를 노출합니다. | `~`, 공유·컨테이너·시험용 홈 이름은 실제 소유자 계정을 가리키지 않습니다. |
| 로컬 계정 / withUser | 실행 Mac의 계정 이름 | 로그인 이름과 경로를 추측할 수 있습니다. | 기존 계약대로 3글자 미만 이름은 자동 목록에 넣지 않습니다. |
| 등록 해시 / private-term | salt를 붙인 SHA-256 목록과 일치하는 이름·계정·도메인·기기 식별자 | 개인 장치나 계정에 연결할 수 있습니다. | 공개 GitHub 값은 해시 비교 전에 지웁니다. 해시 파일은 삭제하지 않습니다. |
| 릴리스 목록 / private-list | `ZIGMINI_PRIVATE_STRINGS`가 지정한 파일 또는 `~/.zigmini-release/private-strings`에 있는 값 | 목록에는 실제 토큰과 개인 주소가 들어 있습니다. | 공개 GitHub 값과 루프백은 개인 접근 단서가 아니므로 목록에 있어도 제외합니다. 실제 목록은 저장소에 넣지 않습니다. |
| 개인 키 / private-key | PEM·PKCS#8·RSA·EC·DSA·OPENSSH·암호화 PRIVATE KEY 시작 블록. GCP service-account의 private_key에 담긴 블록도 포함합니다. | 서명·복호화·SSH·클라우드 인증에 쓸 수 있습니다. | 블록 형식 설명만 있고 키 블록 표식이 없는 문장은 값이 아닙니다. 키는 엔트로피가 낮아도 검사합니다. |
| SSH 접속·허용 키 / ssh-public-key | known_hosts의 호스트·해시 호스트와 키, authorized_keys의 키 및 옵션 | 접속 대상이나 허용된 SSH 신원을 알려 줍니다. | 키 형식 이름만 있는 설명은 호스트·키 데이터가 아닙니다. |
| MAC / mac-address | 콜론으로 나눈 6개 바이트 | 장치 식별과 네트워크 추적의 단서입니다. | 6개보다 긴 인증서 지문과 기존 바이너리 제외는 MAC 값으로 세지 않습니다. |
| NAS 경로 / nas-volume-path | NAS 볼륨의 절대경로 패턴 | 서버 종류와 저장 구조를 노출합니다. | 실제 볼륨 경로가 없는 형식 설명은 값이 아닙니다. |
| 폰 모델 / phone-model | Samsung SM 계열 모델 번호 | 공격 대상 장치와 취약점 범위를 좁힙니다. | 모델 번호가 없는 일반 장치 설명은 값이 아닙니다. |
| IPv4 / ipv4 | 올바른 IPv4. 사설·내부·CGNAT와 공인 주소를 모두 포함합니다. | 서버 접근 주소나 내부망 구성을 알려 줍니다. | 루프백 127/8, bind-all, RFC 5737의 세 문서 대역, Android 에뮬레이터 NAT는 특정 소유자 장치를 가리키지 않습니다. 다른 내부 대역 전체는 허용하지 않습니다. |
| 내부 IPv6 / ipv6-internal | ULA와 link-local 주소 및 zone 식별자 | 내부 장치와 인터페이스를 식별할 수 있습니다. | 루프백·미지정 주소·RFC 3849 문서 주소는 소유자 접근 단서가 아닙니다. 문서의 표준 대역 표기와 합성 시험 주소는 범위를 제한한 허용 항목으로 관리합니다. |
| 내부 호스트 / internal-host | .local, .lan, .internal, .home.arpa, .ts.net 이름 | 장치 이름, 내부 DNS와 tailnet 정보를 노출합니다. | Docker의 공통 호스트 별칭과 합성 시험 이름은 소유자 호스트가 아닙니다. JavaScript·TypeScript·파이썬 코드의 속성과 모듈 이름은 서버 이름이 아닙니다(버그 832). 파일 접미사를 호스트 이름으로 읽지 않습니다. |
| 내부 URL / internal-url | 포트가 붙은 단일 이름 URL. 내부 DNS·IP URL은 해당 주소 규칙도 검사합니다. | 프로토콜, 호스트와 서비스 포트를 알려 줍니다. | localhost와 redacted는 소유자 서버 주소가 아닙니다. |
| ADB 식별자 / adb-device | 무선 디버깅의 adb 기기 이름과 TLS connect·pairing 서비스 이름 | 폰과 디버깅 서비스의 연결 단서입니다. | 형식 설명, 실행 시 합성한 값은 실제 폰을 가리키지 않습니다. 합성 값도 시험에서 탐지해야 합니다. |
| 기기 일련번호 / device-serial | serial·serial number·device id·UDID의 값 대입 | 하드웨어나 등록 기기를 특정할 수 있습니다. | 타입 이름과 삭제된 격리 QA의 합성 기기 ID는 실제 소유자 기기가 아닙니다. 정확한 값과 위치만 허용합니다. |
| GitHub / github-token | ghp·gho·ghu·ghs·ghr와 github_pat 계열 토큰 | 저장소와 계정 권한을 행사할 수 있습니다. | 공개 계정 이름·저장소 URL·noreply 주소는 인증 토큰이 아닙니다. |
| npm / npm-token | npm 인증 토큰 | 패키지를 읽거나 발행할 수 있습니다. | 접두사 설명만 있고 토큰 본문이 없으면 인증 값이 아닙니다. |
| Anthropic / anthropic-key | Anthropic API 키 | 모델 호출과 과금을 일으킬 수 있습니다. | 접두사 설명은 사용할 수 있는 키가 아닙니다. |
| OpenAI / openai-key | 일반·project·service-account·admin API 키 | 모델 호출과 계정 리소스 접근에 쓸 수 있습니다. | Anthropic 키를 OpenAI 키로 중복 분류하지 않습니다. |
| Notion / notion-token | 기존 secret 및 ntn 계열 토큰 | 연결된 문서에 접근할 수 있습니다. | 토큰 본문 없는 형식 설명은 인증 값이 아닙니다. |
| Slack / slack-token·slack-webhook | Slack 토큰과 incoming webhook URL | 워크스페이스 접근이나 메시지 전송에 쓸 수 있습니다. | 데이터가 없는 형식 설명은 사용할 수 있는 인증 값이 아닙니다. |
| AWS / aws-access-key | AKIA·ASIA 계열 접근 키 ID | 클라우드 계정과 자격 증명 공격의 단서입니다. | 접두사 설명은 실제 키 ID가 아닙니다. |
| GCP / gcp-api-key | Google API 키 | 클라우드 API 접근과 과금에 쓸 수 있습니다. | service-account 개인 키는 별도 private-key 규칙으로 검사합니다. |
| Tailscale / tailscale-key | tskey auth·api·client·oauth 값 | 장치 등록 또는 tailnet 계정 접근에 쓸 수 있습니다. | 접두사만 있는 설명은 인증 값이 아닙니다. |
| JWT / jwt | 세 부분으로 된 JWT 형태 | 세션이나 서비스 권한을 재사용할 수 있습니다. | JWT 설명만 있고 서명 데이터가 없으면 인증 값이 아닙니다. |
| 고엔트로피 대입 / high-entropy-assignment | token·secret·password·API key·auth 이름에 대입한 긴 값 | 알려지지 않은 서비스의 비밀 값도 노출할 수 있습니다. | 파일 경로와 확인된 합성 시험 마커는 인증 값이 아닙니다. 엔트로피 기준은 이 규칙에만 적용합니다. |
| 암호·세션 대입 / credential-assignment | password·passwd·client secret·AWS secret·session_id·session_token 값 | 로그인이나 세션 재사용에 쓸 수 있습니다. | 객체·타입 선언, 환경의 PWD 작업 폴더와 실제 값 없는 표현은 인증 값이 아닙니다. 짧은 암호도 긴 값의 엔트로피 기준 없이 검사합니다. |
| 인증 헤더 / authorization | Authorization의 Bearer·Basic 값 | 계정이나 API 요청을 재현할 수 있습니다. | 확인된 시험용 값과 잘린 QA 표시만 정확한 위치에서 허용합니다. |
| 쿠키 / cookie-header | Cookie·Set-Cookie 헤더의 이름과 값 | 인증 세션을 재사용할 수 있습니다. | 헤더 이름만 있는 설명에는 세션 값이 없습니다. |
| 이메일 / email | 개인 이메일 주소 | 로그인 식별자, 피싱·계정 복구 공격의 단서입니다. | 공개 GitHub noreply 주소와 RFC 2606·6761의 문서·시험 도메인은 소유자의 개인 수신함이 아닙니다. Kotlin의 this·super 문법도 주소가 아닙니다. |
| 전화번호 / phone-number | 한국 010 번호와 +82 국제 형식 | 로그인·복구·문자 인증 공격의 단서입니다. | 번호 형식 설명만 있고 실제 자릿수가 없으면 연락처가 아닙니다. 영문·숫자 식별자 안의 숫자 조각을 전화번호로 읽지 않습니다. |

## 공개 값과 합성 값의 예외

공개 GitHub 계정 `owen-ever`, `github.com/owen-ever` 아래 URL, `215776236+owen-ever@users.noreply.github.com`은 허용합니다. 해시·목록 검사 전에 공개 값만 마스킹합니다. 다른 도메인의 개인 이메일과 비슷한 다른 계정 이름까지 지우지는 않습니다. 이메일 검사에는 정확한 공개 noreply 주소를 허용 목록에 둡니다.

`src/security/secret-scan.allow.json`은 사유 없는 예외를 받지 않습니다. 문서·시험의 합성 값은 값, 규칙과 파일 또는 디렉터리 접두사를 함께 제한합니다. 같은 값이 운영 코드나 ref 이름에 나타나면 시험 예외로 숨기지 않습니다. 전체 파일·전체 사설 대역을 무조건 제외하지 않습니다. 새 양성 시험 값은 실행 시 조립합니다. 실제 비밀 값을 예외에 넣어 검사를 통과시키면 안 됩니다.

이력에는 공개 upstream npm 발행자·유지관리자 메타데이터도 있습니다. 해당 공개 이메일은 그 메타데이터 파일에서만 허용합니다. 이전 보안검사 증거에서 인증 값이 아니라고 확인한 보존 시험 마커, SHA-256 비교값과 redacted 경로도 정확한 값과 증거 위치를 제한해 허용합니다. 실제 토큰 본문과 실제 소유자 이메일은 이 예외에 넣지 않습니다.

범용 패턴은 위에 나열한 형식을 검사합니다. 임의 형식의 개인 문자열은 등록 해시, 실행 Mac 계정 이름과 릴리스 Mac의 비공개 목록이 보완합니다. 보고에는 발견 위치와 규칙을 쓰고 실제 값은 남기지 않습니다.

## 런타임 전송 허용 목록과의 구분

게이트웨이의 메시지·확인함 답 전송에는 별도의 설치별 정확값 허용 목록이 있습니다(개선 204). 새 보안 확인 화면에서 전송과 기억을 명시적으로 선택하면 표시한 전체 값을 기억합니다. 구형 앱의 일회성 보내기와 취소는 값을 등록하지 않습니다.

이 목록은 게이트웨이의 비공개 데이터 저장소에만 둡니다. 저장소 파일, npm 자산, 보안검사 규칙 또는 `src/security/secret-scan.allow.json`에 값을 추가하지 않습니다. 위의 추적 파일·Git 이력·배포 입력 검사는 이 런타임 목록을 읽지 않습니다.

웹 설정과 Android의 매뉴얼 버튼이 있는 설정 화면에서 목록을 보고 개별 삭제하거나 전체 삭제합니다. 삭제한 값은 다음 전송부터 다시 검사합니다. 목록 변경은 이미 보류한 메시지를 자동 전송하거나 이미 승인한 전송을 취소하지 않습니다. 저장과 전송의 부분 실패 및 초안 동작은 [사용자 매뉴얼](manual.ko.md#보안검사)에 설명합니다.

## 원격 입력과 승인 범위의 결과 보존

전체 원격 이력을 확인할 때는 필터 없는 mirror를 사용합니다. 획득 전후 원격 ref 목록과 mirror가 일치하는지 확인합니다. HEAD·peeled tag 행과 실제 ref 수를 구분합니다. 순회 시작점은 위의 `gitObjectScope` 정책(mirror의 HEAD, dev, 태그)으로 정하며 mirror의 ref를 삭제하지 않습니다. 일반 clone이나 일부 릴리스 ref의 결과는 승인 범위 전체의 통과를 뜻하지 않습니다.

기존 Git 객체 검사는 `ZGW_PRIVATE_SCAN_GIT_DIR`로 mirror를 지정할 수 있습니다. 격리 HOME에서 실행하면 `ZIGMINI_PRIVATE_STRINGS`에 실제 비공개 목록 경로를 명시합니다. 부모 USER·LOGNAME도 유지합니다. 목록 내용이나 계정 이름은 로그에 남기지 않습니다.

기준 검사의 발견 0개 단언은 그대로입니다. 실패하면 `SECURITY_FINDING_COUNTS`에 규칙별 탐지 합계와 규칙별 수를 출력합니다. 최대 50개 탐지 항목의 위치를 표시하고 개인 값은 가립니다. 같은 위치의 한 값이 여러 규칙이나 여러 비공개 목록 항목에 걸릴 수 있습니다. 따라서 합계는 고유 위치 수나 고유 비밀 수가 아닙니다. 규칙·허용 목록·등록 해시·비공개 목록의 해시와 입력 ref 명세를 결과에 연결합니다.
