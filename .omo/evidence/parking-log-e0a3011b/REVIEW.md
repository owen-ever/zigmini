# Parking-log final gate review

Reviewer: `omo-native-gate-reviewer`, task `st_01a0feb5`. This report text was
returned by the read-only reviewer and persisted by the owning agent.

**recommendation:** APPROVE
**confidence:** High for the stated local increment
**blockers:** []
**Reviewed commit:** `5950679af04a1b9bb3ac94ff1d074e766a31d5ef`
**Verified tree:** `dc23e50b80874586a2d9ac0e965f71b204c88d3d`
**Base:** `683c0fc71258529e6dd008e0ddf595c98523e99f`

## Findings

No blocking correctness, security, scope, preservation, or cleanup finding.

- **NOTE - `docs/native-parking-logs.md:62`:** Production packaging, stdout adapter loss propagation, and deployment remain unverified and explicitly deferred. Approval does not authorize them.
- **NOTE - `.omo/evidence/parking-log-e0a3011b/REPORT.md:11`:** No separate completed `REVIEW.md` exists in either supplied checkout. The report correctly marks independent review pending. This requested single independent review supplies the code-review and skill-perspective assessment below; no earlier approval was assumed.

## originalIntent

Close the demonstrated observer gap: an anonymous native observer received main parking only, while four private-worker receipts were unavailable to it.

## desiredOutcome

A minimal gateway-only stdout receipt stream capturing native `session_parked` before routing discards it, plus an external one-shot reader that verifies exactly the pinned sessions without attaching, dispatching work, or performing inference.

## userOutcomeReview

The increment delivers that outcome locally.

The serializer runs before `handlers.onEvent`; the gateway sink uses existing stdout before WorkRouter/Hub dispatch. Handshake identity is cached without another RPC. The reader receives actual gateway stdout, not parking events supplied by the fixture RPC proxy.

Raw evidence contains five matching native wire events and five stdout receipts, with exact session-path hashes and pinned gateway, connection, bridge, and native identities. The external reader records READY followed by one VERIFIED terminal receipt and exit 0. The independent anonymous fixture still records main only, preserving worker privacy.

## Requirement coverage

| Criterion | Assessment |
|---|---|
| Ingress logging before dispatch/unbind | PASS - `src/omo/client.ts:170-171`; `src/main.ts:80-84`. |
| Bounded, machine-readable, content-excluding records | PASS - `src/omo/lifecycle.ts:21-85` constructs an explicit whitelist, bounds identifiers/path input, and hashes the exact path without normalization. |
| Source and connection provenance | PASS - fresh logger UUID, PID, monotonically increasing sequence and connection generation; handshake identity resets on connecting. Existing bridge upstream failure closes the frontend. |
| No added attachment/RPC/UI/work/inference behavior | PASS - product diff adds only the optional sink and identity caching. Handshake command list remains unchanged; no Hub, WorkRouter, bridge, native, settings, or package edits. |
| External stdout route | PASS - stdout-only fixture hook and separate consumer process; raw wire is a secondary oracle, not reader input. |
| Subscribe before T0; pinned fail-closed reader | PASS - stdin listeners precede T0. Missing, stale, gap, drift, disconnect, malformed, and deadline paths terminate HOLD. |
| One-shot termination and cleanup | PASS - terminal guard, listener/timer removal, stdin destruction, process exit evidence, and fixture teardown. |
| Preservation and normal recovery | PASS - original durable identities/paths retained, changed routing handles, refs 2 -> parked -> 1, preserved histories/Goals/controls/ledger, and ordinary owning recovery. |
| No production acceptance overclaim | PASS - VERIFIED explicitly means log receipt only; deployment and combined maintenance assessment remain separate. |

## QA artifact audit

Paths below use:

- **R:** `/Users/janos/Developer/zigmini-gateway-wt/parking-log-review-e0a3011b`
- **E:** `R/.omo/evidence/parking-log-e0a3011b`
- **A:** `/Users/janos/Developer/zigmini-gateway-wt/parking-log-e0a3011b/.omo/evidence/parking-log-e0a3011b/runs/run1`

