#!/usr/bin/env bash
# omo 브리지 재시작 (브리지 코드 변경이나 OMO 버전 교체를 운영에 적용할 때)
#
#   host/omo-bridge/restart.sh             게이트웨이가 바쁘면 거부합니다.
#   host/omo-bridge/restart.sh --force     바빠도 재시작합니다. 진행 중인 턴은 끊깁니다.
#   host/omo-bridge/restart.sh --delay 30  30초 뒤에 재시작합니다(웹 지그의 OMO가 직접 부를 때 자기 턴을 끝낼 시간).
#
# 브리지를 다시 띄우면 브리지가 띄운 OMO도 다시 뜹니다. OMO는 ~/.zigmini-gateway/omo/current 를 씁니다.
# 새 브리지가 준비되면 이전 OMO 버전의 유휴 RPC 호스트 데몬을 멈춥니다(host/omo-bridge/rpc-host-gc.ts).
# ZGW_OMO_BIN 은 넘기지 않습니다. 게이트웨이 컨테이너는 그대로 두고 새 브리지에 다시 붙습니다.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export ZGW_HOME="${ZGW_HOME:-$HOME/.zigmini-gateway}"
BUN="${BUN:-$(command -v bun || echo /opt/homebrew/bin/bun)}"
LOG="$ZGW_HOME/logs/bridge-restart.log"
source "$ROOT/host/omo-bridge/source-hash.sh"

force=0
delay=0
while [ $# -gt 0 ]; do
	case "$1" in
		--force) force=1 ;;
		--delay) delay="$2"; shift ;;
		*) echo "알 수 없는 인자: $1" >&2; exit 2 ;;
	esac
	shift
done

mkdir -p "$ZGW_HOME/logs"
exec > >(tee -a "$LOG") 2>&1
stamp() { date '+%F %T'; }

health="$(curl -s -m 3 http://127.0.0.1:8700/api/health || true)"
if printf '%s' "$health" | grep -q '"busy":true' && [ "$force" -eq 0 ]; then
	echo "[$(stamp)] 게이트웨이가 작업 중이라 재시작하지 않습니다: $health"
	echo "  작업이 끝난 뒤 다시 실행하거나, 진행 중인 턴을 끊어도 되면 --force 를 붙이세요."
	exit 1
fi

echo "[$(stamp)] restart scheduled (${delay}s) from $ROOT"
sleep "$delay"

pids=$({ cat "$ZGW_HOME/run/omo-bridge.pid"; lsof -nP -iTCP:18990 -sTCP:LISTEN -t; } 2>/dev/null | sort -u | while read -r p; do
	[ -n "$p" ] && ps -o command= -p "$p" 2>/dev/null | grep -q omo-bridge/bridge.ts && echo "$p"
done)
echo "[$(stamp)] stopping bridge pids: ${pids:-none}"
if [ -n "$pids" ]; then
	kill -TERM $pids
	for _ in $(seq 1 30); do kill -0 $pids 2>/dev/null || break; sleep 1; done
fi
for _ in $(seq 1 15); do lsof -nP -iTCP:18990 -sTCP:LISTEN >/dev/null 2>&1 || break; sleep 1; done

cd "$ROOT"
env -i HOME="$HOME" USER="$USER" LOGNAME="$USER" SHELL=/bin/zsh LANG=en_US.UTF-8 TMPDIR="${TMPDIR:-/tmp}" PATH="$PATH" ZGW_HOME="$ZGW_HOME" ZGW_SCHEMA_GUARD=warn \
	nohup "$BUN" host/omo-bridge/bridge.ts </dev/null >>"$ZGW_HOME/logs/bridge.log" 2>&1 &
disown

for _ in $(seq 1 90); do lsof -nP -iTCP:18990 -sTCP:LISTEN >/dev/null 2>&1 && break; sleep 1; done
echo "[$(stamp)] bridge listening: $(lsof -nP -iTCP:18990 -sTCP:LISTEN -t | head -1)"
for _ in $(seq 1 60); do curl -sf -m 2 http://127.0.0.1:8700/api/health | grep -q '"omo":"ready"' && break; sleep 1; done
health="$(curl -s -m 2 http://127.0.0.1:8700/api/health || true)"
echo "[$(stamp)] gateway health: $health"
printf '%s' "$health" | grep -q '"omo":"ready"' || { echo "[$(stamp)] 게이트웨이가 OMO에 다시 붙지 못했습니다." >&2; exit 1; }
# 버그 62: 운영 omo/current 가 아닌 버전의 분리된 RPC 호스트 데몬 중 연결된 클라이언트가 없는 것만 멈춥니다. 실패해도 재시작은 끝난 것입니다.
echo "[$(stamp)] old OMO RPC host daemons"
"$BUN" "$ROOT/host/omo-bridge/rpc-host-gc.ts" stop || echo "[$(stamp)] 이전 버전 RPC 호스트 데몬 정리가 실패했습니다(브리지 재시작은 완료)." >&2
bridge_source_hash "$ROOT" >"$ZGW_HOME/run/bridge-source.sha256"
echo "[$(stamp)] done"
