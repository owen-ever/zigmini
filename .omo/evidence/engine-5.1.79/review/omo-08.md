# Changelog review: omo-08 (5.1.59 -> 5.1.54)

Slice: `lab/changelog/omo-08.md`, source omo-ai plugin CHANGELOG.md (shipped in omo-ai 5.1.79 npm package).
Sections covered: first `## [5.1.59] - 2026-11-03`, last `## [5.1.54] - 2026-10-31` (6 section headers: 5.1.59, 5.1.58, 5.1.57, 5.1.56, 5.1.55, 5.1.54; 5.1.53/5.1.52 were never published and their changes ship folded into the 5.1.54 section, so there is no separate header for them).

Counts per class (one row/line per distinct behavior, not per changelog bullet when one bullet bundles several PRs under one "Internal telemetry maintenance" line):

- A (overlap with a zgw patch file): 6
- B (absorbed, patch removal candidate): 0 — nothing in this slice reproduces a bug a zgw patch exists to fix; no removal candidate found.
- C (gateway engine-contract item changed): 1
- D (default/model/compaction/fallback policy changed): 5
- E (unrelated to the gateway): the rest (memory sync, Windows-only paths, TUI widgets, skills, research tooling, remote/device-service CLI, release/build tooling, telemetry, tests)

## A / B / C / D entries

