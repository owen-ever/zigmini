# Gateway native parking observability increment

Work e0a3011b, commands 1 and 2. Base:
`683c0fc71258529e6dd008e0ddf595c98523e99f`, branch
`feat/parking-log-e0a3011b`.

## Result

**Local implementation and real-surface QA PASS.** The external OS consumer
received all five actual native parking receipts through gateway stdout,
without private-worker broadcast, observer attachment, new RPC or HTTP API.
**Independent review APPROVE, high confidence, no blockers:** see REVIEW.md.
The reviewer checked commit `5950679af04a1b9bb3ac94ff1d074e766a31d5ef`,
tree `dc23e50b80874586a2d9ac0e965f71b204c88d3d`; the subsequent evidence-only
commit persists that review without changing product or test code.

The production change is limited to an optional lifecycle sink in
`src/omo/client.ts`, its bounded serializer in `src/omo/lifecycle.ts`, and the
stdout sink in `src/main.ts`. WorkRouter, Hub, native packages and bridge
product code are unchanged. The one-shot reader lives in
`host/omo-check/observe-parking{,-contract}.ts`; it has no RPC/network access.
`docs/native-parking-logs.md` specifies the contract and deployment prerequisites.

The fixture change labels stdout/stderr in the existing pipe drain and forwards
only gateway stdout to the external consumer. The transparent RPC proxy is
still a secondary oracle for command silence and UI delivery; no proxy park
subscription supplies the success predicate.

## Manual QA matrix

All artifact paths below are relative to this directory. The owning agent ran
the real Bun gateway entrypoint, bridge and immutable current shared-auth native
through the existing isolated fixture. No Docker or browser was used.

| Scenario | Command or action | Observed | Verdict | Artifact |
| --- | --- | --- | --- | --- |
| Detecting regression | `bun test test/unit/native-lifecycle.test.ts` before product edits | Native frames dispatched, zero receipt records; test exit 1 | Expected RED | regression-red.log |
| Receipt precedes dispatch, no extra RPC/content | Same test after implementation | Pass; unchanged frame delivery and handshake command list, no raw paths/tokens/arbitrary payload | PASS | logging-check.log |
| Adjacent routing and cleanup | `bun test test/unit/native-lifecycle.test.ts test/unit/work.test.ts test/unit/hub.test.ts test/unit/decisions.test.ts` | 179 pass, zero failures, 884 assertions | PASS | related-build.log |
| Gateway build | `bun build src/main.ts --target=bun --outdir=.omo/evidence/parking-log-e0a3011b/build` | 22 modules, exit 0 | PASS | related-build.log |
| Compiler | `bun run typecheck` | Exit 0, no diagnostics | PASS | real-run1.log |
| Reader boundaries | `bun test test/unit/observe-parking.test.ts` | 15 pass, zero failures, 67 assertions; EOF/deadline/stale/gap/duplicates/source/generation/path/disconnect/malformed/oversize HOLD | PASS | real-run1.log |
| Actual busy refusal | Real native bash waits on an event latch | `isBashRunning=true`, `native_not_idle`, zero park logs; latch released in finally | PASS | runs/run1/refused-active-main.json |
| Actual five parks through stdout | `OMO_RUNTIME=node ZGW_TEST_EVIDENCE_DIR=$PWD/.omo/evidence/parking-log-e0a3011b/runs/run1 bun test test/runtime/parking-log/rehearsal.test.ts` | External READY then one VERIFIED/exit 0; exact main plus four worker handles/path hashes | PASS | gateway-stdout.txt; OBSERVED.json; runs/run1/preservation.json |
| Real worker privacy | Existing anonymous fixture connection, no opens | Receives main park only; gateway stdout contains all five | PASS | OBSERVED.json independentParks and lifecycle |
| Quietness and ordinary recovery | No target operations during wait; main commands route, then work get/reconcile | No gateway RPC during passive wait; provider requests 2 before and 2 after normal recovery | PASS | OBSERVED.json; raw rpc-wire.jsonl |
| Preservation | Compare source, parked and owning-recovered state | Same UUID/path/kind/context/history-prefix/paused Goals/model fake-2/high/thinking selection; refs 2 -> parked -> 1; input ledger and protected bytes equal | PASS | OBSERVED.json; runs/run1/preservation.json and archived sessions |
| Owning UI/event delivery | Real main write and four work-report permissions, answered through existing decision HTTP route | Five scoped decisions delivered; each owning RPC turn completes; final refs remain 1 | PASS | runs/run1/preservation.json clientEvents/rpcEvents; raw rpc-wire.jsonl |
| Immutable package and cleanup | Read-only file inventory before/after; fixture-owned teardown and exact process/root checks | Same digest; both remaining arrays empty; four roots, recorded PIDs and consumer temp directories absent | PASS | package-before.log; package-after.log; cleanup.log; two process.log files |

The two real tests passed together in one run: **2 pass / 0 fail / 135
assertions**, 151.20 seconds. The positive case took 143.002 seconds;
133,868 ms from the quiet marker includes parking and recovery checks, not
just native sweep latency. Disposable native idle timing was 120,000 ms.

## Exact source and observation pins

- Gateway logger `ad91ee75-5e92-48dc-bc30-cd2352d97a88`, PID 63222,
  connection generation 1; preflight sequence 2, parks sequences 3 through 7.
- Bridge epoch `2f174b4f-3978-4e2e-9150-50025cd5c137`.
- Native instance `7a2ed003-3346-4a19-bc87-0da883411bd9`, generation 0,
  bridge/native PID pair 62126/62127. Full protocol/process snapshots match
  before, parked and recovered.
- Consumer PID 63232; listeners registered before T0 `1790979278842`;
  terminal exit 0. Receipt scope is log observation, not maintenance acceptance.
