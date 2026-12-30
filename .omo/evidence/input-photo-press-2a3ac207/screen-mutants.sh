#!/bin/sh
# In the build container: runs every variant of Composer.kt that `screen-mutants.ts make` wrote to <folder>/variants and keeps
# its test results in <folder>/results. Composer.kt is as before at the end.   usage: screen-mutants.sh <folder>
set -eu
folder=$1
composer=/work/app/src/main/kotlin/dev/zigmini/app/ui/Composer.kt
results=/work/app/build/test-results/testDebugUnitTest
cp "$composer" "$folder/composer-before.kt"
trap 'cp "$folder/composer-before.kt" "$composer"' EXIT
for variant in "$folder"/variants/*.kt; do
	name=$(basename "$variant" .kt)
	cp "$variant" "$composer"
	rm -rf "$results"
	mkdir -p "$folder/results/$name"
	status=0
	gradle --console=plain :app:testDebugUnitTest --tests dev.zigmini.app.ComposerPhotoScreenTest --tests dev.zigmini.app.MemoPhotoScreenTest \
		>"$folder/results/$name/log.txt" 2>&1 || status=$?
	cp "$results"/*.xml "$folder/results/$name/" 2>/dev/null || true
	echo "$name: gradle exit $status"
done
