#!/usr/bin/env bash
# The composer of the app on a Windows gateway, pressed in order on an emulator that is already up (BOOTED of emulator.sh session).
#   presses.sh <folder with emulator.sh and drive.py> <raw folder of drive.py> <apk>
# It installs the app anew, so it goes before or after the other checks and not between them. It ends with ATTACH_PASS or ATTACH_FAIL.
# Pictures to look at: attach-3-press.before.png and attach-6-press-ko.before.png show the toast, which a window dump does not hold.
set -uo pipefail
tools="${1:?folder with emulator.sh and drive.py}"; raw="${2:?raw folder of drive.py}"; apk="${3:?apk}"
here="$(cd "$(dirname "$0")" && pwd)"; port=18797; pkg=dev.zigmini.app; failed=0
drive() { python3 -I "$tools/drive.py" "$@"; }
device() { "$tools/emulator.sh" adb "$@"; }
must() { "$@" || { echo "ATTACH_FAIL at: $*"; exit 1; }; }
check() { local name="$1"; shift; python3 -I "$here/check.py" "$raw/$name.xml" "$@" || failed=1; }
as() { curl -fsS -X POST "http://127.0.0.1:$port/as?os=$1&lang=$2"; echo; }

bun "$here/gateway.ts" "$port" & gateway=$!
trap 'kill "$gateway" 2>/dev/null; wait "$gateway" 2>/dev/null' EXIT
must curl -fsS --retry 20 --retry-connrefused --retry-delay 1 -o /dev/null "http://127.0.0.1:$port/api/settings/language"

mkdir -p "$raw"
device uninstall "$pkg" >/dev/null 2>&1
must device install "$apk"
must device shell pm grant "$pkg" android.permission.POST_NOTIFICATIONS
device shell dumpsys deviceidle whitelist "+$pkg" >/dev/null
must device shell am start -W -n "$pkg/.MainActivity"
must drive wait 60 "Gateway address"
must drive tap "Gateway address"; must drive type "http://10.0.2.2:$port"; must drive key BACK
must drive tap "Paste the enrollment text"; must drive type aaaaaaaaaaaaaaaaaaaa; must drive key BACK
must drive tap Enroll

# 1. At rest there is no sentence about files.
must drive wait 60 "Attach or refer"
must drive look attach-1-rest
check attach-1-rest "on:Attach or refer" "none:not supported" "none:Mac documents" "none:does not work on Windows"
# 2. The menu: the file row is switched off, the three others are not.
must drive tap "Attach or refer"; must drive wait 10 "Attach a Mac file"
must drive look attach-2-menu
check attach-2-menu "off:Attach a Mac file" "on:Attach photos" "on:Refer to a message" "on:Pick a skill or command"
# 3. A press closes the menu and shows the toast. The picture comes right after the press.
must drive tap "Attach a Mac file"
must drive look attach-3-press
check attach-3-press "none:Attach a Mac file" "none:Mac documents"
# 4. A typed @ stays text and brings no notice.
must drive tap "Send a message"; must drive type "@notes"
must drive look attach-4-typed
check attach-4-typed "none:does not support Mac"
must drive key BACK
# 5. and 6. The same in Korean, after a new connection.
as windows ko; must drive wait 60 "첨부와 참조"
must drive tap "첨부와 참조"; must drive wait 10 "Mac 파일 첨부"
must drive look attach-5-menu-ko
check attach-5-menu-ko "off:Mac 파일 첨부" "on:사진 첨부"
must drive tap "Mac 파일 첨부"
must drive look attach-6-press-ko
# 7. The same address on a Mac has the row as ever.
as mac en; must drive wait 60 "Attach or refer"
must drive tap "Attach or refer"; must drive wait 10 "Attach a Mac file"
must drive look attach-7-mac-menu
check attach-7-mac-menu "on:Attach a Mac file" "on:Attach photos"
must drive key BACK

[ "$failed" = 0 ] && echo ATTACH_PASS || { echo ATTACH_FAIL; exit 1; }
