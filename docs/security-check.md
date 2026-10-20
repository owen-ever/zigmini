# 보안검사

## 기준과 실행 범위

보안검사는 공개했을 때 소유자의 Mac, 서버 또는 계정에 접근하거나 공격할 단서를 주는 값을 찾습니다. 공개 식별자 자체는 비밀로 취급하지 않습니다. 실제 개인 값, 토큰, 기기 식별자를 이 문서에 쓰지 않습니다. 홈 폴더는 항상 `~`로 씁니다.

- `bun run test:all`은 Git 추적 파일, 증거 파일, 모든 ref에서 도달하는 파일 내용, 커밋·태그 메시지와 ref 이름을 검사합니다. 이 검사는 발견 건수가 0이어야 통과합니다. 새 보안검사 문서와 공통 검사 모듈도 검사합니다.
- 커밋의 author·committer 헤더와 태그의 tagger 헤더는 검사하지 않습니다. 메시지 안에 같은 단어로 시작하는 줄이 있어도 내용이므로 검사합니다.
- npm 배포 파일, Android 소스, ZIP/APK 항목도 검사합니다. 바이너리는 UTF-8과 UTF-16의 출력 가능한 문자열을 읽습니다. 바이너리의 기존 MAC·NAS·모델 패턴 제외는 유지합니다. 토큰, 홈 경로, 해시·목록과 공통 보안 규칙은 바이너리에도 적용합니다. 서로 다른 출력 문자열 사이를 하나의 값으로 연결하지 않습니다.
- `scripts/secret-scan.ts --history`는 소스 추가 줄과 커밋 메시지를 검사합니다. 이 CLI의 기존 정책은 이력의 secret 발견만 실패로 세고 personal 발견은 보고하는 것입니다. 별도 Git 객체 검사는 personal도 실패로 셉니다.
- 무작위 코드 변이 검사는 `bun run test:mutation private-strings secret-scan`으로 실행합니다. 새 테스트의 20% 이상은 이 실행기가 돌리는 guard에 둡니다. 시드·변이·살아남은 변이를 증거에 남깁니다.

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
| 내부 호스트 / internal-host | .local, .lan, .internal, .home.arpa, .ts.net 이름 | 장치 이름, 내부 DNS와 tailnet 정보를 노출합니다. | Docker의 공통 호스트 별칭, 확인된 코드 속성 접근과 합성 시험 이름은 소유자 호스트가 아닙니다. 파일 접미사를 호스트 이름으로 읽지 않습니다. |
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

`scripts/secret-scan.allow.json`은 사유 없는 예외를 받지 않습니다. 문서·시험의 합성 값은 값, 규칙과 파일 또는 디렉터리 접두사를 함께 제한합니다. 같은 값이 운영 코드나 ref 이름에 나타나면 시험 예외로 숨기지 않습니다. 전체 파일·전체 사설 대역을 무조건 제외하지 않습니다. 새 양성 시험 값은 실행 시 조립합니다. 실제 비밀 값을 예외에 넣어 검사를 통과시키면 안 됩니다.

이력에는 공개 upstream npm 발행자·유지관리자 메타데이터도 있습니다. 해당 공개 이메일은 그 메타데이터 파일에서만 허용합니다. 이전 보안검사 증거에서 인증 값이 아니라고 확인한 보존 시험 마커, SHA-256 비교값과 redacted 경로도 정확한 값과 증거 위치를 제한해 허용합니다. 실제 토큰 본문과 실제 소유자 이메일은 이 예외에 넣지 않습니다.

범용 패턴은 위에 나열한 형식을 검사합니다. 임의 형식의 개인 문자열은 등록 해시, 실행 Mac 계정 이름과 릴리스 Mac의 비공개 목록이 보완합니다. 보고에는 발견 위치와 규칙을 쓰고 실제 값은 남기지 않습니다.
