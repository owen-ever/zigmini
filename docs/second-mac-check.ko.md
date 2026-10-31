[English](second-mac-check.md) | 한국어

# 다른 맥북 zigmini 설치 시험 (npm 계획 Todo 33)

이 시험은 npm 발행 전에 zigmini 시험 패키지를 다른 맥북에 설치하고 한 번 동작시킵니다. 이 문서의 명령, 질문 문구, 출력 문구는 `src/cli/*.ts`, `src/consent/consent.ts`, `bin/zigmini`, `package.json`의 코드와 같습니다. 이 안내서는 시험 패키지 `0.0.0-qa.second-mac.1`(2026-10-16) 기준입니다. 새 버전의 setup은 줄을 더 출력합니다(예: 홈 폴더 줄 뒤의 `이 설치의 규칙 파일: ...`, `Notion 일정: ...`). 지금 버전을 설치할 때는 README를 따릅니다.

## 1. 시험 대상과 범위

- 시험 대상: 사용자가 평소 쓰는 다른 맥북의 지금 로그인한 macOS 계정입니다.
- macOS 계정은 새로 만들지 않습니다.
- 그 계정에 이미 설치한 Bun을 그대로 씁니다. Bun이 없거나 `1.4.0`보다 낮을 때만 4절에서 설치하거나 올립니다.
- 그 계정의 OMO(`~/.omo`)는 지우거나 바꾸지 않습니다.
- 시험 파일 2개는 드라이브에 있습니다.
  - 위치: 공유 드라이브(`<공유 드라이브 주소>`, 운영자가 알려 줍니다) > Team Folder > zigmini-resource > 20261016 > zigmini-second-mac-kit
  - `second-mac-check.md`: 이 안내서입니다.
  - `zigmini-0.0.0-qa.second-mac.1.tgz`: 시험 패키지입니다. 크기는 15213785 바이트입니다.
- 내려받은 파일은 다른 맥북의 `~/Downloads/zigmini-second-mac-kit` 폴더에 둡니다. 아래 모든 명령은 이 경로를 씁니다.

## 2. 이 시험이 그 계정에서 바꾸는 것

| 대상 | 바뀌는 내용 | 정리 방법 (9절) |
|---|---|---|
| `~/.bun/install/global`과 `~/.bun/bin/zigmini` | `bun add -g`가 `zigmini` 패키지를 전역 설치합니다. | `bun remove -g zigmini` |
| `~/.zigmini` 폴더 | setup이 만듭니다. 권한 동의 기록(`consent.json`), 설정(`config.env`), 외부 접속 선택(`access.json`), DB(`data`), 로그(`logs`), 세션(`sessions`), 비밀 값(`secrets`), 게이트웨이용 엔진(`omo`)이 들어갑니다. | `rm -rf ~/.zigmini` |
| `~/Library/LaunchAgents/com.zigmini.gateway.plist`, `~/Library/LaunchAgents/com.zigmini.bridge.plist` | setup이 launchd 에이전트 2개를 등록하고 시작합니다. 라벨은 `com.zigmini.gateway`, `com.zigmini.bridge`입니다. 로그인할 때마다 자동으로 시작합니다. 오류로 끝나면 launchd가 다시 시작합니다. | `zigmini stop --uninstall` |
| `~/.omo/agent` 폴더 | 엔진은 이 폴더를 에이전트 폴더로 씁니다. 그래서 그 계정의 OMO와 로그인 정보(`auth.json`)와 설정(`settings.json`)을 같이 씁니다. 게이트웨이 대화는 그 계정의 모델 사용량을 씁니다. | 지우지 않습니다. |
| Bun 패키지 캐시(`~/.bun/install/cache`) | setup이 엔진 `omo-ai`를 npm 레지스트리에서 받을 때 캐시에 파일이 남습니다. | 지우지 않습니다. 사용자의 다른 Bun 캐시와 같은 폴더입니다. |
| 포트 | 웹 포트 8700(맥 안 `127.0.0.1`만), 앱 포트 8701(모든 네트워크 주소 `0.0.0.0`), 브리지 포트 18990(맥 안)을 엽니다. | `zigmini stop --uninstall` |
| `~/.zshrc` | 4절 5번에서 이 파일이 없을 때만 Bun PATH 설정 줄을 써서 이 파일을 만듭니다. 5절 6번에서 Bun 전역 명령 폴더가 PATH에 없을 때만 PATH 줄 하나를 추가합니다. | 지우지 않습니다. Bun을 계속 쓰려면 이 줄이 필요합니다. |

