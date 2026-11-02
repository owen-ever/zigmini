# docs node handoff (bug 259, work ff65ebf1)

Changed files (not committed):
- README.md (Security check paragraph, line 253) / README.ko.md (line 252): formal verification text now describes the group title, one row per tool, tool switch = use in `bun run formal:check` only, Install button for not installed/failed, Installing…, Install failed + cause, Homebrew cause with https://brew.sh, nothing installed before Install, old overall switch off keeps all tools off.
- docs/manual.md / docs/manual.ko.md (Security check section, lines 222-231): switch list no longer names a master switch; old "Formal verification" bullet replaced by four bullets (row shape, Install/Installing, failure, migration). English labels in .md, Korean labels in .ko.md.
- docs/operator.md line 80 / docs/operator.ko.md line 78: "Formal verification switches" -> "tool rows (switch and Install button)".
- CHANGELOG.md: one Bug 259 line at top of ## Unreleased.

VERIFY:
- grep -n -i "master switch|overall switch|전체 스위치|형식 검증 사용|Use formal verification" on the 6 docs: no hits.
- grep -rn "/Users/" on the 7 changed files: only pre-existing placeholder text docs/operator.md:220 and docs/operator.ko.md:243 (`/Users/<name>/…` pattern description, not touched by this node). No real home path.
- git diff --stat: 7 files, 15 insertions, 8 deletions.
