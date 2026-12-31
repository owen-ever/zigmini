#!/bin/bash
# Bugs 976 and 977, work 53574039: the pictures of AnswerPictureScreenTest from the code before the fix and after it, side by side.
#   compare-shots.sh <folder of the run with shots-before and shots-after> <folder for the pictures>
# "in-code" must differ, because the bugs are there. "places" and "growing" have real pictures only and must be the same pixel for pixel.
set -euo pipefail
run="${1:?run folder}"
out="${2:?folder for the pictures}"
mkdir -p "$out"
pixels() { ffmpeg -v error -i "$1" -f rawvideo -pix_fmt rgba - | shasum -a 256 | cut -d' ' -f1; }
failed=0
for name in in-code places growing; do
	before="$run/shots-before/answer-picture-$name.png"
	after="$run/shots-after/answer-picture-$name.png"
	[ -f "$before" ] && [ -f "$after" ] || { echo "$name missing"; failed=1; continue; }
	ffmpeg -v error -y -i "$before" -i "$after" -filter_complex '[0]pad=iw+24:ih:0:0:gray[left];[left][1]hstack' "$out/$name-before-after.png"
	if [ "$(pixels "$before")" = "$(pixels "$after")" ]; then look=same; else look=different; fi
	expected=same
	[ "$name" != in-code ] || expected=different
	echo "$name pixels=$look expected=$expected"
	[ "$look" = "$expected" ] || failed=1
done
exit "$failed"
