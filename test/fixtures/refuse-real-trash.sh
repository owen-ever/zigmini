#!/bin/sh
# Bug 450: test/preload.ts points the product's ZGW_TRASH_BIN here, so product code that a test runs cannot move anything
# into the operator's Trash. A test that checks a successful Trash move sets its own ZGW_TRASH_BIN or injects a trash.
echo "real_trash_refused_in_tests: $1" >&2
exit 97
