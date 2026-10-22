# TPS final gate matrix

Product integration: `972bc3ed5d4a16d09608495e37988354cd0c2938`.
Test-only correction: `d73cb78a109f4f7b7137fba8194e6abf5dfef182`.
Candidate: immutable `5.1.35-zgw.8`; provenance is in `candidate8/package.md`.
The independent implementation review passed. Final dev integration is separate.

| Requirement | Observed evidence | Status |
| --- | --- | --- |
| Engine timing, omission and structured completion semantics | Combined full unit suite in `final-test-all.md`; TPS patch and source-mutation receipts | Pass |
| Native engine/bridge/gateway HTTP and WS propagation | Actual revision-8 contracts in the combined 132-contract run; precise final identity, authentication, replay, no-data omission and concurrent sessions | Pass |
| Stored exact-answer binding, replay and duplicate suppression | Combined unit/contracts and native transport checks; statistics remain outside answer text and notifications | Pass |
| Real web desktop/mobile display | Parent actual gateway captures at 1440, 390 and 320 CSS pixels, selection and reload checks; `web-qa.md`, `browser/report.json` | Pass for unchanged renderer; synthetic stored values |
| Real Android display and gateway isolation | Parent owned-emulator default/large-font/reconnect captures in `android-qa.md`; real AppModel two-gateway tests; `android-final.md` | Pass within recorded scope; no claim of two simultaneously enrolled live gateways |
| Combined type/unit/contract checks | Typecheck, 2432 units and 132 contracts in `final-test-all.md`; later test-only changes have typecheck, 89 related units and exact-seed repair proof | Pass; prior failures retained |
| Android build and tests | 522 passed, one existing live-only skip, zero failures/errors; unchanged frozen APK SHA in `android-final.md` | Pass |
| Fresh complete source mutation gate | 103/103 bundles, 1474 detected mutants, no survivors, seed `2748977175`; `final-mutation.md` | Pass under existing verdict rules |
| Fixed security gates | Unchanged scanner/policy and frozen APK proof in `security-integration.md`; full-check gates plus correction file/history scans | Pass for recorded inputs; new final receipts require file scan |
| Actual subscription-model statistics | Authorized fourth attempt: one native SDK query, 419 output tokens, measured time 488.209 ms and cache zero match stored `message.stats`; rate correctly omitted below 500 ms; no generic notification and cleanup complete | Pass within recorded scope; `live-provider/attempt-4.json` and `attempt-4-analysis.md`; not a numeric live TPS observation |
| One independent final review | Reviewer `st_01a1643e` approved source `0813823a`, with zero blockers; full report in `final-review.md` | Pass; limits and nonblocking notes retained |
| One final dev merge and push | Not performed | Pending |

The old UI findings 184/185 remain record-only. No operating engine replacement,
production database access, release, npm publication, operational update or phone
installation is part of this work.
