[English](second-mac-check.md) | 한국어

# 다른 맥북 zigmini 설치 시험 (npm 계획 Todo 33)

이 시험은 npm 발행 전에 zigmini 시험 패키지를 다른 맥북에 설치하고 한 번 동작시킵니다. 이 문서의 명령, 질문 문구, 출력 문구는 `src/cli/*.ts`, `src/consent/consent.ts`, `bin/zigmini`, `package.json`의 코드와 같습니다. 이 안내서는 시험 패키지 `0.0.0-qa.second-mac.1`(2026-10-16) 기준입니다. 새 버전의 setup은 줄을 더 출력합니다(예: 홈 폴더 줄 뒤의 `이 설치의 규칙 파일: ...`). 지금 버전을 설치할 때는 [설치 안내서](setup.ko.md)를 따릅니다.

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
| 포트 | 웹 포트 8700(맥 안 `127.0.0.1`만), 앱 포트 8701(모든 네트워크 주소 `0.0.0.0`), 집 Wi-Fi만에서는 암호화 포트 8702(암호화 연결이 있는 버전, 모든 네트워크 주소), 브리지 포트 18990(맥 안)을 엽니다. | `zigmini stop --uninstall` |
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
   setup이 `Finish setup in the browser page: http://127.0.0.1:<포트>/...`를 출력하고 브라우저로 그 화면을 엽니다. 화면에서 한국어를 고르기 전이라 이 줄은 영어로 나올 수 있습니다. 터미널은 화면을 기다리므로 닫지 않습니다.
   - 브라우저가 열리지 않으면 출력된 주소를 같은 맥북의 브라우저에서 엽니다.
   - 다른 setup이 이미 실행 중이라는 안내(pid 포함)가 나오면 그 setup을 먼저 마치거나 멈춥니다.
9. 화면에서 **한국어**를 고릅니다. 그래야 아래 문구와 맞습니다. **권한 안내**를 읽고 입력란에 `동의`를 입력한 뒤 **동의**를 누릅니다.
   - 화면에 **동의하지 않았습니다**가 나오면 입력이 `동의`와 달랐거나 **동의 안 함**을 눌렀습니다. 아무것도 설치하지 않았습니다. 8번부터 다시 합니다.
10. **엔진 라이선스**에서 **동의**를 누릅니다. **엔진 설치**에서 **설치**를 누릅니다. 화면에 내려받기, 라이선스, 동작 확인, 준비됨이 차례로 보입니다. 몇 분 걸릴 수 있습니다.
    - 네 단계가 모두 준비됨까지 가면 11번으로 갑니다.
    - 화면에 오류가 나오면 오류 문구 전체를 8절의 댓글에 쓰고 시험을 멈춥니다.
11. **게이트웨이 시작**에서 **시작**을 누릅니다. 화면에 `시작하는 중입니다. 게이트웨이가 준비되면 다음 화면으로 넘어갑니다.`가 보입니다. 터미널에는 launchd 등록 줄이 나옵니다. 그 안의 경로는 `~/Library/LaunchAgents` 안의 plist 파일입니다.
    - macOS가 bun의 들어오는 네트워크 연결 허용을 물으면 "허용"을 누릅니다. 폰이 앱 포트 8701에 접속하려면 필요합니다. 암호화 연결이 있는 버전에서는 암호화 포트 8702에도 필요합니다.
    - 터미널에 ``이 맥은 옛 실행 방식입니다. `zigmini migrate`를 쓰세요``가 나오면 시험을 멈춥니다. `zigmini migrate`는 실행하지 않습니다. 그 출력 전체를 8절의 댓글에 씁니다.
    - 화면에 ``게이트웨이가 시작되지 않았습니다. 터미널과 `zigmini status`를 확인하세요.``가 나오면 `zigmini status`를 실행하고 그 출력을 메모합니다. 7절로 갑니다.
