#!/usr/bin/env bash
# The changed rules of 1067 (UiState.filesRefusal) and 1070 (what writes the connection notification): their mutants in one Gradle run, with a new seed.
#   from the repository: bun run heavy mutation --clean-env --limit 50 -- bash .omo/evidence/app-texts-4b5b5aec/app/mutate-app.sh
# It runs on a copy of the android folder. The container, its volume and its lock are those of android/build.sh.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$here/../../../.." && pwd)
IMAGE=zigmini-android-toolchain
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$ROOT/android/build.sh")"
copy=$(mktemp -d /tmp/zgw-app-texts.XXXXXX)
trap 'rm -rf "$copy"' EXIT
(cd "$ROOT" && git ls-files --cached --others --exclude-standard android | tar -c -T - -f -) | tar -x -C "$copy"
HERE=$copy/android

ZGW_MUTATION_SEED=$(od -An -N4 -tu4 /dev/urandom | tr -d ' ')
export ZGW_MUTATION_SEED
status=0
run gradle --console=plain :app:testDebugUnitTest -PzgwMutation --rerun --tests dev.zigmini.app.WindowsFilesMutationTest \
	--tests dev.zigmini.app.ConnectionNotificationOrderMutationTest >"$copy/log.txt" 2>&1 || status=$?
grep -E ' FAILED$|^e: |BUILD ' "$copy/log.txt" || true
mkdir -p "$here/../mutation"
record="$here/../mutation/android-$(date +%Y%m%d-%H%M%S)-seed$ZGW_MUTATION_SEED.txt"
grep -hE '^(<system-out><!\[CDATA\[)?(filesRefusal|connectionTexts)' "$HERE"/app/build/test-results/testDebugUnitTest/*.xml | sed 's/^<system-out><!\[CDATA\[//' >"$record" || true
echo "MUTATE_APP seed=$ZGW_MUTATION_SEED killed=$(grep -c ' killed:' "$record" || true) survived=$(grep -c ' SURVIVED$' "$record" || true) excluded=$(grep -c ' excluded ' "$record" || true)"
echo "MUTATE_APP_EXIT=$status"
exit "$status"
