# Cleanup receipt (attempt 2)

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1, branch feat/agent-isolation-8a5b5044-w1, HEAD e41b12c3e20e893d1c1b18602f8f5f784962f3b4 (todo 1 commit); todo 2 changes uncommitted.
- `git -C <wt> diff --stat` at evidence time:
```
 .../agent-isolation/8a5b5044/qa-index.json         | 288 +++++++++++++++++++++
 host/omo-bridge/agent-control.ts                   |  99 +++++--
 src/agent/tool-delivery.ts                         | 160 ++++++++++--
 src/agent/tool-permissions.ts                      |  99 ++++++-
 src/hub.ts                                         |  66 +++--
 .../agent-tool-aside-hold.contract.test.ts         |   2 +-
 test/contract/agent-tool-engine.contract.test.ts   |   2 +
 .../contract/agent-tool-isolation.contract.test.ts |   2 +-
 .../agent-tool-migration.contract.inproc.ts        |   2 +-
 test/contract/agent-tool-resume.contract.inproc.ts |   2 +-
 test/fixtures/agent-session.ts                     |   3 +-
 test/fixtures/agent-tool-engine.ts                 | 139 +++++++---
 test/unit/agent-tool-request.test.ts               |   8 +
 test/unit/agent-tool-resume.guards.ts              |   4 +-
 14 files changed, 771 insertions(+), 105 deletions(-)
```
  plus untracked: host/omo-check/patches/omo-5.1.51-agent-isolation-t02.patch, test/contract/agent-tool-authority-boundary.contract.inproc.ts, test/fixtures/agent-isolation-baseline.manifest.json, test/fixtures/agent-isolation-candidate.manifest.json, test/mutation/agent-isolation-t02.test.ts, test/unit/agent-isolation-t02.guards.ts.
- Candidate engine: E1 source ~/.zigmini/omo/5.1.51-zgw.8 (read only), baseline manifest sha256 19911ca33b9c6aa3c749b5ebf8bf30a81e165ca3b321d779c2adeaf642b81eb0, candidate manifest sha256 0cd7d94c3c9c5292a75c89d1281d9586bd38f56231555f6b9d9d8c2082d0aad7, t02 patch sha256 d5aae0f9730257c43b52ad241fb9f4c14a0d854f349680e7c918cb1727428d66.
- Model: local scripted HTTP fixture only (no paid or subscription model).
- Logs: attempt-2/logs/*.log (home written as ~).

## Processes
- Every test, tsc and mutation command ran in the foreground and exited; processes left from this attempt: 0.
- No gateway fixture, browser or PTY was started outside the tests; the engine fixture disposes its handler and model server and moves its temp root to the Trash itself.

## launchd
- `launchctl list` zigmini/zgw labels: com.zigmini.bridge, com.zigmini.gateway, com.zigmini.updater (production only). Test labels left: 0.

## Temp folders
- Pre-existing harness leaks (api-world-*, retired-zgw-agent-session-*, read-guard-*, collaboration-store-*, admission-world-*, artifact-*) from my unit regression run: 306 folders moved to ~/.Trash (admission-world 42, retired-zgw-agent-session 75, collaboration-store 121, api-world 53, read-guard 10, collaboration-store-migration 1, artifact-core 1, artifact-links 1, admission-store 1, artifact-limits 1); 0 left. Attribution: TMPDIR is shared with other tasks, so a folder was counted as mine only when it was born inside my unit-regression window (that run never waited for a slot, no folder was born in the two minutes before or after it, and no process held any of them open). 423 other folders newer than my marker belong to other tasks' concurrent runs (6 were born while my tsc command was still waiting for a slot) and were left in place.
- My scratch root (frozen failing-first clone of the worktree, a/ b/ engine file copies used to write the patch, the marker): moved to ~/.Trash; left: 0.
- zgw-t02-hub-* / zgw-t02-engine-* folders of my guards: removed by the guards themselves; left: 0.
- Mutation children ran under /tmp per-file temp dirs that the mutation runner removes.
- Temp folders of mine left: 0.

## ~/.zigmini
`find ~/.zigmini -newer <marker> -not -path '*/heavy-slots/*'` -> 20 paths, 0 from my test homes: git-guard state (pass/denials records written by the git wrapper, including my read-only git -C status/diff/log/rev-parse/ls-files calls), production gateway and bridge logs, and the production gateway's own data files (gateway.sqlite, its WAL, today's main transcript), written by the running production gateway. Nothing under ~/.zigmini/data was opened by me; only file names were listed by find.
