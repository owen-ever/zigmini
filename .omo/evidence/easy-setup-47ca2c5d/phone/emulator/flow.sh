#!/usr/bin/env bash
# Work 47ca2c5d: the second run, for what windows.md lists under "아직 안 본 것". emulator.sh session calls it after the start; nobody has to press anything.
# NOT RUN YET. Labels marked (guess) come from the research, not from a screen.
set -euo pipefail
cd "$(dirname "$0")"
look() { python3 -I drive.py look "$1" || echo "NO_TEXTS $1"; }
press() { python3 -I drive.py press "$@" || { look "stopped-at-${1// /-}"; echo "FLOW_STOPPED at: $*"; exit 1; }; }
find_row() { python3 -I drive.py find "$@" || { look "stopped-at-row"; echo "FLOW_STOPPED at: $*"; exit 1; }; }
phone() { ./emulator.sh adb shell "$@"; }
wait_for() { python3 -I drive.py wait "$@" || { look "stopped-waiting"; echo "FLOW_STOPPED at: $*"; exit 1; }; }
# Chrome comes back with its list of downloads still open.
open_apk_again() {
	python3 -I drive.py key HOME
	press 20 "Chrome"
	press 20 "zigmini.apk"
}

phone "settings put global window_animation_scale 0; settings put global transition_animation_scale 0; settings put global animator_duration_scale 0"
phone am start -a android.settings.LOCALE_SETTINGS
press 40 "Add a language"
press 40 "Search"
python3 -I drive.py type korean
press 40 "한국어"
press 20 "대한민국"
press 20 "Edit system language list, 한국어(대한민국)"
press 20 "Move up"
press 20 "Change"

python3 -I drive.py key HOME
press 30 "Chrome"
press 60 "로그아웃 상태 유지"
phone am start -a android.intent.action.VIEW -d https://github.com/owen-ever/zigmini/releases/download/v4.2.1-beta/zigmini.apk com.android.chrome
python3 -I drive.py press 20 "나중에" || true
press 40 "무시하고 다운로드"

press 20 "Chrome 맞춤설정 및 제어"
press 20 "다운로드"
press 20 "zigmini.apk"
press 20 "항상 허용"
press 20 "설치"
press 60 "앱 설치 안함"
look 20-after-do-not-install
python3 -I drive.py press 5 "완료" "확인" || true

open_apk_again
press 20 "설치"
press 60 "세부정보 더보기"
look 21-details
# "검사 없이 설치" is a link inside a longer text, so its place is taken from the first run's picture (1080 x 2340).
python3 -I drive.py tap 540,1492
wait_for 60 "앱이 설치됨"
look 22-installed-without-scan
press 20 "열기"
press 40 "허용 안함"
look 23-app-first-screen

open_apk_again
wait_for 20 "업데이트" # (guess)
look 24-update-question
press 20 "업데이트"
wait_for 90 "설치됨" "업데이트됨" "앱 검사" # (guess)
look 25-update-result

phone am start -a android.settings.SETTINGS
find_row "앱"
look 26-settings-apps
find_row "특별한 앱 액세스" "특수 앱 액세스" # (guess)
look 27-special-access
find_row "알 수 없는 앱 설치" # (guess)
look 28-unknown-apps
find_row "Chrome"
look 29-chrome-allowed
press 20 "이 소스에서 가져온 앱 설치 허용" "이 출처 허용" # (guess)
look 30-chrome-not-allowed
echo FLOW_COMPLETE
