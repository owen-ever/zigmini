# F2 round 3 fix: B1-r3 (a not-ready session's warning was dropped) and R4-r3 (no mutation region for the loop tick wiring)

Findings: `final/F2-r3.md`, `final/F2-r3.json`. Branch `feat/agent-isolation-8a5b5044-ffix-r5`, base INT `f63282ff` (tree `758d26e3`).
Fix commit `c1300917` (tree `78b4a181`), author and committer owen-ever.

## B1-r3

### Cause (confirmed by code flow and the fail-before run)

- `host/omo-bridge/agent-control.ts` `warn()` marked a warning `startup: !ready` and put it in the startup list while `!ready`.
- `src/hub.ts` `agentWarningNotice` shows only `startup: false` events. The Hub reads the startup list (`zgw.agent_warnings`) once, when
  it opens the session after `session_start`, and it does not replay that list on a reattach (`src/hub.ts`, `if (data.attached !== true)`).
- `!ready` is not the same as "the Hub will read this from the list". After a failed `session_start` (definition fetch error at open, or
  a failed reload) the session stays not ready, so every later warning (the owner's input gives `agent_not_ready`) was put in a list
  nobody reads again and was marked `startup: true`, so its live event gave no notice. The owner's input was consumed with no notice.

### Rule chosen

A warning is a startup warning only while a `session_start` run is in progress. `session_start` now increments a counter `starting`
and decrements it in a `finally` (the old handler body is `startSession(ctx)`), and `warn()` uses `starting > 0` for both the list
push and the event's `startup` field. One rule, in one place; the Hub is unchanged.

Why this option and not "the Hub shows `startup: true` events after its open-time read":

- The extension knows exactly when its own `session_start` runs; the Hub would have to infer which live events were already in a list
  it read, by arrival order on the channel, and dedupe them. The `startup` field now means exactly "this warning is in the list".
- Exactly one notice per warning in both cases:
  - startup case: the warning is in the list (shown once at open) and its live event has `startup: true` (no second notice);
  - late case: the warning is not in the list and its live event has `startup: false` (one coded notice, `agentWarningNotice`).
- The ffix-r3 coded notice is kept: the late warning reaches web and Android as `{ kind: "agent-warning", code, message }`, so the
  plain-words text (`agentWarningText`, `noticeText`) applies. `ui.notify` is still not used, so nothing is shown twice.
- Main and work sessions are unchanged: they do not load `agent-control.ts`.
- Residual (estimated, not changed here): a `session_start` that runs while the Hub is already attached (an in-place engine reload with
  no new open) would still put its warnings in a list the Hub does not read again. No such path was found in the gateway: a definition
  change rotates the session and the Hub opens it again (reads the list); a cold resume reopens (reads the list).

### Fail before, pass after

| Run | Tree | Result |
| --- | --- | --- |
| `fail-before-t05-b1r3` | f63282ff + the new guard only (diff `c4ed03c0597a`) | exit 1: `actual ["agent_not_ready", true]`, expected `false` |
| `unit-1` | f63282ff + fix (diff `27af2abac376`) | t05, agent-control, agent-compaction, t19 all pass; the new guard passes (119 pass, 1 fail: the first version of the new t17 guard, fixed below) |

The new guard (`test/unit/agent-isolation-t05.guards.ts`, "F4-B3 B1-r3 ..."): a session_start warning (`memory_over_cap`) is in the
open list and its event gives no notice; then a failed reload (definition 404) and the owner's input `hello`: the input is handled, the
warning is `agent_not_ready` with `startup: false`, `agentWarningNotice` gives the coded notice, the open list stays empty, and no
`ui.notify`. Its name starts with `F4-B3`, so the `agent-skill-sdk-readiness` mutation spec runs it.

Mutation anchors that named the old line text were moved to the new text (same lines): `agent-skill-sdk-readiness` (plus the list-push
line as a new region) and `agent-compaction`. The `agent-compaction` spec uses no relational operator, so that line gives it no
candidates now; the relational mutants of both lines are in `agent-skill-sdk-readiness` and were killed (below).

## R4-r3

- New t17 engine mutation regions (`test/unit/agent-isolation-t17.guards.ts` `ENGINE_MUTATION_REGIONS`): the source choice and admission
  block of `dispatchTick` (11 lines), `settleRefusedTick`, and the authority-change listener (`policyHeld` re-dispatch).
- New ENGINE guard "T17 engine (F2 R4-r3) ...": it builds `loop/index.js` and `scheduler.js` with every candidate patch beside the
  candidate `dispatch.js` (other loop files linked to E2), starts the real loop extension on a stored state, and checks:
  - an agent-set wake (`wakeupSource: "model"`) with no `schedule_wakeup` grant is refused (`agent-wake-refused`, source `loop_wakeup`,
    `agent_wake_not_granted:no_grant`) and the owner-loop tick of another session is delivered;
  - with the grant both are delivered;
  - while the policy is pending both wait, and the bind's authority change delivers each once (bounded wait for the delivery, no sleep).
- No engine patch bytes changed.

M2 (`const source = "loop";`, the reviewer's mutant) through the repository's runner (`runControl` + `runMutant`, run `m2-hand`):
control 260 ms, then **killed** by the new guard (`Expected values to be strictly deep-equal`). The reviewer's run on f63282ff showed
it surviving the old unit file.

Contract "T17-A T066 revoked" on revision 16 (run `contract-t066-revoked`): pass ("after the owner revokes schedule_wakeup the agent's
wake starts no turn, while the owner's fixed /loop still ticks").

## Mutation watch (fresh random seeds; records in `mutation/` and the logs)

| Spec | Seed | Sample / candidates | Killed | Survivors |
| --- | --- | --- | --- | --- |
| `agent-isolation-t17` (engine) | 1969417371 | 40 / 43 | 40 | 0 |
| `agent-isolation-t17`, every candidate (`ZGW_MUTATION_COUNT=43`) | 111788451 | 43 / 43 | 43 | 0 |
| `agent-skill-sdk-readiness` | 822816213 | 40 / 46 | 40 | 0 (both `starting >= 0` mutants killed; the list-push one by the B1-r3 guard) |
| `agent-compaction` | 1370223578 | 7 | pass | 0 |

New tests: 2 (the t05 B1-r3 guard and the t17 R4-r3 guard). Both run under seeded code mutants: 2 of 2 (100%, at least 20%).

## Runs

`runs.jsonl` has one line per run: command (home as `~`, cache as `<user-cache>`), cwd, HEAD, `HEAD^{tree}`, uncommitted files and the
hash of their diff (this folder and the `node_modules` link excluded; `e3b0c44298fc` is the empty diff), exit, seconds, sanitized log
path, free disk (GiB) and fseventsd memory (MB) before and after. The sanitized logs stay in this worktree's `runs/` folder; `*.log` is
gitignored, so they are not in the commit (as for F4-B3). Every run went through
`bun ~/Developer/zigmini-gateway-wt/.8a5b5044-tmp/heavy-dev/host/heavy-slot.ts run <kind> --clean-env -- env -i HOME PATH USER LOGNAME
SHELL TMPDIR LANG=en_US.UTF-8 PI_SESSION_FILE ZGW_HEAVY_SLOT ZGW_CONTRACT_ENGINE_CACHE=<scratch>/zgw-contract-engine ...` under a perl
alarm; test runs after the engine build also set `ZGW_OMO_BIN=<scratch>/zgw-contract-engine/5.1.79-fb16ea40801f06a2/omo/5.1.79-zgw.16/...`,
and mutation runs set `ZGW_MUTATION_EVIDENCE_DIR` to `mutation/` here.

| Run | Kind | HEAD | Exit | Result |
| --- | --- | --- | --- | --- |
| fail-before-t05-b1r3 | test | f63282ff + guard | 1 | expected failure (above) |
| build-engine-rev16 | omo-check | f63282ff + fix | 0 | revision-16 cache `5.1.79-fb16ea40801f06a2` built by the repository's builder (`ensureContractEngine` + `buildContractTree`); stock 5.1.79 taken as an APFS clone of the existing revision-15 cache, no registry |
| unit-1 | test | f63282ff + fix | 1 | 119 pass, 1 fail (first version of the new t17 guard: two loops in one stored state, only one recovered; rewritten to one loop per state) |
| unit-t17-2 | test | f63282ff + final bytes | 0 | t17 16 pass |
| tsc-2 | test | f63282ff + final bytes | 0 | `tsc --noEmit -p .`, no output |
| m2-hand | test | c1300917 | 0 | M2 killed |
| mutation-1 | mutation | c1300917 | 0 | t17 40/40, sdk-readiness 40/40, agent-compaction pass |
| contracts-skills | test | c1300917 | 0 | agent-skill-registry + agent-skill-workspace: 72 pass, 0 fail |
| contract-t066-revoked | test | c1300917 | 0 | 1 pass |
| mutation-t17-all | mutation | c1300917 | 0 | 43/43 |

- The bytes of the five changed files at `unit-1` (except the t17 guard file) and at `unit-t17-2`/`tsc-2` are the bytes of `c1300917`:
  nothing was edited between those runs and the commit, and `git status` after the commit showed only the untracked `node_modules` link.
- Free disk stayed 94 GiB; fseventsd stayed 6-13 MB.
- `tsc-1.log` (no record line; the chain was stopped): my first type-check used `bun x tsc`. The worktree had no `node_modules`, so
  `bun x` resolved and downloaded 42 packages from the npm registry into bun's cache before I stopped it. That broke the no-network rule.
  No repository file changed. I then linked the INT checkout's `node_modules` (same `package.json` and `bun.lock`) for `tsc-2` and
  removed the link at the end.

## Notes for the orchestrator

- CHANGELOG / patch notes (not edited here): B1-r3 is a regression of the unreleased ffix-r3 change, so the existing F4-B3 entry can say
  that a not-ready agent session's warning (for example after a failed definition fetch) is shown as a coded notice when the owner
  types.
- qa-index / crosswalk rows to link to this folder: F2 B1-r3 (`runs/fail-before-t05-b1r3.log`, `runs/unit-1.log`, `mutation/*sdk-readiness*`),
  R4-r3 (`runs/m2-hand.log`, `mutation/*t17*`, `runs/contract-t066-revoked.log`).
- Follow-up candidate (seen, not fixed): a run of `test/unit/agent-isolation-t05.test.ts` left one `zgw-t05-engine-*` folder in the
  shared temp folder (born with `unit-1`; merge2 saw the same). I removed it.
- F3/F4 cross-check 1 (an agent whose definition fetch fails shows a notice when the owner types, web and Android) is covered here only
  at the extension and Hub-function level; no screen run was done.
