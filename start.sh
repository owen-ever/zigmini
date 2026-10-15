#!/usr/bin/env bash
# zigmini 게이트웨이 전체 실행 스크립트
#
# 띄우는 것 (위에서부터 순서대로):
#   1. Docker Desktop       게이트웨이 컨테이너를 돌리는 도커 엔진. 꺼져 있으면 켭니다.
#   2. STT 서버 (uv)        음성 → 글자 변환. mlx-whisper를 Mac에서 직접(Metal GPU) 돌리고
#                           OpenAI 호환 API로 엽니다.   http://127.0.0.1:8787
#   3. TTS 서버 (mlx-serve) 글자 → 음성. MLX Core 앱 번들 안의 mlx-serve를 앱 창 없이(headless) 띄웁니다.
#                           앱이 이미 띄워 둔 게 있으면 그대로 씁니다. Hermes도 같이 쓰므로
#                           stop.sh는 이건 끄지 않습니다.   http://127.0.0.1:23244
#                           지그 음성 서버(mlx-audio)도 여기서 띄웁니다.   http://127.0.0.1:23245
#                           음성 설정이 off(./voice.sh off)면 2·3번 서버는 띄우지 않고 "꺼짐(설정)"으로 표시합니다.
#                           시작 코드는 host/voice/lib.sh 에 있습니다.
#   4. omo 브리지 (bun)     실행 코어 omo를 플러그인 포함 네이티브 RPC 모드로 띄우고,
#                           컨테이너가 붙을 수 있게 토큰 인증 WebSocket으로 열어 줍니다.
#                           omo가 죽으면 브리지가 자동으로 다시 띄웁니다.   ws://127.0.0.1:18990
#   5. 게이트웨이 (docker)  웹 채팅 화면 + 대화/승인/이벤트 기록. 위 서버들에 붙습니다.
#                           http://127.0.0.1:8700
#   6. BrowserSkill 데몬    omo가 Aside 브라우저를 조종할 때 쓰는 연결 데몬(bsk). bsk가 설치돼 있을 때만.
#
# 이미 떠 있는 서버는 건너뜁니다. 로그는 ~/.zigmini-gateway/logs/ 에 쌓입니다.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
source "$ROOT/host/omo-bridge/source-hash.sh"
source "$ROOT/host/voice/lib.sh"
export ZGW_HOME="${ZGW_HOME:-$HOME/.zigmini-gateway}"
# 버그 73 스키마 검사는 이 맥의 운영 브리지에서 경고만 합니다(브리지를 멈추지 않음).
export ZGW_SCHEMA_GUARD=warn
LOG_DIR="$ZGW_HOME/logs"
mkdir -p "$LOG_DIR" "$ZGW_HOME/gateway-data"
# compose 가 이 파일을 마운트합니다. 없으면 도커가 폴더로 만들어 버리니 빈 파일이라도 둡니다(비어 있으면 일정 알림 꺼짐).
[ -e "$ZGW_HOME/secrets/notion-token" ] || (mkdir -p "$ZGW_HOME/secrets" && umask 077 && : > "$ZGW_HOME/secrets/notion-token")

listening() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }

wait_for() {
	local label="$1" seconds="$2"; shift 2
	for _ in $(seq 1 "$seconds"); do
		if "$@" >/dev/null 2>&1; then echo "  $label 준비됨"; return 0; fi
		sleep 1
	done
	echo "  $label 가 ${seconds}초 안에 준비되지 않았습니다. 로그: $LOG_DIR" >&2
	return 1
}

echo "[1/6] Docker Desktop"
if ! docker info >/dev/null 2>&1; then
	open -a Docker
	wait_for "Docker" 120 docker info
else
	echo "  이미 실행 중"
fi

# [2/6] STT, [3/6] mlx-serve 와 지그 음성 서버. 하나라도 준비되지 않으면 여기서 멈춥니다(set -e).
voice_apply boot

echo "[4/6] omo 브리지 (포트 18990)"
if listening 18990; then
	echo "  이미 실행 중"
else
	(cd "$ROOT" && exec nohup bun host/omo-bridge/bridge.ts </dev/null >>"$LOG_DIR/bridge.log" 2>&1) &
	disown
	wait_for "omo 브리지" 90 lsof -nP -iTCP:18990 -sTCP:LISTEN
	mkdir -p "$ZGW_HOME/run" && bridge_source_hash "$ROOT" >"$ZGW_HOME/run/bridge-source.sha256"
fi

echo "[5/6] 게이트웨이 컨테이너 (포트 8700)"
(cd "$ROOT" && ./deploy.sh)
wait_for "게이트웨이-omo 연결" 60 sh -c 'curl -sf http://127.0.0.1:8700/api/health | grep -q "\"omo\":\"ready\""'

echo "[6/6] BrowserSkill 데몬 (Aside 연결)"
BSK_BIN="$HOME/.local/bin/bsk"
if [ ! -x "$BSK_BIN" ]; then
	echo "  bsk 가 없어 건너뜀 (브라우저 연결만 안 됨)"
elif "$BSK_BIN" status >/dev/null 2>&1; then
	echo "  실행 중"
else
	echo "  bsk 데몬이 응답하지 않습니다. 확인: $BSK_BIN status" >&2
fi

echo
echo "완료: http://127.0.0.1:8700"
