# F1 round 4 fix (work 8a5b5044): /loop ticks go through the todo 17 wake admission (F1-r2 R2-B1, T066)

Branch feat/agent-isolation-8a5b5044-ffix-r4 from ffix-r2 247dac4b. Run records: `records.jsonl` (HEAD, HEAD^{tree}, the uncommitted file
list and diff hash, command, exit, log, disk and fseventsd before/after). Logs are under `logs/` (git-ignored). Scripted local models only; no
real network, browser, account or paid model. Engines were built from an APFS clone of a verified stock 5.1.79 tree (no npm registry).

## Defect and cause

F1-r2 reproduced it on the revision-15 engine and confirmed the cause in code. This lane reproduced it again with new contract cases (below).

- After the owner revokes `schedule_wakeup`, a wake the agent already set still starts a model turn.
- After a host restart, an overdue loop tick starts a model turn before the Hub binds the reopened session.
- Cause (CONFIRMED by code flow): the t17 engine patch admitted only goal continuations and scheduled prompts through
  `agentWakeAdmission` (dispatch.js). The loop extension delivers every tick through `dispatchTick` (loop/index.js): the timer's `fireDue`,
  the session-start recovery tick and a drained coalesced tick. None of them asked the admission; the extension's own hold check
  (`sessionHeld`) sees only engine pause holds.

## Fix (orchestrator decision: one admission, no permission expansion)

`host/omo-check/patches/omo-5.1.79-agent-isolation-t17.patch`:

