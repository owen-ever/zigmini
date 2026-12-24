// The strings of the "Model accounts" settings section and the setup steps of /setup (web onboarding
// todo 7; web/accounts.js, web/onboarding.js and the parts of web/index.html and web/app.js that name
// these keys). One row per key, [key, English, Korean], so the two languages can never drift apart.
// The engine's own sign-in prompts are shown as the engine writes them (English); the accounts.helper.* rows explain them
// for the two primary providers only.

const STRINGS = [
	// The settings section
	["accounts.title", "Model accounts", "모델 계정"],
	["accounts.intro", "Sign in so zigmini can answer. Accounts are stored in the engine's agent folder on this Mac.", "zigmini가 답하려면 모델 계정에 로그인해야 합니다. 계정은 이 맥의 엔진 에이전트 폴더에 저장됩니다."],
	["accounts.loading", "Reading the accounts…", "계정을 읽는 중…"],
	["accounts.retry", "Retry", "다시 시도"],
	["accounts.details", "Details", "자세히"],
	["accounts.summary.ready", "A model account is ready.", "쓸 수 있는 모델 계정이 있습니다."],
	["accounts.summary.attention", "An account needs a new sign-in. Press Sign in again on it.", "다시 로그인해야 하는 계정이 있습니다. 그 계정의 다시 로그인을 누르세요."],
	["accounts.summary.none", "No model account yet. Sign in to Claude or ChatGPT, or pick another provider under Other providers.", "아직 모델 계정이 없습니다. Claude나 ChatGPT에 로그인하거나, 기타 제공자에서 다른 제공자를 고르세요."],
	["accounts.other", "Other providers ({count})", "기타 제공자 ({count})"],
	["accounts.state.ok", "Signed in", "로그인됨"],
	["accounts.state.needs_attention", "Needs a new sign-in", "다시 로그인 필요"],
	["accounts.state.none", "Not signed in", "로그인 안 됨"],
	["accounts.signIn", "Sign in", "로그인"],
	["accounts.addAccount", "Add an account", "계정 추가"],
	["accounts.terminalOnly", "Terminal only (planned)", "터미널 전용 (지원 예정)"],
	["accounts.terminalOnly.tip", "This sign-in shows a device code, and the gateway can't show that code yet. Press the button to see how to sign in with the terminal.",
		"이 로그인은 기기 코드를 보여 주는데, 게이트웨이는 아직 그 코드를 보여 주지 못합니다. 버튼을 누르면 터미널로 로그인하는 방법이 나옵니다."],
	// Bug 758: the help under a terminal-only sign-in; the gateway gives the command, since setup installs no global omo
	["accounts.terminal.steps", "Open the Terminal app on this Mac, paste the command below and press Return. When the screen opens, type /login and choose the account. If it shows a code, enter that code in your browser.",
		"이 맥에서 터미널 앱을 열고, 아래 명령을 붙여 넣은 뒤 Return 키를 누르세요. 화면이 열리면 /login을 입력하고 로그인할 계정을 고르세요. 화면에 코드가 나오면 브라우저에 넣으세요."],
	["accounts.terminal.copy", "Copy the command", "명령 복사"],
	["accounts.terminal.copied", "Copied. Paste it into the Terminal app.", "복사했습니다. 터미널 앱에 붙여 넣으세요."],
	["accounts.terminal.copyFailed", "Could not copy. Select the command and copy it yourself.", "복사하지 못했습니다. 명령을 직접 선택해 복사하세요."],
	["accounts.terminal.key", "You can also use this account without the terminal: press Enter API key. An API key can be billed separately from a subscription.",
		"터미널 없이 API 키로도 쓸 수 있습니다. API 키 입력을 누르세요. API 키 요금은 구독과 따로 나올 수 있습니다."],
	// API keys
	["accounts.key.enter", "Enter API key", "API 키 입력"],
	["accounts.key.replace", "Replace key", "키 바꾸기"],
	["accounts.key.remove", "Remove key", "키 제거"],
	["accounts.key.label", "API key for {name}", "{name} API 키"],
	["accounts.key.save", "Verify and save", "확인하고 저장"],
	["accounts.key.cancel", "Cancel", "취소"],
	["accounts.key.saved", "Saved. The key ends in {hint}.", "저장했습니다. 키 끝자리는 {hint}입니다."],
	["accounts.key.hint", "key ending in {hint}", "끝자리 {hint} 키"],
	["accounts.key.removed", "The key was removed.", "키를 제거했습니다."],
	// One account of a provider
	["accounts.account.pinned", "Pinned", "고정됨"],
	["accounts.account.needsSignIn", "Needs a new sign-in", "다시 로그인 필요"],
	["accounts.account.blocked", "Blocked ({reason})", "차단됨 ({reason})"],
	["accounts.account.unused", "Not used", "쓰지 않음"],
	["accounts.account.env", "From an environment variable (read-only)", "환경 변수에서 옴 (읽기 전용)"],
	["accounts.relogin", "Sign in again", "다시 로그인"],
	["accounts.test", "Test (uses one short request)", "시험 (짧은 요청 1회 사용)"],
	["accounts.test.result", "Test of {name}: {outcome}", "{name} 시험 결과: {outcome}"],
	["accounts.pin", "Pin", "고정"],
	["accounts.unpin", "Unpin", "고정 해제"],
	["accounts.up", "Move up", "위로"],
	["accounts.down", "Move down", "아래로"],
	["accounts.remove", "Remove", "제거"],
	["accounts.remove.shared", "This removes the sign-in from the engine's agent folder. OMO in the terminal that uses the same folder loses it too.",
		"엔진 에이전트 폴더에서 이 로그인을 지웁니다. 같은 폴더를 쓰는 터미널의 OMO에서도 사라집니다."],
	["accounts.remove.last", "This is the last usable account. zigmini cannot answer until you sign in again.", "쓸 수 있는 마지막 계정입니다. 다시 로그인할 때까지 zigmini가 답하지 못합니다."],
	["accounts.remove.confirm", "Remove", "제거"],
	["accounts.keep", "Keep", "그대로 두기"],
	["accounts.removed", "{name} was removed.", "{name} 계정을 제거했습니다."],
	// A running sign-in
	["accounts.login.starting", "Starting the sign-in…", "로그인을 시작하는 중…"],
	["accounts.login.url", "Open the address below and sign in. This page follows along.", "아래 주소를 열어 로그인하세요. 이 화면이 진행 상황을 따라갑니다."],
	["accounts.login.prompt", "The sign-in asks:", "로그인 과정에서 묻습니다:"],
	// Bug 620: a Claude Browser login, with the engine's code prompt folded under accounts.login.spare
	["accounts.login.browser", "Open the address below and approve. That finishes the sign-in, and this page moves on by itself.",
		"아래 주소를 눌러 승인하면 끝납니다. 이 화면은 저절로 넘어갑니다."],
	["accounts.login.spare", "Spare field, only if the approval does not finish", "승인이 끝나지 않을 때만 쓰는 예비 칸"],
	["accounts.login.done", "Signed in.", "로그인했습니다."],
	["accounts.login.failed.unsafe_url", "The sign-in was stopped: its address was not an https address.", "로그인을 멈췄습니다. 로그인 주소가 https 주소가 아니었습니다."],
	["accounts.login.failed.deadline", "The sign-in took longer than 15 minutes and was stopped. Start it again.", "로그인이 15분을 넘겨 멈췄습니다. 다시 시작하세요."],
	["accounts.login.failed.cancelled", "The sign-in was cancelled.", "로그인을 취소했습니다."],
	["accounts.login.failed.login_failed", "The sign-in failed.", "로그인에 실패했습니다."],
	["accounts.login.failed.engine_error", "The engine could not run the sign-in.", "엔진이 로그인을 진행하지 못했습니다."],
	["accounts.login.failed.other", "The sign-in failed ({code}).", "로그인에 실패했습니다 ({code})."],
	["accounts.login.interrupted", "The sign-in was interrupted because the gateway or the engine restarted. Start it again.", "게이트웨이나 엔진이 다시 시작되어 로그인이 중단됐습니다. 다시 시작하세요."],
	["accounts.login.cancel", "Cancel sign-in", "로그인 취소"],
	["accounts.login.submit", "Submit", "보내기"],
	["accounts.login.unsupportedPrompt", "This page cannot answer this kind of question. Cancel, then sign in in the terminal.", "이 화면에서는 이런 질문에 답할 수 없습니다. 취소한 뒤 터미널에서 로그인하세요."],
	// Helper lines under the engine's prompts, for Claude and ChatGPT only
	["accounts.helper.claude.select", "Browser login finishes in this Mac's browser. Copy code login shows a code on the Claude page, which you paste here.",
		"Browser login은 이 맥의 브라우저에서 끝납니다. Copy code login은 Claude 페이지에 나오는 코드를 여기에 붙여 넣는 방식입니다."],
	["accounts.helper.claude.paste", "Sign in on the Claude page, then paste the code it shows.", "Claude 페이지에서 로그인한 뒤 화면에 나온 코드를 붙여 넣으세요."],
	["accounts.helper.claude.name", "Type a name for the new account, or leave it empty to take the suggested name.", "새 계정의 이름을 입력하세요. 비워 두면 제안된 이름을 씁니다."],
	["accounts.helper.chatgpt.select", "Continue with ChatGPT signs in through the browser. Device code login only works in the terminal for now.",
		"Continue with ChatGPT를 고르면 브라우저에서 로그인합니다. Device code login은 지금은 터미널에서만 됩니다."],
	["accounts.helper.chatgpt.paste", "Sign in on the ChatGPT page. If this page does not move on by itself, paste the address the browser ends on.",
		"ChatGPT 페이지에서 로그인하세요. 이 화면이 저절로 넘어가지 않으면 브라우저가 마지막에 연 주소를 붙여 넣으세요."],
	// Refusals and failures
	["accounts.error.network", "Could not reach the gateway.", "게이트웨이에 연결하지 못했습니다."],
	["accounts.error.http", "The gateway refused the request (HTTP {status}).", "게이트웨이가 요청을 거절했습니다 (HTTP {status})."],
	["accounts.error.accounts_busy", "Accounts cannot be read or changed while the gateway updates or is under maintenance. Try again in a moment.",
		"게이트웨이가 업데이트나 점검 중일 때는 계정을 읽거나 바꿀 수 없습니다. 잠시 뒤 다시 시도하세요."],
	["accounts.error.login_in_progress", "Another screen is signing in right now. Finish or cancel that sign-in first.", "다른 화면에서 로그인을 진행하고 있습니다. 그 로그인을 끝내거나 취소한 뒤 하세요."],
	["accounts.error.prompt_gone", "This step has already ended.", "이 단계는 이미 끝났습니다."],
	["accounts.error.invalid_answer", "The sign-in did not accept this answer.", "로그인 과정이 이 답을 받지 않았습니다."],
	["accounts.error.key_rejected", "The provider rejected this key. Check it and enter it again.", "제공자가 이 키를 거절했습니다. 키를 확인한 뒤 다시 입력하세요."],
	["accounts.error.test_unsupported", "Only Claude accounts can be tested.", "Claude 계정만 시험할 수 있습니다."],
	["accounts.error.engine_not_ready", "The engine is not ready yet. Try again in a moment.", "엔진이 아직 준비되지 않았습니다. 잠시 뒤 다시 시도하세요."],
	["accounts.error.engine_error", "The engine reported an error: {message}", "엔진이 오류를 알렸습니다: {message}"],
	// A page opened through a remote address, and an engine without the sign-in commands
	["accounts.frontHost", "Sign in on the Mac or in the phone app", "맥이나 폰 앱에서 로그인하세요"],
	["accounts.frontHost.tip", "This page is open through a remote address. Sign-in, keys and account changes are accepted only in the gateway web page on the Mac itself (http://127.0.0.1) or in the phone app, so that nothing on the way can read them.",
		"이 화면은 원격 주소로 열려 있습니다. 로그인, 키 입력, 계정 변경은 맥 자체의 게이트웨이 웹 화면(http://127.0.0.1)이나 폰 앱에서만 받습니다. 중간 경로에서 읽히지 않게 하기 위해서입니다."],
	["accounts.unsupported", "The installed engine cannot sign in from this page.", "설치된 엔진은 이 화면에서 로그인할 수 없습니다."],
	["accounts.unsupported.hint", "Update zigmini to get an engine that can. Until then, you can sign in with the terminal.",
		"zigmini를 업데이트하면 이 화면에서 로그인할 수 있는 엔진이 설치됩니다. 그때까지는 터미널로 로그인할 수 있습니다."],
	// A chat line that a new sign-in fixes
	["accounts.chat.relogin", "Sign in again", "다시 로그인"],
	// The setup steps of /setup
	["setup.title", "Set up zigmini", "zigmini 설정"],
	["setup.count", "Step {n} of {total}", "{total}단계 중 {n}단계"],
	["setup.back", "Back", "이전"],
	["setup.next", "Next", "다음"],
	["setup.skip", "Skip for now", "지금은 건너뛰기"],
	["setup.finish", "Start chatting", "대화 시작"],
	["setup.intro.accounts", "First, sign in to a model account. zigmini answers with it. You can add or change accounts later in Settings.",
		"먼저 모델 계정에 로그인하세요. zigmini는 그 계정으로 답합니다. 계정은 나중에 설정에서 더하거나 바꿀 수 있습니다."],
	["setup.intro.phone", "Optional: use zigmini from your phone. Choose how the phone connects, install the app with the download QR code, then scan the enrollment QR code in the app.",
		"선택 사항입니다. 폰에서 zigmini를 쓰려면 폰이 접속할 방법을 고르고, 내려받기 QR로 앱을 설치한 뒤, 앱에서 등록 QR을 찍으세요."],
	["setup.intro.done", "Setup is finished.", "설정을 마쳤습니다."],
	["setup.done.title", "Done", "완료"],
	["setup.done.ready", "zigmini is ready. Press Start chatting.", "zigmini를 쓸 준비가 됐습니다. 대화 시작을 누르세요."],
	["setup.done.skipped", "No model account is signed in yet, so zigmini cannot answer. Sign in to one in Settings > Model accounts.",
		"아직 로그인한 모델 계정이 없어서 zigmini가 답하지 못합니다. 설정 > 모델 계정에서 로그인하세요."],
	["setup.done.note", "Everything here can be changed later in Settings.", "여기서 정한 것은 모두 나중에 설정에서 바꿀 수 있습니다."],
];

const en = {};
const ko = {};
for (const [key, english, korean] of STRINGS) {
	en[key] = english;
	ko[key] = korean;
}

export default { en, ko };
