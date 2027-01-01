#!/usr/bin/env bash
# The app side of 1063, 1064 and 1065: every mutant of the rules in one Gradle run, with a new seed for their order.
#   from the repository: bun run heavy mutation --clean-env --limit 50 -- bash .omo/evidence/three-more-fda6c2bd/app/mutate-app.sh
# It runs on a copy of the android folder. The container, its volume and its lock are those of android/build.sh.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$here/../../../.." && pwd)
IMAGE=zigmini-android-toolchain
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$ROOT/android/build.sh")"
copy=$(mktemp -d /tmp/zgw-three-more.XXXXXX)
trap 'rm -rf "$copy"' EXIT
(cd "$ROOT" && git ls-files --cached --others --exclude-standard android | tar -c -T - -f -) | tar -x -C "$copy"
HERE=$copy/android

export ZGW_MUTANTS=all
ZGW_MUTATION_SEED=$(od -An -N4 -tu4 /dev/urandom | tr -d ' ')
export ZGW_MUTATION_SEED
status=0
run gradle --console=plain :app:testDebugUnitTest -PzgwMutation --rerun $(printf -- '--tests dev.zigmini.app.%s ' \
	NotificationLanguageMutationTest NotifyRoutingMutationTest CameraHelpMutationTest UsageMutationTest) >"$copy/log.txt" 2>&1 || status=$?
grep -E ' FAILED$|^e: |BUILD ' "$copy/log.txt" || true
for log in "$HERE"/app/build/mutation/*.txt; do
	name=$(basename "$log" .txt)
	echo "MUTATE_APP $name: seed=$ZGW_MUTATION_SEED killed=$(grep -c ' killed: ' "$log") survived=$(grep -c ' SURVIVED$' "$log" || true) excluded=$(grep -c '^excluded ' "$log" || true)"
	cp "$log" "$here/../mutation/android-$name-$(date +%Y%m%d-%H%M%S)-seed$ZGW_MUTATION_SEED.txt"
done
echo "MUTATE_APP_EXIT=$status"
exit "$status"
