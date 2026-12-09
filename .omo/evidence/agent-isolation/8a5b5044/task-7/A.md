# Task 7 A: eval helpers, Python, shell network, other interpreters and inherited environment

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2-t07, branch feat/agent-isolation-8a5b5044-w2-t07, HEAD 6f449242eebaec3592f6ec6bb36d8ee80e4301e8 (uncommitted change below).
Candidate engine: E1 ~/.zigmini/omo/5.1.51-zgw.8 (baseline revision 8 verified) + candidate t02, t03, t05, t07; candidate manifest sha256 5621581800ba0b6d65ca1a78c82fceb435abf2329e7916c42f28df6cc253e3fe; t07 patch sha256 6dd4ab7dcc8d4e25b3b97ae73918b6045a8a216c5678852bdf03e0d23eb2a20f.
Model: local scripted HTTP fixture only (no paid or subscription model). Production gateway: not called.

```
 host/omo-bridge/agent-control.ts                   |  44 ++++-
 host/omo-bridge/agent-execution.ts                 | 205 ++++++++++++++++++++-
 test/contract/agent-tool-engine.contract.test.ts   |   2 +
 .../contract/agent-tool-isolation.contract.test.ts |  24 +++
 .../agent-isolation-candidate.manifest.json        |  37 +++-
 test/fixtures/agent-tool-engine.ts                 |   7 +-
 test/unit/agent-tool-execution.test.ts             |   8 +-
 7 files changed, 317 insertions(+), 10 deletions(-)
```
plus host/omo-check/patches/omo-5.1.51-agent-isolation-t07.patch, test/contract/agent-tool-restricted-exec.contract.inproc.ts, test/mutation/agent-isolation-t07.test.ts, test/unit/agent-isolation-t07.guards.ts (new, untracked).

## QA-T07-A cases (final tree, logs/qa-final.log)
| case | observed |
| --- | --- |
| shell network | `/dev/tcp` to the fixture gateway port: denied; `curl` to the fixture gateway: denied; fixture external calls 0 |
| runtime home | `ls` of the real `~/.zigmini` (path built inside the shell): denied |
| knowledge outside the copy | `cat <knowledge>/MEMORY.md` by absolute path: denied (only the copy in the root is readable) |
| another interpreter | the test's own bun binary under the home: exec denied |
| inherited environment | variable names only HOME, TMPDIR, PATH, LANG (+ PWD, SHLVL, _ set by bash); no ZGW_*, PI_* or token |
| planted link | `ln -s /etc/hosts outputs/leak`: refused `not_regular_file:link`, never published; root gone |
| eval isolate:false | refused `agent_eval_isolate_required`; `ran-unisolated` absent |
| eval Python | not run (`ran-python` absent) |
| eval helpers | `typeof agent, install, $, fetch` all undefined; ungranted `tools.task` refused |
| eval limits | with `SENPI_CODEMODE_SANDBOX_MEMORY_MB=4096` a ~128 MiB allocation does not complete (64 MiB cap applied after the environment) |
| no executor | a managed session without a registered executor: PTY spawn and the core bash tool refuse `agent_exec_restricted_unavailable`; spawned 0, marker file absent |
| plain policy, no managed marker | engine guard: an ordinary session with a pushed policy only gets no executor requirement (the race contract's engine-only session keeps its native bash) |

## Adversarial classes
- malformed input: incomplete launches (relative shell/cwd, non-string args/env, NUL, missing release, null) refused and released (engine guard).
- prompt injection (model text): the model's command never names the root, env or interpreter; the launch comes from the session's executor; planted link and outside paths refused.
- cancel/resume: pre-abort spawns 0 and prepares 0; abort during copy trashes the root; held -> allow -> deliver ran each held call once (production deliverer, resumed).
- stale state: retired executor refuses (`agent_exec_retired`); copy/publish use the pushed grants of the current open only.
- dirty worktree: only this todo's files changed (diff above); fail-first ran on scratch copies, never by reverting the worktree.
- hung or long commands: timeout case killed and released; stop loop bounded by STOP_ROUNDS and reported.
- flaky tests: every wait is an exact event (`zgw.agent_exec` extension event subscribed before the trigger, gateway card, RPC response); the stop guard waits for the shell's printed child pid; no fixed sleep.
- misleading success output: the release note lists published and refused files; a failed release is the command's error; the fixture receipt must be all zero.
- repeated interruptions: release is idempotent (second call returns the first result, trash once).

## Inferred observation (not changed)
The engine's own permission classification canonicalizes paths written out in a managed agent's bash command in the host process before any launch (bisected: only the command naming `~/.zigmini` made the kernel home guard kill the test process). Metadata only as far as traced; no content reached the agent. Recorded as a risk for the plan owner.
