#!/usr/bin/env bash
# 음성 설정 감시 루프(host/voice/watch.sh)를 띄우는 LaunchAgent 를 등록/해제합니다(개선 71).
#
#   host/launchd/install-voice-watch.sh              등록 (이미 있으면 새로 쓰고 다시 등록)
#   host/launchd/install-voice-watch.sh --uninstall  해제
#
# watch.sh 는 끝나지 않는 루프라 KeepAlive 로 둡니다. 죽으면 launchd 가 10초(ThrottleInterval) 뒤 다시 띄웁니다.
# PATH 는 install.sh 와 같은 방식으로, 등록하는 셸의 PATH 에서 없는 폴더와 에이전트가 끼워 넣은 폴더를 빼고 적습니다.
# 테스트용: ZGW_LAUNCHD_DIR(기본 ~/Library/LaunchAgents), ZGW_LAUNCHD_NO_LOAD=1 이면 launchctl 을 부르지 않습니다.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd -P)"
LABEL="com.zigmini.voice-watch"
PLIST="${ZGW_LAUNCHD_DIR:-$HOME/Library/LaunchAgents}/$LABEL.plist"
export ZGW_HOME="${ZGW_HOME:-$HOME/.zigmini-gateway}"
LOG="$ZGW_HOME/logs/voice-watch.log"
DOMAIN="gui/$(id -u)"
NO_LOAD="${ZGW_LAUNCHD_NO_LOAD:-0}"

[ "$NO_LOAD" = 1 ] || launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null || true
if [ "${1:-}" = "--uninstall" ]; then
	rm -f "$PLIST"
	echo "해제됨: $LABEL"
	exit 0
fi
[ $# -eq 0 ] || { echo "사용법: host/launchd/install-voice-watch.sh [--uninstall]" >&2; exit 2; }

case "$ROOT" in
	"$HOME/Documents"* | "$HOME/Desktop"* | "$HOME/Downloads"*)
		echo "$ROOT 는 macOS 보호 폴더라 launchd 가 실행하지 못합니다(Operation not permitted). 리포를 ~/Developer 등으로 옮긴 뒤 다시 실행하세요." >&2
		exit 1
		;;
esac

service_path() {
	local dir out="" parts
	IFS=: read -r -a parts <<<"$PATH"
	for dir in "${parts[@]}"; do
		case "$dir" in "" | */node_modules/* | "$HOME/.omo" | "$HOME/.omo/"*) continue ;; esac
		[ -d "$dir" ] || continue
		case ":$out:" in *":$dir:"*) continue ;; esac
		out="${out:+$out:}$dir"
	done
	printf '%s' "$out"
}
SERVICE_PATH="$(service_path)"

# 음성을 켤 때 STT/TTS 서버는 uv 로 띄우고, 상태는 curl 과 lsof 로 봅니다.
for cmd in uv curl lsof; do
	(PATH="$SERVICE_PATH"; command -v "$cmd") >/dev/null || { echo "$cmd 를 PATH 에서 못 찾았습니다. 평소 쓰는 터미널에서 다시 실행하세요." >&2; exit 1; }
done

xml() { sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' <<<"$1"; }
mkdir -p "$(dirname "$LOG")" "$(dirname "$PLIST")"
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
		<string>$(xml "$ROOT/host/voice/watch.sh")</string>
	</array>
	<key>WorkingDirectory</key>
	<string>$(xml "$ROOT")</string>
	<key>EnvironmentVariables</key>
	<dict>
		<key>PATH</key>
		<string>$(xml "$SERVICE_PATH")</string>
		<key>ZGW_HOME</key>
		<string>$(xml "$ZGW_HOME")</string>
	</dict>
	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<true/>
	<key>ThrottleInterval</key>
	<integer>10</integer>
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
# plutil 은 macOS 에만 있습니다(리눅스 CI 에서는 검사를 건너뜀).
if command -v plutil >/dev/null; then plutil -lint "$PLIST" >/dev/null; fi
if [ "$NO_LOAD" = 1 ]; then
	echo "작성됨(등록 안 함, ZGW_LAUNCHD_NO_LOAD=1): $PLIST"
	exit 0
fi
launchctl bootstrap "$DOMAIN" "$PLIST"
echo "등록됨: $PLIST"
echo "감시 로그: tail -f $LOG"
