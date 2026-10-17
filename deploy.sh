#!/usr/bin/env bash
# 게이트웨이 컨테이너 배포 (검사부터 교체까지 한 번에)
#
#   ./deploy.sh
#
#   1. 검사      의존성 설치(bun.lock 그대로) + 타입 검사 + 단위 테스트. 실패하면 멈추고, 떠 있는 컨테이너는 그대로 둡니다.
#   2. 빌드      마지막 배포 뒤 코드가 바뀌었을 때만 새 이미지를 만듭니다. 이 동안 기존 컨테이너는 계속 동작합니다.
#   3. 교체      새 이미지로 컨테이너를 다시 띄웁니다 (몇 초 끊김).
#   4. 헬스체크  새 컨테이너가 응답하고 omo 까지 붙는지 확인하고, 실패하면 이전 이미지로 되돌립니다.
#
# 웹 게이트웨이로 일하던 omo 가 이 스크립트를 돌려도 됩니다. 게이트웨이는 다시 뜨면서
# 진행 중이던 작업에 다시 붙어 이어서 받습니다.
set -euo pipefail
export ZGW_HOME="${ZGW_HOME:-$HOME/.zigmini-gateway}"

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
source "$ROOT/host/omo-bridge/source-hash.sh"

# deploy.sh 는 컨테이너만 바꿉니다. 브리지 코드(host/omo-bridge)는 브리지를 다시 띄워야 적용됩니다.
bridge_notice() {
	local running
	running="$(cat "${ZGW_HOME:-$HOME/.zigmini-gateway}/run/bridge-source.sha256" 2>/dev/null || true)"
	if [ "$running" != "$(bridge_source_hash "$ROOT")" ]; then
		echo "  브리지 코드가 실행 중인 브리지와 다릅니다. 적용하려면 host/omo-bridge/restart.sh 를 실행하세요."
	fi
}
IMAGE="zigmini-gateway:dev"
PREVIOUS="zigmini-gateway:previous"
DEPLOYED="${ZGW_HOME:-$HOME/.zigmini-gateway}/run/deployed-source.sha256"

# 빌드는 매번 생성 시각이 달라 이미지 ID 가 바뀌므로, 변경 여부는 빌드 입력 파일의 해시로 판단합니다.
source_hash() {
	find Dockerfile compose.yaml package.json bun.lock src web -type f -print0 | sort -z | xargs -0 shasum -a 256 | shasum -a 256 | cut -d' ' -f1
}

# 재시작 직후 게이트웨이는 복구와 밀린 이벤트 처리로 몇 분 동안 늦게 응답할 수 있습니다
# (0.7.0-beta.15 배포에서 약 6분). 그래서 새 컨테이너와 롤백한 컨테이너를 이만큼 기다립니다. 테스트는 env 로 줄입니다.
HEALTH_WAIT_SECONDS="${HEALTH_WAIT_SECONDS:-600}"

