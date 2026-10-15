# 음성 서버 3개(STT, mlx-serve, 지그 음성 TTS)의 켜기/끄기 설정과 시작/정지를 모아 둔 공용 함수입니다(개선 71).
# start.sh, doctor.sh, voice.sh, host/voice/watch.sh 가 source 해서 씁니다. source 만으로는 아무것도 바꾸지 않습니다.
#
# 설정 파일: $ZGW_HOME/gateway-data/voice-setting (한 줄, on 또는 off). 없거나 못 읽거나 다른 값이면 on 입니다.
#            게이트웨이 컨테이너는 같은 파일을 /data/voice-setting 으로 봅니다.
# 적용 기록: $ZGW_HOME/run/voice-applied  마지막으로 서버에 적용한 값. watch.sh 가 설정과 비교합니다.
# 잠금:      $ZGW_HOME/run/voice.lock     시작/정지는 언제나 이 잠금 안에서 합니다(동시에 두 번 띄우지 않음).
#
# 테스트용으로 바꿀 수 있는 값(기본값은 운영 값과 같음):
#   ZGW_STT_PORT(8787) ZGW_MLX_PORT(23244) ZGW_TTS_PORT(23245)
#   ZGW_STT_CMD / ZGW_TTS_CMD ("uv run server.py", host/stt-server, host/tts-server 에서 실행)  MLX_SERVE_BIN
#   ZGW_STT_WAIT(300) ZGW_MLX_WAIT(60) ZGW_TTS_WAIT(300)  준비될 때까지 기다리는 초
#   ZGW_VOICE_STOP_WAIT(10) 정지 뒤 포트가 비기를 기다리는 초, ZGW_VOICE_LOCK_WAIT(900) 잠금을 기다리는 초
#   ZGW_LAUNCHD_DIR(~/Library/LaunchAgents), ZGW_LAUNCHD_NO_LOAD=1 이면 launchctl 을 부르지 않음

export ZGW_HOME="${ZGW_HOME:-$HOME/.zigmini-gateway}"
VOICE_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
VOICE_WATCH_LABEL="com.zigmini.voice-watch"
ZGW_STT_PORT="${ZGW_STT_PORT:-8787}"
ZGW_MLX_PORT="${ZGW_MLX_PORT:-23244}"
ZGW_TTS_PORT="${ZGW_TTS_PORT:-23245}"
MLX_SERVE_BIN="${MLX_SERVE_BIN:-/Applications/MLX Core.app/Contents/MacOS/mlx-serve}"

voice_home() { printf '%s' "${ZGW_HOME:-$HOME/.zigmini-gateway}"; }
voice_setting_file() { printf '%s' "$(voice_home)/gateway-data/voice-setting"; }
voice_marker_file() { printf '%s' "$(voice_home)/run/voice-applied"; }
voice_log_dir() { printf '%s' "$(voice_home)/logs"; }

# 설정 값: off 만 off, 나머지(파일 없음, 못 읽음, 다른 값)는 on.
voice_read_setting() {
	local value=""
	{ read -r value <"$(voice_setting_file)"; } 2>/dev/null || true
	if [ "$value" = off ]; then echo off; else echo on; fi
}

# 마지막 적용 값. 기록이 없으면 빈 문자열.
voice_read_marker() {
	local value=""
	{ read -r value <"$(voice_marker_file)"; } 2>/dev/null || true
	case "$value" in on | off) echo "$value" ;; *) echo "" ;; esac
}

# 같은 폴더의 임시 파일에 쓰고 mv 로 바꿉니다(읽는 쪽이 반쯤 쓴 파일을 보지 않음).
voice_atomic_write() {
	local file="$1" value="$2" tmp=""
	mkdir -p "$(dirname "$file")" && tmp="$(mktemp "$(dirname "$file")/.$(basename "$file").XXXXXX")" &&
		printf '%s\n' "$value" >"$tmp" && chmod 644 "$tmp" && mv -f "$tmp" "$file" && return 0
	[ -n "$tmp" ] && rm -f "$tmp"
	return 1
}

voice_write_setting() {
	case "$1" in on | off) ;; *) echo "음성 설정 값은 on 또는 off 여야 합니다: $1" >&2; return 2 ;; esac
	voice_atomic_write "$(voice_setting_file)" "$1"
}

voice_write_marker() { voice_atomic_write "$(voice_marker_file)" "$1"; }

voice_listening() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }

voice_wait_for() {
	local label="$1" seconds="$2"; shift 2
	for _ in $(seq 1 "$seconds"); do
		if "$@" >/dev/null 2>&1; then echo "  $label 준비됨"; return 0; fi
		sleep 1
	done
	echo "  $label 가 ${seconds}초 안에 준비되지 않았습니다. 로그: $(voice_log_dir)" >&2
	return 1
}

