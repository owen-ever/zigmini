#!/usr/bin/env bash
# 지그미니 안드로이드 앱 빌드·테스트 (모든 도구는 도커 컨테이너 안에서만 돕니다)
#
#   ./android/build.sh apk         디버그 APK 빌드 → android/dist/zigmini-debug.apk
#   ./android/build.sh test        core 단위 테스트 (프로토콜·채팅 상태)
#   ./android/build.sh test-live   격리된 실제 OMO+게이트웨이를 띄워 Android HTTP/WS 연동 테스트
#   ./android/build.sh screens     화면 렌더 테스트 → android/app/build/screenshots/*.png
#   ./android/build.sh scan        Gradle·Maven 캐시(내려받은 라이브러리)를 ClamAV로 검사
#
# 빌드 도구 이미지가 없으면 먼저 ./android/toolchain/setup.sh 를 실행하세요.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$HERE")"
IMAGE=zigmini-android-toolchain

run() {
	docker run --rm --platform linux/amd64 --memory 3584m \
		-v "$HERE":/work \
		-v zigmini-android-gradle:/gradle-home \
		-v zigmini-android-m2:/root/.m2 \
		-v zigmini-android-home:/root/.android \
		-e ZGW_TEST_LAN -e ZGW_TEST_TRUSTED -e ZGW_TEST_CONTROL \
		-e ZGW_TEST_PENDING_ID -e ZGW_TEST_EXPIRED_ID -e ZGW_TEST_PERMISSION_ID \
		-w /work "$IMAGE" "$@"
}

docker image inspect "$IMAGE" >/dev/null 2>&1 || { echo "빌드 도구 이미지가 없습니다. ./android/toolchain/setup.sh 를 먼저 실행하세요." >&2; exit 1; }

case "${1:-apk}" in
apk)
	run gradle --console=plain :app:assembleDebug
	mkdir -p "$HERE/dist"
	cp "$HERE/app/build/outputs/apk/debug/app-debug.apk" "$HERE/dist/zigmini-debug.apk"
	shasum -a 256 "$HERE/dist/zigmini-debug.apk"
	;;
test)
	run gradle --console=plain :core:test
	;;
test-live)
	evidence="${ZGW_TEST_EVIDENCE_DIR:-$ROOT/.omo/evidence/work-routing-confirmation-inbox/task-10/android-live}"
	mkdir -p "$evidence"
	candidate="${ZGW_OMO_BIN:-/Users/janos/Developer/zigmini-gateway-wt/work-routing-confirmation-inbox-integration/.omo/runtime/omo-5.0.1-task7/node_modules/.bin/omo}"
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
scan)
	docker image inspect zigmini-clamav >/dev/null 2>&1 || docker build -q -t zigmini-clamav -f "$HERE/toolchain/scan.Dockerfile" "$HERE/toolchain" >/dev/null
	docker run --rm -v zigmini-android-gradle:/scan/gradle:ro -v zigmini-android-m2:/scan/m2:ro --entrypoint clamscan zigmini-clamav -r --infected /scan
	;;
*)
	echo "사용법: $0 [apk|test|test-live|screens|scan]" >&2
	exit 2
	;;
esac