- dispatch.js: `agentWakeAdmission` takes two more sources. `loop_wakeup` (a tick the agent's `schedule_wakeup` set) needs the current
  `schedule_wakeup` grant through the same `checkExternalToolStart` call as goals and scheduled prompts. `loop` (any other tick of the
  owner's own `/loop`: a fixed tick, a loop's first tick, a keepalive tick, a crash remnant) asks for no tool; it needs only an applied
  policy (`agentAuthoritySnapshot` state `policy`; `pending` defers, a retired authority or a gone parent refuses). Both still need no owner
  Stop since the owner last spoke and no pending deadline stop (the existing checks, before the grant check). Ungoverned sessions (main,
  work, CLI) get `undefined`, so their ticks run exactly as stock.
- loop/scheduler.js: every tick names who set the wake it answers (`wakeupSource`: `model`, `keepalive`, or null), taken from the loop's
  pending wakeup when the scheduler decides the tick (`onDue`, `restore`).
- loop/index.js: `dispatchTick` asks the admission first, before it writes the `loop-tick` entry or sends anything.
  - defer: the tick is held in its own list and tried again after the next authority change (the Hub's bind). The same list is not the
    busy-slash deferral list, so a main or work session's deferral keeps its stock timing (drained at `agent_settled`).
  - refuse: an `agent-wake-refused` entry (`source`, loop id, delivery id, action, reason); the tick runs nothing and settles as completed
    without an iteration, so a fixed loop keeps its next occurrence and the agent's one-shot wake is used up.

Behaviour matched to scheduled prompts (`schedule/live-delivery.js` of the same patch): a deferral is held until the bind and never runs before
it (no entry); a refusal records `agent-wake-refused` and drops that occurrence (a recurring schedule keeps its next one). So: held until bind,
dropped when refused; nothing is suspended.

Found and fixed during pass-after (run `targeted-rev16-b`): the first version drained held ticks synchronously inside the authority-change
listener. A bind retires the old authority and registers the new one in one synchronous step (`agent-session.js` `activateAgentToolPolicy`,
and the bind's pending registration), so the tick was judged against the retired registration and refused for good (the session file shows
`agent-wake-refused` after the open's `model_change`, during the bind). The listener now judges after the change completes (a microtask),
as `live-delivery.js` does with its queued re-plan.

t08 (F2-r2 R2): the two comments that named the removed `agent-tool-adapters.ts argsDigest` and `covers` now name what holds today
(comment text only; same line count; no later patch carries them as context).

## Revision 16

- Revision check (2026-12-07, after `git fetch origin`): origin/dev 6d14d9cb has revision 14; across 947 local and origin refs the highest
  committed revision is 15 (8 refs); across 50 registered worktrees none has a manifest above 15. Revision 16 is free.
- Derivation: `ffix-r4-root/scripts/chain.ts` replays the manifest's patch list with the repository's own `src/engine/apply-patch.ts` on the
  stock clone and writes every `originalSha256` (stock) and `patchedSha256` (after all 39 patches); `fixture` mode does the same for the two
  candidate fixtures (original = after the 23 base patches, patched = base plus the fixture's patches). Check first: on HEAD 247dac4b's
  patches it reproduces HEAD's manifest and both candidate fixtures byte for byte.
- Result: revision 16 (`5.1.79-zgw.16`), same 39 patches in the same order, 172 files (new: `loop/index.js`, `loop/scheduler.js`). Changed
  hashes against revision 15: `permission-system/dispatch.js` patched hash, plus the two new entries. Candidate fixture: the same three;
  pre-t14 fixture: dispatch.js only (t08 comments). Memory-receipts fixture unchanged (no change to `omo.js`). Compaction guard pin:
  revision 16, the t08 and t17 patch hashes, the two new isolation files. Patches README: new revision-16 section. Manifest sha256
  `fb16ea40801f06a2...`, so the contract-engine cache key is `5.1.79-fb16ea40801f06a2`.

## Fail-before and pass-after per scenario

Contract cases in `test/contract/agent-goal-wake.contract.test.ts` (real engine host started like the production bridge, the agent bound by
the Hub). Fail-before ran the same test file in a scratch export of HEAD 247dac4b, so the engine clone applied the revision-15 patch bytes
(run `fail-before-t066-head`); pass-after ran on the revision-16 tree (run `targeted-rev16-c`).

| Case | Fail-before (revision 15) | Pass-after (revision 16) |
| --- | --- | --- |
| T17-H/A T066 restart (a wake the agent set, overdue at the reopen) | FAIL: 2 ticks before the bind (the recovery tick ran with the policy pending) | pass: 1 tick before the bind, exactly 1 more after it, 0 refusals |
| T17-H/A T066 owner fixed /loop (its tick overdue at the reopen) | FAIL: 2 ticks before the bind | pass: 1 before, 2 after (both fixed), 0 refusals |
| T17-A T066 revoked (owner revokes schedule_wakeup, the wake comes due) | FAIL: wake delivered, a new model turn ran | pass: refused (`loop_wakeup`, deny, `agent_wake_not_granted:no_grant`), 1 tick, 0 new turns; the owner's fixed loop in another session of the agent still ticked twice (no grant needed) |
| T17-A T066 main session (stock): an ungoverned session's overdue wake runs at the reopen with no bind | pass | pass (2 ticks, 0 refusals, no stop marker) |
| T17-H / T17-A / T17-F T066 (F1-r2) | pass | pass |

Unit guards (`test/unit/agent-isolation-t17.guards.ts`, ENGINE_GUARDS, both mutation-watched):

- loop admission: pending defers both sources; `loop_wakeup` needs `schedule_wakeup`, `loop` needs no grant; an owner Stop and a deadline stop
  refuse both; a release re-allows; a retired authority refuses; an ungoverned session gets `undefined`.
- scheduler wake source: fixed and first ticks name none, a `schedule_wakeup` wake names `model`, a keepalive names `keepalive`; a restored
  overdue wake names `model`, a crash remnant none.
- The earlier guard's unknown-source probe used `"loop"`, which is a real source now; it probes `"wakeup"` instead (same assertion).

## Runs

| Run | What | Exit | Result |
| --- | --- | --- | --- |
| fail-before-t066 | 7 T066 cases on the worktree (VOID) | 1 | beforeAll failed: the contract world applies the worktree's patches, and the rev-15 fixture did not list the new loop files; no case ran |
| fail-before-t066-head | 7 T066 cases, HEAD export (revision-15 patches) | 1 | 4 pass, 3 fail as listed above |
| build-engine-rev16 | first revision-16 engine (omo-check slot) | 0 | superseded by the listener fix |
| targeted-rev16 | smokes, then stopped (VOID after the smokes) | stopped | the worktree had no node_modules (tsc exit 127); stopped by me during the unit step |
| targeted-rev16-b | tsc, unit, contracts (stopped) | stopped | tsc 0; unit 559/0 with 3 load errors (cache folder name, below); restart case failed: the listener defect above |
| build-engine-rev16-b | final revision-16 engine (omo-check slot) | 0 | deploy `5.1.79-zgw.16` and base `5.1.79-zgw.14`, every hash verified by `buildPatched` |
| targeted-rev16-c | final targeted checks (test slot) | 0 | see below |
| mutation-rev16 | mutation specs, fresh seeds (mutation slot) | see Mutation | |

targeted-rev16-c steps: installer smoke `5.1.79-zgw.16` SMOKE_OK with both pin capabilities; smoke of the `5.1.79-zgw.14` base refused
`engine_capability_missing:agent_tool_authority_binding` (expected); tsc 0; unit 574 pass / 0 fail across 35 files (the landing's 33 plus agent-isolation-t17 and -t18); agent-goal-wake 20/0;
agent-goal-wake-hub 2/0; agent-stop-evidence 5/0; work-stop-evidence 6/0; agent-collaboration-stop 3/0; agent-isolation-chain 1/0.

Environment causes found on the way (not code defects): the worktree had no `node_modules` (an APFS clone of the integration worktree's,
whose `bun.lock` and `package.json` are byte-identical, fixed it); three engine guards (`engine-5151-thinking-scope`,
`engine-5179-session-held-reopen`, `engine-5179-git-master-original`) require the engine path to contain `zgw-contract-engine`, so the cache
folder was renamed to that.

## Mutation

New test cases: 6 (4 contract cases above, 2 unit guards). Mutation-watch guards among them: the 2 unit guards (ENGINE_GUARDS of
`test/unit/agent-isolation-t17.guards.ts`, watched by `test/mutation/agent-isolation-t17.test.ts`) = 2 of 6 = 33 %. New mutation region:
`+function wakeupSourceOf(entry) {` (scheduler.js section of the t17 patch); the new admission lines are inside the existing
`agentWakeAdmission` region. The contract cases test engine behaviour through the real host; no mutation spec loads them.

Run `mutation-rev16` (mutation slot, local only, fresh random seeds, contract engine `5.1.79-fb16ea40801f06a2`):
`MUTATION_RUN files=20 passed=20 failed=0 timedOut=0 notRun=0 seconds=554`, 0 survivors in every file. Per-file evidence (seed, sampled
mutants, killer) in `mutation/`; replay one with `ZGW_MUTATION_SEED=<seed>`.

| Spec | Seed | Sampled / candidates | Killed |
| --- | --- | --- | --- |
| agent-isolation-t17 (engine) | 726242076 | 35 / 35 | 35 |
| agent-isolation-t08 (gateway, engine) | 1005678099, 1726354756 | 2/2, 10/126 | 2, 10 |
| contract-engine | 774722834 | 24 / 108 (1 excluded) | 24 |
| engine-5179-failover | 1073154031 | 17 | 17 |
| agent-tool-packaging | 564507535 | 16 / 57 | 16 |
| engine-5179-memory-receipts | 273494395 | 5 | 5 |
| engine-5179-git-master-original | 1709210928 | 16 | 16 |
| engine-5179-session-held-reopen | 1083221545 | 6 | 6 |
| agent-isolation-t02 | 1547449433 | 32 | 32 |
| agent-isolation-t05 (gateway, engine) | 1321683893, 1557042149 | 12, 8 | 12, 8 |
| agent-isolation-t06 | 225293364 | 12 / 26 | 12 |
| agent-isolation-t07 | 424719779 | 24 | 24 |
| agent-isolation-t09 (engine, lanes) | 1476773794, 1461635231 | 14/146, 10 | 14, 10 |
| agent-isolation-t11 (gateway, engine) | 1038023090, 315180102 | 1, 10 | 1, 10 |
| agent-isolation-t12 | 1017706966 | 16 / 67 | 16 |
| agent-isolation-t13 | 664397111 | 14 / 35 | 14 |
| agent-isolation-t14 | 1372605752 | 24 / 158 | 24 |
| agent-isolation-t15 | 1450196715 | 16 / 16 | 16 |
| agent-isolation-t16 | 1456819094 | 33 | 33 |
| agent-isolation-t18 | 1389301525 | 36 | 36 |

Why these specs: t17 (changed guards and patch); t08 (changed patch); contract-engine, engine-5179-failover, agent-tool-packaging and the
three engine-5179 specs the landing ran (they read the shipped manifest or its patches); and every agent isolation spec that copies the
changed candidate fixture (t02, t05, t06, t07, t09, t11-t16, t18). Not run: the other engine-5179 specs, which replay only their own
unchanged patch from the manifest.

The new t17 mutants of the fix, each killed by a guard: `toolName === null` flipped (killed by the pending/grant guard); `state === "policy"`
flipped, `state === "pending"` flipped and swapped (killed by the loop admission guard); `entry.kind === "dynamic"` flipped in
`wakeupSourceOf` (killed by the wake-source guard).

## Cleanup

- Temp folders: my runs left 25 `zgw-*` folders in the shared temp folder; all 25 were removed with `rm` after checking each is a
  `zgw-*` folder directly in `$TMPDIR`. Ownership: 7 hold links into, or the path of, my scratch engine or worktree; the other 18 match my
  run logs to the second: each of my three unit steps made the same set in the same order at the same offsets from the step start
  (t12 engine +9-11 s, t09 engine +16-19 s, t09 runtime +17-20 s, t08 engine +63-69 s, three build-info and a t05 engine +72-80 s; the
  stopped first run also a t11 engine), and the `no-tailscale` and `agent-exec` folders were born at my unit and contract step starts.
  Six other `zgw-*` folders born 03:53-03:56 (local time, outside every run of mine; a t12/t09/t08/t05 set) belong to another lane and were
  left alone. Nothing of mine in `/tmp`; the shared contract-engine cache is unchanged (my engines lived in the scratch root).
- Observation for a follow-up (not fixed here): run `targeted-rev16-c` ended normally and still left those unit-test folders (t05, t08,
  t09 engine copies of about 640 MB each, t09 runtime, build-info, no-tailscale, agent-exec), so some unit guards do not remove their temp
  folders on success; the other lane's 03:53 set shows the same.
- Scratch root `~/Developer/zigmini-gateway-wt/ffix-r4-root` (stock clone, engine caches, HEAD export, scripts, derivations) is removed
  with `rm` after the evidence commit. The worktree keeps its `node_modules` (an APFS clone of the integration worktree's, git-ignored) for
  later runs here.
- Engine processes: every contract world reported `processesLeft: 0`; no process of mine runs.
