#!/usr/bin/env bash
# 지그미니 안드로이드 앱 빌드·테스트 (모든 도구는 도커 컨테이너 안에서만 돕니다)
#
#   ./android/build.sh apk         디버그 APK 빌드 → android/dist/zigmini-debug.apk
#   ./android/build.sh release     릴리스 서명 APK 빌드 → android/dist/zigmini.apk + sha256 + 서명 인증서(apksigner). 키 설정: ZIGMINI_ANDROID_* 변수 4개(하나라도 없으면 종료 코드 1)
#   ./android/build.sh test        dev 머지 전 Android 검사. CI android job과 같은 Gradle 작업(core 단위 + 앱 Robolectric + 디버그 APK 빌드)
#   ./android/build.sh test-live   격리된 실제 OMO+게이트웨이를 띄워 Android HTTP/WS 연동 테스트
#   ./android/build.sh screens     화면 렌더 테스트 → android/app/build/screenshots/*.png
#   ./android/build.sh app-test [필터]
#                                  앱 Robolectric 테스트를 다시 실행 (필터 예: 'dev.zigmini.app.ChatCopyTest', 반복 실행용)
#   ./android/build.sh mutation [시드]
#                                  작업 상태 배치·왼쪽 밀기 참조 규칙의 변이 테스트 (로컬 전용, dev 머지 직전). 기록 → .omo/evidence/mutation/
#   ./android/build.sh scan        Gradle·Maven 캐시(내려받은 라이브러리)를 ClamAV로 검사
#   ./android/build.sh install <연결IP:포트> [<페어링IP:포트> <코드>]
#                                  무선 디버깅으로 dist APK를 업데이트 설치 (앱 데이터 유지, 제거하지 않음)
#
# 빌드 도구 이미지가 없으면 먼저 ./android/toolchain/setup.sh 를 실행하세요.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
IMAGE=zigmini-android-toolchain

# 공유 Gradle 볼륨(zigmini-android-gradle)은 한 번에 한 컨테이너만 씁니다(버그 53).
# 컨테이너마다 PID·네트워크 공간이 달라 Gradle의 잠금 해제 요청(localhost UDP)이 다른 컨테이너에 닿지 않습니다.
# 그래서 맥 쪽에서 mkdir 잠금으로 컨테이너 실행을 차례로 돌립니다. 잠금 주인 프로세스가 없으면 오래된 잠금으로 보고 지웁니다.
# build.sh가 SIGKILL로 끝나면 컨테이너는 잠금 밖에서 계속 돕니다(버그 67). 그래서 잠금을 얻은 뒤에도
# 이 볼륨을 쓰는 컨테이너가 하나도 없을 때까지 기다립니다. docker ps가 실패하면 컨테이너를 띄우지 않습니다.
GRADLE_VOLUME=zigmini-android-gradle
LOCK="${ZGW_ANDROID_LOCK:-/tmp/zigmini-android-gradle.lock}"
LOCK_TIMEOUT="${ZGW_ANDROID_LOCK_TIMEOUT:-1800}"

acquire_lock() {
	local deadline=$((SECONDS + LOCK_TIMEOUT)) told="" holder users
	while ! mkdir "$LOCK" 2>/dev/null; do
		holder="$(cat "$LOCK/pid" 2>/dev/null || true)"
		if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then
			if mkdir "$LOCK.reap" 2>/dev/null; then
				if [ "$(cat "$LOCK/pid" 2>/dev/null || true)" = "$holder" ]; then
					rm -rf "$LOCK"
					echo "오래된 Android 빌드 잠금을 지웠습니다(주인 PID $holder 없음)." >&2
				fi
				rmdir "$LOCK.reap"
			fi
			continue
		fi
		if [ "$SECONDS" -ge "$deadline" ]; then
			echo "다른 Android 빌드(PID ${holder:-알 수 없음})가 ${LOCK_TIMEOUT}초 넘게 Gradle 볼륨을 쓰고 있습니다. 잠금: $LOCK" >&2
			exit 75
		fi
		if [ -z "$told" ]; then
			echo "다른 Android 빌드(PID ${holder:-알 수 없음})가 끝나기를 기다립니다. 잠금: $LOCK" >&2
			told=1
		fi
		sleep 1
	done
	echo $$ >"$LOCK/pid"
	told=""
	while users="$(volume_users)"; [ -n "$users" ]; do
		if [ "$SECONDS" -ge "$deadline" ]; then
			rm -rf "$LOCK"
			echo "Gradle 볼륨($GRADLE_VOLUME)을 쓰는 컨테이너($users)가 ${LOCK_TIMEOUT}초 안에 끝나지 않았습니다. 컨테이너를 띄우지 않습니다." >&2
			exit 75
		fi
		if [ -z "$told" ]; then
			echo "Gradle 볼륨($GRADLE_VOLUME)을 쓰는 컨테이너($users)가 끝나기를 기다립니다. 강제 종료된 빌드가 남긴 컨테이너일 수 있습니다." >&2
			told=1
		fi
		sleep 1
	done
}

