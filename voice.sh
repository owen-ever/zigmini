#!/usr/bin/env bash
# 음성 기능(STT 8787, mlx-serve 23244, 지그 음성 23245)을 켜고 끄는 스크립트입니다(개선 71).
#
#   ./voice.sh on      설정을 on 으로 쓰고 세 서버를 바로 띄웁니다(준비될 때까지 기다림).
#   ./voice.sh off     설정을 off 로 쓰고 세 서버를 바로 내립니다. 웹과 앱은 음성 버튼을 숨깁니다.
#   ./voice.sh status  설정, 서버별 상태, 감시 에이전트(com.zigmini.voice-watch) 상태를 보여 줍니다.
#   ./voice.sh apply   지금 설정에 맞춰 서버를 띄우거나 내립니다. host/voice/watch.sh 가 씁니다.
#
# mlx-serve 는 Hermes 도 같이 씁니다. 하나의 설정으로 세 서버를 다루므로 off 는 mlx-serve 도 내립니다(사용자 결정).
# 게이트웨이와 omo 브리지는 다시 띄우지 않습니다. 웹 설정 화면에서 바꾼 값은 watch.sh 가 2초 안에 적용합니다.
set -uo pipefail
export ZGW_HOME="${ZGW_HOME:-$HOME/.zigmini-gateway}"

ROOT="$(cd "$(dirname "$0")" && pwd)"
source "$ROOT/host/voice/lib.sh"
trap voice_unlock EXIT

usage() {
	echo "사용법: ./voice.sh on | off | status | apply" >&2
	exit 2
}

state_label() {
	case "$1" in
		running) echo "실행 중" ;;
		unhealthy) echo "응답 없음(포트만 열림)" ;;
		*) echo "멈춤" ;;
	esac
}

[ $# -eq 1 ] || usage
case "$1" in
	on | off)
		voice_write_setting "$1" || { echo "음성 설정을 쓰지 못했습니다: $(voice_setting_file)" >&2; exit 1; }
		echo "음성 설정: $1"
		voice_apply apply
		;;
	apply)
		voice_apply apply
		;;
	status)
		echo "음성 설정      $(voice_read_setting) ($(voice_setting_file))"
		echo "STT 서버       $(state_label "$(voice_server_state "$ZGW_STT_PORT")") (포트 $ZGW_STT_PORT)"
		echo "TTS 서버       $(state_label "$(voice_server_state "$ZGW_MLX_PORT")") (mlx-serve, 포트 $ZGW_MLX_PORT)"
		echo "지그 음성 서버 $(state_label "$(voice_server_state "$ZGW_TTS_PORT")") (포트 $ZGW_TTS_PORT)"
		echo "감시           $(voice_watch_state)"
		;;
	*) usage ;;
esac
