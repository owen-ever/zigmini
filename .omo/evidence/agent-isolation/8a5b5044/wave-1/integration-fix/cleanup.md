# Cleanup receipt (w1 integration fix)

Worktree HEAD 862a13889f6a7e78470c2ddc207e186360a9b4c4; diff: test/contract/agent-tool-engine.contract.inproc.ts | 13 ++++++++++---
 1 file changed, 10 insertions(+), 3 deletions(-)

- Scratch temp folder (`$TMPDIR/zgw-w1fix-*`, my run logs and the marker) moved to ~/.Trash; remaining zgw-w1fix-* folders: 0.
- Scratch probe file test/contract/zz-w1fix-repro.inproc.ts moved to ~/.Trash after the repro run; it is not in the tree (git status shows only the evidence folder and the one test edit).
- Fixture temp roots: every run printed `AGENT_TOOL_FIXTURE_RECEIPT {"servers":0,"processes":0,"external":0,"engineChanged":0,"temp":0}` (see the *.log files); `zgw-contract-*` roots in $TMPDIR left after my runs: 0.
- Processes left (pgrep zgw-contract|w1fix): 0. Launchd test labels left: 0.
- `find ~/.zigmini -newer <marker> -not -path '*/heavy-slots/*'`: 337 entries, none from my runs. All of them are a concurrent production update `umwp42pi2` (1.1.1-beta -> 1.1.2-beta, origin cli, requested 2026-11-20T15:05:44Z, ~/.zigmini/update/request.json, ~/.zigmini/logs/updater.log) and the live gateway/bridge files it touched (generations/1.1.2-beta-*, run/, logs/, data/ written by the gateway, secrets/security-baseline.json, git-guard/). This attribution is inferred from those paths and the updater log. My runs use isolated temp homes: the fixture refuses a production home (`fixture_production_home`), and every receipt shows engineChanged 0. I listed names only; I opened nothing under ~/.zigmini/data.