권한 범위: 엔진은 권한 프리셋 `full-access`로 실행됩니다. 셸 명령은 샌드박스 없이 그 계정의 권한으로 실행됩니다. setup이 안내문 전체를 보여 줍니다.

## 3. 시험 파일 내려받기

1. 다른 맥북에서 Chrome을 엽니다.
2. 공유 드라이브(`<공유 드라이브 주소>`)에 로그인합니다.
3. Team Folder > zigmini-resource > 20261016 > zigmini-second-mac-kit 폴더를 엽니다.
4. `zigmini-0.0.0-qa.second-mac.1.tgz`를 오른쪽 클릭하고 "다운로드"를 누릅니다.
5. `second-mac-check.md`를 오른쪽 클릭하고 "다운로드"를 누릅니다.
6. 터미널을 엽니다.
7. 시험 폴더를 만듭니다.
   ```sh
   mkdir -p ~/Downloads/zigmini-second-mac-kit
   ```
8. 내려받은 파일 2개를 시험 폴더로 옮깁니다.
   ```sh
   mv ~/Downloads/zigmini-0.0.0-qa.second-mac.1.tgz ~/Downloads/second-mac-check.md ~/Downloads/zigmini-second-mac-kit/
   ```
   - macOS가 "터미널이 '다운로드' 폴더의 파일에 접근하려고 합니다"를 물으면 "허용"을 누릅니다.
   - 명령이 아무것도 출력하지 않고 끝나면 9번으로 갑니다.
   - 결과에 `No such file or directory`가 있으면 내려받은 파일 이름을 확인합니다.
     ```sh
     ls ~/Downloads | grep -E 'zigmini|second-mac'
     ```
     - 이름 뒤에 ` (1)`이 붙어 있으면 `~/Downloads`에 같은 이름의 옛 파일이 있었습니다. 이 명령으로 새 파일을 원래 이름으로 옮깁니다. 그다음 9번으로 갑니다.
       ```sh
       mv ~/Downloads/"zigmini-0.0.0-qa.second-mac.1 (1).tgz" ~/Downloads/zigmini-second-mac-kit/zigmini-0.0.0-qa.second-mac.1.tgz
       mv ~/Downloads/"second-mac-check (1).md" ~/Downloads/zigmini-second-mac-kit/second-mac-check.md
       ```
     - 파일이 목록에 없으면 3절 4번부터 다시 합니다.
9. 시험 패키지의 해시를 확인합니다.
   ```sh
   shasum -a 256 ~/Downloads/zigmini-second-mac-kit/zigmini-0.0.0-qa.second-mac.1.tgz
   ```
   - 결과 앞부분이 `878a82ff6431dc947014355fe4b87a3508a764fa2c2407922601864a816be062`이면 10번으로 갑니다.
   - 결과가 다르면 시험 폴더의 tgz를 지우고 3절 4번부터 다시 합니다.
10. 시험 패키지의 크기를 확인합니다.
    ```sh
    stat -f %z ~/Downloads/zigmini-second-mac-kit/zigmini-0.0.0-qa.second-mac.1.tgz
    ```
    - 결과가 `15213785`이면 4절로 갑니다.
    - 결과가 다르면 시험 폴더의 tgz를 지우고 3절 4번부터 다시 합니다.

## 4. Bun 확인

zigmini에는 Bun `1.4.0` 이상이 필요합니다(`package.json`의 `engines.bun`이 `>=1.4.0`). Node.js와 npm은 필요하지 않습니다.

