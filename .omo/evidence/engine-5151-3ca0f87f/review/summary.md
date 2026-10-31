# Review summary: OMO 5.1.48-zgw.3 to 5.1.51 port

Inputs: `rpc.md`, `session.md` (compaction port), `provider.md`, `compat.md`, all in `~/Developer/zigmini-omo-check-3ca0f87f/review/`. All four files were present. No input is missing, so no FAIL for a missing file.

Overall verdict: **NOT CLEAN.** Fix (c) and three provider files carry defects (D1, D2). One policy conflict (compaction fallback) is classed differently by two reports (D3). All four reports are static source reviews. No report ran an engine or a real provider.

Note on the task text: it says "five patches" but lists six names. All six are in the table.

## 1. Per-patch table

Verdict words: absorbed upstream / kept / ported / drop-needed. "Ported" means the gateway delta is still needed and was kept in the candidate. "Kept" means upstream is used unchanged. No patch is absorbed upstream and none needs to be dropped.

| Patch | Verdict | One-line evidence |
| --- | --- | --- |
| gateway-port manifest | ported | Candidate changes against stock are only manifest-owned files; the upstream additions outside the manifest are kept byte-for-byte (`compat.md` section 4). The three file groups (rpc, compaction, provider) are listed in the next rows. |
| rpc-port | ported (13 of 13) | No gateway RPC addition is absorbed upstream; the 13 final files equal the candidate (`cmp -s` = 0) and the ordered deltas A-to-B equal U-to-F (`rpc.md`, sources and method). |
| compaction-port | ported (27 of 27) | 5 of 27 files changed upstream; none of the gateway behavior is absorbed; one upstream behavior (provider-failure deterministic fallback) is intentionally dropped (`session.md`, per-file table and Conflict 1: `F/core/extensions/builtin/compaction/index.js:337-395`). |
| provider-port | ported (8 of 11), defect (3 of 11) | `auth-lane.js`, `auth-lane.d.ts`, `cold-seed-images.js`, `refusal.js`, `speculative-summary.js`, `model-runtime.js`, `agent.js`, `agent.d.ts` ported. `errors.js`, `stream.js`, `failover.js` are DEFECT (D1, D2) (`provider.md`, per-file table). |
| runtime-compat | kept / ported | cwd forwarding is still at `F/core/extensions/builtin/compaction/speculative-summary.js:127` and socket finish is kept apart from fatal close at `F/R/multi-session-host.js:235-239`, `:377-378` (`rpc.md`, runtime compatibility). The launcher part (`package-paths.js`) is ported, not absorbed: `CP/bin/lib/package-paths.js:113-119` (`compat.md` section 3). |
| compaction-recovery | ported | Bug 223-227 recovery paths remain (`F/core/agent-session.js:8430-8453`, `F/core/extensions/builtin/compaction/speculative.js:27-38,255-286`, `W/src/hub.ts:1496-1508,1917-1930,2216-2235`). The engine can still reject input after a failed compaction, so the gateway recovery replaces the upstream mechanism (`session.md`, verdict and Conflict 1). Runtime behavior was not tested (GUESS). |

## 2. The three new fixes

| Fix | Verdict | Evidence |
| --- | --- | --- |
| (a) 1M-context entitlement phrase classified as `long_context_unavailable` | correct | Exact phrase gives `long_context_unavailable`, retryable; native-1M requests stay non-retryable `other`; rate-limit, overload, auth and entitlement branches unchanged. Pure-helper probes confirm (`provider.md`, fix (a); `B6/P/errors.js:89-137`). |
| (b) Summary request identity and caller affinity (`sessionId` = fresh UUID, `affinitySessionId` = caller session) | correct | Matches the existing complete-summarization split; ordinary blocks stay in the caller's session map; account-wide verdicts stay shared by design (`provider.md`, fix (b); `B6/S/speculative-summary.js:127-136`, `B6/P/stream.js:68,118,153-159`). |
| (c) Retain the failure across account selection (`.original` on `AllAccountsBlockedError`) | **defect** | The attachment itself works (`B6/P/failover.js:93-100,303-319,340-377`), but the two-level cause is not read by billing (D1) or by compaction diagnostics (D2) (`provider.md`). |

## 3. Compatibility

| Area | Result | Evidence |
| --- | --- | --- |
| Thread schema numbers | 5.1.51 = **10**; 5.1.48 = **10**. No schema increment, no migration needed. The worker body is identical apart from a signature comment. | `bun -e` `supportedSchema` probe, exit 0; `G/src/engine/thread-schema.ts:36-46` (`compat.md` section 1) |
| Session | Session JSONL stays version 3. Upstream lifecycle fields (`lastStop`, named wait items, child detail) are optional additions inside existing custom records, not a container change. | `N/core/session-manager.js:110,150-224`; `N/core/lifecycle-record.js:35-68` (`compat.md` section 2) |
| Auth | `auth.json` and credential-pool format unchanged (`credential-pool-state.json`, `schemaVersion: 1`). Gateway auth refresh and shared-snapshot deltas are kept. | `C/core/auth-storage.js:335-357,428-433`; `C/core/credential-accounts.js:77-80`; `N/core/credential-pool/state-store.js:8-42` (`compat.md` section 2) |
| Memory | No new memory storage version or path contract. memfs, commands, doctor and supervisor bodies unchanged; sync changes auth-expiry text only; palace changes are model/category selection. Reopen of existing repositories is a static judgment only (GUESS). | `NP/plugin/extensions/omo-memory-palace.js:2,11`; `NP/plugin/extensions/omo-memory-sync.js:2` (`compat.md` section 2) |
| License | `omo-ai/plugin/LICENSE` SHA-256 `05d6a710...52cd` is equal in 5.1.48 and 5.1.51. The gateway `OMO_LICENSE_SHA256` (`b61ac928...ddc32`) covers `src/engine/omo-ai-LICENSE.md`, not the plugin file. Do not change the constant to the plugin hash. | `G/src/engine/install.ts:15-22,148-151`; `NP/plugin/LICENSE:1-22` (`compat.md` section 3) |

