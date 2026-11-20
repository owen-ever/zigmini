# Task 5, attempt 2 - A (adversarial)

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1-t05, branch feat/agent-isolation-8a5b5044-w1-t05, HEAD 862a13889f6a7e78470c2ddc207e186360a9b4c4 (todos 1-4 and 6). Attempt-1 and attempt-2 changes are uncommitted.
- Candidate engine: E1 source ~/.zigmini/omo/5.1.51-zgw.8 (read only; baseline manifest revision 8 patched hashes verified before every clone). Candidate manifest test/fixtures/agent-isolation-candidate.manifest.json sha256 a4e1cbcace5b98124965769111a59e4f9aed47c8f3247eb512f6ec22ea8c5d81, patches t02, t03, t05. t05 patch host/omo-check/patches/omo-5.1.51-agent-isolation-t05.patch sha256 8b2b782ad26bf683f9d90918b5f9c736b7cc010e1fb7f92da8ae5b90953959bf.
- t05 target files (originalSha256 = E1 file, patchedSha256 = after t02+t03+t05):
  - node_modules/@code-yeongyu/senpi/dist/core/agent-session.js: 176250a93f22f27b73a068e996fac5de75b885ce7c114e14b23c04c9905985c2 -> f54d89521a1f74f665135aaf59c5331b442b4f1b8da44e7601b34b473a1d06bf
  - node_modules/@code-yeongyu/senpi/dist/core/skill-access.js: 21f1ab089e97c2128f14c3cba9cff07c8f6737a144923263789e04827b6d3e4b -> b9e208e806ba4975fcfb389160718e95231a9e99d16d3b93054d9c58cebe7403
  - node_modules/@code-yeongyu/senpi/dist/core/extensions/builtin/mcp/skills.js: d2f652c9032a71efbfcb3986c5947225dde262510c24378d52ec0c6bd9a2e034 -> efc6541c1d4e1573a17bf479192d63c0da131d18e36eb0771a7c8e2f889c4509
  - node_modules/@code-yeongyu/senpi/dist/core/extensions/builtin/mcp/index.js: 26a8dc24d602b74bac72f089471c71f8145091ac18ced3b8a089b31da33f3e06 -> 7712cebef55b593cc575056b4f258f47b0fb017f5b97a4ecfa1d7492a5a6d630
- `git -C <wt> diff --stat` (tracked files; new files listed below):
```
 .../agent-isolation/8a5b5044/qa-index.json         | 243 +++++++++++++++++++
 host/omo-bridge/agent-control.ts                   | 270 ++++++++++++++++++++-
 src/hub.ts                                         |  20 +-
 test/fixtures/agent-control.ts                     |   4 +
 .../agent-isolation-candidate.manifest.json        |  20 +-
 test/unit/agent-web.test.ts                        |   4 +-
 6 files changed, 538 insertions(+), 23 deletions(-)
```
  New: host/omo-check/patches/omo-5.1.51-agent-isolation-t05.patch, test/unit/agent-isolation-t05.guards.ts, test/unit/agent-isolation-t05.test.ts, test/mutation/agent-isolation-t05.test.ts (all three test files began in attempt 1).
- sha256 of the final files: {"host/omo-bridge/agent-control.ts": "e7430353cbae8bfe8bfe68e3f2c6acb6a52e3063cb028bb071737d7ab01d35a9", "src/hub.ts": "534432bf6a6df5c6c5f9c7a39269b28c36241ce8b1776145afb86ea91f8d3b18", "test/fixtures/agent-control.ts": "62a5fac1765e840c3cc57e639aa705012ed6b3c0186a75fbbdefc36de0d3e098", "test/fixtures/agent-isolation-candidate.manifest.json": "a4e1cbcace5b98124965769111a59e4f9aed47c8f3247eb512f6ec22ea8c5d81", "test/unit/agent-web.test.ts": "0359c0b3cda13a7b0a9cf9dcad3f43681fa9738e93bb16911f7b4ec786f67758", "host/omo-check/patches/omo-5.1.51-agent-isolation-t05.patch": "8b2b782ad26bf683f9d90918b5f9c736b7cc010e1fb7f92da8ae5b90953959bf", "test/unit/agent-isolation-t05.guards.ts": "045dff29d46d23b1bfa5a53f5b01f227a03608e1c4b06e2953da59729c47c6c8", "test/unit/agent-isolation-t05.test.ts": "b2d80f3dd0c09c4385fb4e093bec801c84aee15626dd409df3799562e5b67e19", "test/mutation/agent-isolation-t05.test.ts": "fb2f722597d59aa60a5b3b39f054dd6b6f57b0e395309c7fc2faa0ef77ab0947"}
- Logs: attempt-2/logs/ (home as ~, temp roots as $TMPDIR). Every command ran in the foreground in its own heavy slot as `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy <kind> -- <command>`.

