#!/usr/bin/env bash
# zigmini 게이트웨이 상태 점검 스크립트
#
#   ./doctor.sh         서버 상태만 점검하고 표로 보여 줍니다.
#   ./doctor.sh --fix   이상이 있는 서버만 내렸다가 다시 띄웁니다(정상인 서버는 건드리지 않음).
#
# 점검 항목:
#   Docker Desktop   도커 엔진이 응답하는지
#   STT 서버         http://127.0.0.1:8787/health 가 ok 를 주는지 (음성 → 글자)
#   TTS 서버         http://127.0.0.1:23244/health 가 응답하는지 (글자 → 음성, mlx-serve)
#   지그 음성        http://127.0.0.1:23245/health 가 응답하는지 (지그 목소리 TTS)
#                    음성 설정이 off(./voice.sh off)면 위 세 서버는 [꺼짐(설정)]으로 보이고, 이상에 넣지 않으며 --fix 도 건드리지 않습니다.
#   omo 브리지       18990 포트가 열려 있는지 (omo 실행 코어로 가는 입구)
#   게이트웨이       컨테이너가 떠 있고 /api/health 가 응답하는지 (웹 채팅 화면)
#   omo 연결         게이트웨이가 브리지를 거쳐 omo 까지 붙었는지 (omo: ready)
#   (정보) 이전 OMO 버전·고아 RPC 호스트 데몬 목록 (pid, 버전, 경과, RSS). 멈추지 않습니다.
#   (경고) thread gateway 스키마: 에이전트 폴더 저장소가 운영 OMO보다 새 스키마이거나, 마지막 브리지 시작 뒤
#                    브리지 로그에 스키마 경고가 있으면 경고합니다(버그 73). 이상 판정과 --fix 에는 넣지 않습니다.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
export ZGW_HOME="${ZGW_HOME:-$HOME/.zigmini-gateway}"
source "$ROOT/host/voice/lib.sh"

# 브리지 PID: 브리지가 남긴 PID 파일 + 18990 포트 주인 중, 실제로 bridge.ts 를 돌리는 bun 만.
# (pkill -f 이름 매칭은 bridge.ts 를 열어 둔 편집기/뷰어까지 죽이므로 쓰지 않음)
bridge_pids() {
	{ cat "$ZGW_HOME/run/omo-bridge.pid" 2>/dev/null; lsof -nP -iTCP:18990 -sTCP:LISTEN -t 2>/dev/null; } | sort -u | while read -r pid; do
		[ -n "$pid" ] && ps -o command= -p "$pid" 2>/dev/null | grep -q "omo-bridge/bridge.ts" && echo "$pid"
	done
}
FIX=0
[ "${1:-}" = "--fix" ] && FIX=1

ok=()
bad=()
report() {
	if [ "$2" = ok ]; then echo "  [정상] $1${3:+  $3}"; ok+=("$1")
	else echo "  [이상] $1${3:+  $3}"; bad+=("$1"); fi
}

echo "zigmini 게이트웨이 상태"

if docker info >/dev/null 2>&1; then report "Docker" ok ""
else report "Docker" bad "도커 엔진 응답 없음"; fi

voice_setting="$(voice_read_setting)"
if [ "$voice_setting" = off ]; then
	# 음성을 꺼 둔 상태: 정상도 이상도 아니고, --fix 도 건드리지 않습니다.
	for name in "STT" "TTS" "지그 음성"; do echo "  [꺼짐(설정)] $name"; done
else
if curl -sf -m 3 "http://127.0.0.1:$ZGW_STT_PORT/health" >/dev/null; then report "STT" ok "http://127.0.0.1:$ZGW_STT_PORT"
elif lsof -nP -iTCP:"$ZGW_STT_PORT" -sTCP:LISTEN >/dev/null 2>&1; then report "STT" bad "포트는 열려 있지만 /health 응답 없음"
else report "STT" bad "실행 중 아님"; fi

if curl -sf -m 3 "http://127.0.0.1:$ZGW_MLX_PORT/health" >/dev/null; then report "TTS" ok "http://127.0.0.1:$ZGW_MLX_PORT"
elif lsof -nP -iTCP:"$ZGW_MLX_PORT" -sTCP:LISTEN >/dev/null 2>&1; then report "TTS" bad "포트는 열려 있지만 /health 응답 없음"
else report "TTS" bad "실행 중 아님 (MLX Core 앱이 켜져 있어도 mlx-serve 가 죽었을 수 있음)"; fi

if curl -sf -m 3 "http://127.0.0.1:$ZGW_TTS_PORT/health" >/dev/null; then report "지그 음성" ok "http://127.0.0.1:$ZGW_TTS_PORT"
elif lsof -nP -iTCP:"$ZGW_TTS_PORT" -sTCP:LISTEN >/dev/null 2>&1; then report "지그 음성" bad "포트는 열려 있지만 /health 응답 없음"
else report "지그 음성" bad "실행 중 아님"; fi
fi
echo "  (정보) 음성 설정 $voice_setting, 감시 $(voice_watch_state)"

if lsof -nP -iTCP:18990 -sTCP:LISTEN >/dev/null 2>&1; then report "omo 브리지" ok "ws://127.0.0.1:18990"
else report "omo 브리지" bad "실행 중 아님"; fi

health="$(curl -sf -m 3 http://127.0.0.1:8700/api/health 2>/dev/null || true)"
if [ -n "$health" ]; then report "게이트웨이" ok "http://127.0.0.1:8700"
else report "게이트웨이" bad "컨테이너가 없거나 응답 없음"; fi