# 잠금: mkdir 은 원자적이라 한 프로세스만 성공합니다. 주인 PID 가 죽었으면 넘겨받습니다.
voice_lock() {
	local dir owner tries=0 max
	dir="$(voice_home)/run/voice.lock"
	max=$(( ${ZGW_VOICE_LOCK_WAIT:-900} * 5 ))
	mkdir -p "$(dirname "$dir")" || return 1
	while ! mkdir "$dir" 2>/dev/null; do
		owner=""
		{ read -r owner <"$dir/pid"; } 2>/dev/null || true
		# 주인이 죽었거나, PID 를 쓰기 전에 죽어 PID 가 계속 비어 있으면(약 5초) 넘겨받습니다.
		if { [ -n "$owner" ] && ! kill -0 "$owner" 2>/dev/null; } || { [ -z "$owner" ] && [ "$tries" -ge 25 ]; }; then
			rm -rf "$dir"
			continue
		fi
		tries=$((tries + 1))
		if [ "$tries" -ge "$max" ]; then
			echo "  음성 서버 잠금($dir)을 ${ZGW_VOICE_LOCK_WAIT:-900}초 안에 얻지 못했습니다 (주인 PID ${owner:-?})" >&2
			return 1
		fi
		sleep 0.2
	done
	echo "$$" >"$dir/pid"
}

# 내가 가진 잠금만 풉니다.
voice_unlock() {
	local dir owner=""
	dir="$(voice_home)/run/voice.lock"
	{ read -r owner <"$dir/pid"; } 2>/dev/null || true
	[ "$owner" = "$$" ] && rm -rf "$dir"
	return 0
}

voice_start_stt() {
	local cmd="${ZGW_STT_CMD:-uv run server.py}" log_dir
	log_dir="$(voice_log_dir)"
	if voice_listening "$ZGW_STT_PORT"; then echo "  이미 실행 중"; return 0; fi
	mkdir -p "$log_dir" || return 1
	# shellcheck disable=SC2086 # cmd 는 공백으로 나눈 명령과 인자입니다.
	(cd "$VOICE_ROOT/host/stt-server" && STT_PORT="$ZGW_STT_PORT" exec nohup $cmd </dev/null >>"$log_dir/stt.log" 2>&1) &
	disown
	voice_wait_for "STT 서버" "${ZGW_STT_WAIT:-300}" curl -sf "http://127.0.0.1:$ZGW_STT_PORT/health" || return 1
}

voice_start_mlx() {
	local log_dir
	log_dir="$(voice_log_dir)"
	if voice_listening "$ZGW_MLX_PORT"; then echo "  이미 실행 중"; return 0; fi
	if [ ! -x "$MLX_SERVE_BIN" ]; then
		echo "  $MLX_SERVE_BIN 이 없어 건너뜀 (음성 답변만 안 됨)" >&2
		return 0
	fi
	mkdir -p "$log_dir" || return 1
	# 앱 번들 안의 라이브러리를 쓰므로 바이너리는 번들 경로 그대로 실행합니다.
	# 옵션은 MLX Core 앱과 같게 두되, 외부망에 열지 않도록 127.0.0.1 에만 묶습니다(키 불필요).
	(exec nohup "$MLX_SERVE_BIN" --serve --port "$ZGW_MLX_PORT" --host 127.0.0.1 --log-level info \
		--model-dir "$HOME/.mlx-serve/models" --model-dir "$HOME/.lmstudio/models" --metrics \
		--pld --pld-draft-len 5 --pld-key-len 3 --mtp --prefix-cache-entries 8 --prefix-cache-disk off \
		--temp 0.8 --top-p 0.95 </dev/null >>"$log_dir/mlx-serve.log" 2>&1) &
	disown
	voice_wait_for "TTS 서버" "${ZGW_MLX_WAIT:-60}" curl -sf "http://127.0.0.1:$ZGW_MLX_PORT/health" || return 1
}

voice_start_tts() {
	local cmd="${ZGW_TTS_CMD:-uv run server.py}" log_dir
	log_dir="$(voice_log_dir)"
	if voice_listening "$ZGW_TTS_PORT"; then echo "  이미 실행 중"; return 0; fi
	mkdir -p "$log_dir" || return 1
	# shellcheck disable=SC2086 # cmd 는 공백으로 나눈 명령과 인자입니다.
	(cd "$VOICE_ROOT/host/tts-server" && TTS_PORT="$ZGW_TTS_PORT" exec nohup $cmd </dev/null >>"$log_dir/tts.log" 2>&1) &
	disown
	voice_wait_for "지그 음성 서버" "${ZGW_TTS_WAIT:-300}" curl -sf "http://127.0.0.1:$ZGW_TTS_PORT/health" || return 1
}

# 세 서버의 제목 줄. 첫 인자가 boot 이면 start.sh 의 단계 번호를 붙입니다.
voice_header() {
	local boot="$1" which="$2"
	case "$which" in
		stt) echo "$([ "$boot" = boot ] && printf '[2/6] ')STT 서버 (mlx-whisper, 포트 $ZGW_STT_PORT)" ;;
		mlx) echo "$([ "$boot" = boot ] && printf '[3/6] ')TTS 서버 (mlx-serve, 포트 $ZGW_MLX_PORT)" ;;
		tts) echo "  지그 음성 서버 (mlx-audio CustomVoice, 목소리 sohee, 포트 $ZGW_TTS_PORT)" ;;
	esac
}