| Version | Entry (short) | Class | zgw patch or gateway file | Risk | How to check |
|---|---|---|---|---|---|
| 5.1.59 | First message of a new session no longer stalls for several seconds (session-start latency fix) | D | gateway engine contract: `open_session` | from changelog only — no zgw patch file matches; gateway only calls `open_session`/`retain_on_disconnect` (`src/hub.ts:3906`, `src/work.ts`), it does not patch this path | Manual: time the first reply after `open_session` on 5.1.79 vs 5.1.51 for an interactive session |
| 5.1.59 | Workflow (DAG) views are now sent on session start/resume and to a client that reconnects to a running session; a workflow still running at session close resumes in the background | A | gateway file `src/agent/tool-catalog.ts:37` and `host/omo-bridge/agent-tool-adapters.ts:94` list `workflow`/`workpool` as spawn commands the gateway recognizes; patch `rpc-port` owns session open/close/reconnect routing (`senpi/modes/rpc/session-router-open.js`, `session-router-close.js`, `multi-session-host.js`) | confirmed in code — gateway treats `workflow` as a first-class spawn command and depends on session reconnect delivering current state, so this upstream reconnect-delivery change lands inside the surface `rpc-port` patches | Manual: start a workflow-spawning task, disconnect/reconnect the gateway's RPC client mid-run, confirm the DAG state the workflow view reports matches `/tasks` |
| 5.1.59 | Every reasoning default at `medium`/`xhigh` moves to `high` (daily-normal, daily-heavy, category chains, agent fallback chains, model-fallback default); model ids and `low`/`max`/`off` levels untouched | D | gateway engine contract: thinking level (`thinkingLevel` in `src/hub.ts:283,368,521,1252-1276`, `host/omo-bridge/agent-collaboration.ts:162`, `agent-control.ts:25`) | confirmed in code — gateway reads/forwards `thinkingLevel` for every session, so a session that does not set an explicit level now runs its agent categories one notch hotter after the upgrade | Manual: open a session that leaves thinking level unset, call `/efforts` (or read `get_state`), compare the resolved level/cost against 5.1.51 for the same category |
| 5.1.58 | Claude subscription sign-in works again (5.1.58 headline fix) | A | patch `provider-port` (`senpi/core/extensions/builtin/anthropic-subscription/*`, `auth-storage.js`, `credential-accounts.js`) | confirmed in code — `host/omo-check/patches/README.md` (lines ~267-590) documents the gateway's own `anthropic-subscription` auth-lane/refusal/failover wiring against exactly these files, so an upstream sign-in regression-and-fix round-trips through the patched surface | Manual: sign in with an anthropic-subscription account against the 5.1.79 node_modules tree and confirm `open_session` + a turn succeeds; no existing automated test covers live sign-in |
| 5.1.58 | A delegated `task` now only tries the models designated for it and never falls back to the parent session's model on any failure; ends with `failure_kind: "model_chain_exhausted"` listing every model tried; `categories.<name>.provider_lock` is ignored | D | gateway engine contract: task/category model chains (no `failure_kind` string found in gateway src/host) | from changelog only — grep for `failure_kind` and `model_chain_exhausted` in `src/` and `host/` found no matches, so the gateway does not branch on this string today, but it spawns `task`/`workflow` nodes whose fallback behavior this changes | Manual: force every model in a test category's chain to fail and read the resulting task error through `task_output`/`/tasks`; confirm it now reports `model_chain_exhausted` instead of silently running on the parent's model |
| 5.1.57 | Claude subscription sign-in now goes through the Claude Code CLI; existing accounts are asked once to re-sign-in | A | patch `provider-port` (`senpi/core/extensions/builtin/anthropic-subscription/auth-lane.js`) | confirmed in code — same auth-lane surface as the 5.1.58 row above, documented against this patch in `host/omo-check/patches/README.md` | Manual: with an existing anthropic-subscription account signed in under 5.1.51, upgrade to 5.1.79 and confirm the one-time re-sign-in prompt appears and name/pin/order survive |
| 5.1.57 | A finished turn no longer sits at "Working" while an extension's settle handler is slow | A | patch `compaction-port` (`senpi/core/extensions/runner.js`, `senpi/core/extensions/types.d.ts`) | from changelog only — `extensions/runner.js` is a file the `compaction-port` patch edits, but grep of gateway `src/`/`host/` found no literal "settle handler" hook, so the overlap is at the patched-file level, not a confirmed gateway-visible symptom | Manual: run a turn with a slow compaction/extension settle path (e.g. near a compaction boundary) on 5.1.79 and confirm the turn's finished state (not "Working") matches what the gateway UI shows |
| 5.1.57 | A Claude OAuth token given to the plain `anthropic` provider is now refused with a pointer at `/login anthropic-subscription` instead of being sent as Claude Code | A | patch `provider-port` (`senpi/core/extensions/builtin/anthropic-subscription/errors.js`) | confirmed in code — `errors.js` is the exact file `host/omo-check/patches/README.md:341` documents the gateway patching for refusal classification | Manual: configure a Claude OAuth token under the plain `anthropic` provider id and confirm the refusal message, not a silent Claude-Code-identity send |
| 5.1.56 | Completed-turn memory journal counters are now delivered before `agent_settled`/`agent_idle`, even when the bounded maintenance observer expires; late full snapshots preserve newer journal accounting | C | gateway engine contract: `agent_settled` event (consumed in `src/hub.ts:1809,3217`, `src/speech-summary.ts:64`, `src/work-watch.ts:447`, `src/work.ts:993-995`, `host/omo-bridge/agent-control.ts:470`, `host/omo-bridge/task-control.ts:174`) | confirmed in code — the gateway hard-depends on `agent_settled` arriving in a specific order relative to other signals (`src/hub.ts:1809` even has a comment: "agent_settled may precede the RPC ACK. Do not strand updates arriving in that interval."); re-ordering what is delivered before `agent_settled` is exactly the kind of timing change that code is defending against | Manual/regression: trigger a completed turn and confirm `agent_settled` still arrives where `src/hub.ts` and `src/work.ts` expect it relative to journal/counter data; no dedicated unit test file found under `test/` for this ordering — add one if this slice is ported |
| 5.1.55 | The `omo-ai` installer/launcher no longer rewrites the Claude Code version the engine advertises on Anthropic OAuth requests (senpi dropped that request path); engine preparation keeps only the compile-safe css-tree data and the RPC stream guard | A | patch `provider-port` territory (anthropic-subscription auth identity); no literal "Claude Code version" string found in gateway `src/`/`host/` | from changelog only — the gateway does not itself do this installer-side rewrite (grep found no match), but it is in the same OAuth-identity area the `provider-port` patch's auth-lane/refusal files cover, so a regression here could surface as an auth-lane symptom | Manual: confirm `zigmini setup`/`zigmini update` on 5.1.79 still completes engine preparation without an "unsupported Senpi" failure |
| 5.1.55 | New `models_distribution: "round_robin"` option for categories/agents to spread task children across configured model chains; default stays `sequential` (unchanged) | D | gateway engine contract: category/task model-chain config (no `models_distribution` key found in gateway `src/`/`host/`) | from changelog only — opt-in only; the gateway's own config was not found to set this key, so current behavior (sequential) is unaffected, but any future gateway config change here is subject to this new default-is-unchanged guarantee | Manual: confirm the gateway does not set `models_distribution` anywhere in its generated `omo.json`, so the documented "sequential" default still applies |

