package dev.zigmini.core.strings

/**
 * The app's security and verification settings and the language choice (app ui/SecuritySettings.kt), and the font choice (ui/FontSettings.kt): key to (English, Korean).
 * `settings.formal.tool.<id>` holds the description of a known formal tool (shown in its info dialog); an unknown tool shows the gateway's own text.
 * `settings.formal.toolSummary.<id>` is the short summary under a known tool's switch; without it the description is the summary.
 */
val SettingsStrings: Map<String, Pair<String, String>> = mapOf(
    "settings.section.title" to ("Security and verification" to "보안과 검증"),
    "settings.checks.title" to ("Checks" to "검사"),
    "settings.on" to ("On" to "켜짐"),
    "settings.off" to ("Off" to "꺼짐"),
    "settings.info" to ("About {name}" to "{name} 설명"),
    "settings.close" to ("Close" to "닫기"),
    "settings.saving" to ("Saving…" to "저장 중…"),
    "settings.retry" to ("Try again" to "다시 시도"),

    "settings.language.title" to ("Language" to "언어"),
    "settings.language.summary" to ("The language of the gateway's web screen and this app." to "게이트웨이 웹 화면과 이 앱의 언어입니다."),
    "settings.language.detail" to (
        "The web screen and the app use one language setting on the gateway. When you change it, every connected screen changes to that language." to
            "웹 화면과 앱은 게이트웨이의 언어 설정 하나를 함께 씁니다. 언어를 바꾸면 연결된 모든 화면이 그 언어로 바뀝니다."
        ),
    "settings.language.en" to ("English" to "English"),
    "settings.language.ko" to ("한국어" to "한국어"),

    "settings.font.title" to ("Font" to "폰트"),
    "settings.font.summary" to ("The font of the gateway's web screen and this app." to "게이트웨이 웹 화면과 이 앱의 폰트입니다."),
    "settings.font.detail" to (
        "The web screen and the app use one font setting on the gateway. Tap a font to see a sample. When you use a font, every " +
            "connected screen changes to it. A letter that the font does not have shows in another font. Code keeps its own font." to
            "웹 화면과 앱은 게이트웨이의 폰트 설정 하나를 함께 씁니다. 폰트를 누르면 견본이 보입니다. 폰트를 적용하면 연결된 모든 화면이 " +
            "그 폰트로 바뀝니다. 폰트에 없는 글자는 다른 폰트로 보입니다. 코드는 코드용 폰트를 그대로 씁니다."
        ),
    "settings.font.default" to ("Pretendard (default)" to "Pretendard (기본)"),
    "settings.font.sample" to (
        "The quick brown fox jumps over the lazy dog. 다람쥐 헌 쳇바퀴에 타고파. 0123456789" to
            "다람쥐 헌 쳇바퀴에 타고파. The quick brown fox jumps over the lazy dog. 0123456789"
        ),
    "settings.font.use" to ("Use this font" to "이 폰트 쓰기"),
    "settings.font.loading" to ("Loading the font…" to "폰트를 불러오는 중…"),
    "settings.font.failed" to ("Could not show this font." to "이 폰트를 표시하지 못했습니다."),
    "settings.font.web" to ("Add and delete fonts in the web settings on the computer." to "폰트 추가와 삭제는 컴퓨터의 웹 설정에서 합니다."),

    "settings.engineCheck.title" to ("Message check before the engine" to "엔진으로 가는 메시지 검사"),
    "settings.engineCheck.summary" to (
        "Holds a message with a private value until you send or drop it." to
            "개인 값이 든 메시지는 보내거나 버릴 때까지 엔진에 보내지 않습니다."
        ),
    "settings.engineCheck.detail" to (
        "The gateway checks every message you send before the engine gets it. It holds a message that contains a private value, " +
            "such as a home folder path, a key, a token or an account. The held message shows in the chat and in the inbox with the " +
            "values found, and you choose to send it as it is or to drop it. When this check is off, every message goes to the " +
            "engine without a check." to
            "게이트웨이는 보내는 모든 메시지를 엔진에 전달하기 전에 검사합니다. 홈 폴더 경로, 키, 토큰, 계정 같은 개인 값이 든 메시지는 " +
            "보류합니다. 보류한 메시지는 찾은 값과 함께 채팅과 확인함에 보이고, 그대로 보낼지 버릴지 고를 수 있습니다. 이 검사를 끄면 " +
            "모든 메시지를 검사 없이 엔진에 보냅니다."
        ),

    "settings.outputCheck.title" to ("Output check" to "결과물 검사"),
    "settings.outputCheck.summary" to (
        "Before a gateway session runs git commit or git push, the files are scanned for private values (git only)." to
            "게이트웨이 세션이 git commit·push를 하기 전에 파일에 개인 값이 있는지 검사합니다(git만)."
        ),
    "settings.outputCheck.detail" to (
        "When this check is on, every git commit and git push that a gateway main or work session runs is scanned first with " +
            "`zigmini scan`. A commit checks the files it records. A push checks the files that each pushed commit changes. " +
            "A finding, or a check that cannot finish, stops the command and asks you in the inbox. The scan looks for values " +
            "that could help someone reach your computer, servers or accounts. Only git is checked, not npm publish or the git " +
            "commands you type in your own terminal. The engine's own memory store (the agent memory notes, by default in " +
            "~/.omo/memory) is left out of the commit and push check. Risk: if that store later gets a remote, its push sends " +
            "values out without a check. The agent rules also tell new sessions to scan a repository before they " +
            "merge. When this check is off, git commands pass without a scan, `zigmini scan` ends without a scan (exit code 4), " +
            "and new sessions do not get that rule. Sessions that already run keep the rules they started with." to
            "이 검사를 켜면 게이트웨이 main·작업 세션이 하는 git commit과 git push를 먼저 `zigmini scan`으로 검사합니다. " +
            "commit은 그 커밋에 들어가는 파일을, push는 올라가는 커밋마다 바뀐 파일을 검사합니다. 발견이 있거나 " +
            "검사를 끝내지 못하면 명령을 멈추고 확인함에서 물어봅니다. 검사는 컴퓨터, 서버, 계정에 접근하는 데 쓰일 수 있는 " +
            "값을 찾습니다. npm 발행과 사용자가 터미널에서 직접 치는 git은 검사하지 않습니다. 엔진의 기억 저장소(에이전트 " +
            "기억 노트, 기본 위치 ~/.omo/memory)는 commit·push 검사에서 뺍니다. 위험: 나중에 기억 저장소에 원격을 붙이면 " +
            "그 push는 검사 없이 값을 내보낼 수 있습니다. 에이전트 규칙도 새 " +
            "세션에 머지하기 전에 저장소를 검사하라고 알립니다. 이 검사를 끄면 git 명령은 검사 없이 통과하고, " +
            "`zigmini scan`은 검사하지 않고 끝나며(종료 코드 4), 새 세션에는 그 규칙을 넣지 않습니다. " +
            "이미 실행 중인 세션은 시작할 때 받은 규칙을 그대로 씁니다."
        ),

    "settings.formal.title" to ("Formal verification" to "형식 검증"),
    "settings.formal.install" to ("Install" to "설치"),
    "settings.formal.installFailed" to ("Could not start installing {name}. {detail}" to "{name} 설치를 시작하지 못했습니다. {detail}"),
    "settings.formal.toolFailed" to ("Failure reason: {error}" to "실패 원인: {error}"),
    "settings.formal.toolTitle" to ("{label} · {status}" to "{label} · {status}"),
    "settings.formal.status.off" to ("Off" to "꺼짐"),
    "settings.formal.status.not_installed" to ("Not installed" to "설치 안 됨"),
    "settings.formal.status.installing" to ("Installing…" to "설치 중…"),
    "settings.formal.status.installed" to ("Installed" to "설치됨"),
    "settings.formal.status.failed" to ("Install failed" to "설치 실패"),
    "settings.formal.tool.tla-tlc" to (
        "Checks every execution order of concurrent designs, such as a session replacement. The Install button installs Homebrew openjdk@21 and tla2tools.jar 1.7.4." to
            "동시 실행 설계(세션 교체 등)의 모든 실행 순서를 검사합니다. 설치 버튼을 누르면 Homebrew openjdk@21과 tla2tools.jar 1.7.4를 설치합니다."
        ),

    "settings.formal.toolSummary.tla-tlc" to (
        "Checks every execution order of concurrent designs." to
            "동시 실행 설계의 모든 실행 순서를 검사합니다."
        ),

    "settings.error.forbidden" to (
        "The gateway lets only the web settings on the computer change this setting." to
            "이 설정은 컴퓨터의 웹 설정에서만 바꿀 수 있습니다."
        ),
    "settings.error.busy" to (
        "A tool is still installing. Try again when the install ends." to
            "도구를 설치하는 중입니다. 설치가 끝난 뒤 다시 시도하세요."
        ),
    "settings.error.read" to ("Could not read the settings. {detail}" to "설정을 불러오지 못했습니다. {detail}"),
    "settings.error.save" to ("Could not save {name}. {detail}" to "{name} 설정을 저장하지 못했습니다. {detail}"),
)
