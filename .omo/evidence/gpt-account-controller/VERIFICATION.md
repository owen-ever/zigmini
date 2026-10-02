# Peer-preserving controller: implementation handoff

Work `01543a8c-ef0b-4e2e-83ec-015e9cc2b43a`, command sequence **2**.
Branch `fix/gpt-account-cutover-01543a8c`, based on accepted account source
`8ca3b96c6b9a73ae18c2acec68506179a49a91d0`, itself descended from origin/dev.

## Status

Local implementation and verification are complete. **Independent controller
review by a different worker is still required. Nothing is armed or activated.**

Executable:
`/Users/janos/Developer/zigmini-gateway-wt/gpt-account-review-01543a8c/host/omo-check/account-cutover-cli.ts`.
Interpreter: `/opt/homebrew/bin/bun`.

| Artifact | SHA-256 |
| --- | --- |
| CLI executable source | `375594e15ab56ac6644281e01be5d97429cb18d882d18a4b928dad03869893b1` |
| Controller core | `df19d6a5b5f2edfd0912625460e735d7e911b9e965a94e3e7537a19e3c4ddee5` |
| Native lifecycle adapter | `3e5ed32c9ebb4f067df6f30eaac9b0c0fc786eeedcdac753510c951b0f2766bb` |
| Prepared config | `455d572e77044bfacfeb4ad00052be6a98073b563edb246f7c71fb8b6b0b0ef2` |
| Environment-only startup plist candidate | `96611da642a847459c16d9efaaeee874635b218faae4961c49b91d92b833acc8` |

The config and plist are under
`/Users/janos/Developer/zigmini-gateway-artifacts/gpt-account-01543a8c/controller/`.
The config pins the executable graph, existing process/launch source and
service files, Node/Bun binaries and the complete accepted runtime inventory.
The generated JS bundle is a compile artifact, not the operational entry point;
the TS graph retains the source-relative, previously verified Python observers.

Candidate package remains unchanged at
`/Users/janos/Developer/zigmini-gateway-artifacts/gpt-account-01543a8c/omo-5.0.1-task7-shared-auth`,
inventory SHA-256
`c6a9d4d51560a64b6d096d66812bf8b339b26012e6963a12ed3b3efe34586a42`.

## Exact missing live contract and startup choice

The existing ordinary-maintenance API rejects worker sessions and mixes
durable decisions/Goals with retirement eligibility. It cannot safely supply
this operation's accepted-input fence.

The smallest implemented addition is authenticated, local
`GET/POST /internal/cutover`, contract `peer-preserving-cutover-v1`.
It uses the gateway's existing Store connection, reports all-conversation
accepted inputs and command receipts, checks actual gateway routing/UI work,
and synchronously acquires/releases its existing admission fence. Ordinary
maintenance behavior is unchanged. No external SQLite connection or new
permanent service was added.

The exact executable's read-only check against current production returned:

```json
{"status":"HOLD","reason":"HOLD: cutover_contract_unavailable","detail":null,"automaticRetry":false}
```

Exit was **2**, before any fence, signal or native observer attachment.
Evidence: `controller/live-check.log` and the recorded `CHECK_EXIT=2`.
Deploying the reviewed gateway contract is a separate operational prerequisite;
it must not be bypassed with a live DB query or an ordinary-maintenance override.

The prepared replacement keeps the current integration bridge source path,
`/Users/janos` cwd, HOME/ZGW_HOME, Node selection, PATH and Compose project.
Fresh `ps` projection matched those values. The observed gateway permission
preset is `read-only`; its API attests that preset before reopen.
This explicitly preserves the existing startup-path exception instead of
bundling an unrelated migration. Final user approval must name that choice.

`gateway.candidate.plist` passes `plutil -lint`; `diff -u` shows ONLY the
`EnvironmentVariables.ZGW_OMO_BIN` value changing to the candidate. It is
not installed or loaded. The native controller deliberately does not edit
LaunchAgents. Persisting candidate selection for future boots therefore
requires a separately approved environment-only installation after the
controller's verified receipt; current loaded startup still selects task7.

## Verification matrix

All artifacts below are relative to the controller evidence directory.

