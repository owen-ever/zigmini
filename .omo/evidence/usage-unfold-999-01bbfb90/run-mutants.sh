#!/usr/bin/env bash
# In one Android slot: the tests and the pictures of the code as it is (run-app.sh after), then a build with every code mutant of mutants.py in it,
# where UsageUnfoldScreenTest runs once with all of them asleep, which has to pass, and once for each of them. A mutant counts as killed only when the
# tests ran and one failed. Last come all the mutants of the rules in ui/Motion.kt (MotionMutationTest), with the guards that watch them. With "rules"
# in the place of the seed only that last part runs, on the code as it is.
#   usage, from the repository: zigmini heavy android --clean-env --limit 60 -- bash run-mutants.sh <folder for the results> [seed | rules]
set -euo pipefail
EVIDENCE=$(cd "$(dirname "$0")" && pwd)
HERE=$(cd "$EVIDENCE/../../../android" && pwd)
ROOT=$(dirname "$HERE")
IMAGE=zigmini-android-toolchain
mkdir -p "$1"
out=$(cd "$1" && pwd)
seed=${2:-$(od -An -N4 -tu4 /dev/urandom | tr -d ' ')}
eval "$(sed -n '/^GRADLE_VOLUME=/,/^DOCKER_EXTRA=()/p;/^docker_run() {/,/^}/p' "$HERE/build.sh")"

copy=$(mktemp -d /tmp/zgw-usage-mutants.XXXXXX)
trap 'rm -rf "$copy"' EXIT
(cd "$ROOT" && git ls-files --cached --others --exclude-standard android | tar -c -T - -f -) | tar -x -C "$copy"

rules() {
	local status=0
	ZGW_HEAVY_SLOT=mutation ZGW_MUTANTS=all ZGW_MUTATION_EVIDENCE_DIR=$out bash "$HERE/build.sh" mutation "" 'dev.zigmini.app.Motion*' >"$out/motion.log" 2>&1 || status=1
	grep -hE '^seed=|SURVIVED' "$out"/android-motion-*.txt || true
	grep -hoE '<testsuite name="[^"]*" tests="[0-9]+" skipped="[0-9]+" failures="[0-9]+" errors="[0-9]+"' "$HERE"/app/build/test-results/testDebugUnitTest/*Motion*.xml | sed 's/<testsuite name=/suite /'
	return "$status"
}

if [ "$seed" = rules ]; then
	HERE=$copy/android
	rules
	exit
fi
bash "$EVIDENCE/run-app.sh" "$out/app" after
HERE=$copy/android
mutants=$(python3 "$EVIDENCE/mutants.py" "$HERE" "$seed")
results=app/build/test-results/testDebugUnitTest/TEST-dev.zigmini.app.UsageUnfoldScreenTest.xml
cat >"$HERE/mutants.sh" <<-LOOP
	set -u
	gradle --console=plain :core:testClasses :app:compileDebugUnitTestKotlin || exit 1
	mkdir -p mutant-results
	for name in none $(echo $mutants); do
		rm -f $results
		ZGW_SCREEN_MUTANT=\$name gradle --console=plain :app:testDebugUnitTest --rerun --tests dev.zigmini.app.UsageUnfoldScreenTest >mutant-results/\$name.log 2>&1
		cp $results mutant-results/\$name.xml
	done
LOOP
acquire_lock
docker_run sh mutants.sh >"$out/build.log" 2>&1 || true
rm -rf "$LOCK"
rm -rf "$out/mutants"
cp -R "$HERE/mutant-results" "$out/mutants"

bad=0
python3 - "$seed" "$out/mutants" $mutants <<-'JUDGE' | tee "$out/screen-mutants.txt" || true
	import pathlib, sys, xml.etree.ElementTree as tree
	seed, folder, *names = sys.argv[1:]
	print(f"seed={seed} mutants={len(names)}")
	for name in ["none", *names]:
	    file = pathlib.Path(folder) / f"{name}.xml"
	    if not file.exists():
	        print(f"{name}: NOT RUN")
	        continue
	    cases = list(tree.parse(file).getroot().iter("testcase"))
	    failed = [case.get("name") for case in cases if case.find("failure") is not None]
	    if name == "none":
	        print(f"no mutant awake: {len(cases)} tests, {len(failed)} failed")
	    else:
	        print(f"{name}: " + (f"killed by {', '.join(failed)}" if failed else "SURVIVED"))
JUDGE
if grep -qE 'NOT RUN|SURVIVED' "$out/screen-mutants.txt" || ! grep -qE '^no mutant awake: [1-9][0-9]* tests, 0 failed$' "$out/screen-mutants.txt"; then bad=1; fi
rules || bad=1
echo "MUTANTS_DONE status $bad"
exit "$bad"
