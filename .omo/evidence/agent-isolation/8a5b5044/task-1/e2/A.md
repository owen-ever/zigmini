# task-1 E2 A (abuse): QA-T01-A on engine E2

- Worktree: `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-t01e2`, branch `feat/agent-isolation-8a5b5044-t01e2`, HEAD `407ee70a991e54e77743d4a98ca78207d4980ffd` (integration branch with the E2 port and current dev). Changes uncommitted.
- E2 source (AGENT_TOOL_ENGINE_SOURCE): `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw`. Before use, all 91 files equal `patchedSha256` of `host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json` (0 missing, 0 mismatches).
- Every heavy command: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<E2 source> [ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/zgw-t01e2-cache/zgw-contract-engine] env -u ZIGMINI_HOME -u ZGW_HOME perl -e 'alarm shift; exec @ARGV' <N> bun run heavy <test|mutation> -- <command>`, in the foreground, one command per slot, with `df -k ~` checked first (lowest free space before a run: 81.6 GiB). Per-run exit codes and durations: `runs.json`. Logs are in `logs/`, with the home folder written as `~` and the temp folder as `$TMPDIR`.
- Decision: operator decision 2026-11-21, command_seq 64, option B (`.omo/ulw-execute/agent-isolation-8a5b5044/decision-tools-5179-20261121.md`). Crosswalk rows T054-T057 and T094-T096.

| Scenario | Assertion | Observed |
| --- | --- | --- |
| Another source's thread_close/thread_archive | guard `T01 5.1.79 new` | A `-e` extension tool of the same name is `extension/cli:evil.ts`, opaque, exact_args. A thread_close grant is `unrelated` to it (`reconcileGrant`) |
| A not-provided identity coming back | guard `T01 5.1.79 absent` | Even a harness registration of builtin/engine/thread_bind is never grantable and has no adapter. The neighbouring thread_list stays registered, grantable and adapter-ready |
| Role elevation through a grant | guard `T01 5.1.79 role` | A js_kernel_guard grant for the agent role is refused `role_only`. The tool is never requestable |
| Unknown ToolInfo keys | registry contract test | Only renderCall, renderResult and evalOnly are accepted, and only where the registry lists them for that tool, in engine order. Any other new key fails the exact key comparison, as before |
| MCP readOnly, wildcard, borrowed role/bootstrap (existing) | guard `T01-A` | Unchanged and passing on the E2 fixture |