1. Bun 버전을 확인합니다.
   ```sh
   bun --version
   ```
   - 결과가 `1.4.0` 이상(예: `1.4.2`)이면 5절로 갑니다.
   - 결과가 `1.4.0`보다 낮으면(예: `1.3.5`) 2번으로 갑니다.
   - 결과가 `zsh: command not found: bun`이면 4번으로 갑니다.
2. Bun의 설치 위치를 확인합니다.
   ```sh
   which bun
   ```
   - 결과가 `/opt/homebrew/bin/bun`이면 Homebrew로 설치한 Bun입니다. 이 명령으로 올립니다. 그다음 3번으로 갑니다.
     ```sh
     brew upgrade bun
     ```
   - 결과가 `/Users/`로 시작하고 `/.bun/bin/bun`으로 끝나면 공식 설치 스크립트로 설치한 Bun입니다. 이 명령으로 올립니다. 그다음 3번으로 갑니다.
     ```sh
     bun upgrade
     ```
   - 결과가 위 두 경로가 아니면 시험을 멈춥니다. 그 결과를 8절의 댓글에 씁니다. 그 계정의 Bun은 바꾸지 않습니다.
3. 1번 명령을 다시 실행합니다.
   - 결과가 `1.4.0` 이상이면 5절로 갑니다.
   - 결과가 여전히 `1.4.0`보다 낮으면 시험을 멈춥니다. 그 결과를 8절의 댓글에 씁니다.
4. (1번 결과가 `zsh: command not found: bun`일 때만) Bun을 공식 설치 스크립트로 설치합니다.
   ```sh
   curl -fsSL https://bun.sh/install | bash
   ```
   - 이 스크립트는 Bun을 `~/.bun/bin/bun`에 설치합니다.
   - `~/.zshrc` 파일이 있으면 스크립트는 그 파일 끝에 PATH 설정 줄을 추가하고 `Added "~/.bun/bin" to $PATH in "~/.zshrc"`를 출력합니다.
   - `~/.zshrc` 파일이 없으면 스크립트는 아무 파일도 바꾸지 않고 `Manually add the directory to ~/.zshrc (or similar):`를 출력합니다.
5. `~/.zshrc` 파일이 있는지 확인합니다.
   ```sh
   ls ~/.zshrc
   ```
   - 결과가 `/Users/`로 시작하고 `/.zshrc`로 끝나는 한 줄이면 4번의 스크립트가 PATH 설정 줄을 추가했습니다. 6번으로 갑니다.
   - 결과가 `No such file or directory`로 끝나면 이 명령으로 PATH 설정 줄을 씁니다. 이 명령은 `~/.zshrc`를 만들고, 스크립트가 쓰는 것과 같은 줄을 씁니다. 이후 새로 여는 터미널 창은 `bun`을 찾습니다. 그다음 6번으로 갑니다.
     ```sh
     printf '\n# bun\nexport BUN_INSTALL="$HOME/.bun"\nexport PATH="$BUN_INSTALL/bin:$PATH"\n' >> ~/.zshrc
     ```
6. 지금 터미널 창에서 Bun 폴더를 PATH에 넣습니다. 이 명령은 지금 터미널 창에만 적용되고 파일을 바꾸지 않습니다.
   ```sh
   export PATH="$HOME/.bun/bin:$PATH"
   ```
7. 1번 명령을 다시 실행합니다.
   - 결과가 `1.4.0` 이상이면 5절로 갑니다.
   - 결과가 오류이면 시험을 멈춥니다. 4번 스크립트의 출력과 이 결과를 8절의 댓글에 씁니다.

## 5. 설치

1. 시험 패키지를 전역 설치합니다.
   ```sh
   bun add -g ~/Downloads/zigmini-second-mac-kit/zigmini-0.0.0-qa.second-mac.1.tgz
   ```
   - 이 패키지에는 설치 스크립트(postinstall)가 없습니다. 이 단계는 파일만 복사합니다.