12. 게이트웨이가 준비되면 브라우저가 http://127.0.0.1:8700/setup (**zigmini 설정**, 3단계 중 1단계: "모델 계정")을 엽니다. 터미널에는 `설치를 마쳤습니다.`와 `웹: http://127.0.0.1:8700`이 나옵니다.
13. "모델 계정"에서 가진 계정(Claude나 ChatGPT)의 **로그인**을 누르고 제공자 페이지의 안내를 따릅니다. 코드나 주소를 물으면 붙여 넣고 **보내기**를 누릅니다. **로그인됨**이 보이면 **다음**을 누릅니다.
    - 지금 로그인할 수 없으면 **지금은 건너뛰기**를 누르고 그 사실을 8절의 댓글에 씁니다.
14. 폰 단계에서는 "외부 접속"에서 집 Wi-Fi를 골라 저장합니다. 앱 포트가 꺼져 있었으면 게이트웨이가 스스로 다시 시작합니다. "앱 내려받기"와 "기기 등록"에 **생성** 버튼이 보일 때까지 기다립니다. QR은 6절에서 만들므로 지금은 누르지 않습니다. **다음**을 누릅니다.
15. **완료**에서 **대화 시작**을 누릅니다. 앱 내려받기 QR과 기기 등록 QR은 언제든 '설정'의 '앱 내려받기'와 '기기 등록'에서 **생성**을 눌러 만들 수 있습니다. 두 QR은 각각 10분 동안 유효합니다. 앱 내려받기 QR은 그동안 여러 번 쓸 수 있고, 기기 등록 QR은 한 번만 쓸 수 있습니다.

## 6. 로그인과 채팅 한 번

1. 5절 13번의 결과를 확인합니다.
   - "모델 계정"에 **로그인됨**이 보였으면 5번으로 갑니다.
2. 맥북에서 http://127.0.0.1:8700 을 엽니다. 대화 화면 위쪽의 **설정**을 누릅니다. "모델 계정"까지 내려갑니다.
3. 가진 제공자의 **로그인**을 누르고 화면 안내대로 로그인합니다.
4. **로그인됨**이 보이면 5번으로 갑니다. 다시 시작할 것은 없습니다.
5. 폰 단계를 고릅니다.
   - 시험 APK는 debug 인증서로 서명했습니다. 앱 ID는 운영 앱과 같은 `dev.zigmini.app`입니다. 그래서 운영 앱이 설치된 폰에는 시험 APK가 설치되지 않습니다. 운영 앱을 지우지 않습니다.
   - 지그미니 운영 앱이 없는 Android 폰이나 Android 에뮬레이터가 있으면 6번으로 갑니다.
   - 운영 앱이 있는 폰만 있으면 폰 단계를 건너뛰고 11번으로 갑니다.
6. 시험 폰을 다른 맥북과 같은 Wi-Fi에 연결합니다.
7. 맥북에서 http://127.0.0.1:8700 을 열고 '설정' → '앱 내려받기'를 엽니다. '생성'을 누르고 시험 폰 카메라로 QR을 찍습니다. 열린 주소에서 APK를 내려받습니다.
   - 암호화 연결이 있는 버전에서 집 Wi-Fi만을 고르면 주소는 GitHub이고, 내용이 같은 APK가 릴리스되어 있어야 합니다. 그런 릴리스가 없는 시험 패키지는 QR이 나오지 않습니다. 운영자에게 APK 파일을 받으세요.
   - QR은 10분이 지나면 사라집니다. 사라졌으면 '생성'을 다시 누릅니다.
8. 시험 폰에서 APK를 설치합니다. Android가 "출처를 알 수 없는 앱" 허용을 물으면 허용합니다.
9. 웹 설정의 '기기 등록'에서 '생성'을 누릅니다. 시험 폰에서 앱을 엽니다. 앱 첫 화면에서 "QR로 등록"을 눌러 그 QR을 찍습니다.
   - 폰에 번호가 보이면 맥북에 같은 번호가 보이는지 확인하고 맥북에서 "허용"을 누릅니다.
   - 폰이 등록되면 QR은 저절로 사라집니다. 폰이 등록되기 전에 10분이 지나 QR이 사라졌으면 '생성'을 다시 누릅니다.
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
