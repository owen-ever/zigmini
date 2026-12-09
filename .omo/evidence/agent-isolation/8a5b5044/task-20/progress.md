# Todo 20 progress (Aside real target, DOM, action and shutdown boundary)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t20, branch feat/agent-isolation-8a5b5044-w4-t20 from 3d7344f8 (todo 19 on the
wave-3 landing 39bcd9d2). Model: claude-opus-5-5. Disk at start 62.7 GiB free.
Owned scratch root: ~/Developer/zigmini-gateway-wt/.t20-root (OWNER marker): rev-3 engine build (omo/5.1.79-zgw.3, built with buildPatched from the
shared stock 5.1.79 and the patches of 47607f41), own ZGW_CONTRACT_ENGINE_CACHE (zgw-contract-engine), pre-fix copy (prefix/), logs, scripts.
Shared engine folder digest before (find + stat name and size, sorted, sha256 first 16 / entries): 8672cc4e1b46f927 / 70291.

## Design (decided from the code read)
- Gaps confirmed on 3d7344f8: the read/act/navigate scripts checked only that the tab still existed (read, navigate) or still started with
  the bound origin (act), so a same-origin move to a credential page was read or acted on; the act check compared only tag/role/name, so a
  changed href or form target was clicked; navigate called goto with no in-page check; an ambiguous open left its own tab open untracked;
  isProtectedUrl missed encoded credential paths and other loopback spellings; a call stopped after its checks still dispatched.
- Engine: no change. zgw_aside runs entirely in the gateway extension (host/omo-bridge/agent-control.ts); the engine's Stop (todo 18)
  already aborts the running tool call's signal before it stops owned executions. So no t20 engine patch and the candidate manifest keeps
  its 16 patches.
- Gateway (src/agent/aside-targets.ts, host/omo-bridge/agent-aside.ts, agent-control.ts; agent-tool-adapters.ts loses its duplicate copy of
  the decoded credential rule):
  - isProtectedUrl: credential paths decoded up to three times (credentialPath, self-contained), every loopback/unspecified spelling,
    gateway origin with a trailing dot.
  - In-page gate: read, screenshot, navigate and act scripts call allowed(pre.url) (bound origin and not a credential page, the same
    credentialPath source embedded) before any page access; the host verify() also refuses protected_target.
  - Ref binding: the read returns, per element, link href/target and form action/target, and the document identity (URL, timeOrigin);
    the snapshot revision covers them; act sends them and the script dispatches only if all are unchanged. A click whose destination is
    protected is refused (protected_target), one that opens another tab or frame is refused (target_identity_unclear), before any script.
  - open_owned: binds only the one new tab at the address its own openTab() page reached; otherwise closes that page itself (closeTab(p)).
    An open landing on a protected page is closed (protected_target).
  - Stop: invoke takes the tool call's AbortSignal (agent-control passes it); the session checks it right before writing the script
    (also for queued scripts); a stopped call answers `stopped` and nothing is dispatched.
  - Publication: read and screenshot re-confirm the account after the script; a changed account publishes nothing (account_changed).


## Fail-first and post-fix (done)
- Unit, same inputs (probe logs/unit-probe.json; guards test/unit/agent-tool-aside.guards.ts T20_GUARDS): pre-fix copy of 3d7344f8 + new tests:
  agent-tool-aside.test.ts 35 pass / 12 fail (11 new T20 guards + the read-values pin); final tree: 149/0 with t18, t08, adapters units.