## E entries (unrelated to the gateway), grouped per version

### 5.1.59 - 2026-11-03
- Agent kill/pkill/killall commands that would hit protected processes are refused — agent shell-safety guard, not a gateway RPC contract item.
- Memory sync refuses an over-long Windows path (MAX_PATH) — Windows-only memory-sync path handling; gateway runs macOS-only.
- The task widget no longer keeps finished team members as "process completed" rows — TUI widget rendering; the gateway renders its own UI, not the engine's TUI.
- Memory sync validates item keys against path-escape/`.git`-folding attacks — memory-sync security hardening; the gateway does not use OMO's memory-sync feature.
- Memory git commands disable `core.fsmonitor` to avoid a stray daemon — internal memory/git housekeeping.
- `fact verify` now parses SVG `<foreignObject>` as HTML — ulw-research/fact-check tokenizer, a skill feature.
- `task_output` returns `no_progress` on a repeated unchanged peek instead of replaying the same record — internal context-budget optimization for `task_output` polling; no engine contract field changed.
- `omo trust ensure --json [--wait] [--lease-pid <pid>]` CLI for the launcher trust stage — launcher/trust CLI the gateway does not invoke.
- New `eval-integrity` shared skill — a skill, not engine runtime behavior.

### 5.1.58 - 2026-11-02
- A timed-out/cancelled ultimate-browsing template now gets a graceful browser quit (SIGTERM then SIGKILL) — browsing skill/template process cleanup.
- The `dev-browser` skill's standalone command now releases port 9223 cleanly before `server.sh` — dev-browser skill internals.
- An unacknowledged task-host session close is now reachable by teardown so detaching releases its transport — internal task-host session bookkeeping; grep of gateway `src/`/`host/` found no reference to "task-host" session handling, so this is engine-internal.
- macOS EQ.omo goldens for E21-E24 re-recorded; recording now refuses a host-only/terminal-event golden — internal test-fixture tooling.
- Device service SDK can download/verify/install the OmO device service — "nothing calls it yet"; unused feature.

### 5.1.57 - 2026-11-01
- `/gpt-account unblock <id>` clears a usage-limit block after a provider-side reset — a user-facing slash command in OMO's own TUI, not an RPC the gateway drives.
- Startup warns when a skills root's ignore file hides a skill folder — skill-loading diagnostics, not the gateway's `--extension`/`-e` contract.
- The skill-invocation limit of five per prompt is removed (every invoked skill now loads) — skill loading behavior, distinct from the extension-loading contract item.
- Internal telemetry maintenance (the one `### Fixed` bullet) — no externally visible behavior described.

### 5.1.56 - 2026-11-01
- Engines no longer read `SSL_CERT_FILE`/`SSL_CERT_DIR`; use the OS certificate store, the desktop app's Extra CA certificates setting, or `NODE_EXTRA_CA_CERTS` for a self-started server — cert-trust source change for the engine subprocess; grep found no `SSL_CERT_FILE` reference in gateway code, so the gateway does not currently rely on these variables when it spawns the engine.
- On Linux, OmO now trusts only the distro's generated certificate bundle (`update-ca-certificates`/`update-ca-trust`) — Linux-only; the gateway targets macOS.
- Memory git hooks no longer initialize unrelated supervisor modules before checking staged notes — memory/git hook startup-time fix.
- Memory command tests avoid redundant hook checks while seeding fixtures — internal test change.
- Engine CA importer's launcher trust stage (verify/adopt or acquire a private generation, exec once) — launcher/cert-trust rollout increment the gateway does not invoke.

