#!/usr/bin/env bash
# omo 버전 시험 · 게이트웨이 omo 고정 · 매일 밤 자동 점검 (자세한 설명은 host/omo-check/check.ts 맨 위)
#
#   ./check-omo.sh [버전|latest]          따로 설치해서 게이트웨이 테스트만 돌림 (쓰던 omo 는 그대로)
#   ./check-omo.sh <버전> --accept        통과하면 게이트웨이가 쓰는 omo 로 고정 + compat.json 갱신
#   ./check-omo.sh latest --nightly       새 버전이 있을 때만 시험하고 결과를 폰 알림으로
#   ./check-omo.sh --install-nightly      매일 04:00 자동 점검 등록
set -euo pipefail
export ZGW_HOME="${ZGW_HOME:-$HOME/.zigmini-gateway}"
cd "$(dirname "$0")"
exec bun host/omo-check/check.ts "$@"