2. `zigmini` 명령을 찾는지 확인합니다.
   ```sh
   zigmini --version
   ```
   - 결과가 `0.0.0-qa.second-mac.1`이면 8번으로 갑니다.
   - 결과가 `zsh: command not found: zigmini`이면 Bun 전역 명령 폴더가 PATH에 없습니다. 3번으로 갑니다.
   - 결과가 `zigmini는 Apple Silicon(arm64) 맥에서만 동작합니다.`로 시작하면 이 맥북은 Intel 맥입니다. 시험을 멈추고 그 줄을 8절의 댓글에 씁니다.
3. 지금 터미널 창에서 Bun 전역 명령 폴더를 PATH에 넣습니다. 이 명령은 지금 터미널 창에만 적용되고 파일을 바꾸지 않습니다.
   ```sh
   export PATH="$(bun pm bin -g):$PATH"
   ```
4. `~/.zshrc` 파일이 있는지 확인합니다.
   ```sh
   ls ~/.zshrc
   ```
   - 결과가 `/Users/`로 시작하고 `/.zshrc`로 끝나는 한 줄이면 5번으로 갑니다.
   - 결과가 `No such file or directory`로 끝나면 6번으로 갑니다.
5. `~/.zshrc`에 Bun 전역 명령 폴더가 이미 있는지 확인합니다.
   ```sh
   grep -cF "$(bun pm bin -g)" ~/.zshrc
   ```
   - 결과가 `0`이면 6번으로 갑니다.
   - 결과가 `1` 이상이면 이 폴더는 이미 `~/.zshrc`에 있습니다. 새로 여는 터미널 창은 이 폴더를 찾습니다. 7번으로 갑니다.
6. `~/.zshrc` 끝에 Bun 전역 명령 폴더를 PATH에 넣는 줄을 씁니다. 파일이 없으면 이 명령이 파일을 만듭니다. 줄에는 `bun pm bin -g`가 출력한 폴더 경로가 들어갑니다. 이후 새로 여는 터미널 창은 이 폴더를 찾습니다.
   ```sh
   printf '\nexport PATH="%s:$PATH"\n' "$(bun pm bin -g)" >> ~/.zshrc
   ```
7. 2번 명령을 다시 실행합니다.
   - 결과가 `0.0.0-qa.second-mac.1`이면 8번으로 갑니다.
   - 결과가 여전히 `zsh: command not found: zigmini`이면 시험을 멈춥니다. 1번 명령의 출력과 `ls "$(bun pm bin -g)"`의 출력을 8절의 댓글에 씁니다.
8. setup을 시작합니다.
   ```sh
   zigmini setup
   ```
   setup이 먼저 `Language / 언어 [1] English [2] 한국어:`를 묻습니다. `2`를 입력하고 Enter를 누릅니다. 그래야 아래 한국어 문구와 맞습니다.
9. setup이 권한 안내문(제목 `zigmini 권한 안내 (안내문 버전 1)`과 번호 항목 10개)을 보여 주고 `동의하려면 '동의'를 입력하세요. 다른 입력이나 Enter는 동의 안 함입니다:`를 묻습니다. 안내문을 읽고 `동의`를 입력한 뒤 Enter를 누릅니다.
   - 결과가 `권한 동의를 기록했습니다:`로 시작하고 `/.zigmini/consent.json`으로 끝나면 10번으로 갑니다.
   - 결과가 `동의하지 않아 아무것도 설치하지 않았습니다. 게이트웨이를 쓸 수 없습니다.`이면 입력이 `동의`와 달랐습니다. 8번부터 다시 합니다.
10. setup이 엔진 라이선스 요약을 보여 주고 `엔진 라이선스에 동의하면 y를 입력하세요:`를 묻습니다. `y`를 입력하고 Enter를 누릅니다.
    - setup이 엔진을 내려받고 패치하고 시험 실행합니다. 몇 분 걸릴 수 있습니다.
    - 결과가 `엔진:`으로 시작하고 `설치와 기본 동작 확인을 마쳤습니다.`로 끝나면 11번으로 갑니다.
    - 결과가 `엔진 설치 실패:`로 시작하면 시험을 멈춥니다. 그 줄 전체를 8절의 댓글에 씁니다.
