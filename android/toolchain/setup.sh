#!/usr/bin/env bash
# 안드로이드 빌드 도구(도커 이미지)를 만들고, 받은 파일을 ClamAV로 검사합니다.
#
#   ./android/toolchain/setup.sh
#
#   1. 검사기 이미지(zigmini-clamav)   alpine + ClamAV 최신 서명
#   2. 빌드 도구 이미지(zigmini-android-toolchain)   JDK 17 + Android SDK + Gradle (체크섬 고정)
#   3. 이미지 안의 SDK와 Gradle 배포판을 검사기로 검사. 감염 파일이 있으면 이미지를 지우고 실패합니다.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TOOLCHAIN=zigmini-android-toolchain
SCANNER=zigmini-clamav

echo "[1/3] 검사기 이미지"
docker build -q -t "$SCANNER" -f "$HERE/scan.Dockerfile" "$HERE" >/dev/null

echo "[2/3] 빌드 도구 이미지 (amd64 에뮬레이션, 처음엔 오래 걸립니다)"
docker build --platform linux/amd64 -t "$TOOLCHAIN" -f "$HERE/Dockerfile" "$HERE"

echo "[3/3] SDK·Gradle 악성 코드 검사"
set +e
docker run --rm --platform linux/amd64 --entrypoint tar "$TOOLCHAIN" -C /opt -cf - android-sdk gradle \
	| docker run --rm -i --entrypoint sh "$SCANNER" -c 'mkdir -p /scan && tar -xf - -C /scan && clamscan -r --infected /scan'
status=$?
set -e
if [ "$status" -ne 0 ]; then
	echo "  검사 실패 또는 감염 발견(exit $status). 빌드 도구 이미지를 지웁니다." >&2
	docker image rm "$TOOLCHAIN" >/dev/null || true
	exit 1
fi
echo "  검사 통과: 감염 파일 없음"
