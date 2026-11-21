# task-1 E2 attempt 2 F (failure)

- Worktree `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-t01e2`, branch `feat/agent-isolation-8a5b5044-t01e2`, HEAD `407ee70a991e54e77743d4a98ca78207d4980ffd`, uncommitted. Attempt 1 records (`../H.md` etc., `../verify.json`, `../../doneclaim-e2.json`) are kept unchanged.
- E2 source `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw` (91 manifest hashes verified in attempt 1; every engine run here verifies them again in its clone).
- Heavy commands: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<E2 source> [ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/zgw-t01e2-cache/zgw-contract-engine] env -u ZIGMINI_HOME -u ZGW_HOME perl -e 'alarm shift; exec @ARGV' <N> bun run heavy <test|mutation> -- <command>`, in the foreground, `df -k ~` before each (lowest free 75.8 GiB). Runs: `runs.json`; logs `logs/` (git-ignored, home as `~`, temp as `$TMPDIR`).

| Scenario | Evidence | Observed |
| --- | --- | --- |
| QA-T01-F/thread_close, thread_archive: a stored grant runs 0 times on the real engine | a2-r10 (new) vs a2-r11 (old) | old: 4 executions (close self/other, archive self/other); new: blocked before the body (permission_pending), 0 executions, 0 effects |
| QA-T01-F/js_kernel_guard stored grant | same | old: ran (guard text); new: blocked, 0 executions |
| QA-T01-F/thread_bind stored grant | same + gate unit test | unknown_tool on 5.1.79 (0 effects). Not in the policy, listed `suspended`, row kept |
| Gate is not a blanket deny | a2-r10 control, guard `T01 policy gate` | the granted read runs on the real engine. computer, list_relocation_targets, thread_list, an MCP tool and an opaque tool stay in the policy |
