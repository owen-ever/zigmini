# 1.1.0-beta.3: local checks replace the failed PR CI

- PR: #30 (dev -> main), head dev 5d92cda7 (tree equal to release/1.1.0-beta.3 35c268b8).
- CI run 43343905327: android pass; unit fail (91, all equal by name to the 1.1.0-beta.1 PR CI run 43198675111); contract fail (62: 61 equal to 1.1.0-beta.1, 1 new); mutation skipped.
- New CI-only failure: `test/contract/agent-list-tool.contract.test.ts` "main's agent list endpoint lists two agents, drops a trashed one and never returns knowledge text" (line 51, agent delete returns 409 instead of 200). It passed in the local contract stage on the same tree. Cause not confirmed.
- Operator decision (2026-11-13 KST, inbox question of work 84db503b): "로컬 검사로 대체" for this release only. A failed CI is not a passing CI; this permission is not reused for later releases.

## Local checks on the same tree

| Check | Result |
| --- | --- |
| `bun run test:all` unit | 5106 pass, 1 fail (bug 339: tests that set no engine, release Mac test environment) |
| `bun scripts/test-split.ts contract` | shared 288 tests in 91 files + 3 alone files: 0 fail |
| `./android/build.sh test` | BUILD SUCCESSFUL |
| `bun run test:mutation` | 246 files: 237 pass, 9 fail (2 watcher anchors fixed in e061d69c, see mutation-anchor-fix.md; 4 bug 339 cause; host-selector bug 328; bugs 340, 341) |
| `zigmini scan` (scope all) | exit 0, 0 findings |
