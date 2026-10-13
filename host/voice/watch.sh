#!/usr/bin/env bash
# 음성 설정 감시 루프(개선 71). launchd 에이전트 com.zigmini.voice-watch 가 띄웁니다(host/launchd/install-voice-watch.sh).
#
# ZGW_VOICE_WATCH_INTERVAL 초(기본 2)마다 설정 파일과 마지막 적용 값을 비교해, 다르면 voice.sh apply 를 돌립니다.
# 적용 기록이 없으면 지금 설정을 기록만 하고 서버는 건드리지 않습니다(부팅 때 서버를 띄우는 건 start.sh 몫).
# 파일 이벤트 감시는 쓰지 않습니다(도커 공유 폴더와 원자적 rename 에서 검증되지 않았고 fseventsd 부하 이력이 있음).
# ZGW_VOICE_WATCH_MAX_TICKS 가 0 보다 크면 그만큼 돌고 끝납니다(테스트용).
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
source "$ROOT/host/voice/lib.sh"
interval="${ZGW_VOICE_WATCH_INTERVAL:-2}"
max_ticks="${ZGW_VOICE_WATCH_MAX_TICKS:-0}"
ticks=0

while :; do
	setting="$(voice_read_setting)"
	marker="$(voice_read_marker)"
	if [ -z "$marker" ]; then
		voice_write_marker "$setting" || echo "$(date '+%F %T') 적용 기록을 쓰지 못했습니다: $(voice_marker_file)" >&2
	elif [ "$marker" != "$setting" ]; then
		echo "$(date '+%F %T') 음성 설정 $marker -> $setting 적용"
		"$ROOT/voice.sh" apply || echo "$(date '+%F %T') 적용 실패 (설정 $setting)" >&2
	fi
	ticks=$((ticks + 1))
	if [ "$max_ticks" -gt 0 ] && [ "$ticks" -ge "$max_ticks" ]; then exit 0; fi
	sleep "$interval"
done
