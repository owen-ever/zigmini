package dev.zigmini.core.strings

/**
 * The app's security and verification settings and the language choice (app ui/SecuritySettings.kt): key to (English, Korean).
 * `settings.formal.tool.<id>` holds the description of a known formal tool (shown in its info dialog); an unknown tool shows the gateway's own text.
 * `settings.formal.toolSummary.<id>` is the short summary under a known tool's switch; without it the description is the summary.
 */
val SettingsStrings: Map<String, Pair<String, String>> = mapOf(
    "settings.section.title" to ("Security and verification" to "보안과 검증"),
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
        "Agents scan their work for private values before a merge." to
            "에이전트가 머지하기 전에 결과물에 개인 값이 있는지 검사합니다."
        ),
    "settings.outputCheck.detail" to (
        "When this check is on, `zigmini scan` runs, and the agent rules tell new sessions to scan a repository before they merge. " +
            "The scan looks for values that could help someone reach your Mac, servers or accounts. When this check is off, " +
            "`zigmini scan` ends without a scan (exit code 4), and new sessions do not get that rule. Sessions that already run " +
            "keep the rules they started with." to
            "이 검사를 켜면 `zigmini scan`이 실행되고, 에이전트 규칙이 새 세션에 머지하기 전에 저장소를 검사하라고 알립니다. 검사는 맥, " +
            "서버, 계정에 접근하는 데 쓰일 수 있는 값을 찾습니다. 이 검사를 끄면 `zigmini scan`은 검사하지 않고 끝나며(종료 코드 4), " +
            "새 세션에는 그 규칙을 넣지 않습니다. 이미 실행 중인 세션은 시작할 때 받은 규칙을 그대로 씁니다."
        ),

    "settings.formal.title" to ("Formal verification" to "형식 검증"),
    "settings.formal.summary" to (
        "Checks concurrent designs with the tools turned on below." to
            "아래에서 켠 도구로 동시 실행 설계를 검사합니다."
        ),
    "settings.formal.detail" to (
        "Formal verification checks a design model in every possible order of events. When you turn it on, the gateway installs " +
            "each tool that is turned on below: it installs packages with Homebrew and downloads pinned files with a size and SHA-256 " +
            "check. If Homebrew is not installed, this switch stays off. If a tool cannot be installed, the switch of that tool " +
            "turns off and the reason shows in its details." to
            "형식 검증은 설계 모델을 가능한 모든 실행 순서로 검사합니다. 이 스위치를 켜면 게이트웨이가 아래에서 켠 도구를 설치합니다. " +
            "패키지는 Homebrew로 설치하고, 고정된 파일은 크기와 SHA-256을 확인하며 내려받습니다. Homebrew가 없으면 이 스위치는 꺼진 " +
            "상태로 남습니다. 도구를 설치하지 못하면 그 도구의 스위치가 꺼지고, 실패 원인은 도구 설명에 나옵니다."
        ),
    "settings.formal.installing" to ("Installing tools…" to "도구를 설치하는 중…"),
    "settings.formal.toolFailed" to ("Failure reason: {error}" to "실패 원인: {error}"),
    "settings.formal.toolTitle" to ("{label} · {status}" to "{label} · {status}"),
    "settings.formal.status.off" to ("Off" to "꺼짐"),
    "settings.formal.status.not_installed" to ("Not installed" to "설치 안 됨"),
    "settings.formal.status.installing" to ("Installing…" to "설치 중…"),
    "settings.formal.status.installed" to ("Installed" to "설치됨"),
    "settings.formal.status.failed" to ("Install failed" to "설치 실패"),
    "settings.formal.tool.tla-tlc" to (
        "Checks every execution order of concurrent designs, such as a session replacement. Installs Homebrew openjdk@21 and tla2tools.jar 1.7.4." to
            "동시 실행 설계(세션 교체 등)의 모든 실행 순서를 검사합니다. Homebrew openjdk@21과 tla2tools.jar 1.7.4를 설치합니다."
        ),

    "settings.formal.toolSummary.tla-tlc" to (
        "Checks every execution order of concurrent designs." to
            "동시 실행 설계의 모든 실행 순서를 검사합니다."
        ),

    "settings.error.forbidden" to (
        "The gateway lets only the web settings on the Mac change this setting." to
            "이 설정은 맥의 웹 설정에서만 바꿀 수 있습니다."
        ),
    "settings.error.busy" to (
        "A tool is still installing. Try again when the install ends." to
            "도구를 설치하는 중입니다. 설치가 끝난 뒤 다시 시도하세요."
        ),
    "settings.error.read" to ("Could not read the settings. {detail}" to "설정을 불러오지 못했습니다. {detail}"),
    "settings.error.save" to ("Could not save {name}. {detail}" to "{name} 설정을 저장하지 못했습니다. {detail}"),
)
