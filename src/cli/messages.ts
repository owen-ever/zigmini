import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Env, LEGACY_HOME } from "../runtime/paths.ts";

export type Language = "en" | "ko";
/** One plain en/ko line in <install home>/language; independent of service config.env. */
export const LANGUAGE_FILE = "language";
export const LANGUAGE_QUESTION = "Language / 언어 [1] English [2] 한국어: ";

const BASE_MESSAGES = {
	help: { en: "zigmini - personal AI agent gateway\n\nNew installation: run `zigmini setup` for permission consent, engine installation, configuration and startup.\n\nUsage: zigmini <command> [options]\n\nCommands:\n  security import-baseline [--from <file>] [--dry-run]  Import baseline terms through the running gateway; report counts only\n  setup                       Set up the install home, engine, configuration and launchd services\n  start                       Register and start the gateway and bridge with launchd\n  stop [--uninstall]          Stop services; --uninstall also removes this package's launchd plists\n  restart [gateway|bridge]    Restart services\n  status                      Show launchd, health and permission consent status\n  doctor [--json] [--fix]     Check the installation; --fix restarts only unhealthy launchd agents\n  rules [check]               List common rule items (number, id, first line); check: how rules.md items replace them\n  pair [--apk]                Show a one-use phone enrollment QR, or an APK download QR (--apk); valid for 10 minutes\n  rotate-main [--restart] [--wait <seconds>] [--foreground] [--force]\n                              Replace the main conversation's engine session after its turn ends (default wait: 900s).\n                              Runs detached by default; results: <home>/logs/rotate-main.log.\n                              --restart restarts the gateway first; --foreground runs in this terminal.\n  consent                     Show and record full-access permission consent; stop on refusal\n  update [version] [--force]  Install a version (default: latest), back up the DB and restart; roll back on failure.\n                              --force allows active turns; the gateway must be running.\n  migrate [--from <old home>] [--checkout <repository>] [--accept-license] [--dry-run]\n                              Copy a Docker installation (~/" + LEGACY_HOME + "); keep the old directory unchanged.\n  migrate-run [--from <old home>] [--checkout <repository>] [--access ... --domain ...] [--dry-run]\n                              Wait for idle, stop, back up, migrate, set up and check; restore the old run on failure.\n\nSetup options:\n  --lang <en|ko>              Language (saved in <home>/language)\n  --non-interactive           Do not ask setup questions\n  --accept-license            Accept the engine license\n  --agent-dir <path>          Dedicated agent directory instead of shared ~/.omo/agent\n  --access <tailscale|lan|domain>, --domain <https://address>\n                              Choose external access\n  --engine-only               Run only the pinned engine installation step\n  --no-open                   Print the setup page address without opening a browser\n  --detach                    End this command once the setup page is open; setup goes on in the browser\n\nOptions:\n  --version, -v               Print the installed zigmini version\n  --help, -h                  Print this help\n", ko: "zigmini - 개인 AI 에이전트 게이트웨이\n\n처음 설치했으면 먼저 `zigmini setup`을 실행하세요. setup이 권한 동의, 엔진 설치, 설정, 시작을 합니다.\n\n사용법: zigmini <명령> [옵션]\n\n명령:\n  security import-baseline [--from <파일>] [--dry-run]  실행 중인 게이트웨이로 기준 용어를 가져오고 건수만 출력합니다\n  setup                       설치합니다: 홈 폴더, 엔진, 설정, launchd 등록과 시작\n  start                       게이트웨이와 브리지를 launchd에 등록하고 시작합니다\n  stop                        게이트웨이와 브리지를 멈춥니다\n  stop --uninstall            멈추고 이 패키지의 launchd plist를 모두 지웁니다\n  restart [gateway|bridge]    다시 시작합니다\n  status                      launchd 상태, health, 권한 동의 상태를 보여 줍니다\n  doctor [--json] [--fix]     전체 상태를 점검합니다(--fix: 이상 있는 launchd 에이전트만 다시 띄움)\n  rules [check]               공통 규칙 항목(번호, ID, 첫 줄)을 보여 줍니다(check: rules.md 항목의 대체 상태 점검)\n  pair                        폰 등록 QR(유효 10분, 한 번 사용)을 터미널에 그립니다. 게이트웨이가 실행 중이어야 합니다\n  pair --apk                  앱(APK) 내려받기 QR(유효 10분)을 터미널에 그립니다\n  rotate-main [--restart] [--wait <초>] [--foreground] [--force]\n                              main 대화를 새 엔진 세션으로 교체합니다. main 차례가 끝나길 기다린 뒤 보냅니다(기본 900초).\n                              기본은 분리 실행이고 결과는 <홈>/logs/rotate-main.log에 남깁니다\n                              (--restart: 먼저 게이트웨이를 멈추고 다시 켭니다. --foreground: 이 터미널에서 실행)\n  consent                     풀 액세스 권한 안내를 보이고 동의를 기록합니다(거부하면 멈춤)\n  update [버전] [--force]      새 버전으로 업데이트합니다(비우면 latest). DB 백업 뒤 설치·재시작하고, 실패하면 자동으로 되돌립니다\n                              (--force: 진행 중인 턴이 있어도 합니다. 게이트웨이가 실행 중이어야 합니다)\n  migrate [--from <옛 홈>] [--checkout <저장소>] [--accept-license] [--dry-run]\n                              Docker 설치(~/" + LEGACY_HOME + ")를 복사해 옮깁니다. 옛 폴더는 바꾸지 않습니다\n  migrate-run [--from <옛 홈>] [--checkout <저장소>] [--access ... --domain ...] [--dry-run]\n                              유휴 대기 → 옛 실행 정지 → 백업 → migrate → setup → 확인, 실패하면 옛 실행으로 되돌립니다\n\nsetup 옵션:\n  --lang <en|ko>              Language / 언어 (saved in <home>/language)\n  --non-interactive           묻지 않습니다\n  --accept-license            엔진 라이선스에 동의합니다\n  --agent-dir <경로>          공유 ~/.omo/agent 대신 쓸 전용 에이전트 폴더\n  --access <tailscale|lan|domain>, --domain <https://주소>\n                              외부 접속 선택\n  --engine-only               엔진 설치 단계만 실행합니다\n  --no-open                   브라우저를 열지 않고 설치 화면 주소만 보여 줍니다\n  --detach                    설치 화면을 열면 이 명령은 끝납니다. 설치는 브라우저에서 이어집니다\n\n옵션:\n  --version, -v   설치된 zigmini 버전을 출력합니다\n  --help, -h      이 도움말을 출력합니다\n" },
	permissionNotice: { en: "zigmini permission notice (notice version 1)\n\n1. The zigmini gateway runs the OMO agent with the full-access permission preset.\n2. The full-access preset allows every permission on every target. The agent does not ask for approval for each tool call.\n3. The agent has file read, write and edit tools, and a shell command (bash) tool.\n4. Shell commands run with this macOS account's permissions, without a sandbox or isolation.\n5. The agent uses the network for model API calls, web search (web_search) and web fetching (webfetch).\n6. The agent uses model accounts logged in through auth.json in the agent directory and consumes their usage allowance.\n7. The default agent directory is ~/.omo/agent. Other OMO instances using that directory share its login information (auth.json) and settings (settings.json).\n8. The gateway and bridge run as this macOS user's LaunchAgents. launchd restarts them after an error exit.\n9. Requests from enrolled phone apps run with the same full-access permissions.\n10. If you do not agree, zigmini installs nothing and does not start the gateway or bridge.", ko: "zigmini 권한 안내 (안내문 버전 1)\n\n1. zigmini 게이트웨이는 OMO 에이전트를 권한 프리셋 full-access로 실행합니다.\n2. full-access 프리셋은 모든 권한, 모든 대상에 '허용' 규칙 하나만 둡니다. 그래서 에이전트는 도구를 쓸 때마다 사용자 승인을 받지 않습니다.\n3. 에이전트에는 파일 읽기(read), 쓰기(write), 고치기(edit) 도구와 셸 명령(bash) 도구가 있습니다.\n4. 셸 명령은 샌드박스 없이 이 macOS 사용자 계정의 권한으로 실행됩니다. 격리는 없습니다.\n5. 에이전트는 네트워크를 씁니다: 모델 API 호출, 웹 검색(web_search), 웹 가져오기(webfetch).\n6. 에이전트는 에이전트 폴더의 auth.json에 로그인한 모델 계정을 쓰고, 그 계정의 사용량을 소비합니다.\n7. 기본 에이전트 폴더는 ~/.omo/agent입니다. 같은 폴더를 쓰는 다른 OMO와 로그인 정보(auth.json)와 설정(settings.json)을 같이 씁니다.\n8. 게이트웨이와 브리지는 이 macOS 사용자의 LaunchAgent로 실행되고, 오류로 끝나면 launchd가 다시 시작합니다.\n9. 등록한 폰 앱이 보낸 요청도 같은 full-access 권한으로 실행됩니다.\n10. 동의하지 않으면 zigmini는 아무것도 설치하지 않고, 게이트웨이와 브리지는 시작하지 않습니다." },
	// Improvement 700: the Windows notice is its own text, so the Mac notice above and every Mac consent stay as they are.
	permissionNoticeWindows: { en: "zigmini permission notice (Windows, notice version 1)\n\n1. The zigmini gateway runs the OMO agent with the full-access permission preset.\n2. The full-access preset allows every permission on every target. The agent does not ask for approval for each tool call.\n3. The agent has file read, write and edit tools, and a shell command (bash) tool.\n4. Shell commands run with this Windows account's permissions, without a sandbox or isolation. The agent can read, change and delete all files of this Windows account (desktop, documents and pictures included).\n5. The agent uses the network for model API calls, web search (web_search) and web fetching (webfetch).\n6. The agent uses model accounts logged in through auth.json in the agent directory and consumes their usage allowance.\n7. The default agent directory is .omo\\agent in your user folder. Other OMO instances using that directory share its login information (auth.json) and settings (settings.json).\n8. The gateway and bridge run as programs of this Windows account. They start when you sign in to Windows, and they start again after an error.\n9. Requests from enrolled phone apps run with the same full-access permissions.\n10. If you do not agree, zigmini installs nothing and does not start the gateway or bridge.", ko: "zigmini 권한 안내 (윈도우, 안내문 버전 1)\n\n1. zigmini 게이트웨이는 OMO 에이전트를 권한 프리셋 full-access로 실행합니다.\n2. full-access 프리셋은 모든 권한, 모든 대상에 '허용' 규칙 하나만 둡니다. 그래서 에이전트는 도구를 쓸 때마다 사용자 승인을 받지 않습니다.\n3. 에이전트에는 파일 읽기(read), 쓰기(write), 고치기(edit) 도구와 셸 명령(bash) 도구가 있습니다.\n4. 셸 명령은 샌드박스 없이 이 윈도우 계정의 권한으로 실행됩니다. 격리는 없습니다. 에이전트는 이 윈도우 계정의 모든 파일(바탕 화면, 문서, 사진 포함)을 읽고, 고치고, 지울 수 있습니다.\n5. 에이전트는 네트워크를 씁니다: 모델 API 호출, 웹 검색(web_search), 웹 가져오기(webfetch).\n6. 에이전트는 에이전트 폴더의 auth.json에 로그인한 모델 계정을 쓰고, 그 계정의 사용량을 소비합니다.\n7. 기본 에이전트 폴더는 사용자 폴더의 .omo\\agent입니다. 같은 폴더를 쓰는 다른 OMO와 로그인 정보(auth.json)와 설정(settings.json)을 같이 씁니다.\n8. 게이트웨이와 브리지는 이 윈도우 계정의 프로그램으로 실행됩니다. 윈도우에 로그인하면 자동으로 켜지고, 오류로 끝나면 다시 켜집니다.\n9. 등록한 폰 앱이 보낸 요청도 같은 full-access 권한으로 실행됩니다.\n10. 동의하지 않으면 zigmini는 아무것도 설치하지 않고, 게이트웨이와 브리지는 시작하지 않습니다." },
	consentGateWindows: { en: "Permission consent is missing (notice version {version}). In a Windows terminal, run `zigmini setup` (it opens the setup page in the browser) or `zigmini consent`", ko: "권한 동의가 없습니다(안내문 버전 {version}). Windows 터미널에서 `zigmini setup`(브라우저 설치 화면이 열립니다) 또는 `zigmini consent`를 실행하세요" },
	registeredElsewhere: { en: "Nothing was changed: another install registered the launchd service {label}.\n  Registered plist: {path}\n  If the service belongs to this install, wait about a minute and it is put back. If it stays like this, run `launchctl bootout gui/{uid}/{label}` and then `zigmini start`.", ko: "아무것도 바꾸지 않았습니다. launchd 서비스 {label} 등록은 다른 설치의 것입니다.\n  등록된 plist: {path}\n  이 설치의 서비스라면 1분쯤 기다리세요. 스스로 되돌아옵니다. 그대로면 `launchctl bootout gui/{uid}/{label}`을 실행한 뒤 `zigmini start`를 실행하세요." },
	unknownOption: { en: "Unknown option: {flag}", ko: "알 수 없는 옵션: {flag}" },
	missingValue: { en: "{flag} requires a value", ko: "{flag} 에 값이 필요합니다" },
	badValue: { en: "{flag} cannot contain a newline or NUL", ko: "{flag} 값에 줄바꿈이나 NUL 문자를 쓸 수 없습니다" },
	notionRemoved: { en: "--notion-token-file was removed because zigmini no longer connects to Notion. Nothing was changed. Run setup again without it.", ko: "zigmini가 더 이상 Notion에 연결하지 않아 --notion-token-file 옵션을 없앴습니다. 아무것도 바꾸지 않았습니다. 이 옵션 없이 setup을 다시 실행하세요." },
	badLanguage: { en: "--lang must be en or ko", ko: "--lang 은 en 또는 ko입니다" },
	chooseLanguage: { en: "Choose 1 (English) or 2 (한국어).\n", ko: "1(English) 또는 2(한국어)를 고르세요.\n" },
	badAccess: { en: "--access must be one of {choices}", ko: "--access 는 {choices} 중 하나입니다" },
	domainTogether: { en: "Use --domain with --access domain", ko: "--domain 은 --access domain 과 함께 씁니다" },
	domainRequired: { en: "--access domain requires --domain <https://address>", ko: "--access domain 에는 --domain <https://주소> 가 필요합니다" },
	platform: { en: "zigmini requires an Apple Silicon (arm64) Mac. (This device: {platform} {arch})", ko: "zigmini는 Apple Silicon(arm64) 맥에서만 동작합니다. (이 기기: {platform} {arch})" },
	platformWindows: { en: "zigmini on Windows supports Windows 10 (22H2) and Windows 11 on x64 PCs. (This device: {platform} {arch})", ko: "윈도우용 zigmini는 x64 PC의 Windows 10 (22H2)과 Windows 11을 지원합니다. (이 기기: {platform} {arch})" },
	bunVersion: { en: "zigmini requires Bun {min} or newer. (Current: {version}) Run `bun upgrade`.", ko: "zigmini에는 Bun {min} 이상이 필요합니다. (지금: {version}) `bun upgrade`로 올리세요." },
	shortcutMade: { en: "Zigmini is on your desktop now. Open it there whenever you want to use zigmini.\n", ko: "바탕화면에 Zigmini 바로 가기를 만들었습니다. 쓸 때마다 여기서 여세요.\n" },
	shortcutFailed: { en: "Could not put Zigmini on the desktop: {error}\n", ko: "바탕화면에 Zigmini 바로 가기를 만들지 못했습니다: {error}\n" },
	shortcutRemoved: { en: "Removed Zigmini from the desktop.\n", ko: "바탕화면의 Zigmini 바로 가기를 지웠습니다.\n" },
	gitDownloading: { en: "Downloading Git, because this computer has none that works. zigmini keeps it in its own folder.\n", ko: "이 컴퓨터에 쓸 수 있는 Git이 없어 내려받는 중입니다. zigmini가 자기 폴더에 둡니다.\n" },
	gitLater: { en: "Git could not be downloaded ({error}). Everything else is installed, but the agent can't save its memory without Git. Start the setup again later, and it adds Git.\n", ko: "Git을 내려받지 못했습니다({error}). 나머지는 모두 설치했지만, Git이 없으면 에이전트가 기억을 저장하지 못합니다. 나중에 설치를 다시 시작하면 Git을 넣습니다.\n" },
	loginHint: { en: "Run `{command}` in a terminal and type `/login`.", ko: "모델 계정에 로그인하세요: 터미널에서 `{command}`를 실행한 뒤 `/login`을 입력합니다." },
	loginBlock: { en: "\n========================================\n{hint}\n========================================\n\n", ko: "\n========================================\n{hint}\n========================================\n\n" },
	engineLicense: { en: "Type y to accept the engine license: ", ko: "엔진 라이선스에 동의하면 y를 입력하세요: " },
	engineDownloading: { en: "Downloading and preparing the engine. This can take a minute.\n", ko: "엔진을 내려받고 준비하는 중입니다. 1분쯤 걸릴 수 있습니다.\n" },
	engineChecking: { en: "Checking that the engine runs. The first time this can take a few minutes, because Windows scans the new files.\n", ko: "엔진이 실행되는지 확인하는 중입니다. 처음에는 윈도우가 새 파일을 검사하므로 몇 분 걸릴 수 있습니다.\n" },
	engineDone: { en: "Engine: {target} installed and smoke-tested.\n", ko: "엔진: {target} 설치와 기본 동작 확인을 마쳤습니다.\n" },
	engineDeclined: { en: "Installation stopped because the engine license was not accepted. Non-interactive setup requires --accept-license.\n", ko: "엔진 라이선스에 동의하지 않아 설치를 멈췄습니다. 비대화 설치는 --accept-license 가 필요합니다.\n" },
	engineFailed: { en: "Engine installation failed: {error}\n", ko: "엔진 설치 실패: {error}\n" },
	engineLicenseMissing: { en: "There is no record that you accepted the engine license. Run `zigmini setup`, read the license and accept it", ko: "엔진 라이선스에 동의한 기록이 없습니다. `zigmini setup`을 실행해 라이선스를 읽고 동의하세요" },
	// The update helper of 4.0.1-beta and older shows this one (bug 983). It has gone back to the old version by then, where no command knows the new text.
	engineLicenseChanged: { en: "The text of the engine license has changed, and you couldn't be asked to accept it here. If this happened during an update, look in the release notes for the version to install first: https://github.com/owen-ever/zigmini/releases. Otherwise run `zigmini setup --engine-only`, read the new text and accept it", ko: "엔진 라이선스의 내용이 바뀌었는데 여기서는 동의를 물을 수 없습니다. 업데이트하다가 이 말이 나왔으면 먼저 설치할 버전을 배포 노트에서 확인하세요: https://github.com/owen-ever/zigmini/releases. 업데이트가 아니면 `zigmini setup --engine-only`를 실행해 새 내용을 읽고 동의하세요" },
	engineLicenseRenewed: { en: "The text of the engine license has changed since you accepted it.\n", ko: "동의하신 뒤에 엔진 라이선스의 내용이 바뀌었습니다.\n" },
	engineLicenseByFlag: { en: "You ran setup with --accept-license, so your acceptance of this license is recorded.\n", ko: "--accept-license를 붙여 실행했으므로 이 라이선스에 동의한 것으로 기록합니다.\n" },
	engineInUse: { en: "The engine's files are damaged and have to be replaced, but the engine is running. Nothing was changed. When no work is running, run `zigmini stop`, then this command again, then `zigmini start`. `zigmini stop` cuts off work that is running", ko: "엔진 파일이 깨져 있어 새로 깔아야 하는데, 지금 그 엔진이 실행 중입니다. 아무것도 바꾸지 않았습니다. 실행 중인 작업이 없을 때 `zigmini stop`을 실행하고, 이 명령을 다시 실행한 다음, `zigmini start`를 실행하세요. `zigmini stop`은 실행 중인 작업을 끊습니다" },
	engineNotRenewed: { en: "Some of the engine's files are damaged and have to be downloaded again, but that failed. The engine that was here was not changed. Check the internet connection and run the same command again. Cause: {error}", ko: "깨진 엔진 파일이 있어 새로 내려받아야 하는데 받지 못했습니다. 있던 엔진은 바꾸지 않았습니다. 인터넷 연결을 확인하고 같은 명령을 다시 실행하세요. 까닭: {error}" },
	engineStopped: { en: "Stopped before the engine was installed. The engine that was here was not changed. Run the same command again to install it.\n", ko: "엔진을 다 설치하기 전에 멈췄습니다. 있던 엔진은 바꾸지 않았습니다. 설치하려면 같은 명령을 다시 실행하세요.\n" },
	engineForeign: { en: "The folder {path} holds an engine that was made from another package, so it was not changed. When no work is running, run `zigmini stop`, move that folder somewhere else, run this command again, and then run `zigmini start`. `zigmini stop` cuts off work that is running", ko: "{path} 폴더에 다른 꾸러미로 만든 엔진이 있어 바꾸지 않았습니다. 실행 중인 작업이 없을 때 `zigmini stop`을 실행하고, 그 폴더를 다른 곳으로 옮긴 뒤, 이 명령을 다시 실행한 다음, `zigmini start`를 실행하세요. `zigmini stop`은 실행 중인 작업을 끊습니다" },
	engineSummary: { en: "Sustainable Use License 1.0: personal, non-commercial or internal business use; free non-commercial distribution. Modified by zigmini. Full text: {path}", ko: "Sustainable Use License 1.0: 개인·비상업 또는 내부 업무용 사용, 무료 비상업 배포. zigmini 수정본입니다. 전문: {path}" },
	accessSaved: { en: "External access: {choice} {url} (change with --access)\n", ko: "외부 접속: {choice} {url} (바꾸려면 --access)\n" },
	accessFailed: { en: "Cannot configure external access.\n{error}\n", ko: "외부 접속을 정하지 못했습니다.\n{error}\n" },
	accessDone: { en: "External access: {choice} {url} (app port {port}; phone QR codes use this address)\n", ko: "외부 접속: {choice} {url} (앱 포트 {port}, 폰 등록 QR이 이 주소를 씁니다)\n" },
	domainOk: { en: "External access checked: {url}/api/enroll/ping responded correctly\n", ko: "외부 접속 확인: {url}/api/enroll/ping 응답 정상\n" },
	domainWarning: { en: "Warning: cannot reach the gateway at {url} ({detail}). The installation was kept.\n{guide}\n", ko: "경고: {url} 에서 게이트웨이에 닿지 못했습니다({detail}). 설치는 그대로 두었습니다.\n{guide}\n" },
	home: { en: "Install home: {path}\n", ko: "홈 폴더: {path}\n" },
	rules: { en: "Install rules file: {path} (empty)\n", ko: "이 설치의 규칙 파일: {path} (비어 있음)\n" },
	agent: { en: "Agent directory: {path}{kind}\n", ko: "에이전트 폴더: {path}{kind}\n" },
	dedicated: { en: " (dedicated)", ko: " (전용)" },
	shared: { en: " (shared)", ko: " (공유)" },
	providers: { en: "Model accounts: logged in ({count} providers)\n", ko: "모델 계정: 로그인됨(제공자 {count}개)\n" },
	voice: { en: "Voice: {state} (change in web or app settings)\n", ko: "음성: {state} (웹·앱 설정에서 바꿉니다)\n" },
	off: { en: "off", ko: "꺼짐" }, on: { en: "on", ko: "켜짐" },
	startFailed: { en: "Service start failed. Check `zigmini status` and logs in {path}.\n", ko: "서비스 시작에 실패했습니다. `zigmini status`와 로그 폴더 {path}를 확인하세요.\n" },
	setupDone: { en: "Setup complete.\n  Web: http://127.0.0.1:{port}\n  Status: zigmini status\n  Stop: zigmini stop\n", ko: "설치를 마쳤습니다.\n  웹: http://127.0.0.1:{port}\n  상태 확인: zigmini status\n  멈추기: zigmini stop\n" },
	setupAccessGuidance: { en: "To use the phone app, first configure external access: `zigmini setup --access <tailscale|lan|domain>`.", ko: "폰 앱을 쓰려면 먼저 외부 접속을 고르세요: `zigmini setup --access <tailscale|lan|domain>`." },
	webQrGuide: { en: "Open http://127.0.0.1:{port} and choose '설정' (Settings). Press '생성' (Create) under '앱 내려받기' (Download the app) and scan the QR to get the app. Then press '생성' (Create) under '기기 등록' (Device enrollment) and scan that QR in the app.\n", ko: "http://127.0.0.1:{port} 웹 화면에서 '설정'을 여세요. '앱 내려받기'에서 '생성'을 누르고 QR을 스캔해 앱을 받으세요. 그다음 '기기 등록'에서 '생성'을 누르고 앱에서 그 QR을 스캔하세요.\n" },
	accessGuidance: { en: "To use the phone app, first run `zigmini setup --access <tailscale|lan|domain>`, then `zigmini pair --apk` and `zigmini pair`.", ko: "폰 앱을 쓰려면 먼저 `zigmini setup --access <tailscale|lan|domain>`, 그 뒤 `zigmini pair --apk`, `zigmini pair`를 실행하세요." },
	setupLogin: { en: "Sign in to a model account in the gateway web page: {url}", ko: "모델 계정은 게이트웨이 웹 화면에서 로그인하세요: {url}" },
	pageOpen: { en: "Finish setup in the browser page: {url}\nYou can close this window. Setup goes on in the browser. To stop setup, press Ctrl+C in this window.\n", ko: "브라우저 설치 화면에서 설치를 마치세요: {url}\n이 창은 닫아도 됩니다. 설치는 브라우저에서 이어집니다. 설치를 멈추려면 이 창에서 Ctrl+C를 누르세요.\n" },
	setupLost: { en: "Setup ended without a result. Start it again, and it goes on where it stopped.\n", ko: "설치가 결과 없이 끝났습니다. 다시 시작하면 멈춘 곳부터 이어집니다.\n" },
	pageRemoteWindows: { en: "To open it from another computer, forward the port first: ssh -L {port}:127.0.0.1:{port} <this PC>, then open the address there. To set up without a browser: zigmini setup --non-interactive --accept-license (type 동의 when it asks).\n", ko: "다른 컴퓨터에서 열려면 먼저 포트를 넘기세요: ssh -L {port}:127.0.0.1:{port} <이 PC>. 그다음 그 컴퓨터에서 주소를 엽니다. 브라우저 없이 설치하려면: zigmini setup --non-interactive --accept-license (물으면 동의를 입력합니다).\n" },
	pageRemote: { en: "To open it from another computer, forward the port first: ssh -L {port}:127.0.0.1:{port} <this Mac>, then open the address there. To set up without a browser: zigmini setup --non-interactive --accept-license (type 동의 when it asks).\n", ko: "다른 컴퓨터에서 열려면 먼저 포트를 넘기세요: ssh -L {port}:127.0.0.1:{port} <이 맥>. 그다음 그 컴퓨터에서 주소를 엽니다. 브라우저 없이 설치하려면: zigmini setup --non-interactive --accept-license (물으면 동의를 입력합니다).\n" },
	pageBusy: { en: "Another zigmini setup is already running (pid {pid}). Finish or stop it first.\n", ko: "다른 zigmini setup이 이미 실행 중입니다(pid {pid}). 그 설치를 마치거나 멈춘 뒤 다시 하세요.\n" },
	pageStopped: { en: "Setup stopped (done before the stop: {steps}). Run `zigmini setup` again to continue.\n", ko: "설치를 멈췄습니다(멈추기 전에 마친 단계: {steps}). 이어서 하려면 `zigmini setup`을 다시 실행하세요.\n" },
	pageLicenseDeclined: { en: "Setup stopped because the engine license was not accepted.\n", ko: "엔진 라이선스에 동의하지 않아 설치를 멈췄습니다.\n" },
	setupPage: { en: "Opening the gateway setup page: {url}\n", ko: "게이트웨이 설정 화면을 엽니다: {url}\n" },
	stepConsent: { en: "permission consent", ko: "권한 동의" },
	stepLicense: { en: "engine license", ko: "엔진 라이선스" },
	stepEngine: { en: "engine install", ko: "엔진 설치" },
	stepNone: { en: "none", ko: "없음" },
	accountsMissing: { en: "No model account is signed in. Sign in on the gateway web page {url}. Terminal alternative: {hint}", ko: "로그인한 모델 계정이 없습니다. 게이트웨이 웹 화면 {url} 에서 로그인하세요. 터미널 대안: {hint}" },
	domainUrl: { en: "Your domain is not a URL: {text}", ko: "자기 도메인 주소가 URL이 아닙니다: {text}" },
	domainTls: { en: "Your domain must use https://. TLS is required to protect app credentials in transit.", ko: "자기 도메인은 https:// 주소만 받습니다. 앱의 인증 값이 평문으로 지나가지 않도록 TLS가 필요합니다." },
	domainFormat: { en: "Use https://<domain>[:port] without a path, query, fragment or user information.", ko: "자기 도메인은 https://<도메인>[:포트] 형식만 받습니다(경로, ?, #, 사용자 정보 없이)." },
	tailscaleJson: { en: "Cannot read the output of tailscale status --json.", ko: "tailscale status --json 출력을 읽지 못했습니다." },
	tailscaleState: { en: "Tailscale is not connected (state: {state}). Log in and connect in the Tailscale app.", ko: "Tailscale이 연결되어 있지 않습니다(상태: {state}). Tailscale 앱에서 로그인하고 연결하세요." },
	tailscaleHost: { en: "Cannot find this Mac's MagicDNS name or 100.x address in Tailscale.", ko: "Tailscale에서 이 맥의 MagicDNS 이름과 100.x 주소를 찾지 못했습니다." },
	tailscaleFailed: { en: "tailscale status failed with exit code {code}. Check that the Tailscale app is running.", ko: "tailscale status 가 종료 코드 {code}로 실패했습니다. Tailscale 앱이 실행 중인지 확인하세요." },
	tailscaleGuide: { en: "Tailscale is not installed on this Mac. Follow these steps, then retry the command.\n  1. Mac: install Tailscale from https://tailscale.com/download/mac and log in.\n  2. Phone: install Tailscale from the Play Store and log in with the same account.\n  3. Enable MagicDNS in the Tailscale admin console to use device names.", ko: "Tailscale이 이 맥에 없습니다. 아래 순서로 설치한 뒤 같은 명령을 다시 실행하세요.\n  1. 맥: https://tailscale.com/download/mac 에서 Tailscale을 설치하고 로그인합니다.\n  2. 폰: Play 스토어에서 Tailscale을 설치하고 맥과 같은 계정으로 로그인합니다.\n  3. Tailscale 관리 화면에서 MagicDNS를 켭니다(주소가 기기 이름으로 나옵니다)." },
	lanMissing: { en: "Cannot find a private IP (10.x, 172.16-31.x, 192.168.x) on the default-route network. Connect to your home Wi-Fi and retry.", ko: "기본 경로 네트워크의 사설 IP(10.x, 172.16-31.x, 192.168.x)를 찾지 못했습니다. 집 Wi-Fi에 연결한 뒤 다시 실행하세요." },
	proxyIntro: { en: "Check that the reverse proxy forwards this address to this Mac's app port. Caddy example (one Caddyfile block; Caddy obtains the certificate):", ko: "리버스 프록시가 아래 주소를 이 맥의 앱 포트로 넘기는지 확인하세요. Caddy 예시(Caddyfile 한 블록, 인증서는 Caddy가 받습니다):" },
	tailscaleHostWindows: { en: "Cannot find this PC's MagicDNS name or 100.x address in Tailscale.", ko: "Tailscale에서 이 PC의 MagicDNS 이름과 100.x 주소를 찾지 못했습니다." },
	tailscaleGuideWindows: { en: "Tailscale is not installed on this PC. Follow these steps, then try again.\n  1. PC: install Tailscale from https://tailscale.com/download/windows and log in.\n  2. Phone: install Tailscale from the Play Store and log in with the same account.\n  3. Enable MagicDNS in the Tailscale admin console to use device names.", ko: "이 PC에 Tailscale이 없습니다. 아래 순서로 설치한 뒤 다시 시도하세요.\n  1. PC: https://tailscale.com/download/windows 에서 Tailscale을 설치하고 로그인합니다.\n  2. 폰: Play 스토어에서 Tailscale을 설치하고 PC와 같은 계정으로 로그인합니다.\n  3. 주소를 기기 이름으로 쓰려면 Tailscale 관리 화면에서 MagicDNS를 켭니다." },
	proxyIntroWindows: { en: "Check that the reverse proxy forwards this address to this PC's app port. Caddy example (one Caddyfile block; Caddy obtains the certificate):", ko: "리버스 프록시가 아래 주소를 이 PC의 앱 포트로 넘기는지 확인하세요. Caddy 예시(Caddyfile 한 블록, 인증서는 Caddy가 받습니다):" },
	firewallAsk: { en: "The Windows firewall is on, so your phone needs one firewall rule for zigmini (TCP port {port}, {networks}). Windows asks once for an administrator's approval. If the administrator account has no password, leave the field empty and choose Yes. If you choose No, your phone can't connect. You can ask again later. If you don't see the approval window, check the taskbar.", ko: "윈도우 방화벽이 켜져 있어서, 폰이 연결하려면 zigmini용 규칙 하나가 필요합니다(TCP 포트 {port}, {networks}). 윈도우가 관리자 허가를 한 번 묻습니다. 관리자 계정에 비밀번호가 없으면 칸을 비워 두고 '예'를 누르세요. '아니요'를 누르면 폰이 연결하지 못합니다. 나중에 다시 물을 수 있습니다. 허가 창이 안 보이면 작업 표시줄을 확인하세요." },
	firewallNetworks: { en: "private and domain networks only", ko: "개인·도메인 네트워크만" },
	firewallNetworksPublic: { en: "private and domain networks, and public ones because you allowed them", ko: "개인·도메인 네트워크, 그리고 허용해 두신 공용 네트워크" },
	firewallWaiting: { en: "Waiting for your answer. To stop waiting, press Ctrl+C.", ko: "답하실 때까지 기다립니다. 그만 기다리려면 Ctrl+C를 누르세요." },
	firewallAsking: { en: "Windows is asking for an administrator's approval. Choose Yes in that window, and your phone can connect. If the administrator account has no password, leave the field empty. If you don't see the window, check the taskbar.", ko: "윈도우가 관리자 허가를 묻고 있습니다. 그 창에서 '예'를 누르면 폰이 연결할 수 있습니다. 관리자 계정에 비밀번호가 없으면 칸을 비워 두세요. 창이 안 보이면 작업 표시줄을 확인하세요." },
	firewallSwitching: { en: "Windows is asking for an administrator's approval. Nothing changes until you choose Yes in that window. If the administrator account has no password, leave the field empty. If you don't see the window, check the taskbar.", ko: "윈도우가 관리자 허가를 묻고 있습니다. 그 창에서 '예'를 눌러야 바뀝니다. 관리자 계정에 비밀번호가 없으면 칸을 비워 두세요. 창이 안 보이면 작업 표시줄을 확인하세요." },
	firewallNeeded: { en: "Your phone can't connect yet. The Windows firewall is on, so zigmini needs an administrator's approval (TCP port {port}). Choose Ask again to open the approval window.", ko: "아직 폰이 연결하지 못합니다. 윈도우 방화벽이 켜져 있어서 관리자 허가가 필요합니다(TCP 포트 {port}). '다시 묻기'를 누르면 허가 창이 뜹니다." },
	firewallNextStart: { en: "The Windows firewall is on, but it has no rule for zigmini (TCP port {port}). The app port is on now. After the next restart of the gateway it stays off, and your phone can't connect. Choose Ask again to open the approval window.", ko: "윈도우 방화벽이 켜져 있는데 zigmini용 규칙이 없습니다(TCP 포트 {port}). 앱 포트는 지금 켜져 있습니다. 그러나 게이트웨이가 다시 시작하면 꺼지고, 폰이 연결하지 못합니다. '다시 묻기'를 누르면 허가 창이 뜹니다." },
	firewallPublic: { en: "Your phone can't connect over a network that Windows treats as public. If this is your home network, open Network & internet in the Windows settings and set it to Private. If it's the network of a café or a hotel, turn on Allow phones on public networks {where}.", ko: "윈도우가 '공용'으로 정한 네트워크에서는 폰이 연결하지 못합니다. 집 네트워크이면 윈도우 설정의 '네트워크 및 인터넷'에서 '개인'으로 바꾸세요. 카페나 호텔의 네트워크이면 {where} '공용 네트워크에서도 폰 접속 허용'을 켜세요." },
	publicSwitchBelow: { en: "below", ko: "아래의" },
	publicSwitchInSettings: { en: "under External access in the web settings", ko: "웹 설정의 '외부 접속'에서" },
	publicNeedsHomeWifi: { en: "This is for Home Wi-Fi only, whose connection the gateway encrypts. Choose that method first.", ko: "이 허용은 '집 Wi-Fi만'에서만 켤 수 있습니다. 게이트웨이가 그 연결을 암호화하기 때문입니다. 먼저 그 방식을 고르세요." },
	publicFirewallOff: { en: "The Windows firewall is off, so this switch changes nothing right now. If your antivirus program has a firewall of its own, allow the port of the phone there.", ko: "윈도우 방화벽이 꺼져 있어서 지금은 이 스위치로 달라지는 것이 없습니다. 백신 프로그램의 방화벽을 쓰면 그 프로그램에서 폰이 쓰는 포트를 허용하세요." },
	publicUnread: { en: "Windows didn't say what its firewall rules are, so this can't be changed now. Open the settings again in a moment.", ko: "윈도우가 방화벽 규칙을 알려 주지 않아서 지금은 바꿀 수 없습니다. 잠시 뒤 설정을 다시 여세요." },
	firewallUnused: { en: "The Windows firewall still lets other devices in on a port that your phone used before (TCP port {unused}). The method you chose doesn't need it. If another program uses that port, other devices on your network can reach that program, so it's better to close it.", ko: "폰이 전에 쓰던 포트가 윈도우 방화벽에서 아직 열려 있습니다(TCP 포트 {unused}). 지금 고른 방식에는 필요하지 않습니다. 다른 프로그램이 이 포트를 쓰면 같은 네트워크의 다른 기기가 그 프로그램에 접속할 수 있습니다. 그래서 닫는 것이 좋습니다." },
	firewallUnusedOff: { en: "The Windows firewall is off right now. Even when you turn it on, it lets other devices in on a port that your phone used before (TCP port {unused}). The method you chose doesn't need it. If another program uses that port, other devices on your network can reach that program, so it's better to close it.", ko: "윈도우 방화벽이 지금은 꺼져 있습니다. 켜도 폰이 전에 쓰던 포트는 열려 있습니다(TCP 포트 {unused}). 지금 고른 방식에는 필요하지 않습니다. 다른 프로그램이 이 포트를 쓰면 같은 네트워크의 다른 기기가 그 프로그램에 접속할 수 있습니다. 그래서 닫는 것이 좋습니다." },
	firewallUnusedClose: { en: "Choose Close the port, and Windows asks for an administrator's approval. After a Yes, only the port your phone uses now stays open (TCP port {port}).", ko: "'포트 닫기'를 누르면 윈도우가 관리자 허가를 묻습니다. '예'를 누르면 폰이 지금 쓰는 포트만 열어 둡니다(TCP 포트 {port})." },
	firewallUnusedTogether: { en: "When an administrator allows the port your phone uses now (TCP port {port}), this one is closed, too.", ko: "폰이 지금 쓰는 포트(TCP 포트 {port})를 허가하면 이 포트도 함께 닫힙니다." },
	firewallAdded: { en: "Windows now lets your phone connect (TCP port {port}).", ko: "이제 폰이 연결할 수 있습니다(TCP 포트 {port})." },
	firewallSkipped: { en: "Windows did not get an administrator's approval, so your phone can't connect. To ask again, run `zigmini pair` in a Windows terminal, or choose Ask again under External access in the web settings.", ko: "관리자 허가를 받지 못해서 폰이 연결하지 못합니다. 다시 물으려면 윈도우 터미널에서 `zigmini pair`를 실행하거나, 웹 설정의 '외부 접속'에서 '다시 묻기'를 누르세요." },
	firewallPortSlow: { en: "The app port did not open within {seconds} seconds. Check with `zigmini doctor`, then run `zigmini pair` again.", ko: "{seconds}초 안에 앱 포트가 열리지 않았습니다. `zigmini doctor`로 확인한 뒤 `zigmini pair`를 다시 실행하세요." },
	proxyEnd: { en: "Forward router port 443 to the proxy host. After changing the settings, run `zigmini doctor` again.", ko: "공유기에서 443 포트를 프록시가 있는 기기로 넘겨야 합니다. 설정을 바꾼 뒤 `zigmini doctor`로 다시 확인합니다." },
	pingBody: { en: "the response is not from a zigmini gateway", ko: "응답이 zigmini 게이트웨이의 것이 아님" },
	accessLabel: { en: "External access", ko: "외부 접속" },
	accessOff: { en: "not selected (app port off)", ko: "고르지 않음(앱 포트 꺼짐)" },
	accessRead: { en: "Cannot read {file}. Select access again with `zigmini setup --access ...`", ko: "{file}를 읽지 못했습니다. `zigmini setup --access ...`로 다시 고르세요" },
	accessCheck: { en: "{choice} {url} check failed: {detail}", ko: "{choice} {url} 확인 실패: {detail}" },
	appRestartFailed: { en: "The choice and the app port are saved, but the gateway could not restart itself: {detail}. The app port turns on at the next gateway start.", ko: "선택과 앱 포트는 저장했지만 게이트웨이가 스스로 다시 시작하지 못했습니다: {detail}. 앱 포트는 다음에 게이트웨이가 시작할 때 켜집니다." },
	updaterRunning: { en: "the helper of the previous update still runs (pid {pid}), so it was left alone", ko: "이전 업데이트의 도우미가 아직 돌고 있어(pid {pid}) 그대로 두었습니다" },
	restartNoAgent: { en: "this gateway was not started by launchd from this package ({path})", ko: "이 게이트웨이는 이 패키지의 launchd 에이전트로 시작하지 않았습니다({path})" },
	apiChoice: { en: "Choose one of {choices}.", ko: "선택은 {choices} 중 하나입니다." },
	apiPing: { en: "{url} check failed: {detail}\n{guide}", ko: "{url} 확인 실패: {detail}\n{guide}" },
	gatewayDown: { en: "Cannot connect to the gateway. Run `zigmini start`, then try again.", ko: "게이트웨이에 연결하지 못했습니다. `zigmini start`로 시작한 뒤 다시 하세요." },
	badResponse: { en: "The gateway returned an unexpected response.", ko: "게이트웨이가 알 수 없는 응답을 보냈습니다." },
	apkUnavailable: { en: "No app (APK) is available in this installation.", ko: "이 설치에는 내려받을 앱(APK)이 없습니다." },
	apkPermission: { en: "Allow installation from unknown sources", ko: "출처를 알 수 없는 앱 설치 허가가 필요합니다" },
	enrollmentText: { en: "Phone enrollment QR (one use within {minutes} minutes)\n{qr}Access URL: {url}\nScan with the zigmini phone app. If it expires, run `zigmini pair` for a new QR.\n", ko: "폰 등록 QR ({minutes}분 안에 한 번만 쓸 수 있음)\n{qr}접속 주소: {url}\n폰의 지그미니 앱에서 QR을 찍으세요. 만료되면 `zigmini pair`로 새 QR을 만듭니다.\n" },
	apkText: { en: "App download QR (zigmini {version}, valid for {minutes} minutes)\n{qr}Access URL: {url}\nScan with the phone camera to download the APK. {permission}. If it expires, run `zigmini pair --apk` for a new QR.\n", ko: "앱 내려받기 QR (지그미니 {version}, {minutes}분 동안 쓸 수 있음)\n{qr}접속 주소: {url}\n폰 카메라로 QR을 찍어 APK를 받으세요. {permission}. 만료되면 `zigmini pair --apk`로 새 QR을 만듭니다.\n" },
	olderApp: { en: "If the app says \"This is not a Zigmini device enrollment QR code.\", update the app first (`zigmini pair --apk`), then scan again.\n", ko: "앱에 \"지그미니 기기 등록 QR이 아닙니다.\"라고 나오면 먼저 앱을 업데이트하세요(`zigmini pair --apk`). 그다음 QR을 다시 찍으세요.\n" },
	waitForPhone: { en: "Waiting for the phone. After the scan you allow it here.\n", ko: "폰을 기다리는 중입니다. QR을 찍으면 여기서 허용합니다.\n" },
	allowOnPage: { en: "After the scan, allow the phone on the gateway web page: http://127.0.0.1:{port}\n", ko: "QR을 찍은 뒤 게이트웨이 웹 화면에서 폰을 허용하세요: http://127.0.0.1:{port}\n" },
	allowQuestion: { en: "{name} ({model}) wants to connect. Number: {code}\nDoes the phone show the same number, and do you want to allow it? [y/N] ", ko: "{name} ({model}) 폰이 연결하려고 합니다. 번호: {code}\n폰에 같은 번호가 보이나요? 이 폰을 허용할까요? [y/N] " },
	phoneAllowed: { en: "Allowed. The phone connects now.\n", ko: "허용했습니다. 이제 폰이 연결됩니다.\n" },
	phoneDenied: { en: "Denied. The phone was not registered.\n", ko: "거절했습니다. 폰을 등록하지 않았습니다.\n" },
	answeredElsewhere: { en: "The request was already answered on the gateway web page.\n", ko: "이 요청은 게이트웨이 웹 화면에서 이미 답했습니다.\n" },
	requestEnded: { en: "The request has ended. Run `zigmini pair` for a new QR code and scan it.\n", ko: "요청이 끝났습니다. `zigmini pair`로 새 QR을 만들어 찍으세요.\n" },
	encryptedPortClosed: { en: "Cannot open port {port} for the encrypted phone connection: {detail}. Close the program that uses the port, then try again.", ko: "폰의 암호화 연결에 쓰는 포트 {port}를 열지 못했습니다: {detail}. 이 포트를 쓰는 프로그램을 닫고 다시 하세요." },
	identityBroken: { en: "Cannot use {file}, which phones know this computer by: {detail}. Restore the file from a backup. If you delete it, a new one is made and every phone must enroll again.", ko: "폰이 이 컴퓨터를 알아보는 데 쓰는 {file} 파일을 쓸 수 없습니다: {detail}. 백업에서 파일을 되돌리세요. 지우면 새로 만들어지고 모든 폰을 다시 등록해야 합니다." },
	identityMissing: { en: "{file} does not exist yet; the gateway makes it when it opens the encrypted port", ko: "{file} 파일이 아직 없습니다. 게이트웨이가 암호화 포트를 열 때 만듭니다" },
	apkReleaseMissing: { en: "The app of this version is not on GitHub yet. Try again later.", ko: "이 버전의 앱이 아직 GitHub에 없습니다. 나중에 다시 하세요." },
	apkReleaseDiffers: { en: "The app on GitHub is not the same file as the one in this installation, so its address is not given.", ko: "GitHub에 있는 앱이 이 설치에 든 앱과 다른 파일이라서 주소를 주지 않습니다." },
	apkReleaseUnreachable: { en: "Cannot check the app on GitHub. Check this computer's internet connection, then try again.", ko: "GitHub에서 앱을 확인하지 못했습니다. 이 컴퓨터의 인터넷 연결을 확인하고 다시 하세요." },
	gatewayResponse: { en: "gateway response {reason}", ko: "게이트웨이 응답 {reason}" },
	pairFailed: { en: "Cannot create phone enrollment QR: {reason}", ko: "폰 등록 QR을 만들지 못했습니다: {reason}" },
	apkFailed: { en: "Cannot create app download QR: {reason}", ko: "앱 내려받기 QR을 만들지 못했습니다: {reason}" },
	readyProgress: { en: "Still starting ({seconds}s elapsed): {health}\n", ko: "아직 준비 중 ({seconds}초 경과): {health}\n" },
	noHealth: { en: "no health response", ko: "health 응답 없음" },
	readyWait: { en: "Waiting for the gateway (up to {seconds}s): {url}\n", ko: "게이트웨이 준비를 기다리는 중 (최대 {seconds}초): {url}\n" },
	readyDone: { en: "Ready: http://127.0.0.1:{port}\n", ko: "준비됨: http://127.0.0.1:{port}\n" },
	readyFailed: { en: "The gateway was not ready within {seconds}s. Logs: {path}\n", ko: "게이트웨이가 {seconds}초 안에 준비되지 않았습니다. 로그: {path}\n" },
	launchState: { en: "launchd: {state}, pid={pid}, last exit code={exit}\n", ko: "launchd: {state}, pid={pid}, 마지막 종료 코드={exit}\n" },
	running: { en: "running", ko: "실행 중" }, stopped: { en: "stopped", ko: "멈춤" }, unloaded: { en: "not loaded", ko: "등록 안 됨" },
	logLine: { en: "{service} last log line: {line}\n", ko: "{service} 로그 마지막 줄: {line}\n" },
	noLog: { en: "(no log yet)", ko: "(아직 로그 없음)" },
	engineRepair: { en: "OMO remains disconnected. Check the bridge log. To reinstall the engine, run `zigmini setup --engine-only --accept-license`.\n", ko: "OMO 연결이 계속 끊겨 있습니다. 브리지 로그를 확인하세요. 엔진을 다시 설치하려면 `zigmini setup --engine-only --accept-license`를 실행하세요.\n" },
	consentQuestion: { en: "Type '동의' to agree. Any other input or Enter declines: ", ko: "동의하려면 '동의'를 입력하세요. 다른 입력이나 Enter는 동의 안 함입니다: " },
	consentDeclined: { en: "Nothing was installed because you did not agree. The gateway cannot be used.", ko: "동의하지 않아 아무것도 설치하지 않았습니다. 게이트웨이를 쓸 수 없습니다." },
	consentValid: { en: "Permission consent: verified (notice version {version}, {date})\n", ko: "권한 동의: 확인됨(안내문 버전 {version}, {date})\n" },
	consentStale: { en: "The permission notice changed (accepted version {old}, current version {version}). You must agree again.\n", ko: "권한 안내문이 바뀌었습니다(동의한 버전 {old}, 지금 버전 {version}). 다시 동의해야 합니다.\n" },
	consentSaved: { en: "Permission consent recorded: {path}\n", ko: "권한 동의를 기록했습니다: {path}\n" },
	configBad: { en: "config.env line {line} is not in KEY=VALUE format", ko: "config.env {line}번째 줄이 KEY=VALUE 형식이 아닙니다" },
	legacyRefusal: { en: "This Mac uses the old launch method. Run `zigmini migrate`", ko: "이 맥은 옛 실행 방식입니다. `zigmini migrate`를 쓰세요" },
	foreignPlist: { en: "  This plist was not created by this package: {path}\n", ko: "  이 패키지가 만든 plist가 아닙니다: {path}\n" },
	protectedFolder: { en: "{package} is inside the macOS protected folder {folder}; launchd cannot run it. Install the package elsewhere.\n", ko: "{package} 는 macOS 보호 폴더({folder}) 안이라 launchd가 실행하지 못합니다. 패키지를 다른 곳에 설치하세요.\n" },
	badPort: { en: "{port} must be an integer from 1 to 65535.\n", ko: "{port} 값이 1~65535 사이의 정수가 아닙니다.\n" },
	serviceFailed: { en: "Cannot start {label}: {error}\n", ko: "{label} 시작 실패: {error}\n" },
	serviceRunning: { en: "Running: {label}\n", ko: "실행 중: {label}\n" },
	serviceBootstrap: { en: "Cannot register {label}: {error}\n", ko: "{label} 등록 실패: {error}\n" },
	serviceRegistered: { en: "Registered: {label} ({path})\n", ko: "등록됨: {label} ({path})\n" },
	bridgePortGateway: { en: "The bridge still uses ZGW_OMO_PORT={port}, because only the gateway was started again. To use ZGW_OMO_PORT={wanted}, run `zigmini restart`. This cuts turns in progress.\n", ko: "게이트웨이만 다시 켜서 브리지는 아직 ZGW_OMO_PORT={port}를 씁니다. ZGW_OMO_PORT={wanted}를 쓰려면 `zigmini restart`를 실행하세요. 진행 중인 턴은 끊깁니다.\n" },
	bridgePortUpdating: { en: "The bridge still uses ZGW_OMO_PORT={port}, because the last update has not finished moving work to the new engine. To use ZGW_OMO_PORT={wanted}, run `zigmini restart` again later.\n", ko: "지난 업데이트가 아직 작업을 새 엔진으로 옮기고 있어서 브리지는 ZGW_OMO_PORT={port}를 씁니다. ZGW_OMO_PORT={wanted}를 쓰려면 나중에 `zigmini restart`를 다시 실행하세요.\n" },
	bridgePortUrl: { en: "The bridge still uses ZGW_OMO_PORT={port}, because ZGW_OMO_URL in config.env names another address. To use ZGW_OMO_PORT={wanted}, change ZGW_OMO_URL to that port as well, then run `zigmini restart`.\n", ko: "config.env의 ZGW_OMO_URL이 다른 주소를 가리켜서 브리지는 아직 ZGW_OMO_PORT={port}를 씁니다. ZGW_OMO_PORT={wanted}를 쓰려면 ZGW_OMO_URL의 포트도 바꾼 뒤 `zigmini restart`를 실행하세요.\n" },
	commandReady: { en: "The zigmini command is ready in {path}. Open a new PowerShell window to use it.\n", ko: "zigmini 명령을 {path}에 만들었습니다. 새 PowerShell 창을 열면 쓸 수 있습니다.\n" },
	commandFailed: { en: "Could not set up the zigmini command: {detail}\n", ko: "zigmini 명령을 준비하지 못했습니다: {detail}\n" },
	loginStartFailed: { en: "zigmini will not start by itself when you sign in: {detail}\n  Run `zigmini start` after you sign in.\n", ko: "로그인할 때 zigmini가 자동으로 켜지지 않습니다: {detail}\n  로그인한 뒤 `zigmini start`를 실행하세요.\n" },
	menuEntryFailed: { en: "Could not add Zigmini to the Start menu: {detail}\n", ko: "시작 메뉴에 Zigmini를 넣지 못했습니다: {detail}\n" },
	supervisorSilent: { en: "The program that keeps zigmini running did not start. Log: {path}\n", ko: "zigmini를 켜 두는 프로그램이 시작하지 않았습니다. 로그: {path}\n" },
	supervisorGone: { en: "The program that keeps zigmini running is off. These still run without it: {names}. `zigmini doctor --fix` starts it again and interrupts nothing.\n", ko: "zigmini를 켜 두는 프로그램이 꺼져 있습니다. 다음은 계속 실행 중입니다: {names}. `zigmini doctor --fix`로 다시 켭니다. 하던 일은 끊기지 않습니다.\n" },
	notStarted: { en: "zigmini is not running. Run `zigmini start` first.\n", ko: "zigmini가 켜져 있지 않습니다. 먼저 `zigmini start`를 실행하세요.\n" },
	serviceStarted: { en: "Started: {label}\n", ko: "켰습니다: {label}\n" },
	serviceRestarted: { en: "Restarted: {label}\n", ko: "다시 켰습니다: {label}\n" },
	serviceEnded: { en: "Stopped: {label}\n", ko: "껐습니다: {label}\n" },
	servicesLeft: { en: "These did not stop: {names}\n", ko: "끄지 못했습니다: {names}\n" },
	nothingRuns: { en: "Nothing was running.\n", ko: "켜져 있는 것이 없습니다.\n" },
	serviceRunningPid: { en: "{label}: running (pid {pid})\n", ko: "{label}: 실행 중 (pid {pid})\n" },
	serviceDown: { en: "{label}: not running (last exit code {exit})\n", ko: "{label}: 꺼져 있음 (마지막 종료 코드 {exit})\n" },
	accountRemoved: { en: "Removed from this Windows account: the start at sign-in, the Start menu entry, the zigmini command and its PATH entry.\n", ko: "이 윈도우 계정에서 지웠습니다: 로그인할 때 자동 시작, 시작 메뉴 항목, zigmini 명령, PATH 항목.\n" },
	firewallAnswerFirst: { en: "Windows is still asking for an administrator's approval for the phone connection. Answer that window first. If you don't see it, check the taskbar.\n", ko: "폰 연결에 대한 관리자 허가 창이 아직 열려 있습니다. 그 창에 먼저 답하세요. 창이 안 보이면 작업 표시줄을 확인하세요.\n" },
	firewallRemoving: { en: "Windows asks for an administrator's approval to remove the firewall rule of the phone connection.\n", ko: "폰 연결에 쓰던 방화벽 규칙을 지우려고 윈도우가 관리자 허가를 묻습니다.\n" },
	firewallLeft: { en: "The firewall rule was not removed. To remove it later, run this in PowerShell as administrator: {commands}\n", ko: "방화벽 규칙을 지우지 않았습니다. 나중에 지우려면 관리자 권한으로 연 PowerShell에서 실행하세요: {commands}\n" },
	accountLeft: { en: "Some of it could not be removed from this Windows account: {detail}\n", ko: "이 윈도우 계정에서 지우지 못한 것이 있습니다: {detail}\n" },
	doctorSupervisorLabel: { en: "Program that keeps zigmini running", ko: "zigmini를 켜 두는 프로그램" },
	doctorSupervisorDown: { en: "not running. The services may still run without it. `zigmini doctor --fix` starts it again", ko: "꺼져 있습니다. 서비스는 계속 실행 중일 수 있습니다. `zigmini doctor --fix`로 다시 켭니다" },
	doctorSupervisorVersionLabel: { en: "Version of the program that keeps zigmini running", ko: "zigmini를 켜 두는 프로그램의 버전" },
	doctorSupervisorOtherVersion: { en: "It runs version {running}, but version {installed} is installed. The gateway keeps working. This program may lack fixes of the installed version. When no work is running, run `zigmini stop` and then `zigmini start`. `zigmini stop` cuts off work that is running.", ko: "{running} 버전으로 실행 중인데, 설치된 버전은 {installed}입니다. 게이트웨이는 계속 동작합니다. 이 프로그램에는 설치된 버전에서 고친 내용이 빠져 있을 수 있습니다. 실행 중인 작업이 없을 때 `zigmini stop`을 실행한 다음 `zigmini start`를 실행해 주세요. `zigmini stop`은 실행 중인 작업을 끊습니다." },
	doctorSupervisorUnversioned: { en: "It runs an older version, but version {installed} is installed. The gateway keeps working. This program may lack fixes of the installed version. When no work is running, run `zigmini stop` and then `zigmini start`. `zigmini stop` cuts off work that is running.", ko: "이전 버전으로 실행 중인데, 설치된 버전은 {installed}입니다. 게이트웨이는 계속 동작합니다. 이 프로그램에는 설치된 버전에서 고친 내용이 빠져 있을 수 있습니다. 실행 중인 작업이 없을 때 `zigmini stop`을 실행한 다음 `zigmini start`를 실행해 주세요. `zigmini stop`은 실행 중인 작업을 끊습니다." },
	doctorSupervisorUpdating: { en: "An update is running. This changes when the update ends. You do not need to do anything.", ko: "업데이트하는 중입니다. 업데이트가 끝나면 바뀝니다. 따로 하실 일은 없습니다." },
	doctorServiceUnknown: { en: "unknown, because the program that keeps zigmini running is off", ko: "zigmini를 켜 두는 프로그램이 꺼져 있어 확인하지 못했습니다" },
	doctorServiceDown: { en: "not running (last exit code {exit})", ko: "꺼져 있음 (마지막 종료 코드 {exit})" },
	doctorServiceMissing: { en: "it was never started here. Run `zigmini start`", ko: "아직 켠 적이 없습니다. `zigmini start`를 실행하세요" },
	doctorEngineLabel: { en: "Engine of the bridge", ko: "브리지의 엔진" },
	doctorEngineRuns: { en: "running, but the gateway is not connected to it. `zigmini doctor --fix` restarts only the gateway", ko: "실행 중이지만 게이트웨이와 연결되지 않았습니다. `zigmini doctor --fix`는 게이트웨이만 다시 켭니다" },
	doctorEngineGone: { en: "not running or not answering", ko: "꺼져 있거나 응답이 없습니다" },
	doctorHostsUnknown: { en: "Windows did not give the list. It refuses this in an SSH session", ko: "윈도우가 목록을 주지 않았습니다. SSH 세션에서는 목록을 주지 않습니다" },
	doctorCommandLabel: { en: "zigmini command", ko: "zigmini 명령" },
	doctorCommandMissing: { en: "missing. `zigmini doctor --fix` makes it", ko: "없습니다. `zigmini doctor --fix`로 만듭니다" },
	doctorCommandOld: { en: "starts another Bun or another zigmini folder. `zigmini doctor --fix` corrects it", ko: "다른 Bun이나 다른 zigmini 폴더를 실행합니다. `zigmini doctor --fix`로 고칩니다" },
	doctorPathLabel: { en: "PATH entry of the zigmini command", ko: "zigmini 명령의 PATH 항목" },
	doctorPathMissing: { en: "missing. `zigmini doctor --fix` adds it", ko: "없습니다. `zigmini doctor --fix`로 더합니다" },
	doctorPathLate: { en: "comes after Bun's folder, so another zigmini runs first. `zigmini doctor --fix` moves it to the front", ko: "Bun 폴더보다 뒤에 있어 다른 zigmini가 먼저 실행됩니다. `zigmini doctor --fix`로 맨 앞에 옮깁니다" },
	doctorLoginLabel: { en: "Start at sign-in", ko: "로그인할 때 자동 시작" },
	doctorLoginMissing: { en: "off. `zigmini doctor --fix` turns it on", ko: "꺼져 있습니다. `zigmini doctor --fix`로 켭니다" },
	doctorLoginOld: { en: "starts an old or missing program. `zigmini doctor --fix` corrects it", ko: "예전 프로그램이나 없는 프로그램을 켭니다. `zigmini doctor --fix`로 고칩니다" },
	doctorAccountUnknown: { en: "Windows did not show the setting", ko: "윈도우가 설정을 보여 주지 않았습니다" },
	doctorGitMissing: { en: "not found, so agents cannot run commands. Run `zigmini doctor --fix` to install Git, then `zigmini restart bridge` when no agent is working", ko: "찾지 못했습니다. 그래서 에이전트가 명령을 실행하지 못합니다. `zigmini doctor --fix`로 Git을 설치한 뒤, 작업 중인 에이전트가 없을 때 `zigmini restart bridge`를 실행하세요" },
	doctorGitNone: { en: "none that works, so agents cannot save their memory. Run `zigmini doctor --fix` to install it", ko: "쓸 수 있는 Git이 없어 에이전트가 기억을 저장하지 못합니다. `zigmini doctor --fix`로 설치하세요" },
	doctorGitBrought: { en: "Installed Git. zigmini uses it after its next start: run `zigmini restart bridge` when no agent is working.\n", ko: "Git을 설치했습니다. 다음에 켜질 때부터 씁니다. 작업 중인 에이전트가 없을 때 `zigmini restart bridge`를 실행하세요.\n" },
	doctorGitFailed: { en: "Could not install Git: {error}. Check the internet connection and run the command again.\n", ko: "Git을 설치하지 못했습니다: {error}. 인터넷 연결을 확인하고 다시 실행하세요.\n" },
	doctorFirewallLabel: { en: "Firewall rule for the phone", ko: "폰 연결용 방화벽 규칙" },
	doctorFirewallMissing: { en: "missing for TCP port {port}, so your phone may not be able to connect. In the web settings, choose Ask again under External access and allow the change", ko: "TCP 포트 {port}용 규칙이 없어 폰이 연결하지 못할 수 있습니다. 웹 설정의 '외부 접속'에서 '다시 묻기'를 누르고 변경을 허가하세요" },
	doctorFirewallPublic: { en: "TCP {port} (on public networks, too: TCP {open})", ko: "TCP {port} (공용 네트워크에서도 허용: TCP {open})" },
	doctorUnusedPortLabel: { en: "Unused phone port", ko: "쓰지 않는 폰 포트" },
	doctorUnusedPortClose: { en: "In the web settings, choose Close the port under External access and allow the change.", ko: "웹 설정의 '외부 접속'에서 '포트 닫기'를 누르고 변경을 허가하세요." },
	doctorFirewallOff: { en: "not needed, because the Windows firewall is off", ko: "윈도우 방화벽이 꺼져 있어 필요하지 않습니다" },
	doctorFirewallUnread: { en: "Windows did not say whether its firewall is on", ko: "윈도우가 방화벽의 상태를 알려 주지 않았습니다" },
	doctorRepaired: { en: "Repaired: {label}\n", ko: "고쳤습니다: {label}\n" },
	doctorNothingToFix: { en: "--fix cannot repair any of these problems.\n", ko: "--fix로 고칠 수 있는 문제가 없습니다.\n" },
	rotateStarted: { en: "Started in the background ({mode}). Result: {path}\n", ko: "백그라운드에서 시작했습니다({mode}). 결과: {path}\n" },
	rotatePlain: { en: "new session", ko: "교체" },
	rotateRestart: { en: "restart, then new session", ko: "재시작 후 교체" },
	rotateForce: { en: "forced new session", ko: "강제 교체" },
	schemaRefused: { en: "The bridge was not started. Gateway health ({url}) reports omo=schema_too_new.\n", ko: "브리지를 시작하지 않았습니다. 게이트웨이 health({url})가 omo=schema_too_new를 보입니다.\n" },
} as const satisfies Record<string, Readonly<Record<Language, string>>>;

