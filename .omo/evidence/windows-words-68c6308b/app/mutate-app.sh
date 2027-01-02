#!/usr/bin/env bash
# Bug 1072: every mutant of the voice row's rules (core VoiceInstall.kt), the changed line among them, in the order of a new seed.
#   from the repository: bun run heavy mutation --clean-env --limit 50 -- bash .omo/evidence/windows-words-68c6308b/app/mutate-app.sh
# It runs on a copy of the android folder. The container, its volume and its lock are those of android/build.sh.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$here/../../../.." && pwd)
IMAGE=zigmini-android-toolchain
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$ROOT/android/build.sh")"
copy=$(mktemp -d /tmp/zgw-voice-row.XXXXXX)
trap 'rm -rf "$copy"' EXIT
(cd "$ROOT" && git ls-files --cached --others --exclude-standard android | tar -c -T - -f -) | tar -x -C "$copy"
HERE=$copy/android

ZGW_MUTATION_SEED=$(od -An -N4 -tu4 /dev/urandom | tr -d ' ')
export ZGW_MUTATION_SEED ZGW_MUTANTS=all
status=0
run gradle --console=plain :app:testDebugUnitTest -PzgwMutation --rerun --tests dev.zigmini.app.VoiceInstallMutationTest >"$copy/log.txt" 2>&1 || status=$?
grep -E ' FAILED$|^e: |BUILD ' "$copy/log.txt" || true
mkdir -p "$here/../mutation"
record="$here/../mutation/android-voice-install-$(date +%Y%m%d-%H%M%S)-seed$ZGW_MUTATION_SEED.txt"
cp "$HERE/app/build/mutation/voice-install.txt" "$record"
echo "MUTATE_APP seed=$ZGW_MUTATION_SEED killed=$(grep -c ' killed: ' "$record" || true) survived=$(grep -c ' SURVIVED$' "$record" || true) excluded=$(grep -c '^excluded ' "$record" || true)"
echo "MUTATE_APP_EXIT=$status"
exit "$status"
