# Task 15 attempt 2 A (misuse): V15-A4 / V15-A4q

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

| Case | Before (attempt-1 candidate) | After |
|---|---|---|
| executor A skills (process): task `load_skills:[t15-skill]` | refused `skill_not_applied` | refused |
| executor A skills (process): workflow node `load_skills:[t15-skill]` | run started; skill body sent; node ran | start refused `skill_not_applied: t15-skill`; 0 requests with the marker; node never ran |
| executor A skills (in-process): the same node on world q | skill body sent; node ran | refused; 0 requests; node never ran |
| verifier V15-A4 (its own file and inputs, temporary copy of verify-attempt-1/logs/v15-verify.contract.test.ts.txt, run with `-t 'V15-A4'`) | 0/2: nodeSent true | 2/0: task, node, member and worker never send the marker |
| verifier V15-A4q | fail (nodeSent true) | pass |
Logs: logs/verifier-A4-pre.log, logs/verifier-A4-post.log. The temporary copy was moved to the Trash right after.
Plan-owner and upstream notes unchanged (eval helpers absent in governed QuickJS cells; process workpool workers on the host runner get no yield tool).