const HELP_TEXT = {
	en: BASE_MESSAGES.help.en.replace("Commands:\n", "Commands:\n  scan [<repo>]               Scan a repository for security findings\n  merge-check --tested <sha>  Check what to test again after the target moved (exit 0 nothing, 1 the full test, 3 conflict: resolve it, then as 1, 4 or 5 only the printed commands)\n  heavy <kind> [--clean-env] [--limit <minutes>] -- <command...>  Run a heavy command (test, build, mutation, android, omo-check) in a heavy slot; heavy cancel [<pid>] stops one\n"),
	ko: BASE_MESSAGES.help.ko.replace("명령:\n", "명령:\n  scan [<repo>]               저장소의 보안 발견 항목을 검사합니다\n  merge-check --tested <sha>  대상 브랜치가 바뀐 뒤 다시 돌릴 시험을 판정합니다(종료 코드 0 없음, 1 전수 테스트, 3 충돌을 푼 뒤 1과 같이, 4나 5 출력된 명령만)\n  heavy <종류> [--clean-env] [--limit <분>] -- <명령...>  무거운 명령(test, build, mutation, android, omo-check)을 헤비슬롯에서 실행합니다. heavy cancel [<pid>]는 하나를 멈춥니다\n"),
} as const;

/** The lines of the help that name a Mac part, as they are on Windows; a command that does not run there loses its lines. */
const WINDOWS_HELP: Readonly<Record<Language, readonly (readonly [string, string])[]>> = {
	en: [
		["engine, configuration and launchd services", "engine, configuration and the start at sign-in"],
		["Register and start the gateway and bridge with launchd", "Start the gateway and bridge, now and at every sign-in"],
		["also removes this package's launchd plists", "also removes the start at sign-in, the Start menu entry, the command and its PATH entry"],
		["Show launchd, health", "Show the services, health"],
		["restarts only unhealthy launchd agents", "restarts only unhealthy services"],
	],
	ko: [
		["설정, launchd 등록과 시작", "설정, 시작, 로그인할 때 자동 시작"],
		["게이트웨이와 브리지를 launchd에 등록하고 시작합니다", "게이트웨이와 브리지를 켭니다. 로그인할 때 자동으로 켜지게 합니다"],
		["이 패키지의 launchd plist를 모두 지웁니다", "자동 시작, 시작 메뉴 항목, zigmini 명령, PATH 항목을 지웁니다"],
		["launchd 상태, health", "서비스 상태, health"],
		["이상 있는 launchd 에이전트만 다시 띄움", "이상 있는 서비스만 다시 켬"],
	],
};
const LEFT_OUT_ON_WINDOWS = /^ {2}(?:migrate|migrate-run) .*\n(?: {30}.*\n)*/gm;

