# Backend implementation: security inbox and exact runtime values

## Result and ownership

2026-10-23. Backend lane completed in `~/Developer/zigmini-security-9cecda8d`,
branch `feat/security-inbox-allowlist-9cecda8d`. Scope is bug 203 and improvement
204. Existing items 200-202 were not changed by this lane.

The final backend gate passed: TypeScript compilation exited 0; 226 focused
tests passed, 0 failed, across four files in 878 ms. This is not a full integration,
mutation-run, browser/emulator QA, independent review, commit, or dev-merge claim.

Files authored or changed by this lane:

- `src/security-allow.ts`
- `src/security-check.ts`
- `src/store.ts`
- `src/decisions.ts`
- `src/hub.ts`
- `src/main.ts`
- `src/protocol.ts`
- `test/unit/security-check.backend.guards.ts`
- `test/unit/security-check.backend.test.ts`
- `test/unit/security-check.guards.ts`
- `test/unit/security-check.test.ts`
- `test/unit/hub.test.ts`
- `.omo/evidence/security-inbox-9cecda8d/backend-implementation.md`

Other lanes' documentation and QA-fixture changes were visible in the shared
worktree. This lane did not edit those files, web, Android, versions, detector
scripts/rules/repository allowlists, shared mutation tooling, or another checkout.
No commit or push was made.

## Implemented contract

`SecurityChecker.occurrences()` retains the raw detector values and coordinates.
`runtimeOccurrences()` adds rule identities, exact regex capture offsets, and full
canonical extraction. Runtime extraction covers all 26 shipped rule IDs without
changing detection or entropy decisions. Complete PEM blocks, SSH physical
records, quoted paths and assignments, URLs, credential/cookie headers, token
suffixes, and conservative unclosed-quote fallback retain original bytes.
Exact strings, not prefixes or normalized values, are the runtime approval unit.

`MessageGuard` checks source submission keys before runtime filtering. Live
duplicates return the same identity; changed snapshots conflict. Terminal source
keys retain an opaque result and cannot replay. Snapshot findings include all
original hits when at least one value is not allowed.

The gateway-owned `Store` connection now owns `security_allowed_values`,
`security_allow_revision`, and `security_holds`. Only explicitly remembered
canonical values reach the dedicated allowed-values table. Holds persist opaque
state, source keys, approval intent, dispatch reservation and receipt references,
not drafts, findings, input bodies, or send closures. The installation data
directory is owner-only 0700; the DB and existing WAL/SHM files are 0600.

Held creation and its generic confirmation row share a transaction and UUID.
Claim compares normalized intent before revision, then claims pending state
synchronously. Remembering values, the actual-insert-only list revision increment,
remembered history and dispatch reservation share a second transaction. Generic
and held revisions advance together. Removal and clear use the same connection,
revision CAS and transaction order. First approval metadata is retained.

Legacy `{send:true}` and explicit `remember:false` never insert/update allowed
values or approval metadata, and never advance list revision. Cancel ignores
remember's value/type, preserves the original question, and never remembers.
Changing consent after claim conflicts. Request-supplied approval metadata is
ignored; `main.ts` supplies authenticated web/Android context.

Dispatch starts only after reservation commit. A message links its original
message identity before prompt dispatch and waits for the matching main-input
ACK. An answer links its original decision before claim and waits for delivered
state. Callback return is not receipt on the production Store-backed path.
Receipt timeout or uncertain dispatch becomes unconfirmed; a late exact receipt
can upgrade it to sent without replay. A definite pre-dispatch failure and an
original-decision conflict remain distinct from uncertain dispatch.

The inspected message closure owns its body, reference snapshot and image bytes.
Approval does not recursively resolve mutable reference IDs. Missing image files
fail instead of substituting content. Parsed answer input is cloned before hold.
Terminal details omit findings, occurrences and drafts. Sensitive held events
bypass notification processing.

Opaque restart recovery closes pending/unreserved records as payload_lost and
reserved unresolved records as unconfirmed. It never reconstructs or replays a
closure. Receipt evidence may still upgrade a reserved result.

Generic inbox info includes `security` state with no generic answer actions.
Native reconcile, receipt timers and action-resolved history skip security
confirmations. Generic answer/dismiss reject them with
`security_endpoint_required`; the original question is not dismissed.

The held detail/decision routes and allowed-values list/delete/clear routes use
the shared schema, safe error codes and no-store responses for sensitive bodies.
All routes remain behind the existing trusted-web/app-device gate. Android may
delete allowed values; the pre-existing web-only on/off PUT restriction remains.

