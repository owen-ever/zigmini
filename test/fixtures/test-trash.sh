#!/bin/sh
# Bug 450: ZGW_TRASH_BIN of a test gateway (testTrashEnv in owned-temp.ts). It moves the one path into ZGW_TEST_TRASH_DIR,
# a folder inside the test's own temp root, so product cleanup works in a test and never reaches the operator's Trash.
set -eu
[ -n "${ZGW_TEST_TRASH_DIR:-}" ] || { echo "test_trash_dir_missing" >&2; exit 98; }
mkdir -p "$ZGW_TEST_TRASH_DIR"
exec mv "$1" "$ZGW_TEST_TRASH_DIR/$(basename "$1")-$$"