| Behavior | Observed proof | Evidence |
| --- | --- | --- |
| Main + interactive peer + worker preservation | Real old native generation drained; real candidate started; all 3 original UUIDs/paths/roles/cwds, history prefixes, blocked Goal bytes, unfinished todo, full model digest/high selection/compaction preserved | `redacted-final.log`, `test/runtime/account-cutover.test.ts` |
| Functioning account lookup | Each restored session lists synthetic default/login-2/login-3, with default pinned; no model request or pin change | same real transition test |
| Accepted-input fence | Exact cutoff acquisition; websocket input and model API refused under fence; ledger unchanged | same suite, fence case |
| Race before acquire | Real gateway handles a newly accepted slash input after snapshot; stale cutoff HOLDs before fence/native replacement, with no replay | same suite, input-race case |
| Actual activity versus stored state | Persisted unanswered records and blocked Goals do not imply execution; a real native bash RPC held on an HTTP event latch HOLDs before mutation | same suite, activity case |
| Clean preflight HOLD | Injected prepare failure leaves no owner and performs no replacement | same suite, preflight case |
| Pre-drain rollback | Failure after fence releases only that fence, retaining original native | same suite, rollback case |
| Post-drain uncertainty | One replacement attempt; HOLD retains fence, no automatic rollback/retry/auth mutation | same suite, uncertain-drain case |
| Auth/settings invariants | Synthetic protected bytes equal before/after; production auth/settings and service-file bytes remain equal | native suite and `live-after.json` comparison |
| Complete gateway regression | Compiler, 413 unit tests and 66 native/gateway contracts pass in one run | `final-tests.log`, monitor `mon_4D1E9VC611ADXK9Y`, exit 0 |
| Final receipt redaction delta | Compiler and all 6 runtime tests pass, 50 assertions, one run; controller build passes | `redacted-final.log`, monitor `mon_ESNTHE604BNZAS7H`, exit 0 |
| Builds | Gateway 21 modules; controller 10 modules | above logs |
| Candidate immutability | Same 27,926 files/links and inventory as accepted package; exactly the original two account patches | `package-audit.json` |

Tests use real gateway/bridge/native sessions and owned synthetic data.
Lifecycle fault injection is used only for failure boundaries; successful
replacement executes real SIGUSR1/native normal-exit/bridge retirement and
candidate startup. No production signals or settings changes are part of tests.
The controller reuses the established kernel exit and log observers; no sleeps
or polling were added to the tests.

LSP remains unavailable because the repository's TypeScript 7.0.2 package
has no tsserver.js; Biome is not installed. Strict compilation and executable
builds passed. No errors, tests or warnings were suppressed.

### Failures found and corrected during implementation

- Freshly opened sessions had not yet written a JSONL. The fixture now seeds
  synthetic assistant/todo entries through native append_session_entry before
  testing durable preservation. The controller does not fabricate live history.
- A new fs.watch startup check missed an observed log write. It was removed
  in favor of the existing verified kernel log observer; real replacement passed.
- Making synthetic ChatGPT slots available before opening a session activated
  the default recommended profile/onboarding. Fixture-local fake-model profile
  and onboarding-completed state now prevent that. No real credentials were
  used/copied; final fixtures make zero model requests during transition.
- Final model comparison stores the full definition's digest, not optional
  private model headers, in receipts. Relevant tests and build were rerun
  after that change. Model integrity was not weakened.

## Cleanup and live provenance

All implementation test rounds were audited: **50 native-contract fixture
receipts** report no remaining processes and absent roots; **30 inbox roots**
are absent. These include expected-failure rounds. Existing harness teardown
joins children and drains pipes; successful cleanup tests remain passing.
No process has a candidate package file open. All test monitors completed.
The review checkout, package, fixture evidence and operation config remain.

Production bridge/native remain PIDs **96426/96429**, same start times and
original task7 socket. Gateway container remains
`e8c75bd60e89d76c0af4be2c67bac7c767f12dc9f7834028ea43477c9b8348d2`,
image `sha256:5845277f41f8591c6c9302c6c1eadb0db8fb9c02431faf67b2aec54f1aada81a`,
started `2026-10-01T17:45:16.585842675Z`.
Voice PIDs **26012/32482/65264** and their start times are unchanged.

Auth bytes, mode 0600 and mtime are unchanged. Settings bytes and mode are
unchanged; its mtime advanced from the earlier command-1 snapshot to
`1790900110873.4912`, before command-2 goal registration at `1790900140`.
Do not claim its mtime stayed frozen across the whole conversation.
Both LaunchAgent bytes/modes/mtimes are unchanged.

The shared registry legitimately evolved while other work ran: the final
read-only snapshot contains main, this worker and two other WorkRouter
sessions, all Astra/high. Main, this worker and one peer were streaming.
These are actual observed activities, not an inference from persisted
Goal or inbox state. The future plan must re-enumerate every peer; the earlier
three-session snapshot is not a live allowlist. This task created no children.

No live fence/drain/reload/restart, service-path change, merge, push, tag,
deployment, global account switch, auth/settings write, phone operation or
external production DB connection was performed.

## Independent review handoff

Review the controller/API diff, exact config/digests, the six real fixture
cases, rollback boundaries and startup persistence limitation. The operational
contract and command forms are in `host/omo-check/ACCOUNT-CUTOVER.md`.
After independent approval, main owns any gateway-contract deployment,
fresh successful plan, explicit runtime/startup approvals, external operator
registration and temporary monitoring. Nothing in this handoff arms them.