function windowsHelp(lang: Language): string {
	return WINDOWS_HELP[lang].reduce((text, [mac, windows]) => text.replace(mac, windows), HELP_TEXT[lang] as string).replace(LEFT_OUT_ON_WINDOWS, "");
}

export const MESSAGES = {
	...BASE_MESSAGES,
	help: HELP_TEXT,
	helpWindows: { en: windowsHelp("en"), ko: windowsHelp("ko") },
} as const satisfies Record<string, Readonly<Record<Language, string>>>;

export type MessageKey = keyof typeof MESSAGES;
export function message(lang: Language, key: MessageKey, values: Readonly<Record<string, string | number>> = {}): string {
	return MESSAGES[key][lang].replace(/\{(\w+)\}/g, (placeholder, name: string) => String(values[name] ?? placeholder));
}

export function isLanguage(value: unknown): value is Language {
	return value === "en" || value === "ko";
}

export function resolveLanguage(home: string, env: Env, read: (path: string) => string | null = (path) => existsSync(path) ? readFileSync(path, "utf8") : null): Language {
	const file = join(home, LANGUAGE_FILE);
	const saved = read(file)?.trim();
	if (isLanguage(saved)) return saved;
	const locale = env.LC_ALL || env.LC_MESSAGES || env.LANG || "";
	return locale.toLowerCase().startsWith("ko") ? "ko" : "en";
}

