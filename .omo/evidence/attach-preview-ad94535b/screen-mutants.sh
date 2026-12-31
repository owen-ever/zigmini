#!/usr/bin/env bash
# Runs every variant that `screen-mutants.ts make` wrote to <folder>/variants in one build container and keeps the test results in
# <folder>/results. The fixed code comes first, with the tests of the screens around it; when it fails, nothing else runs. The two
# source files are as before at the end. The container and its lock are those of android/build.sh.
#   usage, from the repository: bun run heavy android --clean-env -- bash screen-mutants.sh <folder under android/app/build>
set -euo pipefail
folder=$(cd "$1" && pwd)
if [ "${2:-}" = inside ]; then
	ui=/work/app/src/main/kotlin/dev/zigmini/app/ui
	results=/work/app/build/test-results/testDebugUnitTest
	mkdir -p "$folder/kept"
	cp "$ui/Composer.kt" "$ui/WorkTalkPage.kt" "$folder/kept/"
	trap 'cp "$folder"/kept/*.kt "$ui/"' EXIT
	for variant in "$folder"/variants/*; do
		name=$(basename "$variant")
		tests=(ComposerPhotoScreenTest MemoPhotoScreenTest WorkTalkScreenTest)
		[ "$name" != 00-fixed ] || tests+=(ScreensTest SendModeScreenTest MessageReferenceScreenTest HostDocumentScreenTest MemoLayoutGuardTest HandScreenTest)
		cp "$variant"/*.kt "$ui/"
		rm -rf "$folder/results/$name"
		mkdir -p "$folder/results/$name"
		status=0
		gradle --console=plain :app:testDebugUnitTest --rerun $(printf -- '--tests dev.zigmini.app.%s ' "${tests[@]}") >"$folder/results/$name/log.txt" 2>&1 || status=$?
		cp "$results"/*.xml "$folder/results/$name/" 2>/dev/null || true
		echo "$name: gradle exit $status"
		[ "$name" != 00-fixed ] || [ "$status" = 0 ] || exit 1
	done
	exit 0
fi
HERE=$(cd "$(dirname "$0")/../../../android" && pwd)
IMAGE=zigmini-android-toolchain
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$HERE/build.sh")"
mkdir -p "$folder/tool"
cp "$0" "$folder/tool/run.sh"
inside="/work${folder#"$HERE"}"
run bash "$inside/tool/run.sh" "$inside" inside