- Actual wrapper execs the immutable shared-auth OMO 5.0.1 artifact at
  `/Users/janos/Developer/zigmini-gateway-artifacts/gpt-account-01543a8c/omo-5.0.1-task7-shared-auth/node_modules/.bin/omo`.
- Before/after prefix file inventory SHA-256:
  `c30622442e9734b42a2e0d838a9dcc3d0bdc585820ba9a3978e095502d56dc23`.
  Inventory command: `find . -type f -exec shasum -a 256 {} + | LC_ALL=C sort | shasum -a 256`,
  run from that immutable prefix.

| Role | Durable UUID | Old -> recovered handle | Refs |
| --- | --- | --- | --- |
| main | 01a0feae-f1f7-7f1b-8c0e-ad711242ba57 | rpc-1 -> rpc-6 | 2 -> parked -> 1 |
| old operator | 01a0feae-f2ff-73bc-b87a-2d578d518284 | rpc-2 -> rpc-8 | 2 -> parked -> 1 |
| persistence | 01a0feae-f358-7e7c-a8ee-52ee0d569380 | rpc-3 -> rpc-9 | 2 -> parked -> 1 |
| preparation | 01a0feae-f3ae-70c4-a278-dbc998f9465f | rpc-4 -> rpc-10 | 2 -> parked -> 1 |
| app | 01a0feae-f40a-7441-8604-ce5cf9ce79e5 | rpc-5 -> rpc-7 | 2 -> parked -> 1 |

Input ledger SHA before/after:
`144ccf78c23642284c8a75f4585308835930fd0462ede3f371dc3a0557d3a1f8`.
One deliberate settled main input occurs once in native history and once in
gateway prompt commands. Setup work commands remain rejected/undispatched.

## Raw evidence and failure history

`gateway-stdout.txt` is the exact captured stdout text, not generated park
records. `OBSERVED.json` is a labeled, bounded extraction from the original
`runs/run1/preservation.json`; the original remains retained locally with
SHA-256 `0367df477abbd19552da6f38f90eac50ee8813c3db73b19b79f026630169b40a`.
Large synthetic runtime archives under `runs/` are intentionally Git-ignored,
not deleted. The positive raw owner wire and combined gateway log are under
`runs/run1/zgw-inbox-server-Mp5Gv7/`; positive native/process/provider/session
archives are under `runs/run1/zgw-contract-vnncmj/`.

No real native attempt failed or was rerun to obtain a lucky pass.
The expected original RED remains in regression-red.log. The consumer child
initially found a terminal-promise completion bug, then corrected stale
handling, five-session coverage, timeout range and subscribe-before-T0 ordering.
Those pre-final attempts remain in the owned child session:
`/Users/janos/Developer/zigmini-gateway/.omo/senpi-task/children/st_01a0fea5/sessions/st_01a0fea5/2026-10-02T22-03-49.291Z_8e0adfc0-d209-47e3-ac37-b46802b47c03.jsonl`.
The parent additionally rejected non-string gateway IDs and added an actual
deadline test before the final 15-test/real-native run.

LSP is unavailable: installed TypeScript 7.0.2 provides no tsserver.js.
The full compiler is clean. JSON evidence has no installed Biome LSP; it was
serialized from parsed evidence without adding a dependency. No stock-account
failure was used to excuse a shared-auth failure. Synthetic native logs report
the absent quick-category model and Node child-reaper limitation; teardown
reclaimed six fixture-owned helpers and reports none remaining.

## Cleanup

Both native fixture receipts have `remaining: []`. The positive fixture
stopped helper PIDs 64857, 66590, 66591, 66596, 66602 and 66650 through the
existing exact-root ownership cleanup. Explicit checks found no listed
gateway/bridge/native/observer/helper PIDs or consumer temp directory.
The two contract roots vnncmj/VwkDhd and two inbox roots Mp5Gv7/vpaUla are absent,
including their sockets and synthetic HOME/auth/Goals. Source, build artifacts
and evidence remain. No production resource, shared cache or other owner's
resource was removed.

## Remaining limitations and deployment prerequisite

- **Not deployed.** No dev/main merge, push, tag/version change, Docker,
  launchd, production endpoint/socket/DB operation, native upgrade or live
  observer job occurred. Main/dev remain at their original pins.
- This closes OBS-1 locally for a gateway with the new stdout sink. It does
  not instrument the already-running production gateway. Main must hand the
  reviewed feature SHA to preparation owner 09740f57 for combined assessment,
  then obtain separate integration/deployment approval. Validate the eventual
  stdout-only packaging/log adapter and loss propagation before a live window;
  Docker adapter behavior is unverified here.
- Consumer VERIFIED is not complete maintenance acceptance. Voluntary quiet
  is not admission fencing. Queued input, pending UI, active Goals/tasks/wakes,
  protected-byte drift and any unplanned session remain HOLD preconditions.
- Ordinary recovery intentionally sends normal owning RPCs; only passive
  waiting is command-silent. No extra model inference occurs through the
  preservation acceptance boundary. Later intentional UI checks naturally
  wake main and do not establish report-drained cutover readiness.
- Fake provider success is not live Claude cold-replay acceptance. Native
  ephemeral/session-only compaction override durability is not added.
- The proposed **36-minute parking/recovery abort bound** remains separate
  from any later native swap. No start time, job or activation is authorized.
- Final preparation evidence/reviews at
  `8dd14d7e148e4e7ff8cda48557f6e67b48d51b65` were reused. The authoritative
  previous observer receipt is observer.stdout.log, not the disclosed lossy
  result.initial.sessions summary. No unchanged controller/absence suite or
  previous review panel was rerun.