if echo "$health" | grep -q '"omo":"ready"'; then report "omo 연결" ok ""
else report "omo 연결" bad "$(echo "$health" | grep -o '"omo":"[a-z]*"' || echo '게이트웨이 응답 없음')"; fi

# omo 버전 (정보만, 이상 판정에는 넣지 않음): 게이트웨이 고정 버전 / 전역 omo / npm 최신 / 마지막 검증 기록
pinned="$(readlink "$ZGW_HOME/omo/current" 2>/dev/null || true)"
global="$(omo --version 2>/dev/null | grep -o 'omo [^ ]*' | cut -d' ' -f2 || true)"
latest="$(npm view omo-ai version 2>/dev/null || true)"
verified="$(grep -o '"omo": *"[^"]*"' "$ROOT/test/contract/compat.json" 2>/dev/null | grep -o '"[^"]*"$' | tr -d '"')"
echo
echo "omo 버전"
echo "  게이트웨이(고정)  ${pinned:-없음 — 브리지가 OMO 를 띄우지 못함}"
echo "  전역 omo          ${global:-?}"
echo "  npm 최신          ${latest:-확인 실패}"
echo "  마지막 검증       ${verified:-?} (test/contract/compat.json)"
if [ -n "$latest" ] && [ -n "$pinned" ] && [ "$latest" != "$pinned" ]; then
	echo "  → 새 버전 $latest 이 있습니다. 시험: ./check-omo.sh $latest   (통과 시 고정: --accept)"
fi
[ -z "$pinned" ] && echo "  → 게이트웨이 omo 가 고정돼 있지 않습니다: ./check-omo.sh ${global:-latest} --accept"

# 정보만, 이상 판정에는 넣지 않고 멈추지도 않음. 정리 대상은 다음 host/omo-bridge/restart.sh 가 멈춥니다(버그 62).
echo
echo "omo RPC 호스트 데몬 (이전 버전·고아)"
bun_bin="${BUN:-$(command -v bun || echo /opt/homebrew/bin/bun)}"
"$bun_bin" "$ROOT/host/omo-bridge/rpc-host-gc.ts" list 2>&1 | sed 's/^/  /' || echo "  확인 실패"

# 버그 73: 더 새 OMO가 같은 에이전트 폴더의 스키마를 올리면 운영 OMO가 세션을 등록하지 못합니다. 저장소는 임시 복사본으로만 읽습니다.
# 다시 띄워도 고쳐지지 않으므로 이상(bad)이 아니라 경고(warn)로 둡니다.
warn=()
echo
echo "thread gateway 스키마 (버그 73)"
schema_out="$("$bun_bin" "$ROOT/host/omo-check/thread-gateway-schema.ts" doctor 2>&1)"
schema_rc=$?
[ -n "$schema_out" ] && echo "$schema_out" | sed 's/^/  /'
if [ $schema_rc -eq 3 ]; then warn+=("thread gateway 스키마")
elif [ $schema_rc -ne 0 ]; then echo "  확인 실패 (종료 코드 $schema_rc)"; fi

echo
[ ${#warn[@]} -gt 0 ] && echo "경고: ${warn[*]} (위 내용 참고, --fix 로는 고쳐지지 않습니다)"
if [ ${#bad[@]} -eq 0 ]; then
	if [ ${#warn[@]} -eq 0 ]; then echo "모두 정상입니다."; else echo "서버는 모두 정상입니다. 위 경고를 확인하세요."; fi
	exit 0
fi
if [ $FIX -eq 0 ]; then
	echo "이상: ${bad[*]}"
	echo "다시 띄우려면: ./doctor.sh --fix"
	exit 1
fi

echo "이상 있는 서버를 다시 띄웁니다: ${bad[*]}"
has_bad() { local x; for x in "${bad[@]}"; do [ "$x" = "$1" ] && return 0; done; return 1; }

if has_bad "STT"; then
	for pid in $(lsof -nP -iTCP:"$ZGW_STT_PORT" -sTCP:LISTEN -t 2>/dev/null); do kill "$pid" 2>/dev/null || true; done
fi
if has_bad "TTS"; then
	# 응답 없는 mlx-serve 만 내림 (앱이 띄운 것이어도 앱은 다시 안 띄우므로 start.sh 가 headless 로 띄움)
	for pid in $(lsof -nP -iTCP:"$ZGW_MLX_PORT" -sTCP:LISTEN -t 2>/dev/null); do
		ps -o command= -p "$pid" | grep -q "mlx-serve" && kill "$pid" 2>/dev/null
	done
	for _ in $(seq 1 10); do lsof -nP -iTCP:"$ZGW_MLX_PORT" -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 1; done
fi
if has_bad "지그 음성"; then
	for pid in $(lsof -nP -iTCP:"$ZGW_TTS_PORT" -sTCP:LISTEN -t 2>/dev/null); do
		ps -o command= -p "$pid" | grep -q "server.py" && kill "$pid" 2>/dev/null
	done
	for _ in $(seq 1 10); do lsof -nP -iTCP:"$ZGW_TTS_PORT" -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 1; done
fi
if has_bad "omo 브리지" || { has_bad "omo 연결" && ! has_bad "게이트웨이"; }; then
	pids="$(bridge_pids)"
	if [ -n "$pids" ]; then
		kill -TERM $pids 2>/dev/null
		for _ in $(seq 1 10); do kill -0 $pids 2>/dev/null || break; sleep 1; done
	fi
fi
if has_bad "게이트웨이"; then
	(cd "$ROOT" && docker compose down >/dev/null 2>&1 || true)
fi

"$ROOT/start.sh"
echo
exec "$ROOT/doctor.sh"
