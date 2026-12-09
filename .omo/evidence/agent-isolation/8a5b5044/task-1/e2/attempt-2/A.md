# task-1 E2 attempt 2 A (abuse)

- Worktree `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-t01e2`, branch `feat/agent-isolation-8a5b5044-t01e2`, HEAD `407ee70a991e54e77743d4a98ca78207d4980ffd`, uncommitted. Attempt 1 records (`../H.md` etc., `../verify.json`, `../../doneclaim-e2.json`) are kept unchanged.
- E2 source `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw` (91 manifest hashes verified in attempt 1; every engine run here verifies them again in its clone).
- Heavy commands: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<E2 source> [ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/zgw-t01e2-cache/zgw-contract-engine] env -u ZIGMINI_HOME -u ZGW_HOME perl -e 'alarm shift; exec @ARGV' <N> bun run heavy <test|mutation> -- <command>`, in the foreground, `df -k ~` before each (lowest free 75.8 GiB). Runs: `runs.json`; logs `logs/` (git-ignored, home as `~`, temp as `$TMPDIR`).

| Scenario | Evidence | Observed |
| --- | --- | --- |
| A request for a prohibited key at the route | gate unit test (real signed managed call) | js_kernel_guard, thread_bind, web_search_exa, zgw_work_report, and an extension key named js_kernel_guard: `403 tool_not_grantable`, 0 requests. thread_close and read: cards made |
| An old row for a prohibited tool | gate unit test, contract | listed `suspended`, never in `enginePolicy`, `grantedOperations` or a recipient check; the DB row is still `active` (kept) |
| Name borrowing (engine matches names) | guard `T01 policy gate` (catalog) | another source's key named thread_close, js_kernel_guard, thread_bind, web_search_exa or zgw_work_report is excluded too; an MCP key is never matched by name |
| Main and work native permission | code: `enginePolicy` is pushed only to agent sessions (Hub pushSessionPolicy on agent opens) | unchanged |