11. setup이 출력한 `에이전트 폴더:` 줄과 `모델 계정` 줄을 확인합니다.
    - `에이전트 폴더:` 줄이 `/.omo/agent (공유)`로 끝나면 정상입니다.
    - `모델 계정: 로그인됨(제공자 1개)`처럼 `모델 계정: 로그인됨(제공자`로 시작하면 12번으로 갑니다.
    - `====` 두 줄 사이에 ``모델 계정에 로그인하세요: 터미널에서 `omo`를 실행한 뒤 `/login`을 입력합니다.`` 상자가 나오면 setup은 `로그인한 뒤 Enter로 다시 확인하세요. 건너뛰려면 s를 입력하세요:`에서 기다립니다. 터미널 새 창에서 6절 2번과 3번을 하고, 이 창에서 Enter를 누릅니다. 결과가 `모델 계정: 로그인됨(제공자 ...)`이면 12번으로 갑니다.
12. setup이 `Notion 토큰(비우면 일정 기능 꺼짐):`을 묻습니다. 아무것도 입력하지 않고 Enter를 누릅니다.
13. setup이 `외부 접속을 고르세요 [tailscale/lan/domain, 비우면 맥 안에서만]:`을 묻습니다. `lan`을 입력하고 Enter를 누릅니다.
    - 결과가 `외부 접속: lan http://`로 시작하고 `:8701 (앱 포트 8701, 폰 등록 QR이 이 주소를 씁니다)`로 끝나면 14번으로 갑니다. 두 부분 사이의 주소는 그 맥북의 집 Wi-Fi 사설 IP(예: `192.168.0.12`)입니다.
    - 결과가 `기본 경로 네트워크의 사설 IP(10.x, 172.16-31.x, 192.168.x)를 찾지 못했습니다. 집 Wi-Fi에 연결한 뒤 다시 실행하세요.`이면 맥북을 집 Wi-Fi에 연결하고 8번부터 다시 합니다. 다시 실행하면 setup은 `권한 동의: 확인됨(안내문 버전 1, ...)`을 출력하고 동의를 다시 묻지 않습니다.
14. setup이 `음성: 꺼짐 (웹·앱 설정에서 바꿉니다)`를 출력하고 launchd 에이전트를 등록합니다. `등록됨: com.zigmini.bridge`로 시작하는 줄과 `등록됨: com.zigmini.gateway`로 시작하는 줄이 나오는지 확인합니다. 괄호 안은 `~/Library/LaunchAgents` 안의 plist 파일 경로입니다.
    - macOS가 bun의 들어오는 네트워크 연결 허용을 물으면 "허용"을 누릅니다. 폰이 앱 포트 8701에 접속하려면 필요합니다.
    - 결과에 ``이 맥은 옛 실행 방식입니다. `zigmini migrate`를 쓰세요``가 나오면 시험을 멈춥니다. `zigmini migrate`는 실행하지 않습니다. 그 출력 전체를 8절의 댓글에 씁니다.
    - 결과에 `브리지를 시작하지 않았습니다. 게이트웨이 health(http://127.0.0.1:8700/api/health)가 omo=schema_too_new를 보입니다.`가 나오면 그 계정의 OMO가 엔진보다 새 스키마를 씁니다. 6절을 건너뛰고 7절로 갑니다. 이 사실을 8절의 댓글에 씁니다.
15. setup이 `준비됨: http://127.0.0.1:8700`, `설치를 마쳤습니다.`, `웹: http://127.0.0.1:8700`을 출력하는지 확인합니다. 준비가 늦으면 그 전에 30초마다 `아직 준비 중 (N초 경과): ...` 줄이 나옵니다. 최대 600초 기다립니다.
    - 세 줄이 모두 나오면 16번으로 갑니다.
    - 결과에 `게이트웨이가 600초 안에 준비되지 않았습니다. 로그:`로 시작하는 줄과 `서비스 시작에 실패했습니다.`로 시작하는 줄이 나오면 setup은 QR을 그리지 않고 끝납니다. `zigmini status`를 실행하고 그 출력을 메모합니다. 7절로 갑니다.