# Gradle 볼륨을 쓰는 실행 중 컨테이너 ID들. docker ps가 실패하면 비어 있지 않은 표시를 돌려줘 기다리게 합니다.
volume_users() {
	local ids
	ids="$(docker ps -q --filter "volume=$GRADLE_VOLUME")" || { echo "확인 실패: docker ps"; return; }
	echo $ids
}

run() {
	local status=0
	# 버그 941: 컴파일한 Gradle은 끝날 때까지 2.7GiB쯤을 쥐고 있습니다. 시험 프로세스와 겹치면 컨테이너의 한도를 넘어 끊기거나, 그
	# 전에 Docker의 4GiB 가상 머신이 차서 멈춥니다. 그래서 앱 시험은 컴파일하는 Gradle이 끝난 뒤에 새 Gradle로 시작합니다.
	case " $* " in *" :app:testDebugUnitTest "*) set -- sh -c 'gradle --console=plain :core:testClasses :app:compileDebugUnitTestKotlin && exec "$@"' sh "$@" ;; esac
	acquire_lock
	docker_run "$@" || status=$?
	rm -rf "$LOCK"
	return "$status"
}

DOCKER_EXTRA=() # release 서명 마운트 등 추가 docker 인자

docker_run() {
	docker run --rm --init --label "zigmini.android.build=$$" --platform linux/amd64 --memory 3584m \
		${DOCKER_EXTRA[@]+"${DOCKER_EXTRA[@]}"} \
		-v "$HERE":/work \
		-v "$GRADLE_VOLUME":/gradle-home \
		-v zigmini-android-m2:/root/.m2 \
		-v zigmini-android-home:/root/.android \
		-e ZGW_TEST_LAN -e ZGW_TEST_TRUSTED -e ZGW_TEST_CONTROL \
		-e ZGW_TEST_PENDING_ID -e ZGW_TEST_EXPIRED_ID -e ZGW_TEST_PERMISSION_ID -e ZGW_TEST_SEED -e ZGW_MUTATION_SEED -e ZGW_MUTANTS \
		-w /work "$IMAGE" "$@"
}

# 버그 568: 데몬에 닿지 못해도 inspect는 실패하므로, 이미지 없음과 나눠 알립니다.
docker info >/dev/null 2>&1 || { echo "Docker가 꺼져 있거나 연결할 수 없습니다. Docker Desktop을 켠 뒤 다시 실행하세요." >&2; exit 1; }
# 버그 740: Docker Desktop은 쉬는 동안 가상 컴퓨터를 끕니다. 그때 inspect는 가상 컴퓨터를 켜지 않고 이미지가 없다고 답합니다.
# image ls는 가상 컴퓨터를 켜고, 이미지가 정말 없을 때만 빈 답을 줍니다.
has_image() { [ -n "$(docker image ls -q "$1:latest")" ]; }
has_image "$IMAGE" || { echo "빌드 도구 이미지가 없습니다. ./android/toolchain/setup.sh 를 먼저 실행하세요." >&2; exit 1; }

# Gradle builds use android; mutation uses mutation. Both retain the shared Gradle volume lock.
# The outer slot is reused. ZGW_HEAVY_SLOTS=off or CI=true disables slot acquisition.
HEAVY_KIND=android
[ "${1:-apk}" != mutation ] || HEAVY_KIND=mutation
case "${1:-apk}" in
apk | test | release | mutation | app-test | notification-test | test-live)
	if [ "${ZGW_HEAVY_SLOT:-}" != "$HEAVY_KIND" ] && [ "${ZGW_HEAVY_SLOTS:-}" != off ] && [ "${CI:-}" != true ]; then
		exec bun "$ROOT/host/heavy-slot.ts" run "$HEAVY_KIND" -- bash "$HERE/build.sh" "$@"
	fi
	;;
esac