Not tested: real session, auth or memory round trip with installation data, and any real-provider run (all four reports).

## 4. DEFECTS

Copied verbatim from the reports. `rpc.md` says "DEFECTS: none". `session.md` says "DEFECTS: none". D1 and D2 are from `provider.md`. D3 is from `compat.md`.

### D1. Retained two-level cause is invisible to billed-usage extraction

CONFIRMED: At `B6/P/failover.js:372-373`, the new chain is:

```text
AllAccountsBlockedError
  .original -> ClassifiedSdkError
                 .original -> SdkResultFailure(usage)
```

CONFIRMED: `B6/P/errors.js:47-52` checks only the error itself and its immediate `.original`. It returns `undefined` for this chain. `B6/P/stream.js:266-268` therefore skips `updateUsage`. A reachable case has two configured accounts, one already blocked, and a billed failed result from the remaining account before visible output: the post-failure selection at `B6/P/failover.js:364-366` throws rather than returning another account.

CONFIRMED: A pure helper probe with synthetic usage `{ input_tokens: 13, output_tokens: 7 }` returned that usage for the direct failure and one wrapper, but returned `undefined` for two wrappers. This confirms incompleteness in the existing terminal-selection path; it does not claim that the new catch regressed previously successful billing on that same path. Direct and one-wrapper billing remain unchanged.

Minimal correction: Make `sdkResultFailureUsage` follow the `.original` chain until it finds `SdkResultFailure`. Preserve the `stream.js` billing call and its exactly-once update. Do not replace the attached `ClassifiedSdkError` with only its SDK cause, because that would discard the classification fix (c) explicitly requires.

### D2. Retained provider cause still does not reach compaction diagnostics

CONFIRMED: `B6/P/stream.js:269` passes the outer error to `withAuthGuidance`. That function immediately returns generic pool guidance for `AllAccountsBlockedError`, without reading `.original`. The stream then records only account-block kind/deadline/send metadata. The summary diagnostic reads the resulting generic `errorMessage`, not the retained error chain. `U51/P/stream-guidance.js:6-10`; `B6/P/stream.js:269-274`; `B6/S/speculative.js:65-85,348-350`.

CONFIRMED: Consequently, fix (c) preserves the cause on an intermediate exception but does not restore the original provider diagnostic in the failed summary terminal. That remains incomplete against revision 3's diagnostic behavior, which explicitly requires the sanitized original provider diagnostic. `PATCHES/README.md:10-13`; `B6/P/failover.js:369-374`; `B6/S/speculative.js:78`.

Minimal correction: Keep the outer account-block identity and its existing guidance. Read its retained SDK cause into a separate provider-diagnostic field in the stream failure metadata. Have `summaryFailureDetails` prefer that diagnostic, with its existing sanitizer and 512-character limit, over generic pool guidance. Do not change account-block classification, retry deadlines, or the billing call to accomplish this.

### D3. Strict upstream-preservation criterion fails in core-route compaction recovery

1. **CONFIRMED — strict upstream-preservation criterion fails in core-route compaction recovery.** Location: `C/core/extensions/builtin/compaction/index.js:389-394` (also F at the same package-relative path). Upstream `N/core/extensions/builtin/compaction/index.js:648-674` treats `summarization-provider-failure` as eligible for deterministic recovery even when the usual required-fallback predicate is false. The port always cancels this catch path and retains previous context. The final index file equals the 5.1.48 gateway-patched file, so this specific upstream change is absent.

   **Minimal correction:** retain the upstream catch/recovery branch behind an explicit non-gateway policy branch, and keep cancellation/context retention for the gateway policy branch. Do not silently restore deterministic recovery on gateway failures. If the requirement is that the same gateway failure must both retain all previous context and apply upstream's replacement compaction, no code-only merge can satisfy it: the acceptance criterion needs an explicit policy exception. The current candidate must not be described as preserving every upstream behavior without that exception.

Classification note: `session.md` and `provider.md` call the same item the intended gateway policy (`session.md`: "Do not re-add upstream's provider-failure deterministic fallback merely to obtain textual upstream parity"; `rpc.md` and `provider.md` also record the exception). `compat.md` lists it as a DEFECT only against the literal criterion "keep every upstream change". The item needs an explicit policy decision; the reports do not decide it.
