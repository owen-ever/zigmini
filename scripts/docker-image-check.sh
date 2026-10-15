#!/usr/bin/env bash
# Docker 이미지 회귀 검사 (npm 배포 전환 계획 Todo 39, IS-17)
#
#   bash scripts/docker-image-check.sh
#
#   1. 빌드      zigmini-gateway:qa-<시각> 이미지를 만듭니다. 운영 태그 dev, previous 는 쓰지 않습니다.
#   2. 실행      zigmini-qa-<시각> 컨테이너를 시험 포트(웹 18780, 앱 18781)와 임시 데이터 폴더로 띄웁니다.
#   3. 확인      /api/health 가 200 이고 ok 필드가 있는지, 컨테이너 안에서 /version 채팅 답과 같은 함수
#                (createVersionReport)가 패키지 버전과 OMO 고정 버전을 보이는지 봅니다.
#   4. 정리      컨테이너, 이미지, 임시 폴더를 지웁니다. 실패해도 정리합니다.
#
# 운영 컨테이너, 이미지 태그, 볼륨, compose 프로젝트는 건드리지 않습니다. docker compose 를 쓰지 않습니다.
# Dockerfile 이 읽는 파일 구조(Todo 3 전후)를 따로 가정하지 않고, 지금 트리의 Dockerfile 을 그대로 빌드합니다.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1

STAMP="$(date +%Y%m%d%H%M%S)"
IMAGE="zigmini-gateway:qa-$STAMP"
NAME="zigmini-qa-$STAMP"
DATA="/tmp/zigmini-qa-39-$STAMP"
WEB_PORT=18780
APP_PORT=18781
UNUSED_PORT=18782

fail() {
	echo "실패: $*" >&2
	exit 1
}

cleanup() {
	local rc=$?
	docker rm -f "$NAME" >/dev/null 2>&1
	docker rmi -f "$IMAGE" >/dev/null 2>&1
	rm -rf "$DATA"
	if [ -n "$(docker ps -a -q --filter "name=$NAME" 2>/dev/null)" ] || [ -n "$(docker images -q "$IMAGE" 2>/dev/null)" ]; then
		echo "실패: 정리 뒤에도 $NAME 컨테이너 또는 $IMAGE 이미지가 남았습니다." >&2
		rc=1
	fi
	exit "$rc"
}
trap cleanup EXIT

json_field() {
	sed -n "s/.*\"$2\": *\"\\([^\"]*\\)\".*/\\1/p" "$1" | head -1
}

# region checks
PKG_VERSION="$(json_field package.json version)"
if [ -f src/engine/compat.json ]; then COMPAT=src/engine/compat.json; else COMPAT=test/contract/compat.json; fi
OMO_PIN="$(json_field "$COMPAT" omo)"
[ -n "$PKG_VERSION" ] || fail "package.json 에서 버전을 읽지 못했습니다."
[ -n "$OMO_PIN" ] || fail "$COMPAT 에서 OMO 고정 버전을 읽지 못했습니다."

docker info >/dev/null 2>&1 || fail "Docker 데몬에 연결하지 못했습니다."

echo "[1/4] 이미지 빌드 $IMAGE"
docker build -t "$IMAGE" --build-arg "ZGW_BUILD_SHA=qa-$STAMP" . || fail "docker build 가 실패했습니다."

echo "[2/4] 컨테이너 실행 $NAME (웹 $WEB_PORT, 앱 $APP_PORT)"
mkdir -p "$DATA/secrets" && chmod 777 "$DATA" || fail "임시 데이터 폴더를 만들지 못했습니다."
echo qa-not-a-secret >"$DATA/secrets/omo-ws-token" && : >"$DATA/secrets/notion-token" || fail "시험용 토큰 파일을 만들지 못했습니다."
# compose.yaml 의 호스트 경로 변수(ZGW_OMO_CWD, ZGW_OMO_CHECK_CWD, ZGW_OMO_SESSION_DIR, ZGW_MEDIA_HOST_DIR)는 일부러 빼는데, 운영 홈 폴더를 읽지 않기 위해서입니다.
docker run -d --name "$NAME" \
	-p "127.0.0.1:$WEB_PORT:8700" -p "127.0.0.1:$APP_PORT:8701" \
	-e ZGW_LAN_PORT=8701 -e ZGW_OMO_TOKEN_FILE=/run/secrets/omo-ws-token \
	-e "ZGW_OMO_URL=ws://host.docker.internal:$UNUSED_PORT" \
	-e ZGW_OMO_PERMISSION_PRESET=full-access \
	-e ZGW_STT_PROVIDER=openai-compatible -e "ZGW_STT_BASE_URL=http://host.docker.internal:$UNUSED_PORT/v1" -e ZGW_STT_LANGUAGE=ko \
	-e ZGW_TTS_PROVIDER=openai-compatible -e "ZGW_TTS_BASE_URL=http://host.docker.internal:$UNUSED_PORT/v1" \
	-e ZGW_TTS_MODEL=Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit -e ZGW_TTS_LANGUAGE=korean -e ZGW_TTS_VOICE=sohee \
	-v "$DATA:/data" \
	-v "$DATA/secrets/omo-ws-token:/run/secrets/omo-ws-token:ro" -v "$DATA/secrets/notion-token:/run/secrets/notion-token:ro" \
	"$IMAGE" >/dev/null || fail "docker run 이 실패했습니다."

echo "[3/4] 확인"
healthy=""
for _ in $(seq 1 40); do
	code="$(curl -s -m 2 -o "$DATA/health.json" -w '%{http_code}' "http://127.0.0.1:$WEB_PORT/api/health" 2>/dev/null)"
	if [ "$code" = "200" ] && grep -q '"ok"' "$DATA/health.json"; then healthy=1; break; fi
	sleep 1
done
[ -n "$healthy" ] || { docker logs --tail 20 "$NAME" >&2 2>&1; fail "/api/health 가 40초 안에 200 과 ok 필드를 주지 않았습니다. (마지막 응답 코드 ${code:-없음})"; }
echo "  /api/health: 200 $(head -c 200 "$DATA/health.json")"

report="$(docker exec "$NAME" bun -e '
const { createVersionReport } = await import("/app/src/version.ts");
const report = createVersionReport({
	omoStatus: () => "disconnected",
	protocolInfo: () => null,
	latest: { get: async () => ({ error: "offline" }) },
	build: process.env.ZGW_BUILD_SHA,
});
console.log(await report());
')" || fail "컨테이너 안에서 createVersionReport 를 실행하지 못했습니다."
echo "$report" | sed 's/^/  /'
echo "$report" | grep -qF "게이트웨이: $PKG_VERSION " || fail "버전 답에 패키지 버전 $PKG_VERSION 이 없습니다."
echo "$report" | grep -qF "고정 omo $OMO_PIN" || fail "버전 답에 OMO 고정 버전 $OMO_PIN 이 없습니다."
# endregion checks

echo "[4/4] 정리"
echo "통과: 패키지 버전 $PKG_VERSION, OMO 고정 버전 $OMO_PIN"
