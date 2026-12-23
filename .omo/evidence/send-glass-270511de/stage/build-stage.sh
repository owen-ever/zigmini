#!/usr/bin/env bash
# Work 270511de: builds a debug APK with the measuring screen (GlassStageActivity) from a copy of android/. The product tree stays as it is.
#   env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- .omo/evidence/send-glass-270511de/stage/build-stage.sh
# Needs the backgrounds that ../look/look.ts writes (ground-light.png, ground-dark.png, ground-app.png).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
tree="$(git -C "$here" rev-parse --show-toplevel)"
stage="$HOME/Developer/zigmini-gateway-wt/send-glass-android-270511de/stage"
debug="$stage/android/app/src/debug"
mkdir -p "$stage"
rsync -a --delete --exclude build --exclude .gradle --exclude .kotlin --exclude dist "$tree/android/" "$stage/android/"

mkdir -p "$debug/res/drawable-nodpi"
for ground in light dark app; do cp "$here/../look/ground-$ground.png" "$debug/res/drawable-nodpi/ground_$ground.png"; done
cp "$here/GlassStageActivity.kt" "$debug/kotlin/dev/zigmini/app/GlassStageActivity.kt"

replace_once() {
	FILE="$1" OLD="$2" NEW="$3" bun -e '
		const { FILE, OLD, NEW } = process.env;
		const text = await Bun.file(FILE).text(), count = text.split(OLD).length - 1;
		if (count !== 1) { console.error(`STAGE_ANCHOR ${count} times in ${FILE.split("/").at(-1)}: ${OLD}`); process.exit(1); }
		await Bun.write(FILE, text.replace(OLD, () => NEW));'
}
replace_once "$debug/AndroidManifest.xml" '    </application>' '        <activity android:name=".GlassStageActivity" android:exported="true" />
    </application>'
# The one change to product code in the copy: a clock that stands at a given moment, for pictures of the same moment as the web's.
replace_once "$stage/android/app/src/main/kotlin/dev/zigmini/app/ui/SendModeWaves.kt" '    val clock = remember { WaveClock() }' '    val clock = remember { WaveClock() }
    dev.zigmini.app.GlassStage.heldMs?.let { held ->
        LaunchedEffect(held) { clock.nanos = held * 1_000_000L }
        return clock
    }'

"$here/wait-toolchain.sh"
"$stage/android/build.sh" apk
cp "$stage/android/dist/zigmini-debug.apk" "$stage/glass-stage.apk"
echo "STAGE_APK_READY"
