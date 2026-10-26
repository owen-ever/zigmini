# Final repository-file security input

The package scanner was mistakenly given every repository file. It reported
84 findings: 74 existing synthetic fixture paths and 10 findings in the two new
OMO mutation receipts. No detector, allow entry, hash or private list changed.
The two new receipt omo fields now use ~ for the home folder; seeds, mutation
inputs and outcomes are unchanged. The writers remain tracked as issue 212.

The binding repository check is the existing private-strings unit test used by
test:all: every tracked file, including newly staged evidence, is scanned with
the real USER, LOGNAME and private list. The generic package result is not a
repository-gate verdict. Its original report remains in the local ignored
.omo/tmp/diagrams-180-dev/precommit-security.json.