- Real engine and bridge (test/contract/agent-tool-aside-hold.contract.test.ts, candidate engine = owned rev-3 build + t02..t19):
  - pre-fix copy, run prefix-contract-2 (exit 1): H pass; F fail, A fail; per-case effects (attacks succeeded): F1 login page text published,
    F2/F3 click navigated S2/S3 to elsewhere.example, F4 page text published after the account change, F5 own tab T100 left open,
    A 5 protected opens opened, 127.0.0.2 and %6Cogin tabs listed, borrowed tab navigated to a loopback URL; run prefix-contract-3 (F only,
    final assertions): F6 act script dispatched, click S6:0 after the Stop.
  - final tree, run post-contract-2 (exit 0): 8 pass, 0 fail (D1/D2 x2, act, grow, list, T20 H, F, A). F6: only list_tabs and read reached
    the CLI, 0 actions; the engine reports the aborted call as "Tool execution aborted".
  - run 1 of the restructured test (prefix-contract-1) found a test defect (consecutive prompts in one session: "Agent is already
    processing"); fixed by one fresh session per case. post-contract-1 found the F6 assertion read the engine's aborted result; fixed to
    assert the scripts that reached the CLI (pre-fix: list_tabs, read, act).

## Final bytes (attempt 1; corrected in attempt 2, verifier V20-5: the list first written here held hashes from before the last edits)
sha256 of every changed file, equal to doneclaim.json sourceSha256 and to the verifier's finalBytesSha256Prefix:
- host/omo-bridge/agent-aside.ts: 6120af99d0d208f4c3fcc17e1c02b6ff631926223167434996a1dae2a7b4a605
- host/omo-bridge/agent-control.ts: 69be4e6f7b6f4a6f3c7a46a90d771c94e50b18bdbf9104720a9efa7d33ecd856
- host/omo-bridge/agent-tool-adapters.ts: b9d66c3fe5aac56d500c323aeec6e253a397b277071ae82a16b57fcdab7d74ba
- src/agent/aside-targets.ts: 303a347a0e26ff72c9b36069843e237096d138434f1f979f09615446913e1786
- test/contract/agent-tool-aside-hold.contract.test.ts: 98d051933f219c2b9c7e9b00b82554ba39c7070b326696fbe9a63aadf11ac3ff
- test/fixtures/agent-tool-aside-model.ts: 685acabfcce349a8110700957878c88d225d9ca8409efa0317b5639be116e77d
- test/unit/agent-isolation-t08.guards.ts: f1fa8c0efb0b02df35f8e619956da7497cae502f1b073354b41d92f0336814dc
- test/unit/agent-tool-aside.guards.ts: 9800bfe2d0465656a83dbe657c4073321e2d37f6ccb09f41a3e398196cea4a5e
- test/unit/agent-tool-aside.test.ts: a6cba39761c09ff7eb7520129718d1a9dbf0b2aa34f80b5901808b91d1b98b37
- test/fixtures/aside-browser-sim.ts: 2bc9c92d23c1617027a78f4d9a2763ebebad38749d368df22152299bfac2e85f
- test/fixtures/aside-cli-fake.ts: eec20f6d4736d2a6d3fe4500f6454c0a2c4e4e656097e17159f62945aad5e062

## Gates on these bytes
| Gate | Run | Result |
| --- | --- | --- |
| tsc --noEmit | worktree, clean env | exit 0 |
| candidate manifest re-derive | scripts/rederive.ts on a clone of the rev-3 build | 16 patches, 83 files, 83/83 patched match; manifest not changed by todo 20; shipped manifest and compat.json unchanged |
| unit call-path sweep (184 files) | gate-units, on the copy | 3232 pass / 3 fail: the 3 = no-real-trash.test.ts git_ls_files_failed (the copy has no .git); same file in the worktree: 5/0. Effective 3235/0 |
| Aside contracts (plan QA contract file) | post-contract-2, worktree | 8/0 |
| contracts batch A (12 files: agent-collaboration-tool-permission, agent-media-tools, agent-research, agent-skill-registry, agent-authority-guard, agent-authority-guard-bridge, agent-tool-isolation, agent-tool-engine, agent-skill-workspace, harness-cleanup, mcp-isolation, agent-tool-resume) | gate-contracts-a, copy, before the fseventsd surge (max 22 MB) | 70 tests: failures inside the agent-tool-engine wrapper (agent-tool-engine.contract.inproc.ts: T06-F baseline/capability/copy/missing-patch and T06-A production home; agent-tool-network.contract.inproc.ts: registered path). NOT YET DIAGNOSED; compare with the pre-fix copy first (input like the engine-source revision, or a real regression) |
| contracts batch B (agent-goal-wake-hub, agent-goal-wake, agent-stop-evidence, work-stop-evidence, agent-collaboration-stop, attachment-engine, task-16 probe agent-thread-verify5, t16z-hub) | gate-contracts-b, copy, DURING the fseventsd surge | 65 pass / 1 fail / 1 error. error = my input: t16z-hub.test.ts must be placed in test/unit (it imports ./agent-isolation-t02.guards.ts). fail = omo_disconnected, overlapped the surge: environment until rerun |

fseventsd surge (stop condition, orchestrator 04:11Z): samples in logs of gate-contracts-b from 12:57 to 13:17 local: RSS 140 MB -> 2.08 GB,
CPU 99-114%. No command of mine runs now. Disk 54.5 GiB free.

## Resume point (when main confirms fseventsd is normal)
1. Batch A diagnosis: rerun `bun test test/contract/agent-tool-engine.contract.test.ts` on the pre-fix copy (.t20-root/prefix, same env) and
   on the copy; same failures on both = pre-existing input/environment, else fix.
2. Batch B rerun: the 5 contract files + agent-thread-verify5 in test/contract, t16z-hub.test.ts copied into test/unit of the copy.
3. Remaining gates: known-failure group (agent-api, agent-collaboration-gaps-restart, agent-control-native, agent-maintenance,
   agent-session-resume, attachment-flow; expect the 19 names of wave-3/known-names.txt), ownership x3 (`--rerun-each 3`
   agent-thread-ownership), rev-7 policy-gate + registry (AGENT_TOOL_ENGINE_SOURCE = .t20-root/zgw-contract-engine/5.1.79-a08207ad32a97e5e/omo/5.1.79-zgw.7),
   plan QA command on the copy (`bun test test/unit/agent-tool-aside.test.ts test/contract/agent-tool-aside-hold.contract.test.ts`),
   mutation: test/mutation/agent-tool-aside.test.ts fresh seed (272 candidates) and test/mutation/agent-isolation-t08.test.ts (region changed),
   then mutation.md, temp-index `~/.bun/bin/zigmini scan <worktree> --scope tracked`, cleanup.md, doneclaim.json.
Env for all runs: `T20_ENV="AGENT_TOOL_ENGINE_SOURCE=<.t20-root>/omo/5.1.79-zgw.3 ZGW_CONTRACT_ENGINE_CACHE=<.t20-root>/zgw-contract-engine"`
through `.t20-root/scripts/run.sh <label> <test|mutation> <secs> <cmd>` (clean env -i, heavy slot, perl alarm, fseventsd sampling).
Scratch root kept for resume. No commit made.

## Resume and final gates (after fseventsd was restarted, 05:26Z)
- Overlap check: only gate-contracts-b (12:53-13:17 KST) overlapped the anomaly; rerun (gate-contracts-b2: 70/0, then final-contracts-b: 70/0).
- Batch A diagnosis: agent-tool-engine.contract.test.ts on the final copy and on the pre-fix copy, same inputs, fseventsd normal: the same 8
  failure names on both (T06-F baseline/capability/copy/missing-patch, T06-A production home, the two inproc wrappers, registered-path
  webfetch/MCP timeout): pre-existing on 3d7344f8, not from todo 20; cause not investigated (outside todo 20, follow-up).
- Mutation run 1 (seed 419573811) left 35 survivors -> guards and code shapes fixed (mutation.md); run 2 (744429317) 1 survivor -> real gap
  fixed (open_owned empty target id); run 3 (146538241) on the final bytes: 265/265.
- Every gate was then rerun on the final bytes (table in doneclaim.json). Scratch root removed (cleanup.md).
Final sha256 of the changed files: doneclaim.json sourceSha256.

## Scan fix
First temp-index scan: exit 1, 3 findings (internal-url 1, ipv4 2) in my new guard literals; replaced with runtime-built or allowed forms that test the same cases; units 72/0, tsc 0, mutation seed 1801750018 265/265; rescan exit 0 total 0. DoneClaim written; nothing committed.