case "${1:-apk}" in
apk)
	run gradle --console=plain :app:assembleDebug
	mkdir -p "$HERE/dist"
	cp "$HERE/app/build/outputs/apk/debug/app-debug.apk" "$HERE/dist/zigmini-debug.apk"
	shasum -a 256 "$HERE/dist/zigmini-debug.apk"
	;;
release)
	# 릴리스 서명(Todo 21): 키·비밀번호 파일은 컨테이너에 읽기 전용으로만 마운트하고 저장소·로그에 남기지 않습니다.
	# ZIGMINI_ANDROID_KEYSTORE: 맥의 키 파일 경로 또는 volume:<볼륨>/<파일>(예: volume:zigmini-android-home/debug.keystore)
	for name in ZIGMINI_ANDROID_KEYSTORE ZIGMINI_ANDROID_KEY_ALIAS ZIGMINI_ANDROID_STORE_PASSWORD_FILE ZIGMINI_ANDROID_KEY_PASSWORD_FILE; do
		[ -n "${!name:-}" ] || { echo "릴리스 서명 설정이 없습니다: $name (debug 키로 대신 서명하지 않습니다)" >&2; exit 1; }
	done
	for name in ZIGMINI_ANDROID_STORE_PASSWORD_FILE ZIGMINI_ANDROID_KEY_PASSWORD_FILE; do
		[ -f "${!name}" ] || { echo "비밀번호 파일이 없습니다: $name" >&2; exit 1; }
	done
	keystore="$ZIGMINI_ANDROID_KEYSTORE"
	case "$keystore" in
	volume:*/*)
		volume="${keystore#volume:}"
		DOCKER_EXTRA=(-v "${volume%%/*}":/signing/keystore-volume:ro)
		container_keystore="/signing/keystore-volume/${volume#*/}"
		;;
	*)
		[ -f "$keystore" ] || { echo "키 파일이 없습니다: ZIGMINI_ANDROID_KEYSTORE" >&2; exit 1; }
		DOCKER_EXTRA=(-v "$keystore":/signing/release.keystore:ro)
		container_keystore=/signing/release.keystore
		;;
	esac
	DOCKER_EXTRA+=(-v "$ZIGMINI_ANDROID_STORE_PASSWORD_FILE":/signing/store.pass:ro -v "$ZIGMINI_ANDROID_KEY_PASSWORD_FILE":/signing/key.pass:ro
		-e ZIGMINI_ANDROID_KEYSTORE="$container_keystore" -e ZIGMINI_ANDROID_KEY_ALIAS="$ZIGMINI_ANDROID_KEY_ALIAS"
		-e ZIGMINI_ANDROID_STORE_PASSWORD_FILE=/signing/store.pass -e ZIGMINI_ANDROID_KEY_PASSWORD_FILE=/signing/key.pass)
	run gradle --console=plain :app:assembleRelease
	DOCKER_EXTRA=()
	mkdir -p "$HERE/dist"
	cp "$HERE/app/build/outputs/apk/release/app-release.apk" "$HERE/dist/zigmini.apk"
	shasum -a 256 "$HERE/dist/zigmini.apk"
	run /opt/android-sdk/build-tools/35.0.0/apksigner verify --print-certs /work/dist/zigmini.apk
	;;
test)
	# 작업 목록은 .github/workflows/ci.yml의 android job과 같아야 합니다(버그 68, test/unit/android-ci-parity.test.ts).
	run gradle --console=plain :core:test :app:testDebugUnitTest :app:assembleDebug
	;;
