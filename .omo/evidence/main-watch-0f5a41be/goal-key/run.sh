#!/bin/sh
# The whole key test: every case with the engine's look shortened to 20 seconds, and beside it case 2 with the real 270 seconds.
# Run: bun run heavy test --clean-env -- sh run.sh <out folder> <tree without the change> <tree with the change>
here=$(cd "$(dirname "$0")" && pwd)
bun "$here/cases.ts" "$1" 270 2 2 "before=$2" "after=$3" > "$1/run-270.log" 2>&1 &
real=$!
bun "$here/cases.ts" "$1" 20 3 2,5,6,8,3,7,1,4 "before=$2" "after=$3" > "$1/run-20.log" 2>&1
short=$?
wait "$real"
echo "short run exit $short, real time run exit $?"
