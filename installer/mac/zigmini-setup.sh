#!/bin/bash
# zigmini: the start of the installation on a Mac with an Apple chip. A person pastes one line into Terminal, or an AI runs it:
#   curl -fsSL https://raw.githubusercontent.com/owen-ever/zigmini/main/installer/mac/zigmini-setup.sh | bash
# It brings Bun and zigmini for this account alone, without an administrator, and opens the setup page. Everything else (the consent, Git,
# the engine, the sign-in) happens on that page. Started again, it goes on where it stopped.
set -u

BUN_VERSION=1.5.0
BUN_SHA256=f194c2c97c18cf3b1e55b5be86bcc6f31d8fb614e196da266986df44027e6e67
BUN_URL="https://github.com/oven-sh/bun/releases/download/bun-v$BUN_VERSION/bun-darwin-aarch64.zip"

say() {
	case "$TEXT.$1" in
		en.hello) echo "zigmini is getting ready. This takes a minute or two. Then your browser opens, and everything else happens there." ;;
		en.bun) echo "Step 1 of 2: downloading a helper program (about 70 MB)." ;;
		en.zigmini) echo "Step 2 of 2: downloading zigmini." ;;
		en.open) echo "Opening the setup page in your browser." ;;
		en.done) echo "Go on in your browser. You can close this window." ;;
		en.unsupported) echo "zigmini can't run on this Mac. It needs a Mac with an Apple chip (M1 or newer). Nothing was installed." ;;
		en.oldmac) echo "This macOS is too old for zigmini. Open System Settings, then General, then Software Update, and install the update. Then do this again. Nothing was installed." ;;
		en.offline) echo "The download didn't work. Check that this Mac is connected to the internet. Then do this again. It goes on where it stopped." ;;
		en.damaged) echo "The downloaded file wasn't complete, so it was deleted. Do this again to download it once more." ;;
		en.full) echo "A file couldn't be written. The disk may be full. Free at least 3 GB, for example by emptying the Trash. Then do this again." ;;
		en.blocked) echo "A program that zigmini needs doesn't start. Show the text above to the AI that helps you." ;;
		en.failed) echo "The setup page didn't open. Do this again. If that doesn't help, show the text above to the AI that helps you." ;;
		ko.hello) echo "지그미니를 준비하고 있습니다. 1~2분 걸립니다. 그다음 브라우저가 열리고, 나머지는 모두 거기서 합니다." ;;
		ko.bun) echo "2단계 중 1단계: 도우미 프로그램을 내려받고 있습니다(약 70MB)." ;;
		ko.zigmini) echo "2단계 중 2단계: 지그미니를 내려받고 있습니다." ;;
		ko.open) echo "브라우저에서 설치 화면을 엽니다." ;;
		ko.done) echo "브라우저에서 이어 가세요. 이 창은 닫아도 됩니다." ;;
		ko.unsupported) echo "이 맥에서는 지그미니를 쓸 수 없습니다. 애플 칩(M1 이상)이 있는 맥이 필요합니다. 아무것도 설치하지 않았습니다." ;;
		ko.oldmac) echo "macOS가 오래되어 지그미니를 설치할 수 없습니다. 시스템 설정의 일반에서 소프트웨어 업데이트를 열고 업데이트하세요. 그다음 다시 하세요. 아무것도 설치하지 않았습니다." ;;
		ko.offline) echo "내려받지 못했습니다. 맥이 인터넷에 연결되어 있는지 확인하세요. 그다음 다시 하세요. 멈춘 곳부터 이어집니다." ;;
		ko.damaged) echo "내려받은 파일이 온전하지 않아 지웠습니다. 다시 하면 새로 내려받습니다." ;;
		ko.full) echo "파일을 저장하지 못했습니다. 디스크가 가득 찼을 수 있습니다. 휴지통을 비우는 등 3GB 이상 비운 뒤 다시 하세요." ;;
		ko.blocked) echo "지그미니에 필요한 프로그램이 켜지지 않습니다. 위에 나온 글을 도와주는 AI에게 보여 주세요." ;;
		ko.failed) echo "설치 화면을 열지 못했습니다. 다시 해 보세요. 그래도 안 되면 위에 나온 글을 도와주는 AI에게 보여 주세요." ;;
	esac | fold -s -w 78
	echo
}
stop() { echo; say "$1"; exit "$2"; }

