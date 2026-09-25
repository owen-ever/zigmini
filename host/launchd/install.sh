#!/usr/bin/env bash
# 로그인할 때 start.sh 를 한 번 실행하는 LaunchAgent 를 등록/해제합니다.
#
#   host/launchd/install.sh              등록 (이미 있으면 새로 쓰고, 등록하면서 start.sh 를 바로 한 번 돌림)
#   host/launchd/install.sh --uninstall  해제
#
# start.sh 는 서버들을 nohup 으로 띄우고 끝나므로 KeepAlive 없이 로그인 때 한 번만 돌립니다.
# 도중에 죽은 서버를 다시 띄우는 건 ./doctor.sh --fix 몫입니다.
# launchd 는 셸 PATH 를 모르므로, 등록하는 셸의 PATH 를 plist 에 그대로 적어 둡니다.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd -P)"
LABEL="com.zigmini.gateway"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
ZGW_HOME="${ZGW_HOME:-$HOME/.zigmini-gateway}"
LOG="$ZGW_HOME/logs/launchd.log"
DOMAIN="gui/$(id -u)"

launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
if [ "${1:-}" = "--uninstall" ]; then
	rm -f "$PLIST"
	echo "해제됨: $LABEL"
	exit 0
fi

case "$ROOT" in
	"$HOME/Documents"* | "$HOME/Desktop"* | "$HOME/Downloads"*)
		echo "$ROOT 는 macOS 보호 폴더라 launchd 가 실행하지 못합니다(Operation not permitted). 리포를 ~/Developer 등으로 옮긴 뒤 다시 실행하세요." >&2
		exit 1
		;;
esac

for cmd in docker uv bun omo node; do
	command -v "$cmd" >/dev/null || { echo "$cmd 를 PATH 에서 못 찾았습니다. 평소 쓰는 터미널에서 다시 실행하세요." >&2; exit 1; }
done

xml() { sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' <<<"$1"; }
mkdir -p "$(dirname "$LOG")" "$(dirname "$PLIST")"
# AbandonProcessGroup: start.sh 가 끝나도 launchd 가 같은 프로세스 그룹의 서버들을 죽이지 않게 합니다.
cat >"$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>$LABEL</string>
	<key>ProgramArguments</key>
	<array>
		<string>/bin/bash</string>
		<string>$(xml "$ROOT/start.sh")</string>
	</array>
	<key>WorkingDirectory</key>
	<string>$(xml "$ROOT")</string>
	<key>EnvironmentVariables</key>
	<dict>
		<key>PATH</key>
		<string>$(xml "$PATH")</string>
		<key>ZGW_HOME</key>
		<string>$(xml "$ZGW_HOME")</string>
	</dict>
	<key>RunAtLoad</key>
	<true/>
	<key>AbandonProcessGroup</key>
	<true/>
	<key>LimitLoadToSessionType</key>
	<string>Aqua</string>
	<key>StandardOutPath</key>
	<string>$(xml "$LOG")</string>
	<key>StandardErrorPath</key>
	<string>$(xml "$LOG")</string>
</dict>
</plist>
EOF
plutil -lint "$PLIST" >/dev/null
launchctl bootstrap "$DOMAIN" "$PLIST"
echo "등록됨: $PLIST"
echo "지금 start.sh 를 한 번 돌리는 중입니다. 진행 상황: tail -f $LOG"