16. setup은 마지막에 QR을 그리지 않습니다. http://127.0.0.1:8700 웹 화면에서 '설정'을 열고 '앱 내려받기'와 '기기 등록'의 QR을 찍으라는 줄을 출력합니다. 두 QR은 10분 동안 유효합니다. 폰 등록 QR은 한 번만 쓸 수 있습니다.

## 6. 로그인과 채팅 한 번

1. 5절 11번의 결과를 확인합니다.
   - `모델 계정: 로그인됨`이었으면 5번으로 갑니다.
   - setup 중에 로그인했으면 5번으로 갑니다.
2. 터미널 새 창을 엽니다. 그 새 창에서 `omo`를 실행합니다. 엔진 화면이 열립니다.
3. 엔진 화면에서 `/login`을 입력합니다. 화면 안내대로 모델 계정에 로그인합니다.
4. 로그인이 끝나면 엔진을 연 새 창을 닫습니다. setup을 실행한 원래 터미널 창에서 이 명령을 실행합니다.
   ```sh
   zigmini restart
   ```
5. 폰 단계를 고릅니다.
   - 시험 APK는 debug 인증서로 서명했습니다. 앱 ID는 운영 앱과 같은 `dev.zigmini.app`입니다. 그래서 운영 앱이 설치된 폰에는 시험 APK가 설치되지 않습니다. 운영 앱을 지우지 않습니다.
   - 지그미니 운영 앱이 없는 Android 폰이나 Android 에뮬레이터가 있으면 6번으로 갑니다.
   - 운영 앱이 있는 폰만 있으면 폰 단계를 건너뛰고 11번으로 갑니다.
6. 시험 폰을 다른 맥북과 같은 Wi-Fi에 연결합니다.
7. 맥북에서 http://127.0.0.1:8700 을 열고 '설정' → '앱 내려받기'를 엽니다. 시험 폰 카메라로 그 QR을 찍습니다. 열린 주소에서 APK를 내려받습니다.
   - QR이 만료되었으면 같은 곳에서 다시 만듭니다.
8. 시험 폰에서 APK를 설치합니다. Android가 "출처를 알 수 없는 앱" 허용을 물으면 허용합니다.
9. 시험 폰에서 앱을 엽니다. 앱 첫 화면에서 "QR로 등록"을 눌러 웹 설정 '기기 등록'의 QR을 찍습니다.
   - QR이 만료되었거나 이미 썼으면 같은 곳에서 다시 만듭니다.
10. 시험 폰 앱에서 채팅 메시지 1개(예: `안녕`)를 보내고 답을 받습니다. 12번으로 갑니다.
11. (폰 단계를 건너뛸 때만) 다른 맥북의 브라우저에서 http://127.0.0.1:8700 을 엽니다. 채팅 메시지 1개(예: `안녕`)를 보내고 답을 받습니다.
12. 결과를 확인합니다.
    - 답을 받았으면 7절로 갑니다.
    - 답이 오지 않으면 그 화면의 오류 문구를 메모하고 7절로 갑니다.

## 7. 결과 파일 만들기

1. 점검 결과를 파일로 저장합니다.
   ```sh
   zigmini doctor --json > ~/Downloads/zigmini-second-mac-kit/report.json
   ```
   - 이 명령은 `이상` 항목이 있으면 종료 코드 1로 끝납니다. 그래도 파일은 만들어집니다.
2. 파일이 만들어졌는지 확인합니다.
   ```sh
   ls -l ~/Downloads/zigmini-second-mac-kit/report.json
   ```
   - 결과가 `report.json`으로 끝나는 한 줄이면 8절로 갑니다.
   - 결과가 `No such file or directory`로 끝나면 1번을 다시 합니다.
3. 통과 기준은 아래와 같습니다. 판정은 운영 맥의 main 에이전트가 report.json을 읽고 합니다.
   - `ok`가 `true`입니다.
   - `consent.version`이 `1`입니다.
   - `counts.devices.approved`가 1 이상입니다. 폰 단계를 건너뛰면 0입니다.
   - `counts.conversations.turns`가 1 이상입니다.

## 8. 결과 보내기

