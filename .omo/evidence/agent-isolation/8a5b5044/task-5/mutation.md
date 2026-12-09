# Task 5 - mutation

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1-t05 (branch feat/agent-isolation-8a5b5044-w1-t05), HEAD 862a13889f6a7e78470c2ddc207e186360a9b4c4 (todos 1,2,3,4,6), changes uncommitted.
- Engine: no native patch for todo 5 (no host/omo-check/patches/omo-5.1.51-agent-isolation-t05.patch), so no candidate manifest or hash applies. The installed E1 5.1.51-zgw.8 was read only, to trace the skill shapes (core/skills.js loadSkillFromFile, agent-session.js getCommands and _expandSkillTokens, extensions/builtin/mcp/skills.js) and, for the t04 regression, as AGENT_TOOL_ENGINE_SOURCE.
- `git diff --stat`:
```
 host/omo-bridge/agent-control.ts | 253 +++++++++++++++++++++++++++++++++++++--
 src/hub.ts                       |  20 +++-
 2 files changed, 254 insertions(+), 19 deletions(-)
```
  New files: test/unit/agent-isolation-t05.guards.ts, test/unit/agent-isolation-t05.test.ts, test/mutation/agent-isolation-t05.test.ts.
- sha256 of the final files: {"host/omo-bridge/agent-control.ts": "84ec20d685d6d0d74072b80402f4a5dfff4b8786c2559d7efc16e92e4d454da6", "src/hub.ts": "534432bf6a6df5c6c5f9c7a39269b28c36241ce8b1776145afb86ea91f8d3b18", "test/unit/agent-isolation-t05.guards.ts": "8603f74e3de9bfa2b70ddbb5962cc60ec0390664d9d2f5d38ca595111c3e8b33", "test/unit/agent-isolation-t05.test.ts": "dbdd55109ef0ca062d3ee409d2c0a726ac6cb01bc537adc128e85968f1e58438", "test/mutation/agent-isolation-t05.test.ts": "4e62ec241189615f5dca05129a0b15e071e4d966b09e1483ac9140b6c3350966"}
- Logs: .omo/evidence/agent-isolation/8a5b5044/task-5/logs/ (temp prefixes shown as $TMPDIR, home as ~).

Runner: test/mutation/agent-isolation-t05.test.ts (the in-house mutator test/fixtures/mutation.ts; fresh random seed each run, ZGW_MUTATION_SEED replays). Regions are the MUTATION_REGIONS of test/unit/agent-isolation-t05.guards.ts: skillReferences, bindSkill, bindSkills, skillState, knowledgeDisclosureAllowed, bindFrom, skillStatus, skillResource, the snapshot policy line, the read-mapping lines, the invocation check, the listing and prompt filter lines, and Hub.appliedSkills. Copy: src, host/omo-bridge, assets. Per-mutant limit 60 s. Not in CI or test:all.

| Run | Command | Seed | Sample | Killed | Survivors | Log / JSON |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/agent-isolation/8a5b5044/task-5/mutation-runs ZGW_MUTATION_SLICE=1/1 ZGW_MUTATION_TOTAL_S=3000 ZGW_MUTATION_FILE_S=1500 bun run heavy mutation -- bun run test:mutation agent-isolation-t05` | 1896690670 | 108 of 108 | 76 | 32 | logs/mutation-1-sweep.log, mutation-runs/2026-11-20T152225.589Z-agent-isolation-t05-seed1896690670.json |
| 2 | same | 1677453162 | 94 of 94 | 93 | 1 | logs/mutation-2-sweep.log, mutation-runs/...seed1677453162.json |
| 3 | same (equivalent excluded) | 1015314326 | 93 of 93 | 93 | 0 | logs/mutation-3-sweep.log, mutation-runs/...seed1015314326.json |
| 4 | `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 ZGW_MUTATION_EVIDENCE_DIR=.omo/evidence/agent-isolation/8a5b5044/task-5/mutation-runs bun run heavy mutation -- bun run test:mutation agent-isolation-t05` (standard sample) | 911491325 | 12 of 93 | 12 | 0 | logs/mutation-4-standard.log, mutation-runs/2026-11-20T152640.973Z-agent-isolation-t05-seed911491325.json |

Runs 1 and 2 failed and are kept. The run-1 survivors were handled at the cause, not by exclusion:
- Dead error branches were removed. A binding failure (missing or unreadable body or file) is now that skill's `unavailable` state with its partial copy removed. Before, it either crashed session_start or was an unreachable rethrow. The bindFrom try/catch and the body ENOENT branch were removed.
- Hub.appliedSkills was reduced to one typed filter whose malformed report throws into the existing catch.
- New guard inputs: URL, mailto and anchor links; a code span outside the package folders; a root-relative code span in a nested file; flat sibling skills and a nested package; each untrusted-origin variant; deleted and unreadable bodies; the pending state; an uninstalled registration; `.` and an escaping missing target; the managed read-only, write-only and read+write prompt filter; the menu with ready, missing_resource and changed skills and malformed reports; the knowledge read under a bound manifest; no partial copy after over_cap.

Equivalent (excluded, 1): `host/omo-bridge/agent-control.ts#statement-deletion#0#return undefined;`, the last statement of skillResource. A block-bodied arrow function that ends without a return statement also returns undefined, so no input can observe the deletion.

Counting: 19 new test cases (the guards), all 19 are the mutation sentinels (each mutant runs every guard), >= ceil(19 x 0.20) = 4.