## Probes
- Prompt injection (untrusted text after the gateway check): QA-T05-A "the engine refuses a skill outside the applied manifest that a later input transform injects". The user text passes agentControl's check. A later input transform appends `$skill:b`, as the engine's own @mcp: resource expansion does when it inlines resource text. Inline `$skill:<name>` always executes in the engine. Result: `SkillBindingError: skill_not_applied: b` with nothing expanded. A session without a binding (main/work) still expands b, so main/work behavior is unchanged. Before the fix this expanded b (fail-first log).
- Non-allowed sidecar: b's mcp.json declares `beta`. The managed session never registers it; before the fix it did.
- Malformed input: see F.md (malformed manifest guard).
- Stale state: changed file after the check (F.md), re-application to no skills (F.md), failed reload (F.md).
- A premise found wrong: an early guard assumed `/skill:9x` (a digit-led name) slipped past the gateway regex into the engine. A probe (logs/probe-9x.log) showed the engine grammar needs a leading letter too, so `9x` is never an invocation. The guard was replaced by the injection case above, and no fix was made for `9x`.
- Misleading success output: the todo-6 QA failures are not this attempt's. Identical names and 409s appear on the attempt-1 tree and on HEAD (H.md).
- Isolation incident (found and fixed during this attempt): the first engine-guard runs (01:17-01:36 KST) ran the clone in-process with the real home. Bun's os.homedir ignores a HOME changed at run time, so a HOME override does nothing. The engine wrote ~/.senpi/agent/extensions/ (new), ~/.senpi/agent/logs/mcp/skills.log (new; only this task's fixture warnings) and 1701 files in ~/.senpi/agent/cache/extension-modules/.
  - Cleanup: all of them were born after the task marker and before the fix. They were moved to ~/.Trash/zgw-t05a2-senpi-20261121-014329 (1702 files); 567 older cache files were kept.
  - Fix: the guards now set SENPI_/OMO_CODING_AGENT_DIR to the clone's temp agent folder, SENPI_/OMO_OFFLINE=1 and SENPI_TEST_AGENT_DIR_GUARD=1 (the engine then throws on the real agent folder), as agent-tool-resume.contract.inproc.ts does.
  - Proof: after the fix, `find ~/.senpi -newer <marker>` lists 0 entries from my runs.
  - No other home folder was written by these runs: ~/.omo shows only the live sessions' own files, with no mcp logs.
- Teardown leak (found and fixed): `session.dispose()` alone does not run the extensions' session_shutdown, so agentControl's empty snapshot root ($TMPDIR/zgw-agent-skills-*) stayed after each engine session. engineSession now tears down as agent-session-runtime.js does: emitSessionShutdownEvent(..., quit), then dispose(), then whenToolChildClosed(). After the fix a run leaves 0 such folders. The 24 earlier empty folders were moved to the Trash with this task's temp root (cleanup.md).
- Not applicable: cancel/resume (no resume path changed; todo-3 QA green with t05). Dirty worktree (only the owned worktree was edited; fail-first ran in scratch copies). Repeated interruptions (none).
- Hung or long commands: probes ran under `perl -e 'alarm shift; exec @ARGV'`. A queued optional full mutation sweep never started (the mutation slot was held by another task's full test:mutation); its orphaned waiter (my pid) was stopped (mutation.md).
