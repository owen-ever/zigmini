#!/usr/bin/env bash
# Work cabd5bf9: builds two debug APKs with the measuring screen (WaveStageActivity), from copies of android/: "before" is the commit where this branch left dev, "after" this branch.
#   bun run heavy android --clean-env -- .omo/evidence/wave-starts-cabd5bf9/app/build-stages.sh
# The product tree stays as it is.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
tree="$(git -C "$here" rev-parse --show-toplevel)"
root="$HOME/Developer/zigmini-gateway-wt/wave-starts-android-cabd5bf9"
"$tree/.omo/evidence/send-glass-270511de/stage/wait-toolchain.sh"
mkdir -p "$root/before" "$root/after"
git -C "$tree" archive "$(git -C "$tree" merge-base HEAD origin/dev)" android | tar -x -C "$root/before"
rsync -a --delete --exclude build --exclude .gradle --exclude .kotlin --exclude dist "$tree/android/" "$root/after/android/"
for name in before after; do
	debug="$root/$name/android/app/src/debug"
	cp "$here/WaveStageActivity.kt" "$debug/kotlin/dev/zigmini/app/WaveStageActivity.kt"
	FILE="$debug/AndroidManifest.xml" bun -e 'const f = process.env.FILE, t = await Bun.file(f).text(), end = "    </application>"; if (t.split(end).length !== 2) throw new Error("STAGE_ANCHOR"); if (!t.includes("WaveStageActivity")) await Bun.write(f, t.replace(end, "        <activity android:name=\".WaveStageActivity\" android:exported=\"true\" />\n" + end));'
	"$root/$name/android/build.sh" apk
	cp "$root/$name/android/dist/zigmini-debug.apk" "$root/$name.apk"
	echo "STAGE_APK_READY $name"
done