# 세 서버를 차례로 띄웁니다(이미 떠 있으면 건너뜀). 하나라도 준비되지 않으면 그 자리에서 1 을 돌려줍니다.
voice_start_all() {
	local boot="${1:-}"
	voice_header "$boot" stt; voice_start_stt || return 1
	voice_header "$boot" mlx; voice_start_mlx || return 1
	voice_header "$boot" tts; voice_start_tts || return 1
}

# 포트에서 LISTEN 중이고 명령줄에 pattern 이 들어 있는 PID 만 고릅니다.
voice_matching_pids() {
	local port="$1" pattern="$2" pid
	for pid in $(lsof -nP -iTCP:"$port" -sTCP:LISTEN -t 2>/dev/null); do
		ps -o command= -p "$pid" 2>/dev/null | grep -q -- "$pattern" && echo "$pid"
	done
	return 0
}

# 맞는 PID 만 TERM 으로 내리고, 포트에서 사라질 때까지 기다립니다(안 내려가면 KILL). 다른 프로그램은 건드리지 않습니다.
voice_stop_server() {
	local label="$1" port="$2" pattern="$3" pids tries=0 max
	max=$(( ${ZGW_VOICE_STOP_WAIT:-10} * 5 ))
	pids="$(voice_matching_pids "$port" "$pattern")"
	if [ -z "$pids" ]; then
		if voice_listening "$port"; then echo "  $label: 포트 $port 를 다른 프로그램이 쓰고 있어 그대로 둠" >&2
		else echo "  $label: 이미 꺼져 있음"; fi
		return 0
	fi
	# shellcheck disable=SC2086
	kill -TERM $pids 2>/dev/null
	while [ -n "$(voice_matching_pids "$port" "$pattern")" ]; do
		tries=$((tries + 1))
		if [ "$tries" -eq "$max" ]; then
			# shellcheck disable=SC2086
			kill -KILL $(voice_matching_pids "$port" "$pattern") 2>/dev/null
		elif [ "$tries" -ge $((max + 25)) ]; then
			echo "  $label: 포트 $port 의 서버가 내려가지 않았습니다" >&2
			return 1
		fi
		sleep 0.2
	done
	echo "  $label: 꺼짐"
}

# mlx-serve 는 Hermes 도 같이 쓰지만, 음성을 끄면 사용자 결정대로 세 서버를 모두 내립니다.
voice_stop_all() {
	local rc=0
	voice_stop_server "STT 서버" "$ZGW_STT_PORT" "server.py" || rc=1
	voice_stop_server "TTS 서버(mlx-serve)" "$ZGW_MLX_PORT" "mlx-serve" || rc=1
	voice_stop_server "지그 음성 서버" "$ZGW_TTS_PORT" "server.py" || rc=1
	return $rc
}

# 서버 상태: running(/health 응답) | unhealthy(포트만 열림) | stopped
voice_server_state() {
	if curl -sf -m 3 "http://127.0.0.1:$1/health" >/dev/null 2>&1; then echo running
	elif voice_listening "$1"; then echo unhealthy
	else echo stopped; fi
}

# 감시 에이전트 상태(읽기만 함). launchctl 이 없거나 ZGW_LAUNCHD_NO_LOAD=1 이면 등록 여부는 확인하지 않습니다.
voice_watch_state() {
	local plist lc="${ZGW_LAUNCHCTL:-launchctl}" installed loaded
	plist="${ZGW_LAUNCHD_DIR:-$HOME/Library/LaunchAgents}/$VOICE_WATCH_LABEL.plist"
	if [ -f "$plist" ]; then installed="설치됨"; else installed="설치 안 됨"; fi
	if [ "${ZGW_LAUNCHD_NO_LOAD:-}" = 1 ] || ! command -v "$lc" >/dev/null 2>&1; then loaded="로드 확인 안 함"
	elif "$lc" print "gui/$(id -u)/$VOICE_WATCH_LABEL" >/dev/null 2>&1; then loaded="로드됨"
	else loaded="로드 안 됨"; fi
	echo "$VOICE_WATCH_LABEL $installed, $loaded"
}

# 설정을 서버에 맞춥니다. boot(start.sh): off 면 아무것도 띄우지 않고 "꺼짐(설정)" 만 찍습니다.
# apply(voice.sh, watch.sh): off 면 세 서버를 내리고, on 이면 띄웁니다. 어느 쪽이든 적용 값을 기록합니다.
voice_apply() {
	local mode="${1:-apply}" setting rc=0 which
	setting="$(voice_read_setting)"
	voice_lock || return 1
	if [ "$setting" = on ]; then
		voice_start_all "$mode" || rc=1
	elif [ "$mode" = boot ]; then
		for which in stt mlx tts; do voice_header boot "$which"; echo "  꺼짐(설정)"; done
	else
		echo "음성 서버를 끕니다 (mlx-serve 는 Hermes 와 같이 쓰지만 함께 끕니다)"
		voice_stop_all || rc=1
	fi
	voice_write_marker "$setting" || rc=1
	voice_unlock
	return $rc
}