1. 다른 맥북의 Chrome에서 공유 드라이브(`<공유 드라이브 주소>`, 운영자가 알려 줍니다) > Team Folder > zigmini-resource > 20261016 > zigmini-second-mac-kit 폴더를 엽니다.
2. `~/Downloads/zigmini-second-mac-kit/report.json`을 그 폴더에 올립니다.
3. 운영 폰의 지그미니 앱(운영 게이트웨이에 연결된 앱)에서 확인함을 엽니다.
4. "다른 맥 결과" 질문을 엽니다.
5. 댓글에 아래 내용을 씁니다.
   - report.json 위치: `Team Folder/zigmini-resource/20261016/zigmini-second-mac-kit/report.json`
   - 폰 단계: 했음 또는 건너뜀
   - 시험을 멈춘 단계가 있으면 그 단계 번호와 메모한 출력

## 9. 정리

이 절은 이 시험이 만든 것만 지웁니다. 그 계정의 OMO(`~/.omo`), Bun, Bun 캐시, `~/.zshrc`는 지우지 않습니다. 8절을 마친 뒤 실행합니다.

1. 게이트웨이와 브리지를 멈추고 launchd 등록을 지웁니다.
   ```sh
   zigmini stop --uninstall
   ```
   - 결과에 `중지됨: com.zigmini.gateway`, `중지됨: com.zigmini.bridge` 줄과, `삭제됨:`으로 시작하고 `/Library/LaunchAgents/com.zigmini.gateway.plist`, `/Library/LaunchAgents/com.zigmini.bridge.plist`로 끝나는 줄이 나옵니다.
2. 전역 설치한 zigmini 패키지를 지웁니다.
   ```sh
   bun remove -g zigmini
   ```
3. zigmini 홈 폴더를 지웁니다.
   ```sh
   rm -rf ~/.zigmini
   ```
4. 내려받은 시험 폴더를 지웁니다.
   ```sh
   rm -rf ~/Downloads/zigmini-second-mac-kit
   ```
5. launchd 등록이 남지 않았는지 확인합니다.
   ```sh
   ls ~/Library/LaunchAgents | grep com.zigmini; launchctl list | grep com.zigmini
   ```
   - 결과가 비어 있으면 정리가 끝났습니다.
   - 결과에 줄이 남아 있으면 그 줄을 8절의 댓글에 추가로 씁니다.
6. (시험 폰에 APK를 설치했을 때만) 시험 폰에서 시험 앱을 지웁니다.

## 10. 다른 맥에서 보안검사

이 절은 `zigmini scan`이 들어간 버전(개선 232)에 적용합니다. 맥마다 자기 보안 기준을 갖습니다. 두 맥의 기준을 같게 만들 필요는 없습니다.

1. `zigmini setup`으로 게이트웨이를 설치합니다.
2. 웹 설정의 "보안 기준"에 개인 용어를 넣습니다. 또는 옛 평문 목록을 이 맥으로 옮기고 게이트웨이가 켜진 상태에서 `zigmini security import-baseline`을 실행합니다.
3. 홈 경로와 계정 이름은 입력하지 않습니다. 게이트웨이가 이 맥의 값을 스스로 넣습니다.
4. 저장소를 clone합니다. 등록 해시 목록(`scripts/private-strings.hashes.json`)이 함께 오므로 공통 값(이름, 도메인, 기기 식별자)은 두 맥에서 모두 걸립니다.
5. 저장소에서 `zigmini scan`을 실행합니다. 같은 규칙과 같은 범위(작업 브랜치와 `dev`)로 검사합니다.
6. 종료 코드를 확인합니다. 0은 발견 없음, 1은 발견 있음, 2는 입력·실행 오류, 3은 기준 없음·비어 있음·낡음입니다. 설치 직후에는 기준이 비어 있어 2단계를 마칠 때까지 3으로 끝납니다.
7. 게이트웨이가 꺼져 있으면 내보낸 파일로 검사하고, 그 파일이 낡았는지 알 수 없습니다. 결과가 중요하면 게이트웨이를 켜고 다시 검사합니다.