# Keeps $1 as BUN when it is version 1.4 or newer.
try() {
	[ -z "$BUN" ] && [ -x "$1" ] || return 0
	local version major minor
	version=$("$1" --version 2>/dev/null) || return 0
	major=${version%%.*}; minor=${version#*.}; minor=${minor%%.*}
	case "$major$minor" in '' | *[!0-9]*) return 0 ;; esac
	if [ "$major" -gt 1 ] || { [ "$major" -eq 1 ] && [ "$minor" -ge 4 ]; }; then BUN=$1; fi
}

checked() { [ -f "$1" ] && [ "$(/usr/bin/shasum -a 256 "$1" | cut -d' ' -f1)" = "$BUN_SHA256" ]; }

bring_bun() {
	local zip="$WORK/bun-$BUN_VERSION.zip" code=0
	say bun
	mkdir -p "$WORK" "$ROOT/bin" || stop full 1
	if ! checked "$zip"; then
		# -C - goes on with the part that an earlier start has left.
		/usr/bin/curl --fail --location --progress-bar --connect-timeout 20 --retry 3 --speed-limit 1 --speed-time 60 -C - --output "$zip" "$BUN_URL" || code=$?
		[ "$code" -eq 23 ] && stop full 1
		if ! checked "$zip"; then
			# 22 and 33: the server has nothing to add to the part that is here. With 0 the whole file is here. Either way it is not the right
			# one, and the next start has to begin anew. Anything else is the connection, and the part stays.
			case "$code" in 0 | 22 | 33) rm -f "$zip"; stop damaged 1 ;; *) stop offline 1 ;; esac
		fi
	fi
	/usr/bin/ditto -xk "$zip" "$WORK" && mv -f "$WORK/bun-darwin-aarch64/bun" "$ROOT/bin/bun" && chmod 755 "$ROOT/bin/bun" || stop full 1
	try "$ROOT/bin/bun"
	[ -n "$BUN" ] || stop blocked 1
	# As Bun's own installer does it, so that the zigmini command works in a new Terminal window.
	if [ -z "${BUN_INSTALL:-}" ] && ! grep -qs '\.bun/bin\|BUN_INSTALL' "$HOME/.zshrc"; then
		printf '\n# bun\nexport BUN_INSTALL="$HOME/.bun"\nexport PATH="$BUN_INSTALL/bin:$PATH"\n' >> "$HOME/.zshrc"
	fi
}

# A function, so that a script which arrives only in part through the pipe does nothing.
main() {
	TEXT=en
	case "$(/usr/bin/defaults read -g AppleLocale 2>/dev/null)" in ko*) TEXT=ko ;; esac
	ROOT=${BUN_INSTALL:-$HOME/.bun}
	PACKAGE="$ROOT/install/global/node_modules/zigmini"
	WORK="${TMPDIR:-/tmp}/zigmini-start"
	BUN=

	say hello
	[ "$(/usr/sbin/sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ] || stop unsupported 2
	[ "$(/usr/bin/sw_vers -productVersion | cut -d. -f1)" -ge 13 ] || stop oldmac 2

	try "$ROOT/bin/bun"
	try "$(command -v bun 2>/dev/null)"
	try /opt/homebrew/bin/bun
	[ -n "$BUN" ] || bring_bun

	# A zigmini that is there stays as it is: it may be running, and it updates itself from its own page.
	if [ ! -f "$PACKAGE/src/cli/main.ts" ]; then
		say zigmini
		# Without the limit Bun waits for many minutes on a line that is there and brings nothing.
		BUN_CONFIG_HTTP_IDLE_TIMEOUT=30 "$BUN" add -g "${ZIGMINI_PACKAGE:-zigmini}" < /dev/null || stop offline 1
		[ -f "$PACKAGE/src/cli/main.ts" ] || stop blocked 1
	fi

	say open
	# The language of this Mac is only for the first time. What the person has chosen on the page since then stays.
	if [ -f "${ZIGMINI_HOME:-$HOME/.zigmini}/language" ]; then set --; else set -- --lang "$TEXT"; fi
	"$BUN" "$PACKAGE/src/cli/main.ts" setup --detach "$@" < /dev/null || stop failed 1
	rm -rf "$WORK"
	say done
}
main
