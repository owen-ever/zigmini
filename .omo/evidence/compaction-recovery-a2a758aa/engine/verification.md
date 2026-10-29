# Engine revision 3 verification

Date: 2026-10-29. Branch: `fix/compaction-recovery-a2a758aa-engine`.
Base: `73d32b9f`.

## Final candidate and results

- Candidate: `/tmp/zgw-compaction-recovery-a2a758aa-engine-dc2B96/release/omo/5.1.48-zgw.3`.
- Executable: `/tmp/zgw-compaction-recovery-a2a758aa-engine-dc2B96/release/omo/5.1.48-zgw.3/node_modules/.bin/omo`.
- Upstream: OMO 5.1.48 / Senpi 2026.10.25-2. Revision: 3.
- Manifest SHA-256: `ff6e25472795e9ea36d9d7f841b1cf03c0bfed4c3596b93d14d992232d272387`.
- Five ordered patches bind 67 pristine/final files. Observed changed-target and patch hashes are in `candidate-hashes.json`.
- Actual revision-3 dist: 118 tests pass, 0 fail across provenance, preservation, recovery, and bridge model control. This includes complete pristine/final manifest integrity.
- Unmutated manifest-replay controls pass in all three mutation suites.
- `bun x tsc --noEmit`: exit 0.
- New real-bridge contract: 1 pass, 0 fail. Real account selection refuses synthetic stored/environment slots. Three compaction attempts perform one pool lookup episode and zero SDK calls. The explicit smaller model then applies through an appended resume slice with no additional pool lookup or SDK call. Original source entries and the pre-switch leaf remain recorded.
- Test-owned bridge, engine, HTTP fixture, and temporary sessions are cleaned by `h.stop()`. The build candidate is intentionally retained for the parent.
- All candidates were built in a work-owned temporary root. No production link, compatibility pin, process, credential, or database was changed. No real model was called.

## Actual revision-2 contrast

The same 14 recovery guards execute against read-only revision-2 dist: 1 pass,
13 fail, exit 1. No fixture-load error is counted as this contrast.

- Quota scenario: 4 summary dispatches instead of 1.
- Pool scenario: 13 summary dispatches instead of 1.
- Core auth quota: 3 authentication preparations instead of 1.
- Blocked pending switch: 1 summary call instead of zero.
- Diagnostic projection, confirmed response evidence, and cancellation guards also detect missing behavior.

## Final mutation evidence

Fresh random seeds; three bounded suites pass. No timeout or survivor. No
equivalent mutant was excluded.

| Suite | Seed | Killed | Candidates |
| --- | ---: | ---: | ---: |
| Recovery | 1211620496 | 4/4 | 10 |
| Provenance | 1769334229 | 4/4 | 8 |
| Preservation | 1443660155 | 2/2 | 2 |

Four distinct new recovery tests watch actual code mutations: availability,
pending admission, diagnostic sanitization, and pre-generation start gating.
There are 18 new tests, including bridge unit cases and the contract. Coverage is
4/18 = 22.2%, above the requested 20%.

`mutation/` retains both earlier and final seeded results. The final seeds above
identify the release-candidate run. Each result contains actual patch-code
before/after text and a behavioral kill witness. Hash mismatch is not a kill
oracle.

## Diagnostic contract correction

The parent replaced the first closed-vocabulary design during implementation.
The final field preserves original provider cause wording, plan advice, and
retry hints. It removes the requested sensitive classes and truncates to 512
characters. It reads only the direct error message, never nested causes,
request/response objects, prompts, summaries, or conversation fields. Labelled
body/content and stack suffixes are excluded.

## Diagnosed setup and verification failures

- Inherited RPC launch state caused `internal_key_unavailable` before bridge readiness. Clean-environment contract execution removes that state.
- One command had an invalid TMPDIR expression. The final command uses `TMPDIR=/tmp`.
- The synthetic pool initially left its environment slot eligible. Both stored and environment slots are now blocked; its SDK boundary rejects any unexpected invocation before real dispatch.
- The contract initially compared the checkpoint parent with the leaf before failed-compaction bookkeeping. It now uses the actual pre-switch leaf and separately checks every original entry.
- Review found core-default auth failures could use the conversation model and bypass quota parking. The added core guard fails revision 2 and passes the final candidate.
- A confirmed provider response was lost when the stream later threw. The new response-evidence guard failed before correction and passes now.
- Sanitizer boundary cases for short JWTs and punctuation-prefixed base64 runs failed before correction and pass now. Home-prefix normalization remains exact.
- The language server cannot initialize because the installed TypeScript package has no `tsserver.js`. The required compiler command passes; no type errors were suppressed.
