package dev.zigmini.core.strings

/**
 * The app's model accounts screen and the notice of its row on the More page (app ui/AccountsSettings.kt, ui/More.kt):
 * key to (English, Korean). `accounts.error.<code>` explains a gateway refusal or a failed sign-in by its code
 * (gateway src/accounts/api.ts and service.ts). The three phone limits of plan web-onboarding-login D6 are such codes, so
 * each limit has one text, shown as a help line before the user tries and as the reason when the gateway refuses.
 * `accounts.login.help.<provider id>` is the step list of a provider the phone can sign in to.
 */
val AccountsStrings: Map<String, Pair<String, String>> = mapOf(
    "accounts.title" to ("Model accounts" to "모델 계정"),
    "accounts.refresh" to ("Read again" to "다시 읽기"),
    "accounts.loading" to ("Reading the accounts…" to "계정을 읽는 중…"),
    "accounts.offline" to (
        "The gateway is not connected. You can sign in when the connection is back." to
            "게이트웨이에 연결되어 있지 않습니다. 다시 연결되면 로그인할 수 있습니다."
        ),
    "accounts.unsupported" to (
        "The engine on this gateway cannot sign in from the app. Sign in on the computer." to
            "이 게이트웨이의 엔진은 앱에서 로그인할 수 없습니다. 컴퓨터에서 로그인하세요."
        ),
    "accounts.help.manage" to ("Change the order or remove an API key on the computer" to "순서 바꾸기와 API 키 제거는 컴퓨터에서 합니다"),
    "accounts.help.pin" to (
        "The engine uses a pinned account first. Unpin it to let the engine choose again." to
            "고정한 계정을 엔진이 먼저 씁니다. 고정을 풀면 엔진이 다시 고릅니다."
        ),

    "accounts.notice.signIn" to ("Sign in to a model account" to "모델 계정에 로그인하세요"),
    "accounts.notice.attention" to ("Sign in again: {names}" to "다시 로그인 필요: {names}"),

    "accounts.state.ok" to ("Signed in" to "로그인됨"),
    "accounts.state.attention" to ("Needs sign-in" to "다시 로그인 필요"),
    "accounts.state.none" to ("Not signed in" to "로그인 안 됨"),
    "accounts.signIn" to ("Sign in" to "로그인"),
    "accounts.signInAgain" to ("Sign in again" to "다시 로그인"),
    "accounts.addAccount" to ("Add account" to "계정 추가"),
    "accounts.account" to ("Account {number}" to "계정 {number}"),
    "accounts.pin" to ("Pin" to "고정"),
    "accounts.unpin" to ("Unpin" to "고정 해제"),
    "accounts.pinned" to ("Pinned" to "고정됨"),
    // The web's own texts (web/i18n/accounts.js): the button says what a press costs.
    "accounts.test" to ("Test (uses one short request)" to "시험 (짧은 요청 1회 사용)"),
    "accounts.test.running" to ("Testing…" to "시험하는 중…"),
    "accounts.test.result" to ("Test of {name}: {outcome}" to "{name} 시험 결과: {outcome}"),
    // The web's own texts too: the same question before the same removal.
    "accounts.remove" to ("Remove" to "제거"),
    "accounts.remove.shared" to (
        "This removes the sign-in from the engine's agent folder. OMO in the terminal that uses the same folder loses it too." to
            "엔진 에이전트 폴더에서 이 로그인을 지웁니다. 같은 폴더를 쓰는 터미널의 OMO에서도 사라집니다."
        ),
    "accounts.remove.last" to (
        "This is the last usable account. zigmini cannot answer until you sign in again." to
            "쓸 수 있는 마지막 계정입니다. 다시 로그인할 때까지 zigmini가 답하지 못합니다."
        ),
    "accounts.keep" to ("Keep" to "그대로 두기"),
    // The web's own texts too: a ChatGPT account on the Free or Go plan.
    "accounts.oneMore.note" to (
        "On the ChatGPT Free and Go plans, GPT answers only after you sign in once more. Press the button below and sign in to the same ChatGPT account. " +
            "You can see how much you have left in the ChatGPT settings, under Usage." to
            "ChatGPT 무료와 Go 요금제에서는 한 번 더 로그인해야 GPT가 답합니다. 아래 버튼을 누르고 같은 ChatGPT 계정으로 로그인하세요. " +
            "남은 사용량은 ChatGPT 설정의 사용량에서 볼 수 있습니다."
        ),
    "accounts.oneMore.button" to ("Sign in once more" to "한 번 더 로그인"),
    "accounts.removed" to ("{name} was removed." to "{name} 계정을 제거했습니다."),

    "accounts.other" to ("Other providers ({count})" to "다른 제공자 ({count})"),
    "accounts.other.hint" to ("API keys and other sign-in methods" to "API 키와 다른 로그인 방식"),
    "accounts.other.keys" to ("API keys" to "API 키"),
    "accounts.other.signIn" to ("Other sign-in methods" to "다른 로그인 방식"),
    "accounts.key.saved" to ("Key saved, ends in {hint}" to "키 저장됨, 끝자리 {hint}"),
    "accounts.key.savedNoHint" to ("Key saved" to "키 저장됨"),
    "accounts.key.none" to ("No key" to "키 없음"),
    "accounts.key.enter" to ("Enter key" to "키 입력"),
    "accounts.key.replace" to ("Replace key" to "키 바꾸기"),
    "accounts.key.field" to ("API key" to "API 키"),
    "accounts.key.save" to ("Save key" to "키 저장"),
    "accounts.key.cancel" to ("Cancel" to "취소"),
    "accounts.key.justSaved" to ("The gateway saved the key." to "게이트웨이가 키를 저장했습니다."),

    "accounts.login.starting" to ("Starting the sign-in…" to "로그인을 시작하는 중…"),
    "accounts.login.openPage" to ("Open the sign-in page" to "로그인 페이지 열기"),
    "accounts.login.field" to ("Paste here" to "여기에 붙여 넣기"),
    "accounts.login.submit" to ("Send" to "보내기"),
    "accounts.login.cancel" to ("Cancel sign-in" to "로그인 취소"),
    "accounts.login.done" to ("Signed in." to "로그인했습니다."),
    "accounts.login.help.anthropic-subscription" to (
        "1. Open the sign-in page and sign in.\n2. The page shows a code. Copy it.\n3. Come back and paste the code below." to
            "1. 로그인 페이지를 열어 로그인합니다.\n2. 페이지에 코드가 나옵니다. 복사합니다.\n3. 이 화면으로 돌아와 아래에 붙여 넣습니다."
        ),
    "accounts.login.help.chatgpt-subscription" to (
        "1. Open the sign-in page and sign in.\n2. The browser stops on an address that does not load. Copy that address.\n" +
            "3. Come back and paste the address below." to
            "1. 로그인 페이지를 열어 로그인합니다.\n2. 브라우저가 열리지 않는 주소에서 멈춥니다. 그 주소를 복사합니다.\n" +
            "3. 이 화면으로 돌아와 아래에 붙여 넣습니다."
        ),
    "accounts.login.help.other" to (
        "Open the sign-in page and sign in. Then come back to this screen." to
            "로그인 페이지를 열어 로그인한 뒤 이 화면으로 돌아옵니다."
        ),

    "accounts.error.key_needs_secure_link" to (
        "API keys are accepted from a phone over Tailscale or your own domain. With Home Wi-Fi only, enter the key on the computer." to
            "API 키는 폰이 Tailscale이나 자기 도메인으로 연결했을 때만 받습니다. 집 Wi-Fi만을 쓰면 컴퓨터에서 입력하세요."
        ),
    "accounts.error.mac_only_method" to ("This method works only on the computer" to "이 방식은 컴퓨터에서 해야 합니다"),
    "accounts.error.device_code_unsupported" to ("Device code sign-in is planned" to "기기 코드 로그인은 지원할 예정입니다"),
    "accounts.error.login_in_progress" to (
        "Another sign-in is running on the computer or on another phone. Finish or cancel it first." to
            "컴퓨터나 다른 폰에서 로그인이 진행 중입니다. 그 로그인을 먼저 끝내거나 취소하세요."
        ),
    "accounts.error.accounts_busy" to (
        "The gateway is busy with maintenance or an update. Try again in a moment." to
            "게이트웨이가 점검이나 업데이트 중입니다. 잠시 후 다시 시도하세요."
        ),
    "accounts.error.key_rejected" to ("The provider did not accept this key." to "제공자가 이 키를 받아들이지 않았습니다."),
    "accounts.error.test_unsupported" to ("This account can't be tested." to "이 계정은 시험할 수 없습니다."),
    "accounts.error.prompt_gone" to (
        "This step is not waiting for an answer any more. Start the sign-in again." to
            "이 단계는 더 이상 답을 기다리지 않습니다. 로그인을 다시 시작하세요."
        ),
    "accounts.error.deadline" to (
        "The sign-in took too long and the gateway stopped it. Start it again." to
            "로그인이 너무 오래 걸려 게이트웨이가 멈췄습니다. 다시 시작하세요."
        ),
    "accounts.error.unsafe_url" to (
        "The sign-in page was not an https address, so the sign-in was stopped." to
            "로그인 페이지가 https 주소가 아니어서 로그인을 멈췄습니다."
        ),
    "accounts.error.login_failed" to ("The sign-in did not finish. {detail}" to "로그인을 끝내지 못했습니다. {detail}"),
    "accounts.error.engine_error" to ("The engine could not do this. {detail}" to "엔진이 요청을 처리하지 못했습니다. {detail}"),
    "accounts.error.engine_disconnected" to (
        "The engine connection was lost during the sign-in. Start it again." to
            "로그인 중에 엔진 연결이 끊겼습니다. 다시 시작하세요."
        ),
    "accounts.error.gateway_restarted" to (
        "The gateway restarted during the sign-in. Start it again." to
            "로그인 중에 게이트웨이가 다시 시작됐습니다. 다시 시작하세요."
        ),
    "accounts.error.other" to ("This did not work ({code}). Try again." to "처리하지 못했습니다 ({code}). 다시 시도하세요."),

    "accounts.failed.read" to ("Could not read the accounts. {detail}" to "계정을 읽지 못했습니다. {detail}"),
    "accounts.failed.browser" to ("No browser could open the sign-in page." to "로그인 페이지를 열 브라우저가 없습니다."),
)
