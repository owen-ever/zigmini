# Task 1 - Collector contract, engine and audit log

Plan: .omo/plans/housekeeping.md todo 1. Worktree ~/Developer/zigmini-gateway-wt/housekeeping-t1, branch feat/housekeeping-t1, base fd5ccdd4.

## Changed files
- src/housekeeping/types.ts - contract exactly as "Collector contract" plus `BoundCollector` (collector with deps applied).
- src/housekeeping/engine.ts - `createHousekeeping({collectors, audit, now})` with `scan(trigger)`, `clean(selection, actor)`, `report()`.
- src/housekeeping/audit.ts - `auditPath(home)` = `<home>/logs/housekeeping.jsonl`, `createAudit(file)` with `append(line)` and `tail(limit)` (default 100, max 1000, unreadable lines skipped, missing file -> []).
- src/housekeeping/registry.ts - `bind(collector, deps)` and `registry()` (empty in this todo).
- test/unit/housekeeping-engine.test.ts - 16 cases.

## TDD
Command (clean env): `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/housekeeping-engine.test.ts`

Red (test written first, before src/housekeeping existed):
```
error: Cannot find module '../../src/housekeeping/audit.ts' from '~/Developer/zigmini-gateway-wt/housekeeping-t1/test/unit/housekeeping-engine.test.ts'
 0 pass
 1 fail
 1 error
EXIT=1
```

Green (after implementation):
```
 16 pass
 0 fail
 52 expect() calls
Ran 16 tests across 1 file. [61.00ms]
EXIT=0
```

Typecheck: `bun run typecheck` (tsc --noEmit) EXIT=0. The editor LSP could not start (workspace TypeScript 7.0.2 ships no tsserver.js), so tsc is the diagnostics source.

Guardrail grep: `grep -nE 'setTimeout|setInterval|WorkRouter|store\.ts|rmSync' src/housekeeping/*.ts` -> no match (exit 1).

## Acceptance criteria -> test case
| Criterion | Test |
| --- | --- |
| auto collector act runs on scan | an auto collector is acted on at scan and audited once |
| operator collector never acts on scan | an operator collector is never acted on at scan, only listed; operator_via_main collectors are never acted on at scan |
| clean re-judges and skips a candidate whose verdict turned keep | clean re-judges and skips a candidate whose verdict turned keep; clean does not act on a confirm verdict |
| missing id reported | clean reports ids that are no longer found as missing |
| throwing collector isolated + audit error line | a throwing collector is isolated and leaves one audit error line (find throws, judge throws, a good collector still acts) |
| every act writes exactly one audit line | every act writes exactly one audit line, ok or not (ok, ok:false, act throws) |
| trigger filter respected | scan runs only collectors whose triggers include the trigger |

QA scenarios: happy - fake auto collector acted once and audited (first case: one act, one exact audit line). Failure - judge flips to keep between scan and clean -> that candidate not acted, no audit line for it (fifth case: audit contains only the other id).

## Decisions taken from context
- Engine gets bound collectors (`bind(collector, deps)`), because `Collector<D>` takes deps per call and the engine runs many collectors with different deps.
- `clean` runs `find` on every collector (ids are opaque, so ownership is known only after `find`), then `judge` only for candidates that were picked. A collector whose `find` throws during clean writes an audit error line, and its picked ids are reported `missing`.
- Audit `trigger` is `null` for a clean (an operator/reconcile action, not an event). Error lines have `id`, `target`, `evidence`, `method` null and `verdict: "error"`. An act that throws is audited with `method: null`, `ok: false`, `error` = the message.
- `confirm`/`keep` verdicts in clean are returned in `kept` (with `why`) and are not audited (no act happened).
- Operator pick of an `operator_via_main` candidate returns `failed` with `confirm_through_main` and writes one audit line (ok false), per todo 11 and IS-5. Actor `reconcile` is not refused (todo 11 delegates acts through WorkRouter).
- Duplicate collector names throw `duplicate_collector:<name>` at engine creation (contract says names are unique).
- `report()` lists every collector in registration order; one never scanned has `scannedAt: null`, `trigger: null`, no items.
- Scans run collectors one after another; concurrent scans/cleans are not serialized (no caller yet; todo 5 wires the triggers).

## Not done here (other todos)
No collectors registered (todo 3+), no API (todo 5), no mutation guards (todo 15). test:all and mutation run by the orchestrator.
