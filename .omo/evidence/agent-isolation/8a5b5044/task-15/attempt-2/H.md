# Task 15 attempt 2 H (normal)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t15, branch feat/agent-isolation-8a5b5044-w3-t15, HEAD fb53d08f (uncommitted; attempt 1 + attempt 2).
Engine: own revision-3 build `5.1.79-zgw.3` in `$TMPDIR/t15b-root/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3` (stock tree APFS-cloned from the shared
E2 folder, built by `bun test/fixtures/contract-engine.ts`, 91/91), candidate manifest sha256 5f97cdb06b262c1fea479a6ee4c34a906bbf0a5a34fa647bed2025a0a878c6f2 (t02..t14 + t15), t15 patch sha256 f6db85ce5a92360736d96e73a8d7acdc1b109ee695621e2f47276051bf9450dd. Shipped manifest
(revision 3) and src/engine/compat.json unchanged. Every run used this own cache (ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t15b-root/zgw-contract-engine; bug 449: no run
used the shared cache, none hit the missing Claude SDK module).
Prefix: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<build> ZGW_CONTRACT_ENGINE_CACHE=<own cache> env -u ZIGMINI_HOME -u ZGW_HOME
bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> <cmd>`, foreground, `df -k ~` and fseventsd RSS before each.
Fail-first ("before") = the attempt-1 candidate: manifest sha256 a21a315c... and t15 patch sha256 33486bf7... put in place for the run, both restored byte for byte
(checked equal) right after.

`git diff --stat` (tracked files):
```
.../agent-isolation/8a5b5044/qa-index.json         | 207 +++++++++++++++++++++
 .../agent-process-children.contract.test.ts        |   7 +-
 test/fixtures/agent-child-engine.ts                |  43 ++++-
 .../agent-isolation-candidate.manifest.json        |   5 +-
 test/fixtures/agent-terminal-engine.ts             |   4 +-
 test/unit/agent-isolation-t12.guards.ts            |   9 +-
 test/unit/agent-isolation-t13.guards.ts            |   2 +-
 7 files changed, 258 insertions(+), 19 deletions(-)
```

Contract test/contract/agent-subtask-inheritance.contract.test.ts: after 18 pass / 0 fail (logs/green-contract.log); before 16 pass / 2 fail, the two new skill
cases (logs/fail-first-contract.log). Every model request body of both worlds is now recorded (`pbodies`, `qbodies`), so "never reached a model" is checked on
the requests.

| Case | Observed after |
|---|---|
| A skills (process): applied skill `t15-ok-skill` (agent definition `skills: [t15-ok-skill]`) on a workflow node | node completed; its request carries the skill body marker |
| A skills (in-process): the same on world q | node completed; marker in its request |
| H team (member ceiling added) | member alpha's outside read refused `agent_path_outside_knowledge`; the secret in 0 requests; beta acts on alpha's message; lead resumes alpha |
All attempt-1 H cases still pass (task, workflow, in-process and process workpool, team).
