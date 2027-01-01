#!/bin/bash
# Work 47ca2c5d, after the whole Android test (1980 tests, 2 failed, both in the tests themselves): the two classes that were corrected, and
# the mutants of what this branch changed in the app. One run, in the android slot the caller holds.
set -u
build="$(cd "$(dirname "$0")/../../.." && pwd)/android/build.sh"
failed=0
for filter in 'dev.zigmini.app.ThinkingLevel*' 'dev.zigmini.app.WindowsFiles*'; do "$build" app-test "$filter" && echo "APP_TEST_OK $filter" || { echo "APP_TEST_FAILED $filter"; failed=1; }; done
# The mutation part asks for a slot of its own kind; this run has the computer's one Android slot already.
for name in ThinkingLevel HeaderLayout HostRow; do ZGW_HEAVY_SLOT=mutation "$build" mutation '' "dev.zigmini.app.${name}MutationTest" && echo "MUTATION_OK $name" || { echo "MUTATION_FAILED $name"; failed=1; }; done
exit $failed
