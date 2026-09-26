#!/usr/bin/env bash
# 지그미니 안드로이드 앱 빌드·테스트 (모든 도구는 도커 컨테이너 안에서만 돕니다)
#
#   ./android/build.sh apk         디버그 APK 빌드 → android/dist/zigmini-debug.apk
#   ./android/build.sh test        core 단위 테스트 (프로토콜·채팅 상태)
#   ./android/build.sh test-live   임시 게이트웨이(8711/8712, 별도 데이터 폴더, omo 없음)를 띄워 실제 연동 테스트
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
		-e ZGW_TEST_LAN -e ZGW_TEST_TRUSTED \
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
	data="$(mktemp -d -t zgw-android-live)"
	(cd "$ROOT" && ZGW_PORT=8711 ZGW_LAN_PORT=8712 ZGW_DATA_DIR="$data" ZGW_OMO_SESSION_DIR="$data/sessions" ZGW_OMO_URL=ws://127.0.0.1:1 \
		exec bun src/main.ts >"$data/gateway.log" 2>&1) &
	gw=$!
	trap 'kill $gw 2>/dev/null; wait $gw 2>/dev/null; rm -rf "$data"' EXIT
	for _ in $(seq 1 30); do curl -sf -m 1 http://127.0.0.1:8711/api/health >/dev/null && break; sleep 0.5; done
	ZGW_TEST_LAN=http://host.docker.internal:8712 ZGW_TEST_TRUSTED=http://host.docker.internal:8711 \
		run gradle --console=plain :core:test --tests 'dev.zigmini.core.GatewayLiveTest' --rerun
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
