#!/bin/sh
# Bug 985, work 3b2bf7be: the three comparisons with the code before the fix.
#   sh measure.sh <folder with the web/ of e970349da> <commonmark.js 0.31.2> <folder for the lists>
here=$(cd "$(dirname "$0")" && pwd) && new=$(cd "$here/../../.." && pwd)
bun "$here/times.ts" "$1" "$new" > "$here/times.md" &&
bun "$here/same-as-app.ts" "$1" "$new" "$3/not-same.txt" > "$here/same-as-app.txt" &&
REFERENCE="$2" bun "$here/compare.ts" "$1" "$new" 200000 "$(od -An -N4 -tu4 /dev/urandom | tr -d ' ')" "$3" > "$here/compare.txt"
