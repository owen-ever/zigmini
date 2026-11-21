# Engine 5.1.79: contract test runs (work 383c012a)

All runs: worktree `~/Developer/zigmini-gateway-wt/engine-5179-383c012a`, clean env (`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8`), heavy slot `bun run heavy test -- ...`, one file per slot.
Baseline: origin/dev f542e03d with engine pin 5.1.51 (`5.1.51-zgw.8`), where every file below passed.

## Run 1: pin 5.1.79, 12 ported patches (contract engine `5.1.79-6e34c7be860efb93`)

`bun scripts/test-split.ts contract`: shared=96 files, failed=shared plus reopened-rotation and work-routing (alone).
Failing files: agent-collaboration-admission, -api, -flow, -gaps-engine, -gaps-race, -notice, -read-engine, -stop,
agent-session-resume, compaction-deadlock, maintenance-native, provider-accounts, reopened-question,
required-question-restart, turn-stats-live-boundary, reopened-rotation, work-routing.
The per-cause diagnosis is in `diagnosis/` (each file run on 5.1.79 and on the 5.1.51 baseline, code flow in both engines).

## Run 2: + `omo-5.1.79-settle-order.patch` (contract engine `5.1.79-a430b46673229295`)

Cause (CONFIRMED, code flow and runs): senpi 2026.10.31-1 (omo#11419) sends the RPC `agent_settled` before the extension
`agent_settled` handlers (`core/agent-session.js` `_emitAgentSettled`). The gateway binds the next input on the RPC edge, and the
bridge extension retires the settled run's collaboration and task binding in its `agent_settled` handler, so a late handler retired the
next input's binding (`binding_missing`), and a close right after the settle met `session_closing`.
Fix: the patch emits the RPC `agent_settled` after the handlers (the 5.1.51 order). Operator decision 2026-11-21 ("지금 동작 유지").

| File | Run 1 (no patch) | Run 2 (patch) |
|---|---|---|
| agent-collaboration-admission | 0 pass 2 fail | 2 pass 0 fail |
| agent-collaboration-api | 0 pass 1 fail | 1 pass 0 fail |
| agent-collaboration-flow | 0 pass 1 fail | exit 0 |
| agent-collaboration-gaps-engine | 5 pass 2 fail | exit 0 |
| agent-collaboration-gaps-race | 2 pass 1 fail | exit 0 |
| agent-collaboration-notice | 2 pass 1 fail | exit 0 |
| agent-collaboration-read-engine | 0 pass 1 fail | exit 0 |
| agent-collaboration-stop | 1 pass 2 fail | exit 0 |
| work-routing | 12 pass 1 fail (`get_state: session_closing`) | 13 pass 0 fail |
| work-question-release-native | pass | exit 0 |

The work-routing failure needed no gateway change: with the patch the settle edge again follows the handlers.

## Run 3: gateway and test fixes (same engine `5.1.79-a430b46673229295`)

| File | Run 1 | Run 3 | Cause and fix |
|---|---|---|---|
| compaction-deadlock | 2 pass 1 fail | 3 pass 0 fail | Bug 224 regression: the engine refusal text changed (senpi 2026.11.2-3). `src/hub.ts` matches both exact engine texts. |
| provider-accounts | 4 pass 1 fail | 5 pass 0 fail | senpi 2026.10.27-2 stamps every lifecycle delivery with `observedAt`; the test leaves that delivery time out of the state comparison. |
| turn-stats-live-boundary | 1 pass 1 fail | 2 pass 0 fail | senpi 2026.10.31-1 signs out token slots of the retired Claude login; the fixture uses a Claude CLI slot. |

## Run 4: + `omo-5.1.79-restart-contract.patch` (contract engine `5.1.79-8cb30dc1f41b0073`)

Cause (CONFIRMED, code flow and runs): senpi#6190 records every open retained session in `handover-parked/` and makes a later host
reopen it by itself after a stop, crash or kill, before the gateway attaches. Fix (operator decision 2026-11-21, "지금 동작 유지"):
the patch keeps the 5.1.51 contract (only a handoff park is reopened by the successor). No test was changed.

| File | Run 1 (no patch) | Run 4 (patch) |
|---|---|---|
| reopened-question | fail (60 s wait) | 1 pass 0 fail |
| required-question-restart | 0 pass 2 fail | 2 pass 0 fail |
| agent-session-resume | fail (applied SHA stale) | 1 pass 0 fail |
| maintenance-native | fail (native_owner_unverified) | 1 pass 0 fail |
| reopened-rotation | 0 pass 2 fail | 1 pass 1 fail (test 1 still open, see below) |
