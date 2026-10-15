#!/usr/bin/env bash
# zigmini 게이트웨이 전체 종료 스크립트
#
# 내리는 것:
#   게이트웨이 컨테이너   docker compose down (대화 기록은 ~/.zigmini-gateway/gateway-data 에 남음)
#   omo 브리지            브리지를 끄면 브리지가 띄운 omo 실행 코어도 같이 꺼집니다.
#   STT 서버              8787 포트의 mlx-whisper 서버
#
# Docker Desktop 자체는 다른 컨테이너도 쓰고 있을 수 있어 끄지 않습니다.
# TTS 서버(mlx-serve, 23244)도 Hermes 등이 같이 쓰므로 끄지 않습니다.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
export ZGW_HOME="${ZGW_HOME:-$HOME/.zigmini-gateway}"

# 브리지 PID: 브리지가 남긴 PID 파일 + 18990 포트 주인 중, 실제로 bridge.ts 를 돌리는 bun 만.
# (pkill -f 이름 매칭은 bridge.ts 를 열어 둔 편집기/뷰어까지 죽이므로 쓰지 않음)
bridge_pids() {
	{ cat "$ZGW_HOME/run/omo-bridge.pid" 2>/dev/null; lsof -nP -iTCP:18990 -sTCP:LISTEN -t 2>/dev/null; } | sort -u | while read -r pid; do
		[ -n "$pid" ] && ps -o command= -p "$pid" 2>/dev/null | grep -q "omo-bridge/bridge.ts" && echo "$pid"
	done
}

echo "[1/3] 게이트웨이 컨테이너"
if docker info >/dev/null 2>&1; then
	(cd "$ROOT" && docker compose down) && echo "  종료됨"
else
	echo "  도커가 꺼져 있어 건너뜀"
fi

echo "[2/3] omo 브리지 (+ omo)"
pids="$(bridge_pids)"
if [ -n "$pids" ]; then
	kill -TERM $pids 2>/dev/null
	for _ in $(seq 1 15); do kill -0 $pids 2>/dev/null || break; sleep 1; done
	echo "  종료됨"
else
	echo "  실행 중 아님"
fi

echo "[3/3] STT 서버"
pids="$(lsof -nP -iTCP:8787 -sTCP:LISTEN -t 2>/dev/null || true)"
if [ -n "$pids" ]; then
	for pid in $pids; do
		if ps -o command= -p "$pid" | grep -q "server.py"; then kill "$pid"; else echo "  8787 포트를 다른 프로그램($pid)이 쓰고 있어 건드리지 않음"; fi
	done
	for _ in $(seq 1 10); do lsof -nP -iTCP:8787 -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 1; done
	echo "  종료됨"
else
	echo "  실행 중 아님"
fi

echo "[+] 지그 음성 서버 (23245)"
for pid in $(lsof -nP -iTCP:23245 -sTCP:LISTEN -t 2>/dev/null || true); do
	if ps -o command= -p "$pid" | grep -q "server.py"; then kill "$pid" && echo "  종료됨"; else echo "  23245 포트를 다른 프로그램($pid)이 쓰고 있어 건드리지 않음"; fi
done