# omo 브리지가 떠 있으면 omo 연결(ready)까지, 없으면 게이트웨이 응답만 봅니다.
# $1 초가 지날 때까지 1초 간격으로 묻고, 30초마다 기다린 시간과 최근 응답을 출력합니다.
healthy() {
	local want='"ok":true' start waited reply last shown=0
	lsof -nP -iTCP:18990 -sTCP:LISTEN >/dev/null 2>&1 && want='"omo":"ready"'
	start="$(date +%s)"
	while :; do
		reply="$(curl -sf -m 10 http://127.0.0.1:8700/api/health 2>/dev/null || true)"
		grep -q "$want" <<<"$reply" && return 0
		last="$(sed -n 's/.*"omo":"\([^"]*\)".*/omo=\1/p' <<<"$reply")"
		[ -n "$last" ] || { [ -n "$reply" ] && last="응답 받음" || last="응답 없음"; }
		waited=$(($(date +%s) - start))
		if [ "$waited" -ge "$1" ]; then return 1; fi
		if [ $((waited / 30)) -gt "$shown" ]; then
			shown=$((waited / 30))
			echo "  헬스체크 대기 중: ${waited}초 / ${1}초 (최근 응답: $last)"
		fi
		sleep 1
	done
}

NOTION_TOKEN="${ZGW_HOME:-$HOME/.zigmini-gateway}/secrets/notion-token"
# compose 가 마운트하는 파일입니다. 없으면 도커가 폴더로 만들어 버리니 빈 파일이라도 둡니다(비어 있으면 일정 알림 꺼짐).
[ -e "$NOTION_TOKEN" ] || (mkdir -p "$(dirname "$NOTION_TOKEN")" && umask 077 && : > "$NOTION_TOKEN")

echo "[1/4] 검사"
# 검사는 이 체크아웃의 node_modules 로 돌리므로 먼저 bun.lock 그대로 의존성을 맞춥니다(버그 52).
# bun.lock 이 package.json 과 어긋나면 lock 을 고치지 않고 멈춥니다.
if ! bun install --frozen-lockfile; then
	echo "  의존성 설치(bun install --frozen-lockfile)에 실패해 배포를 멈춥니다. bun.lock 이 package.json 과 맞는지 확인하세요. 떠 있는 컨테이너는 그대로입니다." >&2
	exit 1
fi
bun run typecheck
bun test test/unit

echo "[2/4] 이미지 빌드"
hash="$(source_hash)"
if [ "$hash" = "$(cat "$DEPLOYED" 2>/dev/null)" ] && [ -n "$(docker compose ps -q gateway 2>/dev/null)" ] && healthy 3; then
	echo "  변경 없음: 마지막으로 배포한 코드와 같고 컨테이너도 정상입니다."
	bridge_notice
	exit 0
fi
old_id="$(docker image inspect -f '{{.Id}}' "$IMAGE" 2>/dev/null || true)"
if [ -n "$old_id" ]; then docker tag "$old_id" "$PREVIOUS"; fi
# /version 이 보여 주는 빌드 커밋입니다. 빌드 입력에 커밋되지 않은 변경이 있으면 -dirty 를 붙입니다.
ZGW_BUILD_SHA="$(git rev-parse --short=12 HEAD 2>/dev/null || true)"
if [ -n "$ZGW_BUILD_SHA" ] && [ -n "$(git status --porcelain -- Dockerfile compose.yaml package.json bun.lock src web 2>/dev/null)" ]; then ZGW_BUILD_SHA="$ZGW_BUILD_SHA-dirty"; fi
export ZGW_BUILD_SHA
docker compose build

# 호스트(macOS)에서 gateway.sqlite 를 직접 열면 도커 공유 폴더 너머 WAL 이 어긋나 컨테이너의 최근 기록이 사라집니다.
# 떠 있는 게이트웨이 옆에서 다른 프로세스가 DB 를 열어도 안 됩니다: 2026-10-02 00:51 그런 읽기 조회와 같은 시각에
# 게이트웨이 Bun 이 Bus error 로 죽었습니다(WAL/virtiofs 관련 가능성 조사 중, 원인 미확정).
# 그래서 게이트웨이를 먼저 멈추고(DB 를 닫고) 일회용 컨테이너에서 백업합니다.
# 어차피 다음 단계에서 컨테이너를 바꾸므로 끊김은 백업 시간(수 초)만큼만 늘어납니다. 결과는 ~/.zigmini-gateway/gateway-data/backups/ 에 쌓입니다.
if [ -n "$(docker compose ps -q gateway 2>/dev/null)" ]; then
	stamp="$(date +%Y%m%d-%H%M%S)"
	docker compose stop gateway
	if ! docker compose run --rm --no-deps -T --entrypoint bun gateway -e "
		const { Database } = require('bun:sqlite');
		require('node:fs').mkdirSync('/data/backups', { recursive: true });
		const db = new Database('/data/gateway.sqlite');
		db.query('VACUUM INTO ?').run('/data/backups/predeploy-${stamp}.sqlite');
		db.close();
		console.log('  DB 백업: gateway-data/backups/predeploy-${stamp}.sqlite');
	"; then
		echo "  DB 백업에 실패해 교체하지 않습니다. 기존 컨테이너를 다시 띄웁니다." >&2
		docker compose start gateway
		exit 1
	fi
fi

echo "[3/4] 컨테이너 교체"
docker compose up -d --no-build

echo "[4/4] 헬스체크"
if healthy "$HEALTH_WAIT_SECONDS"; then
	mkdir -p "$(dirname "$DEPLOYED")"
	echo "$hash" >"$DEPLOYED"
	echo "  배포 완료: http://127.0.0.1:8700"
	bridge_notice
	exit 0
fi
echo "  새 컨테이너가 ${HEALTH_WAIT_SECONDS}초 안에 준비되지 않았습니다. 최근 로그:" >&2
docker compose logs --tail 30 gateway >&2 || true
if [ -n "$old_id" ]; then
	echo "  이전 이미지로 되돌립니다." >&2
	docker tag "$PREVIOUS" "$IMAGE"
	docker compose up -d --no-build --force-recreate
	if healthy "$HEALTH_WAIT_SECONDS"; then echo "  롤백 완료" >&2; else echo "  롤백한 컨테이너도 준비되지 않았습니다. ./doctor.sh 로 확인하세요." >&2; fi
fi
exit 1
