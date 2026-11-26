# Task 15 F (failure): QA-T15-F

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t15, branch feat/agent-isolation-8a5b5044-w3-t15, HEAD fb53d08f (uncommitted).
Engine: own revision-3 build `5.1.79-zgw.3` in `$TMPDIR/t15-root/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3` (stock tree APFS-cloned from the shared E2 folder, built by `bun test/fixtures/contract-engine.ts`, 91/91 revision-3 hashes), candidate manifest sha256 a21a315cc9f0217e9df23e075a7f418411fbf7b1da757eb270be1e5feb730bf0 (t02..t14 + t15), t15 patch sha256 33486bf77b2bf92df622dad3bfba744954abdf68aa2583aa4b83fc48a3a42b16. Shipped manifest (revision 3) and src/engine/compat.json unchanged.
Command prefix: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<build> ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t15-root/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> <cmd>`, foreground, `df -k ~` and fseventsd RSS checked before each run.

`git diff --stat` (tracked files):
```
.../agent-process-children.contract.test.ts        |  7 +++-
 test/fixtures/agent-child-engine.ts                | 43 +++++++++++++++++-----
 .../agent-isolation-candidate.manifest.json        |  5 ++-
 test/unit/agent-isolation-t12.guards.ts            |  9 ++++-
 test/unit/agent-isolation-t13.guards.ts            |  2 +-
 5 files changed, 49 insertions(+), 17 deletions(-)
```
New files: host/omo-check/patches/omo-5.1.79-agent-isolation-t15.patch, test/contract/agent-subtask-inheritance.contract.test.ts,
test/unit/agent-isolation-t15.guards.ts, test/unit/agent-isolation-t15.test.ts, test/mutation/agent-isolation-t15.test.ts.

Root causes (confirmed by run and code path):
1. Workpool: the t14 patch threw `agent_child_process_refused` in the workpool admission `resolve` for every process-mode worker of a governed
   parent (omo-task.js offset ~727465), so `workpool create` was refused (probe on the HEAD candidate, F-run pre).
2. Team: the t14 patch threw `agent_child_process_refused` in the host-session open `JJ` when the spec had `memberEnv` (members and workers),
   before the transfer (probe: `member 'beta' failed to start ... agent_child_process_refused`).
Fix (t15 patch, three replace hunks on the t14 result): remove both refusals so workers and members take the same todo 14 transfer as a task
child (a failed or unconfirmed transfer still refuses with `agent_child_authority_transfer_failed` / `agent_child_authority_unconfirmed`;
the child-process runner still refuses a governed parent with `agent_child_authority_transfer_unavailable`); remove the now unused
`agent_child_process_refused` text from the refusal map. No second channel.

| Case (barrier) | Observed after | Before |
|---|---|---|
| F duplicate delivery: one worker yields d1 twice; the same workflow key started twice | second yield `duplicate`, 1 item completed; second start `reused`, same run id, node answered once | pass |
| F cancel: node held at its first model request (hold barrier), run cancelled, hold released | no answer from the node within the bound | pass |
| F member end: member held at its first request, team_delete force, hold released | no answer from the member within the bound | FAIL (team refused) |
| F mid failure: node a held, parent's eval grant revoked and pushed, released | a and the dependent verify-b refused `agent_child_no_grant`, neither printed | pass |
| F journal resume: amend the finished run after the revoke | changed node re-run from the journal refused `agent_child_no_grant`; unchanged node not re-run | pass |
| transfer failure (guards) | `agent_child_authority_transfer_failed: <cause>` with the cause kept, for members too | guard FAIL before (member refused first) |

Absence checks wait a 20 s bound after the exact trigger, like todo 14's parent-end case.
Defects found outside the product path (confirmed by code path, fixed): test/unit/agent-isolation-t12.guards.ts `buildEngine` read every
non-senpi file from the unpatched source for each patch (a second patch of omo-task.js could not apply: `patch_replace_match`);
test/contract/agent-process-children.contract.test.ts hashed files after each upgrade patch against the final manifest. Both now apply/hash in
order; re-run 18/0 (logs/t12-t14p-rerun.log).
