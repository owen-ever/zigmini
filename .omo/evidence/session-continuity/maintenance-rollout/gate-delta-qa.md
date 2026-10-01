# First-gate blocker correction QA

The first gate was REJECT (gate-review-initial-reject.md), not approval. Its
frozen review worktree was cleaned and removed; the original code and all
historical evidence remain. No production operation has occurred.

| Gate item | Correction and evidence | Result |
| --- | --- | --- |
| B1 runtime parity | runtime-selection-correction.md and runtime-selection-verification.json: same Node executable/version, explicit runtime, future services, hashes, red/green regression and readonly plan | PASS locally |
| B2 timeout watcher | actual_events.test.ts: exact deadline callback, real Bun filesystem watcher, natural exit required; RED before finally-close, GREEN after | PASS |
| B2 early observer failure | real Python identity refusal, child join and cancelled path watch; natural Bun process exit and no observer remain | PASS |
| Adjacent actual lifecycle | reusable-node-gate-delta/report.json: retirement, EADDRINUSE recovery, same-parent effect/reconnect and external-operator survival | 3/3 PASS |
| Existing controller and reusable CLI | combined suite: 76 pass / 132 assertions / 8 files; strict compiler and builds | PASS |
| Owned cleanup | complete registered-job/process/root audits; no fixture jobs or roots remain; reports and logs preserved | PASS |

`gate-delta-verification.json` preserves the raw commands/results and source
hashes. The actual matrix command is `bun test/runtime/continuity-cutover/run.ts
--output .omo/evidence/session-continuity/maintenance-rollout/reusable-node-gate-delta`.

Runtime proof uses Bun 1.4.2 bridge, Node v26.9.0 native, installed OMO 5.0.1.
The source and raw records prove only isolated behavior. A fresh independent
delta APPROVE and applicable live plan remain required.

An independent recovery channel is also a real outstanding prerequisite:
read-only process ancestry shows the current Python tool kernel 42595 belongs
to live native40959, itself under bridge36602. These tools cannot be treated as
an independent recovery terminal after native drain. No production operation
may start while that prerequisite is unproved.