test-live)
	evidence="${ZGW_TEST_EVIDENCE_DIR:-$ROOT/.omo/evidence/work-routing-confirmation-inbox/task-10/android-live}"
	mkdir -p "$evidence"
	candidate="${ZGW_OMO_BIN:-$HOME/.zigmini-gateway/omo/current/node_modules/.bin/omo}"
	if [ ! -x "$candidate" ]; then
		echo "승인된 격리 OMO 실행 파일이 없습니다: $candidate" >&2
		exit 1
	fi
	data="$(mktemp -d -t zgw-android-live)"
	fifo="$data/readiness.fifo"
	mkfifo "$fifo"
	exec 9<>"$fifo"
	fixture=""
	cleanup_live() {
		local exit_status=$?
		trap - EXIT INT TERM
		if [ -n "$fixture" ]; then
			if kill "$fixture" 2>/dev/null; then
				if ! IFS= read -r -t 90 cleaned <&9; then
					echo "Android live fixture teardown acknowledgement timeout" >&2
					exit_status=1
				elif [[ "$cleaned" != 'CLEANED {"ok":true}' ]]; then
					echo "Android live fixture teardown failed: $cleaned" >&2
					exit_status=1
				fi
			fi
			wait "$fixture" || exit_status=1
		fi
		exec 9>&-
		rm -rf "$data"
		exit "$exit_status"
	}
	trap cleanup_live EXIT
	trap 'exit 130' INT
	trap 'exit 143' TERM
	ZGW_ANDROID_READY_FIFO="$fifo" ZGW_TEST_EVIDENCE_DIR="$evidence" ZGW_OMO_BIN="$candidate" \
		bun "$ROOT/test/fixtures/android-inbox-live.ts" >"$evidence/fixture-console.log" 2>&1 &
	fixture=$!
	status=0
	if ! IFS= read -r -t 120 ready <&9; then
		echo "Android live fixture readiness timeout" >&2
		status=1
	elif [[ "$ready" != READY\ * ]]; then
		echo "Unexpected Android live fixture signal: $ready" >&2
		status=1
	else
		json="${ready#READY }"
		eval "$(READY_JSON="$json" bun -e '
			const v = JSON.parse(process.env.READY_JSON);
			const q = (x) => `\047${String(x).replaceAll("\047", "\047\\\047\047")}\047`;
			console.log(`ZGW_TEST_TRUSTED=${q(v.webUrl.replace("127.0.0.1", "host.docker.internal"))}`);
			console.log(`ZGW_TEST_LAN=${q(v.appUrl.replace("127.0.0.1", "host.docker.internal"))}`);
			console.log(`ZGW_TEST_CONTROL=${q(v.controlUrl.replace("127.0.0.1", "host.docker.internal"))}`);
			console.log(`ZGW_TEST_PENDING_ID=${q(v.ids.pending)}`);
			console.log(`ZGW_TEST_EXPIRED_ID=${q(v.ids.expired)}`);
			console.log(`ZGW_TEST_PERMISSION_ID=${q(v.ids.permission)}`);
		')"
		export ZGW_TEST_TRUSTED ZGW_TEST_LAN ZGW_TEST_CONTROL ZGW_TEST_PENDING_ID ZGW_TEST_EXPIRED_ID ZGW_TEST_PERMISSION_ID
		printf 'fixture ready: ephemeral trusted=%s lan=%s control=%s\n' "$ZGW_TEST_TRUSTED" "$ZGW_TEST_LAN" "$ZGW_TEST_CONTROL"
		run gradle --console=plain :core:test --tests 'dev.zigmini.core.GatewayLiveTest' --rerun || status=$?
	fi
	exit "$status"
	;;
screens)
	run gradle --console=plain :app:testDebugUnitTest
	ls -1 "$HERE/app/build/screenshots"
	;;
app-test)
	run gradle --console=plain :app:testDebugUnitTest --rerun ${2:+--tests "$2"}
	;;
notification-test)
	# Focused notification contract, model, notifier and Compose regressions; no APK build or mutation run.
	run gradle --console=plain :core:test --rerun \
		--tests 'dev.zigmini.core.NotificationSettingsApiTest' \
		--tests 'dev.zigmini.core.QuestionNotificationsTest' \
		--tests 'dev.zigmini.core.ReminderTest' \
		:app:testDebugUnitTest --rerun \
		--tests 'dev.zigmini.app.NotificationSettings*' \
		--tests 'dev.zigmini.app.ReminderNotifierTest' \
		--tests 'dev.zigmini.app.StatusGateways*' \
		--tests 'dev.zigmini.app.GatewayIsolationTest' \
		--tests 'dev.zigmini.app.NotifyConnectionsTest' \
		--tests 'dev.zigmini.app.NotifyRoutingGuardTest'
	;;
