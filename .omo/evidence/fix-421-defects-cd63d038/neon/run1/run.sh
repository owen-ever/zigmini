set -u
# Neon fix run N for bugs 555/556 (work cd63d038), same method as agy-review-503/run4.sh and 5e9ad4ec run.sh, edit mode.
N="$1"
RUN="$HOME/Documents/zigmini-output/tmp/agy-fix-421-cd63d038"
WT="$HOME/Developer/zgw-wt/fix-421-defects-cd63d038"
MAIN="$HOME/Developer/zigmini-gateway"
AGY="$HOME/.local/bin/agy"
cd "$RUN" || exit 90
TZ=Asia/Seoul date "+START %Y-%m-%dT%H:%M:%S%z" > times$N.txt
printf 'HEAD %s\n' "$(git -C "$WT" rev-parse HEAD)" >> times$N.txt
"$AGY" -p /usage --output-format json > usage-before$N.json 2>/dev/null
git -C "$WT" status --porcelain=v1 > wt-before$N.txt
git -C "$WT" diff > wt-diff-before$N.patch
git -C "$MAIN" status --porcelain=v1 > main-before$N.txt
shasum -a 256 "$WT"/test/unit/provider-retry.guards.ts "$WT"/test/unit/provider-retry.test.ts "$WT"/test/contract/provider-retry-resume-native.test.ts | sed "s#$HOME#~#g" > tests-before$N.sha
"$AGY" --model gemini-4-neon-xhigh --mode accept-edits --dangerously-skip-permissions --add-dir "$WT" --output-format json --print-timeout 40m -p "$(cat prompt$N.md)" > fix$N.json 2> agy$N.err
code=$?
git -C "$WT" status --porcelain=v1 > wt-after$N.txt
git -C "$WT" diff > wt-diff-after$N.patch
git -C "$MAIN" status --porcelain=v1 > main-after$N.txt
shasum -a 256 "$WT"/test/unit/provider-retry.guards.ts "$WT"/test/unit/provider-retry.test.ts "$WT"/test/contract/provider-retry-resume-native.test.ts | sed "s#$HOME#~#g" > tests-after$N.sha
"$AGY" -p /usage --output-format json > usage-after$N.json 2>/dev/null
TZ=Asia/Seoul date "+END %Y-%m-%dT%H:%M:%S%z" >> times$N.txt
printf 'HEAD %s\n' "$(git -C "$WT" rev-parse HEAD)" >> times$N.txt
printf 'AGY_FIX_DONE run=%s exit=%s bytes=%s wtchanged=%s mainchanged=%s testschanged=%s\n' "$N" "$code" "$(wc -c < fix$N.json | tr -d ' ')" "$(cmp -s wt-diff-before$N.patch wt-diff-after$N.patch && echo no || echo yes)" "$(cmp -s main-before$N.txt main-after$N.txt && echo no || echo yes)" "$(cmp -s tests-before$N.sha tests-after$N.sha && echo no || echo yes)" | tee done$N.txt
