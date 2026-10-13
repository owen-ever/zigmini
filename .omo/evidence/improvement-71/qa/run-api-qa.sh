#!/usr/bin/env bash
# Improvement 71 isolated QA (work bbbd1dbb). Own temp ZGW_HOME, own ports (30000-60000), fake voice servers.
# Never touches 8787/23244/23245/18990/8700/8701 or the production DB. Usage: run-api-qa.sh <out-dir>
set -uo pipefail
WT="$(cd "$(dirname "$0")/../../../.." && pwd)"
OUT="$1"; mkdir -p "$OUT"
TMP="$(mktemp -d /tmp/zgw-qa71-XXXX)"
echo "$TMP" > "$OUT/tmpdir.txt"
free_port() { python3 -c 'import socket,random
while True:
    p=random.randint(30000,60000)
    if p in (8787,23244,23245,18990,8700,8701): continue
    s=socket.socket()
    try: s.bind(("127.0.0.1",p)); s.close(); print(p); break
    except OSError: pass'; }
GW=$(free_port); STT=$(free_port); MLX=$(free_port); TTS=$(free_port)
echo "ports gateway=$GW stt=$STT mlx=$MLX tts=$TTS" | tee "$OUT/ports.txt"
for p in $GW $STT $MLX $TTS; do case $p in 8787|23244|23245|18990|8700|8701) echo "unsafe port $p"; exit 9;; esac; done
export ZGW_HOME="$TMP/zgw" ZGW_STT_PORT=$STT ZGW_MLX_PORT=$MLX ZGW_TTS_PORT=$TTS
export ZGW_STT_CMD="python3 $WT/.omo/evidence/improvement-71/qa/fake/server.py" ZGW_TTS_CMD="python3 $WT/.omo/evidence/improvement-71/qa/fake/server.py"
export MLX_SERVE_BIN="$WT/test/fixtures/voice-fakes/mlx-serve" ZGW_STT_WAIT=15 ZGW_MLX_WAIT=15 ZGW_TTS_WAIT=15 ZGW_VOICE_STOP_WAIT=5
export ZGW_LAUNCHD_DIR="$TMP/LaunchAgents" ZGW_LAUNCHD_NO_LOAD=1 QA_FAKE_LOG="$TMP/fake-calls.log"
mkdir -p "$ZGW_HOME/gateway-data" "$TMP/data"
echo test-token > "$TMP/omo-token"
echo "== voice.sh on (start fakes)" | tee "$OUT/voice-sh.txt"
"$WT/voice.sh" on 2>&1 | tee -a "$OUT/voice-sh.txt"
"$WT/voice.sh" status 2>&1 | tee -a "$OUT/voice-sh.txt"
( cd "$WT" && ZGW_PORT=$GW ZGW_HOST=127.0.0.1 ZGW_LAN_PORT=0 ZGW_DATA_DIR="$TMP/data" ZGW_VOICE_SETTING_FILE="$ZGW_HOME/gateway-data/voice-setting" \
  ZGW_OMO_URL=ws://127.0.0.1:9 ZGW_OMO_TOKEN_FILE="$TMP/omo-token" ZGW_OMO_SESSION_DIR="$TMP/sessions" ZGW_NOTION_TOKEN_FILE="$TMP/none" \
  ZGW_STT_BASE_URL=http://127.0.0.1:$STT/v1 ZGW_TTS_BASE_URL=http://127.0.0.1:$TTS/v1 ZGW_SCHEDULE_FILE="$TMP/schedule.json" \
  exec bun src/main.ts ) > "$OUT/gateway.log" 2>&1 &
echo $! > "$TMP/gateway.pid"
for i in $(seq 1 60); do curl -sf "http://127.0.0.1:$GW/api/health" >/dev/null && break; sleep 0.5; done
GPID=$(lsof -nP -iTCP:$GW -sTCP:LISTEN -t | head -1); echo "gateway listener pid $GPID" | tee -a "$OUT/ports.txt"
probe() { # label
  local f="$OUT/api-$1.txt"; : > "$f"
  { echo "### GET /api/health"; curl -si "http://127.0.0.1:$GW/api/health"; echo
    echo "### GET /api/settings/voice"; curl -si "http://127.0.0.1:$GW/api/settings/voice"; echo
    echo "### POST /api/tts"; curl -si -H 'content-type: application/json' -d '{"text":"안녕"}' "http://127.0.0.1:$GW/api/tts" | head -c 600; echo
    echo "### POST /api/tts/summary"; curl -si -m 10 -H 'content-type: application/json' -d '{"text":"안녕"}' "http://127.0.0.1:$GW/api/tts/summary" | head -c 600; echo
    echo "### POST /api/transcribe"; printf 'RIFF0000' > "$TMP/a.wav"; curl -si -F "audio=@$TMP/a.wav" "http://127.0.0.1:$GW/api/transcribe"; echo
    echo "### POST /api/voice"; curl -si -m 10 -F "audio=@$TMP/a.wav" "http://127.0.0.1:$GW/api/voice?conv=main" | head -c 600; echo
    echo "### fake server calls so far"; cat "$QA_FAKE_LOG" 2>/dev/null | grep -v health || true
  } >> "$f" 2>&1
  echo "gateway pid now $(lsof -nP -iTCP:$GW -sTCP:LISTEN -t | head -1)" >> "$f"
}
probe 1-on
: > "$QA_FAKE_LOG"
echo "== voice.sh off" | tee -a "$OUT/voice-sh.txt"
"$WT/voice.sh" off 2>&1 | tee -a "$OUT/voice-sh.txt"
"$WT/voice.sh" status 2>&1 | tee -a "$OUT/voice-sh.txt"
probe 2-off-by-voice-sh
echo "== web PUT on (watcher applies)" | tee -a "$OUT/voice-sh.txt"
ZGW_VOICE_WATCH_INTERVAL=0.5 ZGW_VOICE_WATCH_MAX_TICKS=60 "$WT/host/voice/watch.sh" > "$OUT/watch.log" 2>&1 &
WATCH=$!
curl -si -X PUT -H 'content-type: application/json' -d '{"enabled":true}' "http://127.0.0.1:$GW/api/settings/voice" | tee "$OUT/put-on.txt"
for i in $(seq 1 60); do curl -sf "http://127.0.0.1:$TTS/health" >/dev/null && curl -sf "http://127.0.0.1:$STT/health" >/dev/null && break; sleep 0.5; done
"$WT/voice.sh" status 2>&1 | tee -a "$OUT/voice-sh.txt"
probe 3-on-by-web-put
echo "== web PUT off (watcher stops servers)" | tee -a "$OUT/voice-sh.txt"
curl -si -X PUT -H 'content-type: application/json' -d '{"enabled":false}' "http://127.0.0.1:$GW/api/settings/voice" | tee "$OUT/put-off.txt"
for i in $(seq 1 60); do lsof -nP -iTCP:$TTS -sTCP:LISTEN >/dev/null || break; sleep 0.5; done
"$WT/voice.sh" status 2>&1 | tee -a "$OUT/voice-sh.txt"
: > "$QA_FAKE_LOG"
probe 4-off-by-web-put
kill $WATCH 2>/dev/null; wait $WATCH 2>/dev/null
echo "GW=$GW" > "$OUT/env.txt"; echo "TMP=$TMP" >> "$OUT/env.txt"
echo "QA_API_DONE gateway still running on $GW (pid $(cat $TMP/gateway.pid)) for the screenshot step"