mutation)
	export ZGW_MUTATION_SEED="${2:-${ZGW_MUTATION_SEED:-}}"
	evidence="${ZGW_MUTATION_EVIDENCE_DIR:-$ROOT/.omo/evidence/mutation}"
	logs="$HERE/app/build/mutation"
	mkdir -p "$evidence"
	rm -f "$logs"/*.txt
	status=0
	run gradle --console=plain :app:testDebugUnitTest -PzgwMutation --rerun ${3:+--tests "$3"} || status=$?
	for log in "$logs"/*.txt; do
		[ -f "$log" ] || continue
		# 버그 610: 시드는 증거 파일 이름에 들어갑니다. 그래서 기록마다 `seed=<시드>` 줄은 하나여야 합니다.
		# 줄이 없거나 둘 이상이면(이름에 줄바꿈이 들어감) 복사하지 않고 실패로 알립니다. 기록은 $logs에 남습니다.
		seed="$(sed -n 's/^seed=\([0-9-]*\).*/\1/p' "$log")"
		if [[ ! "$seed" =~ ^-?[0-9]+$ ]]; then
			echo "변이 기록 $log 에 seed= 줄이 하나가 아닙니다(버그 610). 증거로 복사하지 않습니다." >&2
			[ "$status" -ne 0 ] || status=1
			continue
		fi
		out="$evidence/android-$(basename "$log" .txt)-$(date +%Y%m%d-%H%M%S)-seed$seed.txt"
		cp "$log" "$out"
		echo "변이 테스트 기록: $out"
	done
	exit "$status"
	;;
scan)
	has_image zigmini-clamav || docker build -q -t zigmini-clamav -f "$HERE/toolchain/scan.Dockerfile" "$HERE/toolchain" >/dev/null
	docker run --rm -v zigmini-android-gradle:/scan/gradle:ro -v zigmini-android-m2:/scan/m2:ro --entrypoint clamscan zigmini-clamav -r --infected /scan
	;;
install)
	# adb 키는 맥의 ~/.android(redacted@redacted)를 씁니다. 폰의 '페어링된 기기'에는 이 키 이름이 보입니다.
	# 빌드용 볼륨(zigmini-android-home)의 키는 컨테이너 호스트 이름으로 만들어져 쓰지 않습니다.
	# adb는 폰에 보낼 이름을 adbkey.pub가 아니라 실행 환경의 LOGNAME@호스트 이름으로 만듭니다.
	# 그래서 컨테이너에 맥의 사용자 이름과 호스트 이름을 줍니다(없으면 '@컨테이너ID'로 보입니다).
	# adb 서버는 이 컨테이너 안에서만 살기 때문에 페어링·연결·설치를 한 번에 합니다.
	[ $# -eq 2 ] || [ $# -eq 4 ] || { echo "사용법: $0 install <연결IP:포트> [<페어링IP:포트> <코드>]" >&2; exit 2; }
	[ -f "$HOME/.android/adbkey" ] || { echo "$HOME/.android/adbkey 가 없습니다." >&2; exit 1; }
	[ -f "$HERE/dist/zigmini-debug.apk" ] || { echo "android/dist/zigmini-debug.apk 가 없습니다. 먼저 $0 apk 를 실행하세요." >&2; exit 1; }
	shasum -a 256 "$HERE/dist/zigmini-debug.apk"
	docker run --rm --platform linux/amd64 \
		--hostname "$(hostname -s)" -e LOGNAME="$(id -un)" -e USER="$(id -un)" \
		-v "$HOME/.android":/root/.android \
		-v "$HERE/dist":/apk:ro \
		-e ADB_CONNECT="$2" -e ADB_PAIR="${3:-}" -e ADB_CODE="${4:-}" \
		--entrypoint sh "$IMAGE" -c '
			adb=/opt/android-sdk/platform-tools/adb
			echo "폰에 보일 adb 키 이름: $($adb pubkey /root/.android/adbkey | awk "{print \$2}")"
			status=0
			if [ -n "$ADB_PAIR" ]; then $adb pair "$ADB_PAIR" "$ADB_CODE" || status=1; fi
			if [ $status -eq 0 ]; then $adb connect "$ADB_CONNECT"; fi
			if [ $status -eq 0 ] && [ "$($adb -s "$ADB_CONNECT" get-state 2>/dev/null)" != device ]; then
				echo "폰이 연결되지 않았습니다. 무선 디버깅 화면의 IP 주소 및 포트와 페어링 여부를 확인하세요." >&2
				status=1
			fi
			if [ $status -eq 0 ]; then $adb -s "$ADB_CONNECT" install -r /apk/zigmini-debug.apk || status=1; fi
			if [ $status -eq 0 ]; then $adb -s "$ADB_CONNECT" shell dumpsys package dev.zigmini.app | grep -E "versionName|versionCode"; fi
			$adb kill-server >/dev/null 2>&1
			exit $status
		'
	;;
*)
	echo "사용법: $0 [apk|test|release|test-live|screens|app-test|mutation|scan|install]" >&2
	exit 2
	;;
esac