Independent read-only checks established:

- `A/preservation.json` SHA-256 is exactly `0367df477abbd19552da6f38f90eac50ee8813c3db73b19b79f026630169b40a`.
- Every extracted evidence field in `E/OBSERVED.json` equals its raw source field.
- `E/gateway-stdout.txt` equals raw captured stdout. Parsed lifecycle records equal the archived records.
- All five path hashes recompute from original session paths. Sequences are 3-7; every receipt matches the plan's source pins and falls inside its observation window.
- Native wire parking events at `A/zgw-inbox-server-Mp5Gv7/rpc-wire.jsonl:323,325,327,329,331` match stdout.
- No gateway command interrupts the parking interval. Ordinary recovery starts afterward at wire line 332; deliberate UI prompting begins at line 496.
- All five saved history hashes match exact prefixes of archived session files. All five Goal files match saved hashes and remain paused.
- Source/recovered rows preserve durable UUID, path, kind, context, and cwd; attachments change from 2 to 1 with new routing handles.
- Provider evidence contains two requests before T0 and still two through the recorded recovery boundary. Later UI activity is not misrepresented as quiet recovery.
- All five scoped decisions progress through pending, submitted, and delivered. The original input appears once in native history and once in gateway prompts.
- Busy refusal evidence records `isBashRunning: true`.
- Both native cleanup receipts contain `remaining: []`. Read-only checks independently found the four named fixture roots and the checked recorded process IDs absent.
- Before/after package digest artifacts agree. All 12 committed evidence files are byte-identical to their executor counterparts.
- Source-only `git diff --check` passed.

Existing execution logs were inspected, not rerun:

- `regression-red.log`: expected detecting failure, with delivered frames but zero receipt records.
- `logging-check.log`: subsequent passing regression.
- `related-build.log`: 179 pass, 0 fail, 884 assertions; successful 22-module gateway build.
- `real-run1.log`: compiler output without diagnostics; reader 15 pass/0 fail; actual native rehearsal 2 pass/0 fail in one recorded run.

## Direct programming and overfit/slop assessment

Consulted `programming`, its TypeScript and logging references, and `remove-ai-slops`.

Inspected the full changed production code, consumer, fixture hooks, and new tests.

- No deletion-only, requested-removal-only, prose-pinning, or tautological tests found.
- Dispatch ordering, unchanged RPC commands, path hashing, and forbidden-content assertions test observable contracts rather than merely restating edits.
- Expected paths originate from session rows, independently of logger output.
- Native behavior is exercised through the real gateway and shared-auth native fixture; the fake provider limitation is disclosed.
- Async tests subscribe to concrete events; no fixed sleeps or polling delays were added. The deadline test legitimately tests time.
- No unnecessary production normalization, speculative abstraction, dependency addition, or unrelated refactor found.
- Boundary parsing and optional lifecycle extraction serve the requested contract. No blocking maintenance-burden or false-confidence finding resulted.

## Checked artifact paths

Full diff and all new files under `R/src`, `R/host`, `R/test`, plus `R/docs/native-parking-logs.md` and `R/CHANGELOG.md`.

Evidence: `E/{REPORT.md,JOURNAL.md,OBSERVED.json,gateway-stdout.txt,regression-red.log,logging-check.log,related-build.log,real-run1.log,package-before.log,package-after.log,cleanup.log}`.

Raw artifacts: `A/{preservation.json,refused-active-main.json}`, positive RPC/provider archives, all five archived histories and Goals, and both native `process.log` files.

## Exact evidence gaps and limits

No fresh tests, build, LSP session, or native rehearsal was run during this review. Historical execution is supported by retained logs, assertions, and independently cross-checked raw artifacts.

Docker/deployed adapters, production integration, live Claude replay, admission fencing, durable ephemeral compaction overrides, pending-input/private-UI preservation, and report-drained cutover readiness are not established. None is claimed as delivered by this increment.

## Owned-resource cleanup

No files edited, report artifact written, services started, or production resources contacted. All read-only commands and their child processes completed; no pager or review-owned process remains. Worktree removal and report persistence remain parent-owned, as requested.