### 5.1.55 - 2026-11-01
- `remove-ai-slops` names the two Bun scripts (`check-test-junk.ts`, `mutation-proof.ts`) the `programming` skill ships — skill documentation wiring.
- The `programming` skill ships `check-test-junk.ts`/`mutation-proof.ts`, Bun scripts for junk-test detection and mutation proof — skill tooling, not engine runtime.
- `remove-ai-slops` prunes junk tests with the same R/F/C/D table as the gate reviewer — skill/process tooling.
- senpi-task: a message to a daemon task mid-launch keeps its input identity; `effect_seq` no longer rolls back — internal task-daemon record bug; grep found no `effect_seq` reference in gateway code.
- Internal telemetry maintenance (`#11882`) — no externally visible behavior described.
- `omo remote attach` on Windows reports a stopped device service plainly — Windows-only remote-attach CLI.
- Memory sync recovers after a transient empty OS-credential-store read — memory-sync credential handling.
- `omo host ensure` on Windows forwards a private pipe pair correctly through npm/Bun re-exec — Windows-only host-launch plumbing; the gateway is macOS-only and POSIX socket forwarding is explicitly unchanged.
- Memory git failures without output now report exit code/signal/elapsed time — memory/git diagnostics.
- The compiled-worker relocation test no longer hangs intermittently — test-only fix.
- The maintainer `omob` build compiles the engine trust helper in its own cargo call — desktop release-build tooling.
- Validate retained research source bytes before reuse and preserve original capture time — ulw-research feature.
- Memory `/doctor` names the cause of parked facts batches in plain words; `/facts retry` reports per-batch outcome — memory `/doctor` UX.
- A skill MCP server's `timeout` (its own `mcp` frontmatter/`mcp.json`) now bounds every direct MCP request — skill-level MCP config, distinct from the gateway's built-in extension loading.
- Simplified OpenCode agent assembly (removed redundant type assertions/unused inventory); explicitly no behavior change — refactor with no behavior change.
- `omo remote` checks sign-in first and stops with one line when signed out/keychain locked — remote-CLI feature the gateway does not use.
- `omo remote attach <device>/<session>` shows another device's session, observe-only — remote-CLI feature.
- `omo remote status | devices | sessions | enable | disable` — remote-CLI feature backed by the device-service SDK.
- Computer use (macOS): `type()` into a Screen Sharing/iPhone Mirroring window maps keys by layout — computer-use skill feature the gateway's engine contract list does not cover.
- Command Code offered as a custom provider during setup when `CMD_API_KEY`/`COMMANDCODE_API_KEY` is present — optional provider setup, opt-in only.
- Simplify agent-usage reminder state reuse, explicitly without changing caps/suppression/cleanup behavior — internal refactor, no behavior change.

### 5.1.54 - 2026-10-31 (also covers unpublished 5.1.53/5.1.52)
- `programming` skill's Go scaffolder writes LF files on every platform — skill scaffolder, not engine runtime.
- `programming` skill's Python/Rust/Go scaffolders now run on Bun instead of `uv`/`typer` — skill tooling dependency swap.
- `programming` skill routes every test file to a testing reference (authoring gate, junk-test classes) — skill documentation routing.
- The release check for the macOS keychain helper accepts a correctly signed helper again (ignores `codesign`'s `/* exists */` notes) — maintainer release-signing tooling, not a runtime engine contract.

## Notes on method

- Patch and contract overlaps were checked against `lab/context.md`'s 13-patch file list and the contract checklist, then confirmed where ambiguous by grepping `~/Developer/zigmini-gateway-wt/engine-5179-383c012a/src` and `host` for the relevant RPC command, event name, or config key (e.g. `agent_settled`, `thinkingLevel`, `workflow`, `retain_on_disconnect`, `anthropic-subscription`, `failure_kind`, `models_distribution`, `SSL_CERT_FILE`, `effect_seq`) and by reading `host/omo-check/patches/README.md` for which gateway patch already documents a given upstream file.
- No class-B (absorbed) entries were found: nothing in this slice reproduces the specific bug any of the 13 patches exists to fix (compaction recovery, provider failover, long-context compaction model selection, agent-tool authority, thinking-scope, or the originalInput/protected-region patches). Proving a B candidate needs a test run against the patch's own regression test, which this review (a static read, no test execution) did not perform.