The original three-argument MessageGuard constructor remains usable by existing
in-memory focused guards. Production initialization supplies the fourth,
Store-backed options argument and uses durable receipt semantics.

## Focused tests and mutation handoff

New cases: **35**.

- 8 parameterized mutation guards in `security-check.backend.guards.ts`.
- 24 additional tests in `security-check.backend.test.ts`.
- 3 Hub behavior tests in `hub.test.ts`.

Designated mutation guards: **8**, or 22.86%; required minimum
`ceil(35 / 5) = 7`. These guards ran as ordinary focused tests. They are not
counted again as additional cases. All eight use the existing `Guard` interface,
and the module exports `load` and `MUTATION_REGIONS` for the lead's shared wiring.

Regions exported for mutation:

| File | Anchor |
| --- | --- |
| `src/security-allow.ts` | `export function canonicalSecurityValue` |
| `src/security-check.ts` | `export class MessageGuard` |
| `src/store.ts` | `claimSecurityHold(` |
| `src/store.ts` | `reserveSecurityDispatch(` |
| `src/store.ts` | `deleteSecurityAllowedValues(` |

The eight guards observe canonical completeness, exact deduplication, runtime
versus repository detector isolation, send-only consent, approval/cancel races,
source-key dedupe, deletion CAS/history, opaque generic rows/private modes, and
actual receipt delivery. Existing legacy raw-value/coordinate assertions and
send-only behavior were preserved; obsolete result/detail assertions were
updated to the new wire contract.

Additional cases exercise all shipped rule IDs, malformed approval fields,
duplicate approvals and cross-held submission reuse, cancellation with invalid
remember values, claim/remember/result persistence failures, uncertain and
definite dispatch failure, original question revision preservation/conflict,
late receipts, receipt expiry, immutable message references and parsed answers,
list metadata/delete/clear/stale revisions, restart/isolation, and exception
sentinel exclusion. Event promises are installed before actions; no sleeps or
polling delays were added. The receipt-expiry test tests time itself using a zero
configured bound and observes the terminal event.

The lead owns shared mutation wiring and fresh-seed mutant execution. No mutant
seed, killed/survived count, or mutation pass is claimed here. The lead should
load this guard module with its `check` and `storage` modules using the existing
source-copy mechanism, preserving the shared 16-mutant/60-second security budget.

## Commands and actual results

Working directory for every heavy command was the designated feature checkout.
USER/LOGNAME were retained; `env -i` was not used.

Final command:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- sh -c \
  'bun run typecheck && bun test test/unit/security-check.test.ts test/unit/security-check.backend.test.ts test/unit/hub.test.ts test/unit/decisions.test.ts'
```

Result: **exit 0**. `tsc --noEmit` succeeded; **226 pass, 0 fail**, four files,
878 ms. The run used one heavy test slot and a bounded 180-second background
monitor. No Android or mutation slot was used by this lane.

LSP diagnostics were requested before typecheck. Initialization failed because
the installed TypeScript 7.0.2 has no `tsserver.js`. This environment limitation
was not hidden or bypassed with suppressed diagnostics. The actual compiler
passed on the final backend tree, including the other visible TypeScript lanes.

Earlier iterations were not passes: one focused run found an incomplete
original-question fixture; one typecheck found two tuple-inference errors; a
later run found a nondeterministic metadata-order assertion and a fixture that
did not produce a raw detector hit. Those test inputs/assertions were corrected,
without changing detector rules. The final command above passed after the last
source change.

The related decision-routing contract, full test:all, mutation runs, repository
integration security gate and browser/emulator QA were not duplicated. They
remain with the lead as assigned.

## Resource observations and cleanup

Before/after observations used `df -h .` and process RSS listings. Free disk
remained 42 GiB, filesystem capacity 90%. The largest observed Bun RSS was
2,221,536 KiB before and 2,414,384 KiB after. Observed fseventsd RSS was 8,608 KiB
before and 9,200 KiB after. These are host snapshots, not a claim that all listed
processes belong to this lane or a measurement of test peak memory.

Every started heavy monitor completed. Read-only terminal commands completed;
one Git pager was closed. Focused fixtures stop guard timers/subscriptions, close
isolated stores and remove temporary directories in finally blocks; the test
process exited 0. No owned gateway, provider, browser tab, emulator, or production
process was started. No live account or real phone was used.

Outstanding integration work is limited to the lead's assigned shared mutation
wiring/execution, full integration gates, real client QA, documentation and one
gate review. This report does not certify those gates.
