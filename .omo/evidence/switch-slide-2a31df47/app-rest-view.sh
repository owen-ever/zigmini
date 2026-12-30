#!/bin/bash
# Work 2a31df47, kept as evidence.
#   app-rest-view.sh <folder of the results>
# Makes one picture of every switch at rest that app-film.ts kept: the app before the change at the left, the new one at the right, three
# times as large with hard pixels.
set -eu
out="${1:?folder of the results}"
mkdir -p "$out/rest"
for base in "$out"/shots/*.base.*.rgba; do
	name="$(basename "$base")"
	size="$(echo "$name" | sed -E 's/.*\.base\.([0-9]+x[0-9]+)\.rgba/\1/')"
	key="${name%%.base.*}"
	new="$out/shots/$key.new.$size.rgba"
	[ -f "$new" ] || { echo "no new picture of $key"; continue; }
	ffmpeg -v error -y -f rawvideo -pix_fmt rgba -s "$size" -i "$base" -f rawvideo -pix_fmt rgba -s "$size" -i "$new" \
		-filter_complex "[0][1]hstack=inputs=2,scale=iw*3:ih*3:flags=neighbor" -frames:v 1 "$out/rest/app-rest-$key.png"
done
ls "$out/rest" | wc -l