/** Localize output from the unchanged consent and engine-license modules without changing their receipt hashes. */
export function localize(text: string, lang: Language): string {
	if (lang === "ko") return text;
	for (const entry of Object.values(MESSAGES)) {
		const names: string[] = [];
		const pattern = entry.ko.trim().split(/(\{\w+\})/).map((part) => {
			if (/^\{\w+\}$/.test(part)) { names.push(part.slice(1, -1)); return "([\\s\\S]*?)"; }
			return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		}).join("");
		const match = new RegExp(`^(\\s*)${pattern}(\\s*)$`).exec(text);
		if (match === null) continue;
		const values: Record<string, string> = {};
		for (const [i, name] of names.entries()) values[name] = match[i + 2] ?? "";
		return (match[1] ?? "") + entry.en.trim().replace(/\{(\w+)\}/g, (placeholder, name: string) => values[name] ?? placeholder) + (match[names.length + 2] ?? "");
	}
	return text.includes("\n") ? text.split("\n").map((line) => localize(line, lang)).join("\n") : text;
}

/** Call only after consent and after creating the install home. */
export function saveLanguage(home: string, lang: Language): void {
	const file = join(home, LANGUAGE_FILE);
	const text = `${lang}\n`;
	if (!existsSync(file) || readFileSync(file, "utf8") !== text) writeFileSync(file, text, { mode: 0o600 });
}
